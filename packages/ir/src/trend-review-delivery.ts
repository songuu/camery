import {z} from 'zod';
import {TrendReviewExportSchema} from './trend-review-files';
import {TrendReviewRunReceiptSchema,TrendReviewTaskSchema} from './trend-review-task';

const hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),positive=z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
/** File delivery binds the actual terminal workflow, its business receipt and the exact archived rule report. */
export const TrendReviewDeliverySchema=z.strictObject({
  schema:z.literal('camery.trend-review-delivery/v1'),
  task:z.strictObject({tenantId:TrendReviewRunReceiptSchema.shape.tenantId,taskId:TrendReviewRunReceiptSchema.shape.taskId,workflow:z.enum(['camery.trends.review.development','camery.trends.review.screening']),version:z.literal(1),status:z.literal('succeeded'),attempts:positive,fence:positive,taskCommandDigest:hash,runReceiptDigest:hash,allocationDigest:hash,budget:z.strictObject({allocationId:TrendReviewRunReceiptSchema.shape.taskId,currency:z.string().regex(/^[A-Z]{3}$(?![\s\S])/),stateAtAllocation:z.literal('held'),allocated:z.strictObject({maxSteps:positive.max(8),maxTokens:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),maxCostMicros:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)})})}),
  request:TrendReviewTaskSchema,receipt:TrendReviewRunReceiptSchema,archive:TrendReviewExportSchema,
}).superRefine((value,context)=>{
  const fail=(path:(string|number)[],message:string)=>context.addIssue({code:'custom',path,message}),{task,request,receipt,archive}=value,report=archive.report,origin=report.source,reference=receipt.report;
  if(task.tenantId!==receipt.tenantId||task.taskId!==receipt.taskId||task.workflow!==`camery.trends.review.${receipt.role}`||request.role!==receipt.role||request.projectId!==receipt.projectId)fail(['task'],'Task identity and workflow must match the original request and receipt');
  if(archive.tenantId!==receipt.tenantId||archive.projectId!==receipt.projectId||archive.taskId!==receipt.taskId||archive.subjectId!==receipt.subjectId)fail(['archive'],'Archive must belong to the same task, project and subject');
  if(archive.reportId!==reference.reportId||archive.reportDigest!==reference.reportDigest||report.analysis.evidenceHash!==reference.evidenceHash||report.analysis.configHash!==reference.configHash||report.analysis.asOf!==reference.asOf||origin.kind!==reference.sourceKind||origin.selector.objectId!==reference.objectId||origin.selector.objectVersion!==reference.objectVersion)fail(['receipt','report'],'Receipt must point to this exact archived rule report');
  const candidateId=report.kind==='candidate_trend_differentiation'?report.source.candidate.candidateId:null,state=report.kind==='candidate_trend_differentiation'?report.candidateState:report.sourceState;
  if(candidateId!==reference.candidateId||state!==reference.capturedSourceState)fail(['receipt','report'],'Candidate and captured state cannot be rewritten during delivery');
  const {query}=request.analysis,selector=query.selector;
  if(selector.stage!==origin.selector.stage||selector.collection!==origin.selector.collection||selector.objectId!==origin.selector.objectId||selector.objectVersion!==origin.selector.objectVersion||selector.field!==origin.selector.field||query.expectedSnapshotRevision!==origin.snapshotRevision||query.expectedWriteVersion!==origin.writeVersion||query.configVersion!==report.analysis.configVersion)fail(['request'],'Original analysis selection and expectations must match the archived source');
  if(query.range?query.range.start!==origin.range.start||query.range.end!==origin.range.end:origin.range.start!==0||origin.range.end!==origin.textLength)fail(['request','analysis','query','range'],'Delivery must preserve the exact requested native range');
  if((request.analysis.mode==='candidate')!==(origin.kind==='candidate_preview')||request.analysis.mode==='candidate'&&(request.analysis.candidateId!==candidateId||report.kind!=='candidate_trend_differentiation'||request.analysis.sourceKind!==report.source.candidate.sourceKind))fail(['request','analysis'],'Candidate routing must retain its actual owner');
  if(query.mechanisms.length!==report.results.length||report.results.some((result,index)=>result.segment.mechanism!==query.mechanisms[index]||result.minDistinctItems!==query.minDistinctItems))fail(['request','analysis','query','mechanisms'],'Every original mechanism and threshold must be retained');
  if(receipt.observations.matches.length!==report.results.length||receipt.observations.sourcePositions.length!==report.results.length||report.results.some((result,index)=>receipt.observations.matches[index]?.total!==result.matches.length||receipt.observations.sourcePositions[index]?.total!==result.sourcePositions.length))fail(['receipt','observations'],'Observed totals must describe the complete archived evidence');
});
export type TrendReviewDelivery=z.infer<typeof TrendReviewDeliverySchema>;
