import {StableId} from '@camery/ir';
import {submitChangeSet} from '@camery/versioning';
import type {StoredVersionState} from '@camery/versioning/node';
import {ProjectApplicationError} from '../intent-contracts.js';
import type {CandidateIntentBody} from '../intent-contracts.js';
import {VersioningError} from '@camery/versioning';
import {StoryboardWorkbenchQuerySchema,StoryboardWorkbenchSchema,STORYBOARD_WORKBENCH_BYTES} from '@camery/ir/storyboard-workbench';
import {collectStoryboardWorkbench} from '../storyboard-workbench-source.js';
import {ShotStructureError} from '@camery/ir/shot-structure';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {assertNewFrameDraftSource,assertExistingFrameDraftSource} from '../workbench-frame-draft-source.js';
import {captureProjectCommand,projectCommandDigest} from '../project-command-data.js';
import {WorkbenchDraftPutSchema,WorkbenchDraftListQuerySchema,WorkbenchDraftReceiptLookupSchema,WORKBENCH_DRAFT_COMMAND_BYTES} from '@camery/ir/workbench-draft';
import {draftCapture,WorkbenchDraftError} from '../../workbench/draft-data.js';
import {assertNewWorkbenchDraftSource,assertNewWorkbenchDraftStructureIds,assertExistingWorkbenchDraftSource} from '../workbench-draft-source.js';
import {WorkbenchCompensationDraftCreateSchema,WorkbenchCompensationPlanSchema,WORKBENCH_COMPENSATION_BYTES} from '@camery/ir/workbench-compensation';
import {previewShotFieldCompensation,selectedCompensationEdits} from '@camery/versioning';
import {prepareCompensationRequest} from '../../workbench/compensation-change.js';
import type {WorkbenchDraft} from '@camery/ir/workbench-draft';
import {WorkbenchDraftPreviewQuerySchema} from '@camery/ir/workbench-draft-preview';
import {previewWorkbenchDraft} from '../workbench-draft-preview.js';
import {WorkbenchLayoutContextSchema,WorkbenchLayoutPutSchema,WorkbenchLayoutReceiptLookupSchema,WORKBENCH_LAYOUT_COMMAND_BYTES} from '@camery/ir/workbench-layout';
import {assertWorkbenchLayoutSource} from '../workbench-layout-source.js';
import {WorkbenchDraftCandidateSubmitSchema,WorkbenchDraftCandidateQuerySchema,WorkbenchDraftCandidateReceiptLookupSchema,type WorkbenchDraftCandidateSubmit} from '@camery/ir/workbench-draft-candidate';
import {compileRawShotStructure} from '@camery/ir/shot-structure-form-command';
import {WorkbenchDraftLifecycleCommandSchema,WorkbenchDraftLifecycleReceiptLookupSchema,type WorkbenchDraftLifecycleOperation} from '@camery/ir/workbench-draft-lifecycle';
import {expectation} from './shared.js';
import type {Context} from './shared.js';
import {MediaPublicationApplication} from './media-publication.js';
import type {ProjectApplicationBase} from './base.js';

export class WorkbenchDraftsApplication extends MediaPublicationApplication{
  protected async prepareCompensationDraftOwned(authority:Awaited<ReturnType<ProjectApplicationBase['authority']>>,command:WorkbenchDraftCandidateSubmit,draft:Extract<WorkbenchDraft,{kind:'content'}>){
    if(!draft.origin||draft.body.kind!=='shot_fields'||draft.body.form||!draft.body.edits.length)throw new ProjectApplicationError('INVALID_INPUT','complete immutable compensation draft required');
    if(!this.options.versions.readForUpdateInTransaction)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','compensation adoption transaction capability unavailable');
    const stored=await this.read(authority.versionKey);this.checkBase(stored,command);
    let selected:ReturnType<typeof selectedCompensationEdits>;
    try{
      const plan=captureProjectCommand(WorkbenchCompensationPlanSchema,previewShotFieldCompensation(stored.state,draft.origin.originalChangeId,stored.writeVersion),'compensation candidate actual original/current conditions',WORKBENCH_COMPENSATION_BYTES);
      if(projectCommandDigest(plan,WORKBENCH_COMPENSATION_BYTES,'compensation candidate original plan')!==draft.origin.planDigest)throw new ProjectApplicationError('CONFLICT','compensation plan changed; prepare a new explicit draft');
      selected=selectedCompensationEdits(plan,draft.origin.itemIds);
    }catch(problem){if(problem instanceof VersioningError)throw new ProjectApplicationError(problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':problem.code==='MISSING_CHANGE'?'NOT_FOUND':'CONFLICT','compensation original/current inverse conditions');throw problem;}
    if(!jsonEqual(selected.edits,draft.body.edits))throw new ProjectApplicationError('CONFLICT','compensation complete inverse draft differs from current historical conditions');
    const request=prepareCompensationRequest(stored,selected.edits,authority.actor.id,this.options.newId);this.manualPolicy(request,stored);
    const result=submitChangeSet(stored.state,request);if(result.status!=='candidate')throw new ProjectApplicationError('CONFLICT','compensation native graph, history or locks changed');this.recoverableCandidateBudget(stored,request,result);
    const source={kind:'manual' as const,compensation:draft.origin,authorDraft:{draftId:draft.draftId,draftRevision:draft.draftRevision,bodyDigest:draft.bodyDigest,bodyKind:'shot_fields' as const}};
    const saved=await this.options.intents.putCandidate({version:1,scope:authority.scope,applicationId:command.applicationId,actor:authority.actor,target:authority.versionKey,commandDigest:this.digest(authority,'author-draft-submit',command),source,expectation:expectation(command),changeId:request.id,request} satisfies CandidateIntentBody,this.draftCandidateRegistration(authority,command));
    return this.finishCandidate({subject:authority.subject,projectId:authority.scope.projectId},saved);
  }
  protected layoutStore(){const store=this.options.workbenchLayouts;if(!store)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','author layout store unavailable');return store;}
  protected draftLifecycleStore(){const store=this.options.workbenchDraftLifecycle;if(!store)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','author draft lifecycle store unavailable');return store;}
  async mutateWorkbenchDraft(input:Context&{draftId:string;operation:WorkbenchDraftLifecycleOperation;requestKey:string;command:unknown}){const authority=await this.authority(input,'candidate:write'),command=draftCapture(WorkbenchDraftLifecycleCommandSchema,input.command,1024);return this.draftLifecycleStore().mutate(this.draftAuthority(authority),input.draftId,input.operation,input.requestKey,command,this.options.now??(()=>new Date().toISOString()));}
  async readWorkbenchDraftLifecycleReceipt(input:Context&{command:unknown}){const authority=await this.authority(input,'project:read'),command=draftCapture(WorkbenchDraftLifecycleReceiptLookupSchema,input.command,1024),receipt=await this.draftLifecycleStore().lookup(this.draftAuthority(authority),command.operation,command.key,command.expectedDigest);return receipt?{contractVersion:1 as const,state:'confirmed' as const,receipt}:{contractVersion:1 as const,state:'unresolved' as const,operation:command.operation,key:command.key};}
  async listWorkbenchDraftCandidates(input:Context&{draftId:string;command:unknown}){const authority=await this.authority(input,'project:read'),command=draftCapture(WorkbenchDraftCandidateQuerySchema,input.command,8192);return this.draftCandidateStore().list(this.draftAuthority(authority),input.draftId,command);}
  async readWorkbenchDraftCandidatePreparation(input:Context&{draftId:string;command:unknown}){const authority=await this.authority(input,'project:read'),command=draftCapture(WorkbenchDraftCandidateSubmitSchema,input.command,4096);if(command.draftId!==input.draftId||command.expectedProjectId!==authority.versionKey.projectId)throw new ProjectApplicationError('INVALID_INPUT','original draft candidate command target');const existing=await this.existing(authority,command.applicationId,this.digest(authority,'author-draft-submit',command));if(!existing)throw new ProjectApplicationError('NOT_FOUND','original author draft candidate intent');return this.candidate({subject:authority.subject,projectId:authority.scope.projectId,candidateId:existing.changeId});}
  async readWorkbenchDraftSubmitReceipt(input:Context&{command:unknown}){const authority=await this.authority(input,'project:read'),command=draftCapture(WorkbenchDraftCandidateReceiptLookupSchema,input.command,4096),link=await this.draftCandidateStore().lookup(this.draftAuthority(authority),command.key);if(!link)return {contractVersion:1 as const,state:'unresolved' as const,operation:'draft_submit' as const,key:command.key};if(command.expectedDigest!==undefined&&command.expectedDigest!==link.commandDigest)throw new WorkbenchDraftError('IDEMPOTENCY_CONFLICT','original draft submit receipt digest');const intent=await this.existing(authority,link.submit.applicationId,link.commandDigest);if(!intent||intent.changeId!==link.candidateId)throw new ProjectApplicationError('STORAGE_FAILED','atomic candidate link intent');return {contractVersion:1 as const,state:'confirmed' as const,link,candidate:await this.candidate({subject:authority.subject,projectId:authority.scope.projectId,candidateId:link.candidateId})};}
  async submitWorkbenchDraftCandidate(input:Context&{draftId:string;requestKey:string;command:unknown}){
    const authority=await this.authority(input,'candidate:write'),command=draftCapture(WorkbenchDraftCandidateSubmitSchema,input.command,4096);if(command.draftId!==input.draftId||command.applicationId!==input.requestKey||command.expectedProjectId!==authority.versionKey.projectId)throw new ProjectApplicationError('INVALID_INPUT','draft submit original request identity');
    const existing=await this.existing(authority,command.applicationId,this.digest(authority,'author-draft-submit',command));if(existing)return this.finishCandidate({subject:authority.subject,projectId:authority.scope.projectId},existing);
    if(await this.draftCandidateStore().lookup(this.draftAuthority(authority),command.applicationId))throw new ProjectApplicationError('STORAGE_FAILED','registered draft candidate intent is missing; never allocate a replacement identity');
    const draft=await this.draftStore().read(this.draftAuthority(authority),command.draftId);if(!draft)throw new WorkbenchDraftError('NOT_FOUND','author draft for candidate');if(draft.archivedAt!==null)throw new WorkbenchDraftError('DRAFT_ARCHIVED','archived draft cannot submit a new candidate');
    if(draft.draftRevision!==command.expectedDraftRevision||draft.bodyDigest!==command.bodyDigest||draft.base.projectId!==command.expectedProjectId||draft.base.snapshotRevision!==command.expectedSnapshotRevision||draft.base.writeVersion!==command.expectedWriteVersion)throw new WorkbenchDraftError('DRAFT_CONFLICT','complete saved draft and exact native baseline');
    if(draft.kind!=='content')throw new WorkbenchDraftError('INVALID_INPUT','generation drafts cannot submit native content candidates');if(draft.origin)return this.prepareCompensationDraftOwned(authority,command,draft);
    const origin={draftId:draft.draftId,draftRevision:draft.draftRevision,bodyDigest:draft.bodyDigest,bodyKind:draft.body.kind},submitted={command,origin},context={subject:authority.subject,projectId:authority.scope.projectId},query={expectedProjectId:draft.base.projectId,expectedSnapshotRevision:draft.base.snapshotRevision,expectedWriteVersion:draft.base.writeVersion,episode:draft.contextRef.episode,rendition:draft.contextRef.rendition,timing:draft.base.timing};
    if(draft.body.kind==='shot_fields'){if(draft.body.form||!draft.body.edits.length)throw new ProjectApplicationError('INVALID_INPUT','apply or discard unfinished field form before submitting the complete draft');return this.prepareShotRevisionsOwned({...context,command:{...query,applicationId:command.applicationId,projectionDigest:draft.base.projectionDigest,edits:draft.body.edits}},submitted);}
    const stored=await this.read(authority.versionKey);this.checkBase(stored,command);const rhythm=this.rhythmReport(authority.scope.projectId,stored,query),body=collectStoryboardWorkbench(stored,query,rhythm),projection=captureProjectCommand(StoryboardWorkbenchSchema,{...body,digest:projectCommandDigest(body,STORYBOARD_WORKBENCH_BYTES)},'actual saved structure candidate source',STORYBOARD_WORKBENCH_BYTES);assertNewWorkbenchDraftSource(draft,projection);let nativeCommand;try{nativeCommand=compileRawShotStructure(projection,draft.body.form,command.applicationId);}catch(problem){if(problem instanceof ShotStructureError)throw new ProjectApplicationError(problem.code,'saved structure form '+problem.context);throw problem;}return this.prepareShotStructureOwned({...context,command:nativeCommand},submitted);
  }
  async readWorkbenchLayout(input:Context&{command:unknown}){const authority=await this.authority(input,'project:read'),command=draftCapture(WorkbenchLayoutContextSchema,input.command,1024),layout=await this.layoutStore().read(this.draftAuthority(authority),command);if(!layout)throw new WorkbenchDraftError('NOT_FOUND','author layout');return layout;}
  async readWorkbenchLayoutReceipt(input:Context&{command:unknown}){const authority=await this.authority(input,'project:read'),command=draftCapture(WorkbenchLayoutReceiptLookupSchema,input.command,1024),receipt=await this.layoutStore().lookup(this.draftAuthority(authority),command.key,command.expectedDigest);return receipt?{contractVersion:1 as const,state:'confirmed' as const,receipt}:{contractVersion:1 as const,state:'unresolved' as const,operation:'layout_put' as const,key:command.key};}
  async putWorkbenchLayout(input:Context&{requestKey:string;command:unknown}){const authority=await this.authority(input,'candidate:write'),command=draftCapture(WorkbenchLayoutPutSchema,input.command,WORKBENCH_LAYOUT_COMMAND_BYTES);return this.layoutStore().put(this.draftAuthority(authority),input.requestKey,command,this.options.now??(()=>new Date().toISOString()),async(next,client)=>{const read=this.options.versions.readInTransaction;if(!read)throw new WorkbenchDraftError('STORAGE_FAILED','transactional layout source reader unavailable');const stored=await read.call(this.options.versions,client,authority.versionKey);if(!stored)throw new WorkbenchDraftError('NOT_FOUND','native layout project');assertWorkbenchLayoutSource(next,stored);});}
  async readWorkbenchDraft(input:Context&{draftId:string}){const authority=await this.authority(input,'project:read'),value=await this.draftStore().read(this.draftAuthority(authority),input.draftId);if(!value)throw new ProjectApplicationError('NOT_FOUND','author draft');return value;}
  async previewWorkbenchDraft(input:Context&{draftId:string;command:unknown}){const authority=await this.authority(input,'project:read'),command=draftCapture(WorkbenchDraftPreviewQuerySchema,input.command,8192),draft=await this.draftStore().read(this.draftAuthority(authority),input.draftId);if(!draft)throw new WorkbenchDraftError('NOT_FOUND','saved comparison draft');if(draft.kind==='content'&&draft.origin)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','compensation draft requires its conditional preview flow');const stored=await this.read(authority.versionKey);return previewWorkbenchDraft(draft,stored,command);}
  async listWorkbenchDrafts(input:Context&{command:unknown}){const authority=await this.authority(input,'project:read'),command=draftCapture(WorkbenchDraftListQuerySchema,input.command,8192);return this.draftStore().list(this.draftAuthority(authority),command);}
  async readWorkbenchDraftReceipt(input:Context&{command:unknown}){const authority=await this.authority(input,'project:read'),command=draftCapture(WorkbenchDraftReceiptLookupSchema,input.command,8192),value=await this.draftStore().lookup(this.draftAuthority(authority),command.key,command.expectedDigest);return value?{contractVersion:1 as const,state:'confirmed' as const,receipt:value}:{contractVersion:1 as const,state:'unresolved' as const,operation:'draft_put' as const,key:command.key};}
  async putWorkbenchDraft(input:Context&{draftId:string;requestKey:string;command:unknown}){
    const authority=await this.authority(input,'candidate:write'),command=draftCapture(WorkbenchDraftPutSchema,input.command,WORKBENCH_DRAFT_COMMAND_BYTES);
    if(command.kind==='content'&&command.origin)throw new WorkbenchDraftError('INVALID_INPUT','compensation origin is server-owned; use the original compensation creation flow');
    return this.draftStore().put(this.draftAuthority(authority),input.draftId,input.requestKey,command,this.options.now??(()=>new Date().toISOString()),async(next,previous,client)=>{
      try{
        const read=this.options.versions.readInTransaction;if(!read)throw new WorkbenchDraftError('STORAGE_FAILED','transactional draft source reader unavailable');const stored=await read.call(this.options.versions,client,authority.versionKey);if(!stored)throw new WorkbenchDraftError('NOT_FOUND','original native project');if(previous){if(next.kind==='generation')assertExistingFrameDraftSource(next,stored);else assertExistingWorkbenchDraftSource(next,stored);return;}
        this.checkBase(stored,{expectedSnapshotRevision:next.base.snapshotRevision,expectedWriteVersion:next.base.writeVersion});
          if(next.kind==='generation'){const context=this.shotFrameContext(authority.scope.projectId,stored,{expectedProjectId:next.base.projectId,expectedSnapshotRevision:next.base.snapshotRevision,expectedWriteVersion:next.base.writeVersion,...next.body.source});assertNewFrameDraftSource(next,context,stored);return;}
        const query=StoryboardWorkbenchQuerySchema.parse({expectedProjectId:next.base.projectId,expectedSnapshotRevision:next.base.snapshotRevision,expectedWriteVersion:next.base.writeVersion,episode:next.contextRef.episode,rendition:next.contextRef.rendition,timing:next.base.timing}),rhythm=this.rhythmReport(authority.scope.projectId,stored,query),body=collectStoryboardWorkbench(stored,query,rhythm),projection=captureProjectCommand(StoryboardWorkbenchSchema,{...body,digest:projectCommandDigest(body,STORYBOARD_WORKBENCH_BYTES)},'original author draft source',STORYBOARD_WORKBENCH_BYTES);
        assertNewWorkbenchDraftSource(next,projection);assertNewWorkbenchDraftStructureIds(next,stored);
      }catch(problem){if(problem instanceof WorkbenchDraftError)throw problem;if(problem instanceof ProjectApplicationError)throw new WorkbenchDraftError(problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':problem.code==='NOT_FOUND'?'NOT_FOUND':problem.code==='STORAGE_FAILED'?'STORAGE_FAILED':problem.code==='INVALID_INPUT'?'INVALID_INPUT':'DRAFT_CONFLICT',problem.operation);throw problem;}
    });
  }
  async createWorkbenchCompensationDraft(input:Context&{candidateId:string;requestKey:string;command:unknown}){
    const authority=await this.authority(input,'candidate:write'),command=captureProjectCommand(WorkbenchCompensationDraftCreateSchema,input.command,'compensation draft original creation',65536),originalChangeId=captureProjectCommand(StableId,input.candidateId,'compensation draft original change',1024),store=this.draftStore(),scope=this.draftAuthority(authority);
    if(command.expectedProjectId!==authority.versionKey.projectId||command.requestKey!==input.requestKey)throw new WorkbenchDraftError('INVALID_INPUT','compensation draft project/key binding');
    const confirm=(receipt:NonNullable<Awaited<ReturnType<typeof store.lookup>>>)=>{
      const d=receipt.draft;
      if(receipt.requestKey!==command.requestKey||d.draftId!==command.draftId||d.kind!=='content'||!d.origin||d.origin.originalChangeId!==originalChangeId||d.origin.planDigest!==command.planDigest||!jsonEqual([...d.origin.itemIds].sort(),[...command.itemIds].sort())||d.base.projectId!==command.expectedProjectId||d.base.snapshotRevision!==command.expectedSnapshotRevision||d.base.writeVersion!==command.expectedWriteVersion||d.base.projectionDigest!==command.projectionDigest||d.base.timing!==command.timing||!jsonEqual(d.contextRef.episode,command.episode)||!jsonEqual(d.contextRef.rendition,command.rendition)||d.contextRef.scope.kind!=='episode'||d.contextRef.scope.id!==command.episode.id||d.contextRef.focusObjectId!==null)throw new WorkbenchDraftError('IDEMPOTENCY_CONFLICT','original compensation draft request');
      return receipt;
    };
    const original=await store.lookup(scope,command.requestKey);if(original)return confirm(original);
    const derive=(stored:StoredVersionState)=>{
      this.checkBase(stored,command);
      const query=StoryboardWorkbenchQuerySchema.parse({expectedProjectId:command.expectedProjectId,expectedSnapshotRevision:command.expectedSnapshotRevision,expectedWriteVersion:command.expectedWriteVersion,episode:command.episode,rendition:command.rendition,timing:command.timing}),rhythm=this.rhythmReport(authority.scope.projectId,stored,query),body=collectStoryboardWorkbench(stored,query,rhythm),projection=captureProjectCommand(StoryboardWorkbenchSchema,{...body,digest:projectCommandDigest(body,STORYBOARD_WORKBENCH_BYTES)},'compensation draft complete source projection',STORYBOARD_WORKBENCH_BYTES);
      if(projection.digest!==command.projectionDigest)throw new WorkbenchDraftError('DRAFT_CONFLICT','compensation draft original projection');
      const plan=captureProjectCommand(WorkbenchCompensationPlanSchema,previewShotFieldCompensation(stored.state,originalChangeId,stored.writeVersion),'compensation draft complete history conditions',WORKBENCH_COMPENSATION_BYTES);
      if(projectCommandDigest(plan,WORKBENCH_COMPENSATION_BYTES,'compensation draft plan digest')!==command.planDigest)throw new WorkbenchDraftError('DRAFT_CONFLICT','compensation plan changed; preview again');
      const selected=selectedCompensationEdits(plan,command.itemIds);
      if(selected.edits.some(edit=>!projection.rhythm.source.shots.some(shot=>shot.id===edit.shot.id&&shot.version===edit.shot.version)))throw new WorkbenchDraftError('DRAFT_CONFLICT','select compensation fields within the explicitly read episode/rendition');
      const evaluated=submitChangeSet(stored.state,prepareCompensationRequest(stored,selected.edits,authority.principal.id,this.options.newId));
      if(evaluated.status!=='candidate')throw new WorkbenchDraftError('DRAFT_CONFLICT','selected inverse requires a valid current native preview');
      const put=draftCapture(WorkbenchDraftPutSchema,{kind:'content',expectedDraftRevision:null,contextRef:{scope:{kind:'episode',id:command.episode.id},episode:command.episode,rendition:command.rendition,focusObjectId:null},base:{projectId:command.expectedProjectId,packageId:projection.rhythm.source.packageId,snapshotRevision:command.expectedSnapshotRevision,writeVersion:command.expectedWriteVersion,projectionDigest:projection.digest,timing:command.timing},baseRevisions:projection.readSet,origin:{kind:'compensation',version:1,originalChangeId,planDigest:command.planDigest,itemIds:selected.itemIds},body:{kind:'shot_fields',edits:selected.edits,form:null}},WORKBENCH_DRAFT_COMMAND_BYTES);
      return {put,projection};
    };
    const normalize=(problem:unknown):never=>{if(problem instanceof WorkbenchDraftError)throw problem;if(problem instanceof ProjectApplicationError)throw new WorkbenchDraftError(problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':problem.code==='NOT_FOUND'?'NOT_FOUND':problem.code==='STORAGE_FAILED'?'STORAGE_FAILED':'DRAFT_CONFLICT',problem.operation);if(problem instanceof VersioningError)throw new WorkbenchDraftError(problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':problem.code==='MISSING_CHANGE'?'NOT_FOUND':'DRAFT_CONFLICT','original compensation history/selection');throw problem;};
    try{
      const prepared=derive(await this.read(authority.versionKey));
      const receipt=await store.put(scope,command.draftId,command.requestKey,prepared.put,this.options.now??(()=>new Date().toISOString()),async(next,previous,client)=>{
        try{
          if(previous||next.kind!=='content'||!next.origin)throw new WorkbenchDraftError('DRAFT_CONFLICT','compensation drafts are immutable server-derived originals');
          const read=this.options.versions.readInTransaction;if(!read)throw new WorkbenchDraftError('STORAGE_FAILED','transactional compensation source reader unavailable');const stored=await read.call(this.options.versions,client,authority.versionKey);if(!stored)throw new WorkbenchDraftError('NOT_FOUND','compensation native source');
          const actual=derive(stored),expected=actual.put;
          if(expected.kind!=='content'||!jsonEqual(next.contextRef,expected.contextRef)||!jsonEqual(next.base,expected.base)||!jsonEqual(next.baseRevisions,expected.baseRevisions)||!jsonEqual(next.origin,expected.origin)||!jsonEqual(next.body,expected.body))throw new WorkbenchDraftError('DRAFT_CONFLICT','compensation exact server-derived inverse conditions');
          assertNewWorkbenchDraftSource(next,actual.projection);
        }catch(problem){normalize(problem);}
      });
      return confirm(receipt);
    }catch(problem){const winner=await store.lookup(scope,command.requestKey);if(winner)return confirm(winner);return normalize(problem);}
  }
}
