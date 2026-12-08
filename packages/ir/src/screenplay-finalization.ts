import {z} from 'zod';
import {IntakeIdSchema} from './trend-intake';
export {ScreenplayPrepareCommandSchema as ScreenplayFinalizeCommandSchema,ScreenplayCandidateSchema as ScreenplayFinalizeReceiptSchema} from './screenplay-adoption';
export type {ScreenplayPrepareCommand as ScreenplayFinalizeCommand,ScreenplayCandidate as ScreenplayFinalizeReceipt} from './screenplay-adoption';

/** Preparing a complete native episode candidate is distinct from adoption and ledger handoff. */
export const ScreenplayFinalizationCapabilitiesSchema=z.strictObject({contractVersion:z.literal(1),projectKey:IntakeIdSchema,enabled:z.boolean(),canPrepare:z.boolean(),reason:z.enum(['not_configured','preparations_disabled','role_read_only']).nullable()}).refine(value=>value.canPrepare===(value.reason===null)&&(!value.canPrepare||value.enabled));
export type ScreenplayFinalizationCapabilities=z.infer<typeof ScreenplayFinalizationCapabilitiesSchema>;
