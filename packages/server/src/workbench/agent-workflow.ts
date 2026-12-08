import {z} from 'zod';
import {AgentError,AgentRegistry,ToolRegistry,AgentRuntime,AgentRunReportSchema,BudgetSchema,Name,createModelDecisionDriver,createBudgetedAgentWorkflow} from '@camery/agents';
import type {BudgetLedger,ModelDriverOptions,QuestionInbox,ToolContext} from '@camery/agents';
import {stepIdempotencyKey} from '@camery/durable';
import type {DurableStore,Json,TaskKey,Workflow} from '@camery/durable';
import {canonical,digest} from '@camery/methods';
import type {ModelSession} from '@camery/methods';
import {StableId} from '@camery/ir';
import {WorkbenchCandidateSummarySchema} from '@camery/ir/workbench';
import {WorkbenchAgentOriginSchema} from '@camery/ir/workbench-agent-provenance';
import {WorkbenchAgentInstructionSchema,WorkbenchAgentSubmissionSchema,WorkbenchAgentCandidateClaimSchema,WorkbenchAgentStartCommandSchema} from '@camery/ir/workbench-agent-task';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {projectIntentDigest} from '../projects/intent-store.js';
import {WorkbenchAgentApplication,type WorkbenchAgentApplicationOptions} from './agent-application.js';
import {WorkbenchAgentGrantSchema,WORKBENCH_AGENT_BYTES} from './agent-contracts.js';
import {installWorkbenchAgent} from './agent-tools.js';

export const WORKBENCH_AGENT_WORKFLOW='camery.workbench.shot-editor',WORKBENCH_AGENT_WORKFLOW_VERSION=1;
export const WorkbenchAgentTaskCommandSchema=z.strictObject({instruction:WorkbenchAgentInstructionSchema,comment:WorkbenchAgentStartCommandSchema.shape.comment});
export const WorkbenchAgentWorkflowPlanSchema=z.strictObject({grant:WorkbenchAgentGrantSchema,allocationId:Name,taskBudget:BudgetSchema,allocationBudget:BudgetSchema});
export type WorkbenchAgentWorkflowPlan=z.infer<typeof WorkbenchAgentWorkflowPlanSchema>;
const CandidatePointer=z.object({kind:z.literal('workbench_agent_candidate'),candidateId:StableId,applicationId:WorkbenchCandidateSummarySchema.shape.applicationId.unwrap(),author:z.strictObject({kind:z.literal('agent_run'),id:StableId,key:WorkbenchAgentGrantSchema.shape.agentRunKey}),workbenchAgent:WorkbenchAgentOriginSchema,status:WorkbenchCandidateSummarySchema.shape.status,snapshotRevision:z.int().min(1).max(Number.MAX_SAFE_INTEGER),writeVersion:z.int().min(1).max(Number.MAX_SAFE_INTEGER)});
const Unresolved=z.strictObject({kind:z.literal('workbench_agent_submission_unresolved'),applicationId:WorkbenchCandidateSummarySchema.shape.applicationId.unwrap(),humanDecision:z.literal('pending')});
export const WorkbenchAgentRunReceiptSchema=z.strictObject({version:z.literal(1),tenantId:WorkbenchAgentGrantSchema.shape.tenantId,projectId:WorkbenchAgentGrantSchema.shape.projectId,taskId:WorkbenchAgentGrantSchema.shape.taskId,grantDigest:WorkbenchAgentGrantSchema.shape.projectionDigest,allocationId:Name,modelReport:AgentRunReportSchema,submission:WorkbenchAgentSubmissionSchema,candidateClaim:WorkbenchAgentCandidateClaimSchema,decisionAuthority:z.literal('human_candidate_flow'),formalWrite:z.literal('not_performed_by_agent')});
export interface WorkbenchAgentWorkflowOptions{
  tenantId:string;application:Omit<WorkbenchAgentApplicationOptions,'grant'>;ledger:BudgetLedger;
  /** Host-owned original grant and budget; retries must retain them. The task prompt is never a grant. */
  planFor(task:Readonly<TaskKey>):Promise<WorkbenchAgentWorkflowPlan>;
  /** Returns an installed session/configuration, without making a completion call. No default provider or price. */
  modelFor(task:Readonly<TaskKey>,plan:Readonly<WorkbenchAgentWorkflowPlan>):Promise<{session:ModelSession;options:ModelDriverOptions}>;
  questions?:QuestionInbox;
}
function json(input:unknown):Json{return JSON.parse(canonical(input)) as Json;}

/** Shared read-only projection for task completion and later explicit task reads. It never repairs or re-submits the original intent. */
export async function readWorkbenchAgentSubmission(application:WorkbenchAgentApplication,context:Readonly<ToolContext>){
  const raw=await application.inspectOriginalPointer(context),applicationId='workbench-agent-'+application.grantDigest,g=application.grant;
  const unresolved=Unresolved.safeParse(raw);
  if(unresolved.success){if(unresolved.data.applicationId!==applicationId)throw new AgentError('INVALID_JOURNAL_RESULT');return WorkbenchAgentSubmissionSchema.parse({state:'unresolved',applicationId});}
  const actual=captureProjectCommand(CandidatePointer,raw,'workbench agent actual result pointer',WORKBENCH_AGENT_BYTES),origin=actual.workbenchAgent;
  if(actual.applicationId!==applicationId||actual.author.key!==g.agentRunKey||origin.taskId!==g.taskId||origin.agentRunKey!==g.agentRunKey||origin.grantDigest!==application.grantDigest||origin.toolRequestDigest!==projectIntentDigest({operation:'submitCandidate',grantDigest:application.grantDigest}))throw new AgentError('INVALID_JOURNAL_RESULT');
  return captureProjectCommand(WorkbenchAgentSubmissionSchema,{state:'observed',candidateId:actual.candidateId,applicationId:actual.applicationId,author:actual.author,workbenchAgent:origin,statusAtRead:actual.status,snapshotRevisionAtRead:actual.snapshotRevision,writeVersionAtRead:actual.writeVersion},'workbench agent actual submission pointer',8192);
}

/** Uses the existing queue and preserves the caller's original schedule; this is not a second task store. */
export async function enqueueWorkbenchAgentTask(durable:Pick<DurableStore,'enqueue'>,input:{tenantId:string;taskId:string;command:unknown;availableAt:string;maxAttempts?:number}){
  const value=captureProjectCommand(z.strictObject({tenantId:WorkbenchAgentGrantSchema.shape.tenantId,taskId:WorkbenchAgentGrantSchema.shape.taskId,command:WorkbenchAgentTaskCommandSchema,availableAt:z.iso.datetime({precision:3}).refine(value=>Number.isFinite(Date.parse(value))),maxAttempts:z.int().min(1).max(100).default(8)}),input,'workbench agent original enqueue',WORKBENCH_AGENT_BYTES);
  return durable.enqueue({tenantId:value.tenantId,taskId:value.taskId,workflow:WORKBENCH_AGENT_WORKFLOW,version:WORKBENCH_AGENT_WORKFLOW_VERSION,input:json(value.command),availableAt:new Date(value.availableAt),maxAttempts:value.maxAttempts});
}

/** Registration performs no model/tool call. The original DurableWorker owns execution, replay and external-call reconciliation. */
export function createWorkbenchAgentWorkflow(options:WorkbenchAgentWorkflowOptions):Workflow{
  const tenantId=captureProjectCommand(WorkbenchAgentGrantSchema.shape.tenantId,options.tenantId,'workbench agent host tenant',1024);
  return {name:WORKBENCH_AGENT_WORKFLOW,version:WORKBENCH_AGENT_WORKFLOW_VERSION,async run(input,context){
    const command=captureProjectCommand(WorkbenchAgentTaskCommandSchema,input,'workbench agent task instruction',WORKBENCH_AGENT_BYTES),plan=captureProjectCommand(WorkbenchAgentWorkflowPlanSchema,await options.planFor(context.task),'workbench agent host plan',16384),g=plan.grant;
    if(context.task.tenantId!==tenantId||g.tenantId!==tenantId||g.taskId!==context.task.taskId)throw new AgentError('SCOPE_DENIED');
    if(plan.taskBudget.currency!==plan.allocationBudget.currency)throw new AgentError('CURRENCY_MISMATCH');
    if(plan.taskBudget.maxSteps>12||plan.allocationBudget.maxSteps>12||plan.taskBudget.maxSteps>plan.allocationBudget.maxSteps||plan.taskBudget.maxTokens>plan.allocationBudget.maxTokens||plan.taskBudget.maxCostMicros>plan.allocationBudget.maxCostMicros)throw new AgentError('INVALID_BINDING');
    const application=new WorkbenchAgentApplication({...options.application,grant:g});
    const hostContext=(key:string):Readonly<ToolContext>=>Object.freeze({tenantId,projectId:g.projectId,taskId:g.taskId,objectIds:application.resourceIds,idempotencyKey:stepIdempotencyKey(context.task,key),signal:context.signal});
    await application.assertTaskAccess(hostContext('workbench.authority'));
    const agents=new AgentRegistry(),tools=new ToolRegistry(),installed=installWorkbenchAgent({application,agents,tools,maxTokens:plan.taskBudget.maxTokens,maxCostMicros:plan.taskBudget.maxCostMicros,currency:plan.taskBudget.currency});
    const model=await options.modelFor(context.task,plan),driver=createModelDecisionDriver(agents,tools,installed.agent,model.session,model.options);
    if(driver.model?.tenantId!==tenantId)throw new AgentError('MODEL_BINDING');
    // This checkpoint precedes allocation/completion. Changed grants, prompts, model pins or prices cannot reuse a prior task silently.
    await context.step('workbench.host-plan',{kind:'replayable',input:json({command,plan,agent:installed.agent,driver:{identity:driver.identity,digest:driver.digest,evidence:driver.evidence,model:driver.model!,reservation:driver.reservation,currency:driver.currency}})},async()=>null);
    const runtime=new AgentRuntime(agents,tools,driver,undefined,options.questions),budgeted=createBudgetedAgentWorkflow({name:WORKBENCH_AGENT_WORKFLOW,version:WORKBENCH_AGENT_WORKFLOW_VERSION,runtime,agent:installed.agent,ledger:options.ledger,planFor:async()=>({projectId:g.projectId,logicalTaskId:g.taskId,objectIds:[...installed.objectIds],stage:'storyboard',writers:[installed.writer],taskBudget:plan.taskBudget,allocationId:plan.allocationId,allocationBudget:plan.allocationBudget})});
    const modelReport=captureProjectCommand(AgentRunReportSchema,await budgeted.run(json(command),context),'workbench agent runtime report',786432);
    // Model output is evidence of what it said, not proof of a native candidate. Resolve the one original intent independently, including after a blocked finish.
    return context.step('workbench.run-receipt',{kind:'replayable',input:json({grantDigest:application.grantDigest,agent:installed.agent,modelReportDigest:digest(modelReport)})},async()=>{
      const submission=await readWorkbenchAgentSubmission(application,hostContext('workbench.run-receipt'));
      const claimed=(modelReport.output as Record<string,Json>|null)?.['candidateId'],actualId=submission.state==='observed'?submission.candidateId:undefined;
      const candidateClaim=claimed===undefined||claimed===null?'not_claimed':actualId===undefined?'unconfirmed':claimed===actualId?'matched':'mismatched';
      return json(captureProjectCommand(WorkbenchAgentRunReceiptSchema,{version:1,tenantId,projectId:g.projectId,taskId:g.taskId,grantDigest:application.grantDigest,allocationId:plan.allocationId,modelReport,submission,candidateClaim,decisionAuthority:'human_candidate_flow',formalWrite:'not_performed_by_agent'},'workbench agent complete run receipt',983040));
    });
  }};
}
