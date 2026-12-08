import {Body,Controller,Get,Inject,Module,Param,Post,Req} from '@nestjs/common';
import type {DynamicModule} from '@nestjs/common';
import type {z} from 'zod';
import {CrewIssuesCapabilitiesSchema,CrewIssuesHeaderSchema,CrewIssuesPageSchema,CrewIssuesValuePageSchema} from '@camery/ir/crew-issues';
import {RequireAccess,type AuthRequest} from '../policy.js';
import {editorialResponse} from '../editorial/response.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {CrewError} from './contracts.js';
import {CrewIssuesApplication,type CrewIssueReadPort} from './issues-application.js';

const SERVICE=Symbol('camery.crew-task-issues');
function response<S extends z.ZodType>(schema:S,read:()=>unknown){return editorialResponse(schema,async()=>{try{return await read();}catch(error){if(error instanceof CrewError)throw new ProjectApplicationError(error.code==='NOT_FOUND'?'NOT_FOUND':error.code==='INVALID_INPUT'?'INVALID_INPUT':error.code==='CONFLICT'?'CONFLICT':'STORAGE_FAILED','crew issue repository');throw error;}});}
@Controller('api/v1/projects/:projectId/crew/task-issues')
class CrewIssuesController{
  constructor(@Inject(SERVICE) private readonly application:CrewIssuesApplication){}
  @Get('capabilities') @RequireAccess('project:read')
  capabilities(@Req() request:AuthRequest,@Param('projectId') projectId:string){return response(CrewIssuesCapabilitiesSchema,()=>this.application.capabilities({subject:request.principal,projectId}));}
  @Post('header') @RequireAccess('project:read')
  header(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(CrewIssuesHeaderSchema,()=>this.application.header({subject:request.principal,projectId,command}));}
  @Post('page') @RequireAccess('project:read')
  page(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(CrewIssuesPageSchema,()=>this.application.page({subject:request.principal,projectId,command}));}
  @Post('value') @RequireAccess('project:read')
  value(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(CrewIssuesValuePageSchema,()=>this.application.value({subject:request.principal,projectId,command}));}
}
@Module({})
export class CrewIssuesModule{
  static register(tenantId:string,store?:CrewIssueReadPort):DynamicModule{return {module:CrewIssuesModule,controllers:[CrewIssuesController],providers:[{provide:SERVICE,useValue:new CrewIssuesApplication(tenantId,store)}]};}
}
