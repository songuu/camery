import {z} from 'zod';
import {IntakeIdSchema} from './trend-intake';
import {NativeTrendSelectorSchema} from './native-trend-source';
import {TrendReviewRunReceiptSchema,TrendReviewTaskSchema} from './trend-review-task';
import {TrendReviewStartCommandSchema,TrendReviewStartReceiptSchema,TrendReviewLaunchSchema} from './trend-review-start';

export const TREND_REVIEW_CATALOG_BYTES=65536;
export const TREND_REVIEW_SELECTION_BYTES=131072;
const Hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),Cursor=z.string().min(1).max(4096);
export const TrendReviewCatalogQuerySchema=z.strictObject({cursor:Cursor.optional()});
export type TrendReviewCatalogQuery=z.infer<typeof TrendReviewCatalogQuerySchema>;
export const TrendReviewCatalogItemSchema=z.strictObject({taskId:TrendReviewRunReceiptSchema.shape.taskId,registrationDigest:Hash,kind:z.enum(['public_intent','legacy_task']),role:TrendReviewTaskSchema.shape.role,availableAt:TrendReviewStartCommandSchema.shape.availableAt,sourceMode:z.enum(['native','candidate']),selector:NativeTrendSelectorSchema,configVersion:IntakeIdSchema,mechanismCount:z.int().min(1).max(16),presetLabel:z.string().min(1).max(200).refine(value=>value.isWellFormed()&&!value.includes('\0')).nullable()}).refine(value=>value.kind==='public_intent'?TrendReviewStartCommandSchema.shape.taskId.safeParse(value.taskId).success&&value.presetLabel!==null:value.presetLabel===null);
export type TrendReviewCatalogItem=z.infer<typeof TrendReviewCatalogItemSchema>;
const scope={contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema,readOnly:z.literal(true),responseDigest:Hash};
export const TrendReviewCatalogPageSchema=z.strictObject({...scope,items:z.array(TrendReviewCatalogItemSchema).max(20),nextCursor:Cursor.nullable(),sourceStatus:z.literal('registered_task_metadata'),observation:z.literal('snapshot_at_read')}).refine(value=>new Set(value.items.map(row=>row.taskId)).size===value.items.length&&(value.nextCursor===null||value.items.length===20));
export type TrendReviewCatalogPage=z.infer<typeof TrendReviewCatalogPageSchema>;
export const TrendReviewSelectionQuerySchema=z.strictObject({taskId:TrendReviewStartCommandSchema.shape.taskId,expectedRegistrationDigest:Hash});
export type TrendReviewSelectionQuery=z.infer<typeof TrendReviewSelectionQuerySchema>;
/** Opening a saved public intent reads its original preparation; it never prepares or submits a replacement. */
export const TrendReviewSelectionSchema=z.strictObject({...scope,launch:TrendReviewLaunchSchema,receipt:TrendReviewStartReceiptSchema,sourceStatus:z.literal('stored_public_trend_review'),observation:z.literal('snapshot_at_read')}).refine(value=>{
  const {command,preparation}=value.launch,saved=value.receipt;
  return preparation.tenantId===value.tenantId&&preparation.projectKey===value.projectKey&&preparation.subjectId===value.subjectId&&saved.tenantId===value.tenantId&&saved.projectKey===value.projectKey&&saved.subjectId===value.subjectId
    &&saved.taskId===command.taskId&&saved.role===command.role&&saved.availableAt===command.availableAt&&saved.preparationDigest===command.expectedPreparationDigest&&saved.presetDigest===command.expectedPresetDigest
    &&saved.sourceDigest===preparation.sourceDigest&&saved.configHash===preparation.configHash&&JSON.stringify(saved.source)===JSON.stringify(preparation.source);
});
export type TrendReviewSelection=z.infer<typeof TrendReviewSelectionSchema>;
export function trendReviewSelectionMatchesItem(item:TrendReviewCatalogItem,value:TrendReviewSelection){
  const {command,preparation}=value.launch,query=command.analysis.query;
  return item.kind==='public_intent'&&item.taskId===command.taskId&&item.registrationDigest===value.receipt.registrationDigest&&item.role===command.role&&item.availableAt===command.availableAt
    &&item.sourceMode===command.analysis.mode&&JSON.stringify(item.selector)===JSON.stringify(query.selector)&&item.configVersion===query.configVersion&&item.mechanismCount===query.mechanisms.length&&item.presetLabel===preparation.preset.label;
}
