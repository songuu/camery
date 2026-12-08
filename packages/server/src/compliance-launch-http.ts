import {Body,Controller,Get,Inject,Module,Param,Post,Req} from '@nestjs/common';
import type {DynamicModule} from '@nestjs/common';
import {ComplianceLaunchCapabilitiesSchema,ComplianceLaunchSourceResultSchema,ComplianceLaunchCommandSchema,ComplianceLaunchReceiptSchema} from '@camery/ir/compliance-launch';
import {RequireAccess,type AuthRequest} from './policy.js';
import {ComplianceLaunchApplication} from './compliance-launch-application.js';
import type {ComplianceLaunchOptions} from './compliance-launch-options.js';
import {editorialResponse} from './editorial/response.js';
import {captureProjectCommand} from './projects/project-command-data.js';
import {ProjectApplicationError} from './projects/intent-contracts.js';
const APPLICATION=Symbol('camery.compliance.launch');
@Controller('api/v1/projects/:projectId/editorial/compliance-launch')
class ComplianceLaunchController {
  constructor(@Inject(APPLICATION) private readonly application:ComplianceLaunchApplication){}
  @Get('capabilities') @RequireAccess('project:read')
  capabilities(@Req() request:AuthRequest,@Param('projectId') projectId:string){return editorialResponse(ComplianceLaunchCapabilitiesSchema,()=>this.application.capabilities({subject:request.principal,projectId}));}
  @Post('source') @RequireAccess('project:read')
  source(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(ComplianceLaunchSourceResultSchema,()=>this.application.source({subject:request.principal,projectId,command}));}
  @Post('run-record') @RequireAccess('project:read')
  record(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return editorialResponse(ComplianceLaunchReceiptSchema,()=>this.application.record({subject:request.principal,projectId,command}));}
  @Post('runs') @RequireAccess('candidate:write')
  start(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){return editorialResponse(ComplianceLaunchReceiptSchema,()=>{const command=captureProjectCommand(ComplianceLaunchCommandSchema,input,'compliance launch HTTP command',32768),count=request.raw.rawHeaders.filter((name,index)=>index%2===0&&name.toLowerCase()==='idempotency-key').length,key=request.headers['idempotency-key'];if(count!==1||typeof key!=='string'||key!==command.runId)throw new ProjectApplicationError('INVALID_INPUT','compliance launch idempotency key');return this.application.start({subject:request.principal,projectId,command});});}
}
@Module({})
export class ComplianceLaunchModule {static register(tenantId:string,options?:ComplianceLaunchOptions):DynamicModule {if(options&&options.tenantId!==tenantId)throw new Error('Compliance launch tenant mismatch');return {module:ComplianceLaunchModule,controllers:[ComplianceLaunchController],providers:[{provide:APPLICATION,useValue:new ComplianceLaunchApplication(tenantId,options)}]};}}
