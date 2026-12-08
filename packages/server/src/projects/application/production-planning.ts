import {z} from 'zod';
import {ChangeSet} from '@camery/ir';
import {WorkbenchPreviewResultSchema} from '@camery/ir/workbench';
import {submitChangeSet,prepareShotStructureReadSet} from '@camery/versioning';
import type {StoredVersionState} from '@camery/versioning/node';
import {ProjectApplicationError} from '../intent-contracts.js';
import type {CandidateIntent,CandidateIntentBody} from '../intent-contracts.js';
import {projectPreview} from '../projection.js';
import {VersioningError} from '@camery/versioning';
import {DirectorSceneQuerySchema,DirectorPlanError,DIRECTOR_SCENE_CONTEXT_BYTES,type DirectorSceneQuery} from '@camery/ir/director-plan';
import {prepareDirectorSceneContext,DirectorSceneContextSchema} from '@camery/ir/director-scene-context';
import {DirectorNativePrepareCommandSchema,prepareNativeDirectorPlanChange} from '@camery/ir/director-native-prepare';
import {BlockingContextQuerySchema,BlockingPlanError,BLOCKING_CONTEXT_BYTES,type BlockingContextQuery} from '@camery/ir/blocking-plan';
import {prepareBlockingContext,BlockingContextSchema} from '@camery/ir/blocking-context';
import {BlockingNativePrepareCommandSchema,prepareNativeBlockingPlanChange} from '@camery/ir/blocking-native-prepare';
import {ShotBlockingQuerySchema,ShotBlockingContextSchema,prepareShotBlockingContext,SHOT_BLOCKING_CONTEXT_BYTES,type ShotBlockingQuery} from '@camery/ir/shot-blocking-context';
import {ShotBlockingPrepareCommandSchema,prepareNativeShotBlockingChange} from '@camery/ir/shot-blocking-prepare';
import {StoryboardNativePrepareCommandSchema,prepareNativeStoryboardChange,StoryboardPreparationError} from '@camery/ir/storyboard-native-prepare';
import {ShotCardSearchQuerySchema} from '@camery/ir/shot-cards';
import {ShotCardContextQuerySchema,ShotCardContextSchema,prepareShotCardContext,ShotCardSelectionError,SHOT_CARD_CONTEXT_BYTES,type ShotCardContextQuery} from '@camery/ir/shot-card-context';
import {ShotCardPrepareCommandSchema,prepareNativeShotCardChange} from '@camery/ir/shot-card-prepare';
import {ModeCapabilityCatalogSchema,ModelShootabilityQuerySchema,ModelShootabilityReportSchema,MODEL_SHOOTABILITY_REPORT_BYTES} from '@camery/ir/model-shootability';
import {analyzeModelShootability,ModelShootabilityError} from '@camery/script/model-shootability';
import {collectModelShootabilitySource} from '../model-shootability-source.js';
import {RhythmQuerySchema,RhythmReportSchema,RhythmError,projectRhythmStrip,RHYTHM_REPORT_BYTES} from '@camery/ir/rhythm-strip';
import {collectRhythmSource} from '../rhythm-source.js';
import {StoryboardWorkbenchQuerySchema,StoryboardWorkbenchSchema,STORYBOARD_WORKBENCH_BYTES} from '@camery/ir/storyboard-workbench';
import {collectStoryboardWorkbench} from '../storyboard-workbench-source.js';
import {ShotStructureCommandSchema,ShotStructureEvidenceSchema,ShotStructureError,prepareShotStructureRequest,shotStructureQuery} from '@camery/ir/shot-structure';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {ShotRevisionCommandSchema,ShotRevisionError,prepareShotRevisionChange,shotRevisionQuery} from '@camery/ir/shot-revision';
import {RhythmNativePrepareCommandSchema,rhythmQueryFromCommand,prepareNativeRhythmChange} from '@camery/ir/rhythm-native-prepare';
import {RhythmPlanError} from '@camery/ir/rhythm-plan';
import {ShotFrameQuerySchema,ShotFrameContextSchema,prepareShotFrameContext,SHOT_FRAME_CONTEXT_BYTES} from '@camery/ir/shot-frame-context';
import type {ShotFrameQuery} from '@camery/ir/shot-frame-context';
import {ShotFramePromptQuerySchema,ShotFramePromptResultSchema,SHOT_FRAME_PROMPT_QUERY_BYTES,SHOT_FRAME_PROMPT_RESULT_BYTES,SHOT_FRAME_COMPILER_VERSION,shotFramePromptMatches} from '@camery/ir/shot-frame-prompt';
import {ModelError} from '@camery/model-modes';
import {captureProjectCommand,projectCommandDigest} from '../project-command-data.js';
import {capture,expectation} from './shared.js';
import type {Context,DraftSubmission} from './shared.js';
import {AnchorsAppearanceApplication} from './anchors-appearance.js';
import type {ProjectApplicationBase} from './base.js';

export class ProductionPlanningApplication extends AnchorsAppearanceApplication{
  async readDirectorSceneContext(input:Context&{command:unknown}){
    const query=capture(DirectorSceneQuerySchema,input.command),authority=await this.authority(input,'project:read'),stored=await this.read(authority.versionKey);this.checkBase(stored,query);if(stored.state.head.schema_version!=='0.9.0-draft')throw new ProjectApplicationError('SCHEMA_UPGRADE_REQUIRED','director scene source');
    return this.directorContext(authority.scope.projectId,stored,query);
  }
  async readBlockingContext(input:Context&{command:unknown}){
    const query=capture(BlockingContextQuerySchema,input.command),authority=await this.authority(input,'project:read'),stored=await this.read(authority.versionKey);this.checkBase(stored,query);if(stored.state.head.schema_version!=='0.9.0-draft')throw new ProjectApplicationError('SCHEMA_UPGRADE_REQUIRED','blocking source');
    return this.blockingContext(authority.scope.projectId,stored,query);
  }
  protected blockingContext(projectKey:string,stored:StoredVersionState,query:BlockingContextQuery){
    try{const body=prepareBlockingContext({projectKey,head:stored.state.head,writeVersion:stored.writeVersion,packageDigest:projectCommandDigest(stored.state.head,67_108_864,'blocking actual native snapshot'),query});return captureProjectCommand(BlockingContextSchema,{...body,digest:projectCommandDigest(body,BLOCKING_CONTEXT_BYTES)},'complete blocking source',BLOCKING_CONTEXT_BYTES);}
    catch(problem){if(!(problem instanceof BlockingPlanError))throw problem;throw new ProjectApplicationError(problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':problem.code==='CONFLICT'?'CONFLICT':problem.code==='NOT_FOUND'?'NOT_FOUND':'INVALID_INPUT','blocking actual source '+problem.context);}
  }
  async readBlockingPlanPreparation(input:Context&{command:unknown}){
    const command=capture(BlockingNativePrepareCommandSchema,input.command),authority=await this.authority(input,'project:read'),digest=this.digest(authority,'blocking-plan',command),intent=await this.existing(authority,command.applicationId,digest);if(!intent)throw new ProjectApplicationError('NOT_FOUND','original blocking plan intent');return this.candidate({subject:authority.subject,projectId:authority.scope.projectId,candidateId:intent.changeId});
  }
  async readShotBlockingContext(input:Context&{command:unknown}){
    const query=capture(ShotBlockingQuerySchema,input.command),authority=await this.authority(input,'project:read'),stored=await this.read(authority.versionKey);this.checkBase(stored,query);if(stored.state.head.schema_version!=='0.9.0-draft')throw new ProjectApplicationError('SCHEMA_UPGRADE_REQUIRED','shot camera source');return this.shotBlockingContext(authority.scope.projectId,stored,query);
  }
  async readShotFrameContext(input:Context&{command:unknown}){
    const query=capture(ShotFrameQuerySchema,input.command),authority=await this.authority(input,'project:read'),stored=await this.read(authority.versionKey);this.checkBase(stored,query);if(stored.state.head.schema_version!=='0.9.0-draft')throw new ProjectApplicationError('SCHEMA_UPGRADE_REQUIRED','adopted shot frame context');
    return this.shotFrameContext(authority.scope.projectId,stored,query);
  }
  protected shotFrameContext(projectKey:string,stored:StoredVersionState,query:ShotFrameQuery){
    try{const body=prepareShotFrameContext({projectKey,head:stored.state.head,writeVersion:stored.writeVersion,packageDigest:projectCommandDigest(stored.state.head,67_108_864,'adopted shot frame actual native snapshot'),query});return captureProjectCommand(ShotFrameContextSchema,{...body,digest:projectCommandDigest(body,SHOT_FRAME_CONTEXT_BYTES)},'complete adopted shot frame context',SHOT_FRAME_CONTEXT_BYTES);}
    catch(problem){if(!(problem instanceof BlockingPlanError))throw problem;throw new ProjectApplicationError(problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':problem.code==='CONFLICT'?'CONFLICT':problem.code==='NOT_FOUND'?'NOT_FOUND':'INVALID_INPUT','adopted shot frame '+problem.context);}
  }
  async compileShotFramePrompt(input:Context&{command:unknown}){
    const query=captureProjectCommand(ShotFramePromptQuerySchema,input.command,'shot frame compile request',SHOT_FRAME_PROMPT_QUERY_BYTES),authority=await this.authority(input,'project:read'),stored=await this.read(authority.versionKey);return this.compileFrameOwned(authority,stored,query);
  }
  protected compileFrameOwned(authority:Awaited<ReturnType<ProjectApplicationBase['authority']>>,stored:StoredVersionState,query:ReturnType<typeof ShotFramePromptQuerySchema.parse>){
    const provider=this.options.modeCapabilities;
    if(!provider?.compileFrame)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','installed frame prompt compiler');
    const scope={tenantId:authority.scope.tenantId,projectKey:authority.scope.projectId,subjectId:authority.subject.userId},selected=provider.resolve(scope,query.mode);if(selected.deploymentDigest!==query.expectedModeCatalogDigest)throw new ProjectApplicationError('CONFLICT','original frame mode deployment');
    this.checkBase(stored,query);if(stored.state.head.schema_version!=='0.9.0-draft')throw new ProjectApplicationError('SCHEMA_UPGRADE_REQUIRED','frame prompt native source');
    const sourceQuery:ShotFrameQuery={expectedProjectId:query.expectedProjectId,expectedSnapshotRevision:query.expectedSnapshotRevision,expectedWriteVersion:query.expectedWriteVersion,shot:query.shot,style:query.style,props:query.props},context=this.shotFrameContext(authority.scope.projectId,stored,sourceQuery);
    if(context.digest!==query.contextDigest)throw new ProjectApplicationError('CONFLICT','original complete frame context digest');
    try{
      const compiled=provider.compileFrame(scope,{mode:query.mode,context,sceneSlot:query.sceneSlot,aspectRatio:query.aspectRatio,resolution:query.resolution,instructions:query.instructions});if(compiled.deploymentDigest!==query.expectedModeCatalogDigest)throw new ProjectApplicationError('CONFLICT','frame mode deployment during compile');
      const result=compiled.result,body={contractVersion:1,projectKey:authority.scope.projectId,query,requestDigest:projectCommandDigest(query,SHOT_FRAME_PROMPT_QUERY_BYTES),contextDigest:result.contextDigest,source:context.source,compilerVersion:SHOT_FRAME_COMPILER_VERSION,modeCatalogDigest:compiled.deploymentDigest,compiled:result.compiled,references:result.references,editedFields:query.instructions===''?[]:['instructions'],meaning:'compiled_prompt_only',mediaProof:'not_loaded',generationState:'not_requested',budgetState:'not_reserved'};
      const value=captureProjectCommand(ShotFramePromptResultSchema,{...body,digest:projectCommandDigest(body,SHOT_FRAME_PROMPT_RESULT_BYTES-4096)},'complete frame prompt result',SHOT_FRAME_PROMPT_RESULT_BYTES-2048);if(!shotFramePromptMatches(query,value,context))throw new ProjectApplicationError('STORAGE_FAILED','complete frame prompt binding');return value;
    }catch(problem){if(!(problem instanceof ModelError))throw problem;throw new ProjectApplicationError(problem.code==='PROMPT_LIMIT'?'INPUT_LIMIT':problem.code==='MODE_PIN_MISMATCH'||problem.code==='SOURCE_MISMATCH'?'CONFLICT':'INVALID_INPUT','frame prompt compiler '+problem.code);}
  }
  protected shotBlockingContext(projectKey:string,stored:StoredVersionState,query:ShotBlockingQuery){
    try{const body=prepareShotBlockingContext({projectKey,head:stored.state.head,writeVersion:stored.writeVersion,packageDigest:projectCommandDigest(stored.state.head,67_108_864,'shot camera actual native snapshot'),query});return captureProjectCommand(ShotBlockingContextSchema,{...body,digest:projectCommandDigest(body,SHOT_BLOCKING_CONTEXT_BYTES)},'complete shot camera source',SHOT_BLOCKING_CONTEXT_BYTES);}
    catch(problem){if(!(problem instanceof BlockingPlanError))throw problem;throw new ProjectApplicationError(problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':problem.code==='CONFLICT'?'CONFLICT':problem.code==='NOT_FOUND'?'NOT_FOUND':'INVALID_INPUT','shot camera source '+problem.context);}
  }
  async readShotBlockingPreparation(input:Context&{command:unknown}){
    const command=capture(ShotBlockingPrepareCommandSchema,input.command),authority=await this.authority(input,'project:read'),digest=this.digest(authority,'shot-camera',command),intent=await this.existing(authority,command.applicationId,digest);if(!intent)throw new ProjectApplicationError('NOT_FOUND','original shot camera intent');return this.candidate({subject:authority.subject,projectId:authority.scope.projectId,candidateId:intent.changeId});
  }
  async readStoryboardPreparation(input:Context&{command:unknown}){
    const command=capture(StoryboardNativePrepareCommandSchema,input.command),authority=await this.authority(input,'project:read'),digest=this.digest(authority,'storyboard-edit',command),intent=await this.existing(authority,command.applicationId,digest);if(!intent)throw new ProjectApplicationError('NOT_FOUND','original storyboard edit intent');
    return this.candidate({subject:authority.subject,projectId:authority.scope.projectId,candidateId:intent.changeId});
  }
  async searchShotCards(input:Context&{command:unknown}){
    const query=capture(ShotCardSearchQuerySchema,input.command),authority=await this.authority(input,'project:read');if(!this.options.shotCards)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','shot card content is not installed');
    return this.options.shotCards.search(authority.scope.projectId,query);
  }
  async modelCapabilityCatalog(input:Context){
    const authority=await this.authority(input,'project:read'),scope={tenantId:authority.scope.tenantId,projectKey:authority.scope.projectId,subjectId:authority.subject.userId},provider=this.options.modeCapabilities,catalog=provider?.list(scope);
    return captureProjectCommand(ModeCapabilityCatalogSchema,{contractVersion:1,projectKey:authority.scope.projectId,available:!!provider,deploymentDigest:catalog?.deploymentDigest??null,entries:catalog?.entries??[],meaning:'installed_capability_declarations_only',connectionState:'not_probed'},'complete model capability catalog',524288);
  }
  async rhythmStrip(input:Context&{command:unknown}){
    const query=capture(RhythmQuerySchema,input.command),authority=await this.authority(input,'project:read'),stored=await this.read(authority.versionKey);this.checkBase(stored,query);return this.rhythmReport(authority.scope.projectId,stored,query);
  }
  async storyboardWorkbench(input:Context&{command:unknown}){
    const query=capture(StoryboardWorkbenchQuerySchema,input.command),authority=await this.authority(input,'project:read'),stored=await this.read(authority.versionKey);this.checkBase(stored,query);const rhythm=this.rhythmReport(authority.scope.projectId,stored,query),body=collectStoryboardWorkbench(stored,query,rhythm);
    return captureProjectCommand(StoryboardWorkbenchSchema,{...body,digest:projectCommandDigest(body,STORYBOARD_WORKBENCH_BYTES,'complete shared storyboard projection')},'complete shared storyboard projection',STORYBOARD_WORKBENCH_BYTES);
  }
  async readShotRevisionPreparation(input:Context&{command:unknown}){
    const command=capture(ShotRevisionCommandSchema,input.command),authority=await this.authority(input,'project:read'),digest=this.digest(authority,'shot-fields',command),intent=await this.existing(authority,command.applicationId,digest);if(!intent)throw new ProjectApplicationError('NOT_FOUND','original shot field intent');return this.candidate({subject:authority.subject,projectId:authority.scope.projectId,candidateId:intent.changeId});
  }
  async readShotStructurePreparation(input:Context&{command:unknown}){
    const command=capture(ShotStructureCommandSchema,input.command),authority=await this.authority(input,'project:read'),digest=this.digest(authority,'shot-structure',command),intent=await this.existing(authority,command.applicationId,digest);if(!intent)throw new ProjectApplicationError('NOT_FOUND','original shot structure intent');return this.candidate({subject:authority.subject,projectId:authority.scope.projectId,candidateId:intent.changeId});
  }
  async prepareShotStructure(input:Context&{command:unknown}){return this.prepareShotStructureOwned(input);}
  protected async prepareShotStructureOwned(input:Context&{command:unknown},submitted?:DraftSubmission){
    const command=capture(ShotStructureCommandSchema,input.command),authority=await this.authority(input,'candidate:write'),context={subject:authority.subject,projectId:authority.scope.projectId},digest=submitted?this.digest(authority,'author-draft-submit',submitted.command):this.digest(authority,'shot-structure',command),existing=await this.existing(authority,command.applicationId,digest);if(existing)return this.finishCandidate(context,existing);
    const stored=await this.read(authority.versionKey);this.checkBase(stored,command);const query=shotStructureQuery(command),rhythm=this.rhythmReport(authority.scope.projectId,stored,query),body=collectStoryboardWorkbench(stored,query,rhythm),projection=captureProjectCommand(StoryboardWorkbenchSchema,{...body,digest:projectCommandDigest(body,STORYBOARD_WORKBENCH_BYTES)},'actual structure source',STORYBOARD_WORKBENCH_BYTES);let request:ChangeSet;
    try{request=prepareShotStructureRequest({projection,command,changeId:this.options.newId(),operationId:this.options.newId(),authorId:authority.actor.id}).request;}
    catch(problem){if(!(problem instanceof ShotStructureError))throw problem;throw new ProjectApplicationError(problem.code,'shot structure '+problem.context);}
    let discovered:ReturnType<typeof prepareShotStructureReadSet>;try{discovered=prepareShotStructureReadSet(stored.state,request,this.options.newId);request=discovered.request;}catch(problem){if(!(problem instanceof VersioningError))throw problem;throw new ProjectApplicationError('CONFLICT','structure source migration '+problem.code);}
    this.manualPolicy(request,stored);let allocationAt=0;const evaluated=submitChangeSet(stored.state,request,{newId:()=>{const id=discovered.generatedIds[allocationAt++];if(id===undefined)throw new VersioningError('STRUCTURE_ALLOCATION','/generated_ids','Original structure allocation exhausted');return id;}});if(evaluated.status!=='candidate')throw new ProjectApplicationError('CONFLICT','complete native structure migration, timing, historical identity or locks');
    const change=evaluated.state.changes.find(row=>row.request.id===request.id);if(!change||!jsonEqual(change.generated_ids,discovered.generatedIds))throw new ProjectApplicationError('STORAGE_FAILED','actual structure evaluation and allocation');const evidence=captureProjectCommand(ShotStructureEvidenceSchema,{version:1,command,packageDigest:projection.rhythm.source.packageDigest,generatedIds:change.generated_ids},'original structure allocation evidence',524288);
    let preview:ReturnType<typeof projectPreview>;try{preview=projectPreview({state:stored.state,writeVersion:stored.writeVersion,result:evaluated,candidateId:request.id});}catch(problem){if(problem instanceof z.ZodError)throw new ProjectApplicationError('INPUT_LIMIT','complete structure difference / issue shape');throw problem;}
    // A detail carries complete differences and both outer and receipt issues/warnings, plus immutable allocation evidence.
    captureProjectCommand(z.unknown(),{differences:preview.differences,issues:preview.issues,warnings:preview.warnings,preparation:{issues:preview.issues,warnings:preview.warnings},shotStructure:evidence},'complete recoverable structure candidate',983040-65536);
    const saved=await this.options.intents.putCandidate({version:1,scope:authority.scope,applicationId:command.applicationId,actor:authority.actor,target:authority.versionKey,commandDigest:digest,source:{kind:'manual',shotStructure:evidence,...(submitted?{authorDraft:submitted.origin}:{})},expectation:expectation(command),changeId:request.id,request} satisfies CandidateIntentBody,submitted?this.draftCandidateRegistration(authority,submitted.command):undefined);return this.finishCandidate(context,saved);
  }
  async prepareShotRevisions(input:Context&{command:unknown}){return this.prepareShotRevisionsOwned(input);}
  protected async prepareShotRevisionsOwned(input:Context&{command:unknown},submitted?:DraftSubmission){
    const command=capture(ShotRevisionCommandSchema,input.command),authority=await this.authority(input,'candidate:write'),context={subject:authority.subject,projectId:authority.scope.projectId},digest=submitted?this.digest(authority,'author-draft-submit',submitted.command):this.digest(authority,'shot-fields',command),existing=await this.existing(authority,command.applicationId,digest);if(existing)return this.finishCandidate(context,existing);
    const stored=await this.read(authority.versionKey);this.checkBase(stored,command);const query=shotRevisionQuery(command),rhythm=this.rhythmReport(authority.scope.projectId,stored,query),body=collectStoryboardWorkbench(stored,query,rhythm),projection=captureProjectCommand(StoryboardWorkbenchSchema,{...body,digest:projectCommandDigest(body,STORYBOARD_WORKBENCH_BYTES)},'actual shot field source',STORYBOARD_WORKBENCH_BYTES);let request:ChangeSet;
    try{request=prepareShotRevisionChange({head:stored.state.head,writeVersion:stored.writeVersion,projection,command,changeId:this.options.newId(),operationIds:command.edits.map(()=>this.options.newId()),authorId:authority.actor.id}).request;}
    catch(problem){if(!(problem instanceof ShotRevisionError))throw problem;throw new ProjectApplicationError(problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':problem.code==='CONFLICT'?'CONFLICT':problem.code==='NOT_FOUND'?'NOT_FOUND':'INVALID_INPUT','shot fields '+problem.context);}
    this.manualPolicy(request,stored);const evaluated=submitChangeSet(stored.state,request);if(evaluated.status!=='candidate')throw new ProjectApplicationError('CONFLICT','shot field history, graph or locks');this.recoverableCandidateBudget(stored,request,evaluated);
    const saved=await this.options.intents.putCandidate({version:1,scope:authority.scope,applicationId:command.applicationId,actor:authority.actor,target:authority.versionKey,commandDigest:digest,source:{kind:'manual',...(submitted?{authorDraft:submitted.origin}:{})},expectation:expectation(command),changeId:request.id,request} satisfies CandidateIntentBody,submitted?this.draftCandidateRegistration(authority,submitted.command):undefined);return this.finishCandidate(context,saved);
  }
  protected rhythmReport(projectKey:string,stored:StoredVersionState,query:Parameters<typeof collectRhythmSource>[2]){
    const source=collectRhythmSource(projectKey,stored,query);
    try{const body=projectRhythmStrip(query,source);return captureProjectCommand(RhythmReportSchema,{...body,digest:projectCommandDigest(body,RHYTHM_REPORT_BYTES,'complete rhythm report')},'complete rhythm report',RHYTHM_REPORT_BYTES);}
    catch(problem){if(!(problem instanceof RhythmError))throw problem;throw new ProjectApplicationError(problem.code,'rhythm projection '+problem.context);}
  }
  async readRhythmPreparation(input:Context&{command:unknown}){
    const command=capture(RhythmNativePrepareCommandSchema,input.command),authority=await this.authority(input,'project:read'),digest=this.digest(authority,'rhythm-plan',command),intent=await this.existing(authority,command.applicationId,digest);if(!intent)throw new ProjectApplicationError('NOT_FOUND','original rhythm intent');return this.candidate({subject:authority.subject,projectId:authority.scope.projectId,candidateId:intent.changeId});
  }
  async prepareRhythmPlan(input:Context&{command:unknown}){
    const command=capture(RhythmNativePrepareCommandSchema,input.command),authority=await this.authority(input,'candidate:write'),context={subject:authority.subject,projectId:authority.scope.projectId},digest=this.digest(authority,'rhythm-plan',command),existing=await this.existing(authority,command.applicationId,digest);if(existing)return this.finishCandidate(context,existing);
    const stored=await this.read(authority.versionKey);this.checkBase(stored,command);const report=this.rhythmReport(authority.scope.projectId,stored,rhythmQueryFromCommand(command));let request:ChangeSet;
    try{request=prepareNativeRhythmChange({head:stored.state.head,report,command,changeId:this.options.newId(),operationId:this.options.newId(),authorId:authority.actor.id}).request;}
    catch(problem){if(!(problem instanceof RhythmPlanError))throw problem;throw new ProjectApplicationError(problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':problem.code==='NOT_FOUND'?'NOT_FOUND':problem.code==='CONFLICT'?'CONFLICT':'INVALID_INPUT','rhythm candidate '+problem.context);}
    this.manualPolicy(request,stored);const result=submitChangeSet(stored.state,request);if(result.status!=='candidate')throw new ProjectApplicationError('CONFLICT','rhythm candidate history, source or locks');
    this.recoverableCandidateBudget(stored,request,result);
    const saved=await this.options.intents.putCandidate({version:1,scope:authority.scope,applicationId:command.applicationId,actor:authority.actor,target:authority.versionKey,commandDigest:digest,source:{kind:'manual'},expectation:expectation(command),changeId:request.id,request} satisfies CandidateIntentBody);return this.finishCandidate(context,saved);
  }
  async modelShootability(input:Context&{command:unknown}){
    const query=capture(ModelShootabilityQuerySchema,input.command),authority=await this.authority(input,'project:read'),provider=this.options.modeCapabilities;if(!provider)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','project model capabilities are not installed');
    const selected=provider.resolve({tenantId:authority.scope.tenantId,projectKey:authority.scope.projectId,subjectId:authority.subject.userId},query.mode);if(selected.deploymentDigest!==query.expectedModeCatalogDigest)throw new ProjectApplicationError('CONFLICT','original mode capability deployment');
    const stored=await this.read(authority.versionKey);this.checkBase(stored,query);const source=collectModelShootabilitySource(authority.scope.projectId,stored,query);
    try{const body=analyzeModelShootability({query,source,mode:selected.mode,modeCatalogDigest:selected.deploymentDigest});return captureProjectCommand(ModelShootabilityReportSchema,{...body,digest:projectCommandDigest(body,MODEL_SHOOTABILITY_REPORT_BYTES)},'complete model capability assessment',MODEL_SHOOTABILITY_REPORT_BYTES);}
    catch(problem){if(!(problem instanceof ModelShootabilityError))throw problem;throw new ProjectApplicationError(problem.code,'model assessment '+problem.context);}
  }
  protected shotCardContext(projectKey:string,stored:StoredVersionState,query:ShotCardContextQuery){
    try{const body=prepareShotCardContext({projectKey,head:stored.state.head,writeVersion:stored.writeVersion,packageDigest:projectCommandDigest(stored.state.head,67108864,'shot card actual native snapshot'),query});return captureProjectCommand(ShotCardContextSchema,{...body,digest:projectCommandDigest(body,SHOT_CARD_CONTEXT_BYTES)},'complete original shot card context',SHOT_CARD_CONTEXT_BYTES);}
    catch(problem){if(!(problem instanceof ShotCardSelectionError))throw problem;throw new ProjectApplicationError(problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':problem.code==='CONFLICT'?'CONFLICT':problem.code==='NOT_FOUND'?'NOT_FOUND':'INVALID_INPUT','shot card source '+problem.context);}
  }
  async readShotCardContext(input:Context&{command:unknown}){
    const query=capture(ShotCardContextQuerySchema,input.command),authority=await this.authority(input,'project:read'),stored=await this.read(authority.versionKey);this.checkBase(stored,query);if(stored.state.head.schema_version!=='0.9.0-draft')throw new ProjectApplicationError('SCHEMA_UPGRADE_REQUIRED','shot card context');return this.shotCardContext(authority.scope.projectId,stored,query);
  }
  async readShotCardPreparation(input:Context&{command:unknown}){
    const command=capture(ShotCardPrepareCommandSchema,input.command),authority=await this.authority(input,'project:read'),digest=this.digest(authority,'shot-card-selection',command),intent=await this.existing(authority,command.applicationId,digest);if(!intent)throw new ProjectApplicationError('NOT_FOUND','original shot card intent');return this.candidate({subject:authority.subject,projectId:authority.scope.projectId,candidateId:intent.changeId});
  }
  async prepareShotCards(input:Context&{command:unknown}){
    const command=capture(ShotCardPrepareCommandSchema,input.command),authority=await this.authority(input,'candidate:write'),context={subject:authority.subject,projectId:authority.scope.projectId},digest=this.digest(authority,'shot-card-selection',command),existing=await this.existing(authority,command.applicationId,digest);if(existing)return this.finishCandidate(context,existing);
    const stored=await this.read(authority.versionKey);this.checkBase(stored,command);if(stored.state.head.schema_version!=='0.9.0-draft')throw new ProjectApplicationError('SCHEMA_UPGRADE_REQUIRED','shot card selection');const source=this.shotCardContext(authority.scope.projectId,stored,command);let request:ChangeSet;
    try{request=prepareNativeShotCardChange({head:stored.state.head,context:source,command,changeId:this.options.newId(),operationId:this.options.newId(),authorId:authority.actor.id}).request;}
    catch(problem){if(!(problem instanceof ShotCardSelectionError))throw problem;throw new ProjectApplicationError(problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':problem.code==='CONFLICT'?'CONFLICT':problem.code==='NOT_FOUND'?'NOT_FOUND':'INVALID_INPUT','shot card candidate '+problem.context);}
    this.manualPolicy(request,stored);const evaluated=submitChangeSet(stored.state,request);if(evaluated.status!=='candidate')throw new ProjectApplicationError('CONFLICT','shot card source, history or locks');
    this.recoverableCandidateBudget(stored,request,evaluated);
    const saved=await this.options.intents.putCandidate({version:1,scope:authority.scope,applicationId:command.applicationId,actor:authority.actor,target:authority.versionKey,commandDigest:digest,source:{kind:'manual'},expectation:expectation(command),changeId:request.id,request} satisfies CandidateIntentBody);return this.finishCandidate(context,saved);
  }
  protected recoverableCandidateBudget(stored:StoredVersionState,request:ChangeSet,evaluated:ReturnType<typeof submitChangeSet>){
    if(request.ops.length>128)throw new ProjectApplicationError('INPUT_LIMIT','recoverable candidate operation budget');
    try{captureProjectCommand(WorkbenchPreviewResultSchema,projectPreview({state:stored.state,writeVersion:stored.writeVersion,result:evaluated,candidateId:request.id}),'complete recoverable candidate difference budget',786432);}
    catch(problem){if(problem instanceof ProjectApplicationError&&problem.code==='INPUT_LIMIT')throw problem;if(problem instanceof z.ZodError)throw new ProjectApplicationError('INPUT_LIMIT','complete recoverable candidate difference shape');throw problem;}
  }
  protected recoverableScenePlanBudget(stored:StoredVersionState,request:ChangeSet,result:ReturnType<typeof submitChangeSet>){
    let preview:ReturnType<typeof projectPreview>;try{preview=projectPreview({state:stored.state,writeVersion:stored.writeVersion,result,candidateId:request.id});}catch(problem){if(problem instanceof z.ZodError)throw new ProjectApplicationError('INPUT_LIMIT','complete scene plan difference / issue shape');throw problem;}
    // A candidate detail repeats issues and warnings in its preparation receipt; reserve metadata before saving intent.
    captureProjectCommand(z.unknown(),{differences:preview.differences,issues:preview.issues,warnings:preview.warnings,preparation:{issues:preview.issues,warnings:preview.warnings}},'complete recoverable scene plan candidate',983040-65536);
  }
  async prepareStoryboard(input:Context&{command:unknown}){
    const command=capture(StoryboardNativePrepareCommandSchema,input.command),authority=await this.authority(input,'candidate:write'),context={subject:authority.subject,projectId:authority.scope.projectId},digest=this.digest(authority,'storyboard-edit',command),existing=await this.existing(authority,command.applicationId,digest);if(existing)return this.finishCandidate(context,existing);
    const stored=await this.read(authority.versionKey);this.checkBase(stored,command);if(stored.state.head.schema_version!=='0.9.0-draft')throw new ProjectApplicationError('SCHEMA_UPGRADE_REQUIRED','storyboard edit preparation');let request:ChangeSet;
    try{request=prepareNativeStoryboardChange({head:stored.state.head,writeVersion:stored.writeVersion,command,changeId:this.options.newId(),operationIds:command.edits.map(()=>this.options.newId()),authorId:authority.actor.id}).request;}
    catch(problem){if(!(problem instanceof StoryboardPreparationError))throw problem;throw new ProjectApplicationError(problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':problem.code==='CONFLICT'?'CONFLICT':problem.code==='NOT_FOUND'?'NOT_FOUND':'INVALID_INPUT','storyboard edit '+problem.context);}
    this.manualPolicy(request,stored);const evaluated=submitChangeSet(stored.state,request);if(evaluated.status!=='candidate')throw new ProjectApplicationError('CONFLICT','storyboard source history, identity, coverage or locks');
    // Bound actual complete before/after bodies before any durable intent. Reserve 192 KiB for the <=128 operation summaries and receipt metadata.
    this.recoverableCandidateBudget(stored,request,evaluated);
    const saved=await this.options.intents.putCandidate({version:1,scope:authority.scope,applicationId:command.applicationId,actor:authority.actor,target:authority.versionKey,commandDigest:digest,source:{kind:'manual'},expectation:expectation(command),changeId:request.id,request} satisfies CandidateIntentBody);return this.finishCandidate(context,saved);
  }
  async prepareShotBlocking(input:Context&{command:unknown}){
    const command=capture(ShotBlockingPrepareCommandSchema,input.command),authority=await this.authority(input,'candidate:write'),context={subject:authority.subject,projectId:authority.scope.projectId},digest=this.digest(authority,'shot-camera',command),existing=await this.existing(authority,command.applicationId,digest);if(existing)return this.finishCandidate(context,existing);
    const stored=await this.read(authority.versionKey);this.checkBase(stored,command);if(stored.state.head.schema_version!=='0.9.0-draft')throw new ProjectApplicationError('SCHEMA_UPGRADE_REQUIRED','shot camera preparation');const query={expectedProjectId:command.expectedProjectId,expectedSnapshotRevision:command.expectedSnapshotRevision,expectedWriteVersion:command.expectedWriteVersion,shot:command.shot,plan:command.plan,cameraId:command.cameraId},source=this.shotBlockingContext(authority.scope.projectId,stored,query);let request:ChangeSet;
    try{request=prepareNativeShotBlockingChange({head:stored.state.head,context:source,command,changeId:this.options.newId(),operationId:this.options.newId(),authorId:authority.actor.id}).request;}
    catch(problem){if(!(problem instanceof BlockingPlanError))throw problem;throw new ProjectApplicationError(problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':problem.code==='CONFLICT'?'CONFLICT':problem.code==='NOT_FOUND'?'NOT_FOUND':'INVALID_INPUT','shot camera candidate '+problem.context);}
    this.manualPolicy(request,stored);const result=submitChangeSet(stored.state,request);if(result.status!=='candidate')throw new ProjectApplicationError('CONFLICT','shot camera candidate source, history or locks');
    const saved=await this.options.intents.putCandidate({version:1,scope:authority.scope,applicationId:command.applicationId,actor:authority.actor,target:authority.versionKey,commandDigest:digest,source:{kind:'manual'},expectation:expectation(command),changeId:request.id,request} satisfies CandidateIntentBody);return this.finishCandidate(context,saved);
  }
  async prepareBlockingPlan(input:Context&{command:unknown}){
    const command=capture(BlockingNativePrepareCommandSchema,input.command),authority=await this.authority(input,'candidate:write'),context={subject:authority.subject,projectId:authority.scope.projectId},digest=this.digest(authority,'blocking-plan',command),existing=await this.existing(authority,command.applicationId,digest);if(existing)return this.finishCandidate(context,existing);
    const stored=await this.read(authority.versionKey);this.checkBase(stored,command);if(stored.state.head.schema_version!=='0.9.0-draft')throw new ProjectApplicationError('SCHEMA_UPGRADE_REQUIRED','blocking native preparation');
    const query={expectedProjectId:command.expectedProjectId,expectedSnapshotRevision:command.expectedSnapshotRevision,expectedWriteVersion:command.expectedWriteVersion,scene:command.scene,director:command.director,sceneRoot:command.sceneRoot},source=this.blockingContext(authority.scope.projectId,stored,query);let request:ChangeSet;
    try{request=prepareNativeBlockingPlanChange({head:stored.state.head,context:source,command,changeId:this.options.newId(),operationId:this.options.newId(),authorId:authority.actor.id}).request;}
    catch(problem){if(!(problem instanceof BlockingPlanError))throw problem;throw new ProjectApplicationError(problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':problem.code==='CONFLICT'?'CONFLICT':problem.code==='NOT_FOUND'?'NOT_FOUND':'INVALID_INPUT','blocking candidate '+problem.context);}
    this.manualPolicy(request,stored);const result=submitChangeSet(stored.state,request);if(result.status!=='candidate')throw new ProjectApplicationError('CONFLICT','blocking candidate source history, camera identities or locks');
    this.recoverableScenePlanBudget(stored,request,result);
    const saved=await this.options.intents.putCandidate({version:1,scope:authority.scope,applicationId:command.applicationId,actor:authority.actor,target:authority.versionKey,commandDigest:digest,source:{kind:'manual'},expectation:expectation(command),changeId:request.id,request} satisfies CandidateIntentBody);return this.finishCandidate(context,saved);
  }
  protected directorContext(projectKey:string,stored:StoredVersionState,query:DirectorSceneQuery){
    try{const body=prepareDirectorSceneContext({projectKey,head:stored.state.head,writeVersion:stored.writeVersion,packageDigest:projectCommandDigest(stored.state.head,67_108_864,'director actual native snapshot'),query});return captureProjectCommand(DirectorSceneContextSchema,{...body,digest:projectCommandDigest(body,DIRECTOR_SCENE_CONTEXT_BYTES)},'complete director scene source',DIRECTOR_SCENE_CONTEXT_BYTES);}
    catch(problem){if(!(problem instanceof DirectorPlanError))throw problem;throw new ProjectApplicationError(problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':problem.code==='NOT_FOUND'?'NOT_FOUND':problem.code==='CONFLICT'?'CONFLICT':'INVALID_INPUT','director actual scene source '+problem.context);}
  }
  /** Lookup never finishes an incomplete write; original command digest and owner must match. */
  async readDirectorPlanPreparation(input:Context&{command:unknown}){
    const command=capture(DirectorNativePrepareCommandSchema,input.command),authority=await this.authority(input,'project:read'),digest=this.digest(authority,'director-plan',command),intent=await this.existing(authority,command.applicationId,digest);if(!intent)throw new ProjectApplicationError('NOT_FOUND','original director plan intent');return this.candidate({subject:authority.subject,projectId:authority.scope.projectId,candidateId:intent.changeId});
  }
  async prepareDirectorPlan(input:Context&{command:unknown}){
    const command=capture(DirectorNativePrepareCommandSchema,input.command),authority=await this.authority(input,'candidate:write'),context={subject:authority.subject,projectId:authority.scope.projectId},digest=this.digest(authority,'director-plan',command);
    const existing=await this.existing(authority,command.applicationId,digest);if(existing)return this.finishCandidate(context,existing);
    let saved:CandidateIntent;
    try{
      const stored=await this.read(authority.versionKey);this.checkBase(stored,command);if(stored.state.head.schema_version!=='0.9.0-draft')throw new ProjectApplicationError('SCHEMA_UPGRADE_REQUIRED','director native preparation');
      const query={expectedProjectId:command.expectedProjectId,expectedSnapshotRevision:command.expectedSnapshotRevision,expectedWriteVersion:command.expectedWriteVersion,scene:command.scene},source=this.directorContext(authority.scope.projectId,stored,query);let request:ChangeSet;
      try{request=prepareNativeDirectorPlanChange({head:stored.state.head,context:source,command,changeId:this.options.newId(),operationId:this.options.newId(),authorId:authority.actor.id}).request;}
      catch(problem){if(!(problem instanceof DirectorPlanError))throw problem;throw new ProjectApplicationError(problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':problem.code==='NOT_FOUND'?'NOT_FOUND':problem.code==='CONFLICT'?'CONFLICT':'INVALID_INPUT','director candidate '+problem.context);}
      this.manualPolicy(request,stored);const result=submitChangeSet(stored.state,request);if(result.status!=='candidate')throw new ProjectApplicationError('CONFLICT','director candidate history, source or locks');
      this.recoverableScenePlanBudget(stored,request,result);
      saved=await this.options.intents.putCandidate({version:1,scope:authority.scope,applicationId:command.applicationId,actor:authority.actor,target:authority.versionKey,commandDigest:digest,source:{kind:'manual'},expectation:expectation(command),changeId:request.id,request} satisfies CandidateIntentBody);
    }catch(problem){
      // A concurrent copy may have saved this exact original while our first lookup missed.
      const winner=await this.existing(authority,command.applicationId,digest);if(!winner)throw problem;saved=winner;
    }
    return this.finishCandidate(context,saved);
  }
}
