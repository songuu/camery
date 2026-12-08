import {z} from 'zod';
import {IntakeIdSchema} from './trend-intake';
import {SharedCandidateValueReferenceSchema} from './shared-candidates';
import {ContinuityLedgerSchema} from './continuity-schema';
const stable=z.string().regex(/^[0-7][0-9A-HJKMNP-TV-Z]{25}$(?![\s\S])/),hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),count=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const ContinuityNextQuerySchema=z.strictObject({candidateId:stable});
export type ContinuityNextQuery=z.infer<typeof ContinuityNextQuerySchema>;
/** The actual current resolver selected this exact predecessor for this exact next episode at the captured snapshot. */
export const ContinuityNextHeaderSchema=z.strictObject({contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,nativeProjectId:stable,candidateId:stable,sourceEpisodeId:stable,nextEpisode:z.strictObject({id:stable,number:count.min(2).max(100),title:z.string().min(1),targetSeconds:z.number().finite().positive()}),snapshotRevision:count.min(1),writeVersion:count.min(1),packageDigest:hash,contextDigest:hash,constraintDigest:hash,previous:z.strictObject({changeId:stable,sourceCandidateId:IntakeIdSchema,proofDigest:hash,snapshot:z.strictObject({id:stable,version:count.min(1)}),adoptedRevision:count.min(1)}),sections:z.strictObject({source:SharedCandidateValueReferenceSchema,previous:SharedCandidateValueReferenceSchema,context:SharedCandidateValueReferenceSchema}),sourceStatus:z.literal('captured_next_episode_constraints'),screenplayReadiness:z.literal('not_checked'),humanHandoffConfirmed:z.literal(false),modelStarted:z.literal(false)}).refine(value=>value.previous.changeId===value.candidateId&&value.nextEpisode.id!==value.sourceEpisodeId);
export type ContinuityNextHeader=z.infer<typeof ContinuityNextHeaderSchema>;
/** Original native predecessor v2, selected by the actual next-episode resolver, without changing its wire body. */
export const CONTINUITY_NEXT_PREVIOUS_BYTES=4_194_304;
export const ContinuityNextPreviousSchema=z.strictObject({previous:z.strictObject({version:z.literal(2),id:IntakeIdSchema,digest:hash,scope:z.strictObject({tenantId:IntakeIdSchema,projectId:IntakeIdSchema}),target:z.strictObject({tenantId:stable,projectId:stable}),snapshot:z.strictObject({id:stable,version:count.min(1)}),changeId:stable,adoptedRevision:count.min(1),ledger:ContinuityLedgerSchema,origin:z.strictObject({reviewDigest:hash,bindingDigest:hash})})});
export type ContinuityNextPrevious=z.infer<typeof ContinuityNextPreviousSchema>;
export const ContinuityNextValueQuerySchema=ContinuityNextQuerySchema.extend({expectedConstraintDigest:hash,section:z.enum(['source','previous','context']),expectedDigest:hash,cursor:z.string().min(1).max(4096).optional(),limit:count.min(256).max(262144).optional()});
export type ContinuityNextValueQuery=z.infer<typeof ContinuityNextValueQuerySchema>;
export const ContinuityNextValuePageSchema=z.strictObject({contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,candidateId:stable,constraintDigest:hash,section:z.enum(['source','previous','context']),digest:hash,total:count.min(1).max(67108864),offset:count,data:z.string().min(1).max(349526).regex(/^[A-Za-z0-9_-]+$(?![\s\S])/),nextCursor:z.string().min(1).max(4096).nullable()});
/** A navigation address from an explicitly loaded constraint header; it never carries credentials or write authority. */
export const ContinuityNextNavigationSchema=z.strictObject({nativeProjectId:stable,episodeId:stable,snapshotRevision:count.min(1),ledgerCandidateId:stable,constraintDigest:hash});
export type ContinuityNextNavigation=z.infer<typeof ContinuityNextNavigationSchema>;
