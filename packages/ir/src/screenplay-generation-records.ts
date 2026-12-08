import {z} from 'zod';
import {StableId} from './schema';
import {IntakeIdSchema} from './trend-intake';
import {SharedCandidateValueReferenceSchema} from './shared-candidates';

const hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),count=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const ScreenplayGenerationRecordsQuerySchema=z.strictObject({runId:IntakeIdSchema});
export type ScreenplayGenerationRecordsQuery=z.infer<typeof ScreenplayGenerationRecordsQuerySchema>;
export const ScreenplayGenerationRecordsCapabilitiesSchema=z.strictObject({contractVersion:z.literal(1),projectKey:IntakeIdSchema,enabled:z.boolean(),readOnly:z.literal(true)});
export const ScreenplayGenerationRecordsSectionSchema=z.enum(['run','generated','delivery']);
export const ScreenplayGenerationRecordsHeaderSchema=ScreenplayGenerationRecordsQuerySchema.extend({
  contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,candidateId:IntakeIdSchema,authorId:IntakeIdSchema,createdAt:z.iso.datetime({precision:3}),runDigest:hash,contextDigest:hash,reportDigest:hash,
  nativeProjectId:StableId,sourceSnapshotRevision:count.min(1),sourcePackageDigest:hash,episode:z.strictObject({id:StableId,number:count.min(1).max(100),title:z.string().min(1),targetSeconds:z.number().finite().positive()}),
  generated:z.strictObject({digest:hash,callId:z.string().min(1),connectionId:z.string().min(1),modelIdentity:z.string().min(1),evidence:z.enum(['live_model','synthetic_replay'])}).nullable(),
  delivery:z.strictObject({candidateId:IntakeIdSchema,preparationDigest:hash,digest:hash,authorId:IntakeIdSchema,at:z.iso.datetime({precision:3})}).nullable(),
  sections:z.strictObject({run:SharedCandidateValueReferenceSchema,generated:SharedCandidateValueReferenceSchema.nullable(),delivery:SharedCandidateValueReferenceSchema.nullable()}),
  sourceStatus:z.literal('historical_integrity'),baseCurrentness:z.enum(['current','changed']),taskStatus:z.literal('not_loaded'),budgetStatus:z.literal('not_loaded'),humanReview:z.literal('not_loaded'),nativeAdoptionProof:z.literal('not_loaded'),handoffProof:z.literal('not_loaded'),
}).refine(value=>(value.generated!==null)===(value.sections.generated!==null)&&(value.delivery!==null)===(value.sections.delivery!==null)&&(!value.delivery||value.generated!==null&&value.delivery.candidateId===value.candidateId));
export type ScreenplayGenerationRecordsHeader=z.infer<typeof ScreenplayGenerationRecordsHeaderSchema>;
export const ScreenplayGenerationRecordsValueQuerySchema=ScreenplayGenerationRecordsQuerySchema.extend({expectedReportDigest:hash,section:ScreenplayGenerationRecordsSectionSchema,expectedDigest:hash,cursor:z.string().min(1).max(4096).optional(),limit:count.min(256).max(262144).optional()});
export type ScreenplayGenerationRecordsValueQuery=z.infer<typeof ScreenplayGenerationRecordsValueQuerySchema>;
export const ScreenplayGenerationRecordsValuePageSchema=z.strictObject({contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,runId:IntakeIdSchema,reportDigest:hash,section:ScreenplayGenerationRecordsSectionSchema,digest:hash,total:count.min(1).max(67108864),offset:count,data:z.string().min(1).max(349526).regex(/^[A-Za-z0-9_-]+$(?![\s\S])/),nextCursor:z.string().min(1).max(4096).nullable()});
