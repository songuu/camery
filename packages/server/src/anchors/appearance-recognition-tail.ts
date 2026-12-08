import {z} from 'zod';
import {AppearanceRecognitionTaskReferenceSchema} from '@camery/ir/appearance-recognition-run';

/** Internal evidence returned only after observing the actual task and complete decision journal. */
export const AppearanceRecognitionTailProofSchema=z.strictObject({
  reference:AppearanceRecognitionTaskReferenceSchema,taskId:AppearanceRecognitionTaskReferenceSchema.shape.projectKey,
  expectedFence:z.int().nonnegative().max(Number.MAX_SAFE_INTEGER-2),generatedDigest:AppearanceRecognitionTaskReferenceSchema.shape.runDigest,
  completedExternal:z.strictObject({key:z.literal('agent.0.decision'),fingerprint:AppearanceRecognitionTaskReferenceSchema.shape.runDigest,outputFingerprint:AppearanceRecognitionTaskReferenceSchema.shape.runDigest}),
});
export type AppearanceRecognitionTailProof=z.infer<typeof AppearanceRecognitionTailProofSchema>;
export type AppearanceRecognitionTailObservation={state:'known_paid_tail';proof:AppearanceRecognitionTailProof}|{state:'not_failed';status:string}|{state:'manual_required';reason:'EXTERNAL_OUTCOME_UNKNOWN'|'BUDGET_NOT_HELD'|'RECORDED_COMPLETION_REQUIRED'|'RECORDED_PROPOSAL_INVALID'|'COMPLETE_PREFIX_REQUIRED'|'QUOTE_EXCEEDED'|'REPLAYABLE_TAIL_REQUIRED'};
