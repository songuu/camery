import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import {
  Controller, Get, Post, HttpCode, Inject, Req, Param, SetMetadata, Module, Catch, HttpException,
  type CanActivate, type ExecutionContext, type DynamicModule, type ExceptionFilter, type ArgumentsHost,
} from '@nestjs/common';
import { APP_FILTER, APP_GUARD, NestFactory, Reflector } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { AccessError, AccessService, authorize, permissionsFor, type SessionStore } from '@camery/access';
import fastifyStatic from '@fastify/static';
import { ImportError } from '@camery/ingest';
import {ANCHOR_NATIVE_COMMAND_BYTES} from '@camery/ir/anchor-native-http';
import {WORKBENCH_GENERATION_LINK_COMMAND_BYTES} from '@camery/ir/workbench-generation-link';
import {GENERATION_COMMAND_BYTES} from '@camery/ir/integration-generation';
import {GenerationError} from './integrations/generation-data.js';
import {SCENE_FRAME_COMMAND_BYTES} from '@camery/ir/scene-frame-context';
import {VOICE_AUDITION_COMMAND_BYTES} from '@camery/ir/voice-audition-context';
import {ANCHOR_CASTING_COMMAND_BYTES} from '@camery/ir/anchor-casting';
import {ANCHOR_CASTING_LAUNCH_BYTES} from '@camery/ir/anchor-casting-launch';
import {APPEARANCE_REVIEW_COMMAND_BYTES} from '@camery/ir/appearance-recognition-review';
import {AnchorCastingModule} from './anchors/casting-http.js';
import type {AnchorCastingApplicationOptions} from './anchors/casting-application.js';
import {VoiceCastingModule} from './anchors/voice-casting-http.js';
import type {VoiceCastingApplicationOptions} from './anchors/voice-casting-application.js';
import {VOICE_CASTING_COMMAND_BYTES} from '@camery/ir/voice-casting';
import {VOICE_CASTING_LAUNCH_BYTES} from '@camery/ir/voice-casting-launch';
import {VOICE_CASTING_SELECTION_COMMAND_BYTES} from '@camery/ir/voice-casting-selection';
import {DIRECTOR_SCENE_QUERY_BYTES} from '@camery/ir/director-plan';
import {DIRECTOR_NATIVE_COMMAND_BYTES} from '@camery/ir/director-native-prepare';
import {BLOCKING_QUERY_BYTES} from '@camery/ir/blocking-plan';
import {BLOCKING_NATIVE_COMMAND_BYTES} from '@camery/ir/blocking-native-prepare';
import {SHOT_BLOCKING_QUERY_BYTES} from '@camery/ir/shot-blocking-context';
import {SHOT_BLOCKING_COMMAND_BYTES} from '@camery/ir/shot-blocking-prepare';
import {STORYBOARD_NATIVE_COMMAND_BYTES} from '@camery/ir/storyboard-native-prepare';
import {SHOT_CARD_QUERY_BYTES} from '@camery/ir/shot-cards';
import {SHOT_CARD_CONTEXT_QUERY_BYTES} from '@camery/ir/shot-card-context';
import {SHOT_CARD_PREPARE_BYTES} from '@camery/ir/shot-card-prepare';
import {MODEL_SHOOTABILITY_QUERY_BYTES} from '@camery/ir/model-shootability';
import {RHYTHM_QUERY_BYTES} from '@camery/ir/rhythm-strip';
import {EPISODE_SOUND_QUERY_BYTES} from '@camery/ir/episode-sound';
import {CUE_AUDIO_COMMAND_BYTES} from '@camery/ir/cue-audio-media';
import {TAKE_VIDEO_COMMAND_BYTES} from '@camery/ir/take-video-media';
import {SOUND_CONTINUATION_QUERY_BYTES} from '@camery/ir/episode-sound-continuation';
import {STORYBOARD_WORKBENCH_QUERY_BYTES} from '@camery/ir/storyboard-workbench';
import {SHOT_REVISION_COMMAND_BYTES} from '@camery/ir/shot-revision';
import {SHOT_STRUCTURE_COMMAND_BYTES} from '@camery/ir/shot-structure';
import {RHYTHM_NATIVE_COMMAND_BYTES} from '@camery/ir/rhythm-plan';
import {SHOT_FRAME_QUERY_BYTES} from '@camery/ir/shot-frame-context';
import {SHOT_FRAME_PROMPT_QUERY_BYTES} from '@camery/ir/shot-frame-prompt';
import { BibleError } from '@camery/bible';
import { DevelopmentError } from '@camery/script';
import { OutlineError } from '@camery/script/outline/contracts';
import { OUTLINE_HTTP_CONFIRM_BYTES } from '@camery/script/outline/http';
import { OutlineModule } from './outline.js';
import type { OutlineApiOptions } from './outline-options.js';
import { DevelopmentModule } from './development.js';
import type { DevelopmentApiOptions } from './development-options.js';
import { BibleModule } from './bible.js';
import type { BibleApiOptions } from './bible-options.js';
import { IngestModule } from './ingest.js';
import type { SourceStores } from './ingest.js';
import { POLICY, RequireAccess } from './policy.js';
import type { AccessPolicy, AuthRequest } from './policy.js';
import {ProjectModule} from './projects/http.js';
import {OutlineAdoptionModule} from './projects/outline-adoption-http.js';
import type {OutlineAdoptionOptions} from './projects/outline-adoption-options.js';
import {OutlineFormalReadModule} from './projects/outline-formal-http.js';
import type {OutlineFormalReadOptions} from './projects/outline-formal-options.js';
import type {ProjectApplicationOptions} from './projects/options.js';
import {ProjectIdentityError} from './projects/contracts.js';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {WorkbenchDraftError} from './workbench/draft-data.js';
import {WORKBENCH_DRAFT_COMMAND_BYTES} from '@camery/ir/workbench-draft';
import {WORKBENCH_LAYOUT_COMMAND_BYTES} from '@camery/ir/workbench-layout';
import {VersionPersistenceError} from '@camery/versioning/node';
import {CrewModule} from './crew/http.js';
import {ShootabilityModule} from './projects/shootability-http.js';
import {CrewError} from './crew/contracts.js';
import type {CrewOptions} from './crew/contracts.js';
import {LineCommentsModule} from './comments/http.js';
import {LineCommentError} from './comments/contracts.js';
import type {LineCommentsHttpOptions} from './comments/http-application.js';
import {SharedCandidateModule,type SharedCandidateHttpOptions} from './projects/shared-candidate-http.js';
import {ScreenplayFinalizationModule} from './projects/screenplay-finalization-http.js';
import {ContinuityNativeModule,type ContinuityNativeHttpOptions} from './projects/continuity-adoption-http.js';
import {FormalScriptModule} from './projects/formal-script-http.js';
import {EditorialModule} from './editorial/http.js';
import {ScreenplayLaunchModule} from './screenplay-launch-http.js';
import type {ScreenplayLaunchOptions} from './screenplay-launch-options.js';
import {AdaptationProductionReadModule} from './adaptation-production-http.js';
import type {AdaptationProductionReadOptions} from './adaptation-production-read-options.js';
import {AdaptationProductionStartModule} from './adaptation-production-start-http.js';
import type {AdaptationProductionStartOptions} from './adaptation-production-start-options.js';
import {QualityLaunchModule} from './quality-launch-http.js';
import type {QualityLaunchOptions} from './quality-launch-options.js';
import {ComplianceLaunchModule} from './compliance-launch-http.js';
import type {ComplianceLaunchOptions} from './compliance-launch-options.js';
import type {EditorialOptions} from './editorial/options.js';
import {TrendReaderModule} from './trends/reader-http.js';
import type {TrendReaderOptions} from './trends/reader-options.js';
import {TrendReviewStartModule} from './trends/review-start-http.js';
import type {TrendReviewStartOptions} from './trends/review-start-options.js';
import {TREND_REVIEW_START_BYTES} from '@camery/ir/trend-review-start';
import {CrewBudgetModule} from './crew/budget-http.js';
import {CrewQuestionRecordModule} from './crew/question-record-http.js';
import {CrewIssuesModule} from './crew/issues-http.js';
import type {CrewBudgetOptions} from './crew/budget-application.js';
import {TREND_INTAKE_BYTES} from '@camery/ir/trend-intake';
import {TrendIntakeHttpModule,type TrendIntakeHttpOptions} from './intake/http.js';
import {IntakeError} from './intake/contracts.js';
import {WorkbenchAgentTaskModule} from './workbench/agent-task-http.js';
import type {WorkbenchAgentTaskOptions} from './workbench/agent-task-application.js';
import {WORKBENCH_AGENT_TASK_BYTES} from '@camery/ir/workbench-agent-task';
import {WorkbenchCompensationModule} from './workbench/compensation-http.js';
import {EPISODE_APPROVAL_SUBMISSION_BYTES} from '@camery/ir/episode-approval-record';
import {EpisodeHandoffModule,type EpisodeHandoffOptions} from './episode-handoff-http.js';
export { RequireAccess } from './policy.js';

const SERVICE = Symbol('camery.access.service');
// Public access stays private to this module so new business routes must declare a policy.
const Public = (): MethodDecorator => SetMetadata(POLICY, 'public');
export interface AccessOptions { readonly tenantId: string; readonly store: SessionStore; readonly sources?: SourceStores; readonly bibles?:BibleApiOptions; readonly development?:DevelopmentApiOptions; readonly outlines?:OutlineApiOptions; readonly projects?:ProjectApplicationOptions; readonly anchorCasting?:Omit<AnchorCastingApplicationOptions,'tenantId'>; readonly voiceCasting?:Omit<VoiceCastingApplicationOptions,'tenantId'>; readonly outlineAdoption?:OutlineAdoptionOptions; readonly outlineFormal?:OutlineFormalReadOptions; readonly crew?:CrewOptions; readonly crewBudgets?:CrewBudgetOptions; readonly lineComments?:LineCommentsHttpOptions; readonly sharedCandidates?:SharedCandidateHttpOptions; readonly editorial?:EditorialOptions; readonly screenplayLaunch?:ScreenplayLaunchOptions; readonly adaptationProduction?:AdaptationProductionReadOptions; readonly adaptationProductionStart?:AdaptationProductionStartOptions; readonly qualityLaunch?:QualityLaunchOptions; readonly complianceLaunch?:ComplianceLaunchOptions; readonly continuityNative?:ContinuityNativeHttpOptions; readonly trendReader?:TrendReaderOptions; readonly trendReviewStart?:TrendReviewStartOptions; readonly trendIntake?:TrendIntakeHttpOptions; readonly workbenchAgentTasks?:WorkbenchAgentTaskOptions; readonly episodeHandoff?:EpisodeHandoffOptions; readonly frontendDirectory?: string }

class AccessGuard implements CanActivate {
  private readonly reflector = new Reflector();
  constructor(private readonly service: AccessService) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<AuthRequest>();
    http.getResponse<FastifyReply>().header('Cache-Control', 'no-store');
    const policy = this.reflector.get<AccessPolicy | 'public'>(POLICY, context.getHandler());
    if (policy === 'public') return true;
    if (!policy) throw new AccessError('FORBIDDEN');
    // Node may expose only the first duplicate Authorization; inspect the wire headers too.
    const authorizationCount = request.raw.rawHeaders.filter((name, index) => index % 2 === 0 && name.toLowerCase() === 'authorization').length;
    if (authorizationCount !== 1) throw new AccessError('UNAUTHENTICATED');
    request.principal = await this.service.authenticate(request.headers.authorization);
    const originalTenant=request.principal.tenantId,originalUser=request.principal.userId,authorization=request.headers.authorization;
    // Long reads must not retain the connection's old session/grants after a revocation.
    request.refreshPrincipal=async()=>{const current=await this.service.authenticate(authorization);if(current.tenantId!==originalTenant||current.userId!==originalUser)throw new AccessError('UNAUTHENTICATED');if(policy!=='authenticated'){const projectId=(request.params as Record<string,unknown>)['projectId'];if(typeof projectId!=='string')throw new AccessError('FORBIDDEN');authorize(current,this.service.tenantId,projectId,policy);}return current;};
    if (policy !== 'authenticated') {
      const projectId = (request.params as Record<string, unknown>)['projectId'];
      if (typeof projectId !== 'string') throw new AccessError('FORBIDDEN');
      authorize(request.principal, this.service.tenantId, projectId, policy);
    }
    return true;
  }
}

@Catch()
class SafeErrors implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp(); const response = http.getResponse<FastifyReply>();
    const request = http.getRequest<FastifyRequest>();
    let status = 500; let code = 'INTERNAL_ERROR';
    if (error instanceof AccessError) {
      code = error.code;
      status = error.code === 'UNAUTHENTICATED' ? 401 : error.code === 'FORBIDDEN' ? 403 : error.code === 'INVALID_INPUT' ? 400 : 503;
    } else if (error instanceof ImportError) {
      code = error.code;
      status = ({ INVALID_INPUT: 400, INPUT_LIMIT: 413, UNSUPPORTED_FORMAT: 415, MALFORMED_DOCUMENT: 422, CONFLICT: 409, NOT_FOUND: 404, STORAGE_FAILED: 503 } as const)[error.code];
    } else if(error instanceof IntakeError){
      code=error.code;status=({INVALID_INPUT:400,INPUT_LIMIT:413,INVALID_FILE:422,COLLECTOR_MISMATCH:403,IDEMPOTENCY_CONFLICT:409,STORAGE_FAILED:503} as const)[error.code];
    } else if (error instanceof BibleError) {
      code=error.code;
      status=({INVALID_INPUT:400,INPUT_LIMIT:413,INVALID_EVIDENCE:422,CONFLICT:409,FORBIDDEN:403,INCOMPLETE:409,MODEL_FAILED:503,NOT_FOUND:404,STORAGE_FAILED:503} as const)[error.code];
    } else if (error instanceof DevelopmentError || error instanceof OutlineError) {
      code=error.code;
      status=({INVALID_INPUT:400,INPUT_LIMIT:413,INVALID_REFERENCE:422,CONFLICT:409,FORBIDDEN:403,INVALID_EVIDENCE:422,INCOMPLETE:409,NOT_FOUND:404,STORAGE_FAILED:503} as const)[error.code];
    } else if(error instanceof CrewError){
      code=error.code;status=({INVALID_INPUT:400,NOT_FOUND:404,CONFLICT:409,UNAVAILABLE:503,STORAGE_FAILED:503} as const)[error.code];
    } else if(error instanceof LineCommentError){
      code=error.code;status=({INVALID_INPUT:400,NOT_FOUND:404,SOURCE_CHANGED:409,THREAD_CONFLICT:409,THREAD_RESOLVED:409,IDEMPOTENCY_CONFLICT:409,INPUT_LIMIT:413,UNAVAILABLE:503,STORAGE_FAILED:503} as const)[error.code];
    } else if(error instanceof ProjectIdentityError){
      code=error.code;status=({INVALID_INPUT:400,PROJECT_BINDING_MISSING:409,PRINCIPAL_BINDING_MISSING:403,BINDING_CONFLICT:409,STORAGE_FAILED:503} as const)[error.code];
    } else if(error instanceof GenerationError){
      code=error.code;status=({INVALID_INPUT:400,INPUT_LIMIT:413,CONFLICT:409,NOT_FOUND:404,EXPIRED:409,FENCE_LOST:409,STORAGE_FAILED:503} as const)[error.code];
    } else if(error instanceof WorkbenchDraftError){
      code=error.code;status=({INVALID_INPUT:400,INPUT_LIMIT:413,DRAFT_CONFLICT:409,LAYOUT_CONFLICT:409,IDEMPOTENCY_CONFLICT:409,NOT_FOUND:404,DRAFT_ARCHIVED:409,DRAFT_DELETED:409,DRAFT_HAS_EXECUTION_HISTORY:409,REVISION_LIMIT:409,STORAGE_FAILED:503} as const)[error.code];
    } else if(error instanceof ProjectApplicationError){
      code=error.code;status=({INVALID_INPUT:400,INPUT_LIMIT:413,CONFLICT:409,NOT_FOUND:404,STORAGE_FAILED:503,SNAPSHOT_STALE:409,WRITE_VERSION_CONFLICT:409,SCHEMA_UPGRADE_REQUIRED:409,SOURCE_POLICY_MISSING:409,ASSET_NOT_READY:409} as const)[error.code];
    } else if(error instanceof VersionPersistenceError){
      const versions:Record<string,{code:string;status:number}>={SNAPSHOT_STALE:{code:'SNAPSHOT_STALE',status:409},WRITE_VERSION_CONFLICT:{code:'WRITE_VERSION_CONFLICT',status:409},PROJECT_NOT_FOUND:{code:'NOT_FOUND',status:404},ADOPTION_SOURCE_CHANGED:{code:'CONFLICT',status:409},ADOPTION_SOURCE_UNREVIEWED:{code:'CONFLICT',status:409},ADOPTION_SOURCE_MISSING:{code:'CONFLICT',status:409}};
      const failure=Object.hasOwn(versions,error.code)?versions[error.code]:undefined;code=failure?.code??'STORAGE_FAILED';status=failure?.status??503;
    } else if (error instanceof HttpException) {
      status = error.getStatus(); code = status === 404 ? 'NOT_FOUND' : 'REQUEST_REJECTED';
    }
    if (status === 401) response.header('WWW-Authenticate', 'Bearer');
    void response.status(status).header('Cache-Control', 'no-store').send({ code, requestId: request.id });
  }
}

@Controller()
class AccessController {
  constructor(@Inject(SERVICE) private readonly service: AccessService) {}
  @Get('health') @Public()
  health() { return { status: 'ok' }; }
  @Get('api/v1/me') @RequireAccess('authenticated')
  me(@Req() request: AuthRequest) {
    const { tenantId, userId, grants } = request.principal;
    return { tenantId, userId, grants };
  }
  @Get('api/v1/projects/:projectId/access') @RequireAccess('project:read')
  projectAccess(@Req() request: AuthRequest, @Param('projectId') projectId: string) {
    return { projectId, permissions: permissionsFor(request.principal, this.service.tenantId, projectId) };
  }
  @Post('api/v1/auth/sign-out') @HttpCode(204) @RequireAccess('authenticated')
  async signOut(@Req() request: AuthRequest): Promise<void> { await this.service.signOut(request.principal); }
}

@Module({})
export class AccessModule {
  static register(options: AccessOptions): DynamicModule {
    const service = new AccessService(options);
    return { module: AccessModule, controllers: [AccessController], providers: [
      { provide: SERVICE, useValue: service },
      { provide: APP_GUARD, useValue: new AccessGuard(service) },
      { provide: APP_FILTER, useClass: SafeErrors },
    ] };
  }
}

/** No trusting proxy identity, credential cookies, global user state or request/header logging. */
export async function createApplication(options: AccessOptions): Promise<NestFastifyApplication> {
  if(options.trendIntake&&options.trendIntake.tenantId!==options.tenantId)throw new Error('Trend intake tenant mismatch');
  if(options.projects&&options.projects.tenantId!==options.tenantId)throw new Error('Project tenant mismatch');
  if(options.outlineAdoption&&options.outlineAdoption.tenantId!==options.tenantId)throw new Error('Outline adoption tenant mismatch');
  if(options.outlineFormal&&options.outlineFormal.tenantId!==options.tenantId)throw new Error('Formal outline tenant mismatch');
  if(options.crew&&options.crew.tenantId!==options.tenantId)throw new Error('Crew tenant mismatch');
  if(options.lineComments&&options.lineComments.tenantId!==options.tenantId)throw new Error('Line comments tenant mismatch');
  if(options.sharedCandidates&&options.sharedCandidates.tenantId!==options.tenantId)throw new Error('Shared candidate tenant mismatch');
  if(options.episodeHandoff&&options.episodeHandoff.tenantId!==options.tenantId)throw new Error('Episode handoff tenant mismatch');
  @Module({ imports: [AccessModule.register(options),...(options.anchorCasting?[AnchorCastingModule.register({...options.anchorCasting,tenantId:options.tenantId})]:[]),...(options.voiceCasting?[VoiceCastingModule.register({...options.voiceCasting,tenantId:options.tenantId})]:[]),...(options.trendIntake?[TrendIntakeHttpModule.register(options.trendIntake)]:[]),...(options.episodeHandoff?[EpisodeHandoffModule.register(options.episodeHandoff)]:[]),CrewModule.register(options.crew),CrewBudgetModule.register(options.tenantId,options.crewBudgets),CrewQuestionRecordModule.register(options.tenantId,options.crew?.questionRecords),CrewIssuesModule.register(options.tenantId,options.crew?.issues),LineCommentsModule.register(options.tenantId,options.lineComments),SharedCandidateModule.register(options.tenantId,options.sharedCandidates),ScreenplayFinalizationModule.register(options.tenantId,options.sharedCandidates),ContinuityNativeModule.register(options.tenantId,options.continuityNative),FormalScriptModule.register(options.projects),EditorialModule.register(options.tenantId,options.editorial,options.projects?.identities),ScreenplayLaunchModule.register(options.tenantId,options.screenplayLaunch,options.projects?.identities,options.adaptationProduction),AdaptationProductionReadModule.register(options.tenantId,options.adaptationProduction),AdaptationProductionStartModule.register(options.tenantId,options.adaptationProductionStart),QualityLaunchModule.register(options.tenantId,options.qualityLaunch),ComplianceLaunchModule.register(options.tenantId,options.complianceLaunch),TrendReaderModule.register(options.tenantId,options.trendReader),TrendReviewStartModule.register(options.tenantId,options.trendReviewStart),WorkbenchAgentTaskModule.register(options.tenantId,options.workbenchAgentTasks),WorkbenchCompensationModule.register(options.tenantId,options.projects),ShootabilityModule.register(options.projects), ...(options.sources ? [IngestModule.register(options.sources,projectId=>!!options.bibles?.presetFor(projectId))] : []),...(options.bibles?[BibleModule.register(options.bibles)]:[]),...(options.development?[DevelopmentModule.register(options.development)]:[]),...(options.outlines?[OutlineModule.register({...options.outlines,formalAdoption:!!(options.projects&&options.outlineAdoption&&options.outlineFormal)})]:[]),...(options.projects?[ProjectModule.register(options.projects)]:[]),...(options.outlineAdoption?[OutlineAdoptionModule.register(options.outlineAdoption)]:[]),...(options.outlineFormal?[OutlineFormalReadModule.register(options.outlineFormal)]:[])] }) class ApplicationModule {}
  const app = await NestFactory.create<NestFastifyApplication>(ApplicationModule,
    new FastifyAdapter({ logger: false, trustProxy: false, bodyLimit: 16384, routerOptions: { maxParamLength: 512 }, genReqId: () => randomUUID() }),
    { logger: false, abortOnError: false });
  app.useSecurityHeaders();
  const fastify = app.getHttpAdapter().getInstance();
  if (options.sources) {
    fastify.addContentTypeParser('application/octet-stream', { parseAs: 'buffer', bodyLimit: 32_000_000 }, (_request, body, done) => done(null,body));
  }
  fastify.addHook('onRoute', route => {
      route.bodyLimit = 16384;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/workbench/generation-links')route.bodyLimit=WORKBENCH_GENERATION_LINK_COMMAND_BYTES;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/generations/prepare')route.bodyLimit=GENERATION_COMMAND_BYTES;
      if(route.method==='POST'&&['/api/v1/projects/:projectId/generations/submit','/api/v1/projects/:projectId/generations/preparations/read','/api/v1/projects/:projectId/generations/jobs/read'].includes(route.url))route.bodyLimit=1024;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/generations/request-receipts/read')route.bodyLimit=4096;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/generations/progress/read')route.bodyLimit=1024;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/generations/connections/list')route.bodyLimit=1024;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/generations/inputs/stage')route.bodyLimit=GENERATION_COMMAND_BYTES;
      if(route.method==='POST'&&['/api/v1/projects/:projectId/generations/candidates/list','/api/v1/projects/:projectId/generations/candidates/media'].includes(route.url))route.bodyLimit=1024;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/generations/candidates/select')route.bodyLimit=8192;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/generations/admission/read')route.bodyLimit=1024;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/generations/tasks/list')route.bodyLimit=4096;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/generations/tasks/read')route.bodyLimit=1024;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/generations/shots/dossier')route.bodyLimit=8192;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/workbench/shots/media/read')route.bodyLimit=4096;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/generations/candidates/review/read')route.bodyLimit=2048;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/generations/candidates/review/put')route.bodyLimit=16384;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/generations/candidates/review/receipt')route.bodyLimit=4096;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/generations/tasks/cancel')route.bodyLimit=4096;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/generations/tasks/cancel/read')route.bodyLimit=4096;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/generations/tasks/events')route.bodyLimit=8192;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/generations/tasks/recover')route.bodyLimit=8192;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/generations/tasks/recovery/read')route.bodyLimit=4096;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/workbench/panels/media/read')route.bodyLimit=4096;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/workbench/panels/usage/read')route.bodyLimit=8192;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/workbench/panels/switch/sources')route.bodyLimit=8192;
      if(route.method==='POST'&&['/api/v1/projects/:projectId/workbench/panels/switch','/api/v1/projects/:projectId/workbench/panels/switch/read','/api/v1/projects/:projectId/workbench/panels/switch/context'].includes(route.url))route.bodyLimit=32768;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/workbench/panels/reuse/context')route.bodyLimit=4096;
      if(route.method==='POST'&&['/api/v1/projects/:projectId/workbench/panels/reuse','/api/v1/projects/:projectId/workbench/panels/reuse/read'].includes(route.url))route.bodyLimit=16384;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/generations/publications/context')route.bodyLimit=4096;
      if(route.method==='POST'&&['/api/v1/projects/:projectId/generations/publications','/api/v1/projects/:projectId/generations/publications/read'].includes(route.url))route.bodyLimit=16384;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/generations/candidates/selection-receipts/read')route.bodyLimit=4096;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/workbench/generation-links/read')route.bodyLimit=1024;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/workbench/generation-links/list')route.bodyLimit=8192;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/anchors/candidates')route.bodyLimit=ANCHOR_NATIVE_COMMAND_BYTES;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/anchors/frame-context/read')route.bodyLimit=SCENE_FRAME_COMMAND_BYTES;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/anchors/voice-context/read')route.bodyLimit=VOICE_AUDITION_COMMAND_BYTES;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/anchors/casting/preparations')route.bodyLimit=ANCHOR_CASTING_COMMAND_BYTES;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/anchors/voice-casting/preparations')route.bodyLimit=VOICE_CASTING_COMMAND_BYTES;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/anchors/voice-casting/preparations/:preparationId/launch')route.bodyLimit=VOICE_CASTING_LAUNCH_BYTES;
      if(route.method==='POST'&&(route.url==='/api/v1/projects/:projectId/anchors/voice-casting-selections'||route.url==='/api/v1/projects/:projectId/anchors/voice-casting-selections/read'))route.bodyLimit=VOICE_CASTING_SELECTION_COMMAND_BYTES;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/direction/scene-context/read')route.bodyLimit=DIRECTOR_SCENE_QUERY_BYTES;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/direction/blocking-context/read')route.bodyLimit=BLOCKING_QUERY_BYTES;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/direction/shot-camera-context/read')route.bodyLimit=SHOT_BLOCKING_QUERY_BYTES;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/direction/shot-frame-context/read')route.bodyLimit=SHOT_FRAME_QUERY_BYTES;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/direction/shot-frame-prompt/read')route.bodyLimit=SHOT_FRAME_PROMPT_QUERY_BYTES;
      if(route.method==='POST'&&(route.url==='/api/v1/projects/:projectId/direction/shot-camera-candidates'||route.url==='/api/v1/projects/:projectId/direction/shot-camera-candidates/read'))route.bodyLimit=SHOT_BLOCKING_COMMAND_BYTES;
      if(route.method==='POST'&&(route.url==='/api/v1/projects/:projectId/storyboard/edit-candidates'||route.url==='/api/v1/projects/:projectId/storyboard/edit-candidates/read'))route.bodyLimit=STORYBOARD_NATIVE_COMMAND_BYTES;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/storyboard/shot-cards/search')route.bodyLimit=SHOT_CARD_QUERY_BYTES;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/storyboard/shot-card-context/read')route.bodyLimit=SHOT_CARD_CONTEXT_QUERY_BYTES;
      if(route.method==='POST'&&(route.url==='/api/v1/projects/:projectId/storyboard/shot-card-candidates'||route.url==='/api/v1/projects/:projectId/storyboard/shot-card-candidates/read'))route.bodyLimit=SHOT_CARD_PREPARE_BYTES;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/storyboard/model-shootability/read')route.bodyLimit=MODEL_SHOOTABILITY_QUERY_BYTES;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/storyboard/rhythm/read')route.bodyLimit=RHYTHM_QUERY_BYTES;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/storyboard/sound/read')route.bodyLimit=EPISODE_SOUND_QUERY_BYTES;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/storyboard/sound/audio/read')route.bodyLimit=CUE_AUDIO_COMMAND_BYTES;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/storyboard/takes/video/read')route.bodyLimit=TAKE_VIDEO_COMMAND_BYTES;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/storyboard/sound/continuation/read')route.bodyLimit=SOUND_CONTINUATION_QUERY_BYTES;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/storyboard/workbench/read')route.bodyLimit=STORYBOARD_WORKBENCH_QUERY_BYTES;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/workbench/agent-tasks')route.bodyLimit=WORKBENCH_AGENT_TASK_BYTES;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/workbench/agent-tasks/read')route.bodyLimit=1024;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/workbench/candidates/:candidateId/compensation-preview')route.bodyLimit=65536;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/workbench/candidates/:candidateId/compensation-drafts')route.bodyLimit=65536;
      if(route.method==='PUT'&&route.url==='/api/v1/projects/:projectId/workbench/drafts/:draftId')route.bodyLimit=WORKBENCH_DRAFT_COMMAND_BYTES;
      if(route.method==='PUT'&&route.url==='/api/v1/projects/:projectId/workbench/layout')route.bodyLimit=WORKBENCH_LAYOUT_COMMAND_BYTES;
      if(route.method==='POST'&&(route.url==='/api/v1/projects/:projectId/storyboard/shot-field-candidates'||route.url==='/api/v1/projects/:projectId/storyboard/shot-field-candidates/read'))route.bodyLimit=SHOT_REVISION_COMMAND_BYTES;
      if(route.method==='POST'&&(route.url==='/api/v1/projects/:projectId/storyboard/shot-structure-candidates'||route.url==='/api/v1/projects/:projectId/storyboard/shot-structure-candidates/read'))route.bodyLimit=SHOT_STRUCTURE_COMMAND_BYTES;
      if(route.method==='POST'&&(route.url==='/api/v1/projects/:projectId/storyboard/rhythm-candidates'||route.url==='/api/v1/projects/:projectId/storyboard/rhythm-candidates/read'))route.bodyLimit=RHYTHM_NATIVE_COMMAND_BYTES;
      if(route.method==='POST'&&(route.url==='/api/v1/projects/:projectId/direction/blocking-candidates'||route.url==='/api/v1/projects/:projectId/direction/blocking-candidates/read'))route.bodyLimit=BLOCKING_NATIVE_COMMAND_BYTES;
      if(route.method==='POST'&&(route.url==='/api/v1/projects/:projectId/direction/candidates'||route.url==='/api/v1/projects/:projectId/direction/candidates/read'))route.bodyLimit=DIRECTOR_NATIVE_COMMAND_BYTES;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/anchors/casting/preparations/:preparationId/launch')route.bodyLimit=ANCHOR_CASTING_LAUNCH_BYTES;
      if(route.method==='POST'&&(route.url==='/api/v1/projects/:projectId/anchors/appearance-recognition/reviews'||route.url==='/api/v1/projects/:projectId/anchors/appearance-recognition/reviews/read'))route.bodyLimit=APPEARANCE_REVIEW_COMMAND_BYTES;
      if(options.trendIntake&&route.method==='POST'&&route.url==='/api/v1/intake/signals')route.bodyLimit=TREND_INTAKE_BYTES;
      if(route.method==='POST'&&['preparation','intents','record','sources','source-text','configurations','progress','catalog','selection','questions','answers','answer-record','question-inbox'].some(action=>route.url==='/api/v1/projects/:projectId/trend-review-start/'+action))route.bodyLimit=TREND_REVIEW_START_BYTES;
      if(route.method==='POST'&&route.url.startsWith('/api/v1/projects/:projectId/shared-candidates/'))route.bodyLimit=32768;
      if(route.method==='POST'&&route.url.startsWith('/api/v1/projects/:projectId/formal-script/'))route.bodyLimit=32768;
      if(route.method==='POST'&&route.url.startsWith('/api/v1/projects/:projectId/editorial/'))route.bodyLimit=32768;
      if(route.method==='POST'&&route.url.startsWith('/api/v1/projects/:projectId/continuity-native/'))route.bodyLimit=32768;
      if(route.method==='POST'&&route.url.startsWith('/api/v1/projects/:projectId/trend-data/'))route.bodyLimit=32768;
      if(route.method==='POST'&&route.url.startsWith('/api/v1/projects/:projectId/crew/budget/'))route.bodyLimit=32768;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/sources/:documentId/search')route.bodyLimit=32768;
      if(route.method==='POST'&&route.url.startsWith('/api/v1/projects/:projectId/crew/question-record/'))route.bodyLimit=32768;
      if(route.method==='POST'&&route.url.startsWith('/api/v1/projects/:projectId/crew/task-issues/'))route.bodyLimit=32768;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/editorial/compliance-reviews')route.bodyLimit=33554432;
      if(route.method==='POST'&&['review-preview','review-preview-page','review-preview-value','reviews'].some(action=>route.url==='/api/v1/projects/:projectId/editorial/screenplay/'+action))route.bodyLimit=8388608;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/editorial/screenplay-prepare/candidates')route.bodyLimit=8388608;
      if(route.method==='POST'&&['reviews','record'].some(action=>route.url==='/api/v1/projects/:projectId/editorial/screenplay-ledger-review/'+action))route.bodyLimit=8388608;
      if(route.method==='POST'&&route.url==='/api/v1/projects/:projectId/editorial/screenplay-ledger-review/record-value')route.bodyLimit=8388608+32768;
      if(route.method==='POST'&&['/api/v1/projects/:projectId/line-comments/threads','/api/v1/projects/:projectId/line-comments/replies','/api/v1/projects/:projectId/line-comments/status'].includes(route.url))route.bodyLimit=65536;
      if (route.url === '/api/v1/projects/:projectId/novels/:documentId/batches' && route.method === 'POST') route.bodyLimit = 6_100_000;
      // A whole novel preview accepts the existing 16M UTF-16 text limit, including JSON escapes.
      if (route.url === '/api/v1/projects/:projectId/source-previews/novel' && route.method === 'POST') route.bodyLimit = 96_100_000;
      if (route.url === '/api/v1/projects/:projectId/source-previews/scripts/:format' && route.method === 'POST') route.bodyLimit = 32_000_000;
      if (route.url === '/api/v1/projects/:projectId/scripts/:documentId/:format' && route.method === 'PUT') route.bodyLimit = 32_000_000;
      if (route.url === '/api/v1/projects/:projectId/bibles/:runId/confirm' && route.method === 'POST') route.bodyLimit = 2_097_152;
      if (route.url === '/api/v1/projects/:projectId/development/:runId/:stage/confirm' && route.method === 'POST') route.bodyLimit = 524288;
      if (route.url === '/api/v1/projects/:projectId/outlines/:runId/confirm' && route.method === 'POST') route.bodyLimit = OUTLINE_HTTP_CONFIRM_BYTES;
      if (route.method === 'POST' && ['/api/v1/projects/:projectId/workbench/candidates','/api/v1/projects/:projectId/workbench/changes/preview'].includes(route.url)) route.bodyLimit = 532480;
      if (route.method === 'POST' && route.url === '/api/v1/projects/:projectId/episode-approvals/submit') route.bodyLimit = EPISODE_APPROVAL_SUBMISSION_BYTES;
      if (route.method === 'POST' && route.url === '/api/v1/projects/:projectId/episode-deliveries/submit') route.bodyLimit = 1_048_576;
  });
  if (options.frontendDirectory) await app.register(fastifyStatic, { root: options.frontendDirectory, wildcard: false, index: ['index.html'], cacheControl: false });
  await app.init(); await app.getHttpAdapter().getInstance().ready();
  return app;
}
