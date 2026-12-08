import {z} from 'zod';
import {AnchorCastingPreparationSchema} from './anchor-casting.js';
import {AnchorCastingTaskReferenceSchema} from './anchor-casting-launch.js';
import {AnchorCastingImageSummarySchema} from './anchor-casting-progress.js';

export const CASTING_MATERIALIZATION_COMMAND_BYTES=16_384,CASTING_MATERIALIZATION_RECEIPT_BYTES=32_768;
const p=AnchorCastingPreparationSchema.shape;
/** A selected original, never an upload, filename, directory or declaration of a formal ready Asset. */
export const CastingMaterializationCommandSchema=z.strictObject({reference:AnchorCastingTaskReferenceSchema,candidateId:p.candidates.element.shape.id,archiveDigest:p.digest,assetId:p.candidates.element.shape.id});
export type CastingMaterializationCommand=z.infer<typeof CastingMaterializationCommandSchema>;
/** Actual file readback, not native creation/adoption or an OS power-loss durability guarantee. */
export const CastingMaterializationReceiptSchema=z.strictObject({contractVersion:z.literal(1),command:CastingMaterializationCommandSchema,commandDigest:p.digest,taskId:p.tenantId,storage:z.literal('project_asset_files'),storageConfigurationDigest:p.digest,
  file:z.strictObject({path:z.string().regex(/^camery-casting\/[a-f0-9]{2}\/[a-f0-9]{64}\.(png|jpg|webp)$(?![\s\S])/),sha256:p.digest,mime_type:AnchorCastingImageSummarySchema.shape.mime}),bytes:z.int().positive().max(67_108_864),image:AnchorCastingImageSummarySchema,
  materializationState:z.literal('file_observed'),nativeEffect:z.literal('not_requested'),adoptionEffect:z.literal('not_requested'),digest:p.digest
});
export type CastingMaterializationReceipt=z.infer<typeof CastingMaterializationReceiptSchema>;
