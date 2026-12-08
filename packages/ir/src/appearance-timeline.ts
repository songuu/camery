import {z} from 'zod';
import {StableId} from './legacy/v05-schema.js';
import {IntakeIdSchema} from './trend-intake.js';
import {WorkbenchExpectationSchema,WorkbenchStateSchema} from './workbench.js';

export const APPEARANCE_TIMELINE_COMMAND_BYTES=16_384,APPEARANCE_TIMELINE_PAGE_BYTES=131_072;
const positive=z.int().positive().max(Number.MAX_SAFE_INTEGER),count=z.int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const Text=z.string().min(1).max(16_384).refine(value=>value.isWellFormed()&&!value.includes('\0'));
const Pin=z.strictObject({id:StableId,version:positive}),Named=Pin.extend({label:Text});
const pagination={cursor:z.string().min(1).max(4096).optional(),limit:positive.max(50).optional()};
export const AppearanceTimelineQuerySchema=z.discriminatedUnion('section',[
  WorkbenchExpectationSchema.extend({section:z.literal('characters'),...pagination}),
  WorkbenchExpectationSchema.extend({section:z.literal('timeline'),characterId:StableId,episodeId:StableId.optional(),...pagination}),
  WorkbenchExpectationSchema.extend({section:z.literal('variants'),characterId:StableId,sceneId:StableId,...pagination}),
]);
export type AppearanceTimelineQuery=z.infer<typeof AppearanceTimelineQuerySchema>;
export const AppearanceTimelineCharacterSchema=Named.extend({appearanceCount:count,scriptSceneCount:count,applicabilitySceneCount:count});
export const AppearanceTimelineRowSchema=z.strictObject({sequence:positive,episode:Named,scene:Named,scriptPresence:z.boolean(),dialoguePresence:z.boolean(),applicableCount:count,appearance:Named.nullable(),
  applicability:z.enum(['unassigned','single_applicable','overlapping_applicability']),
  transition:z.enum(['start_of_scope','same_applicable','applicability_changed','undetermined']),
  previous:z.strictObject({episode:Pin,scene:Pin,applicableCount:count,appearance:Pin.nullable()}).nullable(),
}).superRefine((value,ctx)=>{
  if((value.applicableCount===1)!==(value.appearance!==null)||value.applicability!==(value.applicableCount===0?'unassigned':value.applicableCount===1?'single_applicable':'overlapping_applicability')||(value.previous===null)!==(value.transition==='start_of_scope'))ctx.addIssue({code:'custom',message:'Exact applicability and previous observation'});
});
export type AppearanceTimelineRow=z.infer<typeof AppearanceTimelineRowSchema>;
const Source=z.strictObject({contractVersion:z.literal(1),tenantId:IntakeIdSchema,subjectId:IntakeIdSchema,projectKey:IntakeIdSchema,projectId:StableId,packageId:StableId,schemaVersion:WorkbenchStateSchema.shape.schemaVersion,snapshotRevision:positive,writeVersion:positive,
  source:z.literal('native_adopted_snapshot'),readOnly:z.literal(true),recognitionState:z.literal('not_requested'),mediaState:z.literal('not_generated'),adoptionProof:z.literal('not_loaded'),total:count,nextCursor:z.string().max(4096).nullable()});
export const AppearanceTimelinePageSchema=z.discriminatedUnion('section',[
  Source.extend({section:z.literal('characters'),items:z.array(AppearanceTimelineCharacterSchema).max(50)}),
  Source.extend({section:z.literal('timeline'),character:Named,episodeId:StableId.nullable(),counts:z.strictObject({scenes:count,unassigned:count,overlapping:count,changed:count}),items:z.array(AppearanceTimelineRowSchema).max(50)}),
  Source.extend({section:z.literal('variants'),character:Named,scene:Named,items:z.array(Named.extend({descriptionLength:count,referenceCount:count})).max(50)}),
]);
export type AppearanceTimelinePage=z.infer<typeof AppearanceTimelinePageSchema>;
