import {Controller,Module,Inject,Body,Param,Req,Res,Query,Post,Get,StreamableFile,type DynamicModule} from '@nestjs/common';
import type {FastifyReply} from 'fastify';
import {z} from 'zod';
import {VoiceCastingCommandSchema,VoiceCastingReceiptSchema,VOICE_CASTING_COMMAND_BYTES,VOICE_CASTING_RECEIPT_BYTES} from '@camery/ir/voice-casting';
import {VoiceCastingLaunchCommandSchema,VoiceCastingLaunchReceiptSchema,VOICE_CASTING_LAUNCH_BYTES} from '@camery/ir/voice-casting-launch';
import {VoiceCastingCatalogSchema,VOICE_CASTING_CATALOG_BYTES} from '@camery/ir/voice-casting-catalog';
import {VoiceCastingProgressSchema,VOICE_CASTING_PROGRESS_BYTES} from '@camery/ir/voice-casting-progress';
import {VoiceCastingAudioQuerySchema} from '@camery/ir/voice-casting-media';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {RequireAccess,type AuthRequest} from '../policy.js';
import {VoiceCastingApplication,type VoiceCastingApplicationOptions} from './voice-casting-application.js';

const APPLICATION=Symbol('camery.voice-casting.application');
async function envelope<Schema extends z.ZodType>(schema:Schema,result:Promise<unknown>,requestId:string,bytes:number){
  const data=await result;try{return captureProjectCommand(z.strictObject({data:schema,requestId:z.string().min(1).max(128)}),{data,requestId},'voice complete HTTP response',bytes);}catch{throw new ProjectApplicationError('STORAGE_FAILED','voice HTTP response');}
}
function originalKey(request:AuthRequest,expected:string){const count=request.raw.rawHeaders.filter((name,index)=>index%2===0&&name.toLowerCase()==='idempotency-key').length;if(count!==1||request.headers['idempotency-key']!==expected)throw new ProjectApplicationError('INVALID_INPUT','voice original idempotency key');}
@Controller('api/v1/projects/:projectId/anchors/voice-casting')
class VoiceCastingCatalogController{
  constructor(@Inject(APPLICATION) private readonly application:VoiceCastingApplication){}
  @Get('catalog') @RequireAccess('project:read')
  catalog(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Query() query:unknown){
    captureProjectCommand(z.strictObject({}),query,'voice catalog empty query',1024);return envelope(VoiceCastingCatalogSchema,this.application.catalog({subject:request.principal,projectId}),request.id,VOICE_CASTING_CATALOG_BYTES);
  }
}
@Controller('api/v1/projects/:projectId/anchors/voice-casting/preparations')
class VoiceCastingController{
  constructor(@Inject(APPLICATION) private readonly application:VoiceCastingApplication){}
  @Post() @RequireAccess('candidate:write')
  prepare(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=captureProjectCommand(VoiceCastingCommandSchema,body,'voice HTTP preparation',VOICE_CASTING_COMMAND_BYTES);originalKey(request,command.preparationId);
    return envelope(VoiceCastingReceiptSchema,this.application.prepare({subject:request.principal,projectId,command}),request.id,VOICE_CASTING_RECEIPT_BYTES);
  }
  @Get(':preparationId') @RequireAccess('project:read')
  read(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Param('preparationId') preparationId:string,@Query() query:unknown){
    captureProjectCommand(z.strictObject({}),query,'voice original read empty query',1024);return envelope(VoiceCastingReceiptSchema,this.application.read({subject:request.principal,projectId,preparationId}),request.id,VOICE_CASTING_RECEIPT_BYTES);
  }
  @Post(':preparationId/launch') @RequireAccess('task:run')
  launch(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Param('preparationId') preparationId:string,@Body() body:unknown){
    const command=captureProjectCommand(VoiceCastingLaunchCommandSchema,body,'voice HTTP launch',VOICE_CASTING_LAUNCH_BYTES);originalKey(request,command.launchId);if(command.preparationId!==preparationId)throw new ProjectApplicationError('INVALID_INPUT','voice launch route preparation');
    return envelope(VoiceCastingLaunchReceiptSchema,this.application.launch({subject:request.principal,projectId,command}),request.id,VOICE_CASTING_LAUNCH_BYTES);
  }
  @Get(':preparationId/launch') @RequireAccess('project:read')
  readLaunch(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Param('preparationId') preparationId:string,@Query() query:unknown){
    captureProjectCommand(z.strictObject({}),query,'voice original launch empty query',1024);return envelope(VoiceCastingLaunchReceiptSchema,this.application.readLaunch({subject:request.principal,projectId,preparationId}),request.id,VOICE_CASTING_LAUNCH_BYTES);
  }
  @Get(':preparationId/progress') @RequireAccess('project:read')
  progress(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Param('preparationId') preparationId:string,@Query() query:unknown){
    captureProjectCommand(z.strictObject({}),query,'voice progress empty query',1024);return envelope(VoiceCastingProgressSchema,this.application.readProgress({subject:request.principal,projectId,preparationId}),request.id,VOICE_CASTING_PROGRESS_BYTES);
  }
  @Get(':preparationId/candidates/:candidateId/audio') @RequireAccess('project:read')
  async audio(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Param('preparationId') preparationId:string,@Param('candidateId') candidateId:string,@Query() input:unknown,@Res({passthrough:true}) reply:FastifyReply){
    const query=captureProjectCommand(VoiceCastingAudioQuerySchema,input,'voice HTTP original audio query',1024),result=await this.application.readAudio({subject:request.principal,projectId,preparationId,candidateId,query});reply.header('Cache-Control','private, no-store');reply.header('X-Content-Type-Options','nosniff');return new StreamableFile(result.bytes,{type:result.mime,length:result.bytes.length,disposition:`inline; filename="voice-candidate-${result.candidateId}.wav"`});
  }
}
@Module({})
export class VoiceCastingModule{
  static register(options:VoiceCastingApplicationOptions):DynamicModule{return {module:VoiceCastingModule,controllers:[VoiceCastingCatalogController,VoiceCastingController],providers:[{provide:APPLICATION,useValue:new VoiceCastingApplication(options)}]};}
}
