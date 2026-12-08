import {Controller,Module,Inject,Body,Param,Req,Query,Post,Get,Res,StreamableFile,type DynamicModule} from '@nestjs/common';
import type {FastifyReply} from 'fastify';
import {z} from 'zod';
import {AnchorCastingCommandSchema,AnchorCastingReceiptSchema,AnchorCastingCatalogSchema,ANCHOR_CASTING_COMMAND_BYTES,ANCHOR_CASTING_RECEIPT_BYTES,ANCHOR_CASTING_CATALOG_BYTES} from '@camery/ir/anchor-casting';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {RequireAccess,type AuthRequest} from '../policy.js';
import {AnchorCastingApplication,type AnchorCastingApplicationOptions} from './casting-application.js';
import {AnchorCastingLaunchCommandSchema,AnchorCastingLaunchReceiptSchema,ANCHOR_CASTING_LAUNCH_BYTES} from '@camery/ir/anchor-casting-launch';
import {AnchorCastingProgressSchema,ANCHOR_CASTING_PROGRESS_BYTES} from '@camery/ir/anchor-casting-progress';
import {AnchorCastingImageQuerySchema} from '@camery/ir/anchor-casting-media';

const APPLICATION=Symbol('camery.anchor-casting.preparation');
async function envelope<S extends z.ZodType>(schema:S,result:Promise<unknown>,requestId:string,bytes:number){
  const data=await result;
  try{return captureProjectCommand(z.strictObject({data:schema,requestId:z.string().min(1).max(128)}),{data,requestId},'anchor casting HTTP response',bytes);}
  catch{throw new ProjectApplicationError('STORAGE_FAILED','anchor casting complete HTTP response');}
}
const response=(result:ReturnType<AnchorCastingApplication['prepare']>,requestId:string)=>envelope(AnchorCastingReceiptSchema,result,requestId,ANCHOR_CASTING_RECEIPT_BYTES);
@Controller('api/v1/projects/:projectId/anchors/casting')
class AnchorCastingCatalogController{
  constructor(@Inject(APPLICATION) private readonly application:AnchorCastingApplication){}
  @Get('catalog') @RequireAccess('project:read')
  catalog(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Query() query:unknown){
    captureProjectCommand(z.strictObject({}),query,'anchor casting catalog empty query',1024);
    return envelope(AnchorCastingCatalogSchema,this.application.catalog({subject:request.principal,projectId}),request.id,ANCHOR_CASTING_CATALOG_BYTES);
  }
}
@Controller('api/v1/projects/:projectId/anchors/casting/preparations')
class AnchorCastingController{
  constructor(@Inject(APPLICATION) private readonly application:AnchorCastingApplication){}
  @Post() @RequireAccess('candidate:write')
  prepare(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() body:unknown){
    const command=captureProjectCommand(AnchorCastingCommandSchema,body,'anchor casting HTTP command',ANCHOR_CASTING_COMMAND_BYTES);
    const count=request.raw.rawHeaders.filter((name,index)=>index%2===0&&name.toLowerCase()==='idempotency-key').length;
    if(count!==1||request.headers['idempotency-key']!==command.preparationId)throw new ProjectApplicationError('INVALID_INPUT','anchor casting original idempotency key');
    return response(this.application.prepare({subject:request.principal,projectId,command}),request.id);
  }
  @Get(':preparationId') @RequireAccess('project:read')
  read(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Param('preparationId') preparationId:string,@Query() query:unknown){
    captureProjectCommand(z.strictObject({}),query,'anchor casting empty query',1024);
    return response(this.application.read({subject:request.principal,projectId,preparationId}),request.id);
  }
  @Post(':preparationId/launch') @RequireAccess('task:run')
  launch(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Param('preparationId') preparationId:string,@Body() body:unknown){
    const command=captureProjectCommand(AnchorCastingLaunchCommandSchema,body,'anchor casting HTTP launch',ANCHOR_CASTING_LAUNCH_BYTES),count=request.raw.rawHeaders.filter((name,index)=>index%2===0&&name.toLowerCase()==='idempotency-key').length;
    if(count!==1||request.headers['idempotency-key']!==command.launchId||command.preparationId!==preparationId)throw new ProjectApplicationError('INVALID_INPUT','anchor casting launch original key');
    return envelope(AnchorCastingLaunchReceiptSchema,this.application.launch({subject:request.principal,projectId,command}),request.id,ANCHOR_CASTING_LAUNCH_BYTES);
  }
  @Get(':preparationId/launch') @RequireAccess('project:read')
  readLaunch(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Param('preparationId') preparationId:string,@Query() query:unknown){
    captureProjectCommand(z.strictObject({}),query,'anchor casting launch empty query',1024);
    return envelope(AnchorCastingLaunchReceiptSchema,this.application.readLaunch({subject:request.principal,projectId,preparationId}),request.id,ANCHOR_CASTING_LAUNCH_BYTES);
  }
  @Get(':preparationId/progress') @RequireAccess('project:read')
  progress(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Param('preparationId') preparationId:string,@Query() query:unknown){
    captureProjectCommand(z.strictObject({}),query,'anchor casting progress empty query',1024);
    return envelope(AnchorCastingProgressSchema,this.application.readProgress({subject:request.principal,projectId,preparationId}),request.id,ANCHOR_CASTING_PROGRESS_BYTES);
  }
  @Get(':preparationId/candidates/:candidateId/image') @RequireAccess('project:read')
  async image(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Param('preparationId') preparationId:string,@Param('candidateId') candidateId:string,@Query() input:unknown,@Res({passthrough:true}) reply:FastifyReply){
    const query=captureProjectCommand(AnchorCastingImageQuerySchema,input,'casting HTTP image query',1024),result=await this.application.readImage({subject:request.principal,projectId,preparationId,candidateId,query}),extension=result.mime==='image/png'?'png':result.mime==='image/jpeg'?'jpg':'webp';
    reply.header('Cache-Control','private, no-store');reply.header('X-Content-Type-Options','nosniff');
    return new StreamableFile(result.bytes,{type:result.mime,length:result.bytes.length,disposition:`inline; filename="casting-candidate-${result.candidateId}.${extension}"`});
  }
}
@Module({})
export class AnchorCastingModule{
  static register(options:AnchorCastingApplicationOptions):DynamicModule{return {module:AnchorCastingModule,controllers:[AnchorCastingCatalogController,AnchorCastingController],providers:[{provide:APPLICATION,useValue:new AnchorCastingApplication(options)}]};}
}
