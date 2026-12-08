import {z} from 'zod';
import {AppearanceRecognitionLaunchReceiptSchema,AppearanceRecognitionStartCommandSchema} from './appearance-recognition-run.js';

export const APPEARANCE_RECOGNITION_CATALOG_BYTES=1_048_576;
const r=AppearanceRecognitionLaunchReceiptSchema.shape,count=z.int().nonnegative().max(Number.MAX_SAFE_INTEGER),Text=(max:number)=>z.string().max(max).refine(value=>value.isWellFormed()&&!value.includes('\0'));
export const AppearanceRecognitionProfileEntrySchema=z.strictObject({id:AppearanceRecognitionStartCommandSchema.shape.profileId,label:Text(256).refine(value=>value.trim().length>0),description:Text(2000),profileDigest:r.digest,method:r.method,
  model:z.strictObject({connectionId:Text(200).refine(value=>value.trim().length>0),modeDigest:r.digest,modelIdentity:Text(200).refine(value=>value.trim().length>0),evidence:z.enum(['live_model','synthetic_replay'])}),
  reservation:z.strictObject({steps:z.literal(1),tokens:count.min(1),costMicros:count,currency:r.budget.shape.currency}),pricing:z.strictObject({inputMicrosPerMillionTokens:count,outputMicrosPerMillionTokens:count}).nullable(),availability:z.literal('installed_declaration_only'),connectionState:z.literal('not_probed'),actualCost:z.literal('not_loaded')});
export type AppearanceRecognitionProfileEntry=z.infer<typeof AppearanceRecognitionProfileEntrySchema>;
export const AppearanceRecognitionInstalledCatalogSchema=z.strictObject({startsEnabled:z.boolean(),profiles:z.array(AppearanceRecognitionProfileEntrySchema).max(32).refine(rows=>new Set(rows.map(row=>row.id)).size===rows.length)});
export const AppearanceRecognitionCatalogSchema=AppearanceRecognitionInstalledCatalogSchema.extend({contractVersion:z.literal(1),tenantId:r.tenantId,projectKey:r.projectKey,subjectId:r.subjectId,authorId:r.authorId,nativeTenantId:r.reference.shape.nativeTenantId,nativeProjectId:r.reference.shape.nativeProjectId,canStart:z.boolean(),source:z.literal('installed_declarations'),recognitionState:z.literal('not_requested'),digest:r.digest});
export type AppearanceRecognitionCatalog=z.infer<typeof AppearanceRecognitionCatalogSchema>;
