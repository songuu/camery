import {z} from 'zod';
import {IntakeIdSchema} from './trend-intake';
import {TrendReviewStartCommandSchema,TrendReviewStartReceiptSchema,trendReviewSourceMatches} from './trend-review-start';
import {TrendReviewOriginalQuestionSchema,TrendReviewQuestionGateSchema} from './trend-review-questions';

export const TREND_REVIEW_ANSWER_BYTES=65536;
export const TREND_REVIEW_ANSWER_RECEIPT_BYTES=131072;
export const TREND_REVIEW_ANSWER_PREPARATION_BYTES=196608;
const Hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
export const TrendReviewAnswerSignalIdSchema=z.string().regex(/^trend-answer_[a-f0-9]{64}$(?![\s\S])/);
export const TrendReviewAnswerCommandSchema=z.strictObject({command:TrendReviewStartCommandSchema,expectedRegistrationDigest:Hash,gateKey:TrendReviewQuestionGateSchema.shape.gateKey,expectedQuestionDigest:Hash,answer:TrendReviewOriginalQuestionSchema.shape.choices.element,signalId:TrendReviewAnswerSignalIdSchema});
export type TrendReviewAnswerCommand=z.infer<typeof TrendReviewAnswerCommandSchema>;
export const TrendReviewAnswerPreparationSchema=z.strictObject({command:TrendReviewStartCommandSchema,receipt:TrendReviewStartReceiptSchema,gate:TrendReviewQuestionGateSchema}).refine(value=>{
  const saved=value.receipt,command=value.command,gate=value.gate,question=gate.question,objects=[...new Set([saved.source.selector.objectId,...(saved.source.kind==='candidate_preview'?[saved.source.candidate.candidateId]:[])])];
  return gate.status==='waiting'&&gate.answer===null&&saved.taskId===command.taskId&&saved.role===command.role&&saved.availableAt===command.availableAt&&saved.preparationDigest===command.expectedPreparationDigest&&saved.presetDigest===command.expectedPresetDigest&&trendReviewSourceMatches(command.analysis,saved.source)
    &&question.taskId===saved.taskId&&question.scope.tenantId===saved.tenantId&&question.scope.projectId===saved.projectKey&&question.objectIds.length===objects.length&&question.objectIds.every((id,index)=>id===objects[index]);
});
export type TrendReviewAnswerPreparation=z.infer<typeof TrendReviewAnswerPreparationSchema>;
/** One stable identity per owned original question, independent of the chosen answer or a retry time. */
export function trendReviewAnswerSignalBody(tenantId:string,projectKey:string,subjectId:string,command:Omit<TrendReviewAnswerCommand,'signalId'>){return {tenantId,projectKey,subjectId,taskId:command.command.taskId,registrationDigest:command.expectedRegistrationDigest,gateKey:command.gateKey,questionDigest:command.expectedQuestionDigest};}
export const TrendReviewAnswerCapabilitiesSchema=z.strictObject({contractVersion:z.literal(1),projectKey:IntakeIdSchema,enabled:z.boolean(),canAnswer:z.boolean(),readOnly:z.literal(true)}).refine(value=>!value.canAnswer||value.enabled);
export const TrendReviewAnswerSignalSchema=z.strictObject({tenantId:IntakeIdSchema,taskId:TrendReviewStartCommandSchema.shape.taskId,signalId:TrendReviewAnswerSignalIdSchema,gateKey:TrendReviewQuestionGateSchema.shape.gateKey,actorId:IntakeIdSchema,value:z.strictObject({questionDigest:Hash,answer:TrendReviewOriginalQuestionSchema.shape.choices.element}),createdAt:z.iso.datetime({precision:3}).refine(value=>Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value)});
export const TrendReviewAnswerReceiptSchema=z.strictObject({contractVersion:z.literal(1),start:TrendReviewStartReceiptSchema,commandDigest:Hash,question:TrendReviewOriginalQuestionSchema,signal:TrendReviewAnswerSignalSchema,sourceStatus:z.literal('stored_original_gate_signal'),effect:z.literal('original_gate_released'),taskCurrentState:z.literal('not_loaded'),budgetCurrentState:z.literal('not_loaded'),humanDecision:z.literal('pending'),receiptDigest:Hash}).refine(value=>{
  const saved=value.start,question=value.question,signal=value.signal,objects=[...new Set([saved.source.selector.objectId,...(saved.source.kind==='candidate_preview'?[saved.source.candidate.candidateId]:[])])];
  return signal.tenantId===saved.tenantId&&signal.taskId===saved.taskId&&signal.actorId===saved.subjectId&&question.taskId===saved.taskId&&question.scope.tenantId===saved.tenantId&&question.scope.projectId===saved.projectKey
    &&question.questionDigest===signal.value.questionDigest&&question.questionId===`question-${signal.gateKey.split('.')[1]}`&&question.choices.includes(signal.value.answer)&&question.objectIds.length===objects.length&&question.objectIds.every((id,index)=>id===objects[index]);
});
export type TrendReviewAnswerReceipt=z.infer<typeof TrendReviewAnswerReceiptSchema>;
export function trendReviewAnswerReceiptMatches(command:TrendReviewAnswerCommand,value:TrendReviewAnswerReceipt){const saved=value.start,original=command.command;return saved.taskId===original.taskId&&saved.role===original.role&&saved.availableAt===original.availableAt&&saved.registrationDigest===command.expectedRegistrationDigest&&saved.preparationDigest===original.expectedPreparationDigest&&saved.presetDigest===original.expectedPresetDigest&&trendReviewSourceMatches(original.analysis,saved.source)&&value.signal.signalId===command.signalId&&value.signal.gateKey===command.gateKey&&value.signal.value.questionDigest===command.expectedQuestionDigest&&value.signal.value.answer===command.answer;}
