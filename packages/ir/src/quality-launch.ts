import {z} from 'zod';
import {IntakeIdSchema as id} from './trend-intake';
import {StableId} from './schema';
const hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),count=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),variant=z.enum(['candidate','reviewed']);
export const QualityLaunchSourceQuerySchema=z.strictObject({kind:z.enum(['outline','screenplay']),objectId:id,variant});
export type QualityLaunchSourceQuery=z.infer<typeof QualityLaunchSourceQuerySchema>;
export const QualityNativeFinalizationSchema=z.strictObject({target:z.strictObject({tenantId:StableId,projectId:StableId}),changeId:StableId,expectedReceiptDigest:hash});
export const QualityLaunchSourceSchema=z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('outline'),runId:id,variant,expectedRunDigest:hash,expectedCandidateDigest:hash,expectedReviewDigest:hash.nullable()}),
  z.strictObject({kind:z.literal('screenplay'),candidateId:id,variant,expectedPreparationDigest:hash,expectedReviewDigest:hash.nullable(),finalization:QualityNativeFinalizationSchema.optional()}),
]).refine(value=>(value.variant==='candidate')===(value.expectedReviewDigest===null)&&(value.kind!=='screenplay'||value.finalization===undefined||value.variant==='reviewed'));
export type QualityLaunchSource=z.infer<typeof QualityLaunchSourceSchema>;
export const QualityLaunchSourceResultSchema=z.strictObject({contractVersion:z.literal(1),tenantId:id,projectKey:id,source:QualityLaunchSourceSchema,currentness:z.literal('not_checked'),finalization:z.literal('not_requested'),readOnly:z.literal(true)}).refine(value=>value.source.kind!=='screenplay'||value.source.finalization===undefined);
export const QualityNativeSourceQuerySchema=z.strictObject({nativeProjectId:StableId,episodeId:StableId,scriptChangeId:StableId,expectedScriptDigest:hash});
export type QualityNativeSourceQuery=z.infer<typeof QualityNativeSourceQuerySchema>;
export const QualityNativeSourceCapabilitiesSchema=z.strictObject({contractVersion:z.literal(1),projectKey:id,enabled:z.boolean(),readOnly:z.literal(true)});
export const QualityNativeSourceResultSchema=z.strictObject({contractVersion:z.literal(1),tenantId:id,projectKey:id,subjectId:id,nativeProjectId:StableId,packageId:StableId,episodeId:StableId,scriptChangeId:StableId,scriptDigest:hash,adoptedRevision:count.min(1),source:QualityLaunchSourceSchema,handoffState:z.enum(['ledger_pending','handoff_ready']),currentness:z.literal('handoff_replayed_at_read'),sourceStatus:z.literal('native_screenplay_adoption'),readOnly:z.literal(true)}).refine(value=>value.source.kind==='screenplay'&&value.source.variant==='reviewed'&&value.source.finalization!==undefined&&value.source.finalization.target.projectId===value.nativeProjectId&&value.source.finalization.changeId===value.scriptChangeId&&value.source.finalization.expectedReceiptDigest===value.scriptDigest);
export type QualityNativeSourceResult=z.infer<typeof QualityNativeSourceResultSchema>;
const budget=z.strictObject({tokens:count,costMicros:count});
export const QualityLaunchCapabilitiesSchema=z.strictObject({contractVersion:z.literal(1),projectKey:id,enabled:z.boolean(),canStart:z.boolean(),authorId:id.nullable(),preset:z.strictObject({digest:hash,policy:z.strictObject({id,revision:count.min(1),label:z.string().min(1).max(120),guidanceStatus:z.literal('unvalidated'),configuration:z.strictObject({digest:hash,json:z.string().min(1).max(262144)}).optional()}),reviewers:z.array(z.strictObject({phase:z.enum(['story','continuity','production']),label:z.string().min(1).max(200),modelIdentity:z.string().min(1).max(200),currency:z.string().regex(/^[A-Z]{3}$(?![\s\S])/),reservation:budget,limits:budget.extend({steps:count})})).length(3)}).nullable()});
export const QualityLaunchCommandSchema=z.strictObject({runId:id,expectedPresetDigest:hash,source:QualityLaunchSourceSchema});
export type QualityLaunchCommand=z.infer<typeof QualityLaunchCommandSchema>;
export const QualityLaunchReceiptSchema=z.strictObject({contractVersion:z.literal(1),tenantId:id,projectKey:id,runId:id,runDigest:hash,commandDigest:hash,presetDigest:hash,actorId:id,at:z.iso.datetime({precision:3}),initialStatus:z.string().min(1).max(128),source:z.strictObject({kind:z.enum(['outline','screenplay']),objectId:id,variant,digest:hash}),sourceStatus:z.literal('historical_quality_run'),dispatch:z.literal('not_requested'),requiresHumanReview:z.literal(true),mediaQualityVerified:z.literal(false),legalClearance:z.literal(false)});
export type QualityLaunchReceipt=z.infer<typeof QualityLaunchReceiptSchema>;
