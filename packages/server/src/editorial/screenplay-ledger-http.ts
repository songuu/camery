import {Body,Controller,Get,Inject,Module,Param,Post,Req} from '@nestjs/common';
import type {DynamicModule} from '@nestjs/common';
import {ContinuityError} from '@camery/script/continuity';
import {AccessError} from '@camery/access';
import {ScreenplayLedgerCapabilitiesSchema,ScreenplayLedgerSourceSchema,ScreenplayLedgerValuePageSchema,ScreenplayLedgerReceiptSchema} from '@camery/ir/screenplay-ledger';
import type {z} from 'zod';
import {RequireAccess,type AuthRequest} from '../policy.js';
import type {ProjectApplicationOptions} from '../projects/options.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {captureProjectCommand} from '../projects/project-command-data.js';
import type {EditorialOptions} from './options.js';
import {editorialResponse} from './response.js';
import {ScreenplayLedgerApplication} from './screenplay-ledger-application.js';
const APPLICATION=Symbol('camery.screenplay-ledger');
export async function screenplayLedgerResponse<S extends z.ZodType>(schema:S,action:()=>unknown){return editorialResponse(schema,async()=>{try{const value=await action();try{return captureProjectCommand(schema,value,'screenplay ledger acknowledgement',983040);}catch{throw new ProjectApplicationError('STORAGE_FAILED','screenplay ledger acknowledgement boundary');}}catch(error){if(error instanceof ContinuityError){if(error.code==='FORBIDDEN')throw new AccessError('FORBIDDEN');throw new ProjectApplicationError(error.code==='NOT_FOUND'?'NOT_FOUND':error.code==='INPUT_LIMIT'?'INPUT_LIMIT':['CONFLICT','INCOMPLETE','UNADOPTED_SNAPSHOT'].includes(error.code)?'CONFLICT':['INVALID_INPUT','INVALID_REFERENCE'].includes(error.code)?'INVALID_INPUT':'STORAGE_FAILED','screenplay ledger repository');}throw error;}});}
const response=screenplayLedgerResponse;
@Controller('api/v1/projects/:projectId/editorial/screenplay-ledger')
class ScreenplayLedgerController{
  constructor(@Inject(APPLICATION) private readonly application:ScreenplayLedgerApplication){}
  @Get('capabilities') @RequireAccess('project:read')
  capabilities(@Req() request:AuthRequest,@Param('projectId') projectId:string){return response(ScreenplayLedgerCapabilitiesSchema,()=>this.application.capabilities({subject:request.principal,projectId}));}
  @Post('source') @RequireAccess('project:read')
  source(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(ScreenplayLedgerSourceSchema,()=>this.application.source({subject:request.principal,projectId,command}));}
  @Post('value') @RequireAccess('project:read')
  value(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(ScreenplayLedgerValuePageSchema,()=>this.application.value({subject:request.principal,projectId,command}));}
  @Post('candidates') @RequireAccess('candidate:write')
  prepare(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(ScreenplayLedgerReceiptSchema,()=>this.application.prepare({subject:request.principal,projectId,command}));}
  @Post('record') @RequireAccess('project:read')
  record(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(ScreenplayLedgerReceiptSchema,()=>this.application.record({subject:request.principal,projectId,command}));}
  @Post('record-value') @RequireAccess('project:read')
  recordValue(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(ScreenplayLedgerValuePageSchema,()=>this.application.recordValue({subject:request.principal,projectId,command}));}
}
@Module({})
export class ScreenplayLedgerModule{static register(tenantId:string,options?:EditorialOptions,identities?:ProjectApplicationOptions['identities']):DynamicModule{return {module:ScreenplayLedgerModule,controllers:[ScreenplayLedgerController],providers:[{provide:APPLICATION,useValue:new ScreenplayLedgerApplication(tenantId,options,identities)}]};}}
