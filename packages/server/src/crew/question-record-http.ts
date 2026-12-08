import {Body,Controller,Get,Inject,Module,Param,Post,Req} from '@nestjs/common';
import type {DynamicModule} from '@nestjs/common';
import type {z} from 'zod';
import {CrewQuestionRecordCapabilitiesSchema,CrewQuestionRecordHeaderSchema,CrewQuestionRecordValuePageSchema} from '@camery/ir/crew-question';
import {RequireAccess,type AuthRequest} from '../policy.js';
import {editorialResponse} from '../editorial/response.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {CrewError} from './contracts.js';
import {CrewQuestionRecordApplication,type CrewQuestionRecordPort} from './question-record-application.js';

const SERVICE=Symbol('camery.crew-question-record-reader');
function response<S extends z.ZodType>(schema:S,read:()=>unknown){return editorialResponse(schema,async()=>{try{return await read();}catch(error){if(error instanceof CrewError)throw new ProjectApplicationError(error.code==='NOT_FOUND'?'NOT_FOUND':error.code==='INVALID_INPUT'?'INVALID_INPUT':error.code==='CONFLICT'?'CONFLICT':'STORAGE_FAILED','crew question repository');throw error;}});}
@Controller('api/v1/projects/:projectId/crew/question-record')
class CrewQuestionRecordController{
  constructor(@Inject(SERVICE) private readonly application:CrewQuestionRecordApplication){}
  @Get('capabilities') @RequireAccess('project:read')
  capabilities(@Req() request:AuthRequest,@Param('projectId') projectId:string){return response(CrewQuestionRecordCapabilitiesSchema,()=>this.application.capabilities({subject:request.principal,projectId}));}
  @Post('header') @RequireAccess('project:read')
  header(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(CrewQuestionRecordHeaderSchema,()=>this.application.header({subject:request.principal,projectId,command}));}
  @Post('value') @RequireAccess('project:read')
  value(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(CrewQuestionRecordValuePageSchema,()=>this.application.value({subject:request.principal,projectId,command}));}
}
@Module({})
export class CrewQuestionRecordModule{
  static register(tenantId:string,records?:CrewQuestionRecordPort):DynamicModule{return {module:CrewQuestionRecordModule,controllers:[CrewQuestionRecordController],providers:[{provide:SERVICE,useValue:new CrewQuestionRecordApplication(tenantId,records)}]};}
}
