import {z} from 'zod';
import {StableId} from './legacy/v05-schema.js';
import {AnchorAssetSchema} from './anchors.js';
import {AnchorRetainedSourcesSchema} from './anchor-native-retention.js';
import {WorkbenchExpectationSchema} from './workbench.js';

export const ANCHOR_CASTING_COMMAND_BYTES=524_288;
export const ANCHOR_CASTING_PLAN_BYTES=1_048_576;
export const ANCHOR_CASTING_RECEIPT_BYTES=ANCHOR_CASTING_PLAN_BYTES+8192;
export const ANCHOR_CASTING_CATALOG_BYTES=1_048_576;
const Revision=z.int().positive().max(Number.MAX_SAFE_INTEGER);
const Id=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/);
const Slug=z.string().regex(/^[a-z0-9][a-z0-9._-]{0,99}$(?![\s\S])/);
const Hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/);
const Text=(maximum:number)=>z.string().max(maximum).refine(value=>value.isWellFormed()&&!value.includes('\0'));
const Micros=z.string().regex(/^(0|[1-9][0-9]{0,127})$(?![\s\S])/);
const ModePin=z.strictObject({id:Slug,version:z.string().regex(/^\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$(?![\s\S])/),digest:Hash});
const Size=z.strictObject({width:z.int().min(64).max(8192),height:z.int().min(64).max(8192)});
const RootPin=z.strictObject({id:StableId,version:Revision});
export const AnchorCastingAppearanceSchema=RootPin.extend({character:RootPin.extend({label:Text(16_384).refine(value=>value.trim().length>0)}),label:Text(16_384).refine(value=>value.trim().length>0),description:Text(262_144).refine(value=>value.trim().length>0),sceneIds:z.array(StableId).min(1).max(256).refine(ids=>new Set(ids).size===ids.length)});
export type AnchorCastingAppearance=z.infer<typeof AnchorCastingAppearanceSchema>;
export const AnchorCastingCommandSchema=WorkbenchExpectationSchema.extend({preparationId:StableId,expectedProjectId:StableId,profileId:Slug,
  expectedProfileDigest:Hash.optional(),
  target:z.strictObject({kind:z.enum(['root','view']),id:StableId,version:Revision}),
  appearance:RootPin.optional(),
  mode:ModePin,candidateIds:z.array(StableId).min(1).max(8),seeds:z.array(z.int().nonnegative().max(4_294_967_295)).min(1).max(8),
  resolution:Size,aspectRatio:z.string().regex(/^[1-9][0-9]{0,4}:[1-9][0-9]{0,4}$(?![\s\S])/),useRootImage:z.boolean(),
  style:z.strictObject({root:RootPin,useImage:z.boolean()}).nullable(),notes:Text(4000),retainedSources:AnchorRetainedSourcesSchema.optional(),
  budgetCap:z.strictObject({currency:z.string().regex(/^[A-Z]{3}$(?![\s\S])/),maximumMicros:Micros})
}).superRefine((value,context)=>{
  if(value.candidateIds.length!==value.seeds.length||new Set(value.candidateIds).size!==value.candidateIds.length||new Set(value.seeds).size!==value.seeds.length||value.candidateIds.includes(value.preparationId))context.addIssue({code:'custom',message:'Each distinct candidate needs one distinct fixed seed and identity'});
  if(value.target.kind==='view'&&!value.useRootImage)context.addIssue({code:'custom',message:'Derived views require their root image'});
  if(value.appearance&&(value.target.kind!=='view'||!value.useRootImage))context.addIssue({code:'custom',message:'Appearance variants require an explicit derived view and root identity image'});
  if(new TextEncoder().encode(JSON.stringify(value)).byteLength>ANCHOR_CASTING_COMMAND_BYTES)context.addIssue({code:'custom',message:'Complete casting command exceeds its byte budget'});
});
export type AnchorCastingCommand=z.infer<typeof AnchorCastingCommandSchema>;
const Candidate=z.strictObject({id:StableId,index:z.int().nonnegative().max(7),seed:z.int().nonnegative().max(4_294_967_295),callKey:Id,requestDigest:Hash,expectedImages:z.literal(1)});
const Reference=z.strictObject({asset:AnchorAssetSchema,slot:Slug,rank:z.int().nonnegative().max(7),plannedInputName:z.string().regex(/^camery-[a-f0-9]{64}\.(png|jpg|webp)$(?![\s\S])/),transferState:z.literal('required_before_submit')});
const Cost=z.strictObject({status:z.enum(['estimated','unknown']),currency:z.string().regex(/^[A-Z]{3}$(?![\s\S])/).nullable(),unitMicros:Micros.nullable(),totalMicros:Micros.nullable(),source:Text(1000),verification:z.enum(['unverified','documented','locally_verified']),reason:z.string().min(1).max(128).nullable()});
export const AnchorCastingPreparationSchema=z.strictObject({contractVersion:z.literal(1),preparationId:StableId,commandDigest:Hash,tenantId:Id,projectKey:Id,subjectId:Id,authorId:StableId,
  source:z.strictObject({nativeTenantId:StableId,projectId:StableId,packageId:StableId,snapshotRevision:Revision,writeVersion:Revision,packageDigest:Hash,root:RootPin,target:z.strictObject({kind:z.enum(['root','view']),id:StableId,version:Revision}),rootLock:RootPin.nullable(),readSet:z.array(RootPin).max(32),retainedSources:AnchorRetainedSourcesSchema,appearance:AnchorCastingAppearanceSchema.optional()}),
  profile:z.strictObject({id:Slug,connectionId:Id,mode:ModePin,workflowDigest:Hash,compilerVersion:z.literal('camery.anchor-casting/1')}),
  prompt:z.strictObject({layer:z.literal('anchor'),text:Text(65_536),neutralLighting:Text(1000),warnings:z.array(z.string().min(1).max(128)).max(16)}),
  resolution:Size,aspectRatio:z.string().min(1).max(32),references:z.array(Reference).max(8),candidates:z.array(Candidate).min(1).max(8),
  cost:Cost,budgetCap:z.strictObject({currency:z.string().regex(/^[A-Z]{3}$(?![\s\S])/),maximumMicros:Micros}),
  blockers:z.array(z.string().min(1).max(128)).max(16),status:z.literal('prepared_only'),queueState:z.literal('not_enqueued'),budgetState:z.literal('not_reserved'),mediaState:z.literal('not_generated'),digest:Hash
});
export type AnchorCastingPreparation=z.infer<typeof AnchorCastingPreparationSchema>;
/** Storage is acknowledged separately from generation; neither state means budget reservation or queue acceptance. */
export const AnchorCastingReceiptSchema=z.strictObject({contractVersion:z.literal(1),storageState:z.literal('saved'),createdAt:z.iso.datetime({precision:3}),recordDigest:Hash,preparation:AnchorCastingPreparationSchema});
export type AnchorCastingReceipt=z.infer<typeof AnchorCastingReceiptSchema>;

const Evidence=<S extends z.ZodType>(schema:S)=>z.strictObject({value:schema.nullable(),source:Text(1000),modeVersion:ModePin.shape.version,verification:z.enum(['unverified','documented','locally_verified']),evaluationIds:z.array(Text(200)).max(64)});
const Section=z.enum(['identity','appearance','anchorLighting','action','expression','camera','dramaticLighting','style','instructions','content']);
/** A projection of installed declarations, never a health check, generated sample or execution approval. */
export const AnchorCastingProfileEntrySchema=z.strictObject({id:Slug,label:Text(256).refine(value=>value.trim().length>0),description:Text(2000),mode:ModePin,workflowDigest:Hash,configurationDigest:Hash,
  rootImage:z.enum(['required','unavailable']),styleImage:z.enum(['required','unavailable']),referenceSlots:z.strictObject({root:Slug.nullable(),style:Slug.nullable()}),supportsView:z.boolean(),supportsStyleText:z.boolean(),supportsNotes:z.boolean(),sections:z.array(Section).min(1).max(10),
  capabilities:z.strictObject({aspectRatios:Evidence(z.array(z.string().regex(/^[1-9][0-9]{0,4}:[1-9][0-9]{0,4}$(?![\s\S])/)).max(128)),resolutions:Evidence(z.array(Size).max(128)),maxReferenceImages:Evidence(z.int().nonnegative().max(Number.MAX_SAFE_INTEGER)),inputSlots:Evidence(z.array(z.strictObject({name:Slug,modality:z.enum(['image','audio','video','text'])})).max(128)),maxConcurrency:Evidence(z.int().positive().max(Number.MAX_SAFE_INTEGER)),promptLimits:Evidence(z.strictObject({unit:z.enum(['characters','tokens','bytes']),softMax:z.int().positive().nullable(),hardMax:z.int().positive().nullable()}))}),
  costPerCandidate:Cost,blockers:z.array(Text(128)).max(16),connectionState:z.literal('not_probed')
});
export type AnchorCastingProfileEntry=z.infer<typeof AnchorCastingProfileEntrySchema>;
export const AnchorCastingInstalledCatalogSchema=z.strictObject({deploymentDigest:Hash,profiles:z.array(AnchorCastingProfileEntrySchema).max(32).refine(values=>new Set(values.map(value=>value.id)).size===values.length)});
export const AnchorCastingCatalogSchema=AnchorCastingInstalledCatalogSchema.extend({contractVersion:z.literal(1),tenantId:Id,projectKey:Id,subjectId:Id,authorId:StableId,nativeTenantId:StableId,nativeProjectId:StableId,preparationsEnabled:z.boolean(),launchesEnabled:z.boolean().optional(),selectionsEnabled:z.boolean().optional(),source:z.literal('installed_configuration'),generationState:z.literal('not_requested'),digest:Hash});
export type AnchorCastingCatalog=z.infer<typeof AnchorCastingCatalogSchema>;
