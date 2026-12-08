import {z} from 'zod';
import {IntakeIdSchema} from './trend-intake';
import {WorkbenchExpectationSchema,WorkbenchSelectionSchema} from './workbench';
import {SharedCandidateSelectorSchema,SharedCandidateSourceKindSchema,SharedCandidateEvidenceQuerySchema} from './shared-candidates';

export const SharedCandidateCapabilitiesSchema=z.strictObject({contractVersion:z.literal(2),projectKey:IntakeIdSchema,enabled:z.boolean(),canPrepareSelection:z.boolean(),sourceKinds:z.array(SharedCandidateSourceKindSchema).max(5),reason:z.enum(['not_configured','preparations_disabled','role_read_only']).nullable(),canDecide:z.boolean().default(false),decisionsReason:z.enum(['not_configured','decisions_disabled','role_read_only']).nullable().default('decisions_disabled')});
export const SharedCandidateReadAddressSchema=SharedCandidateSelectorSchema.extend(WorkbenchExpectationSchema.shape);
export const SharedCandidateEvidenceAddressSchema=SharedCandidateSelectorSchema.extend(SharedCandidateEvidenceQuerySchema.shape);
export const SharedCandidateSelectionAddressSchema=SharedCandidateSelectorSchema.extend({command:WorkbenchSelectionSchema});
export type SharedCandidateSelectionAddress=z.infer<typeof SharedCandidateSelectionAddressSchema>;
