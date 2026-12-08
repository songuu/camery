import {z} from 'zod';
import {IntakeIdSchema} from './trend-intake';
import {TrendReviewStartReceiptSchema} from './trend-review-start';
import {TrendArchiveQuerySchema} from './trend-archive';

export const TREND_REVIEW_PROGRESS_BYTES=65536;
const count=z.int().nonnegative().max(Number.MAX_SAFE_INTEGER),Hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
const time=z.iso.datetime({precision:3}).refine(value=>Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value);
export const TrendReviewProgressTaskSchema=z.strictObject({tenantId:IntakeIdSchema,taskId:TrendArchiveQuerySchema.shape.taskId,workflow:z.enum(['camery.trends.review.development','camery.trends.review.screening']),version:z.literal(1),status:z.enum(['queued','running','waiting','reconciling','succeeded','failed','cancelled']),attempts:count,fence:count,availableAt:time.nullable()});
export const TrendReviewProgressReportSchema=z.strictObject({taskId:TrendArchiveQuerySchema.shape.taskId,reportId:TrendArchiveQuerySchema.shape.reportId,reportDigest:Hash,requestDigest:Hash,createdAt:time});
const common={contractVersion:z.literal(1),receipt:TrendReviewStartReceiptSchema,readOnly:z.literal(true),observation:z.literal('separate_reads'),sourceStatus:z.literal('registered_task_progress'),budgetCurrentState:z.literal('not_loaded'),humanDecision:z.literal('pending'),responseDigest:Hash};
const absent=(state:'not_configured'|'not_found_at_read')=>z.strictObject({...common,taskState:z.literal(state),task:z.null(),planState:z.literal('not_read'),reportState:z.literal('not_read'),report:z.null()});
const recorded=z.strictObject({...common,taskState:z.literal('recorded'),task:TrendReviewProgressTaskSchema,planState:z.enum(['not_recorded','recorded']),reportState:z.enum(['not_recorded','reader_unavailable','available']),report:TrendReviewProgressReportSchema.nullable()});
/** Registration, task journal and archive are separate reads, never an atomic current state or settlement. */
export const TrendReviewProgressSchema=z.discriminatedUnion('taskState',[absent('not_configured'),absent('not_found_at_read'),recorded]).refine(value=>{
  if(value.taskState!=='recorded')return true;
  const saved=value.receipt;
  return value.task.tenantId===saved.tenantId&&value.task.taskId===saved.taskId&&value.task.workflow===`camery.trends.review.${saved.role}`
    &&(value.reportState==='available')===(value.report!==null)&&(value.report===null||value.report.taskId===saved.taskId)
    &&(value.reportState==='not_recorded'||value.planState==='recorded')&&(value.task.status!=='succeeded'||value.planState==='recorded'&&value.reportState!=='not_recorded');
});
export type TrendReviewProgress=z.infer<typeof TrendReviewProgressSchema>;
