import {z} from 'zod';
import {StableId,RevisionRef} from './legacy/v05-schema.js';
import {WorkbenchDraftHashSchema as Hash,WorkbenchDraftKeySchema as Key,WorkbenchDraftRevisionSchema,WorkbenchDraftTargetSchema} from './workbench-author-types.js';
import {GenerationScopeSchema,GenerationRemoteIdSchema} from './integration-generation.js';
import {ModePinSchema} from './model-mode.js';
import {jsonEqual} from './storyboard-native-match.js';
import {GenerationCancellationViewSchema,GenerationLateChoiceAckSchema} from './generation-cancellation.js';
import {GenerationReviewPinSchema,GenerationReviewSummarySchema} from './generation-candidate-review.js';

export const GENERATION_MEDIA_BYTES=67108864,GENERATION_MEDIA_PAGE_BYTES=262144,GENERATION_MEDIA_MANIFEST_BYTES=65536;
// oxlint-disable-next-line eslint/no-control-regex -- Output filenames and subfolders must reject control characters.
export const GenerationOutputFileSchema=z.strictObject({filename:z.string().min(1).max(255).refine(value=>value.isWellFormed()&&!/[/\\%:\u0000-\u001f\u007f]/.test(value)&&value!=='.'&&value!=='..'),subfolder:z.string().max(1000).refine(value=>value.isWellFormed()&&!/[\\%:\u0000-\u001f\u007f]/.test(value)&&!value.startsWith('/')&&!value.split('/').some(part=>part==='.'||part==='..')),type:z.enum(['output','temp'])});
const Size=z.strictObject({width:z.int().positive().max(Number.MAX_SAFE_INTEGER),height:z.int().positive().max(Number.MAX_SAFE_INTEGER)});
const Original={contractVersion:z.literal(1),scope:GenerationScopeSchema,target:WorkbenchDraftTargetSchema,generationId:StableId,operationId:StableId,preparationId:StableId,requestDigest:Hash,remoteId:GenerationRemoteIdSchema,connectionDigest:Hash,shot:RevisionRef,contextDigest:Hash,mode:ModePinSchema.pick({id:true,digest:true}),seed:z.int().min(0).max(Number.MAX_SAFE_INTEGER),expectedResolution:Size};
export const GenerationMediaManifestBodySchema=z.strictObject({...Original,files:z.array(z.strictObject({candidateId:StableId,index:z.int().min(0).max(7),file:GenerationOutputFileSchema})).min(1).max(8).refine(rows=>rows.every((row,index)=>row.index===index)&&new Set(rows.map(row=>row.candidateId)).size===rows.length&&new Set(rows.map(row=>JSON.stringify(row.file))).size===rows.length),createdAt:z.iso.datetime({precision:3}),meaning:z.literal('frozen_remote_output_manifest_only')});
export const GenerationMediaManifestSchema=GenerationMediaManifestBodySchema.extend({digest:Hash});
export type GenerationMediaManifest=z.infer<typeof GenerationMediaManifestSchema>;
export const GenerationArchiveBodySchema=z.strictObject({...Original,manifestDigest:Hash,candidateId:StableId,index:z.int().min(0).max(7),file:GenerationOutputFileSchema,sha256:Hash,bytes:z.int().positive().max(GENERATION_MEDIA_BYTES),image:Size.extend({mime:z.enum(['image/png','image/jpeg','image/webp'])}),specification:z.enum(['matched','mismatch']),archivedAt:z.iso.datetime({precision:3}),meaning:z.literal('archived_generation_candidate_only')});
export const GenerationArchiveSchema=GenerationArchiveBodySchema.extend({digest:Hash});
export type GenerationArchive=z.infer<typeof GenerationArchiveSchema>;
export const GenerationMediaReadSchema=z.strictObject({generationId:StableId,candidateId:StableId,archiveDigest:Hash});
export const GenerationSelectionCommandSchema=GenerationMediaReadSchema.extend({expectedRevision:WorkbenchDraftRevisionSchema.nullable(),note:z.string().max(2000).refine(value=>value.isWellFormed()&&!value.includes('\0')),lateResultAck:GenerationLateChoiceAckSchema.optional(),review:GenerationReviewPinSchema.optional()});
export type GenerationSelectionCommand=z.infer<typeof GenerationSelectionCommandSchema>;
export const GenerationSelectionBodySchema=z.strictObject({contractVersion:z.literal(1),scope:GenerationScopeSchema,target:WorkbenchDraftTargetSchema,shot:RevisionRef,contextDigest:Hash,revision:WorkbenchDraftRevisionSchema,requestKey:Key,command:GenerationSelectionCommandSchema,commandDigest:Hash,selectedAt:z.iso.datetime({precision:3}),meaning:z.literal('private_generation_choice_only')});
export const GenerationSelectionSchema=GenerationSelectionBodySchema.extend({digest:Hash});
export type GenerationSelection=z.infer<typeof GenerationSelectionSchema>;
export const GenerationSelectionLookupSchema=z.strictObject({key:Key,expectedDigest:Hash.optional()});
export const GenerationSelectionResultSchema=z.discriminatedUnion('state',[z.strictObject({state:z.literal('confirmed'),selection:GenerationSelectionSchema}),z.strictObject({state:z.literal('unresolved'),scope:GenerationScopeSchema,key:Key})]);
export const GenerationMediaPageSchema=z.strictObject({contractVersion:z.literal(1),scope:GenerationScopeSchema,generationId:StableId,manifest:GenerationMediaManifestSchema.nullable(),candidates:z.array(GenerationArchiveSchema).max(8),complete:z.boolean(),retryAfter:z.iso.datetime({precision:3}).nullable(),errorCode:z.literal('ARCHIVE_INCOMPLETE').nullable(),selection:GenerationSelectionSchema.nullable(),cancellation:GenerationCancellationViewSchema.optional(),reviews:z.array(GenerationReviewSummarySchema).max(8).optional(),meaning:z.literal('generation_candidate_archive_read_only')});
export function generationArchiveMatchesManifest(value:GenerationArchive,manifest:GenerationMediaManifest){const {files,createdAt:_created,digest:_manifest,meaning:_m,...original}=manifest,{manifestDigest,candidateId,index,file,sha256:_sha,bytes:_bytes,image,specification,archivedAt:_at,meaning:_meaning,digest:_digest,...actual}=value,item=files[index];return !!item&&item.candidateId===candidateId&&jsonEqual(item.file,file)&&manifestDigest===manifest.digest&&jsonEqual(original,actual)&&specification===(image.width===manifest.expectedResolution.width&&image.height===manifest.expectedResolution.height?'matched':'mismatch');}
