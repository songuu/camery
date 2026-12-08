import {DurableError,stepIdempotencyKey,type DurableStore,type Json} from '@camery/durable';
import {WorkbenchDraftKeySchema} from '@camery/ir/workbench-author-types';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {generationCapture,generationDigest,GenerationError} from './generation-data.js';
import {generationTaskInput,type GenerationScope} from './generation-store.js';
import {PostgresGenerationExecutionStore,GENERATION_SUBMISSION_RECEIPT_KEY} from './generation-execution-store.js';
import {GenerationWorkflowLimitsSchema} from './generation-workflow.js';
import type {Step} from '@camery/durable';
import type {PoolClient} from 'pg';
import type {GenerationJob} from '@camery/ir/integration-generation';
import {readGenerationSubmissionEventInTransaction} from './generation-execution-store.js';

/** Read-only eligibility shares the exact cached configuration/admission/submission proof with recovery. */
export async function generationRecoveryProof(client:Pick<PoolClient,'query'>,job:GenerationJob){
  const receipt=await readGenerationSubmissionEventInTransaction(client,job);if(!receipt||receipt.state==='sending'||receipt.state==='unknown'&&receipt.remoteId===null)return null;
  const rows=await client.query<{step_key:string;position:number;kind:Step['kind'];input:Step['input'];fingerprint:string;idempotency_key:string;status:Step['status'];output:Step['output']}>('SELECT step_key,position,kind,input,fingerprint,idempotency_key,status,output FROM camery_durable.steps WHERE tenant_id=$1 AND task_id=$2 AND position<=241 ORDER BY position LIMIT 243',[job.scope.tenantId,job.plannedTaskId]);
  try{const steps=rows.rows.map(row=>({key:row.step_key,position:row.position,kind:row.kind,input:row.input,fingerprint:row.fingerprint,idempotencyKey:row.idempotency_key,status:row.status,output:row.output,error:null,dueAt:null})),step=recordedSubmissionProof(job,steps);if(step.status==='completed'&&!jsonEqual(step.output,receipt))return null;return {receipt,step};}catch(problem){if(problem instanceof GenerationError&&problem.code==='CONFLICT')return null;throw problem;}
}

function recordedSubmissionProof(job:GenerationJob,steps:Step[]){
  const key={tenantId:job.scope.tenantId,taskId:job.plannedTaskId},input=generationTaskInput(job);
  const configuration=steps.find(value=>value.key==='generation.configuration'),step=steps.find(value=>value.key==='generation.submit'),fingerprint=generationDigest({kind:'external',input},16384);
  if(!configuration||configuration.kind!=='replayable'||configuration.position!==0||configuration.status!=='completed'||!jsonEqual(configuration.input,job.workflow)||configuration.fingerprint!==generationDigest({kind:'replayable',input:job.workflow},4096)||configuration.idempotencyKey!==stepIdempotencyKey(key,'generation.configuration')||!GenerationWorkflowLimitsSchema.safeParse(configuration.output).success)throw new GenerationError('CONFLICT','original recovery workflow configuration');
  if(!step||step.kind!=='external'||step.position<1||step.position>241||step.fingerprint!==fingerprint||step.idempotencyKey!==stepIdempotencyKey(key,'generation.submit')||!jsonEqual(step.input,input))throw new GenerationError('CONFLICT','original recovery external step binding');
  const admission=steps.filter(value=>value.position>0&&value.position<step.position).sort((left,right)=>left.position-right.position);if(admission.length!==step.position-1||admission.some((value,index)=>value.position!==index+1||value.status!=='completed'||!(value.kind==='replayable'&&/^generation\.capacity\.(?:0|[1-9][0-9]{0,2})$(?![\s\S])/.test(value.key)||value.kind==='timer'&&/^generation\.capacity\.wait\.(?:0|[1-9][0-9]{0,2})$(?![\s\S])/.test(value.key))||value.fingerprint!==generationDigest({kind:value.kind,input:value.input},16384)||value.idempotencyKey!==stepIdempotencyKey(key,value.key)))throw new GenerationError('CONFLICT','original recovery resource admission steps');
  return step;
}

/** Trusted-host recovery from an already persisted original receipt. No provider call, retry resolution or replacement task. */
export async function recoverRecordedGenerationSubmission(store:PostgresGenerationExecutionStore,durable:Pick<DurableStore,'get'|'steps'|'reconcile'>,scope:GenerationScope,generationId:string,actorInput:string){
  const actorId=generationCapture(WorkbenchDraftKeySchema,actorInput,256),frame=await store.load(scope,generationId),job=frame.job,key={tenantId:job.scope.tenantId,taskId:job.plannedTaskId},input=generationTaskInput(job),task=await durable.get(key);
  if(!task||job.boundTaskId!==key.taskId||task.tenantId!==key.tenantId||task.taskId!==key.taskId||task.workflow!==job.workflow.name||task.version!==job.workflow.version||task.maxAttempts!==job.workflow.maxAttempts||!jsonEqual(task.input,input))throw new GenerationError('CONFLICT','original recovery task binding');
  const receipt=await store.readEvent(job.scope,job.generationId,GENERATION_SUBMISSION_RECEIPT_KEY);if(!receipt||receipt.state==='sending'||receipt.state==='unknown'&&receipt.remoteId===null)throw new GenerationError('CONFLICT','no proven original submission receipt for recovery');
  const step=recordedSubmissionProof(job,await durable.steps(key));
  if(step.status==='completed'){if(!jsonEqual(step.output,receipt))throw new GenerationError('CONFLICT','completed original submission receipt differs');return {state:'already_recorded' as const,taskId:key.taskId,generationId:job.generationId};}
  if(task.status!=='reconciling'||step.status!=='unknown')throw new GenerationError('CONFLICT','recovery requires the original uncertain submission step');
  try{await durable.reconcile({...key,stepKey:'generation.submit',actorId,resolution:{kind:'completed',output:JSON.parse(JSON.stringify(receipt)) as Json}});}catch(problem){if(problem instanceof DurableError)throw new GenerationError('CONFLICT','original durable submission recovery '+problem.code);throw new GenerationError('STORAGE_FAILED','original durable submission recovery');}
  return {state:'recorded' as const,taskId:key.taskId,generationId:job.generationId};
}
