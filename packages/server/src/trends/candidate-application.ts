import {z} from 'zod';
import {AccessError,parseIdentity,type SessionIdentity} from '@camery/access';
import {StableId} from '@camery/ir';
import {SharedCandidateSelectorSchema,type SharedCandidateSourceKind} from '@camery/ir/shared-candidates';
import {IntakeIdSchema} from '@camery/ir/trend-intake';
import {NativeTrendAnalyzeSchema,NativeTrendListQuerySchema,NativeTrendTextQuerySchema} from '@camery/ir/native-trend-source';
import type {SharedCandidateApplication} from '../projects/shared-candidate-application.js';
import type {SharedCandidatePreview,SharedCandidatePreviewInput} from '../projects/shared-candidate-preview.js';
import {ProjectIdentityError,ProjectIdentityScopeSchema} from '../projects/contracts.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {decodeReadCursor,encodeReadCursor} from '../projects/read-cursor.js';
import {TrendsError,type TrendDigestStore} from './contracts.js';
import {trendInstant,trendSnapshot} from './data.js';
import {analyzeNativeTrendSelection,selectNativeTrendFragment} from './native-analysis.js';
import {listNativeTrendSources,readNativeTrendSource,NativeTrendSourceError} from './native-source.js';

export interface CandidateTrendApplicationOptions{
  tenantId:string;candidates:Pick<SharedCandidateApplication,'readForTrendReview'>;
  trends:Pick<TrendDigestStore,'differentiateBatch'>;now?:()=>string;
}
export interface CandidateTrendHostInput{subject:unknown;projectId:string;candidateId:string;sourceKind:SharedCandidateSourceKind}
interface Context{tenantId:string;subject:SessionIdentity;projectId:string;candidateId:string;sourceKind:SharedCandidateSourceKind}
type CandidateState='current'|'changed'|'deleted'|'unavailable';
type Expectation={expectedSnapshotRevision:number;expectedWriteVersion:number};
const stable=StableId.refine(value=>value.length===26),positive=z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const Host=z.strictObject({subject:z.unknown(),projectId:ProjectIdentityScopeSchema.shape.projectId,...SharedCandidateSelectorSchema.shape});
const Position=z.strictObject({index:z.number().int().min(0).max(20_000)});
const Metadata=z.strictObject({
  scope:ProjectIdentityScopeSchema,subjectId:IntakeIdSchema,target:z.strictObject({tenantId:stable,projectId:stable}),
  binding:z.strictObject({
    candidateId:SharedCandidateSelectorSchema.shape.candidateId,sourceKind:SharedCandidateSelectorSchema.shape.sourceKind,
    sourceState:z.enum(['current','stale','unavailable','pending','unchecked']),status:z.literal('candidate'),managed:z.literal(true),
    baseRevision:positive,currentSnapshotRevision:positive,currentWriteVersion:positive,previewRevision:positive,
    proof:z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),
  }),
  blockingReasons:z.array(z.string().min(1).max(128)).max(32),
});
function capture<S extends z.ZodType>(schema:S,value:unknown):z.infer<S>{
  const parsed=schema.safeParse(trendSnapshot(value));
  if(!parsed.success)throw new TrendsError('INVALID_INPUT','candidate trend command');return parsed.data;
}
function source<T>(action:()=>T):T{
  try{return action();}catch(error){if(error instanceof NativeTrendSourceError)throw new TrendsError(error.code,error.operation);throw error;}
}
function initialState(preview:SharedCandidatePreview):CandidateState{
  if(preview.binding.sourceState==='stale'||preview.blockingReasons.includes('READ_DEPENDENCY_CHANGED'))return 'changed';
  return preview.binding.sourceState==='current'?'current':'unavailable';
}
function candidateLabel<T extends {label:string}>(value:T):T{return {...value,label:`候选 · ${value.label.replace(/^正式/,'')}`};}

/** A consumer of the existing owner-authorized preview reader. Reports confer no adoption authority. */
export class CandidateTrendApplication{
  constructor(private readonly options:CandidateTrendApplicationOptions){}
  private context(input:CandidateTrendHostInput):Context{
    const host=capture(Host,input),subject=parseIdentity(host.subject),tenantId=capture(IntakeIdSchema,this.options.tenantId);
    if(subject.tenantId!==tenantId)throw new AccessError('FORBIDDEN');
    return {tenantId,subject,projectId:host.projectId,candidateId:host.candidateId,sourceKind:host.sourceKind};
  }
  private checkedPreview(value:SharedCandidatePreview,context:Context,expectation?:Expectation):SharedCandidatePreview{
    let metadata:z.infer<typeof Metadata>;
    try{
      const parsed=Metadata.safeParse(trendSnapshot({scope:value.scope,subjectId:value.subjectId,target:value.target,binding:value.binding,blockingReasons:value.blockingReasons}));
      if(!parsed.success)throw new Error();metadata=parsed.data;
      if(!stable.safeParse(value.head.project.id).success||!stable.safeParse(value.head.package_id).success||!positive.safeParse(value.head.revision.number).success||value.head.project.id!==metadata.target.projectId||value.head.revision.number!==metadata.binding.previewRevision)throw new Error();
    }catch{throw new TrendsError('STORAGE_FAILED','candidate preview metadata');}
    if(metadata.scope.tenantId!==context.tenantId||metadata.scope.tenantId!==context.subject.tenantId||metadata.scope.projectId!==context.projectId||metadata.subjectId!==context.subject.userId||metadata.binding.candidateId!==context.candidateId||metadata.binding.sourceKind!==context.sourceKind)throw new TrendsError('STORAGE_FAILED','candidate preview authority binding');
    if(expectation&&(metadata.binding.currentSnapshotRevision!==expectation.expectedSnapshotRevision||metadata.binding.currentWriteVersion!==expectation.expectedWriteVersion))throw new TrendsError('SOURCE_CHANGED','candidate current head expectation');
    return {...metadata,head:value.head};
  }
  private async current(context:Context,command?:Expectation){
    const input:SharedCandidatePreviewInput={subject:context.subject,projectId:context.projectId,candidateId:context.candidateId,sourceKind:context.sourceKind,...(command?{command:{expectedSnapshotRevision:command.expectedSnapshotRevision,expectedWriteVersion:command.expectedWriteVersion}}: {})};
    return this.checkedPreview(await this.options.candidates.readForTrendReview(input),context,command);
  }
  private proof(context:Context,preview:SharedCandidatePreview){
    const binding=preview.binding;
    return {
      kind:'candidate_preview' as const,projectKey:context.projectId,projectId:preview.head.project.id,packageId:preview.head.package_id,
      schemaVersion:preview.head.schema_version,snapshotRevision:binding.currentSnapshotRevision,writeVersion:binding.currentWriteVersion,
      candidate:{candidateId:binding.candidateId,sourceKind:binding.sourceKind,sourceState:binding.sourceState,status:binding.status,managed:binding.managed,baseRevision:binding.baseRevision,previewRevision:binding.previewRevision,proof:binding.proof},
      blockingReasons:[...preview.blockingReasons],
    };
  }
  async list(input:CandidateTrendHostInput,command:unknown){
    const query=capture(NativeTrendListQuerySchema,command),context=this.context(input),current=await this.current(context,query);
    const proof=this.proof(context,current),items=source(()=>listNativeTrendSources(current.head,{stage:query.stage,...(query.episodeId?{episodeId:query.episodeId}:{})})).map(candidateLabel);
    const binding={kind:'candidate-trend-source-list',tenantId:context.tenantId,subjectId:context.subject.userId,sessionId:context.subject.sessionId,target:{...current.target},source:proof,stage:query.stage,episodeId:query.episodeId??null};
    let start=0;
    if(query.cursor){try{start=decodeReadCursor(binding,query.cursor,Position).index;}catch{throw new TrendsError('INVALID_INPUT','candidate trend source cursor');}}
    if(start>items.length)throw new TrendsError('INVALID_INPUT','candidate trend source cursor');
    const page=items.slice(start,start+query.limit),next=start+page.length;
    return {contractVersion:1 as const,source:proof,candidateState:initialState(current),items:page,total:items.length,nextCursor:next<items.length?encodeReadCursor(binding,{index:next}):null};
  }
  async text(input:CandidateTrendHostInput,command:unknown){
    const query=capture(NativeTrendTextQuerySchema,command),context=this.context(input),current=await this.current(context,query);
    return {contractVersion:1 as const,source:this.proof(context,current),candidateState:initialState(current),selection:candidateLabel(source(()=>readNativeTrendSource(current.head,query.selector,query.start,query.end)))};
  }
  private async freshness(context:Context,previous:SharedCandidatePreview){
    let candidateState:CandidateState='unavailable',currentSnapshotRevision:number|null=null,currentWriteVersion:number|null=null,currentPreviewRevision:number|null=null;
    try{
      // Do not send stale expectations here: the report needs to describe a later owner-checked state.
      const current=await this.current(context);
      currentSnapshotRevision=current.binding.currentSnapshotRevision;currentWriteVersion=current.binding.currentWriteVersion;currentPreviewRevision=current.binding.previewRevision;
      const before=previous.binding,after=current.binding;
      const changed=before.proof!==after.proof||before.sourceState!==after.sourceState||before.baseRevision!==after.baseRevision||before.previewRevision!==after.previewRevision||before.currentSnapshotRevision!==after.currentSnapshotRevision||before.currentWriteVersion!==after.currentWriteVersion
        ||previous.target.tenantId!==current.target.tenantId||previous.target.projectId!==current.target.projectId||previous.head.project.id!==current.head.project.id||previous.head.package_id!==current.head.package_id;
      candidateState=changed||initialState(previous)==='changed'||initialState(current)==='changed'?'changed':initialState(current);
    }catch(error){
      // Authorization and identity failures are still the original read boundary's errors, never report states.
      if(error instanceof AccessError||error instanceof ProjectIdentityError)throw error;
      if(error instanceof ProjectApplicationError){
        if(error.code==='NOT_FOUND')candidateState='deleted';
        else if(['CONFLICT','SNAPSHOT_STALE','WRITE_VERSION_CONFLICT'].includes(error.code))candidateState='changed';
      }
    }
    return {candidateState,currentSnapshotRevision,currentWriteVersion,currentPreviewRevision};
  }
  async analyze(input:CandidateTrendHostInput,command:unknown){
    const query=capture(NativeTrendAnalyzeSchema,command),context=this.context(input),current=await this.current(context,query);
    const proof=this.proof(context,current),selected=selectNativeTrendFragment(current.head,query),asOf=trendInstant(this.options.now?.()??new Date().toISOString());
    const report=await analyzeNativeTrendSelection(this.options.trends,context.tenantId,query,selected,asOf);
    const freshness=await this.freshness(context,current);
    return {
      contractVersion:1 as const,kind:'candidate_trend_differentiation' as const,
      source:{...proof,selector:query.selector,range:{start:selected.start,end:selected.end},textLength:selected.textLength,episodeId:selected.episodeId,voiceKind:selected.voiceKind},
      ...freshness,...report,humanDecision:'pending' as const,
    };
  }
}
