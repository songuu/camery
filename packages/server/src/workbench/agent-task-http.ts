import {Body,Controller,Get,Inject,Module,Param,Post,Req,type DynamicModule} from '@nestjs/common';
import {AccessError} from '@camery/access';
import {AgentError} from '@camery/agents';
import {DurableError} from '@camery/durable';
import type {z} from 'zod';
import {WorkbenchAgentStartCommandSchema,WorkbenchAgentTaskCapabilitiesSchema,WorkbenchAgentTaskReceiptSchema,WORKBENCH_AGENT_TASK_BYTES} from '@camery/ir/workbench-agent-task';
import {RequireAccess,type AuthRequest} from '../policy.js';
import {ProjectIdentityError} from '../projects/contracts.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {WorkbenchAgentTaskApplication,type WorkbenchAgentTaskOptions} from './agent-task-application.js';

const APPLICATION=Symbol('camery.workbench-agent-tasks');
async function response<S extends z.ZodType>(schema:S,read:()=>unknown){
  try{return captureProjectCommand(schema,await read(),'workbench agent HTTP response',131072);}catch(problem){
    if(problem instanceof AccessError||problem instanceof ProjectApplicationError||problem instanceof ProjectIdentityError)throw problem;
    if(problem instanceof AgentError)throw problem.code==='SCOPE_DENIED'||problem.code==='OBJECT_SCOPE_DENIED'?new AccessError('FORBIDDEN'):new ProjectApplicationError('STORAGE_FAILED','workbench agent task repository');
    if(problem instanceof DurableError)throw new ProjectApplicationError(problem.code==='TASK_CONFLICT'?'CONFLICT':'STORAGE_FAILED','workbench agent original task repository');throw new ProjectApplicationError('STORAGE_FAILED','workbench agent HTTP operation');
  }
}
@Controller('api/v1/projects/:projectId/workbench/agent-tasks')
class WorkbenchAgentTaskController{
  constructor(@Inject(APPLICATION) private readonly application:WorkbenchAgentTaskApplication){}
  @Get('capabilities') @RequireAccess('project:read')
  capabilities(@Req() request:AuthRequest,@Param('projectId') projectId:string){return response(WorkbenchAgentTaskCapabilitiesSchema,()=>this.application.capabilities({subject:request.principal,projectId}));}
  @Post('read') @RequireAccess('project:read')
  read(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() command:unknown){return response(WorkbenchAgentTaskReceiptSchema,()=>this.application.read({subject:request.principal,projectId,command}));}
  @Post() @RequireAccess('task:run')
  start(@Req() request:AuthRequest,@Param('projectId') projectId:string,@Body() input:unknown){return response(WorkbenchAgentTaskReceiptSchema,()=>{
    const command=captureProjectCommand(WorkbenchAgentStartCommandSchema,input,'workbench agent original HTTP start',WORKBENCH_AGENT_TASK_BYTES),count=request.raw.rawHeaders.filter((name,index)=>index%2===0&&name.toLowerCase()==='idempotency-key').length,key=request.headers['idempotency-key'];
    if(count!==1||typeof key!=='string'||key!==command.applicationId)throw new ProjectApplicationError('INVALID_INPUT','workbench agent original idempotency key');
    return this.application.start({subject:request.principal,projectId,command});
  });}
}
@Module({})
export class WorkbenchAgentTaskModule{static register(tenantId:string,options?:WorkbenchAgentTaskOptions):DynamicModule{return {module:WorkbenchAgentTaskModule,controllers:[WorkbenchAgentTaskController],providers:[{provide:APPLICATION,useValue:new WorkbenchAgentTaskApplication(tenantId,options)}]};}}
