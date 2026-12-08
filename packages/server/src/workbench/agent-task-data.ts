import {z} from 'zod';
import {AgentError} from '@camery/agents';
import {canonical} from '@camery/methods';
import type {Json,TaskKey,Workflow} from '@camery/durable';
import {WorkbenchAgentStartCommandSchema} from '@camery/ir/workbench-agent-task';
import {captureProjectCommand} from '../projects/project-command-data.js';
import {projectIntentDigest} from '../projects/intent-store.js';
import {WorkbenchAgentWorkflowPlanSchema,createWorkbenchAgentWorkflow,WORKBENCH_AGENT_WORKFLOW,type WorkbenchAgentWorkflowOptions} from './agent-workflow.js';

/** Version 2 persists the host grant/budget in the original durable input; version 1's external-plan contract is unchanged. */
export const WORKBENCH_AGENT_STORED_WORKFLOW_VERSION=2;
export const WorkbenchAgentStoredTaskSchema=z.strictObject({version:z.literal(1),start:WorkbenchAgentStartCommandSchema,plan:WorkbenchAgentWorkflowPlanSchema});
export function workbenchAgentTaskId(scope:{tenantId:string;projectId:string;subjectId:string},applicationId:string){return 'workbench_'+projectIntentDigest({...scope,applicationId});}
export function captureWorkbenchAgentStoredTask(input:unknown,task:Readonly<TaskKey>){
  const value=captureProjectCommand(WorkbenchAgentStoredTaskSchema,input,'workbench agent original stored task',131072),g=value.plan.grant;
  const expected=workbenchAgentTaskId({tenantId:g.tenantId,projectId:g.projectId,subjectId:g.subjectId},value.start.applicationId);
  if(task.tenantId!==g.tenantId||task.taskId!==g.taskId||task.taskId!==expected||canonical({query:g.query,projectionDigest:g.projectionDigest,shots:g.shots})!==canonical({query:value.start.query,projectionDigest:value.start.projectionDigest,shots:value.start.shots}))throw new AgentError('SCOPE_DENIED');
  return value;
}
export function createStoredWorkbenchAgentWorkflow(options:Omit<WorkbenchAgentWorkflowOptions,'planFor'>):Workflow{
  return {name:WORKBENCH_AGENT_WORKFLOW,version:WORKBENCH_AGENT_STORED_WORKFLOW_VERSION,async run(input,context){
    const stored=captureWorkbenchAgentStoredTask(input,context.task),workflow=createWorkbenchAgentWorkflow({...options,planFor:async()=>stored.plan});
    return workflow.run({instruction:stored.start.instruction,...(stored.start.comment?{comment:stored.start.comment}:{})} as Json,context);
  }};
}
