import {z} from 'zod';
import {StableId} from './legacy/v05-schema.js';
import {GenerationScopeSchema} from './integration-generation.js';
import {GenerationTaskSnapshotSchema,GenerationTaskWorkerSchema,type GenerationTaskSnapshot} from './generation-tasks.js';
import {WorkbenchDraftKeySchema,WorkbenchDraftHashSchema,WorkbenchDraftRevisionSchema} from './workbench-author-types.js';

export const GENERATION_RECOVERY_COMMAND_BYTES=8192,GENERATION_RECOVERY_RESULT_BYTES=16384;
export const GenerationRecoveryCommandSchema=z.strictObject({generationId:StableId,operationId:StableId,requestDigest:WorkbenchDraftHashSchema,action:z.enum(['reconcile','resume_archive']),expected:z.strictObject({worker:GenerationTaskWorkerSchema.nullable(),progressRevision:WorkbenchDraftRevisionSchema.nullable(),archive:GenerationTaskSnapshotSchema.shape.archive})});
export type GenerationRecoveryCommand=z.infer<typeof GenerationRecoveryCommandSchema>;
export function generationRecoveryCommand(value:GenerationTaskSnapshot,action:GenerationRecoveryCommand['action']):GenerationRecoveryCommand{return {generationId:value.job.generationId,operationId:value.job.operationId,requestDigest:value.job.requestDigest,action,expected:{worker:value.worker,progressRevision:value.progress?.revision??null,archive:value.archive}};}
export const GenerationRecoveryIntentSchema=z.strictObject({contractVersion:z.literal(1),scope:GenerationScopeSchema,key:WorkbenchDraftKeySchema,command:GenerationRecoveryCommandSchema,commandDigest:WorkbenchDraftHashSchema,kind:z.enum(['recorded_submission','recorded_observation','archive']),createdAt:z.iso.datetime({precision:3}),meaning:z.literal('generation_recovery_intent_only')});
export const GenerationRecoveryReceiptSchema=GenerationRecoveryIntentSchema.extend({result:z.enum(['submission_reconciled','observation_resume_requested','archive_resume_requested','already_archived']),completedAt:z.iso.datetime({precision:3}),meaning:z.literal('generation_recovery_receipt_only')});
export const GenerationRecoveryLookupSchema=z.strictObject({key:WorkbenchDraftKeySchema,expectedDigest:WorkbenchDraftHashSchema});
export const GenerationRecoveryResultSchema=z.discriminatedUnion('state',[z.strictObject({state:z.literal('unresolved'),scope:GenerationScopeSchema,key:WorkbenchDraftKeySchema,commandDigest:WorkbenchDraftHashSchema}),z.strictObject({state:z.literal('pending'),intent:GenerationRecoveryIntentSchema}),z.strictObject({state:z.literal('confirmed'),receipt:GenerationRecoveryReceiptSchema})]);
export type GenerationRecoveryIntent=z.infer<typeof GenerationRecoveryIntentSchema>;
export type GenerationRecoveryReceipt=z.infer<typeof GenerationRecoveryReceiptSchema>;
