import {authorize,parseIdentity,permissionsFor} from '@camery/access';
import {z} from 'zod';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {SCREENPLAY_PREPARE_COMMAND_BYTES,SCREENPLAY_PREPARE_SOURCE_BYTES,ScreenplayPrepareSourceQuerySchema,ScreenplayPrepareSourceSchema,ScreenplayPrepareValueQuerySchema,ScreenplayPrepareValuePageSchema,ScreenplayPrepareCommandSchema,ScreenplayPrepareReceiptSchema} from '@camery/ir/screenplay-prepare';
import type {ScreenplayPrepareSourceQuery} from '@camery/ir/screenplay-prepare';
import {ScreenplayRulesSchema,ScreenplayDraftSchema,SCREENPLAY_DRAFT_BYTES} from '@camery/script/screenplay';
import type {ScreenplayHost} from '@camery/script/screenplay/node';
import type {EditorialOptions} from './options.js';
import type {ProjectApplicationOptions} from '../projects/options.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {captureProjectCommand,projectCommandJson,projectCommandDigest} from '../projects/project-command-data.js';
import {decodeReadCursor,encodeReadCursor} from '../projects/read-cursor.js';

interface Context{subject:unknown;projectId:string}
type Identities=Pick<ProjectApplicationOptions['identities'],'resolveProject'>;
const position=z.strictObject({offset:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)});
const capture=<S extends z.ZodType>(schema:S,value:unknown,bytes=32768)=>captureProjectCommand(schema,value,'screenplay preparation input',bytes);
const hash=(value:unknown)=>projectCommandDigest(value,SCREENPLAY_PREPARE_SOURCE_BYTES,'screenplay preparation digest');
function fail(detail:string):never{throw new ProjectApplicationError('STORAGE_FAILED','screenplay preparation '+detail);}
function valueBytes(value:unknown){const bytes=Buffer.from(projectCommandJson(value,SCREENPLAY_PREPARE_SOURCE_BYTES,'screenplay preparation source value'),'utf8');return {bytes,reference:{encoding:'base64url-json-utf8' as const,digest:hash(value),byteLength:bytes.length}};}

/** Manual preparation reuses the original store. No model, human review or native adoption is implied. */
export class ScreenplayPrepareApplication{
  constructor(private readonly tenantId:string,private readonly options?:EditorialOptions,private readonly identities?:Identities){}
  private scope(input:Context,writing=false){
    const subject=parseIdentity(input.subject),projectId=capture(IntakeIdSchema,input.projectId);authorize(subject,this.tenantId,projectId,writing?'candidate:write':'project:read');
    const scope={tenantId:this.tenantId,projectId},host:ScreenplayHost={actor:{kind:'human',id:subject.userId},scope,at:this.options?.now?.()??new Date().toISOString(),authorize:request=>(request.action==='screenplay:read'||writing&&request.action==='screenplay:prepare')&&request.scope.tenantId===scope.tenantId&&request.scope.projectId===scope.projectId};
    return {subject,scope,host};
  }
  capabilities(input:Context){const context=this.scope(input),enabled=!!(this.identities&&this.options?.screenplay?.describeSource);return {contractVersion:1 as const,projectKey:context.scope.projectId,enabled,canPrepare:enabled&&this.options?.screenplayPrepareEnabled===true&&!!this.options.screenplay?.prepare&&permissionsFor(context.subject,this.tenantId,context.scope.projectId).includes('candidate:write')};}
  private async target(context:ReturnType<ScreenplayPrepareApplication['scope']>,nativeProjectId:string){
    if(!this.identities)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','screenplay preparation identity binding unavailable');
    const binding=await this.identities.resolveProject(context.scope);
    if(binding.tenantId!==context.scope.tenantId||binding.projectId!==context.scope.projectId)fail('business project binding');
    if(binding.versionKey.projectId!==nativeProjectId)throw new ProjectApplicationError('CONFLICT','screenplay preparation native project selection');
    return binding.versionKey;
  }
  private async load(input:Context,query:ScreenplayPrepareSourceQuery){
    const context=this.scope(input),store=this.options?.screenplay;if(!store?.describeSource)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','screenplay preparation source unavailable');
    const target=await this.target(context,query.nativeProjectId),rules=capture(ScreenplayRulesSchema,query.rules),view=await store.describeSource({scope:context.scope,target,episodeId:query.episodeId,rules},context.host),source=view.source,episode=view.context.episode;
    if(source.native.target.tenantId!==target.tenantId||source.native.target.projectId!==target.projectId||episode.id!==query.episodeId||hash(view.context)!==source.contextDigest||hash(view.context.rules)!==hash(rules))fail('source binding');
    if(source.native.snapshotRevision!==query.expectedSnapshotRevision)throw new ProjectApplicationError('SNAPSHOT_STALE','screenplay preparation selected snapshot');
    const values={source:valueBytes(source),context:valueBytes(view.context),previous:valueBytes({previous:view.previous})},body={contractVersion:1 as const,tenantId:context.scope.tenantId,projectKey:context.scope.projectId,nativeProjectId:target.projectId,episode:{id:episode.id,number:episode.number,title:episode.title,targetSeconds:episode.targetSeconds},snapshotRevision:source.native.snapshotRevision,packageDigest:source.native.packageDigest,contextDigest:source.contextDigest,rulesDigest:hash(rules),sections:{source:values.source.reference,context:values.context.reference,previous:values.previous.reference},sourceStatus:'current_preparation_source' as const,nativeAdoptionProof:'not_loaded' as const,handoffProof:'not_loaded' as const};
    const header=capture(ScreenplayPrepareSourceSchema,{...body,sourceDigest:hash(body)},983040);return {context,header,values};
  }
  async source(input:Context&{command:unknown}){return (await this.load(input,capture(ScreenplayPrepareSourceQuerySchema,input.command))).header;}
  async value(input:Context&{command:unknown}){
    const query=capture(ScreenplayPrepareValueQuerySchema,input.command),selection=capture(ScreenplayPrepareSourceQuerySchema,{nativeProjectId:query.nativeProjectId,episodeId:query.episodeId,expectedSnapshotRevision:query.expectedSnapshotRevision,rules:query.rules}),loaded=await this.load(input,selection),value=loaded.values[query.section];
    if(loaded.header.sourceDigest!==query.expectedSourceDigest||value.reference.digest!==query.expectedDigest)throw new ProjectApplicationError('CONFLICT','screenplay preparation source value changed');
    const binding={kind:'screenplay-prepare-value',scope:loaded.context.scope,userId:loaded.context.subject.userId,sessionId:loaded.context.subject.sessionId,sourceDigest:loaded.header.sourceDigest,section:query.section,digest:value.reference.digest},offset=query.cursor?decodeReadCursor(binding,query.cursor,position).offset:0;
    if(offset>=value.bytes.length)throw new ProjectApplicationError('INVALID_INPUT','screenplay preparation source byte offset');
    const end=Math.min(offset+(query.limit??65536),value.bytes.length);
    return capture(ScreenplayPrepareValuePageSchema,{contractVersion:1,tenantId:loaded.context.scope.tenantId,projectKey:loaded.context.scope.projectId,sourceDigest:loaded.header.sourceDigest,section:query.section,digest:value.reference.digest,total:value.bytes.length,offset,data:value.bytes.subarray(offset,end).toString('base64url'),nextCursor:end<value.bytes.length?encodeReadCursor(binding,{offset:end}):null},983040);
  }
  async prepare(input:Context&{command:unknown}){
    const command=capture(ScreenplayPrepareCommandSchema,input.command,SCREENPLAY_PREPARE_COMMAND_BYTES),context=this.scope(input,true),store=this.options?.screenplay;
    if(this.options?.screenplayPrepareEnabled!==true||!store?.prepare)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','screenplay preparation writes disabled');
    const target=await this.target(context,command.nativeProjectId),rules=capture(ScreenplayRulesSchema,command.rules),draft=capture(ScreenplayDraftSchema,command.draft,SCREENPLAY_DRAFT_BYTES);
    if(draft.episodeId!==command.episodeId)throw new ProjectApplicationError('INVALID_INPUT','screenplay preparation draft episode');
    const native={key:{...context.scope,candidateId:command.candidateId},target,expectedSnapshotRevision:command.expectedSnapshotRevision,expectedPackageDigest:command.expectedPackageDigest,expectedContextDigest:command.expectedContextDigest,rules,draft};
    // Do not pre-read current source: the original store must recover an already committed command before freshness checks.
    const progress=await store.prepare(native,context.host),p=progress.preparation;
    if(p.key.tenantId!==context.scope.tenantId||p.key.projectId!==context.scope.projectId||p.key.candidateId!==command.candidateId||p.source.native.target.tenantId!==target.tenantId||p.source.native.target.projectId!==target.projectId||p.source.native.snapshotRevision!==command.expectedSnapshotRevision||p.source.native.packageDigest!==command.expectedPackageDigest||p.source.contextDigest!==command.expectedContextDigest||p.expectedContextDigest!==command.expectedContextDigest||p.context.episode.id!==command.episodeId||p.authorId!==context.subject.userId||p.commandDigest!==hash({...native,authorId:context.subject.userId})||hash(p.context.rules)!==hash(rules)||hash(p.candidate.draft)!==hash(draft))fail('stored command acknowledgement');
    return capture(ScreenplayPrepareReceiptSchema,{contractVersion:1,tenantId:context.scope.tenantId,projectKey:context.scope.projectId,candidateId:p.key.candidateId,nativeProjectId:target.projectId,episodeId:p.context.episode.id,snapshotRevision:p.source.native.snapshotRevision,packageDigest:p.source.native.packageDigest,contextDigest:p.source.contextDigest,preparationDigest:p.digest,candidateDigest:p.candidate.digest,commandDigest:p.commandDigest,draftDigest:hash(p.candidate.draft),actorId:p.authorId,at:p.createdAt,baseCurrentness:progress.current?'current':'changed',sourceStatus:'historical_integrity',nativeAdoptionProof:'not_loaded',handoffProof:'not_loaded'},983040);
  }
}
