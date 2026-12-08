import {Body,Controller,Get,Inject,Module,Param,Post,Req} from '@nestjs/common';
import type {DynamicModule} from '@nestjs/common';
import {RequireAccess,type AuthRequest} from './policy.js';
import {AdaptationProductionApplication} from './adaptation-production-application.js';
import type {AdaptationProductionReadOptions} from './adaptation-production-read-options.js';

const APPLICATION=Symbol('camery.adaptation-production-reader');
@Controller('api/v1/projects/:projectId/adaptation-productions')
class AdaptationProductionController{
  constructor(@Inject(APPLICATION) private readonly application:AdaptationProductionApplication){}
  @Get('capabilities') @RequireAccess('project:read')
  capabilities(@Req() request:AuthRequest,@Param('projectId') projectId:string){return this.application.capabilities({subject:request.principal,projectId});}
  @Post('catalog') @RequireAccess('project:read')
  catalog(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return this.application.catalog({subject:request.principal,projectId,command});}
  @Post('record') @RequireAccess('project:read')
  record(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return this.application.record({subject:request.principal,projectId,command});}
}
@Module({})
export class AdaptationProductionReadModule{
  static register(tenantId:string,options?:AdaptationProductionReadOptions):DynamicModule{return {module:AdaptationProductionReadModule,controllers:[AdaptationProductionController],providers:[{provide:APPLICATION,useValue:new AdaptationProductionApplication(tenantId,options)}]};}
}
