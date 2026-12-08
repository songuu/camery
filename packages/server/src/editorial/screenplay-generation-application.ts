import {AccessError,authorize,parseIdentity,permissionsFor} from '@camery/access';
import {z} from 'zod';
import {captureScreenplayGenerationProgress,type PostgresScreenplayGenerationStore,type ScreenplayHost} from '@camery/script/screenplay/node';
import {ScreenplayGenerationRecordsQuerySchema,ScreenplayGenerationRecordsHeaderSchema,ScreenplayGenerationRecordsValueQuerySchema,ScreenplayGenerationRecordsValuePageSchema} from '@camery/ir/screenplay-generation-records';
import type {ScreenplayGenerationRecordsQuery} from '@camery/ir/screenplay-generation-records';
import {ScreenplayGenerationDeliveryCommandSchema,ScreenplayGenerationDeliveryReceiptSchema} from '@camery/ir/screenplay-generation-delivery';
import type {ScreenplayGenerationDeliveryCommand} from '@camery/ir/screenplay-generation-delivery';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {continuityValueBytes} from '../projects/continuity-value-bytes.js';
import {decodeReadCursor,encodeReadCursor} from '../projects/read-cursor.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';

interface Context{subject:unknown;projectId:string}
export type ScreenplayGenerationReader=Pick<PostgresScreenplayGenerationStore,'read'|'isCurrent'>&Partial<Pick<PostgresScreenplayGenerationStore,'deliver'>>;
const position=z.strictObject({offset:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)});
const capture=<S extends z.ZodType>(schema:S,input:unknown)=>captureProjectCommand(schema,input,'screenplay generation records request',32768);

/** Original immutable evidence and explicitly requested delivery. Reader methods never start a task or deliver a candidate. */
export class ScreenplayGenerationApplication{
  constructor(private readonly tenantId:string,private readonly store?:ScreenplayGenerationReader,private readonly deliveryEnabled=false){}
  private context(input:Context,writing=false){
    const subject=parseIdentity(input.subject),projectId=capture(ScreenplayGenerationRecordsHeaderSchema.shape.projectKey,input.projectId);authorize(subject,this.tenantId,projectId,writing?'candidate:write':'project:read');
    const scope={tenantId:this.tenantId,projectId},host:ScreenplayHost={actor:{kind:'human',id:subject.userId},scope,at:new Date().toISOString(),authorize:request=>(request.action==='screenplay:read'||writing&&request.action==='screenplay:prepare')&&request.scope.tenantId===scope.tenantId&&request.scope.projectId===scope.projectId};
    return {subject,scope,host};
  }
  capabilities(input:Context){const context=this.context(input);return {contractVersion:1 as const,projectKey:context.scope.projectId,enabled:!!this.store,readOnly:true as const};}
  deliveryCapabilities(input:Context){const context=this.context(input);return {contractVersion:1 as const,projectKey:context.scope.projectId,enabled:!!this.store,canDeliver:this.deliveryEnabled&&!!this.store?.deliver&&permissionsFor(context.subject,this.tenantId,context.scope.projectId).includes('candidate:write')};}
  private async deliverySource(input:Context,command:ScreenplayGenerationDeliveryCommand,writing=false){
    const context=this.context(input,writing);if(!this.store)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','screenplay generation reader unavailable');
    const key={...context.scope,runId:command.runId},progress=captureScreenplayGenerationProgress(key,await this.store.read(key,context.host));
    if(progress.run.authorId!==context.subject.userId)throw new AccessError('FORBIDDEN');
    if(progress.run.digest!==command.expectedRunDigest||progress.run.candidateId!==command.candidateId||!progress.candidate||progress.candidate.digest!==command.expectedGeneratedDigest)throw new ProjectApplicationError('CONFLICT','screenplay generation original delivery command');
    return {context,key,progress};
  }
  private deliveryReceipt(loaded:Awaited<ReturnType<ScreenplayGenerationApplication['deliverySource']>>,command:ScreenplayGenerationDeliveryCommand){
    const {run,delivery}=loaded.progress;if(!delivery)throw new ProjectApplicationError('NOT_FOUND','screenplay generation original delivery acknowledgement');
    return captureProjectCommand(ScreenplayGenerationDeliveryReceiptSchema,{contractVersion:1,tenantId:loaded.key.tenantId,projectKey:loaded.key.projectId,runId:loaded.key.runId,candidateId:delivery.candidateKey.candidateId,nativeProjectId:run.source.native.target.projectId,episodeId:run.context.episode.id,runDigest:delivery.runDigest,generatedDigest:delivery.generatedDigest,preparationDigest:delivery.preparationDigest,deliveryDigest:delivery.digest,commandDigest:projectCommandDigest(command,32768,'screenplay generation delivery command'),actorId:delivery.authorId,at:delivery.at,sourceStatus:'historical_generation_delivery',humanReview:'not_loaded',nativeAdoptionProof:'not_loaded',handoffProof:'not_loaded'},'screenplay generation delivery acknowledgement',983040);
  }
  async deliver(input:Context&{command:unknown}){
    const command=capture(ScreenplayGenerationDeliveryCommandSchema,input.command),loaded=await this.deliverySource(input,command,true);
    if(!this.deliveryEnabled||!this.store?.deliver)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','screenplay generation delivery disabled');
    // No current-source preflight: the native immutable delivery is recovered before its first-write freshness gate.
    await this.store.deliver(loaded.key,loaded.context.host);
    return this.deliveryReceipt(await this.deliverySource(input,command),command);
  }
  async deliveryRecord(input:Context&{command:unknown}){
    const command=capture(ScreenplayGenerationDeliveryCommandSchema,input.command);
    // This owner-bound read does not require the write switch or current source and cannot create a delivery.
    return this.deliveryReceipt(await this.deliverySource(input,command),command);
  }
  private async load(input:Context,query:ScreenplayGenerationRecordsQuery){
    const context=this.context(input);if(!this.store)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','screenplay generation reader unavailable');
    const key={...context.scope,runId:query.runId},progress=captureScreenplayGenerationProgress(key,await this.store.read(key,context.host)),run=progress.run,generated=progress.candidate,delivery=progress.delivery;
    // The existing resolver rechecks the run's original source; a fresh result is only a captured baseline observation.
    const current=await this.store.isCurrent(key,context.host);if(typeof current!=='boolean')throw new ProjectApplicationError('STORAGE_FAILED','screenplay generation source currentness');
    const values={run:continuityValueBytes(run),generated:generated?continuityValueBytes(generated):null,delivery:delivery?continuityValueBytes(delivery):null};
    const episode=run.context.episode,body={contractVersion:1 as const,tenantId:key.tenantId,projectKey:key.projectId,runId:key.runId,candidateId:run.candidateId,authorId:run.authorId,createdAt:run.createdAt,runDigest:run.digest,contextDigest:run.source.contextDigest,nativeProjectId:run.source.native.target.projectId,sourceSnapshotRevision:run.source.native.snapshotRevision,sourcePackageDigest:run.source.native.packageDigest,episode:{id:episode.id,number:episode.number,title:episode.title,targetSeconds:episode.targetSeconds},
      generated:generated?{digest:generated.digest,callId:generated.model.callId,connectionId:generated.model.connectionId,modelIdentity:generated.model.modelIdentity,evidence:generated.model.evidence}:null,
      delivery:delivery?{candidateId:delivery.candidateKey.candidateId,preparationDigest:delivery.preparationDigest,digest:delivery.digest,authorId:delivery.authorId,at:delivery.at}:null,
      sections:{run:values.run.reference,generated:values.generated?.reference??null,delivery:values.delivery?.reference??null},sourceStatus:'historical_integrity' as const,baseCurrentness:current?'current' as const:'changed' as const,taskStatus:'not_loaded' as const,budgetStatus:'not_loaded' as const,humanReview:'not_loaded' as const,nativeAdoptionProof:'not_loaded' as const,handoffProof:'not_loaded' as const};
    const header=captureProjectCommand(ScreenplayGenerationRecordsHeaderSchema,{...body,reportDigest:projectCommandDigest(body,67108864,'screenplay generation report')},'screenplay generation records header',983040);
    return {context,header,values};
  }
  async header(input:Context&{command:unknown}){return (await this.load(input,capture(ScreenplayGenerationRecordsQuerySchema,input.command))).header;}
  async value(input:Context&{command:unknown}){
    const query=capture(ScreenplayGenerationRecordsValueQuerySchema,input.command),loaded=await this.load(input,{runId:query.runId});
    if(loaded.header.reportDigest!==query.expectedReportDigest)throw new ProjectApplicationError('CONFLICT','screenplay generation records changed');
    const value=loaded.values[query.section];if(!value)throw new ProjectApplicationError('NOT_FOUND','screenplay generation record not stored');
    if(value.reference.digest!==query.expectedDigest)throw new ProjectApplicationError('CONFLICT','screenplay generation value changed');
    const binding={kind:'screenplay-generation-value',tenantId:loaded.context.scope.tenantId,projectId:loaded.context.scope.projectId,userId:loaded.context.subject.userId,sessionId:loaded.context.subject.sessionId,runId:query.runId,reportDigest:loaded.header.reportDigest,section:query.section,digest:value.reference.digest};
    const offset=query.cursor?decodeReadCursor(binding,query.cursor,position).offset:0;if(offset>=value.data.length)throw new ProjectApplicationError('INVALID_INPUT','screenplay generation byte offset');const end=Math.min(offset+(query.limit??262144),value.data.length);
    return captureProjectCommand(ScreenplayGenerationRecordsValuePageSchema,{contractVersion:1,tenantId:binding.tenantId,projectKey:binding.projectId,runId:query.runId,reportDigest:binding.reportDigest,section:query.section,digest:binding.digest,total:value.data.length,offset,data:value.data.subarray(offset,end).toString('base64url'),nextCursor:end<value.data.length?encodeReadCursor(binding,{offset:end}):null},'screenplay generation value response',983040);
  }
}
