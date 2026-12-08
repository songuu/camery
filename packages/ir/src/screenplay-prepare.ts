import {z} from 'zod';
import {IntakeIdSchema} from './trend-intake';
import {SharedCandidateValueReferenceSchema} from './shared-candidates';

export const SCREENPLAY_PREPARE_COMMAND_BYTES=8388608;
export const SCREENPLAY_PREPARE_SOURCE_BYTES=67108864;
const hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),count=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),stable=z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$(?![\s\S])/),cursor=z.string().min(1).max(4096);
const record=z.record(z.string(),z.unknown());
/** Native project is a comparison hint. Only the host identity binding chooses the write target. */
export const ScreenplayPrepareSourceQuerySchema=z.strictObject({nativeProjectId:stable,episodeId:stable,expectedSnapshotRevision:count.min(1),rules:record});
export type ScreenplayPrepareSourceQuery=z.infer<typeof ScreenplayPrepareSourceQuerySchema>;
export const ScreenplayPrepareCapabilitiesSchema=z.strictObject({contractVersion:z.literal(1),projectKey:IntakeIdSchema,enabled:z.boolean(),canPrepare:z.boolean()});
export const ScreenplayPrepareSourceSchema=z.strictObject({contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,nativeProjectId:stable,episode:z.strictObject({id:stable,number:count.min(1),title:z.string(),targetSeconds:z.number().positive().finite()}),snapshotRevision:count.min(1),packageDigest:hash,contextDigest:hash,rulesDigest:hash,sourceDigest:hash,sections:z.strictObject({source:SharedCandidateValueReferenceSchema,context:SharedCandidateValueReferenceSchema,previous:SharedCandidateValueReferenceSchema}),sourceStatus:z.literal('current_preparation_source'),nativeAdoptionProof:z.literal('not_loaded'),handoffProof:z.literal('not_loaded')});
export type ScreenplayPrepareSource=z.infer<typeof ScreenplayPrepareSourceSchema>;
export const ScreenplayPrepareValueQuerySchema=ScreenplayPrepareSourceQuerySchema.extend({expectedSourceDigest:hash,section:z.enum(['source','context','previous']),expectedDigest:hash,cursor:cursor.optional(),limit:count.min(256).max(262144).optional()});
export type ScreenplayPrepareValueQuery=z.infer<typeof ScreenplayPrepareValueQuerySchema>;
export const ScreenplayPrepareValuePageSchema=z.strictObject({contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,sourceDigest:hash,section:z.enum(['source','context','previous']),digest:hash,total:count.min(1).max(SCREENPLAY_PREPARE_SOURCE_BYTES),offset:count,data:z.string().min(1).max(349526).regex(/^[A-Za-z0-9_-]+$(?![\s\S])/),nextCursor:cursor.nullable()});
export const ScreenplayPrepareCommandSchema=ScreenplayPrepareSourceQuerySchema.extend({candidateId:IntakeIdSchema,expectedPackageDigest:hash,expectedContextDigest:hash,draft:record});
export type ScreenplayPrepareCommand=z.infer<typeof ScreenplayPrepareCommandSchema>;
/** Stored preparation is a candidate, not human review, adoption or handoff. */
export const ScreenplayPrepareReceiptSchema=z.strictObject({contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,candidateId:IntakeIdSchema,nativeProjectId:stable,episodeId:stable,snapshotRevision:count.min(1),packageDigest:hash,contextDigest:hash,preparationDigest:hash,candidateDigest:hash,commandDigest:hash,draftDigest:hash,actorId:IntakeIdSchema,at:z.iso.datetime({precision:3}),baseCurrentness:z.enum(['current','changed']),sourceStatus:z.literal('historical_integrity'),nativeAdoptionProof:z.literal('not_loaded'),handoffProof:z.literal('not_loaded')});
export type ScreenplayPrepareReceipt=z.infer<typeof ScreenplayPrepareReceiptSchema>;
