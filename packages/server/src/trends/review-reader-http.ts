import {Body,Controller,Get,Inject,Module,Param,Post,Req} from '@nestjs/common';
import type {DynamicModule} from '@nestjs/common';
import {TrendArchiveCapabilitiesSchema,TrendArchiveHeaderSchema,TrendArchivePageSchema,TrendArchiveObservationSchema,TrendArchiveValuePageSchema} from '@camery/ir/trend-archive';
import {RequireAccess,type AuthRequest} from '../policy.js';
import {trendReaderResponse} from './reader-response.js';
import {TrendArchiveApplication} from './review-reader-application.js';
import type {TrendReaderOptions} from './reader-options.js';
import {TrendRunModule} from './run-reader-http.js';

const APPLICATION=Symbol('camery.trend-archive-reader');
@Controller('api/v1/projects/:projectId/trend-data/archive')
class TrendArchiveController{
  constructor(@Inject(APPLICATION) private readonly application:TrendArchiveApplication){}
  @Get('capabilities') @RequireAccess('project:read')
  capabilities(@Req() request:AuthRequest,@Param('projectId') projectId:string){return trendReaderResponse(TrendArchiveCapabilitiesSchema,()=>this.application.capabilities({subject:request.principal,projectId}));}
  @Post('header') @RequireAccess('project:read')
  header(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return trendReaderResponse(TrendArchiveHeaderSchema,()=>this.application.header({subject:request.principal,projectId,command}));}
  @Post('page') @RequireAccess('project:read')
  page(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return trendReaderResponse(TrendArchivePageSchema,()=>this.application.page({subject:request.principal,projectId,command}));}
  @Post('observation') @RequireAccess('project:read')
  observation(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return trendReaderResponse(TrendArchiveObservationSchema,()=>this.application.observation({subject:request.principal,projectId,command}));}
  @Post('value') @RequireAccess('project:read')
  value(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return trendReaderResponse(TrendArchiveValuePageSchema,()=>this.application.value({subject:request.principal,projectId,command}));}
}
@Module({})
export class TrendArchiveModule{
  static register(tenantId:string,options?:TrendReaderOptions):DynamicModule{return {module:TrendArchiveModule,imports:[TrendRunModule.register(tenantId,options)],controllers:[TrendArchiveController],providers:[{provide:APPLICATION,useValue:new TrendArchiveApplication(tenantId,options)}]};}
}
