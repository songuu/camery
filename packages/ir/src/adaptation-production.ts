import {z} from 'zod';
import {IntakeIdSchema} from './trend-intake';

const Hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),Revision=z.int().positive().max(Number.MAX_SAFE_INTEGER);
export const ADAPTATION_PRODUCTION_READ_BYTES=32768;
export const AdaptationProductionCapabilitiesSchema=z.strictObject({contractVersion:z.literal(1),projectKey:IntakeIdSchema,enabled:z.boolean(),canRead:z.boolean()}).refine(value=>!value.canRead||value.enabled);
export const AdaptationProductionCatalogQuerySchema=z.strictObject({cursor:z.string().min(1).max(4096).optional()});
export type AdaptationProductionCatalogQuery=z.infer<typeof AdaptationProductionCatalogQuerySchema>;
export const AdaptationProductionCatalogItemSchema=z.strictObject({productionId:IntakeIdSchema,intentDigest:Hash,bibleRunId:IntakeIdSchema,outlineRunId:IntakeIdSchema}).refine(value=>value.bibleRunId!==value.outlineRunId);
export const AdaptationProductionCatalogPageSchema=z.strictObject({contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema,sourceStatus:z.literal('discovery_metadata'),readOnly:z.literal(true),items:z.array(AdaptationProductionCatalogItemSchema).max(20),nextCursor:z.string().min(1).max(4096).nullable()}).refine(value=>new Set(value.items.map(row=>row.productionId)).size===value.items.length&&(value.nextCursor===null||value.items.length===20));
export type AdaptationProductionCatalogPage=z.infer<typeof AdaptationProductionCatalogPageSchema>;
export const AdaptationProductionRecordQuerySchema=z.strictObject({productionId:IntakeIdSchema,expectedIntentDigest:Hash});
export type AdaptationProductionRecordQuery=z.infer<typeof AdaptationProductionRecordQuerySchema>;
export const AdaptationProductionReadStateSchema=z.enum(['awaiting_bible_start','awaiting_bible','awaiting_bible_review','bible_rejected','source_changed','brief_changed','awaiting_outline_start','awaiting_outline','awaiting_outline_review','outline_rejected','outline_reviewed']);
export type AdaptationProductionReadState=z.infer<typeof AdaptationProductionReadStateSchema>;
export const AdaptationProductionRecordSchema=z.strictObject({
  contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema,authorId:IntakeIdSchema,
  productionId:IntakeIdSchema,intentDigest:Hash,bibleRunId:IntakeIdSchema,outlineRunId:IntakeIdSchema,
  source:z.strictObject({documentId:IntakeIdSchema,kind:z.enum(['novel','script']),revision:Revision,sourceDigest:Hash}),
  outlineBrief:z.strictObject({briefId:IntakeIdSchema,revision:Revision,digest:Hash}),
  observation:z.literal('snapshot_at_read'),readOnly:z.literal(true),state:AdaptationProductionReadStateSchema,
  bibleRunDigest:Hash.nullable(),bibleCandidateDigest:Hash.nullable(),bibleReviewDigest:Hash.nullable(),
  outlineRunDigest:Hash.nullable(),outlineCandidateDigest:Hash.nullable(),outlineReviewDigest:Hash.nullable(),
  sourceCurrent:z.enum(['not_loaded','current','changed']),briefCurrent:z.enum(['not_loaded','current','changed']),
  nativeAdoption:z.literal('not_loaded'),screenplayProduction:z.literal('not_loaded'),qualityReview:z.literal('not_loaded'),complianceReview:z.literal('not_loaded'),recordDigest:Hash,
}).refine(value=>{
  const state=value.state,hasBible=state!=='awaiting_bible_start',hasBibleCandidate=!['awaiting_bible_start','awaiting_bible'].includes(state),hasBibleReview=!['awaiting_bible_start','awaiting_bible','awaiting_bible_review'].includes(state);
  const hasOutline=['awaiting_outline','awaiting_outline_review','outline_rejected','outline_reviewed'].includes(state),hasOutlineCandidate=['awaiting_outline_review','outline_rejected','outline_reviewed'].includes(state),hasOutlineReview=['outline_rejected','outline_reviewed'].includes(state);
  const sourceCurrent=state==='source_changed'?'changed':['brief_changed','awaiting_outline_start'].includes(state)?'current':'not_loaded';
  const briefCurrent=state==='brief_changed'?'changed':state==='awaiting_outline_start'?'current':'not_loaded';
  return value.subjectId===value.authorId&&value.bibleRunId!==value.outlineRunId
    &&hasBible===(value.bibleRunDigest!==null)&&hasBibleCandidate===(value.bibleCandidateDigest!==null)&&hasBibleReview===(value.bibleReviewDigest!==null)
    &&hasOutline===(value.outlineRunDigest!==null)&&hasOutlineCandidate===(value.outlineCandidateDigest!==null)&&hasOutlineReview===(value.outlineReviewDigest!==null)
    &&value.sourceCurrent===sourceCurrent&&value.briefCurrent===briefCurrent;
});
export type AdaptationProductionRecord=z.infer<typeof AdaptationProductionRecordSchema>;
