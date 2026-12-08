import {GenerationTaskPageSchema,GenerationTaskSnapshotSchema,GENERATION_TASK_PAGE_BYTES,GENERATION_TASK_SNAPSHOT_BYTES,type GenerationTaskPage,type GenerationTaskSnapshot,GenerationTaskListSchema} from '@camery/ir/generation-tasks';
import type {GenerationJob} from '@camery/ir/integration-generation';
import type {z} from 'zod';
import {snapshotJson} from '@camery/methods/json';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {screenplayPreparationHash,freezeScreenplayPreparation} from '../../screenplay-prepare-pending.js';
import {ApiError} from '../../api.js';
import {projectGenerationCancellation} from '@camery/ir/generation-cancellation';
import {checkGenerationCancellationView} from '../tasks/cancellation-data.js';
import {checkGenerationResourceEvidence,assertResourceEvidenceContinues} from '../tasks/resource-evidence-data.js';

export async function checkGenerationTaskPage(input:unknown,scope:GenerationJob['scope'],query:z.infer<typeof GenerationTaskListSchema>):Promise<GenerationTaskPage>{
  try{const page=GenerationTaskPageSchema.parse(snapshotJson(input,GENERATION_TASK_PAGE_BYTES,131072));if(!jsonEqual(page.scope,scope)||page.queryDigest!==await screenplayPreparationHash({scope,query})||query.cursor&&page.ceiling!==query.cursor.ceiling||!query.cursor&&page.ceiling!==(page.items[0]?.generationId??null))throw new Error();
    let prior=query.cursor?.after??null;for(const item of page.items){if(!jsonEqual(item.scope,scope)||!page.ceiling||item.generationId>page.ceiling||prior&&item.generationId>=prior||item.boundTaskId!==null&&item.boundTaskId!==item.plannedTaskId)throw new Error();prior=item.generationId;}
    if(page.next){const {digest,...body}=page.next;if(page.items.length!==20||!jsonEqual(page.next.scope,scope)||page.next.ceiling!==page.ceiling||page.next.after!==page.items.at(-1)?.generationId||digest!==await screenplayPreparationHash(body))throw new Error();}freezeScreenplayPreparation(page);return page;
  }catch{throw new ApiError('BAD_RESPONSE');}
}
export async function checkGenerationTaskSnapshot(input:unknown):Promise<GenerationTaskSnapshot>{
  try{const value=GenerationTaskSnapshotSchema.parse(snapshotJson(input,GENERATION_TASK_SNAPSHOT_BYTES,131072)),{digest,...body}=value,{job,preparation,progress,archive,budget}=value;
    if(digest!==await screenplayPreparationHash(body)||!jsonEqual(value.scope,job.scope)||!jsonEqual(value.scope,preparation.scope)||preparation.preparationId!==job.preparationId||preparation.requestDigest!==job.requestDigest||job.boundTaskId!==null&&job.boundTaskId!==job.plannedTaskId)throw new Error();
    if(preparation.commandDigest!==await screenplayPreparationHash({scope:value.scope,command:preparation.command})||Date.parse(preparation.expiresAt)<=Date.parse(preparation.createdAt))throw new Error();
    if(progress&&(!jsonEqual(progress.scope,value.scope)||progress.generationId!==job.generationId||progress.operationId!==job.operationId||progress.preparationId!==job.preparationId||progress.requestDigest!==job.requestDigest||progress.taskId!==job.plannedTaskId))throw new Error();
    if(archive.matched>archive.archived||archive.manifestDigest===null&&(archive.expected!==null||archive.archived!==0||archive.complete)||archive.manifestDigest!==null&&archive.expected===null||archive.expected!==null&&archive.archived>archive.expected||archive.complete&&(archive.archived!==archive.expected||archive.errorCode!==null||archive.retryAfter!==null))throw new Error();
    if(budget.state==='not_recorded'){if(job.budget)throw new Error();}else if(!job.budget||!value.worker||budget.allocationId!==job.budget.allocationId||budget.currency!==job.budget.currency||budget.reservedMicros!==job.budget.reservedMicros)throw new Error();
    if(value.cancellation){await checkGenerationCancellationView(value.cancellation,value.scope,job.generationId);if(!jsonEqual(value.cancellation,projectGenerationCancellation(value.cancellation.record,progress))||value.cancellation.record&&(value.cancellation.record.command.operationId!==job.operationId||value.cancellation.record.command.requestDigest!==job.requestDigest))throw new Error();}
    await checkGenerationResourceEvidence(value);freezeScreenplayPreparation(value);return value;
  }catch{throw new ApiError('BAD_RESPONSE');}
}
export function assertTaskSnapshotContinues(old:GenerationTaskSnapshot,next:GenerationTaskSnapshot){
  assertResourceEvidenceContinues(old,next);
  const {boundTaskId:_oldBinding,...oldJob}=old.job,{boundTaskId:_newBinding,...newJob}=next.job;
  if(old.cancellation?.record&&!jsonEqual(old.cancellation.record,next.cancellation?.record))throw new ApiError('BAD_RESPONSE');
  if(!jsonEqual(oldJob,newJob)||!jsonEqual(old.preparation,next.preparation)||old.submitKey!==next.submitKey||old.worker&&(!next.worker||next.worker.attempts<old.worker.attempts||next.worker.fence<old.worker.fence)||next.archive.matched<old.archive.matched)throw new ApiError('BAD_RESPONSE');
  if(!jsonEqual(old.scope,next.scope)||old.job.generationId!==next.job.generationId||old.job.operationId!==next.job.operationId||old.job.requestDigest!==next.job.requestDigest||old.job.plannedTaskId!==next.job.plannedTaskId||old.job.boundTaskId!==null&&old.job.boundTaskId!==next.job.boundTaskId||old.progress&&(!next.progress||BigInt(next.progress.revision)<BigInt(old.progress.revision)||next.progress.revision===old.progress.revision&&!jsonEqual(old.progress,next.progress))||old.archive.manifestDigest!==null&&old.archive.manifestDigest!==next.archive.manifestDigest||next.archive.archived<old.archive.archived||old.archive.complete&&!next.archive.complete||old.budget.state==='settled'&&!jsonEqual(old.budget,next.budget))throw new ApiError('BAD_RESPONSE');
}
export async function readGenerationTaskFile(file:File){if(file.size>GENERATION_TASK_SNAPSHOT_BYTES)throw new ApiError('INPUT_LIMIT');const bytes=new Uint8Array(await file.arrayBuffer());if(bytes.byteLength>GENERATION_TASK_SNAPSHOT_BYTES)throw new ApiError('INPUT_LIMIT');let value:unknown;try{value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw new ApiError('INVALID_REQUEST');}return checkGenerationTaskSnapshot(value);}
export function exportGenerationTaskFile(value:GenerationTaskSnapshot){const url=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json;charset=utf-8'}));try{const anchor=document.createElement('a');anchor.href=url;anchor.download='generation-observation-'+value.job.generationId+'.json';anchor.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}
