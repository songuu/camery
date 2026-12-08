import {z} from 'zod';
import {IntakeIdSchema} from './trend-intake';
import {TrendReviewRunReceiptSchema} from './trend-review-task';
import {TrendReviewAnswerPreparationSchema} from './trend-review-answer';
import {TrendReviewProgressTaskSchema} from './trend-review-progress';

export const TREND_REVIEW_INBOX_BYTES=262144;
const Hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),Cursor=z.string().min(1).max(4096),count=z.int().min(0).max(20);
export const TrendReviewInboxQuerySchema=z.strictObject({cursor:Cursor.optional()});
export type TrendReviewInboxQuery=z.infer<typeof TrendReviewInboxQuerySchema>;
export const TrendReviewInboxCapabilitiesSchema=z.strictObject({contractVersion:z.literal(1),projectKey:IntakeIdSchema,enabled:z.boolean(),readOnly:z.literal(true),ownerScoped:z.literal(true)});
export const TrendReviewInboxPageSchema=z.strictObject({contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema,item:z.strictObject({task:TrendReviewProgressTaskSchema,preparation:TrendReviewAnswerPreparationSchema}).nullable(),scan:z.strictObject({visited:count,legacy:count,notFoundAtRead:count,withoutWaitingQuestion:count,unavailable:count,matched:z.int().min(0).max(1)}),unavailable:z.array(z.strictObject({taskId:TrendReviewRunReceiptSchema.shape.taskId,registrationDigest:Hash,code:z.literal('UNAVAILABLE')})).max(20),nextCursor:Cursor.nullable(),sourceStatus:z.literal('owned_waiting_question_at_read'),observation:z.literal('separate_reads'),readOnly:z.literal(true),totalPending:z.literal('not_loaded'),responseDigest:Hash}).refine(value=>{
  const scan=value.scan;
  if(scan.visited!==scan.legacy+scan.notFoundAtRead+scan.withoutWaitingQuestion+scan.unavailable+scan.matched||scan.matched!==(value.item===null?0:1)||scan.unavailable!==value.unavailable.length||new Set(value.unavailable.map(row=>row.taskId)).size!==value.unavailable.length||value.nextCursor!==null&&scan.visited===0)return false;
  if(value.item===null)return true;
  const {task,preparation}=value.item,saved=preparation.receipt;
  return task.status==='waiting'&&task.tenantId===value.tenantId&&task.taskId===saved.taskId&&task.workflow===`camery.trends.review.${saved.role}`&&saved.tenantId===value.tenantId&&saved.projectKey===value.projectKey&&saved.subjectId===value.subjectId;
});
export type TrendReviewInboxPage=z.infer<typeof TrendReviewInboxPageSchema>;
