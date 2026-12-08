import {z} from 'zod';
import {IntakeIdSchema} from './trend-intake';
import {StableId} from './schema';
import {CandidateReceiptQuerySchema} from './candidate-receipts';
import {ScreenplayHandoffSchema} from './screenplay-adoption';
import {WorkbenchExpectationSchema} from './workbench';
import {SharedCandidateSelectorSchema,SharedCandidateAdoptCommandSchema,SharedCandidateRejectCommandSchema} from './shared-candidates';

const address=SharedCandidateSelectorSchema.extend({requestId:IntakeIdSchema});
export const SharedCandidateDecisionSchema=z.discriminatedUnion('action',[
  address.extend({action:z.literal('adopt'),command:SharedCandidateAdoptCommandSchema}),
  address.extend({action:z.literal('reject'),command:SharedCandidateRejectCommandSchema}),
]);
export type SharedCandidateDecision=z.infer<typeof SharedCandidateDecisionSchema>;
export const SharedCandidateReceiptAddressSchema=SharedCandidateSelectorSchema.extend({command:CandidateReceiptQuerySchema});
export type SharedCandidateReceiptAddress=z.infer<typeof SharedCandidateReceiptAddressSchema>;
export const SharedCandidateHandoffQuerySchema=SharedCandidateSelectorSchema.extend({sourceKind:z.literal('screenplay'),...WorkbenchExpectationSchema.shape});
export type SharedCandidateHandoffQuery=z.infer<typeof SharedCandidateHandoffQuerySchema>;
export const SharedCandidateHandoffSchema=z.strictObject({contractVersion:z.literal(2),projectKey:IntakeIdSchema,projectId:StableId,candidateId:StableId,sourceKind:z.literal('screenplay'),snapshotRevision:WorkbenchExpectationSchema.shape.expectedSnapshotRevision,writeVersion:WorkbenchExpectationSchema.shape.expectedWriteVersion,handoff:ScreenplayHandoffSchema})
  .refine(value=>value.handoff.projectKey===value.projectKey&&value.handoff.candidateId===value.candidateId,{message:'Handoff must match the actual source address'});
export type SharedCandidateHandoff=z.infer<typeof SharedCandidateHandoffSchema>;
