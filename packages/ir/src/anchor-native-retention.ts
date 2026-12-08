import {z} from 'zod';
import {StableId} from './legacy/v05-schema.js';

export const AnchorSourcePinSchema=z.strictObject({collection:z.enum(['assets','anchors','anchor_views','panels','shots','scenes','locations','characters','lines']),id:StableId,version:z.int().positive().max(Number.MAX_SAFE_INTEGER)});
export type AnchorSourcePin=z.infer<typeof AnchorSourcePinSchema>;
export function anchorSourceKey(pin:AnchorSourcePin):string{return JSON.stringify([pin.collection,pin.id,pin.version]);}
export const AnchorRetainedSourceSchema=z.strictObject({pin:AnchorSourcePinSchema,reason:z.string().min(1).max(500).refine(value=>value.trim().length>0&&value.isWellFormed()&&!value.includes('\0'))});
export const AnchorRetainedSourcesSchema=z.array(AnchorRetainedSourceSchema).max(256).refine(values=>new Set(values.map(value=>anchorSourceKey(value.pin))).size===values.length,{message:'Retained native source versions must be unique'});
export type AnchorRetainedSource=z.infer<typeof AnchorRetainedSourceSchema>;
/** Trusted host records, not part of the public command. A local file cannot supply native history. */
export interface AnchorSourceHistoryRecord{collection:string;object_id:string;version:number;snapshot_revision:number;value:Record<string,unknown>|null}
