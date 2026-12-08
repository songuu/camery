import {z} from 'zod';
import {StableId} from './legacy/v05-schema.js';
import {WorkbenchStateSchema} from './workbench.js';

const Revision=z.int().positive().max(Number.MAX_SAFE_INTEGER);
const NumericRevision=z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER);
export const ANCHOR_USAGE_PAGE_BYTES=983_040;
export const AnchorUsagePinSchema=z.strictObject({collection:z.enum(['anchors','anchor_views','anchor_bindings','panels','shots']),id:StableId,version:Revision});
export type AnchorUsagePin=z.infer<typeof AnchorUsagePinSchema>;
export const AnchorUsageDependencyPinSchema=AnchorUsagePinSchema.extend({collection:z.enum([...AnchorUsagePinSchema.shape.collection.options,'scenes','locations','characters','assets'])});
export type AnchorUsageDependencyPin=z.infer<typeof AnchorUsageDependencyPinSchema>;
export const AnchorUsageQuerySchema=z.strictObject({rootId:StableId,rootVersion:NumericRevision,expectedSnapshotRevision:NumericRevision,expectedWriteVersion:NumericRevision,
  section:z.enum(['current','history','impact']),candidateId:StableId.optional(),cursor:z.string().min(1).max(4096).optional(),limit:z.coerce.number().int().min(1).max(50).optional()
}).refine(value=>(value.section==='impact')===(value.candidateId!==undefined),{message:'Impact reads require one actual native candidate; usage reads use the adopted head'});
export type AnchorUsageQuery=z.infer<typeof AnchorUsageQuerySchema>;
const Observation=z.strictObject({node:AnchorUsagePinSchema,label:z.string().min(1).max(256),currentObjectHead:z.boolean(),currentUsage:z.boolean(),declaredAt:Revision,proposed:z.boolean(),
  rootVersions:z.array(Revision).min(1).max(128),via:z.array(AnchorUsagePinSchema).max(128),stale:z.array(z.strictObject({pin:AnchorUsageDependencyPinSchema,currentVersion:Revision.nullable()})).max(256)
});
export type AnchorUsageObservation=z.infer<typeof Observation>;
export const AnchorUsageItemSchema=z.strictObject({key:z.string().min(1).max(1024),change:z.enum(['usage','introduced','removed','became_stale','restored','stale_reasons_changed','usage_role_changed']),before:Observation.nullable(),after:Observation.nullable()})
  .refine(value=>value.before!==null||value.after!==null,{message:'An observed usage path must exist on at least one side'});
export type AnchorUsageItem=z.infer<typeof AnchorUsageItemSchema>;
const Counts=z.strictObject({anchor_views:z.int().nonnegative(),anchor_bindings:z.int().nonnegative(),panels:z.int().nonnegative(),shots:z.int().nonnegative()});
export const AnchorUsageSummarySchema=z.strictObject({current:Counts,historical:Counts,currentPaths:z.int().nonnegative(),historicalPaths:z.int().nonnegative(),impactPaths:z.int().nonnegative(),unresolvedHistoricalOwners:z.int().nonnegative(),legacyShotRecordsExcluded:z.int().nonnegative()});
export type AnchorUsageSummary=z.infer<typeof AnchorUsageSummarySchema>;
export const AnchorUsagePageSchema=z.strictObject({contractVersion:z.literal(1),projectKey:WorkbenchStateSchema.shape.projectKey,projectId:StableId,snapshotRevision:Revision,writeVersion:Revision,
  root:z.strictObject({id:StableId,version:Revision,currentVersion:Revision.nullable()}),candidate:z.strictObject({id:StableId,previewRevision:Revision}).nullable(),
  section:z.enum(['current','history','impact']),summary:AnchorUsageSummarySchema,total:z.int().nonnegative(),nextCursor:z.string().max(4096).nullable(),items:z.array(AnchorUsageItemSchema).max(50),
  coverage:z.strictObject({current:z.literal('complete_bounded'),history:z.literal('typed_records_only')}),mediaProof:z.literal('not_loaded')
});
export type AnchorUsagePage=z.infer<typeof AnchorUsagePageSchema>;
