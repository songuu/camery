import {z} from 'zod';
import {AnchorCastingPreparationSchema} from './anchor-casting.js';

export const ANCHOR_CASTING_LAUNCH_BYTES=65_536;
export const ANCHOR_CASTING_WORKFLOW='anchor.casting' as const;
export const ANCHOR_CASTING_WORKFLOW_VERSION=1 as const;
const p=AnchorCastingPreparationSchema.shape,Hash=p.digest,StableId=p.preparationId;
export const AnchorCastingLaunchCommandSchema=z.strictObject({launchId:StableId,preparationId:StableId,expectedRecordDigest:Hash,expectedPreparationDigest:Hash});
export type AnchorCastingLaunchCommand=z.infer<typeof AnchorCastingLaunchCommandSchema>;
export const AnchorCastingTaskReferenceSchema=z.strictObject({contractVersion:z.literal(1),tenantId:p.tenantId,projectKey:p.projectKey,subjectId:p.subjectId,authorId:p.authorId,nativeTenantId:p.source.shape.nativeTenantId,nativeProjectId:p.source.shape.projectId,launchId:StableId,preparationId:StableId,recordDigest:Hash,preparationDigest:Hash});
export type AnchorCastingTaskReference=z.infer<typeof AnchorCastingTaskReferenceSchema>;
const Budget=z.strictObject({allocationId:p.tenantId,agent:p.profile.shape.mode,currency:p.budgetCap.shape.currency,reservedMicros:p.budgetCap.shape.maximumMicros,maxSteps:z.int().min(1).max(8),maxTokens:z.literal(0),stateAtLaunch:z.literal('held'),currentState:z.literal('not_loaded')});
/** Immutable launch acknowledgement. Initial queue/allocation facts are not current task or media status. */
export const AnchorCastingLaunchReceiptSchema=z.strictObject({contractVersion:z.literal(1),tenantId:p.tenantId,projectKey:p.projectKey,subjectId:p.subjectId,authorId:p.authorId,
  command:AnchorCastingLaunchCommandSchema,commandDigest:Hash,createdAt:z.iso.datetime({precision:3}),reference:AnchorCastingTaskReferenceSchema,
  task:z.strictObject({id:p.tenantId,workflow:z.literal(ANCHOR_CASTING_WORKFLOW),version:z.literal(ANCHOR_CASTING_WORKFLOW_VERSION),maxAttempts:z.literal(1),initialStatus:z.literal('queued'),currentStatus:z.literal('not_loaded')}),
  budget:Budget,queueAcceptance:z.literal('committed'),executionStateAtLaunch:z.literal('not_started'),mediaStateAtLaunch:z.literal('not_generated'),sourceStatus:z.literal('historical_launch'),digest:Hash
});
export type AnchorCastingLaunchReceipt=z.infer<typeof AnchorCastingLaunchReceiptSchema>;
