import {Body,Controller,Get,Inject,Module,Param,Post,Req} from '@nestjs/common';
import type {DynamicModule} from '@nestjs/common';
import {RequireAccess,type AuthRequest} from './policy.js';
import {AdaptationProductionStartApplication} from './adaptation-production-start-application.js';
import type {AdaptationProductionStartOptions} from './adaptation-production-start-options.js';

const APPLICATION=Symbol('camery.adaptation-production-start');
@Controller('api/v1/projects/:projectId/adaptation-production-start')
class AdaptationProductionStartController{
  constructor(@Inject(APPLICATION) private readonly application:AdaptationProductionStartApplication){}
  @Get('capabilities') @RequireAccess('project:read')
  capabilities(@Req() request:AuthRequest,@Param('projectId') projectId:string){return this.application.capabilities({subject:request.principal,projectId});}
  @Post('preparation') @RequireAccess('project:read')
  preparation(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return this.application.preparation({subject:request.principal,projectId,command});}
  @Post('record') @RequireAccess('project:read')
  record(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return this.application.record({subject:request.principal,projectId,command});}
  @Post() @RequireAccess('task:run')
  start(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return this.application.start({subject:request.principal,projectId,command});}
}
@Module({})
export class AdaptationProductionStartModule{
  static register(tenantId:string,options?:AdaptationProductionStartOptions):DynamicModule{return {module:AdaptationProductionStartModule,controllers:[AdaptationProductionStartController],providers:[{provide:APPLICATION,useValue:new AdaptationProductionStartApplication(tenantId,options)}]};}
}
