import {Body,Controller,Get,Inject,Module,Param,Post,Req,type DynamicModule} from '@nestjs/common';
import {TrendHealthCapabilitiesSchema,TrendHealthPageSchema} from '@camery/ir/trend-health';
import {TrendReviewConfigurationsSchema} from '@camery/ir/trend-review-sources';
import {RequireAccess,type AuthRequest} from '../policy.js';
import {trendReaderResponse} from './reader-response.js';
import type {TrendReaderOptions} from './reader-options.js';
import {TrendHealthApplication} from './health-application.js';

const APPLICATION=Symbol('camery.trend-collector-health');
@Controller('api/v1/projects/:projectId/trend-data/health')
class TrendHealthController{
  constructor(@Inject(APPLICATION) private readonly application:TrendHealthApplication){}
  @Get('capabilities') @RequireAccess('project:read')
  capabilities(@Req() request:AuthRequest,@Param('projectId') projectId:string){return trendReaderResponse(TrendHealthCapabilitiesSchema,()=>this.application.capabilities({subject:request.principal,projectId}));}
  @Post('configurations') @RequireAccess('project:read')
  configurations(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return trendReaderResponse(TrendReviewConfigurationsSchema,()=>this.application.configurations({subject:request.principal,projectId,command}));}
  @Post('snapshot') @RequireAccess('project:read')
  snapshot(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return trendReaderResponse(TrendHealthPageSchema,()=>this.application.snapshot({subject:request.principal,projectId,command}));}
}
@Module({})
export class TrendHealthModule{static register(tenantId:string,options?:TrendReaderOptions):DynamicModule{return {module:TrendHealthModule,controllers:[TrendHealthController],providers:[{provide:APPLICATION,useValue:new TrendHealthApplication(tenantId,options)}]};}}
