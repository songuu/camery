import {z} from 'zod';
import {StableId} from './legacy/v05-schema.js';
import {GenerationScopeSchema} from './integration-generation.js';
import {WorkbenchDraftHashSchema} from './workbench-author-types.js';

export const GENERATION_ADMISSION_BYTES=16384;
export const GenerationAdmissionEstimateSchema=z.strictObject({contractVersion:z.literal(1),scope:GenerationScopeSchema,preparationId:StableId,requestDigest:WorkbenchDraftHashSchema,connectionDigest:WorkbenchDraftHashSchema,priceDigest:WorkbenchDraftHashSchema,currency:z.string().regex(/^[A-Z]{3}$(?![\s\S])/),reservedMicros:z.string().regex(/^(?:0|[1-9][0-9]{0,15})$(?![\s\S])/).refine(value=>BigInt(value)<=BigInt(Number.MAX_SAFE_INTEGER)),maximumOutputImages:z.int().min(1).max(8),expiresAt:z.iso.datetime({precision:3}),meaning:z.literal('generation_admission_estimate_only'),budgetState:z.literal('not_reserved'),digest:WorkbenchDraftHashSchema});
export type GenerationAdmissionEstimate=z.infer<typeof GenerationAdmissionEstimateSchema>;
