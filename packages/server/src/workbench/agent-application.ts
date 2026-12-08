import {z} from 'zod';
import {authorize,parseIdentity,type Permission,type SessionIdentity} from '@camery/access';
import {AgentError,type ToolContext} from '@camery/agents';
import {NativeShotSchema} from '@camery/ir/anchor-native-schema';
import {StoryboardWorkbenchSchema,storyboardWorkbenchMatches,STORYBOARD_WORKBENCH_BYTES} from '@camery/ir/storyboard-workbench';
import {ShotRevisionCommandSchema,prepareShotRevisionChange,type ShotRevisionEdit} from '@camery/ir/shot-revision';
import {WorkbenchPreviewResultSchema} from '@camery/ir/workbench';
import {submitChangeSet} from '@camery/versioning';
import type {ProjectApplication} from '../projects/application.js';
import type {ProjectApplicationOptions} from '../projects/options.js';
import {ProjectApplicationError,type CandidateIntent} from '../projects/intent-contracts.js';
import {projectIntentDigest} from '../projects/intent-store.js';
import {captureProjectCommand,projectCommandDigest} from '../projects/project-command-data.js';
import {projectPreview} from '../projects/projection.js';
import {WorkbenchAgentGrantSchema,WorkbenchAgentEditsSchema,WorkbenchAgentSubmitSchema,WorkbenchAgentInspectSchema,WorkbenchAgentEnvelopeSchema,WORKBENCH_AGENT_BYTES,type WorkbenchAgentGrant} from './agent-contracts.js';

export interface WorkbenchAgentApplicationOptions{
  grant:WorkbenchAgentGrant;
  project:Pick<ProjectApplication,'storyboardWorkbench'|'candidate'>;
  identities:ProjectApplicationOptions['identities'];versions:ProjectApplicationOptions['versions'];intents:ProjectApplicationOptions['intents'];newId:()=>string;
  /** Installed host resolves the real initiating session afresh on every call; the model never supplies it. */
  resolveSubject(context:Readonly<ToolContext>):Promise<SessionIdentity>;
}
function fields(input:unknown){const shot=NativeShotSchema.parse(input);return {shot:{id:shot.id,version:shot.version},sceneId:shot.scene_id,displayNo:shot.display_no??null,visualPurpose:shot.visual_purpose,action:shot.action,plannedSeconds:shot.duration.planned,continuityBreak:shot.continuity_break,productionTier:shot.production_tier??null,orderKey:shot.order_key};}
/** Trusted task-local producer. No human author, lock operation, arbitrary ChangeSet or generation endpoint is accepted. */
export class WorkbenchAgentApplication{
  readonly grant:Readonly<WorkbenchAgentGrant>;readonly grantDigest:string;readonly resourceIds:readonly string[];
  constructor(private readonly options:WorkbenchAgentApplicationOptions){
    this.grant=captureProjectCommand(WorkbenchAgentGrantSchema,options.grant,'workbench agent grant',8192);this.grantDigest=projectIntentDigest(this.grant);
    this.resourceIds=Object.freeze([...new Set([this.grant.query.episode.id,this.grant.query.rendition.id,...this.grant.shots.map(row=>row.id)])]);
  }
  private async authority(context:Readonly<ToolContext>,permission:Permission){
    const g=this.grant;context.signal.throwIfAborted();
    if(context.tenantId!==g.tenantId||context.projectId!==g.projectId||context.taskId!==g.taskId||context.objectIds.length!==this.resourceIds.length||!this.resourceIds.every(id=>context.objectIds.includes(id)))throw new AgentError('OBJECT_SCOPE_DENIED');
    const subject=parseIdentity(await this.options.resolveSubject(context));if(subject.userId!==g.subjectId)throw new AgentError('OBJECT_SCOPE_DENIED');authorize(subject,g.tenantId,g.projectId,permission);context.signal.throwIfAborted();
    const bound=await this.options.identities.resolve({tenantId:g.tenantId,projectId:g.projectId,kind:'agent_run',key:g.agentRunKey});context.signal.throwIfAborted();
    if(bound.scope.tenantId!==g.tenantId||bound.scope.projectId!==g.projectId||bound.versionKey.projectId!==g.query.expectedProjectId||bound.principal.kind!=='agent_run')throw new AgentError('OBJECT_SCOPE_DENIED');
    return {subject,bound,actor:{kind:'agent_run' as const,key:g.agentRunKey,id:bound.principal.id}};
  }
  /** Check the existing initiating session and agent mapping before the host allocates a model budget. No baseline rebase or source write. */
  async assertTaskAccess(context:Readonly<ToolContext>){await this.authority(context,'candidate:write');}
  private edits(input:unknown){const value=captureProjectCommand(WorkbenchAgentEditsSchema,input,'workbench agent edits',WORKBENCH_AGENT_BYTES);if(value.edits.some(edit=>!this.grant.shots.some(pin=>pin.id===edit.shot.id&&pin.version===edit.shot.version)))throw new AgentError('OBJECT_SCOPE_DENIED');return value;}
  private envelope(value:unknown,targetIds:readonly string[],limit=WORKBENCH_AGENT_BYTES){return captureProjectCommand(WorkbenchAgentEnvelopeSchema,{payload:JSON.stringify(captureProjectCommand(z.unknown(),value,'workbench agent complete payload',limit)),targetIds:[...targetIds]},'workbench agent complete envelope',limit);}
  private async source(context:Readonly<ToolContext>,authority:Awaited<ReturnType<WorkbenchAgentApplication['authority']>>){
    const g=this.grant,stored=await this.options.versions.read(authority.bound.versionKey);context.signal.throwIfAborted();
    if(!stored)throw new ProjectApplicationError('NOT_FOUND','workbench agent native project');
    if(stored.state.head.schema_version!=='0.9.0-draft'||stored.state.head.project.id!==g.query.expectedProjectId||stored.state.head.revision.number!==g.query.expectedSnapshotRevision||stored.writeVersion!==g.query.expectedWriteVersion)throw new ProjectApplicationError('CONFLICT','workbench agent fixed native baseline');
    const projection=captureProjectCommand(StoryboardWorkbenchSchema,await this.options.project.storyboardWorkbench({subject:authority.subject,projectId:g.projectId,command:g.query}),'workbench agent actual projection',STORYBOARD_WORKBENCH_BYTES);context.signal.throwIfAborted();
    if(!storyboardWorkbenchMatches(g.query,projection)||projection.digest!==g.projectionDigest||projection.rhythm.source.projectKey!==g.projectId||projection.rhythm.source.packageId!==stored.state.head.package_id||g.shots.some(pin=>!projection.rhythm.source.shots.some(shot=>shot.id===pin.id&&shot.version===pin.version)))throw new ProjectApplicationError('CONFLICT','workbench agent exact projection and selected shots');
    return {stored,projection};
  }
  async read(context:Readonly<ToolContext>){
    const authority=await this.authority(context,'project:read'),{projection}=await this.source(context,authority),ids=this.grant.shots.map(row=>row.id);
    return this.envelope({kind:'workbench_agent_fields',grantDigest:this.grantDigest,source:{query:this.grant.query,projectionDigest:projection.digest},shots:projection.rhythm.source.shots.filter(shot=>ids.includes(shot.id)).map(fields),locks:projection.locks.filter(lock=>ids.includes(lock.target)),coverage:'complete_editable_fields_only',mediaProof:'not_loaded',humanDecision:'pending'},ids);
  }
  private async plan(context:Readonly<ToolContext>,authority:Awaited<ReturnType<WorkbenchAgentApplication['authority']>>,edits:ShotRevisionEdit[]){
    const {stored,projection}=await this.source(context,authority),g=this.grant,applicationId='workbench-agent-'+this.grantDigest;
    const command=ShotRevisionCommandSchema.parse({...g.query,applicationId,projectionDigest:g.projectionDigest,edits});
    const request=prepareShotRevisionChange({head:stored.state.head,writeVersion:stored.writeVersion,projection,command,changeId:this.options.newId(),operationIds:edits.map(()=>this.options.newId()),authorId:authority.actor.id,authorKind:'agent_run'}).request;
    const evaluated=submitChangeSet(stored.state,request),preview=captureProjectCommand(WorkbenchPreviewResultSchema,projectPreview({state:stored.state,writeVersion:stored.writeVersion,result:evaluated,candidateId:request.id}),'workbench agent recoverable native preview',786432);
    // The original preparation ACK repeats issues/warnings. Refuse before storing an intent that could not be read back.
    captureProjectCommand(z.unknown(),{differences:preview.differences,issues:preview.issues,warnings:preview.warnings,preparation:{issues:preview.issues,warnings:preview.warnings}},'workbench agent complete receipt allowance',983040-65536);
    const differences=preview.differences.map(row=>({id:row.id,kind:row.kind,before:row.before?fields(row.before):null,after:row.after?fields(row.after):null}));
    // Allocation IDs are not creative intent and must not make an otherwise identical preview stale.
    const previewDigest=projectCommandDigest({grantDigest:this.grantDigest,edits,status:preview.status,differences},WORKBENCH_AGENT_BYTES,'workbench agent preview digest');
    const value={kind:'workbench_agent_preview',previewDigest,status:preview.status,source:{query:g.query,projectionDigest:g.projectionDigest},differences,issues:preview.issues,warnings:preview.warnings,humanDecision:'pending'};
    // Leave room for the candidate identity, original actor and bounded native blocking-reason metadata in the later ACK.
    const envelope=this.envelope(value,edits.map(row=>row.shot.id),WORKBENCH_AGENT_BYTES-8192);return {request,preview,previewDigest,envelope,applicationId};
  }
  async preview(input:unknown,context:Readonly<ToolContext>){const edits=this.edits(input),authority=await this.authority(context,'candidate:write');return (await this.plan(context,authority,edits.edits)).envelope;}
  private owned(intent:CandidateIntent,authority:Awaited<ReturnType<WorkbenchAgentApplication['authority']>>){
    const origin=intent.source.kind==='manual'?intent.source.workbenchAgent:undefined;
    if(!origin||origin.taskId!==this.grant.taskId||origin.agentRunKey!==this.grant.agentRunKey||origin.grantDigest!==this.grantDigest||intent.actor.kind!=='agent_run'||intent.actor.id!==authority.actor.id||intent.actor.key!==authority.actor.key||intent.target.tenantId!==authority.bound.versionKey.tenantId||intent.target.projectId!==authority.bound.versionKey.projectId||!intent.request||intent.request.ops.some(op=>op.op!=='replace'||op.collection!=='shots'||!this.grant.shots.some(pin=>pin.id===op.target)))throw new AgentError('OBJECT_SCOPE_DENIED');
    return origin;
  }
  private async actualCandidate(intent:CandidateIntent,authority:Awaited<ReturnType<WorkbenchAgentApplication['authority']>>,context:Readonly<ToolContext>){
    const origin=this.owned(intent,authority),actual=await this.options.project.candidate({subject:authority.subject,projectId:this.grant.projectId,candidateId:intent.changeId});context.signal.throwIfAborted();
    if(actual.candidateId!==intent.changeId||actual.applicationId!==intent.applicationId||actual.authorId!==authority.actor.id||actual.authorKey!==authority.actor.key)throw new ProjectApplicationError('STORAGE_FAILED','workbench agent actual candidate binding');
    return {actual,origin};
  }
  private async result(intent:CandidateIntent,authority:Awaited<ReturnType<WorkbenchAgentApplication['authority']>>,context:Readonly<ToolContext>){
    const {actual}=await this.actualCandidate(intent,authority,context);
    const ids=intent.request!.ops.flatMap(op=>op.op==='replace'?[op.target]:[]);
    return this.envelope({kind:'workbench_agent_candidate',candidateId:intent.changeId,applicationId:intent.applicationId,author:intent.actor,status:actual.status,snapshotRevision:actual.snapshotRevision,writeVersion:actual.writeVersion,differences:actual.differences.map(row=>({id:row.id,kind:row.kind,before:row.before?fields(row.before):null,after:row.after?fields(row.after):null})),issues:actual.issues,warnings:actual.warnings,blockingReasons:actual.blockingReasons,humanDecision:'pending'},ids);
  }
  async submit(input:unknown,context:Readonly<ToolContext>){
    const command=captureProjectCommand(WorkbenchAgentSubmitSchema,input,'workbench agent submission',WORKBENCH_AGENT_BYTES),edits=this.edits({edits:command.edits}),authority=await this.authority(context,'candidate:write'),g=this.grant;
    const applicationId='workbench-agent-'+this.grantDigest,toolRequestDigest=projectIntentDigest({operation:'submitCandidate',grantDigest:this.grantDigest}),commandDigest=projectIntentDigest({grantDigest:this.grantDigest,actor:authority.actor,command,toolRequestDigest}),scope={tenantId:g.tenantId,projectId:g.projectId};
    let intent=await this.options.intents.findCandidate({scope,applicationId});context.signal.throwIfAborted();
    if(intent){this.owned(intent,authority);if(intent.commandDigest!==commandDigest)throw new ProjectApplicationError('CONFLICT','workbench agent original task submission');}
    else{const plan=await this.plan(context,authority,edits.edits);if(plan.preview.status!=='candidate'||plan.previewDigest!==command.previewDigest)throw new ProjectApplicationError('CONFLICT','workbench agent explicit original preview');
      intent=await this.options.intents.putCandidate({version:1,scope,applicationId,actor:authority.actor,target:authority.bound.versionKey,commandDigest,expectation:{expectedSnapshotRevision:g.query.expectedSnapshotRevision,expectedWriteVersion:g.query.expectedWriteVersion},changeId:plan.request.id,request:plan.request,source:{kind:'manual',workbenchAgent:{version:1,taskId:g.taskId,agentRunKey:g.agentRunKey,grantDigest:this.grantDigest,previewDigest:plan.previewDigest,toolRequestDigest}}});}
    this.owned(intent,authority);
    // Persist original intent first. Replay restores its receipt before consulting any later source or allocating new IDs.
    if(!await this.options.intents.readPreparationReceipt({scope,applicationId}))await this.options.versions.submitWithReceipt(intent.target,intent.request!,{expectation:intent.expectation,newId:this.options.newId},this.options.intents.preparationReceiptWriter(intent));
    return this.result(intent,authority,context);
  }
  async inspect(input:unknown,context:Readonly<ToolContext>){
    const query=captureProjectCommand(WorkbenchAgentInspectSchema,input,'workbench agent candidate address',1024),authority=await this.authority(context,'project:read'),scope={tenantId:this.grant.tenantId,projectId:this.grant.projectId},applicationId='workbench-agent-'+this.grantDigest;
    const intent=query.candidateId?await this.options.intents.candidateForChange({scope,changeId:query.candidateId}):await this.options.intents.findCandidate({scope,applicationId});context.signal.throwIfAborted();
    if(!intent)return this.envelope({kind:'workbench_agent_submission_unresolved',applicationId,humanDecision:'pending'},this.grant.shots.map(row=>row.id));return this.result(intent,authority,context);
  }
  /** Host-only address read: native differences stay in the existing detail reader, not in a second large task receipt. */
  async inspectOriginalPointer(context:Readonly<ToolContext>){
    const authority=await this.authority(context,'project:read'),scope={tenantId:this.grant.tenantId,projectId:this.grant.projectId},applicationId='workbench-agent-'+this.grantDigest;
    const intent=await this.options.intents.findCandidate({scope,applicationId});context.signal.throwIfAborted();
    if(!intent)return {kind:'workbench_agent_submission_unresolved' as const,applicationId,humanDecision:'pending' as const};
    const {actual,origin}=await this.actualCandidate(intent,authority,context);
    return {kind:'workbench_agent_candidate' as const,candidateId:actual.candidateId,applicationId,author:intent.actor,workbenchAgent:origin,status:actual.status,snapshotRevision:actual.snapshotRevision,writeVersion:actual.writeVersion};
  }
}
