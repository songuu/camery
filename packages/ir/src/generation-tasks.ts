import {z} from 'zod';
import {StableId} from './legacy/v05-schema.js';
import {GenerationScopeSchema,GenerationJobSchema,GenerationPreparationReceiptSchema,GenerationProgressSchema} from './integration-generation.js';
import {WorkbenchDraftKeySchema,WorkbenchDraftHashSchema} from './workbench-author-types.js';
import {GenerationCancellationViewSchema} from './generation-cancellation.js';
import {GenerationResourceEvidenceSchema} from './generation-resource-evidence.js';

export const GENERATION_TASK_QUERY_BYTES=4096,GENERATION_TASK_PAGE_BYTES=393216,GENERATION_TASK_SNAPSHOT_BYTES=262144;
export const GenerationTaskCursorSchema=z.strictObject({scope:GenerationScopeSchema,ceiling:StableId,after:StableId,digest:WorkbenchDraftHashSchema});
export const GenerationTaskListSchema=z.strictObject({cursor:GenerationTaskCursorSchema.optional()});
export const GenerationTaskPageSchema=z.strictObject({contractVersion:z.literal(1),scope:GenerationScopeSchema,queryDigest:WorkbenchDraftHashSchema,ceiling:StableId.nullable(),items:z.array(GenerationJobSchema).max(20),next:GenerationTaskCursorSchema.nullable(),meaning:z.literal('owned_generation_jobs_live_seek_only')});
const Count=z.string().regex(/^(?:0|[1-9][0-9]{0,15})$(?![\s\S])/).refine(value=>BigInt(value)<=BigInt(Number.MAX_SAFE_INTEGER));
export const GenerationTaskWorkerSchema=z.strictObject({state:z.enum(['queued','running','waiting','reconciling','succeeded','failed','cancelled']),attempts:z.int().nonnegative().max(Number.MAX_SAFE_INTEGER),fence:z.int().nonnegative().max(Number.MAX_SAFE_INTEGER)});
export const GenerationTaskBudgetSchema=z.discriminatedUnion('state',[
  z.strictObject({state:z.literal('not_recorded')}),
  z.strictObject({state:z.literal('held'),allocationId:WorkbenchDraftKeySchema,currency:z.string().regex(/^[A-Z]{3}$(?![\s\S])/),reservedMicros:Count,actualMicros:z.null()}),
  z.strictObject({state:z.literal('settled'),allocationId:WorkbenchDraftKeySchema,currency:z.string().regex(/^[A-Z]{3}$(?![\s\S])/),reservedMicros:Count,actualMicros:Count})
]);
export const GenerationTaskSnapshotSchema=z.strictObject({contractVersion:z.literal(1),scope:GenerationScopeSchema,job:GenerationJobSchema,preparation:GenerationPreparationReceiptSchema,submitKey:WorkbenchDraftKeySchema,worker:GenerationTaskWorkerSchema.nullable(),progress:GenerationProgressSchema.nullable(),archive:z.strictObject({manifestDigest:WorkbenchDraftHashSchema.nullable(),expected:z.int().min(1).max(8).nullable(),archived:z.int().min(0).max(8),matched:z.int().min(0).max(8),complete:z.boolean(),retryAfter:z.iso.datetime({precision:3}).nullable(),errorCode:z.literal('ARCHIVE_INCOMPLETE').nullable()}),budget:GenerationTaskBudgetSchema,actions:z.strictObject({readSnapshot:z.literal(true),readCandidates:z.literal(true),cancel:z.boolean(),reconcile:z.boolean(),resumeArchive:z.boolean()}),recovery:z.strictObject({mode:z.enum(['recorded_submission','recorded_observation']).nullable(),reason:z.enum(['available','host_unavailable','original_receipt_required','task_not_recoverable']),archiveLeaseActive:z.boolean()}).optional(),cancellation:GenerationCancellationViewSchema.optional(),resourceEvidence:GenerationResourceEvidenceSchema.optional(),observedAt:z.iso.datetime({precision:3}),meaning:z.literal('generation_task_readonly_snapshot'),digest:WorkbenchDraftHashSchema});
export type GenerationTaskPage=z.infer<typeof GenerationTaskPageSchema>;
export type GenerationTaskSnapshot=z.infer<typeof GenerationTaskSnapshotSchema>;
