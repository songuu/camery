import {z} from 'zod';
import {StableId} from './legacy/v05-schema.js';
import {GenerationScopeSchema,type GenerationProgress} from './integration-generation.js';
import {WorkbenchDraftKeySchema,WorkbenchDraftHashSchema,WorkbenchDraftRevisionSchema} from './workbench-author-types.js';
import type {GenerationTaskSnapshot} from './generation-tasks.js';

export const GENERATION_CANCEL_COMMAND_BYTES=4096,GENERATION_CANCEL_RESULT_BYTES=16384;
export const GenerationCancelCommandSchema=z.strictObject({generationId:StableId,operationId:StableId,requestDigest:WorkbenchDraftHashSchema,expectedWorkerFence:z.int().nonnegative().max(2147483647),expectedProgressRevision:WorkbenchDraftRevisionSchema.nullable(),reason:z.string().max(1000).refine(value=>value.isWellFormed()&&!value.includes('\0'))});
export type GenerationCancelCommand=z.infer<typeof GenerationCancelCommandSchema>;
export function generationCancelCommand(snapshot:GenerationTaskSnapshot,reason:string):GenerationCancelCommand{if(!snapshot.worker)throw new Error('Original task required');return {generationId:snapshot.job.generationId,operationId:snapshot.job.operationId,requestDigest:snapshot.job.requestDigest,expectedWorkerFence:snapshot.worker.fence,expectedProgressRevision:snapshot.progress?.revision??null,reason};}
export const GenerationCancellationRecordSchema=z.strictObject({contractVersion:z.literal(1),scope:GenerationScopeSchema,key:WorkbenchDraftKeySchema,command:GenerationCancelCommandSchema,commandDigest:WorkbenchDraftHashSchema,disposition:z.enum(['cancelled_before_send','requested_remote_unconfirmed','completed_before_request']),requestedAt:z.iso.datetime({precision:3}),remoteCancel:z.literal('unsupported'),meaning:z.literal('original_generation_cancel_request_only')});
export const GenerationCancelReceiptSchema=z.strictObject({contractVersion:z.literal(1),scope:GenerationScopeSchema,key:WorkbenchDraftKeySchema,command:GenerationCancelCommandSchema,commandDigest:WorkbenchDraftHashSchema,cancellation:GenerationCancellationRecordSchema,confirmedAt:z.iso.datetime({precision:3}),meaning:z.literal('generation_cancel_receipt_only')});
export const GenerationCancellationViewSchema=z.strictObject({record:GenerationCancellationRecordSchema.nullable(),state:z.enum(['not_requested','cancelled_before_send','requested','completed_before_request']),lateResult:z.enum(['none','awaiting_original','success_after_request','failure_after_request','outcome_unknown']),remoteCancel:z.literal('unsupported'),autoAdopt:z.literal(false)});
export const GenerationCancelLookupSchema=z.strictObject({key:WorkbenchDraftKeySchema,expectedDigest:WorkbenchDraftHashSchema});
export const GenerationCancelResultSchema=z.discriminatedUnion('state',[z.strictObject({state:z.literal('confirmed'),receipt:GenerationCancelReceiptSchema}),z.strictObject({state:z.literal('unresolved'),scope:GenerationScopeSchema,key:WorkbenchDraftKeySchema,commandDigest:WorkbenchDraftHashSchema})]);
export type GenerationCancellationRecord=z.infer<typeof GenerationCancellationRecordSchema>;
export type GenerationCancelReceipt=z.infer<typeof GenerationCancelReceiptSchema>;
export type GenerationCancellationView=z.infer<typeof GenerationCancellationViewSchema>;
export const GenerationLateChoiceAckSchema=z.strictObject({cancelKey:WorkbenchDraftKeySchema,cancelCommandDigest:WorkbenchDraftHashSchema,requestedAt:z.iso.datetime({precision:3})});
export function generationLateChoiceAck(value:GenerationCancellationView|undefined){const record=value?.record;return value?.lateResult==='success_after_request'&&record?{cancelKey:record.key,cancelCommandDigest:record.commandDigest,requestedAt:record.requestedAt}:null;}
export function projectGenerationCancellation(record:GenerationCancellationRecord|null,progress:GenerationProgress|null):GenerationCancellationView{
  if(!record)return {record:null,state:'not_requested',lateResult:'none',remoteCancel:'unsupported',autoAdopt:false};
  if(record.disposition==='cancelled_before_send'||record.disposition==='requested_remote_unconfirmed'&&progress?.state==='not_sent')return {record,state:'cancelled_before_send',lateResult:'none',remoteCancel:'unsupported',autoAdopt:false};
  if(record.disposition==='completed_before_request')return {record,state:'completed_before_request',lateResult:'none',remoteCancel:'unsupported',autoAdopt:false};
  return {record,state:'requested',lateResult:progress?.state==='remote_succeeded'?'success_after_request':progress?.state==='remote_failed'||progress?.state==='rejected'?'failure_after_request':progress?.state==='unknown'||progress?.state==='sending'?'outcome_unknown':'awaiting_original',remoteCancel:'unsupported',autoAdopt:false};
}
