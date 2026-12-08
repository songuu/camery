import {Body,Controller,Get,Inject,Module,Param,Post,Req} from '@nestjs/common';
import type {DynamicModule} from '@nestjs/common';
import {QualityLaunchCapabilitiesSchema,QualityLaunchSourceResultSchema,QualityLaunchCommandSchema,QualityLaunchReceiptSchema} from '@camery/ir/quality-launch';
import {RequireAccess,type AuthRequest} from './policy.js';
import {QualityLaunchApplication} from './quality-launch-application.js';
import type {QualityLaunchOptions} from './quality-launch-options.js';
import {editorialResponse} from './editorial/response.js';
import {captureProjectCommand,projectCommandDigest} from './projects/project-command-data.js';
import {ProjectApplicationError} from './projects/intent-contracts.js';
import {QualityRevisionApplication} from './quality-revision-application.js';
import {QualityRevisionContextSchema,QualityRevisionCommandSchema,QualityRevisionReceiptSchema} from '@camery/ir/quality-revision';
import {QualityRelayApplication} from './quality-relay-application.js';
import {QualityRelayContextSchema,QualityRelayPageSchema,QualityRelayCommandSchema,QualityRelayReceiptSchema} from '@camery/ir/quality-relay';
import {QualityReviewTaskCommandSchema,QualityReviewTaskReceiptSchema} from '@camery/ir/quality-relay';
const APPLICATION=Symbol('camery.quality.launch');
const REVISION=Symbol('camery.quality.revision');
const RELAY=Symbol('camery.quality.relay');
@Controller('api/v1/projects/:projectId/editorial/quality-launch')
class QualityLaunchController {
  constructor(@Inject(APPLICATION) private readonly application:QualityLaunchApplication,@Inject(REVISION) private readonly revision:QualityRevisionApplication,@Inject(RELAY) private readonly relay:QualityRelayApplication){}
  @Get('capabilities') @RequireAccess('project:read')
  capabilities(@Req() request:AuthRequest,@Param('projectId') projectId:string){return editorialResponse(QualityLaunchCapabilitiesSchema,()=>this.application.capabilities({subject:request.principal,projectId}));}
  @Post('relay-context') @RequireAccess('project:read')
  relayContext(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(QualityRelayContextSchema,()=>this.relay.relayContext({subject:request.principal,projectId,command}));}
  @Post('review-task-record') @RequireAccess('project:read')
  reviewTaskRecord(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(QualityReviewTaskReceiptSchema,()=>this.relay.reviewTaskRecord({subject:request.principal,projectId,command}));}
  @Post('review-tasks') @RequireAccess('candidate:write')
  reviewTask(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){return editorialResponse(QualityReviewTaskReceiptSchema,()=>{const command=captureProjectCommand(QualityReviewTaskCommandSchema,input,'quality logical task HTTP command',32768),count=request.raw.rawHeaders.filter((name,index)=>index%2===0&&name.toLowerCase()==='idempotency-key').length,key=request.headers['idempotency-key'];if(count!==1||typeof key!=='string'||key!==projectCommandDigest(command,32768,'quality logical task idempotency key'))throw new ProjectApplicationError('INVALID_INPUT','quality logical task idempotency key');return this.relay.ensureReviewTask({subject:request.principal,projectId,command});});}
  @Post('relay-outbox') @RequireAccess('project:read')
  relayOutbox(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(QualityRelayPageSchema,()=>this.relay.outbox({subject:request.principal,projectId,command}));}
  @Post('relay-record') @RequireAccess('project:read')
  relayRecord(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(QualityRelayReceiptSchema,()=>this.relay.relayRecord({subject:request.principal,projectId,command}));}
  @Post('relays') @RequireAccess('candidate:write')
  relaySelected(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){return editorialResponse(QualityRelayReceiptSchema,()=>{const command=captureProjectCommand(QualityRelayCommandSchema,input,'quality relay HTTP command',32768),count=request.raw.rawHeaders.filter((name,index)=>index%2===0&&name.toLowerCase()==='idempotency-key').length,key=request.headers['idempotency-key'];if(count!==1||typeof key!=='string'||key!==projectCommandDigest(command,32768,'quality relay idempotency key'))throw new ProjectApplicationError('INVALID_INPUT','quality relay idempotency key');return this.relay.relay({subject:request.principal,projectId,command});});}
  @Post('revision-context') @RequireAccess('project:read')
  revisionContext(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(QualityRevisionContextSchema,()=>this.revision.revisionContext({subject:request.principal,projectId,command}));}
  @Post('revision-record') @RequireAccess('project:read')
  revisionRecord(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(QualityRevisionReceiptSchema,()=>this.revision.revisionRecord({subject:request.principal,projectId,command}));}
  @Post('revisions') @RequireAccess('candidate:write')
  revise(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){return editorialResponse(QualityRevisionReceiptSchema,()=>{const command=captureProjectCommand(QualityRevisionCommandSchema,input,'quality revision HTTP command',32768),count=request.raw.rawHeaders.filter((name,index)=>index%2===0&&name.toLowerCase()==='idempotency-key').length,key=request.headers['idempotency-key'];if(count!==1||typeof key!=='string'||key!==command.runId)throw new ProjectApplicationError('INVALID_INPUT','quality revision idempotency key');return this.revision.revise({subject:request.principal,projectId,command});});}
  @Post('source') @RequireAccess('project:read')
  source(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(QualityLaunchSourceResultSchema,()=>this.application.source({subject:request.principal,projectId,command}));}
  @Post('run-record') @RequireAccess('project:read')
  record(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(QualityLaunchReceiptSchema,()=>this.application.record({subject:request.principal,projectId,command}));}
  @Post('runs') @RequireAccess('candidate:write')
  start(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){return editorialResponse(QualityLaunchReceiptSchema,()=>{const command=captureProjectCommand(QualityLaunchCommandSchema,input,'quality launch HTTP command',32768),count=request.raw.rawHeaders.filter((name,index)=>index%2===0&&name.toLowerCase()==='idempotency-key').length,key=request.headers['idempotency-key'];if(count!==1||typeof key!=='string'||key!==command.runId)throw new ProjectApplicationError('INVALID_INPUT','quality launch idempotency key');return this.application.start({subject:request.principal,projectId,command});});}
}
@Module({})
export class QualityLaunchModule {static register(tenantId:string,options?:QualityLaunchOptions):DynamicModule {if(options&&options.tenantId!==tenantId)throw new Error('Quality launch tenant mismatch');return {module:QualityLaunchModule,controllers:[QualityLaunchController],providers:[{provide:APPLICATION,useValue:new QualityLaunchApplication(tenantId,options)},{provide:REVISION,useValue:new QualityRevisionApplication(tenantId,options)},{provide:RELAY,useValue:new QualityRelayApplication(tenantId,options)}]};}}
