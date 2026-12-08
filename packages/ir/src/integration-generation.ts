import {z} from 'zod';
import {StableId} from './legacy/v05-schema.js';
import {WorkbenchGenerationLinkSchema} from './workbench-generation-link.js';
import {WorkbenchDraftOwnerSchema,WorkbenchDraftKeySchema,WorkbenchDraftHashSchema,WorkbenchDraftRevisionSchema} from './workbench-author-types.js';
import {ModePinSchema} from './model-mode.js';

export const GENERATION_COMMAND_BYTES=196608,GENERATION_PREPARATION_BYTES=8388608,GENERATION_JOB_BYTES=16384;
export const GenerationScopeSchema=WorkbenchDraftOwnerSchema;
export const GenerationConnectionPinSchema=z.strictObject({connectionId:StableId,configurationVersion:WorkbenchDraftRevisionSchema,identityDigest:WorkbenchDraftHashSchema,workflowDigest:WorkbenchDraftHashSchema,environmentDigest:WorkbenchDraftHashSchema,mode:ModePinSchema});
export const GenerationPrepareCommandSchema=z.strictObject({linkId:StableId,draftId:StableId,draftRevision:WorkbenchDraftRevisionSchema,linkCommandDigest:WorkbenchDraftHashSchema,compiledDigest:WorkbenchDraftHashSchema,connection:GenerationConnectionPinSchema,seed:z.int().nonnegative().max(Number.MAX_SAFE_INTEGER)});
export type GenerationPrepareCommand=z.infer<typeof GenerationPrepareCommandSchema>;
const JsonObject=z.record(z.string(),z.unknown());
export const GenerationInputReceiptSchema=z.strictObject({slot:z.string().min(1).max(100),assetId:StableId,assetVersion:z.int().positive().max(Number.MAX_SAFE_INTEGER),sha256:WorkbenchDraftHashSchema,providerName:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$(?![\s\S])/),receiptDigest:WorkbenchDraftHashSchema});
export const GenerationPreparedInputSchema=z.strictObject({source:WorkbenchGenerationLinkSchema,connection:GenerationConnectionPinSchema,workflow:JsonObject,inputs:z.array(GenerationInputReceiptSchema).max(1)});
export type GenerationPreparedInput=z.infer<typeof GenerationPreparedInputSchema>;
export const GenerationPreparationSchema=z.strictObject({contractVersion:z.literal(1),scope:GenerationScopeSchema,preparationId:StableId,prepareKey:WorkbenchDraftKeySchema,command:GenerationPrepareCommandSchema,commandDigest:WorkbenchDraftHashSchema,input:GenerationPreparedInputSchema,requestDigest:WorkbenchDraftHashSchema,createdAt:z.iso.datetime({precision:3}),expiresAt:z.iso.datetime({precision:3}),meaning:z.literal('frozen_generation_preparation_only')});
export type GenerationPreparation=z.infer<typeof GenerationPreparationSchema>;
export const GenerationSubmitCommandSchema=z.strictObject({preparationId:StableId,requestDigest:WorkbenchDraftHashSchema});
export type GenerationSubmitCommand=z.infer<typeof GenerationSubmitCommandSchema>;
export const GenerationWorkflowSchema=z.strictObject({name:WorkbenchDraftKeySchema,version:z.int().positive().max(2147483647),maxAttempts:z.int().min(1).max(100)});
export const GenerationBudgetReservationSchema=z.strictObject({allocationId:WorkbenchDraftKeySchema,agent:z.strictObject({id:WorkbenchDraftKeySchema,version:z.literal('1.0.0'),digest:WorkbenchDraftHashSchema}),currency:z.string().regex(/^[A-Z]{3}$(?![\s\S])/),reservedMicros:z.string().regex(/^(?:0|[1-9][0-9]{0,15})$(?![\s\S])/).refine(value=>BigInt(value)<=BigInt(Number.MAX_SAFE_INTEGER)),priceDigest:WorkbenchDraftHashSchema,meaning:z.literal('budget_held_at_submission_only')});
export const GenerationJobSchema=z.strictObject({contractVersion:z.literal(1),scope:GenerationScopeSchema,generationId:StableId,operationId:StableId,preparationId:StableId,requestDigest:WorkbenchDraftHashSchema,plannedTaskId:StableId,boundTaskId:StableId.nullable(),workflow:GenerationWorkflowSchema,availableAt:z.iso.datetime({precision:3}),createdAt:z.iso.datetime({precision:3}),budget:GenerationBudgetReservationSchema.optional(),meaning:z.literal('generation_submission_intent_only')});
export type GenerationJob=z.infer<typeof GenerationJobSchema>;
export const GenerationRequestReceiptSchema=z.strictObject({contractVersion:z.literal(1),scope:GenerationScopeSchema,route:z.enum(['generations.prepare','generations.submit']),key:WorkbenchDraftKeySchema,commandDigest:WorkbenchDraftHashSchema,preparationId:StableId,generationId:StableId.nullable(),requestDigest:WorkbenchDraftHashSchema});
export type GenerationRequestReceipt=z.infer<typeof GenerationRequestReceiptSchema>;
export const GenerationOperationSchema=z.strictObject({contractVersion:z.literal(1),scope:GenerationScopeSchema,operationId:StableId,generationId:StableId,preparationId:StableId,requestDigest:WorkbenchDraftHashSchema,connection:GenerationConnectionPinSchema,providerOperationId:z.string().regex(/^camery_[0-7][0-9A-HJKMNP-TV-Z]{25}$(?![\s\S])/),state:z.literal('prepared')});
export type GenerationOperation=z.infer<typeof GenerationOperationSchema>;
// Public receipts omit provider workflow contents and staged provider filenames.
export const GENERATION_PREPARATION_RECEIPT_BYTES=212992;
export const GenerationPreparationReceiptSchema=GenerationPreparationSchema.omit({input:true}).extend({meaning:z.literal('generation_preparation_receipt_only')});
export type GenerationPreparationReceipt=z.infer<typeof GenerationPreparationReceiptSchema>;
export const GenerationPreparationReadSchema=z.strictObject({preparationId:StableId});
export const GenerationJobReadSchema=z.strictObject({generationId:StableId});
export const GenerationReceiptLookupSchema=z.strictObject({route:z.enum(['generations.prepare','generations.submit']),key:WorkbenchDraftKeySchema,expectedDigest:WorkbenchDraftHashSchema.optional()});
export const GenerationReceiptResultSchema=z.discriminatedUnion('state',[z.strictObject({contractVersion:z.literal(1),state:z.literal('confirmed'),receipt:GenerationRequestReceiptSchema}),z.strictObject({contractVersion:z.literal(1),state:z.literal('unresolved'),scope:GenerationScopeSchema,route:z.enum(['generations.prepare','generations.submit']),key:WorkbenchDraftKeySchema})]);

export const GenerationRemoteIdSchema=z.string().regex(/^[A-Za-z0-9_-]{1,200}$(?![\s\S])/);
export const GenerationSubmissionSchema=z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('accepted'),remoteId:GenerationRemoteIdSchema,state:z.enum(['queued','running','remote_succeeded','failed'])}),
  z.strictObject({kind:z.enum(['not_sent','rejected']),reason:WorkbenchDraftKeySchema}),
  z.strictObject({kind:z.literal('unknown'),remoteId:GenerationRemoteIdSchema.nullable(),reason:WorkbenchDraftKeySchema})
]);
export type GenerationSubmission=z.infer<typeof GenerationSubmissionSchema>;
export const GenerationObservationSchema=z.strictObject({remoteId:GenerationRemoteIdSchema,state:z.enum(['queued','running','remote_succeeded','failed','unknown'])});
export type GenerationObservation=z.infer<typeof GenerationObservationSchema>;
export const GenerationProgressSchema=z.strictObject({
  contractVersion:z.literal(1),scope:GenerationScopeSchema,generationId:StableId,operationId:StableId,preparationId:StableId,requestDigest:WorkbenchDraftHashSchema,taskId:StableId,
  revision:WorkbenchDraftRevisionSchema,state:z.enum(['sending','not_sent','rejected','submitted','unknown','remote_succeeded','remote_failed']),remoteId:GenerationRemoteIdSchema.nullable(),reason:WorkbenchDraftKeySchema.nullable(),updatedAt:z.iso.datetime({precision:3}),meaning:z.literal('generation_execution_progress_only')
}).refine(value=>value.state==='sending'?value.remoteId===null&&value.reason===null:value.state==='not_sent'||value.state==='rejected'?value.remoteId===null&&value.reason!==null:value.state==='submitted'||value.state==='remote_succeeded'||value.state==='remote_failed'?value.remoteId!==null:true);
export type GenerationProgress=z.infer<typeof GenerationProgressSchema>;
export const GENERATION_PROGRESS_BYTES=32768;
export const GenerationProgressResultSchema=z.strictObject({contractVersion:z.literal(1),scope:GenerationScopeSchema,generationId:StableId,operationId:StableId,preparationId:StableId,requestDigest:WorkbenchDraftHashSchema,taskId:StableId,progress:GenerationProgressSchema.nullable(),meaning:z.literal('generation_progress_read_only')});
export const GENERATION_INPUT_STAGE_BYTES=32768,GENERATION_CONNECTION_CATALOG_BYTES=8388608;
export const GenerationInputStageResultSchema=z.strictObject({contractVersion:z.literal(1),scope:GenerationScopeSchema,linkId:StableId,commandDigest:WorkbenchDraftHashSchema,inputs:z.array(GenerationInputReceiptSchema.omit({providerName:true})).max(1),meaning:z.literal('generation_inputs_verified_only')});
export const GenerationConnectionCatalogSchema=z.strictObject({contractVersion:z.literal(1),scope:GenerationScopeSchema,connections:z.array(GenerationConnectionPinSchema).max(32),meaning:z.literal('installed_generation_connections_only'),connectionState:z.literal('not_probed')});
