import {z} from 'zod';
import {IntakeIdSchema} from './trend-intake';
import {ScreenplayPrepareSourceQuerySchema} from './screenplay-prepare';
import {StableId} from './schema';

const hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),count=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const ScreenplayLaunchPresetSchema=z.strictObject({digest:hash,label:z.string().min(1),execution:z.record(z.string(),z.unknown())});
export const ScreenplayLaunchCapabilitiesSchema=z.strictObject({contractVersion:z.literal(1),projectKey:IntakeIdSchema,enabled:z.boolean(),canStart:z.boolean(),authorId:IntakeIdSchema.nullable(),preset:ScreenplayLaunchPresetSchema.nullable()});
export const ScreenplayLaunchCommandSchema=ScreenplayPrepareSourceQuerySchema.extend({runId:IntakeIdSchema,candidateId:IntakeIdSchema,expectedPackageDigest:hash,expectedContextDigest:hash,expectedPresetDigest:hash,notes:z.string().min(1).max(2000)});
export type ScreenplayLaunchCommand=z.infer<typeof ScreenplayLaunchCommandSchema>;
export const ScreenplayLaunchReceiptSchema=z.strictObject({contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,runId:IntakeIdSchema,candidateId:IntakeIdSchema,runDigest:hash,contextDigest:hash,presetDigest:hash,commandDigest:hash,nativeProjectId:StableId,episodeId:StableId,sourceSnapshotRevision:count.min(1),sourcePackageDigest:hash,actorId:IntakeIdSchema,at:z.iso.datetime({precision:3}),sourceStatus:z.literal('historical_generation_run'),dispatch:z.enum(['not_requested','task','awaiting_review','stale']),task:z.strictObject({taskId:IntakeIdSchema,status:z.enum(['queued','running','waiting','reconciling','succeeded','failed','cancelled'])}).nullable(),humanReview:z.literal('not_loaded'),nativeAdoptionProof:z.literal('not_loaded'),handoffProof:z.literal('not_loaded')}).refine(value=>(value.dispatch==='task')===(value.task!==null));
export type ScreenplayLaunchReceipt=z.infer<typeof ScreenplayLaunchReceiptSchema>;
