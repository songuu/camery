import {WorkbenchAgentTaskReceiptSchema,WorkbenchAgentStartCommandSchema,type WorkbenchAgentStartCommand} from '@camery/ir/workbench-agent-task';
import {snapshotJson} from '@camery/methods/json';
import {screenplayPreparationHash} from '../../screenplay-prepare-pending.js';

/** Binds an actual task read to its original initiating scope. Model summaries remain untrusted explanatory text. */
export async function captureWorkbenchAgentTaskReceipt(input:unknown,identity:{tenantId:string;userId:string},projectId:string,applicationId:string,original?:WorkbenchAgentStartCommand){
  const value=WorkbenchAgentTaskReceiptSchema.parse(snapshotJson(input,131072,65536));
  if(value.projectKey!==projectId||value.subjectId!==identity.userId||value.command.applicationId!==applicationId)throw new Error('WORKBENCH_AGENT_RECEIPT_SCOPE');
  const [commandDigest,taskDigest]=await Promise.all([screenplayPreparationHash(value.command),screenplayPreparationHash({tenantId:identity.tenantId,projectId,subjectId:identity.userId,applicationId})]);
  if(commandDigest!==value.commandDigest||value.taskId!=='workbench_'+taskDigest||original&&await screenplayPreparationHash(WorkbenchAgentStartCommandSchema.parse(original))!==commandDigest)throw new Error('WORKBENCH_AGENT_RECEIPT_ORIGINAL');
  const submission=value.submission;
  if(submission.applicationId!=='workbench-agent-'+value.grantDigest)throw new Error('WORKBENCH_AGENT_RECEIPT_ADDRESS');
  if(submission.state==='observed'){
    const origin=submission.workbenchAgent;
    if(origin.taskId!==value.taskId||origin.grantDigest!==value.grantDigest||origin.agentRunKey!==submission.author.key||origin.toolRequestDigest!==await screenplayPreparationHash({operation:'submitCandidate',grantDigest:value.grantDigest}))throw new Error('WORKBENCH_AGENT_RECEIPT_PROVENANCE');
  }
  return value;
}
