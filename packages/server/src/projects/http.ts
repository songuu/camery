import {Body,Controller,Delete,Get,Inject,Module,Param,Post,Put,Query,Req,Res} from '@nestjs/common';
import type {FastifyReply} from 'fastify';
import type {DynamicModule} from '@nestjs/common';
import {z} from 'zod';
import {accessId,AccessError} from '@camery/access';
import {StableId} from '@camery/ir';
import {WorkbenchGenerationLinkCommandSchema,WorkbenchGenerationLinkLookupSchema,WorkbenchGenerationLinkListSchema,WorkbenchGenerationLinkPageSchema,WorkbenchGenerationLinkSchema,WorkbenchGenerationLinkResultSchema,WORKBENCH_GENERATION_LINK_BYTES,WORKBENCH_GENERATION_LINK_COMMAND_BYTES} from '@camery/ir/workbench-generation-link';
import {GenerationPrepareCommandSchema,GenerationSubmitCommandSchema,GenerationPreparationReadSchema,GenerationJobReadSchema,GenerationReceiptLookupSchema,GenerationPreparationReceiptSchema,GenerationJobSchema,GenerationReceiptResultSchema,GENERATION_COMMAND_BYTES,GENERATION_PREPARATION_RECEIPT_BYTES,GENERATION_JOB_BYTES} from '@camery/ir/integration-generation';
import {generationCapture} from '../integrations/generation-data.js';
import {GenerationProgressResultSchema,GENERATION_PROGRESS_BYTES} from '@camery/ir/integration-generation';
import {GenerationInputStageResultSchema,GenerationConnectionCatalogSchema,GENERATION_INPUT_STAGE_BYTES,GENERATION_CONNECTION_CATALOG_BYTES} from '@camery/ir/integration-generation';
import {GenerationMediaPageSchema,GenerationMediaReadSchema,GenerationSelectionCommandSchema,GenerationSelectionSchema,GenerationSelectionLookupSchema,GenerationSelectionResultSchema,GENERATION_MEDIA_PAGE_BYTES} from '@camery/ir/generation-media';
import {GenerationAdmissionEstimateSchema,GENERATION_ADMISSION_BYTES} from '@camery/ir/generation-admission';
import {GenerationCandidateReviewCommandSchema,GenerationCandidateReviewSchema,GenerationReviewReadSchema,GenerationReviewLookupSchema,GenerationReviewReadResultSchema,GenerationReviewReceiptResultSchema,GENERATION_REVIEW_COMMAND_BYTES,GENERATION_REVIEW_RESULT_BYTES} from '@camery/ir/generation-candidate-review';
import {GenerationCancelCommandSchema,GenerationCancelLookupSchema,GenerationCancelReceiptSchema,GenerationCancelResultSchema,GENERATION_CANCEL_COMMAND_BYTES,GENERATION_CANCEL_RESULT_BYTES} from '@camery/ir/generation-cancellation';
import {GenerationTaskEventQuerySchema,GENERATION_TASK_EVENT_QUERY_BYTES} from '@camery/ir/generation-task-events';
import {sendGenerationTaskEventStream} from '../integrations/generation-task-event-http.js';
import {GenerationRecoveryCommandSchema,GenerationRecoveryLookupSchema,GenerationRecoveryReceiptSchema,GenerationRecoveryResultSchema,GENERATION_RECOVERY_COMMAND_BYTES,GENERATION_RECOVERY_RESULT_BYTES} from '@camery/ir/generation-recovery';
import {GenerationTaskListSchema,GenerationTaskPageSchema,GenerationTaskSnapshotSchema,GENERATION_TASK_QUERY_BYTES,GENERATION_TASK_PAGE_BYTES,GENERATION_TASK_SNAPSHOT_BYTES} from '@camery/ir/generation-tasks';
import {GenerationShotQuerySchema,GenerationShotDossierSchema,GENERATION_SHOT_QUERY_BYTES,GENERATION_SHOT_PAGE_BYTES} from '@camery/ir/generation-shot-dossier';
import {ShotMediaQuerySchema,ShotMediaDossierSchema,SHOT_MEDIA_QUERY_BYTES,SHOT_MEDIA_DOSSIER_BYTES} from '@camery/ir/shot-media-dossier';
import {EpisodeSoundQuerySchema,EpisodeSoundSourceSchema,EPISODE_SOUND_QUERY_BYTES,EPISODE_SOUND_SOURCE_BYTES} from '@camery/ir/episode-sound';
import {CueAudioCommandSchema,CUE_AUDIO_COMMAND_BYTES,CUE_AUDIO_HEADER_BYTES} from '@camery/ir/cue-audio-media';
import {TakeVideoCommandSchema,TAKE_VIDEO_COMMAND_BYTES,TAKE_VIDEO_HEADER_BYTES} from '@camery/ir/take-video-media';
import {SoundContinuationQuerySchema,SoundContinuationSourceSchema,SOUND_CONTINUATION_QUERY_BYTES,SOUND_CONTINUATION_SOURCE_BYTES} from '@camery/ir/episode-sound-continuation';
import {GenerationPublicationCommandSchema,GenerationPublicationQuerySchema,GenerationPublicationContextSchema,GENERATION_PUBLICATION_COMMAND_BYTES} from '@camery/ir/generation-publication';
import {AdoptedFrameMediaCommandSchema,ADOPTED_FRAME_COMMAND_BYTES,ADOPTED_FRAME_HEADER_BYTES} from '@camery/ir/adopted-frame-media';
import {AdoptedFrameReuseQuerySchema,AdoptedFrameReuseCommandSchema,AdoptedFrameReuseContextSchema,ADOPTED_FRAME_REUSE_COMMAND_BYTES,ADOPTED_FRAME_REUSE_CONTEXT_BYTES} from '@camery/ir/adopted-frame-reuse';
import {FrameAssetUsageQuerySchema,FrameAssetUsagePageSchema,FRAME_ASSET_USAGE_COMMAND_BYTES,FRAME_ASSET_USAGE_PAGE_BYTES} from '@camery/ir/frame-asset-usage';
import {FrameSwitchSourcesQuerySchema,FrameSwitchSourcesPageSchema,FrameSwitchContextQuerySchema,FrameSwitchContextSchema,FrameSwitchCommandSchema,FRAME_SWITCH_COMMAND_BYTES,FRAME_SWITCH_SOURCES_BYTES,FRAME_SWITCH_CONTEXT_BYTES} from '@camery/ir/frame-asset-switch';
import {DevelopmentCandidatePrepareSchema,WorkbenchAdoptSchema,WorkbenchCandidateDetailSchema,WorkbenchCandidateListQuerySchema,WorkbenchCandidatePageSchema,WorkbenchPreviewSchema,WorkbenchPreviewResultSchema,WorkbenchRejectSchema,WorkbenchStateSchema,WorkbenchSubmitSchema,WorkbenchUpgradeSchema,WorkbenchActionReceiptSchema,WorkbenchSnapshotSchema,WorkbenchReadQuerySchema,WorkbenchHistoryQuerySchema,WorkbenchObjectHistorySchema,WorkbenchCollectionSchema,WorkbenchReadyAssetQuerySchema} from '@camery/ir/workbench';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {OutlineUpgradeCandidateSchema} from '@camery/ir/outline-adoption';
import {AnchorNativePrepareCommandSchema} from '@camery/ir/anchor-native-http';
import {SceneFrameContextCommandSchema,SceneFrameContextSchema,SCENE_FRAME_CONTEXT_BYTES} from '@camery/ir/scene-frame-context';
import {VoiceAuditionContextCommandSchema,VoiceAuditionContextSchema,VOICE_AUDITION_CONTEXT_BYTES} from '@camery/ir/voice-audition-context';
import {CastingSelectionCommandSchema} from '@camery/ir/anchor-casting-selection';
import {VoiceCastingSelectionCommandSchema} from '@camery/ir/voice-casting-selection';
import {DirectorSceneQuerySchema,DIRECTOR_SCENE_CONTEXT_BYTES} from '@camery/ir/director-plan';
import {DirectorSceneContextSchema} from '@camery/ir/director-scene-context';
import {DirectorNativePrepareCommandSchema} from '@camery/ir/director-native-prepare';
import {BlockingContextQuerySchema,BLOCKING_CONTEXT_BYTES} from '@camery/ir/blocking-plan';
import {BlockingContextSchema} from '@camery/ir/blocking-context';
import {BlockingNativePrepareCommandSchema} from '@camery/ir/blocking-native-prepare';
import {ShotBlockingQuerySchema,ShotBlockingContextSchema,SHOT_BLOCKING_CONTEXT_BYTES} from '@camery/ir/shot-blocking-context';
import {ShotBlockingPrepareCommandSchema} from '@camery/ir/shot-blocking-prepare';
import {StoryboardNativePrepareCommandSchema} from '@camery/ir/storyboard-native-prepare';
import {ShotCardSearchQuerySchema,ShotCardSearchPageSchema,SHOT_CARD_PAGE_BYTES} from '@camery/ir/shot-cards';
import {ShotCardContextQuerySchema,ShotCardContextSchema,SHOT_CARD_CONTEXT_BYTES} from '@camery/ir/shot-card-context';
import {ShotCardPrepareCommandSchema} from '@camery/ir/shot-card-prepare';
import {ModeCapabilityCatalogSchema,ModelShootabilityQuerySchema,ModelShootabilityReportSchema,MODEL_SHOOTABILITY_REPORT_BYTES} from '@camery/ir/model-shootability';
import {RhythmQuerySchema,RhythmReportSchema,RHYTHM_REPORT_BYTES} from '@camery/ir/rhythm-strip';
import {StoryboardWorkbenchQuerySchema,StoryboardWorkbenchSchema,STORYBOARD_WORKBENCH_BYTES} from '@camery/ir/storyboard-workbench';
import {ShotRevisionCommandSchema} from '@camery/ir/shot-revision';
import {ShotStructureCommandSchema} from '@camery/ir/shot-structure';
import {RhythmNativePrepareCommandSchema} from '@camery/ir/rhythm-native-prepare';
import {ShotFramePromptQuerySchema,ShotFramePromptResultSchema,SHOT_FRAME_PROMPT_QUERY_BYTES,SHOT_FRAME_PROMPT_RESULT_BYTES} from '@camery/ir/shot-frame-prompt';
import {ShotFrameQuerySchema,ShotFrameContextSchema,SHOT_FRAME_CONTEXT_BYTES} from '@camery/ir/shot-frame-context';
import {APPEARANCE_TIMELINE_PAGE_BYTES,AppearanceTimelineQuerySchema,AppearanceTimelinePageSchema} from '@camery/ir/appearance-timeline';
import {APPEARANCE_RECOGNITION_SOURCE_BYTES,AppearanceRecognitionQuerySchema,AppearanceRecognitionSourceSchema} from '@camery/ir/appearance-recognition';
import {APPEARANCE_RECOGNITION_LAUNCH_BYTES,AppearanceRecognitionStartCommandSchema,AppearanceRecognitionLaunchReceiptSchema} from '@camery/ir/appearance-recognition-run';
import {APPEARANCE_RECOGNITION_READ_BYTES,AppearanceRecognitionProgressQuerySchema,AppearanceRecognitionProgressSchema,AppearanceRecognitionResultQuerySchema,AppearanceRecognitionResultPageSchema} from '@camery/ir/appearance-recognition-read';
import {APPEARANCE_RECOGNITION_CATALOG_BYTES,AppearanceRecognitionCatalogSchema} from '@camery/ir/appearance-recognition-catalog';
import {AppearanceRecognitionReviewCommandSchema,AppearanceRecognitionReviewReceiptSchema,APPEARANCE_REVIEW_RECEIPT_BYTES} from '@camery/ir/appearance-recognition-review';
import {AppearanceNativePrepareCommandSchema} from '@camery/ir/appearance-native-prepare';
import {ANCHOR_USAGE_PAGE_BYTES,AnchorUsageQuerySchema,AnchorUsagePageSchema} from '@camery/ir/anchor-native-usage';
import {RequireAccess} from '../policy.js';
import type {AuthRequest} from '../policy.js';
import {ProjectApplication} from './application.js';
import type {ProjectApplicationOptions} from './options.js';
import {ProjectApplicationError} from './intent-contracts.js';
import {captureProjectCommand} from './project-command-data.js';
import {WorkbenchDraftPutSchema,WorkbenchDraftSchema,WorkbenchDraftReceiptSchema,WorkbenchDraftReceiptLookupSchema,WorkbenchDraftReceiptResultSchema,WorkbenchDraftListQuerySchema,WorkbenchDraftPageSchema,WORKBENCH_DRAFT_COMMAND_BYTES,WORKBENCH_DRAFT_RECORD_BYTES} from '@camery/ir/workbench-draft';
import {draftCapture} from '../workbench/draft-data.js';
import {WorkbenchDraftPreviewQuerySchema,WorkbenchDraftPreviewPageSchema,WORKBENCH_DRAFT_PREVIEW_BYTES} from '@camery/ir/workbench-draft-preview';
import {WorkbenchLayoutContextSchema,WorkbenchLayoutPutSchema,WorkbenchLayoutSchema,WorkbenchLayoutReceiptSchema,WorkbenchLayoutReceiptLookupSchema,WorkbenchLayoutReceiptResultSchema,WORKBENCH_LAYOUT_COMMAND_BYTES,WORKBENCH_LAYOUT_HTTP_BYTES} from '@camery/ir/workbench-layout';
import {WorkbenchDraftCandidateSubmitSchema,WorkbenchDraftCandidateQuerySchema,WorkbenchDraftCandidatePageSchema,WorkbenchDraftCandidateReceiptLookupSchema,WorkbenchDraftCandidateReceiptResultSchema} from '@camery/ir/workbench-draft-candidate';
import {WorkbenchDraftLifecycleCommandSchema,WorkbenchDraftLifecycleReceiptSchema,WorkbenchDraftLifecycleReceiptLookupSchema,WorkbenchDraftLifecycleReceiptResultSchema,WORKBENCH_DRAFT_LIFECYCLE_BYTES} from '@camery/ir/workbench-draft-lifecycle';
const APPLICATION=Symbol('camery.project.application');
const requestBytes=532480;
function parse<S extends z.ZodType>(schema:S,input:unknown):z.infer<S>{
  try{const result=schema.safeParse(snapshotJson(input,requestBytes));if(result.success)return result.data;}
  catch(error){if(error instanceof JsonBoundaryError&&error.code==='INPUT_LIMIT')throw new ProjectApplicationError('INPUT_LIMIT','HTTP request');}
  throw new ProjectApplicationError('INVALID_INPUT','HTTP request');
}
function query<S extends z.ZodType>(schema:S,input:unknown):z.infer<S>{
  if(!input||typeof input!=='object'||Array.isArray(input))throw new ProjectApplicationError('INVALID_INPUT','HTTP query');
  const data:Record<string,unknown>=Object.create(null);
  for(const [name,descriptor] of Object.entries(Object.getOwnPropertyDescriptors(input))){if(!descriptor.enumerable||!('value' in descriptor))throw new ProjectApplicationError('INVALID_INPUT','HTTP query');data[name]=descriptor.value;}
  return parse(schema,data);
}
function idempotency(request:AuthRequest,applicationId?:string):string{
  const count=request.raw.rawHeaders.filter((name,index)=>index%2===0&&name.toLowerCase()==='idempotency-key').length;
  const key=request.headers['idempotency-key'];
  if(count!==1||typeof key!=='string'||!accessId.safeParse(key).success||applicationId!==undefined&&key!==applicationId)throw new ProjectApplicationError('INVALID_INPUT','idempotency key');
  return key;
}
async function envelope<S extends z.ZodType>(schema:S,result:Promise<unknown>,request:AuthRequest,completeBudget?:number):Promise<{data:z.infer<S>;requestId:string}>{
  const data=await result;
  try{const response={data:schema.parse(snapshotJson(data,completeBudget??1048576,65536)),requestId:request.id};if(completeBudget!==undefined)snapshotJson(response,completeBudget,65536);return response;}
  catch{throw new ProjectApplicationError('STORAGE_FAILED','HTTP response projection');}
}
const candidateIdSchema=StableId.refine(value=>value.length===26);
@Controller('api/v1/projects/:projectId')
class ProjectController{
  constructor(@Inject(APPLICATION) private readonly application:ProjectApplication){}
  @Post('generations/candidates/list') @RequireAccess('project:read')
  listGenerationCandidates(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=generationCapture(GenerationJobReadSchema,input,1024);return envelope(GenerationMediaPageSchema,this.application.readGenerationCandidates({subject:request.principal,projectId,command}),request,GENERATION_MEDIA_PAGE_BYTES);}
  @Post('workbench/panels/media/read') @RequireAccess('project:read')
  async adoptedFrameMedia(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown,@Res() response:FastifyReply){const command=generationCapture(AdoptedFrameMediaCommandSchema,input,ADOPTED_FRAME_COMMAND_BYTES),value=await this.application.readAdoptedFrameMedia({subject:request.principal,projectId,command}),header=encodeURIComponent(JSON.stringify(value.receipt));if(header.length>ADOPTED_FRAME_HEADER_BYTES)throw new ProjectApplicationError('INPUT_LIMIT','complete adopted frame observation header');const extension=value.receipt.image.mime==='image/png'?'png':value.receipt.image.mime==='image/jpeg'?'jpg':'webp';return response.status(200).header('Cache-Control','no-store').header('X-Content-Type-Options','nosniff').header('Content-Type',value.receipt.image.mime).header('Content-Length',String(value.bytes.byteLength)).header('Content-Disposition',`attachment; filename="${command.asset.id}.${extension}"`).header('X-Camery-Frame-Receipt',header).send(Buffer.from(value.bytes));}
  @Post('generations/publications/read') @RequireAccess('project:read')
  readGenerationPublication(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=generationCapture(GenerationPublicationCommandSchema,input,GENERATION_PUBLICATION_COMMAND_BYTES);return envelope(WorkbenchCandidateDetailSchema,this.application.readGenerationPublication({subject:request.principal,projectId,command}),request,983040);}
  @Post('workbench/panels/reuse/context') @RequireAccess('project:read')
  adoptedFrameReuseContext(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=generationCapture(AdoptedFrameReuseQuerySchema,input,4096);return envelope(AdoptedFrameReuseContextSchema,this.application.adoptedFrameReuseContext({subject:request.principal,projectId,command}),request,ADOPTED_FRAME_REUSE_CONTEXT_BYTES);}
  @Post('workbench/panels/reuse/read') @RequireAccess('project:read')
  readAdoptedFrameReuse(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=generationCapture(AdoptedFrameReuseCommandSchema,input,ADOPTED_FRAME_REUSE_COMMAND_BYTES);return envelope(WorkbenchCandidateDetailSchema,this.application.readAdoptedFrameReuse({subject:request.principal,projectId,command}),request,983040);}
  @Post('workbench/panels/usage/read') @RequireAccess('project:read')
  frameAssetUsage(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=generationCapture(FrameAssetUsageQuerySchema,input,FRAME_ASSET_USAGE_COMMAND_BYTES);return envelope(FrameAssetUsagePageSchema,this.application.frameAssetUsage({subject:request.principal,projectId,command}),request,FRAME_ASSET_USAGE_PAGE_BYTES);}
  @Post('workbench/panels/switch/sources') @RequireAccess('project:read')
  frameSwitchSources(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=generationCapture(FrameSwitchSourcesQuerySchema,input,8192);return envelope(FrameSwitchSourcesPageSchema,this.application.frameSwitchSources({subject:request.principal,projectId,command}),request,FRAME_SWITCH_SOURCES_BYTES);}
  @Post('workbench/panels/switch/context') @RequireAccess('project:read')
  frameSwitchContext(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=generationCapture(FrameSwitchContextQuerySchema,input,FRAME_SWITCH_COMMAND_BYTES);return envelope(FrameSwitchContextSchema,this.application.frameSwitchContext({subject:request.principal,projectId,command}),request,FRAME_SWITCH_CONTEXT_BYTES);}
  @Post('workbench/panels/switch/read') @RequireAccess('project:read')
  readFrameAssetSwitch(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=generationCapture(FrameSwitchCommandSchema,input,FRAME_SWITCH_COMMAND_BYTES);return envelope(WorkbenchCandidateDetailSchema,this.application.readFrameAssetSwitch({subject:request.principal,projectId,command}),request,983040);}
  @Post('workbench/panels/switch') @RequireAccess('candidate:write')
  prepareFrameAssetSwitch(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=generationCapture(FrameSwitchCommandSchema,input,FRAME_SWITCH_COMMAND_BYTES);idempotency(request,command.applicationId);return envelope(WorkbenchCandidateDetailSchema,this.application.prepareFrameAssetSwitch({subject:request.principal,projectId,command}),request,983040);}
  @Post('workbench/panels/reuse') @RequireAccess('candidate:write')
  prepareAdoptedFrameReuse(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=generationCapture(AdoptedFrameReuseCommandSchema,input,ADOPTED_FRAME_REUSE_COMMAND_BYTES);idempotency(request,command.applicationId);return envelope(WorkbenchCandidateDetailSchema,this.application.prepareAdoptedFrameReuse({subject:request.principal,projectId,command}),request,983040);}
  @Post('generations/publications/context') @RequireAccess('project:read')
  generationPublicationContext(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=generationCapture(GenerationPublicationQuerySchema,input,4096);return envelope(GenerationPublicationContextSchema,this.application.generationPublicationContext({subject:request.principal,projectId,command}),request,262144);}
  @Post('generations/publications') @RequireAccess('candidate:write')
  prepareGenerationPublication(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=generationCapture(GenerationPublicationCommandSchema,input,GENERATION_PUBLICATION_COMMAND_BYTES);idempotency(request,command.applicationId);return envelope(WorkbenchCandidateDetailSchema,this.application.prepareGenerationPublication({subject:request.principal,projectId,command}),request,983040);}
  @Post('generations/candidates/media') @RequireAccess('project:read')
  async generationCandidateMedia(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown,@Res() response:FastifyReply){const command=generationCapture(GenerationMediaReadSchema,input,1024),value=await this.application.readGenerationCandidateMedia({subject:request.principal,projectId,command}),extension=value.receipt.image.mime==='image/png'?'png':value.receipt.image.mime==='image/jpeg'?'jpg':'webp';return response.status(200).header('Cache-Control','no-store').header('X-Content-Type-Options','nosniff').header('Content-Type',value.receipt.image.mime).header('Content-Length',String(value.bytes.byteLength)).header('Content-Disposition',`attachment; filename="${value.receipt.candidateId}.${extension}"`).send(Buffer.from(value.bytes));}
  @Post('generations/candidates/select') @RequireAccess('candidate:write')
  selectGenerationCandidate(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=generationCapture(GenerationSelectionCommandSchema,input,8192);return envelope(GenerationSelectionSchema,this.application.selectGenerationCandidate({subject:request.principal,projectId,command,requestKey:idempotency(request)}),request,32768);}
  @Post('generations/candidates/selection-receipts/read') @RequireAccess('project:read')
  readGenerationChoice(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=generationCapture(GenerationSelectionLookupSchema,input,4096);return envelope(GenerationSelectionResultSchema,this.application.readGenerationSelectionReceipt({subject:request.principal,projectId,command}),request,32768);}
  @Post('generations/connections/list') @RequireAccess('project:read')
  listGenerationConnections(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){generationCapture(z.strictObject({}),input,1024);return envelope(GenerationConnectionCatalogSchema,this.application.listFrameGenerationConnections({subject:request.principal,projectId}),request,GENERATION_CONNECTION_CATALOG_BYTES);}
  @Post('generations/inputs/stage') @RequireAccess('candidate:write')
  stageGenerationInputs(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=generationCapture(GenerationPrepareCommandSchema,input,GENERATION_COMMAND_BYTES);return envelope(GenerationInputStageResultSchema,this.application.stageFrameGenerationInputs({subject:request.principal,projectId,command,requestKey:idempotency(request)}),request,GENERATION_INPUT_STAGE_BYTES);}
  @Post('generations/progress/read') @RequireAccess('project:read')
  readGenerationProgress(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=generationCapture(GenerationJobReadSchema,input,1024);return envelope(GenerationProgressResultSchema,this.application.readFrameGenerationProgress({subject:request.principal,projectId,command}),request,GENERATION_PROGRESS_BYTES);}
  @Post('generations/admission/read') @RequireAccess('project:read')
  readGenerationAdmission(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=generationCapture(GenerationPreparationReadSchema,input,1024);return envelope(GenerationAdmissionEstimateSchema,this.application.readGenerationAdmission({subject:request.principal,projectId,command}),request,GENERATION_ADMISSION_BYTES);}
  @Post('generations/tasks/list') @RequireAccess('project:read')
  listGenerationTasks(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=generationCapture(GenerationTaskListSchema,input,GENERATION_TASK_QUERY_BYTES);return envelope(GenerationTaskPageSchema,this.application.listGenerationTasks({subject:request.principal,projectId,command}),request,GENERATION_TASK_PAGE_BYTES);}
  @Post('generations/shots/dossier') @RequireAccess('project:read')
  readGenerationShotDossier(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=generationCapture(GenerationShotQuerySchema,input,GENERATION_SHOT_QUERY_BYTES);return envelope(GenerationShotDossierSchema,this.application.readGenerationShotDossier({subject:request.principal,projectId,command}),request,GENERATION_SHOT_PAGE_BYTES);}
  @Post('workbench/shots/media/read') @RequireAccess('project:read')
  readShotMediaDossier(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=generationCapture(ShotMediaQuerySchema,input,SHOT_MEDIA_QUERY_BYTES);return envelope(ShotMediaDossierSchema,this.application.shotMediaDossier({subject:request.principal,projectId,command}),request,SHOT_MEDIA_DOSSIER_BYTES);}
  @Post('generations/tasks/read') @RequireAccess('project:read')
  readGenerationTaskSnapshot(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=generationCapture(GenerationJobReadSchema,input,1024);return envelope(GenerationTaskSnapshotSchema,this.application.readGenerationTaskSnapshot({subject:request.principal,projectId,command}),request,GENERATION_TASK_SNAPSHOT_BYTES);}
  @Post('generations/candidates/review/read') @RequireAccess('project:read')
  readGenerationCandidateReview(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=generationCapture(GenerationReviewReadSchema,input,2048);return envelope(GenerationReviewReadResultSchema,this.application.readGenerationCandidateReview({subject:request.principal,projectId,command}),request,GENERATION_REVIEW_RESULT_BYTES);}
  @Post('generations/candidates/review/put') @RequireAccess('candidate:write')
  putGenerationCandidateReview(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=generationCapture(GenerationCandidateReviewCommandSchema,input,GENERATION_REVIEW_COMMAND_BYTES);return envelope(GenerationCandidateReviewSchema,this.application.putGenerationCandidateReview({subject:request.principal,projectId,command,requestKey:idempotency(request)}),request,GENERATION_REVIEW_RESULT_BYTES);}
  @Post('generations/candidates/review/receipt') @RequireAccess('project:read')
  readGenerationReviewReceipt(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=generationCapture(GenerationReviewLookupSchema,input,4096);return envelope(GenerationReviewReceiptResultSchema,this.application.readGenerationReviewReceipt({subject:request.principal,projectId,command}),request,GENERATION_REVIEW_RESULT_BYTES);}
  @Post('generations/tasks/cancel') @RequireAccess('candidate:write')
  cancelGenerationTask(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=generationCapture(GenerationCancelCommandSchema,input,GENERATION_CANCEL_COMMAND_BYTES);return envelope(GenerationCancelReceiptSchema,this.application.cancelGenerationTask({subject:request.principal,projectId,command,requestKey:idempotency(request)}),request,GENERATION_CANCEL_RESULT_BYTES);}
  @Post('generations/tasks/cancel/read') @RequireAccess('project:read')
  readGenerationCancelReceipt(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=generationCapture(GenerationCancelLookupSchema,input,4096);return envelope(GenerationCancelResultSchema,this.application.readGenerationCancelReceipt({subject:request.principal,projectId,command}),request,GENERATION_CANCEL_RESULT_BYTES);}
  @Post('generations/tasks/events') @RequireAccess('project:read')
  generationTaskEvents(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown,@Res() reply:FastifyReply){const command=generationCapture(GenerationTaskEventQuerySchema,input,GENERATION_TASK_EVENT_QUERY_BYTES);return sendGenerationTaskEventStream(reply,command,async cursor=>{if(!request.refreshPrincipal)throw new AccessError('UNAUTHENTICATED');const subject=await request.refreshPrincipal();return this.application.observeGenerationTask({subject,projectId,command:{...command,...(cursor?{cursor}:{})}});});}
  @Post('generations/tasks/recover') @RequireAccess('candidate:write')
  recoverGenerationTask(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=generationCapture(GenerationRecoveryCommandSchema,input,GENERATION_RECOVERY_COMMAND_BYTES);return envelope(GenerationRecoveryReceiptSchema,this.application.recoverGenerationTask({subject:request.principal,projectId,command,requestKey:idempotency(request)}),request,GENERATION_RECOVERY_RESULT_BYTES);}
  @Post('generations/tasks/recovery/read') @RequireAccess('project:read')
  readGenerationTaskRecovery(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=generationCapture(GenerationRecoveryLookupSchema,input,4096);return envelope(GenerationRecoveryResultSchema,this.application.readGenerationTaskRecovery({subject:request.principal,projectId,command}),request,GENERATION_RECOVERY_RESULT_BYTES);}
  @Post('generations/prepare') @RequireAccess('candidate:write')
  prepareFrameGeneration(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=generationCapture(GenerationPrepareCommandSchema,input,GENERATION_COMMAND_BYTES);return envelope(GenerationPreparationReceiptSchema,this.application.prepareFrameGeneration({subject:request.principal,projectId,command,requestKey:idempotency(request)}),request,GENERATION_PREPARATION_RECEIPT_BYTES);}
  @Post('generations/submit') @RequireAccess('candidate:write')
  submitFrameGeneration(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=generationCapture(GenerationSubmitCommandSchema,input,1024);return envelope(GenerationJobSchema,this.application.submitFrameGeneration({subject:request.principal,projectId,command,requestKey:idempotency(request)}),request,GENERATION_JOB_BYTES);}
  @Post('generations/preparations/read') @RequireAccess('project:read')
  readFramePreparation(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=generationCapture(GenerationPreparationReadSchema,input,1024);return envelope(GenerationPreparationReceiptSchema,this.application.readFrameGenerationPreparation({subject:request.principal,projectId,command}),request,GENERATION_PREPARATION_RECEIPT_BYTES);}
  @Post('generations/jobs/read') @RequireAccess('project:read')
  readFrameJob(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=generationCapture(GenerationJobReadSchema,input,1024);return envelope(GenerationJobSchema,this.application.readFrameGenerationJob({subject:request.principal,projectId,command}),request,GENERATION_JOB_BYTES);}
  @Post('generations/request-receipts/read') @RequireAccess('project:read')
  readGenerationReceipt(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=generationCapture(GenerationReceiptLookupSchema,input,4096);return envelope(GenerationReceiptResultSchema,this.application.readFrameGenerationReceipt({subject:request.principal,projectId,command}),request,16384);}
  @Post('workbench/generation-links/list') @RequireAccess('project:read')
  listGenerationLinks(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=draftCapture(WorkbenchGenerationLinkListSchema,input,8192);return envelope(WorkbenchGenerationLinkPageSchema,this.application.listWorkbenchGenerationLinks({subject:request.principal,projectId,command}),request,131072);}
  @Post('workbench/generation-links') @RequireAccess('candidate:write')
  registerGenerationLink(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=draftCapture(WorkbenchGenerationLinkCommandSchema,input,WORKBENCH_GENERATION_LINK_COMMAND_BYTES);return envelope(WorkbenchGenerationLinkSchema,this.application.registerWorkbenchGenerationLink({subject:request.principal,projectId,requestKey:idempotency(request,command.prepareKey),command}),request,WORKBENCH_GENERATION_LINK_BYTES);}
  @Post('workbench/generation-links/read') @RequireAccess('project:read')
  readGenerationLink(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){const command=draftCapture(WorkbenchGenerationLinkLookupSchema,input,1024);return envelope(WorkbenchGenerationLinkResultSchema,this.application.readWorkbenchGenerationLink({subject:request.principal,projectId,command}),request,WORKBENCH_GENERATION_LINK_BYTES);}
  @Post('workbench/drafts/:draftId/archive') @RequireAccess('candidate:write')
  archiveDraft(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Param('draftId') draftId:string,@Body() body:unknown){const command=draftCapture(WorkbenchDraftLifecycleCommandSchema,body,1024);return envelope(WorkbenchDraftLifecycleReceiptSchema,this.application.mutateWorkbenchDraft({subject:request.principal,projectId,draftId:parse(candidateIdSchema,draftId),operation:'draft_archive',requestKey:idempotency(request),command}),request,WORKBENCH_DRAFT_LIFECYCLE_BYTES);}
  @Delete('workbench/drafts/:draftId') @RequireAccess('candidate:write')
  deleteDraft(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Param('draftId') draftId:string,@Body() body:unknown){const command=draftCapture(WorkbenchDraftLifecycleCommandSchema,body,1024);return envelope(WorkbenchDraftLifecycleReceiptSchema,this.application.mutateWorkbenchDraft({subject:request.principal,projectId,draftId:parse(candidateIdSchema,draftId),operation:'draft_delete',requestKey:idempotency(request),command}),request,WORKBENCH_DRAFT_LIFECYCLE_BYTES);}
  @Get('workbench/drafts/:draftId/candidates') @RequireAccess('project:read')
  draftCandidates(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Param('draftId') draftId:string,@Query() input:unknown){const command=query(WorkbenchDraftCandidateQuerySchema,input);return envelope(WorkbenchDraftCandidatePageSchema,this.application.listWorkbenchDraftCandidates({subject:request.principal,projectId,draftId:parse(candidateIdSchema,draftId),command}),request,131072);}
  @Post('workbench/drafts/:draftId/submit-candidate') @RequireAccess('candidate:write')
  submitDraftCandidate(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Param('draftId') draftId:string,@Body() body:unknown){const command=draftCapture(WorkbenchDraftCandidateSubmitSchema,body,4096);return envelope(WorkbenchCandidateDetailSchema,this.application.submitWorkbenchDraftCandidate({subject:request.principal,projectId,draftId:parse(candidateIdSchema,draftId),requestKey:idempotency(request),command}),request,983040);}
  @Post('workbench/drafts/:draftId/submit-candidate/read') @RequireAccess('project:read')
  readDraftCandidate(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Param('draftId') draftId:string,@Body() body:unknown){const command=draftCapture(WorkbenchDraftCandidateSubmitSchema,body,4096);return envelope(WorkbenchCandidateDetailSchema,this.application.readWorkbenchDraftCandidatePreparation({subject:request.principal,projectId,draftId:parse(candidateIdSchema,draftId),command}),request,983040);}
  @Get('workbench/layout') @RequireAccess('project:read')
  layout(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Query() input:unknown){const command=query(WorkbenchLayoutContextSchema,input);return envelope(WorkbenchLayoutSchema,this.application.readWorkbenchLayout({subject:request.principal,projectId,command}),request,WORKBENCH_LAYOUT_HTTP_BYTES);}
  @Put('workbench/layout') @RequireAccess('candidate:write')
  putLayout(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){const command=draftCapture(WorkbenchLayoutPutSchema,body,WORKBENCH_LAYOUT_COMMAND_BYTES);return envelope(WorkbenchLayoutReceiptSchema,this.application.putWorkbenchLayout({subject:request.principal,projectId,requestKey:idempotency(request),command}),request,WORKBENCH_LAYOUT_HTTP_BYTES);}
  @Post('workbench/drafts/:draftId/preview') @RequireAccess('project:read')
  previewDraft(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Param('draftId') draftId:string,@Body() body:unknown){const command=draftCapture(WorkbenchDraftPreviewQuerySchema,body,8192);return envelope(WorkbenchDraftPreviewPageSchema,this.application.previewWorkbenchDraft({subject:request.principal,projectId,draftId:parse(candidateIdSchema,draftId),command}),request,WORKBENCH_DRAFT_PREVIEW_BYTES);}
  @Put('workbench/drafts/:draftId') @RequireAccess('candidate:write')
  putDraft(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Param('draftId') draftId:string,@Body() body:unknown){const command=draftCapture(WorkbenchDraftPutSchema,body,WORKBENCH_DRAFT_COMMAND_BYTES);return envelope(WorkbenchDraftReceiptSchema,this.application.putWorkbenchDraft({subject:request.principal,projectId,draftId:parse(candidateIdSchema,draftId),requestKey:idempotency(request),command}),request,WORKBENCH_DRAFT_RECORD_BYTES+65536);}
  @Get('workbench/drafts') @RequireAccess('project:read')
  drafts(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Query() input:unknown){const command=query(WorkbenchDraftListQuerySchema.extend({includeArchived:z.preprocess(value=>value==='true'?true:value==='false'?false:value,z.boolean()).optional()}),input);return envelope(WorkbenchDraftPageSchema,this.application.listWorkbenchDrafts({subject:request.principal,projectId,command}),request,262144);}
  @Get('workbench/drafts/:draftId') @RequireAccess('project:read')
  draft(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Param('draftId') draftId:string,@Query() input:unknown){query(z.strictObject({}),input);return envelope(WorkbenchDraftSchema,this.application.readWorkbenchDraft({subject:request.principal,projectId,draftId:parse(candidateIdSchema,draftId)}),request,WORKBENCH_DRAFT_RECORD_BYTES+65536);}
  @Get('workbench/request-receipts') @RequireAccess('project:read')
  async draftReceipt(@Req() request:AuthRequest,@Res({passthrough:true}) reply:FastifyReply,@Param('projectId') projectId:string,@Query() input:unknown){const command=query(z.discriminatedUnion('operation',[WorkbenchDraftReceiptLookupSchema,WorkbenchLayoutReceiptLookupSchema,WorkbenchDraftCandidateReceiptLookupSchema,WorkbenchDraftLifecycleReceiptLookupSchema]),input),value=command.operation==='draft_archive'||command.operation==='draft_delete'?await this.application.readWorkbenchDraftLifecycleReceipt({subject:request.principal,projectId,command}):command.operation==='draft_submit'?await this.application.readWorkbenchDraftSubmitReceipt({subject:request.principal,projectId,command}):command.operation==='layout_put'?await this.application.readWorkbenchLayoutReceipt({subject:request.principal,projectId,command}):await this.application.readWorkbenchDraftReceipt({subject:request.principal,projectId,command});if(value.state==='unresolved')reply.code(202);return envelope(z.union([WorkbenchDraftReceiptResultSchema,WorkbenchLayoutReceiptResultSchema,WorkbenchDraftCandidateReceiptResultSchema,WorkbenchDraftLifecycleReceiptResultSchema]),Promise.resolve(value),request,WORKBENCH_DRAFT_RECORD_BYTES+65536);}
  @Get('workbench/schema-upgrades/:candidateId') @RequireAccess('project:read')
  upgradeCandidate(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Param('candidateId') candidateId:string,@Query() input:unknown){
    query(z.strictObject({}),input);return envelope(OutlineUpgradeCandidateSchema,this.application.upgradeCandidate({subject:request.principal,projectId,candidateId:parse(candidateIdSchema,candidateId)}),request,983040);
  }
  @Post('anchors/voice-context/read') @RequireAccess('project:read')
  voiceAuditionContext(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=parse(VoiceAuditionContextCommandSchema,body);return envelope(VoiceAuditionContextSchema,this.application.voiceAuditionContext({subject:request.principal,projectId,command}),request,VOICE_AUDITION_CONTEXT_BYTES);
  }
  @Post('anchors/frame-context/read') @RequireAccess('project:read')
  sceneFrameContext(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=parse(SceneFrameContextCommandSchema,body);return envelope(SceneFrameContextSchema,this.application.sceneFrameContext({subject:request.principal,projectId,command}),request,SCENE_FRAME_CONTEXT_BYTES);
  }
  @Get('anchors/usage') @RequireAccess('project:read')
  anchorUsage(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Query() input:unknown){
    return envelope(AnchorUsagePageSchema,this.application.anchorUsage({subject:request.principal,projectId,command:query(AnchorUsageQuerySchema,input)}),request,ANCHOR_USAGE_PAGE_BYTES);
  }
  @Get('workbench') @RequireAccess('project:read')
  snapshot(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Query() input:unknown){
    return envelope(WorkbenchSnapshotSchema,this.application.readSnapshot({subject:request.principal,projectId,command:query(WorkbenchReadQuerySchema,input)}),request);
  }
  @Get('workbench/objects/:collection/:objectId/history') @RequireAccess('project:read')
  history(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Param('collection') collection:string,@Param('objectId') objectId:string,@Query() input:unknown){
    return envelope(WorkbenchObjectHistorySchema,this.application.readObjectHistory({subject:request.principal,projectId,collection:parse(WorkbenchCollectionSchema,collection),objectId:parse(candidateIdSchema,objectId),command:query(WorkbenchHistoryQuerySchema,input)}),request);
  }
  @Get('workbench/assets/:assetId/versions/:version') @RequireAccess('project:read')
  asset(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Param('assetId') assetId:string,@Param('version') version:string,@Query() input:unknown){
    return envelope(z.never(),this.application.readReadyAsset({subject:request.principal,projectId,assetId:parse(candidateIdSchema,assetId),version:parse(z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER),version),command:query(WorkbenchReadyAssetQuerySchema,input)}),request);
  }
  @Get('workbench/state') @RequireAccess('project:read')
  state(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Query() input:unknown){
    query(z.strictObject({}),input);return envelope(WorkbenchStateSchema,this.application.state({subject:request.principal,projectId}),request);
  }
  @Get('workbench/candidates') @RequireAccess('project:read')
  list(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Query() input:unknown){
    const values=query(WorkbenchCandidateListQuerySchema,input);
    return envelope(WorkbenchCandidatePageSchema,this.application.listCandidates({subject:request.principal,projectId,...(values.runId===undefined?{}:{runId:values.runId}),...(values.cursor===undefined?{}:{cursor:values.cursor}),...(values.limit===undefined?{}:{limit:values.limit})}),request);
  }
  @Get('workbench/candidates/:candidateId') @RequireAccess('project:read')
  candidate(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Param('candidateId') candidateId:string,@Query() input:unknown){
    query(z.strictObject({}),input);return envelope(WorkbenchCandidateDetailSchema,this.application.candidate({subject:request.principal,projectId,candidateId:parse(candidateIdSchema,candidateId)}),request);
  }
  @Post('workbench/changes/preview') @RequireAccess('candidate:write')
  preview(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=parse(WorkbenchPreviewSchema,body);return envelope(WorkbenchPreviewResultSchema,this.application.previewChange({subject:request.principal,projectId,command}),request);
  }
  @Post('workbench/candidates') @RequireAccess('candidate:write')
  submit(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=parse(WorkbenchSubmitSchema,body);idempotency(request,command.applicationId);return envelope(WorkbenchCandidateDetailSchema,this.application.submitCandidate({subject:request.principal,projectId,command}),request);
  }
  @Post('anchors/candidates') @RequireAccess('candidate:write')
  anchor(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=parse(AnchorNativePrepareCommandSchema,body);idempotency(request,command.applicationId);
    return envelope(WorkbenchCandidateDetailSchema,this.application.prepareAnchor({subject:request.principal,projectId,command}),request);
  }
  @Post('anchors/appearance-timeline/read') @RequireAccess('project:read')
  appearanceTimeline(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=parse(AppearanceTimelineQuerySchema,body);return envelope(AppearanceTimelinePageSchema,this.application.appearanceTimeline({subject:request.principal,projectId,command}),request,APPEARANCE_TIMELINE_PAGE_BYTES);
  }
  @Post('anchors/appearance-recognition/source') @RequireAccess('project:read')
  appearanceRecognitionSource(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=parse(AppearanceRecognitionQuerySchema,body);return envelope(AppearanceRecognitionSourceSchema,this.application.appearanceRecognitionSource({subject:request.principal,projectId,command}),request,APPEARANCE_RECOGNITION_SOURCE_BYTES);
  }
  @Get('anchors/appearance-recognition/catalog') @RequireAccess('project:read')
  appearanceRecognitionCatalog(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Query() input:unknown){
    query(z.strictObject({}),input);return envelope(AppearanceRecognitionCatalogSchema,this.application.appearanceRecognitionCatalog({subject:request.principal,projectId}),request,APPEARANCE_RECOGNITION_CATALOG_BYTES);
  }
  @Post('anchors/appearance-recognition/launches/read') @RequireAccess('project:read')
  readAppearanceRecognitionLaunch(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=parse(AppearanceRecognitionStartCommandSchema,body);return envelope(AppearanceRecognitionLaunchReceiptSchema,this.application.readAppearanceRecognitionLaunch({subject:request.principal,projectId,command}),request,APPEARANCE_RECOGNITION_LAUNCH_BYTES);
  }
  @Post('anchors/appearance-recognition/progress') @RequireAccess('project:read')
  appearanceRecognitionProgress(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=parse(AppearanceRecognitionProgressQuerySchema,body);return envelope(AppearanceRecognitionProgressSchema,this.application.readAppearanceRecognitionProgress({subject:request.principal,projectId,command}),request,APPEARANCE_RECOGNITION_READ_BYTES);
  }
  @Post('anchors/appearance-recognition/result') @RequireAccess('project:read')
  appearanceRecognitionResult(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=parse(AppearanceRecognitionResultQuerySchema,body);return envelope(AppearanceRecognitionResultPageSchema,this.application.readAppearanceRecognitionResult({subject:request.principal,projectId,command}),request,APPEARANCE_RECOGNITION_READ_BYTES);
  }
  @Post('anchors/appearance-recognition/launches') @RequireAccess('candidate:write')
  startAppearanceRecognition(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=parse(AppearanceRecognitionStartCommandSchema,body);idempotency(request,command.runId);return envelope(AppearanceRecognitionLaunchReceiptSchema,this.application.startAppearanceRecognition({subject:request.principal,projectId,command}),request,APPEARANCE_RECOGNITION_LAUNCH_BYTES);
  }
  @Post('anchors/appearance-recognition/reviews/read') @RequireAccess('project:read')
  readAppearanceRecognitionReview(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=parse(AppearanceRecognitionReviewCommandSchema,body);return envelope(AppearanceRecognitionReviewReceiptSchema,this.application.readAppearanceRecognitionReview({subject:request.principal,projectId,command}),request,APPEARANCE_REVIEW_RECEIPT_BYTES);
  }
  @Post('anchors/appearance-recognition/reviews') @RequireAccess('candidate:review')
  reviewAppearanceRecognition(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=parse(AppearanceRecognitionReviewCommandSchema,body);idempotency(request,command.reviewId);return envelope(AppearanceRecognitionReviewReceiptSchema,this.application.reviewAppearanceRecognition({subject:request.principal,projectId,command}),request,APPEARANCE_REVIEW_RECEIPT_BYTES);
  }
  @Post('direction/scene-context/read') @RequireAccess('project:read')
  directorScene(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=parse(DirectorSceneQuerySchema,body);return envelope(DirectorSceneContextSchema,this.application.readDirectorSceneContext({subject:request.principal,projectId,command}),request,DIRECTOR_SCENE_CONTEXT_BYTES);
  }
  @Post('direction/blocking-context/read') @RequireAccess('project:read')
  blockingContext(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=parse(BlockingContextQuerySchema,body);return envelope(BlockingContextSchema,this.application.readBlockingContext({subject:request.principal,projectId,command}),request,BLOCKING_CONTEXT_BYTES);
  }
  @Post('direction/shot-camera-context/read') @RequireAccess('project:read')
  shotCameraContext(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=parse(ShotBlockingQuerySchema,body);return envelope(ShotBlockingContextSchema,this.application.readShotBlockingContext({subject:request.principal,projectId,command}),request,SHOT_BLOCKING_CONTEXT_BYTES);
  }
  @Post('direction/shot-frame-context/read') @RequireAccess('project:read')
  shotFrameContext(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=parse(ShotFrameQuerySchema,body);return envelope(ShotFrameContextSchema,this.application.readShotFrameContext({subject:request.principal,projectId,command}),request,SHOT_FRAME_CONTEXT_BYTES);
  }
  // Compile is a read-only calculation; generation prepare and submit remain separate operations.
  @Post('direction/shot-frame-prompt/read') @RequireAccess('project:read')
  framePrompt(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=captureProjectCommand(ShotFramePromptQuerySchema,body,'frame prompt HTTP input',SHOT_FRAME_PROMPT_QUERY_BYTES);return envelope(ShotFramePromptResultSchema,this.application.compileShotFramePrompt({subject:request.principal,projectId,command}),request,SHOT_FRAME_PROMPT_RESULT_BYTES);
  }
  @Post('direction/shot-camera-candidates/read') @RequireAccess('project:read')
  readShotCamera(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=parse(ShotBlockingPrepareCommandSchema,body);return envelope(WorkbenchCandidateDetailSchema,this.application.readShotBlockingPreparation({subject:request.principal,projectId,command}),request,983040);
  }
  @Post('storyboard/edit-candidates/read') @RequireAccess('project:read')
  readStoryboard(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=parse(StoryboardNativePrepareCommandSchema,body);return envelope(WorkbenchCandidateDetailSchema,this.application.readStoryboardPreparation({subject:request.principal,projectId,command}),request,983040);
  }
  @Post('storyboard/shot-cards/search') @RequireAccess('project:read')
  shotCards(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=parse(ShotCardSearchQuerySchema,body);return envelope(ShotCardSearchPageSchema,this.application.searchShotCards({subject:request.principal,projectId,command}),request,SHOT_CARD_PAGE_BYTES);
  }
  @Post('storyboard/shot-card-context/read') @RequireAccess('project:read')
  shotCardContext(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){const command=parse(ShotCardContextQuerySchema,body);return envelope(ShotCardContextSchema,this.application.readShotCardContext({subject:request.principal,projectId,command}),request,SHOT_CARD_CONTEXT_BYTES);}
  @Get('storyboard/model-capabilities') @RequireAccess('project:read')
  modelCapabilities(@Req() request:AuthRequest,@Param('projectId') projectId:string){return envelope(ModeCapabilityCatalogSchema,this.application.modelCapabilityCatalog({subject:request.principal,projectId}),request,524288);}
  @Post('storyboard/rhythm/read') @RequireAccess('project:read')
  rhythm(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){const command=parse(RhythmQuerySchema,body);return envelope(RhythmReportSchema,this.application.rhythmStrip({subject:request.principal,projectId,command}),request,RHYTHM_REPORT_BYTES);}
  @Post('storyboard/sound/read') @RequireAccess('project:read')
  episodeSound(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){const command=generationCapture(EpisodeSoundQuerySchema,body,EPISODE_SOUND_QUERY_BYTES);return envelope(EpisodeSoundSourceSchema,this.application.episodeSound({subject:request.principal,projectId,command}),request,EPISODE_SOUND_SOURCE_BYTES);}
  @Post('storyboard/takes/video/read') @RequireAccess('project:read')
  async takeVideo(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown,@Res() response:FastifyReply){const command=generationCapture(TakeVideoCommandSchema,body,TAKE_VIDEO_COMMAND_BYTES),value=await this.application.readTakeVideo({subject:request.principal,projectId,command}),header=encodeURIComponent(JSON.stringify(value.receipt));if(header.length>TAKE_VIDEO_HEADER_BYTES)throw new ProjectApplicationError('INPUT_LIMIT','complete take video receipt header');return response.status(200).header('Cache-Control','no-store').header('X-Content-Type-Options','nosniff').header('Content-Type',command.mime).header('Content-Length',String(value.bytes.byteLength)).header('Content-Disposition',`attachment; filename="${command.asset.id}.${command.mime==='video/mp4'?'mp4':'webm'}"`).header('X-Camery-Take-Receipt',header).send(Buffer.from(value.bytes));}
  @Post('storyboard/sound/audio/read') @RequireAccess('project:read')
  async cueAudio(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown,@Res() response:FastifyReply){const command=generationCapture(CueAudioCommandSchema,body,CUE_AUDIO_COMMAND_BYTES),value=await this.application.readCueAudio({subject:request.principal,projectId,command}),header=encodeURIComponent(JSON.stringify(value.receipt));if(header.length>CUE_AUDIO_HEADER_BYTES)throw new ProjectApplicationError('INPUT_LIMIT','complete cue audio observation header');return response.status(200).header('Cache-Control','no-store').header('X-Content-Type-Options','nosniff').header('Content-Type','audio/wav').header('Content-Length',String(value.bytes.byteLength)).header('Content-Disposition',`attachment; filename="${command.asset.id}.wav"`).header('X-Camery-Audio-Receipt',header).send(Buffer.from(value.bytes));}
  @Post('storyboard/sound/continuation/read') @RequireAccess('project:read')
  soundContinuation(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){const command=generationCapture(SoundContinuationQuerySchema,body,SOUND_CONTINUATION_QUERY_BYTES);return envelope(SoundContinuationSourceSchema,this.application.soundContinuation({subject:request.principal,projectId,command}),request,SOUND_CONTINUATION_SOURCE_BYTES);}
  @Post('storyboard/workbench/read') @RequireAccess('project:read')
  storyboardWorkbench(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){const command=parse(StoryboardWorkbenchQuerySchema,body);return envelope(StoryboardWorkbenchSchema,this.application.storyboardWorkbench({subject:request.principal,projectId,command}),request,STORYBOARD_WORKBENCH_BYTES);}
  @Post('storyboard/shot-field-candidates/read') @RequireAccess('project:read')
  shotFieldsRead(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){const command=parse(ShotRevisionCommandSchema,body);return envelope(WorkbenchCandidateDetailSchema,this.application.readShotRevisionPreparation({subject:request.principal,projectId,command}),request,983040);}
  @Post('storyboard/shot-field-candidates') @RequireAccess('candidate:write')
  shotFields(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){const command=parse(ShotRevisionCommandSchema,body);if(request.headers['idempotency-key']!==command.applicationId)throw new ProjectApplicationError('INVALID_INPUT','shot field original key');return envelope(WorkbenchCandidateDetailSchema,this.application.prepareShotRevisions({subject:request.principal,projectId,command}),request,983040);}
  @Post('storyboard/shot-structure-candidates/read') @RequireAccess('project:read')
  shotStructureRead(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){const command=parse(ShotStructureCommandSchema,body);return envelope(WorkbenchCandidateDetailSchema,this.application.readShotStructurePreparation({subject:request.principal,projectId,command}),request,983040);}
  @Post('storyboard/shot-structure-candidates') @RequireAccess('candidate:write')
  shotStructure(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){const command=parse(ShotStructureCommandSchema,body);idempotency(request,command.applicationId);return envelope(WorkbenchCandidateDetailSchema,this.application.prepareShotStructure({subject:request.principal,projectId,command}),request,983040);}
  @Post('storyboard/rhythm-candidates/read') @RequireAccess('project:read')
  readRhythmCandidate(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){const command=parse(RhythmNativePrepareCommandSchema,body);return envelope(WorkbenchCandidateDetailSchema,this.application.readRhythmPreparation({subject:request.principal,projectId,command}),request,983040);}
  @Post('storyboard/rhythm-candidates') @RequireAccess('candidate:write')
  prepareRhythm(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){const command=parse(RhythmNativePrepareCommandSchema,body);if(request.headers['idempotency-key']!==command.applicationId)throw new ProjectApplicationError('INVALID_INPUT','rhythm original key');return envelope(WorkbenchCandidateDetailSchema,this.application.prepareRhythmPlan({subject:request.principal,projectId,command}),request,983040);}
  @Post('storyboard/model-shootability/read') @RequireAccess('project:read')
  modelAssessment(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){const command=parse(ModelShootabilityQuerySchema,body);return envelope(ModelShootabilityReportSchema,this.application.modelShootability({subject:request.principal,projectId,command}),request,MODEL_SHOOTABILITY_REPORT_BYTES);}
  @Post('storyboard/shot-card-candidates/read') @RequireAccess('project:read')
  readShotCardCandidate(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){const command=parse(ShotCardPrepareCommandSchema,body);return envelope(WorkbenchCandidateDetailSchema,this.application.readShotCardPreparation({subject:request.principal,projectId,command}),request,983040);}
  @Post('storyboard/shot-card-candidates') @RequireAccess('candidate:write')
  prepareShotCardCandidate(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){const command=parse(ShotCardPrepareCommandSchema,body);if(request.headers['idempotency-key']!==command.applicationId)throw new ProjectApplicationError('INVALID_INPUT','shot card idempotency key');return envelope(WorkbenchCandidateDetailSchema,this.application.prepareShotCards({subject:request.principal,projectId,command}),request,983040);}
  @Post('storyboard/edit-candidates') @RequireAccess('candidate:write')
  prepareStoryboard(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=parse(StoryboardNativePrepareCommandSchema,body);if(request.headers['idempotency-key']!==command.applicationId)throw new ProjectApplicationError('INVALID_INPUT','storyboard edit idempotency key');return envelope(WorkbenchCandidateDetailSchema,this.application.prepareStoryboard({subject:request.principal,projectId,command}),request,983040);
  }
  @Post('direction/shot-camera-candidates') @RequireAccess('candidate:write')
  prepareShotCamera(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=parse(ShotBlockingPrepareCommandSchema,body);if(request.headers['idempotency-key']!==command.applicationId)throw new ProjectApplicationError('INVALID_INPUT','shot camera idempotency key');return envelope(WorkbenchCandidateDetailSchema,this.application.prepareShotBlocking({subject:request.principal,projectId,command}),request,983040);
  }
  @Post('direction/blocking-candidates/read') @RequireAccess('project:read')
  readBlockingPlan(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=parse(BlockingNativePrepareCommandSchema,body);return envelope(WorkbenchCandidateDetailSchema,this.application.readBlockingPlanPreparation({subject:request.principal,projectId,command}),request,983040);
  }
  @Post('direction/blocking-candidates') @RequireAccess('candidate:write')
  prepareBlockingPlan(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=parse(BlockingNativePrepareCommandSchema,body);if(request.headers['idempotency-key']!==command.applicationId)throw new ProjectApplicationError('INVALID_INPUT','blocking candidate idempotency key');return envelope(WorkbenchCandidateDetailSchema,this.application.prepareBlockingPlan({subject:request.principal,projectId,command}),request,983040);
  }
  @Post('direction/candidates/read') @RequireAccess('project:read')
  readDirectorPlan(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=parse(DirectorNativePrepareCommandSchema,body);return envelope(WorkbenchCandidateDetailSchema,this.application.readDirectorPlanPreparation({subject:request.principal,projectId,command}),request,983040);
  }
  @Post('direction/candidates') @RequireAccess('candidate:write')
  prepareDirectorPlan(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=parse(DirectorNativePrepareCommandSchema,body);if(request.headers['idempotency-key']!==command.applicationId)throw new ProjectApplicationError('INVALID_INPUT','director candidate idempotency key');return envelope(WorkbenchCandidateDetailSchema,this.application.prepareDirectorPlan({subject:request.principal,projectId,command}),request,983040);
  }
  @Post('anchors/voice-casting-selections/read') @RequireAccess('project:read')
  readVoiceCastingSelection(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=parse(VoiceCastingSelectionCommandSchema,body);return envelope(WorkbenchCandidateDetailSchema,this.application.readVoiceCastingSelection({subject:request.principal,projectId,command}),request);
  }
  @Post('anchors/voice-casting-selections') @RequireAccess('candidate:write')
  voiceCastingSelection(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=parse(VoiceCastingSelectionCommandSchema,body);idempotency(request,command.applicationId);return envelope(WorkbenchCandidateDetailSchema,this.application.prepareVoiceCastingSelection({subject:request.principal,projectId,command}),request);
  }
  @Post('anchors/casting-selections/read') @RequireAccess('project:read')
  readCastingSelection(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=parse(CastingSelectionCommandSchema,body);return envelope(WorkbenchCandidateDetailSchema,this.application.readCastingSelection({subject:request.principal,projectId,command}),request);
  }
  @Post('anchors/appearance-candidates/read') @RequireAccess('project:read')
  readAppearanceNativeCandidate(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=parse(AppearanceNativePrepareCommandSchema,body);return envelope(WorkbenchCandidateDetailSchema,this.application.readAppearanceNativeCandidate({subject:request.principal,projectId,command}),request);
  }
  @Post('anchors/appearance-candidates') @RequireAccess('candidate:write')
  prepareAppearanceNativeCandidate(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=parse(AppearanceNativePrepareCommandSchema,body);idempotency(request,command.applicationId);return envelope(WorkbenchCandidateDetailSchema,this.application.prepareAppearanceNativeCandidate({subject:request.principal,projectId,command}),request);
  }
  @Post('anchors/casting-selections') @RequireAccess('candidate:write')
  castingSelection(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=parse(CastingSelectionCommandSchema,body);idempotency(request,command.applicationId);return envelope(WorkbenchCandidateDetailSchema,this.application.prepareCastingSelection({subject:request.principal,projectId,command}),request);
  }
  @Post('workbench/schema-upgrade') @RequireAccess('candidate:write')
  upgrade(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=parse(WorkbenchUpgradeSchema,body);idempotency(request,command.applicationId);return envelope(WorkbenchCandidateDetailSchema,this.application.prepareUpgrade({subject:request.principal,projectId,command}),request);
  }
  @Post('development/:runId/candidates') @RequireAccess('candidate:write')
  development(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Param('runId') runId:string,@Body() body:unknown){
    const command=parse(DevelopmentCandidatePrepareSchema,body);idempotency(request,command.applicationId);return envelope(WorkbenchCandidateDetailSchema,this.application.prepareDevelopment({subject:request.principal,projectId,runId:parse(accessId,runId),command}),request);
  }
  @Post('workbench/candidates/:candidateId/adopt') @RequireAccess('candidate:review')
  adopt(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Param('candidateId') candidateId:string,@Body() body:unknown){
    const command=parse(WorkbenchAdoptSchema,body);const requestId=idempotency(request);return envelope(WorkbenchActionReceiptSchema,this.application.adoptCandidate({subject:request.principal,projectId,candidateId:parse(candidateIdSchema,candidateId),requestId,command}),request);
  }
  @Post('workbench/candidates/:candidateId/reject') @RequireAccess('candidate:review')
  reject(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Param('candidateId') candidateId:string,@Body() body:unknown){
    const command=parse(WorkbenchRejectSchema,body);const requestId=idempotency(request);return envelope(WorkbenchActionReceiptSchema,this.application.rejectCandidate({subject:request.principal,projectId,candidateId:parse(candidateIdSchema,candidateId),requestId,command}),request);
  }
}
@Module({})
export class ProjectModule{
  static register(options:ProjectApplicationOptions):DynamicModule{return {module:ProjectModule,controllers:[ProjectController],providers:[{provide:APPLICATION,useValue:new ProjectApplication(options)}]};}
}
