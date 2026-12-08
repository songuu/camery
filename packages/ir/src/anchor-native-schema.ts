import {z} from 'zod';
import {StableId,StoryboardPackageV08,ChangeSetV08,ChangeOpV08,EditableCollection,CONTINUITY_SCHEMA_VERSION} from './legacy/v08-schema.js';
import {AnchorAssetSchema,AnchorKindSchema,AnchorPinSchema,DerivedViewPinSchema} from './anchors.js';
import {AnchorProductionSchema,SceneViewOrientationSchema} from './anchor-production.js';
import {VoiceEmotionKeySchema} from './anchor-voice.js';
import {DirectorPlanSchema} from './director-plan.js';
import {BlockingPlanSchema} from './blocking-plan.js';
import {ShotBlockingSchema} from './shot-blocking.js';
import {NativeShotTakeSchema,ShotTakeLineageSchema} from './shot-take.js';
import {ShotCardSelectionsSchema} from './shot-card-selection.js';
import {RhythmPlanSchema} from './rhythm-plan.js';

export const ANCHOR_NATIVE_SCHEMA_VERSION='0.9.0-draft' as const;
export const ANCHOR_NATIVE_COLLECTIONS=['anchors','anchor_views','anchor_bindings'] as const;
const Revision=z.int().positive().max(Number.MAX_SAFE_INTEGER);
const Text=(maximum:number)=>z.string().min(1).max(maximum).refine(value=>value.trim().length>0&&value.isWellFormed()&&!value.includes('\0'));
const Identity={id:StableId,version:Revision};
export const NativeAnchorSchema=z.strictObject({...Identity,kind:AnchorKindSchema,label:Text(256),description:Text(16_384),asset:AnchorAssetSchema.nullable(),production:AnchorProductionSchema.optional()});
export const NativeAnchorViewSchema=z.strictObject({...Identity,label:Text(256),root:AnchorPinSchema,view:Text(256),asset:AnchorAssetSchema.nullable(),sceneOrientation:SceneViewOrientationSchema.optional(),voiceEmotion:VoiceEmotionKeySchema.optional()});
export const NativeAnchorMaterialPinSchema=z.discriminatedUnion('kind',[AnchorPinSchema,DerivedViewPinSchema]);
export const NativeAnchorBindingSchema=z.strictObject({...Identity,
  target:z.strictObject({kind:z.enum(['panel','shot']),id:StableId,version:Revision}),
  references:z.array(NativeAnchorMaterialPinSchema).min(1).max(64)
});
/** Optional native layout and method declarations belong only to v09; frozen v05–v08 bodies stay unchanged. */
export const NativeShotSchema=StoryboardPackageV08.shape.shots.element.extend({blocking:ShotBlockingSchema.optional(),method_card_selections:ShotCardSelectionsSchema.optional()});
/** Native keyframes remain panels; local keyframe/shot plans never become formal objects merely by import. */
export const StoryboardPackageV09=StoryboardPackageV08.extend({schema_version:z.literal(ANCHOR_NATIVE_SCHEMA_VERSION),
  shots:z.array(NativeShotSchema),shot_takes:z.array(NativeShotTakeSchema),shot_take_lineage:z.array(ShotTakeLineageSchema).max(65536).optional(),
  anchors:z.array(NativeAnchorSchema).max(5_000),anchor_views:z.array(NativeAnchorViewSchema).max(5_000),anchor_bindings:z.array(NativeAnchorBindingSchema).max(5_000),
  // No default: old captured packages retain their exact body and digest until the first explicit director add.
  director_plans:z.array(DirectorPlanSchema).max(2000).optional(),blocking_plans:z.array(BlockingPlanSchema).max(1000).optional(),rhythm_plans:z.array(RhythmPlanSchema).max(2000).optional()
});
export type StoryboardPackageV09=z.infer<typeof StoryboardPackageV09>;
export const AnchorNativeEditableCollection=z.enum([...EditableCollection.options,...ANCHOR_NATIVE_COLLECTIONS,'director_plans','blocking_plans','rhythm_plans']);
const operations=ChangeOpV08.options;
export const ChangeOpV09=z.discriminatedUnion('op',[
  operations[0].extend({collection:AnchorNativeEditableCollection}),operations[1].extend({collection:AnchorNativeEditableCollection}),
  operations[2].extend({collection:AnchorNativeEditableCollection}),operations[3].extend({collection:AnchorNativeEditableCollection}),
  operations[4],operations[5].extend({into:z.array(NativeShotSchema.omit({version:true})).min(2)}),operations[6].extend({into:NativeShotSchema.omit({version:true})}),operations[7],operations[8],operations[9],
  z.strictObject({op_id:StableId,op:z.literal('upgrade_schema'),from:z.literal(CONTINUITY_SCHEMA_VERSION),to:z.literal(ANCHOR_NATIVE_SCHEMA_VERSION)})
]);
export const ChangeSetV09=ChangeSetV08.extend({schema_version:z.literal(ANCHOR_NATIVE_SCHEMA_VERSION),ops:z.array(ChangeOpV09).min(1)});
export type ChangeSetV09=z.infer<typeof ChangeSetV09>;

/** Pure adjacent conversion. The host must separately submit and human-adopt an exclusive project upgrade. */
export function upgradeV08Package(input:unknown):StoryboardPackageV09{
  const previous=StoryboardPackageV08.parse(input);
  return StoryboardPackageV09.parse({...previous,schema_version:ANCHOR_NATIVE_SCHEMA_VERSION,anchors:[],anchor_views:[],anchor_bindings:[]});
}
