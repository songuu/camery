import {z} from 'zod';
import {StableId} from './legacy/v05-schema.js';
import {IntakeIdSchema} from './trend-intake.js';
import {WorkbenchExpectationSchema,WorkbenchStateSchema} from './workbench.js';

export const APPEARANCE_RECOGNITION_QUERY_BYTES=16_384,APPEARANCE_RECOGNITION_CONTEXT_BYTES=1_015_808,APPEARANCE_RECOGNITION_SOURCE_BYTES=1_048_576,APPEARANCE_RECOGNITION_OUTPUT_BYTES=524_288;
const positive=z.int().positive().max(Number.MAX_SAFE_INTEGER),offset=z.int().nonnegative().max(262_144);
const Text=(max:number)=>z.string().max(max).refine(value=>value.isWellFormed()&&!value.includes('\0'));
const Nonblank=(max:number)=>Text(max).refine(value=>value.trim().length>0);
const Hash=z.string().regex(/^[a-f0-9]{64}$(?![\s\S])/),Pin=z.strictObject({id:StableId,version:positive}),Named=Pin.extend({label:Nonblank(16_384)});
export const AppearanceRecognitionQuerySchema=WorkbenchExpectationSchema.extend({expectedProjectId:StableId,expectedPackageId:StableId,episodeId:StableId,characterId:StableId,sceneRange:z.strictObject({firstSceneId:StableId,lastSceneId:StableId}).nullable()});
export type AppearanceRecognitionQuery=z.infer<typeof AppearanceRecognitionQuerySchema>;
export const AppearanceRecognitionBlockSchema=z.strictObject({id:z.string().min(1).max(100),sceneId:StableId,source:Pin.extend({collection:z.enum(['scenes','beats','lines']),field:z.enum(['script_text','start_state','end_state','summary','text','delivery'])}),speakerId:StableId.nullable(),lineKind:z.enum(['on_screen','inner_monologue','off_screen','narration']).nullable(),text:Text(262_144)});
export const AppearanceRecognitionContextSchema=z.strictObject({contractVersion:z.literal(1),projectId:StableId,packageId:StableId,schemaVersion:WorkbenchStateSchema.shape.schemaVersion,snapshotRevision:positive,
  episode:Named,character:Named.extend({role:Text(16_384)}),sceneRange:AppearanceRecognitionQuerySchema.shape.sceneRange,
  scenes:z.array(Named.extend({sequence:positive,characterIds:z.array(StableId).max(16_384)})).min(1).max(256),
  blocks:z.array(AppearanceRecognitionBlockSchema).min(1).max(16_384),
  appearances:z.array(Named.extend({description:Text(262_144),applicableSceneIds:z.array(StableId).max(256)})).max(5_000),
  readSet:z.array(Pin).min(1).max(32_768),coverage:z.literal('all_native_text_in_selected_scenes'),mediaProof:z.literal('not_loaded'),
});
export type AppearanceRecognitionContext=z.infer<typeof AppearanceRecognitionContextSchema>;
export const AppearanceRecognitionSourceSchema=z.strictObject({contractVersion:z.literal(1),tenantId:IntakeIdSchema,projectKey:IntakeIdSchema,subjectId:IntakeIdSchema,nativeTenantId:StableId,command:AppearanceRecognitionQuerySchema,context:AppearanceRecognitionContextSchema,contextDigest:Hash,recognitionState:z.literal('not_requested'),nativeEffect:z.literal('not_requested'),mediaEffect:z.literal('not_requested'),adoptionProof:z.literal('not_loaded'),digest:Hash});
export type AppearanceRecognitionSource=z.infer<typeof AppearanceRecognitionSourceSchema>;
export const AppearanceRecognitionKindSchema=z.enum(['initial_description','change','explicit_continuation','ambiguous']);
export const AppearanceRecognitionFacetSchema=z.enum(['clothing','hair','makeup','accessory','condition','other']);
export const AppearanceRecognitionCoverageStateSchema=z.enum(['observations_proposed','no_explicit_change_found','uncertain']);
const LocalId=z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]{0,63}$(?![\s\S])/);
export const AppearanceRecognitionOutputSchema=z.strictObject({version:z.literal(1),contextDigest:Hash,
  observations:z.array(z.strictObject({id:LocalId,sceneId:StableId,characterId:StableId,kind:AppearanceRecognitionKindSchema,facets:z.array(AppearanceRecognitionFacetSchema).min(1).max(6),summary:Nonblank(2000),before:Nonblank(4000).nullable(),after:Nonblank(4000).nullable(),evidence:z.array(z.strictObject({blockId:AppearanceRecognitionBlockSchema.shape.id,start:offset,end:offset,quote:Nonblank(2000)})).min(1).max(16)})).max(512),
  coverage:z.array(z.strictObject({sceneId:StableId,status:AppearanceRecognitionCoverageStateSchema,observationIds:z.array(LocalId).max(512)})).min(1).max(256),
});
export type AppearanceRecognitionOutput=z.infer<typeof AppearanceRecognitionOutputSchema>;
export class AppearanceRecognitionError extends Error{
  override readonly name='AppearanceRecognitionError';
  constructor(readonly code:'INVALID_INPUT'|'INPUT_LIMIT'|'NOT_FOUND'|'CONFLICT'|'INVALID_EVIDENCE'|'INCOMPLETE',readonly context:string){super(`Appearance recognition ${code}: ${context}`);}
}
