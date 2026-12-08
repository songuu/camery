import {z} from 'zod';
import {IntakeIdSchema} from './trend-intake';
import {TrendReviewStartCommandSchema,TrendReviewStartReceiptSchema} from './trend-review-start';
import {TrendReviewProgressTaskSchema} from './trend-review-progress';
import {StableId} from './schema';

export const TREND_REVIEW_QUESTIONS_BYTES=131072;
export const TREND_REVIEW_QUESTIONS_SNAPSHOT_BYTES=524288;
const Hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),Cursor=z.string().min(1).max(4096),text=(max:number)=>z.string().min(1).max(max).refine(value=>value.isWellFormed()&&value.trim().length>0);
export const TrendReviewQuestionsQuerySchema=z.strictObject({command:TrendReviewStartCommandSchema,cursor:Cursor.optional(),expectedSnapshotDigest:Hash.optional()}).refine(value=>value.cursor===undefined||value.expectedSnapshotDigest!==undefined);
export type TrendReviewQuestionsQuery=z.infer<typeof TrendReviewQuestionsQuerySchema>;
export const TrendReviewOriginalQuestionSchema=z.strictObject({version:z.literal(1),questionId:z.string().regex(/^question-[1357]$(?![\s\S])/),taskId:TrendReviewStartCommandSchema.shape.taskId,scope:z.strictObject({tenantId:IntakeIdSchema,projectId:IntakeIdSchema}),objectIds:z.array(StableId.refine(value=>value.length===26)).min(1).max(2),prompt:text(4000),choices:z.array(text(1000)).min(2).max(10),status:z.literal('open'),questionDigest:Hash}).refine(value=>new Set(value.choices).size===value.choices.length&&new Set(value.objectIds).size===value.objectIds.length);
export const TrendReviewQuestionGateSchema=z.strictObject({gateKey:z.string().regex(/^agent\.[1357]\.question$(?![\s\S])/),status:z.enum(['waiting','completed']),question:TrendReviewOriginalQuestionSchema,answer:z.strictObject({questionDigest:Hash,answer:text(1000)}).nullable()}).refine(value=>value.question.questionId===`question-${value.gateKey.split('.')[1]}`&&(value.status==='completed')===(value.answer!==null)&&(value.answer===null||value.answer.questionDigest===value.question.questionDigest&&value.question.choices.includes(value.answer.answer)));
export type TrendReviewQuestionGate=z.infer<typeof TrendReviewQuestionGateSchema>;
export type TrendReviewOriginalQuestion=z.infer<typeof TrendReviewOriginalQuestionSchema>;
const common={contractVersion:z.literal(1),receipt:TrendReviewStartReceiptSchema,readOnly:z.literal(true),sourceStatus:z.literal('original_question_gates'),observation:z.literal('separate_reads'),answerActorStatus:z.literal('not_loaded'),humanDecision:z.literal('pending'),responseDigest:Hash};
const absent=(state:'not_configured'|'not_found_at_read')=>z.strictObject({...common,taskState:z.literal(state),task:z.null(),planState:z.literal('not_read'),questionsState:z.literal('not_read'),snapshotDigest:z.null(),total:z.null(),offset:z.literal(0),items:z.array(TrendReviewQuestionGateSchema).length(0),nextCursor:z.null()});
const recorded=z.strictObject({...common,taskState:z.literal('recorded'),task:TrendReviewProgressTaskSchema,planState:z.enum(['not_recorded','recorded']),questionsState:z.literal('journal_snapshot'),snapshotDigest:Hash,total:z.int().min(0).max(4),offset:z.int().min(0).max(3),items:z.array(TrendReviewQuestionGateSchema).max(1),nextCursor:Cursor.nullable()});
export const TrendReviewQuestionsPageSchema=z.discriminatedUnion('taskState',[absent('not_configured'),absent('not_found_at_read'),recorded]).refine(value=>{
  if(value.taskState!=='recorded')return true;
  const saved=value.receipt,resources=[...new Set([saved.source.selector.objectId,...(saved.source.kind==='candidate_preview'?[saved.source.candidate.candidateId]:[])])];
  return value.task.tenantId===saved.tenantId&&value.task.taskId===saved.taskId&&value.task.workflow===`camery.trends.review.${saved.role}`&&value.offset+value.items.length<=value.total
    &&(value.nextCursor!==null?value.items.length===1&&value.offset+1<value.total:value.offset+value.items.length===value.total)&&(value.total===0||value.planState==='recorded')
    &&value.items.every(row=>row.question.scope.tenantId===saved.tenantId&&row.question.scope.projectId===saved.projectKey&&row.question.taskId===saved.taskId&&row.question.objectIds.length===resources.length&&row.question.objectIds.every((id,index)=>id===resources[index])&&(value.task.status!=='succeeded'||row.status==='completed'));
});
export type TrendReviewQuestionsPage=z.infer<typeof TrendReviewQuestionsPageSchema>;
