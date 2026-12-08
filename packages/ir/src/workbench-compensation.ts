import {z} from 'zod';
import {StableId} from './schema';
import {WorkbenchExpectationSchema,WorkbenchActionReceiptSchema,WorkbenchIssueSchema} from './workbench.js';
import {ShotRevisionEditSchema} from './shot-revision.js';
import {NativeShotFieldValuesSchema} from './native-shot-fields.js';
import {StoryboardWorkbenchQuerySchema} from './storyboard-workbench.js';
import {WorkbenchCompensationOriginSchema} from './workbench-compensation-origin.js';

const revision=z.int().min(1).max(Number.MAX_SAFE_INTEGER),Hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),Key=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/);
export const WORKBENCH_COMPENSATION_BYTES=983040;
export const WorkbenchCompensationEditSchema=z.strictObject({shot:ShotRevisionEditSchema.shape.shot,fields:NativeShotFieldValuesSchema});
export const WorkbenchCompensationFieldSchema=z.enum(['displayNo','visualPurpose','action','plannedSeconds','continuityBreak','productionTier','orderKey']);
/** Absence is distinct from an explicit null. Native optional shot fields restore absence through the existing null edit command. */
export const WorkbenchCompensationValueSchema=z.discriminatedUnion('present',[z.strictObject({present:z.literal(false)}),z.strictObject({present:z.literal(true),value:z.union([z.string(),z.number(),z.null()])})]);
export const WorkbenchCompensationItemSchema=z.strictObject({itemId:Key,operationId:StableId,objectId:StableId,collection:z.literal('shots'),field:WorkbenchCompensationFieldSchema,path:z.string().min(1).max(128),originalBeforeVersion:revision,originalAfterVersion:revision,currentVersion:revision.nullable(),before:WorkbenchCompensationValueSchema,after:WorkbenchCompensationValueSchema,current:WorkbenchCompensationValueSchema.nullable(),status:z.enum(['compensable','conflicted']),reasons:z.array(z.enum(['CURRENT_VALUE_CHANGED','OBJECT_REMOVED','CURRENT_VERSION_PRECEDES_ORIGINAL','FIELD_LOCKED','VERSION_LIMIT'])).max(5),lockIds:z.array(StableId).max(10000)})
  .refine(value=>(value.status==='compensable')===(value.reasons.length===0)&&new Set(value.reasons).size===value.reasons.length&&new Set(value.lockIds).size===value.lockIds.length);
export const WorkbenchCompensationPlanSchema=z.strictObject({version:z.literal(1),projectId:StableId,packageId:StableId,originalChangeId:StableId,snapshotRevision:revision,writeVersion:revision,adoption:WorkbenchActionReceiptSchema.shape.adoption,
  state:z.enum(['ready','conflicted','nothing_to_compensate','manual_repair_required']),items:z.array(WorkbenchCompensationItemSchema).max(1024),
  manualRepair:z.array(z.strictObject({operationId:StableId,code:z.literal('UNDO_REQUIRES_MANUAL_REPAIR'),reason:z.enum(['UNSUPPORTED_OPERATION','UNSUPPORTED_SCHEMA','AMBIGUOUS_TARGET','ORIGINAL_HISTORY_UNAVAILABLE','UNSUPPORTED_FIELD_CHANGE']),paths:z.array(z.string().max(128)).max(128)})).max(500),
  coverage:z.literal('original_change_only'),externalEffects:z.literal('excluded'),meaning:z.literal('conditional_compensation_preview_only'),
});
export type WorkbenchCompensationPlan=z.infer<typeof WorkbenchCompensationPlanSchema>;
export type WorkbenchCompensationItem=z.infer<typeof WorkbenchCompensationItemSchema>;
export type WorkbenchCompensationValue=z.infer<typeof WorkbenchCompensationValueSchema>;
export const WorkbenchCompensationPreviewCommandSchema=WorkbenchExpectationSchema.extend({expectedProjectId:StableId,selection:z.strictObject({planDigest:Hash,itemIds:z.array(Key).min(1).max(1024).refine(value=>new Set(value).size===value.length)}).optional()});
export type WorkbenchCompensationPreviewCommand=z.infer<typeof WorkbenchCompensationPreviewCommandSchema>;
export const WorkbenchCompensationDraftCreateSchema=StoryboardWorkbenchQuerySchema.extend({draftId:StableId,requestKey:Key,projectionDigest:Hash,planDigest:Hash,itemIds:WorkbenchCompensationOriginSchema.shape.itemIds});
export type WorkbenchCompensationDraftCreate=z.infer<typeof WorkbenchCompensationDraftCreateSchema>;
export const WorkbenchCompensationPreviewSchema=z.strictObject({contractVersion:z.literal(1),projectKey:Key,projectId:StableId,originalChangeId:StableId,planDigest:Hash,plan:WorkbenchCompensationPlanSchema,
  selection:z.strictObject({itemIds:z.array(Key).min(1).max(1024),edits:z.array(WorkbenchCompensationEditSchema).min(1).max(128),status:z.enum(['candidate','conflicted','rejected']),issues:z.array(WorkbenchIssueSchema).max(500),warnings:z.array(WorkbenchIssueSchema).max(500)}).nullable(),
});
export type WorkbenchCompensationPreview=z.infer<typeof WorkbenchCompensationPreviewSchema>;
