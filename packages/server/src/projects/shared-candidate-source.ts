import {isDeepStrictEqual} from 'node:util';
import type {SessionIdentity} from '@camery/access';
import {StableId} from '@camery/ir';
import type {StoryboardPackage,ChangeSet} from '@camery/ir';
import type {SharedCandidateSummary,SharedCandidateAtomicScope,SharedCandidateSource} from '@camery/ir/shared-candidates';
import type {StoredChange,VersionIssue} from '@camery/versioning';
import type {StoredVersionState,VersionProjectKey} from '@camery/versioning/node';
import type {SharedCandidateOptions} from './shared-candidate-options.js';
import {ProjectApplicationError} from './intent-contracts.js';
import type {ProjectActionReceipt} from './intent-contracts.js';
import type {AnchorRetainedSource} from '@camery/ir/anchor-native-retention';
import {SharedCandidateSummarySchema} from '@camery/ir/shared-candidates';
import {WorkbenchAgentHeaderSchema} from '@camery/ir/workbench-agent-provenance';
import {z} from 'zod';
import {captureProjectCommand} from './project-command-data.js';

export interface SharedCandidateReadContext{subject:SessionIdentity;projectId:string;scope:{tenantId:string;projectId:string};target:VersionProjectKey;stored:StoredVersionState;principalId:string|null}
export interface SharedCandidateFrame{
  summary:SharedCandidateSummary;request:ChangeSet|null;native:StoredChange|null;base:StoryboardPackage;preview:StoryboardPackage|null;
  baseWriteVersion:number|null;sourceState:SharedCandidateSource['state'];canReview:boolean;canAdopt:boolean;canReject:boolean;
  issues:VersionIssue[];warnings:VersionIssue[];preparation:ProjectActionReceipt|null;blockingReasons:string[];derivation:boolean;
  retainedSources?:AnchorRetainedSource[];
  indivisible?:boolean;
}
interface Peer{subject:SessionIdentity;projectId:string;scope:{tenantId:string;projectId:string};target:VersionProjectKey;stored:StoredVersionState}
function failed(operation:string):never{throw new ProjectApplicationError('STORAGE_FAILED','shared candidate '+operation);}
const same=isDeepStrictEqual;
function peer(actual:Peer,expected:SharedCandidateReadContext){
  if(actual.subject.userId!==expected.subject.userId||actual.subject.tenantId!==expected.subject.tenantId||actual.projectId!==expected.projectId||!same(actual.scope,expected.scope)||!same(actual.target,expected.target))failed('source host authority');
  if(actual.stored.state.head.revision.number!==expected.stored.state.head.revision.number)throw new ProjectApplicationError('SNAPSHOT_STALE','shared candidate source head');
  if(actual.stored.writeVersion!==expected.stored.writeVersion)throw new ProjectApplicationError('WRITE_VERSION_CONFLICT','shared candidate source head');
  if(!same(actual.stored.state.head,expected.stored.state.head))failed('source host package');
}
function sameHeader(header:SharedCandidateSummary,input:{kind:SharedCandidateSource['kind'];applicationId:string|null;authorId:string;authorKey:string|null;createdAt:string|null;baseRevision:number;sourceKey:string|null;runId:string|null;scope:SharedCandidateAtomicScope|null}){
  if(header.source.kind!==input.kind||header.applicationId!==input.applicationId||header.authorId!==input.authorId||header.authorKey!==input.authorKey||header.createdAt!==input.createdAt||header.baseRevision!==input.baseRevision||header.source.sourceKey!==input.sourceKey||header.source.runId!==input.runId||!same(header.atomicScope,input.scope))failed('catalog and actual owner');
}
function readDependenciesCurrent(head:StoryboardPackage,request:ChangeSet|null){
  if(!request)return true;const versions=new Map<string,number>();for(const values of Object.values(head))if(Array.isArray(values))for(const value of values)if(value&&typeof value==='object'&&'id' in value&&typeof value.id==='string'&&'version' in value&&typeof value.version==='number')versions.set(value.id,value.version);
  return request.base_revisions.every(ref=>versions.get(ref.id)===ref.version);
}
/** Every owner keeps its original source validation. This reader produces only trusted internal evidence, never a network DTO. */
export class SharedCandidateSources{
  constructor(private readonly options:SharedCandidateOptions){}
  async agentHeaders(context:SharedCandidateReadContext,headers:readonly SharedCandidateSummary[]){
    const candidateIds=headers.filter(row=>row.source.kind==='manual').map(row=>row.candidateId);if(!candidateIds.length||!this.options.workbench.candidateAgentOrigins)return [...headers];
    const values=await this.options.workbench.candidateAgentOrigins({subject:context.subject,projectId:context.projectId,candidateIds}),origins=captureProjectCommand(z.array(WorkbenchAgentHeaderSchema).max(200),values,'shared immutable agent headers',524288);
    if(new Set(origins.map(row=>row.candidateId)).size!==origins.length||origins.some(row=>!candidateIds.includes(row.candidateId)))failed('immutable agent header membership');const byId=new Map(origins.map(row=>[row.candidateId,row]));
    return headers.map(row=>{const origin=byId.get(row.candidateId);if(!origin)return row;if(origin.authorId!==row.authorId||origin.authorKey!==row.authorKey)failed('immutable agent header author');return SharedCandidateSummarySchema.parse({...row,authorKind:origin.authorKind,workbenchAgent:origin.workbenchAgent});});
  }
  enabled(){return ['manual','development','unmanaged',...(this.options.outline?['outline']:[]),...(this.options.screenplay?['screenplay']:[])] as SharedCandidateSource['kind'][];}
  async read(context:SharedCandidateReadContext,header:SharedCandidateSummary):Promise<SharedCandidateFrame>{
    if(header.projectKey!==context.projectId)failed('catalog project');const input={subject:context.subject,projectId:context.projectId,candidateId:header.candidateId},scopeProject={kind:'project' as const,id:context.target.projectId};
    let request:ChangeSet|null,native:StoredChange|null,preparation:ProjectActionReceipt|null,sourceState:SharedCandidateSource['state'],canReview:boolean,baseWriteVersion:number|null,derivation=false,sourceCanAdopt=true,sourceCanReject=true;
    const blockingReasons:string[]=[];
    let retainedSources:AnchorRetainedSource[]|undefined,indivisible=false,agentProvenance:Pick<SharedCandidateSummary,'authorKind'|'workbenchAgent'|'compensation'>={};
    if(header.source.kind==='outline'){
      if(!this.options.outline)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','outline source capability');const bundle=await this.options.outline.readBundle(input);peer(bundle,context);const intent=bundle.intent;
      sameHeader(header,{kind:'outline',applicationId:intent.applicationId,authorId:intent.actor.id,authorKey:intent.actor.key,createdAt:intent.createdAt,baseRevision:intent.expectation.expectedSnapshotRevision,sourceKey:intent.source.source.runId,runId:intent.source.source.runId,scope:{unit:'project',scope:scopeProject}});
      request=intent.request;native=bundle.native;preparation=bundle.preparation;sourceState=bundle.sourceState;canReview=bundle.canReview;baseWriteVersion=intent.expectation.expectedWriteVersion;
    }else if(header.source.kind==='screenplay'){
      if(!this.options.screenplay)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','screenplay source capability');const bundle=await this.options.screenplay.readBundle(input);peer(bundle,context);const intent=bundle.intent,producer=bundle.material.producer,p=bundle.material.progress.preparation;
      sameHeader(header,{kind:'screenplay',applicationId:intent?.applicationId??null,authorId:bundle.mapping.request.author.id,authorKey:intent?.actor.key??null,createdAt:intent?.createdAt??null,baseRevision:bundle.mapping.sourceRevision,sourceKey:p.key.candidateId,runId:producer.kind==='manual'?null:producer.runId,scope:{unit:'episode',scope:{kind:'episode',id:p.context.episode.id}}});
      const current=await this.options.screenplay.candidate(input);if(current.snapshotRevision!==context.stored.state.head.revision.number||current.writeVersion!==context.stored.writeVersion)throw new ProjectApplicationError('WRITE_VERSION_CONFLICT','screenplay detail changed');
      request=bundle.mapping.request;native=bundle.native??null;preparation=bundle.preparation;sourceState=producer.kind==='pending_generation'?'pending':current.sourceState;canReview=current.canReview;baseWriteVersion=intent?.expectation.expectedWriteVersion??null;sourceCanAdopt=current.canAdopt;sourceCanReject=current.canReject;blockingReasons.push(...current.blockingReasons);
    }else{
      const bundle=await this.options.workbench.readBundle(input);peer(bundle,context);const intent=bundle.intent,kind=intent?.source.kind??'unmanaged',runId=intent?.source.kind==='development'?intent.source.source.runId:null;
      const origin=intent?.source.kind==='manual'?intent.source.workbenchAgent:undefined;
      const compensation=intent?.source.kind==='manual'?intent.source.compensation:undefined;
      if(header.compensation&&!same(header.compensation,compensation))failed('catalog and original compensation provenance');
      if(header.workbenchAgent&&!same(header.workbenchAgent,origin)||header.authorKind!==undefined&&header.authorKind!==(intent?.actor.kind??bundle.native?.request.author.kind))failed('catalog and original agent provenance');
      if(origin)agentProvenance={authorKind:intent!.actor.kind,workbenchAgent:origin};
      if(compensation)agentProvenance={authorKind:intent!.actor.kind,compensation};
      if(intent?.source.kind==='manual'){retainedSources=intent.source.retainedSources;indivisible=!!intent.source.compensation||!!intent.source.castingSelection||!!intent.source.voiceCastingSelection||!!intent.source.appearanceReview||!!intent.source.generationPublication||!!intent.source.adoptedFrameReuse||!!intent.source.frameAssetSwitch;}
      sameHeader(header,{kind,applicationId:intent?.applicationId??null,authorId:intent?.actor.id??bundle.native!.request.author.id,authorKey:intent?.actor.key??null,createdAt:intent?.createdAt??null,baseRevision:intent?.expectation.expectedSnapshotRevision??bundle.native!.request.base_revision,sourceKey:runId,runId,scope:intent?{unit:'change',scope:scopeProject}:null});
      request=bundle.native?.request??intent?.request??null;native=bundle.native;preparation=bundle.preparation;sourceState=bundle.sourceState;canReview=bundle.canReview;baseWriteVersion=intent?.expectation.expectedWriteVersion??null;derivation=!!intent?.derivation;
    }
    // A later source read cannot upgrade the caller's captured, unmapped review authority.
    canReview=canReview&&context.principalId!==null;
    const status=native?.status??preparation?.status??'prepared';if(status!==header.status||header.managed!==(header.source.kind!=='unmanaged')||request&&request.id!==header.candidateId||header.operationCount!==null&&header.operationCount!==(request?.ops.length??0))failed('native candidate header');
    if(preparation&&(!native&&preparation.status!=='unchanged'||preparation.changeId!==header.candidateId))failed('original preparation proof');
    // Native preview and prepared_from_revision describe one actual execution, including a permitted rebase at adoption.
    const baseline=native?.prepared_from_revision??header.baseRevision,base=await this.options.snapshots.read({target:context.target,packageId:context.stored.state.head.package_id,revision:baseline});
    if(base.project.id!==context.target.projectId||base.package_id!==context.stored.state.head.package_id||base.revision.number!==baseline||base.revision.status!=='adopted')failed('native base snapshot tuple');
    const preview=native?.preview??(preparation?.status==='unchanged'?base:null),issues=native?.issues??preparation?.issues??[],warnings=native?.warnings??preparation?.warnings??[];
    if(preview&&(preview.project.id!==context.target.projectId||preview.package_id!==base.package_id))failed('native preview identity');
    const live=!!native&&native.status==='candidate'&&header.managed,readsCurrent=!live||readDependenciesCurrent(context.stored.state.head,request),lockAuthor=!live||!request?.ops.some(op=>['lock','unlock','unlock_line'].includes(op.op))||request.author.id===context.principalId;
    if(!header.managed)blockingReasons.push('SOURCE_POLICY_MISSING');if(!canReview)blockingReasons.push('REVIEW_PERMISSION_REQUIRED');if(!native&&status!=='unchanged')blockingReasons.push('PREPARATION_INCOMPLETE');
    if(!readsCurrent)blockingReasons.push('READ_DEPENDENCY_CHANGED');if(!lockAuthor)blockingReasons.push('LOCK_AUTHOR_REQUIRED');if(!preview)blockingReasons.push('PREVIEW_UNAVAILABLE');if(sourceState!=='current')blockingReasons.push(sourceState==='stale'?'SOURCE_STALE':sourceState==='pending'?'GENERATION_PROVENANCE_PENDING':'SOURCE_UNAVAILABLE');
    if(request&&request.ops.some(op=>op.op==='add'&&!StableId.safeParse(op.value['id']).success))blockingReasons.push('INVALID_ADD_ID');
    return {...(retainedSources!==undefined?{retainedSources}:{}),indivisible,summary:{...header,...agentProvenance,source:{...header.source,state:sourceState}},request,native,base,preview,baseWriteVersion,sourceState,canReview,canAdopt:live&&canReview&&readsCurrent&&lockAuthor&&!!preview&&sourceState==='current'&&sourceCanAdopt,canReject:live&&canReview&&sourceCanReject,issues,warnings,preparation,blockingReasons:[...new Set(blockingReasons)],derivation};
  }
}
