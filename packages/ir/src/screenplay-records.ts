import {z} from 'zod';
import {StableId} from './schema';
import {IntakeIdSchema} from './trend-intake';
import {EditorialRowSchema} from './editorial-review';

const hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),count=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),positive=count.min(1),cursor=z.string().min(1).max(4096),localId=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$(?![\s\S])/);
const range=z.strictObject({minMs:count,maxMs:count}).refine(value=>value.minMs<=value.maxMs);
export const ScreenplayRecordsQuerySchema=z.strictObject({candidateId:IntakeIdSchema,variant:z.enum(['candidate','reviewed'])});
export type ScreenplayRecordsQuery=z.infer<typeof ScreenplayRecordsQuerySchema>;
export const ScreenplayRecordsCapabilitiesSchema=z.strictObject({contractVersion:z.literal(1),projectKey:IntakeIdSchema,enabled:z.boolean(),readOnly:z.boolean(),canReviewScreenplay:z.boolean().default(false)});
export const ScreenplayRecordsSectionSchema=z.enum(['output_record','review_record','speech_profile','timing_scenes','timing_beats','timing_lines','line_book','draft_scenes','draft_beats','issues','review_waivers']);
export const ScreenplayRecordsHeaderSchema=ScreenplayRecordsQuerySchema.extend({contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,preparationDigest:hash,candidateDigest:hash,outputDigest:hash,contextDigest:hash,reportDigest:hash,nativeProjectId:StableId,sourceSnapshotRevision:positive,sourcePackageDigest:hash,episode:z.strictObject({id:StableId,number:positive.max(100),title:z.string(),targetSeconds:z.number().finite().positive()}),draftTitle:z.string(),speechProfile:z.strictObject({id:IntakeIdSchema,version:positive}),estimated:range,basis:z.literal('configured_unicode_letter_or_number_rate'),timingMeasured:z.literal(false),sourceStatus:z.literal('historical_integrity'),baseCurrentness:z.enum(['current','changed']),nativeAdoptionProof:z.literal('not_loaded'),handoffProof:z.literal('not_loaded'),createdAt:z.iso.datetime({precision:3}),review:z.strictObject({actorId:IntakeIdSchema,at:z.iso.datetime({precision:3}),digest:hash}).nullable(),counts:z.strictObject({scenes:count,beats:count,lines:count,issues:count,waivers:count}),sections:z.array(ScreenplayRecordsSectionSchema).max(11)});
export type ScreenplayRecordsHeader=z.infer<typeof ScreenplayRecordsHeaderSchema>;
export const ScreenplayRecordsAddressSchema=ScreenplayRecordsQuerySchema.extend({expectedReportDigest:hash,section:ScreenplayRecordsSectionSchema,sceneId:localId.optional(),beatId:localId.optional(),speakerId:StableId.optional()}).refine(value=>{
  if(value.section==='timing_beats'||value.section==='draft_beats')return value.sceneId!==undefined&&value.beatId===undefined&&value.speakerId===undefined;
  if(value.section==='timing_lines')return value.sceneId!==undefined&&value.beatId!==undefined&&value.speakerId===undefined;
  if(value.section==='line_book')return value.beatId===undefined;
  return value.sceneId===undefined&&value.beatId===undefined&&value.speakerId===undefined;
},{message:'Screenplay record selectors must address actual sections'});
export type ScreenplayRecordsAddress=z.infer<typeof ScreenplayRecordsAddressSchema>;
export const ScreenplayRecordsPageQuerySchema=ScreenplayRecordsAddressSchema.safeExtend({cursor:cursor.optional(),limit:positive.max(50).optional()});
export type ScreenplayRecordsPageQuery=z.infer<typeof ScreenplayRecordsPageQuerySchema>;
const page={contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,candidateId:IntakeIdSchema,variant:z.enum(['candidate','reviewed']),reportDigest:hash,sliceDigest:hash,section:ScreenplayRecordsSectionSchema,sceneId:localId.nullable(),beatId:localId.nullable(),speakerId:StableId.nullable()};
export const ScreenplayRecordsPageSchema=z.strictObject({...page,total:count,items:z.array(EditorialRowSchema).max(50),nextCursor:cursor.nullable()});
export type ScreenplayRecordsPage=z.infer<typeof ScreenplayRecordsPageSchema>;
export const ScreenplayRecordsValueQuerySchema=ScreenplayRecordsAddressSchema.safeExtend({expectedSliceDigest:hash,index:count,expectedDigest:hash,cursor:cursor.optional(),limit:positive.min(256).max(262144).optional()});
export type ScreenplayRecordsValueQuery=z.infer<typeof ScreenplayRecordsValueQuerySchema>;
export const ScreenplayRecordsValuePageSchema=z.strictObject({...page,index:count,digest:hash,total:positive,offset:count,data:z.string().min(1).max(349526).regex(/^[A-Za-z0-9_-]+$(?![\s\S])/),nextCursor:cursor.nullable()});
export type ScreenplayRecordsValuePage=z.infer<typeof ScreenplayRecordsValuePageSchema>;
