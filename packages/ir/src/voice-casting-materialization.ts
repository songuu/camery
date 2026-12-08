import {z} from 'zod';
import {VoiceCastingPreparationSchema} from './voice-casting.js';
import {VoiceCastingTaskReferenceSchema} from './voice-casting-launch.js';
import {VoiceCastingAudioSummarySchema} from './voice-casting-media.js';

export const VOICE_CASTING_MATERIALIZATION_COMMAND_BYTES=16_384,VOICE_CASTING_MATERIALIZATION_RECEIPT_BYTES=32_768;
const p=VoiceCastingPreparationSchema.shape;
/** One selected original; no caller file path, upload or assertion of a formal ready Asset. */
export const VoiceCastingMaterializationCommandSchema=z.strictObject({reference:VoiceCastingTaskReferenceSchema,candidateId:p.candidates.element.shape.id,archiveDigest:p.digest,assetId:p.candidates.element.shape.id});
export type VoiceCastingMaterializationCommand=z.infer<typeof VoiceCastingMaterializationCommandSchema>;
/** Actual original project-file readback only. Native creation, adoption and power-loss durability are separate. */
export const VoiceCastingMaterializationReceiptSchema=z.strictObject({contractVersion:z.literal(1),command:VoiceCastingMaterializationCommandSchema,commandDigest:p.digest,taskId:p.tenantId,storage:z.literal('project_asset_files'),storageConfigurationDigest:p.digest,file:z.strictObject({path:z.string().regex(/^camery-voice\/[a-f0-9]{2}\/[a-f0-9]{64}\.wav$(?![\s\S])/),sha256:p.digest,mime_type:z.literal('audio/wav')}),bytes:z.int().min(44).max(67_108_864),audio:VoiceCastingAudioSummarySchema,materializationState:z.literal('file_observed'),nativeEffect:z.literal('not_requested'),adoptionEffect:z.literal('not_requested'),digest:p.digest})
  .refine(value=>value.file.sha256===value.audio.sha256&&value.bytes===value.audio.bytes&&value.audio.peakMagnitude>0&&value.file.path===`camery-voice/${value.file.sha256.slice(0,2)}/${value.file.sha256}.wav`);
export type VoiceCastingMaterializationReceipt=z.infer<typeof VoiceCastingMaterializationReceiptSchema>;
