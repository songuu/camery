import {z} from 'zod';
import {VoiceCastingPreparationSchema} from './voice-casting.js';

export const VOICE_CASTING_LAUNCH_BYTES=65_536;
export const VOICE_CASTING_WORKFLOW='voice.casting' as const;
export const VOICE_CASTING_WORKFLOW_VERSION=1 as const;
const p=VoiceCastingPreparationSchema.shape,Hash=p.digest,Id=p.preparationId;
export const VoiceCastingLaunchCommandSchema=z.strictObject({launchId:Id,preparationId:Id,expectedRecordDigest:Hash,expectedPreparationDigest:Hash});
export type VoiceCastingLaunchCommand=z.infer<typeof VoiceCastingLaunchCommandSchema>;
export const VoiceCastingTaskReferenceSchema=z.strictObject({contractVersion:z.literal(1),tenantId:p.tenantId,projectKey:p.projectKey,subjectId:p.subjectId,authorId:p.authorId,nativeTenantId:p.source.shape.nativeTenantId,nativeProjectId:p.source.shape.projectId,launchId:Id,preparationId:Id,recordDigest:Hash,preparationDigest:Hash});
export type VoiceCastingTaskReference=z.infer<typeof VoiceCastingTaskReferenceSchema>;
/** Historical queue/quota acknowledgement only. No current execution, audio or settled-price claim. */
export const VoiceCastingLaunchReceiptSchema=z.strictObject({contractVersion:z.literal(1),tenantId:p.tenantId,projectKey:p.projectKey,subjectId:p.subjectId,authorId:p.authorId,command:VoiceCastingLaunchCommandSchema,commandDigest:Hash,createdAt:z.iso.datetime({precision:3}),sourceCheckedAt:z.iso.datetime({precision:3}),reference:VoiceCastingTaskReferenceSchema,
  task:z.strictObject({id:p.tenantId,workflow:z.literal(VOICE_CASTING_WORKFLOW),version:z.literal(VOICE_CASTING_WORKFLOW_VERSION),maxAttempts:z.literal(1),initialStatus:z.literal('queued'),currentStatus:z.literal('not_loaded')}),
  budget:z.strictObject({allocationId:p.tenantId,agent:p.profile.shape.mode,currency:p.budgetCap.shape.currency,reservedMicros:p.budgetCap.shape.maximumMicros,maxSteps:z.int().min(1).max(8),maxTokens:z.literal(0),stateAtLaunch:z.literal('held'),currentState:z.literal('not_loaded')}),
  queueAcceptance:z.literal('committed'),executionStateAtLaunch:z.literal('not_started'),mediaStateAtLaunch:z.literal('not_generated'),sourceStatus:z.literal('historical_launch'),authorizationProof:z.literal('declaration_only'),digest:Hash
});
export type VoiceCastingLaunchReceipt=z.infer<typeof VoiceCastingLaunchReceiptSchema>;
