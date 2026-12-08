import {DurableWorker} from '@camery/durable';
import type {DurableStore,WorkerOptions} from '@camery/durable';
import type {WorkbenchAgentWorkflowOptions} from './agent-workflow.js';
import {createStoredWorkbenchAgentWorkflow} from './agent-task-data.js';
import {WorkbenchAgentTaskApplication,type WorkbenchAgentTaskOptions} from './agent-task-application.js';

export type WorkbenchAgentHostOptions=WorkbenchAgentTaskOptions&Omit<WorkbenchAgentWorkflowOptions,'planFor'>&{durable:DurableStore;workerOptions?:WorkerOptions};
/** Actual workflow registration with borrowed stores/sessions. No polling, provisioning, migration or model call happens at construction. */
export function createWorkbenchAgentHost(options:WorkbenchAgentHostOptions){
  const application=new WorkbenchAgentTaskApplication(options.tenantId,options),workflow=createStoredWorkbenchAgentWorkflow(options),worker=new DurableWorker(options.durable,options.workerOptions);
  worker.register(workflow);
  return Object.freeze({application,workflow,worker,httpOptions:options as WorkbenchAgentTaskOptions});
}
