import {z} from 'zod';
import {StableId} from './legacy/v05-schema.js';
import {AnchorAssetSchema} from './anchors.js';

const Pin=z.strictObject({id:StableId,version:z.int().positive().max(Number.MAX_SAFE_INTEGER)});
const Reason=z.string().min(1).max(1000).refine(value=>value.trim().length>0&&value.isWellFormed()&&!value.includes('\0'));
const Image=AnchorAssetSchema.refine(value=>value.mediaType==='image',{message:'A scene reference is an image declaration'});
export const ShotBlockingReferenceSchema=z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('automatic'),view:Pin,asset:Image}),
  z.strictObject({kind:z.literal('explicit'),view:Pin,asset:Image,reason:Reason}),
  z.strictObject({kind:z.literal('none'),reason:Reason})
]);
/** camera_placement_id stays the shot's camera identity; this pin fixes the adopted layout version containing it. */
export const ShotBlockingSchema=z.strictObject({plan:Pin,reference:ShotBlockingReferenceSchema});
export type ShotBlocking=z.infer<typeof ShotBlockingSchema>;
export const ShotBlockingChoiceSchema=z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('automatic')}),
  z.strictObject({kind:z.literal('explicit'),view:Pin,reason:Reason}),
  z.strictObject({kind:z.literal('none'),reason:Reason})
]);
export type ShotBlockingChoice=z.infer<typeof ShotBlockingChoiceSchema>;
