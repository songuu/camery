import {z} from 'zod';
import {IntakeIdSchema} from './trend-intake';
import {TrendArchiveQuerySchema} from './trend-archive';
import {TrendReviewDeliverySchema} from './trend-review-delivery';
import {TrendReviewTaskSchema} from './trend-review-task';
import {SharedCandidateValueReferenceSchema} from './shared-candidates';

const hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),count=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),cursor=z.string().min(1).max(4096);
export const TrendRunCapabilitiesSchema=z.strictObject({contractVersion:z.literal(1),projectKey:IntakeIdSchema,enabled:z.boolean(),readOnly:z.literal(true),ownerScoped:z.literal(true)});
export const TrendRunQuerySchema=TrendArchiveQuerySchema.extend({expectedReportDigest:hash});
export type TrendRunQuery=z.infer<typeof TrendRunQuerySchema>;
const scope={contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema,taskId:TrendArchiveQuerySchema.shape.taskId,reportId:TrendArchiveQuerySchema.shape.reportId,reportDigest:hash,sourceStatus:z.literal('task_journal_snapshot'),budgetCurrentState:z.literal('not_loaded'),humanDecision:z.literal('pending')};
const ready=z.strictObject({...scope,availability:z.literal('ready'),task:TrendReviewDeliverySchema.shape.task,request:TrendReviewDeliverySchema.shape.request,receipt:TrendReviewDeliverySchema.shape.receipt,deliveryDigest:hash,record:SharedCandidateValueReferenceSchema});
const pending=z.strictObject({...scope,availability:z.literal('not_ready'),task:z.strictObject({tenantId:IntakeIdSchema,taskId:TrendArchiveQuerySchema.shape.taskId,workflow:z.enum(['camery.trends.review.development','camery.trends.review.screening']),version:z.literal(1),status:z.enum(['queued','running','waiting','reconciling','failed','cancelled']),attempts:count,fence:count}),request:TrendReviewTaskSchema,receipt:z.null(),deliveryDigest:z.null(),record:z.null()});
export const TrendRunHeaderSchema=z.discriminatedUnion('availability',[ready,pending]).superRefine((value,context)=>{
  if(value.task.tenantId!==value.tenantId||value.task.taskId!==value.taskId||value.request.projectId!==value.projectKey||value.task.workflow!==`camery.trends.review.${value.request.role}`)context.addIssue({code:'custom',message:'Run metadata must retain its actual task and project'});
  if(value.availability==='ready'&&(value.receipt.tenantId!==value.tenantId||value.receipt.projectId!==value.projectKey||value.receipt.subjectId!==value.subjectId||value.receipt.taskId!==value.taskId||value.receipt.report.reportId!==value.reportId||value.receipt.report.reportDigest!==value.reportDigest||value.record.digest!==value.deliveryDigest))context.addIssue({code:'custom',message:'Run receipt must bind the exact owner-scoped report and complete delivery'});
});
export type TrendRunHeader=z.infer<typeof TrendRunHeaderSchema>;
export const TrendRunValueQuerySchema=TrendRunQuerySchema.extend({expectedDeliveryDigest:hash,cursor:cursor.optional(),limit:count.min(256).max(262144).optional()});
export type TrendRunValueQuery=z.infer<typeof TrendRunValueQuerySchema>;
export const TrendRunValuePageSchema=z.strictObject({contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema,taskId:TrendArchiveQuerySchema.shape.taskId,reportId:TrendArchiveQuerySchema.shape.reportId,reportDigest:hash,deliveryDigest:hash,total:count.min(1),offset:count,data:z.string().min(1).max(349526).regex(/^[A-Za-z0-9_-]+$(?![\s\S])/),nextCursor:cursor.nullable()});
export type TrendRunValuePage=z.infer<typeof TrendRunValuePageSchema>;
