import {z} from 'zod';
import {StableId} from './legacy/v05-schema.js';
import {WorkbenchExpectationSchema} from './workbench.js';
import {VoiceCastingPreparationSchema} from './voice-casting.js';
import {VoiceCastingMaterializationCommandSchema,VoiceCastingMaterializationReceiptSchema} from './voice-casting-materialization.js';

export const VOICE_CASTING_SELECTION_COMMAND_BYTES=32_768,VOICE_CASTING_SELECTION_EVIDENCE_BYTES=65_536;
const Text=z.string().min(1).max(500).refine(value=>value.trim().length>0&&value.isWellFormed()&&!value.includes('\0'));
export const VoiceCastingSelectionCommandSchema=WorkbenchExpectationSchema.extend({applicationId:VoiceCastingPreparationSchema.shape.tenantId,expectedProjectId:StableId,materialization:VoiceCastingMaterializationCommandSchema,lockId:StableId,lockReason:Text});
export type VoiceCastingSelectionCommand=z.infer<typeof VoiceCastingSelectionCommandSchema>;
/** Host-only immutable source evidence. A client recovery file cannot provide native adoption authority. */
export const VoiceCastingSelectionEvidenceSchema=z.strictObject({contractVersion:z.literal(1),command:VoiceCastingSelectionCommandSchema,materialization:VoiceCastingMaterializationReceiptSchema,basePackageDigest:VoiceCastingPreparationSchema.shape.digest});
export type VoiceCastingSelectionEvidence=z.infer<typeof VoiceCastingSelectionEvidenceSchema>;
