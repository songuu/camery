import {z} from 'zod';
import {AppearanceRecognitionSourceSchema,AppearanceRecognitionQuerySchema} from './appearance-recognition.js';

export const APPEARANCE_RECOGNITION_WORKFLOW='appearance.recognize-stage',APPEARANCE_RECOGNITION_WORKFLOW_VERSION=1;
export const APPEARANCE_RECOGNITION_LAUNCH_BYTES=65_536;
const s=AppearanceRecognitionSourceSchema.shape,StableId=AppearanceRecognitionQuerySchema.shape.episodeId,Hash=s.digest;
const Pin=z.strictObject({id:z.string().regex(/^[a-z][a-z0-9.-]{0,79}$(?![\s\S])/),version:z.string().regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$(?![\s\S])/),digest:Hash});
export const AppearanceRecognitionStartCommandSchema=z.strictObject({runId:StableId,source:AppearanceRecognitionQuerySchema,expectedSourceDigest:Hash,profileId:z.string().regex(/^[a-z][a-z0-9.-]{0,79}$(?![\s\S])/),expectedProfileDigest:Hash});
export type AppearanceRecognitionStartCommand=z.infer<typeof AppearanceRecognitionStartCommandSchema>;
export const AppearanceRecognitionTaskReferenceSchema=z.strictObject({contractVersion:z.literal(1),tenantId:s.tenantId,projectKey:s.projectKey,subjectId:s.subjectId,authorId:StableId,nativeTenantId:StableId,nativeProjectId:StableId,runId:StableId,runDigest:Hash});
export type AppearanceRecognitionTaskReference=z.infer<typeof AppearanceRecognitionTaskReferenceSchema>;
export const AppearanceRecognitionLaunchReceiptSchema=z.strictObject({contractVersion:z.literal(1),tenantId:s.tenantId,projectKey:s.projectKey,subjectId:s.subjectId,authorId:StableId,command:AppearanceRecognitionStartCommandSchema,commandDigest:Hash,sourceDigest:Hash,contextDigest:Hash,profileDigest:Hash,method:Pin,createdAt:z.iso.datetime({precision:3}),reference:AppearanceRecognitionTaskReferenceSchema,
  task:z.strictObject({id:s.projectKey,workflow:z.literal(APPEARANCE_RECOGNITION_WORKFLOW),version:z.literal(APPEARANCE_RECOGNITION_WORKFLOW_VERSION),maxAttempts:z.literal(1),initialStatus:z.literal('queued'),currentStatus:z.literal('not_loaded')}),
  budget:z.strictObject({allocationId:s.projectKey,agent:Pin,currency:z.string().regex(/^[A-Z]{3}$(?![\s\S])/),reservedSteps:z.literal(1),reservedTokens:z.int().positive().max(Number.MAX_SAFE_INTEGER),reservedCostMicros:z.int().nonnegative().max(Number.MAX_SAFE_INTEGER),stateAtLaunch:z.literal('held'),currentState:z.literal('not_loaded')}),
  queueAcceptance:z.literal('committed'),recognitionStateAtLaunch:z.literal('not_started'),reviewStateAtLaunch:z.literal('not_reviewed'),nativeEffect:z.literal('not_requested'),mediaEffect:z.literal('not_requested'),digest:Hash,
});
export type AppearanceRecognitionLaunchReceipt=z.infer<typeof AppearanceRecognitionLaunchReceiptSchema>;
