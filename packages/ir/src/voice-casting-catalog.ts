import {z} from 'zod';
import {StableId} from './legacy/v05-schema.js';
import {VoiceCastingModePinSchema,VoiceCastingAudioSpecSchema,VoiceCastingCostSchema} from './voice-casting.js';

export const VOICE_CASTING_CATALOG_BYTES=1_048_576;
const Id=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/),Slug=VoiceCastingModePinSchema.shape.id,Hash=VoiceCastingModePinSchema.shape.digest;
const Text=(maximum:number)=>z.string().max(maximum).refine(value=>value.isWellFormed()&&!value.includes('\0'));
const Evidence=<Schema extends z.ZodType>(schema:Schema)=>z.strictObject({value:schema.nullable(),source:Text(1000),modeVersion:VoiceCastingModePinSchema.shape.version,verification:z.enum(['unverified','documented','locally_verified']),evaluationIds:z.array(Text(200)).max(64)});
export const VoiceCastingProfileEntrySchema=z.strictObject({id:Slug,label:Text(256).refine(value=>value.trim().length>0),description:Text(2000),mode:VoiceCastingModePinSchema,configurationDigest:Hash,workflowDigest:Hash,
  audio:VoiceCastingAudioSpecSchema,seed:z.enum(['required','unavailable']),rootAudio:z.enum(['required','unavailable']),cloneAudio:z.enum(['required','unavailable']),referenceSlots:z.strictObject({identity:Slug.nullable(),clone:Slug.nullable()}),pronunciation:z.enum(['camery.voice-pronunciation/1','unavailable']),
  supportsView:z.boolean(),supportsEmotion:z.boolean(),instructionSections:z.array(z.enum(['identity','expression','instructions'])).min(1).max(3).refine(values=>new Set(values).size===values.length),
  capabilities:z.strictObject({inputSlots:Evidence(z.array(z.strictObject({name:Slug,modality:z.enum(['image','audio','video','text'])})).max(128)),maxConcurrency:Evidence(z.int().positive().max(Number.MAX_SAFE_INTEGER)),promptLimits:Evidence(z.strictObject({unit:z.enum(['characters','tokens','bytes']),softMax:z.int().positive().nullable(),hardMax:z.int().positive().nullable()}))}),
  costPerCandidate:VoiceCastingCostSchema,blockers:z.array(Text(128)).max(16),connectionState:z.literal('not_probed')
});
export type VoiceCastingProfileEntry=z.infer<typeof VoiceCastingProfileEntrySchema>;
export const VoiceCastingInstalledCatalogSchema=z.strictObject({deploymentDigest:Hash,profiles:z.array(VoiceCastingProfileEntrySchema).max(32).refine(values=>new Set(values.map(value=>value.id)).size===values.length)});
/** Installed declarations, with no live provider, audio, legal or usage evidence. */
export const VoiceCastingCatalogSchema=VoiceCastingInstalledCatalogSchema.extend({contractVersion:z.literal(1),tenantId:Id,projectKey:Id,subjectId:Id,authorId:StableId,nativeTenantId:StableId,nativeProjectId:StableId,
  preparationsEnabled:z.boolean(),launchesEnabled:z.boolean(),selectionsEnabled:z.boolean().optional(),source:z.literal('installed_configuration'),generationState:z.literal('not_requested'),digest:Hash
});
export type VoiceCastingCatalog=z.infer<typeof VoiceCastingCatalogSchema>;
