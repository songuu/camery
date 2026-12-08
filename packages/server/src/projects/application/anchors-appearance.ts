import {z} from 'zod';
import {permissionsFor} from '@camery/access';
import {ChangeSet} from '@camery/ir';
import {freeze} from '@camery/methods';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {submitChangeSet} from '@camery/versioning';
import {ProjectApplicationError} from '../intent-contracts.js';
import type {CandidateIntentBody} from '../intent-contracts.js';
import {projectIntentDigest} from '../intent-store.js';
import {encodeReadCursor,decodeReadCursor} from '../read-cursor.js';
import {AnchorNativePrepareCommandSchema} from '@camery/ir/anchor-native-http';
import {AnchorNativePreparationError,prepareNativeAnchorChange} from '@camery/ir/anchor-native-prepare';
import {SceneFrameContextCommandSchema,prepareSceneFrameContext} from '@camery/ir/scene-frame-context';
import {VoiceAuditionContextCommandSchema,prepareVoiceAuditionContext} from '@camery/ir/voice-audition-context';
import {ANCHOR_USAGE_PAGE_BYTES,AnchorUsageQuerySchema,AnchorUsagePageSchema} from '@camery/ir/anchor-native-usage';
import {readNativeAnchorUsage,VersioningError} from '@camery/versioning';
import {CastingSelectionCommandSchema,CastingSelectionEvidenceSchema} from '@camery/ir/anchor-casting-selection';
import {VoiceCastingSelectionCommandSchema,VoiceCastingSelectionEvidenceSchema} from '@camery/ir/voice-casting-selection';
import {ChangeSetV09} from '@camery/ir/anchor-native-schema';
import {AppearanceTimelineApplication} from '../../anchors/appearance-timeline-application.js';
import {AppearanceRecognitionSourceApplication} from '../../anchors/appearance-recognition-source.js';
import {AppearanceRecognitionStartCommandSchema} from '@camery/ir/appearance-recognition-run';
import type {AppearanceRecognitionTaskReference} from '@camery/ir/appearance-recognition-run';
import {AppearanceRecognitionProgressQuerySchema,AppearanceRecognitionResultQuerySchema} from '@camery/ir/appearance-recognition-read';
import {AppearanceRecognitionCatalogSchema,APPEARANCE_RECOGNITION_CATALOG_BYTES} from '@camery/ir/appearance-recognition-catalog';
import {captureProjectCommand,projectCommandDigest} from '../project-command-data.js';
import {appearanceRecognitionDigest} from '../../anchors/appearance-recognition-record.js';
import {AppearanceRecognitionReviewCommandSchema,APPEARANCE_REVIEW_COMMAND_BYTES} from '@camery/ir/appearance-recognition-review';
import {appearanceReviewDigest} from '../../anchors/appearance-review-record.js';
import {AppearanceNativePrepareCommandSchema,AppearanceNativeEvidenceSchema} from '@camery/ir/appearance-native-prepare';
import {capture,expectation} from './shared.js';
import type {Context} from './shared.js';
import {ProjectApplicationBase} from './base.js';

export class AnchorsAppearanceApplication extends ProjectApplicationBase{
  async voiceAuditionContext(input:Context&{command:unknown}){
    const command=capture(VoiceAuditionContextCommandSchema,input.command),subject=this.subject(input,'project:read');
    const bound=await this.options.identities.resolveProject({tenantId:subject.tenantId,projectId:input.projectId}),stored=await this.read(bound.versionKey);this.checkBase(stored,command);
    if(stored.state.head.schema_version!=='0.9.0-draft')throw new ProjectApplicationError('SCHEMA_UPGRADE_REQUIRED','native voice audition context');
    if(bound.versionKey.projectId!==command.expectedProjectId)throw new ProjectApplicationError('CONFLICT','voice context native project binding');
    try{return prepareVoiceAuditionContext({projectKey:input.projectId,head:stored.state.head,writeVersion:stored.writeVersion,command,history:stored.state.revisions});}
    catch(problem){
      if(!(problem instanceof AnchorNativePreparationError))throw problem;
      const code=problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':problem.code==='NOT_FOUND'?'NOT_FOUND':problem.code==='STALE_SOURCE'||problem.code==='CONFLICT'?'CONFLICT':'INVALID_INPUT';
      throw new ProjectApplicationError(code,'complete native voice audition context');
    }
  }
  async sceneFrameContext(input:Context&{command:unknown}){
    const command=capture(SceneFrameContextCommandSchema,input.command),subject=this.subject(input,'project:read');
    const bound=await this.options.identities.resolveProject({tenantId:subject.tenantId,projectId:input.projectId}),stored=await this.read(bound.versionKey);this.checkBase(stored,command);
    if(stored.state.head.schema_version!=='0.9.0-draft')throw new ProjectApplicationError('SCHEMA_UPGRADE_REQUIRED','native scene frame context');
    if(bound.versionKey.projectId!==command.expectedProjectId)throw new ProjectApplicationError('CONFLICT','frame context native project binding');
    try{return prepareSceneFrameContext({projectKey:input.projectId,head:stored.state.head,writeVersion:stored.writeVersion,command,history:stored.state.revisions});}
    catch(problem){
      if(!(problem instanceof AnchorNativePreparationError))throw problem;
      const code=problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':problem.code==='NOT_FOUND'?'NOT_FOUND':problem.code==='STALE_SOURCE'||problem.code==='CONFLICT'?'CONFLICT':'INVALID_INPUT';
      throw new ProjectApplicationError(code,'complete native scene frame context');
    }
  }
  async anchorUsage(input:Context&{command:unknown}){
    const command=capture(AnchorUsageQuerySchema,input.command),subject=this.subject(input,'project:read');
    const bound=await this.options.identities.resolveProject({tenantId:subject.tenantId,projectId:input.projectId}),stored=await this.read(bound.versionKey);this.checkBase(stored,command);
    const binding={kind:'anchor-usage',projectKey:input.projectId,target:bound.versionKey,subjectId:subject.userId,rootId:command.rootId,rootVersion:command.rootVersion,section:command.section,candidateId:command.candidateId??null,snapshotRevision:command.expectedSnapshotRevision,writeVersion:command.expectedWriteVersion};
    let graph:ReturnType<typeof readNativeAnchorUsage>;
    try{graph=readNativeAnchorUsage(stored.state,command.rootId,command.rootVersion,command.candidateId);}
    catch(problem){
      if(!(problem instanceof VersioningError))throw problem;
      const code=problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':problem.code==='NOT_FOUND'?'NOT_FOUND':problem.code==='CONFLICT'?'CONFLICT':problem.code==='SCHEMA_UPGRADE_REQUIRED'?'SCHEMA_UPGRADE_REQUIRED':'STORAGE_FAILED';
      throw new ProjectApplicationError(code,'native anchor usage graph');
    }
    const source=command.section==='current'?graph.current:command.section==='history'?graph.historical:graph.impacts;
    const position=command.cursor?decodeReadCursor(binding,command.cursor,z.strictObject({index:z.int().nonnegative().max(200_000)})):undefined,start=position?.index??0;
    if(start>source.length||position&&start===source.length)throw new ProjectApplicationError('INVALID_INPUT','native anchor usage cursor position');
    const items=source.slice(start,start+(command.limit??20));
    const response=()=>AnchorUsagePageSchema.parse({contractVersion:1,projectKey:input.projectId,projectId:bound.versionKey.projectId,snapshotRevision:stored.state.head.revision.number,writeVersion:stored.writeVersion,
      root:{id:command.rootId,version:command.rootVersion,currentVersion:graph.currentVersion},candidate:command.candidateId?{id:command.candidateId,previewRevision:graph.previewRevision}:null,section:command.section,summary:graph.summary,total:source.length,
      nextCursor:start+items.length<source.length?encodeReadCursor(binding,{index:start+items.length}):null,items,coverage:{current:'complete_bounded',history:'typed_records_only'},mediaProof:'not_loaded'});
    while(true){const value=response();try{snapshotJson(value,ANCHOR_USAGE_PAGE_BYTES-2048,65536);return freeze(value);}catch(problem){if(!(problem instanceof JsonBoundaryError)||problem.code!=='INPUT_LIMIT')throw new ProjectApplicationError('STORAGE_FAILED','native anchor usage projection');if(items.length<=1)throw new ProjectApplicationError('INPUT_LIMIT','complete native anchor usage row');items.pop();}}
  }
  async prepareAnchor(input:Context&{command:unknown}){
    const command=capture(AnchorNativePrepareCommandSchema,input.command),authority=await this.authority(input,'candidate:write');
    const context={subject:authority.subject,projectId:authority.scope.projectId},digest=this.digest(authority,'anchor-edit',command);
    const existing=await this.existing(authority,command.applicationId,digest);if(existing)return this.finishCandidate(context,existing);
    const stored=await this.read(authority.versionKey);this.checkBase(stored,command);
    if(stored.state.head.project.id!==command.expectedProjectId)throw new ProjectApplicationError('CONFLICT','native anchor project binding');
    if(stored.state.head.schema_version!=='0.9.0-draft')throw new ProjectApplicationError('SCHEMA_UPGRADE_REQUIRED','native anchor preparation');
    let request:ChangeSet;
    try{request=prepareNativeAnchorChange({head:stored.state.head,command:command.edit,changeId:this.options.newId(),operationId:this.options.newId(),authorId:authority.actor.id,history:stored.state.revisions,...(command.retainedSources!==undefined?{retainedSources:command.retainedSources}:{})}).request;}
    catch(problem){
      if(!(problem instanceof AnchorNativePreparationError))throw problem;
      const code=problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':problem.code==='NOT_FOUND'?'NOT_FOUND':problem.code==='CONFLICT'||problem.code==='STALE_SOURCE'?'CONFLICT':'INVALID_INPUT';
      throw new ProjectApplicationError(code,'native anchor candidate preparation');
    }
    this.manualPolicy(request,stored);
    const result=submitChangeSet(stored.state,request);if(result.status!=='candidate')throw new ProjectApplicationError('CONFLICT','native anchor candidate cannot be prepared against current history or locks');
    const saved=await this.options.intents.putCandidate({version:1,scope:authority.scope,applicationId:command.applicationId,actor:authority.actor,target:authority.versionKey,commandDigest:digest,source:{kind:'manual',...(command.retainedSources!==undefined?{retainedSources:command.retainedSources}:{})},expectation:expectation(command),changeId:request.id,request} satisfies CandidateIntentBody);
    return this.finishCandidate(context,saved);
  }
  async appearanceTimeline(input:Context&{command:unknown}){return new AppearanceTimelineApplication(this.options).read(input);}
  async appearanceRecognitionSource(input:Context&{command:unknown}){return new AppearanceRecognitionSourceApplication(this.options).read(input);}
  async appearanceRecognitionCatalog(input:Context){
    const authority=await this.authority(input,'project:read'),catalog=this.options.appearanceRecognitionCatalog;if(!catalog)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','appearance recognition installed catalog unavailable');
    const body={contractVersion:1,tenantId:authority.scope.tenantId,projectKey:authority.scope.projectId,subjectId:authority.subject.userId,authorId:authority.actor.id,nativeTenantId:authority.versionKey.tenantId,nativeProjectId:authority.versionKey.projectId,startsEnabled:catalog.startsEnabled,canStart:catalog.startsEnabled&&catalog.profiles.length>0&&permissionsFor(authority.subject,this.options.tenantId,authority.scope.projectId).includes('candidate:write'),profiles:[...catalog.profiles],source:'installed_declarations',recognitionState:'not_requested'};
    return captureProjectCommand(AppearanceRecognitionCatalogSchema,{...body,digest:projectCommandDigest(body,APPEARANCE_RECOGNITION_CATALOG_BYTES-512)},'appearance recognition complete installed catalog',APPEARANCE_RECOGNITION_CATALOG_BYTES-512);
  }
  protected async appearanceRecognitionLaunch(input:Context&{command:unknown},readOnly:boolean){
    const command=capture(AppearanceRecognitionStartCommandSchema,input.command),authority=await this.authority(input,readOnly?'project:read':'candidate:write'),store=this.options.appearanceRecognition;if(!store)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','appearance recognition launch host unavailable');
    const key={tenantId:authority.scope.tenantId,projectKey:authority.scope.projectId,runId:command.runId,subjectId:authority.subject.userId,authorId:authority.actor.id,target:authority.versionKey},original=await store.find(key);
    if(original){if(original.receipt.commandDigest!==appearanceRecognitionDigest(command))throw new ProjectApplicationError('CONFLICT','appearance recognition original launch command');return original.receipt;}
    if(readOnly)throw new ProjectApplicationError('NOT_FOUND','appearance recognition original launch');
    return (await store.start({key,command,createdAt:this.options.now?.()??new Date().toISOString()})).receipt;
  }
  async startAppearanceRecognition(input:Context&{command:unknown}){return this.appearanceRecognitionLaunch(input,false);}
  async readAppearanceRecognitionLaunch(input:Context&{command:unknown}){return this.appearanceRecognitionLaunch(input,true);}
  protected async appearanceRecognitionReader(input:Context,reference:AppearanceRecognitionTaskReference){
    const authority=await this.authority(input,'project:read');if(reference.tenantId!==authority.scope.tenantId||reference.projectKey!==authority.scope.projectId||reference.subjectId!==authority.subject.userId||reference.authorId!==authority.actor.id||reference.nativeTenantId!==authority.versionKey.tenantId||reference.nativeProjectId!==authority.versionKey.projectId)throw new ProjectApplicationError('NOT_FOUND','appearance recognition original read owner');
    const reader=this.options.appearanceRecognitionRead;if(!reader)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','appearance recognition result reader unavailable');return reader;
  }
  async readAppearanceRecognitionProgress(input:Context&{command:unknown}){const command=capture(AppearanceRecognitionProgressQuerySchema,input.command),reader=await this.appearanceRecognitionReader(input,command.reference);return reader.progress(command.reference);}
  async readAppearanceRecognitionResult(input:Context&{command:unknown}){const command=capture(AppearanceRecognitionResultQuerySchema,input.command),reader=await this.appearanceRecognitionReader(input,command.reference);return reader.result(command);}
  protected async appearanceReview(input:Context&{command:unknown},readOnly:boolean){
    const command=captureProjectCommand(AppearanceRecognitionReviewCommandSchema,input.command,'appearance complete human review command',APPEARANCE_REVIEW_COMMAND_BYTES),authority=await this.authority(input,readOnly?'project:read':'candidate:review'),r=command.reference;
    if(r.tenantId!==authority.scope.tenantId||r.projectKey!==authority.scope.projectId||r.subjectId!==authority.subject.userId||r.authorId!==authority.actor.id||r.nativeTenantId!==authority.versionKey.tenantId||r.nativeProjectId!==authority.versionKey.projectId)throw new ProjectApplicationError('NOT_FOUND','appearance human review original owner');
    const store=this.options.appearanceRecognitionReview;if(!store)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','appearance human review host unavailable');
    const original=await store.find({reference:r,reviewId:command.reviewId});if(original){if(original.receipt.commandDigest!==appearanceReviewDigest(command))throw new ProjectApplicationError('CONFLICT','appearance original human review command');return original.receipt;}
    if(readOnly)throw new ProjectApplicationError('NOT_FOUND','appearance original human review');
    return (await store.review({command,createdAt:this.options.now?.()??new Date().toISOString()})).receipt;
  }
  async reviewAppearanceRecognition(input:Context&{command:unknown}){return this.appearanceReview(input,false);}
  async readAppearanceRecognitionReview(input:Context&{command:unknown}){return this.appearanceReview(input,true);}
  async readAppearanceNativeCandidate(input:Context&{command:unknown}){
    const command=capture(AppearanceNativePrepareCommandSchema,input.command),authority=await this.authority(input,'project:read'),digest=this.digest(authority,'appearance-native',command),intent=await this.existing(authority,command.applicationId,digest);
    if(!intent)throw new ProjectApplicationError('NOT_FOUND','appearance original native candidate');if(intent.source.kind!=='manual'||!intent.source.appearanceReview||projectIntentDigest(intent.source.appearanceReview.command)!==projectIntentDigest(command))throw new ProjectApplicationError('CONFLICT','appearance original native source');
    return this.candidate({subject:authority.subject,projectId:authority.scope.projectId,candidateId:intent.changeId});
  }
  async prepareAppearanceNativeCandidate(input:Context&{command:unknown}){
    const command=capture(AppearanceNativePrepareCommandSchema,input.command),authority=await this.authority(input,'candidate:write'),context={subject:authority.subject,projectId:authority.scope.projectId},digest=this.digest(authority,'appearance-native',command),existing=await this.existing(authority,command.applicationId,digest);if(existing)return this.finishCandidate(context,existing);
    const source=this.options.appearanceNative;if(!source)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','appearance native reviewed source unavailable');const stored=await this.read(authority.versionKey);this.checkBase(stored,command);if(stored.state.head.schema_version!=='0.9.0-draft')throw new ProjectApplicationError('SCHEMA_UPGRADE_REQUIRED','appearance native reviewed variant');
    let prepared:Awaited<ReturnType<typeof source.prepare>>;
    try{prepared=await source.prepare({key:{tenantId:authority.scope.tenantId,projectKey:authority.scope.projectId,runId:command.reference.runId,subjectId:authority.subject.userId,authorId:authority.actor.id,target:authority.versionKey},command,head:stored.state.head,writeVersion:stored.writeVersion,newId:this.options.newId.bind(this.options)});}
    catch(problem){if(!(problem instanceof AnchorNativePreparationError))throw problem;throw new ProjectApplicationError(problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':problem.code==='NOT_FOUND'?'NOT_FOUND':problem.code==='CONFLICT'||problem.code==='STALE_SOURCE'?'CONFLICT':'INVALID_INPUT','appearance complete native candidate');}
    const request=capture(ChangeSetV09,prepared.request),evidence=capture(AppearanceNativeEvidenceSchema,prepared.evidence);if(projectIntentDigest(evidence.command)!==projectIntentDigest(command))throw new ProjectApplicationError('STORAGE_FAILED','appearance native original command');this.manualPolicy(request,stored);if(submitChangeSet(stored.state,request).status!=='candidate')throw new ProjectApplicationError('CONFLICT','appearance native current history or locks');
    const saved=await this.options.intents.putCandidate({version:1,scope:authority.scope,applicationId:command.applicationId,actor:authority.actor,target:authority.versionKey,commandDigest:digest,source:{kind:'manual',appearanceReview:evidence},expectation:expectation(command),changeId:request.id,request});return this.finishCandidate(context,saved);
  }
  async readCastingSelection(input:Context&{command:unknown}){
    const command=capture(CastingSelectionCommandSchema,input.command),authority=await this.authority(input,'project:read'),digest=this.digest(authority,'casting-selection',command);
    const intent=await this.existing(authority,command.applicationId,digest);if(!intent)throw new ProjectApplicationError('NOT_FOUND','casting original selection intent');
    if(intent.source.kind!=='manual'||!intent.source.castingSelection||projectIntentDigest(intent.source.castingSelection.command)!==projectIntentDigest(command))throw new ProjectApplicationError('CONFLICT','casting original selection source');
    // A lookup may expose an incomplete original intent, but must never complete its native submission.
    return this.candidate({subject:authority.subject,projectId:authority.scope.projectId,candidateId:intent.changeId});
  }
  async prepareCastingSelection(input:Context&{command:unknown}){
    const command=capture(CastingSelectionCommandSchema,input.command),authority=await this.authority(input,'candidate:write'),context={subject:authority.subject,projectId:authority.scope.projectId},digest=this.digest(authority,'casting-selection',command);
    const existing=await this.existing(authority,command.applicationId,digest);if(existing)return this.finishCandidate(context,existing);
    const source=this.options.castingSelection;if(!source)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','casting native selection host unavailable');
    const stored=await this.read(authority.versionKey);this.checkBase(stored,command);if(stored.state.head.schema_version!=='0.9.0-draft')throw new ProjectApplicationError('SCHEMA_UPGRADE_REQUIRED','casting native selection');
    let prepared:Awaited<ReturnType<typeof source.prepare>>;
    try{prepared=await source.prepare({key:{tenantId:authority.scope.tenantId,projectKey:authority.scope.projectId,preparationId:command.materialization.reference.preparationId,subjectId:authority.subject.userId,authorId:authority.actor.id,target:authority.versionKey},command,head:stored.state.head,writeVersion:stored.writeVersion,identities:{changeId:this.options.newId(),assetOperationId:this.options.newId(),targetOperationId:this.options.newId(),lockOperationId:this.options.newId(),...(command.appearanceReferenceId?{appearanceReferenceOperationId:this.options.newId(),appearanceOperationId:this.options.newId()}:{})}});}
    catch(problem){if(!(problem instanceof AnchorNativePreparationError))throw problem;throw new ProjectApplicationError(problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':problem.code==='NOT_FOUND'?'NOT_FOUND':problem.code==='CONFLICT'||problem.code==='STALE_SOURCE'?'CONFLICT':'INVALID_INPUT','casting native candidate preparation');}
    const request=capture(ChangeSetV09,prepared.request),evidence=capture(CastingSelectionEvidenceSchema,prepared.evidence);if(projectIntentDigest(evidence.command)!==projectIntentDigest(command))throw new ProjectApplicationError('STORAGE_FAILED','casting original native selection command');
    this.manualPolicy(request,stored);if(submitChangeSet(stored.state,request).status!=='candidate')throw new ProjectApplicationError('CONFLICT','casting native candidate history or locks');
    const saved=await this.options.intents.putCandidate({version:1,scope:authority.scope,applicationId:command.applicationId,actor:authority.actor,target:authority.versionKey,commandDigest:digest,source:{kind:'manual',castingSelection:evidence,...(prepared.retainedSources.length?{retainedSources:prepared.retainedSources}:{})},expectation:expectation(command),changeId:request.id,request});return this.finishCandidate(context,saved);
  }
  async readVoiceCastingSelection(input:Context&{command:unknown}){
    const command=capture(VoiceCastingSelectionCommandSchema,input.command),authority=await this.authority(input,'project:read'),digest=this.digest(authority,'voice-casting-selection',command);
    const intent=await this.existing(authority,command.applicationId,digest);if(!intent)throw new ProjectApplicationError('NOT_FOUND','voice original selection intent');
    if(intent.source.kind!=='manual'||!intent.source.voiceCastingSelection||projectIntentDigest(intent.source.voiceCastingSelection.command)!==projectIntentDigest(command))throw new ProjectApplicationError('CONFLICT','voice original selection source');
    // A lookup may expose an incomplete original intent, but must never complete its native submission.
    return this.candidate({subject:authority.subject,projectId:authority.scope.projectId,candidateId:intent.changeId});
  }
  async prepareVoiceCastingSelection(input:Context&{command:unknown}){
    const command=capture(VoiceCastingSelectionCommandSchema,input.command),authority=await this.authority(input,'candidate:write'),context={subject:authority.subject,projectId:authority.scope.projectId},digest=this.digest(authority,'voice-casting-selection',command);
    const existing=await this.existing(authority,command.applicationId,digest);if(existing)return this.finishCandidate(context,existing);
    const source=this.options.voiceCastingSelection;if(!source)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','voice native selection host unavailable');
    const stored=await this.read(authority.versionKey);this.checkBase(stored,command);if(stored.state.head.schema_version!=='0.9.0-draft')throw new ProjectApplicationError('SCHEMA_UPGRADE_REQUIRED','voice native selection');
    let prepared:Awaited<ReturnType<typeof source.prepare>>;
    try{prepared=await source.prepare({key:{tenantId:authority.scope.tenantId,projectKey:authority.scope.projectId,preparationId:command.materialization.reference.preparationId,subjectId:authority.subject.userId,authorId:authority.actor.id,target:authority.versionKey},command,head:stored.state.head,writeVersion:stored.writeVersion,identities:{changeId:this.options.newId(),assetOperationId:this.options.newId(),targetOperationId:this.options.newId(),lockOperationId:this.options.newId()}});}
    catch(problem){if(!(problem instanceof AnchorNativePreparationError))throw problem;throw new ProjectApplicationError(problem.code==='INPUT_LIMIT'?'INPUT_LIMIT':problem.code==='NOT_FOUND'?'NOT_FOUND':problem.code==='CONFLICT'||problem.code==='STALE_SOURCE'?'CONFLICT':'INVALID_INPUT','voice native candidate preparation');}
    const request=capture(ChangeSetV09,prepared.request),evidence=capture(VoiceCastingSelectionEvidenceSchema,prepared.evidence);if(projectIntentDigest(evidence.command)!==projectIntentDigest(command))throw new ProjectApplicationError('STORAGE_FAILED','voice original native selection command');
    this.manualPolicy(request,stored);if(submitChangeSet(stored.state,request).status!=='candidate')throw new ProjectApplicationError('CONFLICT','voice native candidate history or locks');
    const saved=await this.options.intents.putCandidate({version:1,scope:authority.scope,applicationId:command.applicationId,actor:authority.actor,target:authority.versionKey,commandDigest:digest,source:{kind:'manual',voiceCastingSelection:evidence,...(prepared.retainedSources.length?{retainedSources:prepared.retainedSources}:{})},expectation:expectation(command),changeId:request.id,request});return this.finishCandidate(context,saved);
  }
}
