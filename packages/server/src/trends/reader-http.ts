import {Body,Controller,Get,Inject,Module,Param,Post,Req} from '@nestjs/common';
import type {DynamicModule} from '@nestjs/common';
import {TrendDataCapabilitiesSchema,TrendDataInboxPageSchema,TrendDataHeaderSchema,TrendDataPageSchema,TrendDataObservationSchema,TrendDataValuePageSchema} from '@camery/ir/trend-data';
import {RequireAccess,type AuthRequest} from '../policy.js';
import {TrendReaderApplication} from './reader-application.js';
import type {TrendReaderOptions} from './reader-options.js';
import {trendReaderResponse as response} from './reader-response.js';
import {TrendArchiveModule} from './review-reader-http.js';
import {TrendHealthModule} from './health-http.js';

const APPLICATION=Symbol('camery.trend-data-reader');
@Controller('api/v1/projects/:projectId/trend-data')
class TrendReaderController{
  constructor(@Inject(APPLICATION) private readonly application:TrendReaderApplication){}
  @Get('capabilities') @RequireAccess('project:read')
  capabilities(@Req() request:AuthRequest,@Param('projectId') projectId:string){return response(TrendDataCapabilitiesSchema,()=>this.application.capabilities({subject:request.principal,projectId}));}
  @Post('inbox') @RequireAccess('project:read')
  inbox(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(TrendDataInboxPageSchema,()=>this.application.inbox({subject:request.principal,projectId,command}));}
  @Post('header') @RequireAccess('project:read')
  header(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(TrendDataHeaderSchema,()=>this.application.header({subject:request.principal,projectId,command}));}
  @Post('page') @RequireAccess('project:read')
  page(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(TrendDataPageSchema,()=>this.application.page({subject:request.principal,projectId,command}));}
  @Post('observation') @RequireAccess('project:read')
  observation(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(TrendDataObservationSchema,()=>this.application.observation({subject:request.principal,projectId,command}));}
  @Post('value') @RequireAccess('project:read')
  value(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(TrendDataValuePageSchema,()=>this.application.value({subject:request.principal,projectId,command}));}
}
@Module({})
export class TrendReaderModule{
  static register(tenantId:string,options?:TrendReaderOptions):DynamicModule{return {module:TrendReaderModule,imports:[TrendArchiveModule.register(tenantId,options),TrendHealthModule.register(tenantId,options)],controllers:[TrendReaderController],providers:[{provide:APPLICATION,useValue:new TrendReaderApplication(tenantId,options)}]};}
}
