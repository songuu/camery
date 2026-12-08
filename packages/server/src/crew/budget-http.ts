import {Body,Controller,Get,Inject,Module,Param,Post,Req} from '@nestjs/common';
import type {DynamicModule} from '@nestjs/common';
import type {z} from 'zod';
import {BudgetLedgerError} from '@camery/agents';
import {CrewBudgetCapabilitiesSchema,CrewBudgetHeaderSchema,CrewBudgetPageSchema,CrewBudgetRangeSchema} from '@camery/ir/crew-budget';
import {RequireAccess,type AuthRequest} from '../policy.js';
import {editorialResponse} from '../editorial/response.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {CrewBudgetApplication,type CrewBudgetOptions} from './budget-application.js';

const SERVICE=Symbol('camery.crew-budget-reader');
function response<S extends z.ZodType>(schema:S,read:()=>unknown){return editorialResponse(schema,async()=>{try{return await read();}catch(error){if(error instanceof BudgetLedgerError)throw new ProjectApplicationError(error.code==='PROJECT_BUDGET_NOT_FOUND'?'NOT_FOUND':error.code==='INVALID_BUDGET_INPUT'?'INVALID_INPUT':'STORAGE_FAILED','crew budget ledger');throw error;}});}
@Controller('api/v1/projects/:projectId/crew/budget')
class CrewBudgetController{
  constructor(@Inject(SERVICE) private readonly application:CrewBudgetApplication){}
  @Get('capabilities') @RequireAccess('project:read')
  capabilities(@Req() request:AuthRequest,@Param('projectId') projectId:string){return response(CrewBudgetCapabilitiesSchema,()=>this.application.capabilities({subject:request.principal,projectId}));}
  @Get('header') @RequireAccess('project:read')
  header(@Req() request:AuthRequest,@Param('projectId') projectId:string){return response(CrewBudgetHeaderSchema,()=>this.application.header({subject:request.principal,projectId}));}
  @Post('page') @RequireAccess('project:read')
  page(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(CrewBudgetPageSchema,()=>this.application.page({subject:request.principal,projectId,command}));}
  @Post('range') @RequireAccess('project:read')
  range(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(CrewBudgetRangeSchema,()=>this.application.range({subject:request.principal,projectId,command}));}
}
@Module({})
export class CrewBudgetModule{
  static register(tenantId:string,options?:CrewBudgetOptions):DynamicModule{return {module:CrewBudgetModule,controllers:[CrewBudgetController],providers:[{provide:SERVICE,useValue:new CrewBudgetApplication(tenantId,options)}]};}
}
