import {authorize,parseIdentity,permissionsFor} from '@camery/access';
import {z} from 'zod';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {ScreenplayLedgerSourceQuerySchema,ScreenplayLedgerSourceSchema,ScreenplayLedgerPrepareCommandSchema,ScreenplayLedgerValueQuerySchema,ScreenplayLedgerRecordValueQuerySchema,ScreenplayLedgerValuePageSchema,ScreenplayLedgerReceiptSchema,SCREENPLAY_LEDGER_VALUE_BYTES} from '@camery/ir/screenplay-ledger';
import type {ScreenplayLedgerSourceQuery,ScreenplayLedgerPrepareCommand} from '@camery/ir/screenplay-ledger';
import {screenplayContinuityDraft} from '@camery/script/screenplay/node';
import type {ScreenplayHost} from '@camery/script/screenplay/node';
import {createContinuityCandidate} from '@camery/script/continuity/node';
import type {ContinuityReviewHost,ContinuityProgress} from '@camery/script/continuity/node';
import type {EditorialOptions} from './options.js';
import type {ProjectApplicationOptions} from '../projects/options.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {captureProjectCommand,projectCommandJson,projectCommandDigest} from '../projects/project-command-data.js';
import {decodeReadCursor,encodeReadCursor} from '../projects/read-cursor.js';

interface Context{subject:unknown;projectId:string}
type Identities=Pick<ProjectApplicationOptions['identities'],'resolveProject'>;
const capture=<S extends z.ZodType>(schema:S,value:unknown,bytes=32768)=>captureProjectCommand(schema,value,'screenplay ledger input',bytes);
const hash=(value:unknown)=>projectCommandDigest(value,SCREENPLAY_LEDGER_VALUE_BYTES,'screenplay ledger digest');
const position=z.strictObject({offset:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)});
const counts=(ledger:ContinuityProgress['preparation']['candidate']['ledger'])=>({facts:ledger.facts.length,knowledge:ledger.knowledge.length,characters:ledger.characters.length,threads:ledger.threads.length});
function fail(detail:string):never{throw new ProjectApplicationError('STORAGE_FAILED','screenplay ledger '+detail);}
function bytes(value:unknown){const data=Buffer.from(projectCommandJson(value,SCREENPLAY_LEDGER_VALUE_BYTES,'screenplay ledger complete value'),'utf8');return {data,reference:{encoding:'base64url-json-utf8' as const,digest:hash(value),byteLength:data.length}};}

/** Typed ledger proposals are derived from actual adopted screenplay evidence, never caller-authored previous ledgers. */
export class ScreenplayLedgerApplication{
  constructor(protected readonly tenantId:string,protected readonly options?:EditorialOptions,protected readonly identities?:Identities){}
  protected scope(input:Context,writing:false|'prepare'|'review'=false){
    const subject=parseIdentity(input.subject),projectId=capture(IntakeIdSchema,input.projectId);authorize(subject,this.tenantId,projectId,writing==='review'?'candidate:review':writing==='prepare'?'candidate:write':'project:read');
    const scope={tenantId:this.tenantId,projectId},actor={kind:'human' as const,id:subject.userId},at=this.options?.now?.()??new Date().toISOString();
    const scriptHost:ScreenplayHost={actor,scope,at,authorize:request=>request.action==='screenplay:read'&&request.scope.tenantId===scope.tenantId&&request.scope.projectId===scope.projectId};
    const ledgerHost:ContinuityReviewHost={actor,scope,at,authorize:request=>(request.action==='continuity:read'||writing==='prepare'&&request.action==='continuity:prepare'||writing==='review'&&request.action==='continuity:review')&&request.scope.tenantId===scope.tenantId&&request.scope.projectId===scope.projectId};
    return {subject,scope,scriptHost,ledgerHost};
  }
  capabilities(input:Context){const context=this.scope(input),enabled=!!(this.identities&&this.options?.screenplayProofs&&this.options.continuity);return {contractVersion:1 as const,projectKey:context.scope.projectId,enabled,canPrepare:enabled&&this.options?.screenplayLedgerPrepareEnabled===true&&permissionsFor(context.subject,this.tenantId,context.scope.projectId).includes('candidate:write')};}
  private async target(context:ReturnType<ScreenplayLedgerApplication['scope']>,nativeProjectId:string){
    if(!this.identities)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','screenplay ledger identity binding unavailable');
    const binding=await this.identities.resolveProject(context.scope);if(binding.tenantId!==context.scope.tenantId||binding.projectId!==context.scope.projectId)fail('business project binding');
    if(binding.versionKey.projectId!==nativeProjectId)throw new ProjectApplicationError('CONFLICT','screenplay ledger native project selection');return binding.versionKey;
  }
  private ports(){if(!this.options?.continuity||!this.options.screenplayProofs)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','screenplay ledger source unavailable');return {continuity:this.options.continuity,proofs:this.options.screenplayProofs};}
  private async load(input:Context,query:ScreenplayLedgerSourceQuery){
    const context=this.scope(input),target=await this.target(context,query.nativeProjectId),ports=this.ports(),selection={scope:context.scope,target,changeId:query.scriptCandidateId};
    const handoff=await ports.proofs.handoff(selection,context.scriptHost),view=await ports.continuity.describeSource({scope:context.scope,target,episodeId:query.episodeId},context.ledgerHost);
    if(handoff.script.changeId!==query.scriptCandidateId||handoff.script.scope.id!==query.episodeId||view.source.target.tenantId!==target.tenantId||view.source.target.projectId!==target.projectId||view.source.episodeId!==query.episodeId)fail('source scope');
    if(view.source.snapshotRevision!==query.expectedSnapshotRevision)throw new ProjectApplicationError('SNAPSHOT_STALE','screenplay ledger selected snapshot');
    const candidate=createContinuityCandidate(context.scope,view.context,handoff.draft,view.previous?.ledger??null);
    if(candidate.digest!==handoff.candidate.digest||candidate.contextDigest!==view.source.contextDigest)throw new ProjectApplicationError('CONFLICT','screenplay ledger source window changed');
    const values={draft:bytes(handoff.draft),ledger:bytes(candidate.ledger),previous:bytes({previous:view.previous}),context:bytes(view.context),issues:bytes({issues:candidate.issues})};
    const header={contractVersion:1 as const,tenantId:context.scope.tenantId,projectKey:context.scope.projectId,scriptCandidateId:query.scriptCandidateId,nativeProjectId:query.nativeProjectId,episodeId:query.episodeId,snapshotRevision:view.source.snapshotRevision,packageDigest:view.source.packageDigest,contextDigest:view.source.contextDigest,draftDigest:values.draft.reference.digest,script:{digest:handoff.script.digest,fromRevision:handoff.script.fromRevision,toRevision:handoff.script.toRevision},state:handoff.state,adopted:handoff.adopted?{changeId:handoff.adopted.changeId,proofDigest:handoff.adopted.digest,snapshot:handoff.adopted.snapshot,adoptedRevision:handoff.adopted.adoptedRevision}:null,counts:counts(candidate.ledger),issueCount:candidate.issues.length,sections:{draft:values.draft.reference,ledger:values.ledger.reference,previous:values.previous.reference,context:values.context.reference,issues:values.issues.reference},humanHandoffConfirmed:false as const};
    return {context,values,header:capture(ScreenplayLedgerSourceSchema,{...header,reportDigest:hash(header)},983040)};
  }
  async source(input:Context&{command:unknown}){return (await this.load(input,capture(ScreenplayLedgerSourceQuerySchema,input.command))).header;}
  private page(context:ReturnType<ScreenplayLedgerApplication['scope']>,ownerDigest:string,section:'draft'|'ledger'|'previous'|'context'|'issues'|'preparation',value:ReturnType<typeof bytes>,query:{expectedDigest:string;cursor?:string|undefined;limit?:number|undefined}){
    if(value.reference.digest!==query.expectedDigest)throw new ProjectApplicationError('CONFLICT','screenplay ledger complete value digest');
    const binding={kind:'screenplay-ledger-value',scope:context.scope,userId:context.subject.userId,sessionId:context.subject.sessionId,ownerDigest,section,digest:value.reference.digest},offset=query.cursor?decodeReadCursor(binding,query.cursor,position).offset:0;
    if(offset>=value.data.length)throw new ProjectApplicationError('INVALID_INPUT','screenplay ledger byte offset');const end=Math.min(offset+(query.limit??65536),value.data.length);
    return capture(ScreenplayLedgerValuePageSchema,{contractVersion:1,tenantId:context.scope.tenantId,projectKey:context.scope.projectId,ownerDigest,section,digest:value.reference.digest,total:value.data.length,offset,data:value.data.subarray(offset,end).toString('base64url'),nextCursor:end<value.data.length?encodeReadCursor(binding,{offset:end}):null},983040);
  }
  async value(input:Context&{command:unknown}){
    const query=capture(ScreenplayLedgerValueQuerySchema,input.command),selection=capture(ScreenplayLedgerSourceQuerySchema,{scriptCandidateId:query.scriptCandidateId,nativeProjectId:query.nativeProjectId,episodeId:query.episodeId,expectedSnapshotRevision:query.expectedSnapshotRevision}),loaded=await this.load(input,selection);
    if(loaded.header.reportDigest!==query.expectedReportDigest)throw new ProjectApplicationError('CONFLICT','screenplay ledger source report changed');return this.page(loaded.context,loaded.header.reportDigest,query.section,loaded.values[query.section],query);
  }
  private async original(context:ReturnType<ScreenplayLedgerApplication['scope']>,command:ScreenplayLedgerPrepareCommand){
    const target=await this.target(context,command.nativeProjectId),ports=this.ports(),proof=await ports.proofs.adoptionProof({scope:context.scope,target,changeId:command.scriptCandidateId},context.scriptHost);
    if(proof.receipt.changeId!==command.scriptCandidateId||proof.receipt.scope.id!==command.episodeId||proof.receipt.digest!==command.expectedScriptDigest)throw new ProjectApplicationError('CONFLICT','screenplay ledger original script proof');
    if(!proof.progress.review)fail('original script human review');const draft=screenplayContinuityDraft(proof.binding.mapping,proof.progress.review);
    if(hash(draft)!==command.expectedDraftDigest)throw new ProjectApplicationError('CONFLICT','screenplay ledger original draft');
    return {ports,native:{key:{...context.scope,candidateId:command.candidateId},target,expectedSnapshotRevision:command.expectedSnapshotRevision,expectedPackageDigest:command.expectedPackageDigest,draft}};
  }
  private receipt(context:ReturnType<ScreenplayLedgerApplication['scope']>,command:ScreenplayLedgerPrepareCommand,original:Awaited<ReturnType<ScreenplayLedgerApplication['original']>>,progress:ContinuityProgress){
    const p=progress.preparation,native=original.native;
    if(p.key.tenantId!==context.scope.tenantId||p.key.projectId!==context.scope.projectId||p.key.candidateId!==command.candidateId||p.source.target.tenantId!==native.target.tenantId||p.source.target.projectId!==native.target.projectId||p.source.episodeId!==command.episodeId||p.source.snapshotRevision!==command.expectedSnapshotRevision||p.source.packageDigest!==command.expectedPackageDigest||hash(p.candidate.draft)!==command.expectedDraftDigest||p.commandDigest!==hash({...native,authorId:p.authorId}))fail('original preparation binding');
    const record=bytes(p),receipt=capture(ScreenplayLedgerReceiptSchema,{contractVersion:1,tenantId:context.scope.tenantId,projectKey:context.scope.projectId,scriptCandidateId:command.scriptCandidateId,nativeProjectId:command.nativeProjectId,episodeId:command.episodeId,candidateId:command.candidateId,scriptDigest:command.expectedScriptDigest,draftDigest:command.expectedDraftDigest,preparationDigest:p.digest,candidateDigest:p.candidate.digest,commandDigest:p.commandDigest,snapshotRevision:p.source.snapshotRevision,packageDigest:p.source.packageDigest,contextDigest:p.source.contextDigest,actorId:p.authorId,at:p.createdAt,baseCurrentness:progress.current?'current':'changed',reviewStatus:progress.review?.status??null,counts:counts(p.candidate.ledger),issueCount:p.candidate.issues.length,record:record.reference,nativeAdoptionProof:'not_loaded',humanHandoffConfirmed:false},983040);
    return {record,receipt};
  }
  async prepare(input:Context&{command:unknown}){
    const command=capture(ScreenplayLedgerPrepareCommandSchema,input.command),context=this.scope(input,'prepare');
    if(this.options?.screenplayLedgerPrepareEnabled!==true)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','screenplay ledger preparation writes disabled');
    // Historical proof projection is stable. Do not use a fresh handoff preflight in front of native prior-command recovery.
    const original=await this.original(context,command),progress=await original.ports.continuity.prepare(original.native,context.ledgerHost);
    if(progress.preparation.authorId!==context.subject.userId)fail('original preparation author');return this.receipt(context,command,original,progress).receipt;
  }
  protected async stored(input:Context,command:ScreenplayLedgerPrepareCommand){const context=this.scope(input),original=await this.original(context,command),progress=await original.ports.continuity.read(original.native.key,context.ledgerHost);return {context,original,progress,...this.receipt(context,command,original,progress)};}
  async record(input:Context&{command:unknown}){return (await this.stored(input,capture(ScreenplayLedgerPrepareCommandSchema,input.command))).receipt;}
  async recordValue(input:Context&{command:unknown}){const query=capture(ScreenplayLedgerRecordValueQuerySchema,input.command),stored=await this.stored(input,query.command);if(stored.receipt.preparationDigest!==query.expectedPreparationDigest)throw new ProjectApplicationError('CONFLICT','screenplay ledger stored preparation changed');return this.page(stored.context,stored.receipt.preparationDigest,'preparation',stored.record,query);}
}
