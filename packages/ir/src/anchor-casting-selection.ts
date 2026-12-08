import {z} from 'zod';
import {StableId} from './legacy/v05-schema.js';
import {WorkbenchExpectationSchema} from './workbench.js';
import {CastingMaterializationCommandSchema,CastingMaterializationReceiptSchema} from './anchor-casting-materialization.js';
import {AnchorCastingPreparationSchema} from './anchor-casting.js';

export const CASTING_SELECTION_COMMAND_BYTES=32_768,CASTING_SELECTION_EVIDENCE_BYTES=65_536;
const Text=z.string().min(1).max(500).refine(value=>value.trim().length>0&&value.isWellFormed()&&!value.includes('\0'));
/** Client fixes the proposed Asset and lock identities; host-only operation/change IDs remain outside the command. */
export const CastingSelectionCommandSchema=WorkbenchExpectationSchema.extend({applicationId:AnchorCastingPreparationSchema.shape.tenantId,expectedProjectId:StableId,materialization:CastingMaterializationCommandSchema,lockId:StableId,lockReason:Text,appearanceReferenceId:StableId.optional()});
export type CastingSelectionCommand=z.infer<typeof CastingSelectionCommandSchema>;
/** Private native-intent evidence. A local receipt cannot supply this authority to the public generic manual route. */
export const CastingSelectionEvidenceSchema=z.strictObject({contractVersion:z.literal(1),command:CastingSelectionCommandSchema,materialization:CastingMaterializationReceiptSchema,basePackageDigest:AnchorCastingPreparationSchema.shape.digest});
export type CastingSelectionEvidence=z.infer<typeof CastingSelectionEvidenceSchema>;
