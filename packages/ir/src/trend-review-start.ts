import {z} from 'zod';
import {IntakeIdSchema} from './trend-intake';
import {TrendReviewTaskSchema,TrendReviewAnalysisCommandSchema,type TrendReviewAnalysisCommand} from './trend-review-task';
import {TrendReviewSourceSchema} from './trend-review';

export const TREND_REVIEW_START_BYTES=65536;
const Hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),Amount=z.int().nonnegative().max(Number.MAX_SAFE_INTEGER),Name=TrendReviewTaskSchema.shape.projectId;
const SafeName=z.string().min(1).max(200).refine(value=>value.trim()===value&&value.isWellFormed()&&Array.from(value).every(character=>character.charCodeAt(0)>=32&&character.charCodeAt(0)!==127));
// The original command ID is also its HTTP Idempotency-Key; keep that wire value ASCII without narrowing model names.
const TaskId=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$(?![\s\S])/);
const Budget=z.strictObject({maxSteps:z.int().min(1).max(8),maxTokens:Amount,maxCostMicros:Amount,currency:z.string().regex(/^[A-Z]{3}$(?![\s\S])/)});
export const TrendReviewModelDescriptorSchema=z.strictObject({connectionId:SafeName,modelIdentity:SafeName,modeDigest:Hash,evidence:z.literal('live_model'),modelTier:z.literal('balanced'),currency:Budget.shape.currency,reservation:z.strictObject({tokens:Amount.min(1),costMicros:Amount}),pricing:z.strictObject({inputMicrosPerMillionTokens:Amount,outputMicrosPerMillionTokens:Amount}).optional()});
export const TrendReviewPresetSchema=z.strictObject({role:TrendReviewTaskSchema.shape.role,label:z.string().min(1).max(200).refine(value=>value.isWellFormed()&&!value.includes('\0')),taskBudget:Budget,allocationBudget:Budget,model:TrendReviewModelDescriptorSchema,digest:Hash}).refine(value=>
  value.taskBudget.currency===value.allocationBudget.currency&&value.taskBudget.currency===value.model.currency
  &&[value.taskBudget,value.allocationBudget].every(budget=>value.model.reservation.tokens<=budget.maxTokens&&value.model.reservation.costMicros<=budget.maxCostMicros));
export type TrendReviewPreset=z.infer<typeof TrendReviewPresetSchema>;
export const TrendReviewPreparationQuerySchema=z.strictObject({role:TrendReviewTaskSchema.shape.role,analysis:TrendReviewAnalysisCommandSchema});
export type TrendReviewPreparationQuery=z.infer<typeof TrendReviewPreparationQuerySchema>;
export const TrendReviewStartCommandSchema=TrendReviewPreparationQuerySchema.extend({taskId:TaskId,availableAt:z.iso.datetime({precision:3}).refine(value=>Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value),expectedPreparationDigest:Hash,expectedPresetDigest:Hash});
export type TrendReviewStartCommand=z.infer<typeof TrendReviewStartCommandSchema>;
export function trendReviewAnalysesEqual(left:TrendReviewAnalysisCommand,right:TrendReviewAnalysisCommand):boolean{
  const a=left.query,b=right.query,x=a.selector,y=b.selector;
  return left.mode===right.mode&&left.candidateId===right.candidateId&&left.sourceKind===right.sourceKind
    &&x.stage===y.stage&&x.collection===y.collection&&x.objectId===y.objectId&&x.objectVersion===y.objectVersion&&x.field===y.field
    &&a.expectedSnapshotRevision===b.expectedSnapshotRevision&&a.expectedWriteVersion===b.expectedWriteVersion&&a.configVersion===b.configVersion&&a.minDistinctItems===b.minDistinctItems
    &&a.range?.start===b.range?.start&&a.range?.end===b.range?.end&&a.mechanisms.length===b.mechanisms.length&&a.mechanisms.every((value,index)=>value===b.mechanisms[index]);
}
export function trendReviewSourceMatches(analysis:TrendReviewAnalysisCommand,source:z.infer<typeof TrendReviewSourceSchema>):boolean{
  const query=analysis.query,selector=query.selector,actual=source.selector;
  return source.snapshotRevision===query.expectedSnapshotRevision&&source.writeVersion===query.expectedWriteVersion
    &&selector.stage===actual.stage&&selector.collection===actual.collection&&selector.objectId===actual.objectId&&selector.objectVersion===actual.objectVersion&&selector.field===actual.field
    &&source.range.end<=source.textLength&&(query.range?source.range.start===query.range.start&&source.range.end===query.range.end:source.range.start===0&&source.range.end===source.textLength)
    &&(selector.stage==='screenplay'?source.episodeId!==null:source.episodeId===null)&&(selector.collection==='lines'?source.voiceKind!==null:source.voiceKind===null)
    &&(analysis.mode==='candidate'?source.kind==='candidate_preview'&&source.candidate.candidateId===analysis.candidateId&&source.candidate.sourceKind===analysis.sourceKind&&['current','stale'].includes(source.candidate.sourceState):source.kind==='native_head');
}
export const TrendReviewPreparationSchema=z.strictObject({contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:Name,subjectId:IntakeIdSchema,query:TrendReviewPreparationQuerySchema,source:TrendReviewSourceSchema,
  selectionDigest:Hash,sourceDigest:Hash,configHash:Hash,preset:TrendReviewPresetSchema,maxDecisionCalls:z.literal(4),
  sourceStatus:z.literal('actual_source_preparation'),observation:z.literal('snapshot_at_read'),readOnly:z.literal(true),evidenceStatus:z.literal('not_loaded'),preparationDigest:Hash,
}).refine(value=>{
  return value.source.projectKey===value.projectKey&&value.query.role===value.preset.role&&trendReviewSourceMatches(value.query.analysis,value.source);
});
export type TrendReviewPreparation=z.infer<typeof TrendReviewPreparationSchema>;
export const TrendReviewLaunchSchema=z.strictObject({command:TrendReviewStartCommandSchema,preparation:TrendReviewPreparationSchema}).refine(value=>value.command.role===value.preparation.query.role&&trendReviewAnalysesEqual(value.command.analysis,value.preparation.query.analysis)&&value.command.expectedPreparationDigest===value.preparation.preparationDigest&&value.command.expectedPresetDigest===value.preparation.preset.digest);
export const TrendReviewStartCapabilitiesSchema=z.strictObject({contractVersion:z.literal(1),projectKey:Name,enabled:z.boolean(),canStart:z.boolean(),authorId:IntakeIdSchema.nullable(),presets:z.array(TrendReviewPresetSchema).max(2)}).refine(value=>new Set(value.presets.map(row=>row.role)).size===value.presets.length&&(!value.canStart||value.enabled&&value.authorId!==null&&value.presets.length>0));
export const TrendReviewStartReceiptSchema=z.strictObject({contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:Name,subjectId:IntakeIdSchema,taskId:TaskId,role:TrendReviewTaskSchema.shape.role,availableAt:TrendReviewStartCommandSchema.shape.availableAt,
  registrationDigest:Hash,commandDigest:Hash,preparationDigest:Hash,presetDigest:Hash,sourceDigest:Hash,source:TrendReviewSourceSchema,configHash:Hash,
  sourceStatus:z.literal('stored_trend_review_intent'),dispatch:z.literal('not_requested'),review:z.literal('not_loaded'),humanDecision:z.literal('pending'),registeredAt:z.literal('not_recorded'),receiptDigest:Hash,
}).refine(value=>value.source.projectKey===value.projectKey);
export type TrendReviewStartReceipt=z.infer<typeof TrendReviewStartReceiptSchema>;
