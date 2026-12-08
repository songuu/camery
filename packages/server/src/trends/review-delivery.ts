import {z} from 'zod';
import {Allocation} from '@camery/agents';
import type {DurableStore} from '@camery/durable';
import {TrendReviewDeliverySchema} from '@camery/ir/trend-review-delivery';
import type {TrendReviewDelivery} from '@camery/ir/trend-review-delivery';
import {TrendReviewRunReceiptSchema,TrendReviewTaskSchema} from '@camery/ir/trend-review-task';
import type {TrendReviewArchive,TrendReviewScope} from './review-archive.js';
import {exportTrendReview} from './review-export.js';
import {TrendsError} from './contracts.js';
import {trendDigest,trendSnapshot} from './data.js';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';

const Scope=z.strictObject({tenantId:TrendReviewRunReceiptSchema.shape.tenantId,projectId:TrendReviewRunReceiptSchema.shape.projectId,taskId:TrendReviewRunReceiptSchema.shape.taskId,subjectId:TrendReviewRunReceiptSchema.shape.subjectId});
async function readSource<T>(operation:string,read:()=>Promise<T>):Promise<T>{try{return await read();}catch(error){if(error instanceof TrendsError)throw error;throw new TrendsError('STORAGE_FAILED',operation);}}
/** Host-only file payload from real terminal task and allocation journal. No synthetic terminal status or caller-supplied receipt. */
export async function exportTrendReviewRun(options:{journal:Pick<DurableStore,'get'|'steps'>;archive:Pick<TrendReviewArchive,'read'>},input:TrendReviewScope):Promise<TrendReviewDelivery>{
  const parsedScope=Scope.safeParse(trendSnapshot(input));if(!parsedScope.success)throw new TrendsError('INVALID_INPUT','trend run delivery scope');const scope=parsedScope.data;
  const task=await readSource('read trend run task',()=>options.journal.get({tenantId:scope.tenantId,taskId:scope.taskId}));if(!task)throw new TrendsError('NOT_FOUND','trend run task');
  if(task.tenantId!==scope.tenantId||task.taskId!==scope.taskId)throw new TrendsError('STORAGE_FAILED','trend run task binding');
  if(task.status!=='succeeded')throw new TrendsError('RUN_NOT_COMPLETE','trend run delivery requires terminal output');
  const request=TrendReviewTaskSchema.safeParse(trendSnapshot(task.input)),receipt=TrendReviewRunReceiptSchema.safeParse(trendSnapshot(task.output));
  if(!request.success||!receipt.success||task.version!==1||task.workflow!==`camery.trends.review.${receipt.data.role}`||request.data.role!==receipt.data.role||request.data.projectId!==scope.projectId||receipt.data.projectId!==scope.projectId||receipt.data.tenantId!==scope.tenantId||receipt.data.taskId!==scope.taskId||receipt.data.subjectId!==scope.subjectId)throw new TrendsError('STORAGE_FAILED','trend terminal run binding');
  const steps=await readSource('read trend run allocation journal',()=>options.journal.steps({tenantId:scope.tenantId,taskId:scope.taskId})),allocationStep=steps.find(step=>step.key==='budget.allocate');
  if(!allocationStep||allocationStep.kind!=='replayable'||allocationStep.status!=='completed')throw new TrendsError('STORAGE_FAILED','trend run allocation journal');
  const allocation=Allocation.safeParse(trendSnapshot(allocationStep.output));
  if(!allocation.success||allocation.data.state!=='held'||allocation.data.tenantId!==scope.tenantId||allocation.data.projectId!==scope.projectId||allocation.data.taskId!==scope.taskId||trendDigest(allocation.data.agent)!==trendDigest(receipt.data.agent.pin))throw new TrendsError('STORAGE_FAILED','trend run allocation binding');
  const archive=await readSource('read trend run report archive',()=>exportTrendReview(options.archive,scope,receipt.data.report.reportId));
  let payload:unknown;try{payload=snapshotJson({schema:'camery.trend-review-delivery/v1',task:{tenantId:scope.tenantId,taskId:scope.taskId,workflow:task.workflow,version:task.version,status:task.status,attempts:task.attempts,fence:task.fence,taskCommandDigest:trendDigest(request.data),runReceiptDigest:trendDigest(receipt.data),allocationDigest:trendDigest(allocation.data),budget:{allocationId:allocation.data.allocationId,currency:allocation.data.budget.currency,stateAtAllocation:'held',allocated:{maxSteps:allocation.data.budget.maxSteps,maxTokens:allocation.data.budget.maxTokens,maxCostMicros:allocation.data.budget.maxCostMicros}}},request:request.data,receipt:receipt.data,archive},67_239_936,100_000);}catch(error){throw new TrendsError(error instanceof JsonBoundaryError&&error.code==='INPUT_LIMIT'?'SOURCE_LIMIT':'STORAGE_FAILED','trend run delivery data');}
  const delivered=TrendReviewDeliverySchema.safeParse(payload);if(!delivered.success)throw new TrendsError('STORAGE_FAILED','trend run delivery archive receipt');return delivered.data;
}
