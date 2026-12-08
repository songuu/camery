import {z} from 'zod';
import {IntakeIdSchema} from './trend-intake';
import {StableId,RevisionRef} from './schema';
import {ScreenplayPrepareSourceQuerySchema} from './screenplay-prepare';
import {ScreenplayLaunchPresetSchema} from './screenplay-launch';
import {ProductionLineageSchema,UpstreamProductionQuerySchema} from './production-lineage';

const hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),revision=z.int().positive().max(Number.MAX_SAFE_INTEGER),episodes=z.int().min(1).max(100),nativeId=StableId.refine(value=>value.length===26);
export const ScreenplayProductionStartCapabilitiesSchema=z.strictObject({contractVersion:z.literal(1),projectKey:IntakeIdSchema,enabled:z.boolean(),canStart:z.boolean(),authorId:IntakeIdSchema.nullable(),preset:ScreenplayLaunchPresetSchema.nullable(),upstreamEnabled:z.boolean().optional()}).refine(value=>(!value.canStart||value.enabled&&value.authorId!==null&&value.preset!==null)&&(!value.upstreamEnabled||value.enabled));
export const ScreenplayProductionSourceQuerySchema=ScreenplayPrepareSourceQuerySchema.extend({episodeCount:episodes,upstream:UpstreamProductionQuerySchema.optional()});
export type ScreenplayProductionSourceQuery=z.infer<typeof ScreenplayProductionSourceQuerySchema>;
const PlannedEpisode=z.strictObject({id:nativeId,version:revision,number:episodes,episodePlan:RevisionRef});
const Outline=z.strictObject({plan:RevisionRef,sourceDigest:hash});
export const ScreenplayProductionSourceSchema=z.strictObject({contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema,nativeProjectId:nativeId,packageId:nativeId,snapshotRevision:revision,packageDigest:hash,contextDigest:hash,rulesDigest:hash,presetDigest:hash,outline:Outline,upstream:ProductionLineageSchema.optional(),plannedEpisodes:z.array(PlannedEpisode).min(1).max(100),sourceStatus:z.literal('current_production_source'),sourceDigest:hash}).refine(value=>(!value.upstream||value.upstream.sourceDigest===value.outline.sourceDigest)&&value.plannedEpisodes.every((row,index)=>row.number===index+1)&&new Set(value.plannedEpisodes.map(row=>row.id)).size===value.plannedEpisodes.length&&new Set(value.plannedEpisodes.map(row=>row.episodePlan.id)).size===value.plannedEpisodes.length);
export type ScreenplayProductionSource=z.infer<typeof ScreenplayProductionSourceSchema>;
export const ScreenplayProductionStartCommandSchema=ScreenplayProductionSourceQuerySchema.extend({productionId:IntakeIdSchema,expectedPackageDigest:hash,expectedContextDigest:hash,expectedPresetDigest:hash,notes:z.string().min(1).max(2000).refine(value=>value.trim().length>0&&value.isWellFormed()&&!value.includes('\0'))});
export type ScreenplayProductionStartCommand=z.infer<typeof ScreenplayProductionStartCommandSchema>;
export const ScreenplayProductionStartReceiptSchema=z.strictObject({contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,productionId:IntakeIdSchema,authorId:IntakeIdSchema,intentDigest:hash,commandDigest:hash,nativeProjectId:nativeId,packageId:nativeId,firstEpisodeId:nativeId,totalEpisodes:episodes,outline:Outline,upstream:ProductionLineageSchema.optional(),sourceSnapshotRevision:revision,sourcePackageDigest:hash,contextDigest:hash,presetDigest:hash,sourceStatus:z.literal('stored_production_intent'),dispatch:z.literal('not_requested'),humanReview:z.literal('not_loaded'),nativeAdoptionProof:z.literal('not_loaded'),handoffProof:z.literal('not_loaded'),registeredAt:z.literal('not_recorded')}).refine(value=>!value.upstream||value.upstream.sourceDigest===value.outline.sourceDigest);
export type ScreenplayProductionStartReceipt=z.infer<typeof ScreenplayProductionStartReceiptSchema>;
