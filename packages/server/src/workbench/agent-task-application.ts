import {z} from 'zod';
import {authorize,parseIdentity,permissionsFor,type SessionIdentity} from '@camery/access';
import {stepIdempotencyKey} from '@camery/durable';
import type {DurableStore,Task,TaskKey} from '@camery/durable';
import {canonical} from '@camery/methods';
import {WorkbenchAgentStartCommandSchema,WorkbenchAgentTaskAddressSchema,WorkbenchAgentTaskCapabilitiesSchema,WorkbenchAgentTaskReceiptSchema,WORKBENCH_AGENT_TASK_BYTES} from '@camery/ir/workbench-agent-task';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {projectIntentDigest} from '../projects/intent-store.js';
import {ProjectApplicationError} from '../projects/intent-contracts.js';
import {WorkbenchAgentGrantSchema} from './agent-contracts.js';
import {WorkbenchAgentApplication,type WorkbenchAgentApplicationOptions} from './agent-application.js';
import {WorkbenchAgentRunReceiptSchema,WorkbenchAgentWorkflowPlanSchema,WORKBENCH_AGENT_WORKFLOW,readWorkbenchAgentSubmission,type WorkbenchAgentWorkflowPlan} from './agent-workflow.js';
import {WorkbenchAgentStoredTaskSchema,WORKBENCH_AGENT_STORED_WORKFLOW_VERSION,captureWorkbenchAgentStoredTask,workbenchAgentTaskId} from './agent-task-data.js';

type Context={subject:SessionIdentity;projectId:string};
type BudgetPlan=Omit<WorkbenchAgentWorkflowPlan,'grant'>;
export interface WorkbenchAgentTaskOptions{
  tenantId:string;application:Omit<WorkbenchAgentApplicationOptions,'grant'>;durable:Pick<DurableStore,'get'|'enqueue'>;
  /** Resolve a pre-registered agent_run identity. This runtime never provisions an actor or falls back to the human author. */
  agentRunKeyFor(task:Readonly<TaskKey>):Promise<string>;
  /** Declares an installed allocation policy only. The original workflow owns the actual ledger mutation. */
  budgetFor(task:Readonly<TaskKey>,scope:Readonly<{projectId:string;subjectId:string}>):Promise<BudgetPlan>;
  maxAttempts?:number;
}
const BudgetPlanSchema=WorkbenchAgentWorkflowPlanSchema.omit({grant:true});
const ModelText=z.strictObject({summary:z.string().min(1).max(4000),limitations:z.string().min(1).max(2000),candidateId:z.string().max(26).nullable(),humanDecision:z.literal('pending')});

/** Human task launch/read boundary. The only persistent registration is the original durable task input. */
export class WorkbenchAgentTaskApplication{
  private readonly tenantId:string;private readonly maxAttempts:number;
  constructor(tenantId:string,private readonly options?:WorkbenchAgentTaskOptions){
    this.tenantId=captureProjectCommand(WorkbenchAgentGrantSchema.shape.tenantId,tenantId,'workbench agent task tenant',1024);
    if(options&&options.tenantId!==this.tenantId)throw new ProjectApplicationError('INVALID_INPUT','workbench agent host tenant');
    this.maxAttempts=captureProjectCommand(z.int().min(1).max(100),options?.maxAttempts??8,'workbench agent task attempts',1024);
  }
  private context(input:Context,write=false){
    const subject=parseIdentity(input.subject),projectId=captureProjectCommand(WorkbenchAgentGrantSchema.shape.projectId,input.projectId,'workbench agent task project',1024);
    authorize(subject,this.tenantId,projectId,'project:read');if(write){authorize(subject,this.tenantId,projectId,'task:run');authorize(subject,this.tenantId,projectId,'candidate:write');}
    return {subject,projectId,scope:{tenantId:this.tenantId,projectId,subjectId:subject.userId}};
  }
  private configured(){if(!this.options)throw new ProjectApplicationError('SOURCE_POLICY_MISSING','workbench agent task host unavailable');return this.options;}
  capabilities(input:Context){const context=this.context(input),permissions=permissionsFor(context.subject,this.tenantId,context.projectId);return WorkbenchAgentTaskCapabilitiesSchema.parse({version:1,projectKey:context.projectId,enabled:!!this.options,canStart:!!this.options&&permissions.includes('task:run')&&permissions.includes('candidate:write'),maxShots:8,formalDecision:'human_candidate_flow'});}
  private key(context:ReturnType<WorkbenchAgentTaskApplication['context']>,applicationId:string){return {tenantId:this.tenantId,taskId:workbenchAgentTaskId(context.scope,applicationId)};}
  private original(context:ReturnType<WorkbenchAgentTaskApplication['context']>,job:Task,applicationId:string){
    const key=this.key(context,applicationId);
    if(job.tenantId!==key.tenantId||job.taskId!==key.taskId||job.workflow!==WORKBENCH_AGENT_WORKFLOW||job.version!==WORKBENCH_AGENT_STORED_WORKFLOW_VERSION)throw new ProjectApplicationError('CONFLICT','workbench agent original task identity');
    const stored=captureWorkbenchAgentStoredTask(job.input,key),g=stored.plan.grant;
    if(g.projectId!==context.projectId||g.subjectId!==context.subject.userId||stored.start.applicationId!==applicationId)throw new ProjectApplicationError('CONFLICT','workbench agent original initiating subject');return stored;
  }
  private producer(grant:WorkbenchAgentWorkflowPlan['grant'],subject:SessionIdentity){return new WorkbenchAgentApplication({...this.configured().application,grant,resolveSubject:async()=>subject});}
  private toolContext(grant:WorkbenchAgentWorkflowPlan['grant'],application:WorkbenchAgentApplication,key:string){return {tenantId:this.tenantId,projectId:grant.projectId,taskId:grant.taskId,objectIds:application.resourceIds,idempotencyKey:stepIdempotencyKey({tenantId:this.tenantId,taskId:grant.taskId},key),signal:new AbortController().signal};}
  private async receipt(context:ReturnType<WorkbenchAgentTaskApplication['context']>,job:Task,applicationId:string){
    const stored=this.original(context,job,applicationId),g=stored.plan.grant,application=this.producer(g,context.subject);
    const submission=await readWorkbenchAgentSubmission(application,this.toolContext(g,application,'workbench.task-read'));
    let report:null|{state:'candidate'|'blocked';reason:string|null;summary:string|null;limitations:string|null;candidateClaim:'not_claimed'|'matched'|'unconfirmed'|'mismatched'}=null;
    if(job.status==='succeeded'){
      const saved=captureProjectCommand(WorkbenchAgentRunReceiptSchema,job.output,'workbench agent original completed report',983040);
      if(saved.tenantId!==this.tenantId||saved.projectId!==g.projectId||saved.taskId!==g.taskId||saved.grantDigest!==application.grantDigest||saved.allocationId!==stored.plan.allocationId)throw new ProjectApplicationError('STORAGE_FAILED','workbench agent completed report binding');
      const text=saved.modelReport.state==='candidate'?captureProjectCommand(ModelText,saved.modelReport.output,'workbench agent untrusted summary',32768):null;
      report={state:saved.modelReport.state,reason:saved.modelReport.reason,summary:text?.summary??null,limitations:text?.limitations??null,candidateClaim:saved.candidateClaim};
    }
    return captureProjectCommand(WorkbenchAgentTaskReceiptSchema,{version:1,projectKey:context.projectId,subjectId:context.subject.userId,taskId:g.taskId,command:stored.start,commandDigest:projectIntentDigest(stored.start),grantDigest:application.grantDigest,task:{status:job.status,attempts:job.attempts,availableAt:job.availableAt?.toISOString()??null},report,submission,observation:'snapshot_at_read',formalDecision:'human_candidate_flow'},'workbench agent original task receipt',131072);
  }
  async read(input:Context&{command:unknown}){
    const context=this.context(input),query=captureProjectCommand(WorkbenchAgentTaskAddressSchema,input.command,'workbench agent task address',1024),job=await this.configured().durable.get(this.key(context,query.applicationId));
    if(!job)throw new ProjectApplicationError('NOT_FOUND','workbench agent original task');return this.receipt(context,job,query.applicationId);
  }
  async start(input:Context&{command:unknown}){
    const context=this.context(input,true),command=captureProjectCommand(WorkbenchAgentStartCommandSchema,input.command,'workbench agent original start',WORKBENCH_AGENT_TASK_BYTES),options=this.configured(),key=this.key(context,command.applicationId);
    const same=(job:Task)=>{const original=this.original(context,job,command.applicationId);if(canonical(original.start)!==canonical(command))throw new ProjectApplicationError('CONFLICT','workbench agent original start parameters');return this.receipt(context,job,command.applicationId);};
    const existing=await options.durable.get(key);if(existing)return same(existing);
    let job:Task;
    try{
      const budget=captureProjectCommand(BudgetPlanSchema,await options.budgetFor(key,{projectId:context.projectId,subjectId:context.subject.userId}),'workbench agent installed budget',8192),agentRunKey=captureProjectCommand(WorkbenchAgentGrantSchema.shape.agentRunKey,await options.agentRunKeyFor(key),'workbench agent installed author',1024);
      const plan=captureProjectCommand(WorkbenchAgentWorkflowPlanSchema,{...budget,grant:{...context.scope,taskId:key.taskId,agentRunKey,query:command.query,projectionDigest:command.projectionDigest,shots:command.shots}},'workbench agent original launch plan',16384),application=this.producer(plan.grant,context.subject);
      // Read the exact native baseline before enqueueing; no model session, budget allocation or repair is performed here.
      await application.assertTaskAccess(this.toolContext(plan.grant,application,'workbench.launch-authority'));
      await application.read(this.toolContext(plan.grant,application,'workbench.launch-source'));
      const stored=captureProjectCommand(WorkbenchAgentStoredTaskSchema,{version:1,start:command,plan},'workbench agent durable launch input',131072);
      job=await options.durable.enqueue({...key,workflow:WORKBENCH_AGENT_WORKFLOW,version:WORKBENCH_AGENT_STORED_WORKFLOW_VERSION,input:JSON.parse(canonical(stored)),maxAttempts:this.maxAttempts,availableAt:new Date(command.availableAt)});
    }
    catch(problem){const winner=await options.durable.get(key);if(winner)return same(winner);throw problem;}
    return same(job);
  }
}
