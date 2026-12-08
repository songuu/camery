import {z} from 'zod';
import {StableId} from './legacy/v05-schema.js';
import {WorkbenchDraftKeySchema,WorkbenchDraftHashSchema} from './workbench-author-types.js';

const Count=z.int().nonnegative().max(Number.MAX_SAFE_INTEGER),Binding={connectionId:StableId,bindingDigest:WorkbenchDraftHashSchema,maximumConcurrentJobs:z.int().min(1).max(64)};
export const GenerationResourceEvidenceSchema=z.strictObject({permit:z.discriminatedUnion('state',[
  z.strictObject({state:z.literal('not_recorded')}),
  z.strictObject({...Binding,state:z.literal('held'),reason:z.enum(['unknown_remote','active_remote','awaiting_cleanup','before_remote'])}),
  z.strictObject({...Binding,state:z.literal('released'),releaseDigest:WorkbenchDraftHashSchema,proofKind:z.enum(['terminal_progress','zero_settlement','recorded_release'])})
]),settlement:z.discriminatedUnion('state',[
  z.strictObject({state:z.literal('not_recorded')}),z.strictObject({state:z.literal('held')}),
  z.strictObject({state:z.literal('settled'),kind:z.enum(['confirmed_not_sent_zero','recorded_settlement']),actorId:WorkbenchDraftKeySchema,receiptId:WorkbenchDraftKeySchema,reference:WorkbenchDraftKeySchema,digest:WorkbenchDraftHashSchema,actual:z.strictObject({steps:Count,tokens:Count,costMicros:Count})})
]),meaning:z.literal('original_generation_resource_evidence_only')});
export type GenerationResourceEvidence=z.infer<typeof GenerationResourceEvidenceSchema>;
