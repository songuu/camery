import {z} from 'zod';
import {StableId,RevisionRef} from './legacy/v05-schema.js';

export const KeyframeTargetTextSchema=z.string().min(1).max(2000).refine(value=>value.trim().length>0&&value.isWellFormed()&&!value.includes('\0'));
const NewPanel=z.discriminatedUnion('position',[
  z.strictObject({id:StableId,position:z.literal('start'),description:KeyframeTargetTextSchema}),
  z.strictObject({id:StableId,position:z.literal('end'),description:KeyframeTargetTextSchema}),
  z.strictObject({id:StableId,position:z.literal('intermediate'),offset_ratio:z.number().gt(0).lt(1),description:KeyframeTargetTextSchema})
]);
export const KeyframeTargetSchema=z.discriminatedUnion('kind',[z.strictObject({kind:z.literal('create'),value:NewPanel}),z.strictObject({kind:z.literal('revise'),pin:RevisionRef})]);
