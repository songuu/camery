import {z} from 'zod';
import {StableId} from './legacy/v05-schema.js';
import {GenerationScopeSchema} from './integration-generation.js';
import {GenerationTaskSnapshotSchema} from './generation-tasks.js';
import {WorkbenchDraftHashSchema} from './workbench-author-types.js';

export const GENERATION_TASK_EVENT_QUERY_BYTES=8192,GENERATION_TASK_EVENT_FRAME_BYTES=278528,GENERATION_TASK_EVENT_MAX_FRAMES=7,GENERATION_TASK_EVENT_STREAM_BYTES=GENERATION_TASK_EVENT_FRAME_BYTES*GENERATION_TASK_EVENT_MAX_FRAMES+4096;
export const GENERATION_TASK_EVENT_POLL_MS=4000,GENERATION_TASK_EVENT_READS=5,GENERATION_TASK_EVENT_TTL_MS=120000;
const Counter=z.string().regex(/^(?:0|[1-9][0-9]{0,18})$(?![\s\S])/).refine(value=>BigInt(value)<=9223372036854775807n);
export const GenerationTaskEventCursorSchema=z.strictObject({contractVersion:z.literal(1),scope:GenerationScopeSchema,generationId:StableId,operationId:StableId,requestDigest:WorkbenchDraftHashSchema,durableEventId:Counter,progressRevision:Counter,stateDigest:WorkbenchDraftHashSchema,expiresAt:z.iso.datetime({precision:3}),digest:WorkbenchDraftHashSchema});
export const GenerationTaskEventQuerySchema=z.strictObject({generationId:StableId,sessionId:StableId,cursor:GenerationTaskEventCursorSchema.optional()});
export const GenerationTaskEventHintSchema=z.strictObject({source:z.literal('durable'),id:Counter,action:z.enum(['enqueued','claimed','waiting','succeeded','failed','cancelled','reconciliation_required','reconciled','recorded_replay','step_completed','step_started','step_failed','retry_scheduled','signal_received','timer_completed','other'])});
const Common={contractVersion:z.literal(1),scope:GenerationScopeSchema,generationId:StableId,operationId:StableId,requestDigest:WorkbenchDraftHashSchema,sessionId:StableId,sequence:z.int().min(1).max(GENERATION_TASK_EVENT_MAX_FRAMES),digest:WorkbenchDraftHashSchema};
export const GenerationTaskEventFrameSchema=z.discriminatedUnion('kind',[
  z.strictObject({...Common,kind:z.literal('snapshot'),reason:z.enum(['connected','cursor_expired','cursor_ahead','history_gap']),snapshot:GenerationTaskSnapshotSchema,cursor:GenerationTaskEventCursorSchema,events:z.array(GenerationTaskEventHintSchema).max(32)}),
  z.strictObject({...Common,kind:z.literal('change'),snapshot:GenerationTaskSnapshotSchema,cursor:GenerationTaskEventCursorSchema,events:z.array(GenerationTaskEventHintSchema).max(32)}),
  z.strictObject({...Common,kind:z.literal('heartbeat'),cursor:GenerationTaskEventCursorSchema}),
  z.strictObject({...Common,kind:z.literal('end'),reason:z.literal('window_complete'),cursor:GenerationTaskEventCursorSchema}),
  z.strictObject({...Common,kind:z.literal('unavailable'),reason:z.literal('read_failed')}),
  z.strictObject({...Common,kind:z.literal('access_revoked')})
]);
export type GenerationTaskEventCursor=z.infer<typeof GenerationTaskEventCursorSchema>;
export type GenerationTaskEventQuery=z.infer<typeof GenerationTaskEventQuerySchema>;
export type GenerationTaskEventHint=z.infer<typeof GenerationTaskEventHintSchema>;
export type GenerationTaskEventFrame=z.infer<typeof GenerationTaskEventFrameSchema>;
/** Runtime clock/capabilities and snapshot observation time do not create a new execution attempt. */
export function generationTaskEventState(value:z.infer<typeof GenerationTaskSnapshotSchema>){const {digest:_digest,observedAt:_at,...state}=value;return state;}
