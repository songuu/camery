import {z} from 'zod';
import {StableId,RevisionRef} from './schema';
import {IntakeIdSchema} from './trend-intake';
import {ProductionLineageSchema} from './production-lineage';

const hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),count=z.int().nonnegative().max(100),nativeId=StableId.refine(value=>value.length===26);
export const ScreenplayProductionCapabilitiesSchema=z.strictObject({contractVersion:z.literal(1),projectKey:IntakeIdSchema,enabled:z.boolean(),canRead:z.boolean()}).refine(value=>!value.canRead||value.enabled);
export const ScreenplayProductionCatalogQuerySchema=z.strictObject({cursor:z.string().min(1).max(4096).optional()});
export type ScreenplayProductionCatalogQuery=z.infer<typeof ScreenplayProductionCatalogQuerySchema>;
export const ScreenplayProductionCatalogItemSchema=z.strictObject({productionId:IntakeIdSchema,intentDigest:hash,totalEpisodes:count.min(1),outlinePlan:RevisionRef});
export const ScreenplayProductionCatalogPageSchema=z.strictObject({contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema,sourceStatus:z.literal('discovery_metadata'),readOnly:z.literal(true),items:z.array(ScreenplayProductionCatalogItemSchema).max(20),nextCursor:z.string().min(1).max(4096).nullable()}).refine(value=>new Set(value.items.map(row=>row.productionId)).size===value.items.length&&(value.nextCursor===null||value.items.length===20));
export type ScreenplayProductionCatalogPage=z.infer<typeof ScreenplayProductionCatalogPageSchema>;
export const ScreenplayProductionRecordQuerySchema=z.strictObject({productionId:IntakeIdSchema,expectedIntentDigest:hash});
export type ScreenplayProductionRecordQuery=z.infer<typeof ScreenplayProductionRecordQuerySchema>;
export const ScreenplayProductionEpisodeStateSchema=z.enum(['awaiting_start','awaiting_generation','awaiting_review','awaiting_native_adoption','awaiting_handoff','awaiting_ledger_adoption','handoff_ready']);
const EpisodeProgress=z.strictObject({episodeId:nativeId,number:count.min(1),runId:IntakeIdSchema,candidateId:IntakeIdSchema,state:ScreenplayProductionEpisodeStateSchema,runDigest:hash.nullable(),preparationDigest:hash.nullable(),reviewDigest:hash.nullable(),changeId:nativeId.nullable(),scriptReceiptDigest:hash.nullable(),previousDigest:hash.nullable()}).refine(row=>
  (row.state==='awaiting_start')===(row.runDigest===null)
  &&(['awaiting_start','awaiting_generation'].includes(row.state))===(row.preparationDigest===null)
  &&(['awaiting_start','awaiting_generation','awaiting_review'].includes(row.state))===(row.reviewDigest===null)
  &&(['awaiting_start','awaiting_generation','awaiting_review','awaiting_native_adoption'].includes(row.state))===(row.changeId===null)
  &&(['awaiting_ledger_adoption','handoff_ready'].includes(row.state))===(row.scriptReceiptDigest!==null)
  &&(row.state==='handoff_ready')===(row.previousDigest!==null));
export const ScreenplayProductionRecordSchema=z.strictObject({contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema,authorId:IntakeIdSchema,productionId:IntakeIdSchema,intentDigest:hash,
  nativeProjectId:nativeId,packageId:nativeId,outline:z.strictObject({plan:RevisionRef,sourceDigest:hash}),upstream:ProductionLineageSchema.optional(),
  plannedEpisodes:z.array(z.strictObject({id:nativeId,version:z.int().positive().max(Number.MAX_SAFE_INTEGER),number:count.min(1),episodePlan:RevisionRef})).min(1).max(100),
  observation:z.literal('snapshot_at_read'),readOnly:z.literal(true),qualityReview:z.literal('not_loaded'),complianceReview:z.literal('not_loaded'),
  state:z.enum(['awaiting_start','awaiting_generation','awaiting_review','awaiting_native_adoption','awaiting_handoff','awaiting_ledger_adoption','scripts_and_ledgers_ready']),completedEpisodes:count,totalEpisodes:count.min(1),episodes:z.array(EpisodeProgress).min(1).max(100),recordDigest:hash,
}).refine(value=>{
  const plans=value.plannedEpisodes,rows=value.episodes,ready=value.state==='scripts_and_ledgers_ready';
  return value.subjectId===value.authorId&&(!value.upstream||value.upstream.sourceDigest===value.outline.sourceDigest)&&value.totalEpisodes===plans.length&&new Set(plans.map(row=>row.id)).size===plans.length&&new Set(plans.map(row=>row.episodePlan.id)).size===plans.length&&plans.every((row,index)=>row.number===index+1)
    &&rows.length<=plans.length&&rows.every((row,index)=>row.episodeId===plans[index]!.id&&row.number===plans[index]!.number&&(index===rows.length-1||row.state==='handoff_ready'))
    &&new Set(rows.map(row=>row.runId)).size===rows.length&&new Set(rows.map(row=>row.candidateId)).size===rows.length
    &&value.completedEpisodes===rows.filter(row=>row.state==='handoff_ready').length
    &&(ready?rows.length===plans.length&&rows.every(row=>row.state==='handoff_ready'):rows.at(-1)!.state===value.state);
});
export type ScreenplayProductionRecord=z.infer<typeof ScreenplayProductionRecordSchema>;
