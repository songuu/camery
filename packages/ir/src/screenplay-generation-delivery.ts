import {z} from 'zod';
import {IntakeIdSchema} from './trend-intake';
import {StableId} from './schema';

const hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
export const ScreenplayGenerationDeliveryCapabilitiesSchema=z.strictObject({contractVersion:z.literal(1),projectKey:IntakeIdSchema,enabled:z.boolean(),canDeliver:z.boolean()});
export const ScreenplayGenerationDeliveryCommandSchema=z.strictObject({runId:IntakeIdSchema,candidateId:IntakeIdSchema,expectedRunDigest:hash,expectedGeneratedDigest:hash});
export type ScreenplayGenerationDeliveryCommand=z.infer<typeof ScreenplayGenerationDeliveryCommandSchema>;
/** Original candidate delivery only; this is neither human review nor native adoption. */
export const ScreenplayGenerationDeliveryReceiptSchema=z.strictObject({contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,runId:IntakeIdSchema,candidateId:IntakeIdSchema,nativeProjectId:StableId,episodeId:StableId,runDigest:hash,generatedDigest:hash,preparationDigest:hash,deliveryDigest:hash,commandDigest:hash,actorId:IntakeIdSchema,at:z.iso.datetime({precision:3}),sourceStatus:z.literal('historical_generation_delivery'),humanReview:z.literal('not_loaded'),nativeAdoptionProof:z.literal('not_loaded'),handoffProof:z.literal('not_loaded')});
export type ScreenplayGenerationDeliveryReceipt=z.infer<typeof ScreenplayGenerationDeliveryReceiptSchema>;
