import {z} from 'zod';
import {IntakeIdSchema} from './trend-intake';

export const ADAPTATION_PRODUCTION_START_BYTES=32768;
const Hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),Revision=z.int().positive().max(Number.MAX_SAFE_INTEGER),Amount=z.int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const AdaptationProductionChunkLimitsSchema=z.strictObject({maxCharacters:z.int().min(2).max(20000),maxBytes:z.int().min(4).max(60000)});
const Preset=z.strictObject({digest:Hash,label:z.string().min(1).max(200).refine(value=>value.isWellFormed()&&!value.includes('\0'))});
export const AdaptationProductionStartCapabilitiesSchema=z.strictObject({contractVersion:z.literal(1),projectKey:IntakeIdSchema,enabled:z.boolean(),canStart:z.boolean(),authorId:IntakeIdSchema.nullable(),biblePreset:Preset.nullable(),outlinePreset:Preset.nullable()}).refine(value=>!value.canStart||value.enabled&&value.authorId!==null&&value.biblePreset!==null&&value.outlinePreset!==null);
export const AdaptationProductionPreparationQuerySchema=z.strictObject({documentId:IntakeIdSchema,kind:z.enum(['novel','script']),expectedRevision:Revision,expectedSourceDigest:Hash,briefId:IntakeIdSchema,expectedBriefRevision:Revision,expectedBriefDigest:Hash,chunkLimits:AdaptationProductionChunkLimitsSchema});
export type AdaptationProductionPreparationQuery=z.infer<typeof AdaptationProductionPreparationQuerySchema>;
export const AdaptationProductionStartCommandSchema=AdaptationProductionPreparationQuerySchema.extend({productionId:IntakeIdSchema,expectedBiblePresetDigest:Hash,expectedOutlinePresetDigest:Hash,expectedPreparationDigest:Hash});
export type AdaptationProductionStartCommand=z.infer<typeof AdaptationProductionStartCommandSchema>;
const Source=z.strictObject({documentId:IntakeIdSchema,kind:z.enum(['novel','script']),revision:Revision,sourceDigest:Hash});
const Brief=z.strictObject({briefId:IntakeIdSchema,revision:Revision,digest:Hash});
const Reservation=z.strictObject({currency:z.string().regex(/^[A-Z]{3}$(?![\s\S])/),tokens:Amount,costMicros:Amount,tokenLimit:Amount,costLimitMicros:Amount}).refine(value=>value.tokens<=value.tokenLimit&&value.costMicros<=value.costLimitMicros);
export const AdaptationProductionPreparationSchema=z.strictObject({contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema,
  source:Source,outlineBrief:Brief,episodeCount:z.int().min(1).max(100),totalCharacters:Revision.max(16_000_000),totalChunks:z.int().min(1).max(4096),planDigest:Hash,chunkLimits:AdaptationProductionChunkLimitsSchema,
  biblePresetDigest:Hash,outlinePresetDigest:Hash,bibleReservation:Reservation,outlineReservation:Reservation,
  sourceStatus:z.literal('whole_source_preparation'),observation:z.literal('snapshot_at_read'),readOnly:z.literal(true),preparationDigest:Hash,
});
export type AdaptationProductionPreparation=z.infer<typeof AdaptationProductionPreparationSchema>;
export const AdaptationProductionStartReceiptSchema=z.strictObject({contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,authorId:IntakeIdSchema,productionId:IntakeIdSchema,intentDigest:Hash,commandDigest:Hash,
  bibleRunId:IntakeIdSchema,outlineRunId:IntakeIdSchema,source:Source,outlineBrief:Brief,chunkLimits:AdaptationProductionChunkLimitsSchema,
  preparationDigest:Hash,biblePresetDigest:Hash,outlinePresetDigest:Hash,
  sourceStatus:z.literal('stored_production_intent'),dispatch:z.literal('not_requested'),humanReview:z.literal('not_loaded'),nativeAdoption:z.literal('not_loaded'),registeredAt:z.literal('not_recorded'),receiptDigest:Hash,
}).refine(value=>value.bibleRunId!==value.outlineRunId);
export type AdaptationProductionStartReceipt=z.infer<typeof AdaptationProductionStartReceiptSchema>;
