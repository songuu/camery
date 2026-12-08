import {Body,Controller,Get,Inject,Module,Param,Post,Req} from '@nestjs/common';
import type {DynamicModule} from '@nestjs/common';
import {TrendRunCapabilitiesSchema,TrendRunHeaderSchema,TrendRunValuePageSchema} from '@camery/ir/trend-run';
import {RequireAccess,type AuthRequest} from '../policy.js';
import {trendReaderResponse} from './reader-response.js';
import {TrendRunApplication} from './run-reader-application.js';
import type {TrendReaderOptions} from './reader-options.js';

const APPLICATION=Symbol('camery.trend-run-reader');
@Controller('api/v1/projects/:projectId/trend-data/archive/run')
class TrendRunController{
  constructor(@Inject(APPLICATION) private readonly application:TrendRunApplication){}
  @Get('capabilities') @RequireAccess('project:read')
  capabilities(@Req() request:AuthRequest,@Param('projectId') projectId:string){return trendReaderResponse(TrendRunCapabilitiesSchema,()=>this.application.capabilities({subject:request.principal,projectId}));}
  @Post('header') @RequireAccess('project:read')
  header(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return trendReaderResponse(TrendRunHeaderSchema,()=>this.application.header({subject:request.principal,projectId,command}));}
  @Post('value') @RequireAccess('project:read')
  value(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return trendReaderResponse(TrendRunValuePageSchema,()=>this.application.value({subject:request.principal,projectId,command}));}
}
@Module({})
export class TrendRunModule{
  static register(tenantId:string,options?:TrendReaderOptions):DynamicModule{return {module:TrendRunModule,controllers:[TrendRunController],providers:[{provide:APPLICATION,useValue:new TrendRunApplication(tenantId,options)}]};}
}
