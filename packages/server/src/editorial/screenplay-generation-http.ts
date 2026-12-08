import {Body,Controller,Get,Inject,Module,Param,Post,Req} from '@nestjs/common';
import type {DynamicModule} from '@nestjs/common';
import {ScreenplayGenerationRecordsCapabilitiesSchema,ScreenplayGenerationRecordsHeaderSchema,ScreenplayGenerationRecordsValuePageSchema} from '@camery/ir/screenplay-generation-records';
import {ScreenplayGenerationDeliveryCapabilitiesSchema,ScreenplayGenerationDeliveryCommandSchema,ScreenplayGenerationDeliveryReceiptSchema} from '@camery/ir/screenplay-generation-delivery';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {RequireAccess,type AuthRequest} from '../policy.js';
import {editorialResponse} from './response.js';
import {ScreenplayGenerationApplication,type ScreenplayGenerationReader} from './screenplay-generation-application.js';

const APPLICATION=Symbol('camery.screenplay-generation-reader');
@Controller('api/v1/projects/:projectId/editorial/screenplay-generations')
class ScreenplayGenerationController{
  constructor(@Inject(APPLICATION) private readonly application:ScreenplayGenerationApplication){}
  @Get('capabilities') @RequireAccess('project:read')
  capabilities(@Req() request:AuthRequest,@Param('projectId') projectId:string){return editorialResponse(ScreenplayGenerationRecordsCapabilitiesSchema,()=>this.application.capabilities({subject:request.principal,projectId}));}
  @Get('delivery-capabilities') @RequireAccess('project:read')
  deliveryCapabilities(@Req() request:AuthRequest,@Param('projectId') projectId:string){return editorialResponse(ScreenplayGenerationDeliveryCapabilitiesSchema,()=>this.application.deliveryCapabilities({subject:request.principal,projectId}));}
  @Post('deliveries') @RequireAccess('candidate:write')
  deliver(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){return editorialResponse(ScreenplayGenerationDeliveryReceiptSchema,()=>{
    const command=captureProjectCommand(ScreenplayGenerationDeliveryCommandSchema,input,'screenplay generation delivery request',32768),count=request.raw.rawHeaders.filter((name,index)=>index%2===0&&name.toLowerCase()==='idempotency-key').length,key=request.headers['idempotency-key'];
    if(count!==1||typeof key!=='string'||key!==command.runId)throw new ProjectApplicationError('INVALID_INPUT','screenplay generation delivery idempotency key');
    return this.application.deliver({subject:request.principal,projectId,command});
  });}
  @Post('delivery-record') @RequireAccess('project:read')
  deliveryRecord(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(ScreenplayGenerationDeliveryReceiptSchema,()=>this.application.deliveryRecord({subject:request.principal,projectId,command}));}
  @Post('header') @RequireAccess('project:read')
  header(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(ScreenplayGenerationRecordsHeaderSchema,()=>this.application.header({subject:request.principal,projectId,command}));}
  @Post('value') @RequireAccess('project:read')
  value(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(ScreenplayGenerationRecordsValuePageSchema,()=>this.application.value({subject:request.principal,projectId,command}));}
}
@Module({})
export class ScreenplayGenerationModule{
  static register(tenantId:string,store?:ScreenplayGenerationReader,deliveryEnabled=false):DynamicModule{return {module:ScreenplayGenerationModule,controllers:[ScreenplayGenerationController],providers:[{provide:APPLICATION,useValue:new ScreenplayGenerationApplication(tenantId,store,deliveryEnabled)}]};}
}
