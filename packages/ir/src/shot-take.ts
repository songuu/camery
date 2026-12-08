import {z} from 'zod';
import {ShotTake,Segment,Asset,Shot} from './legacy/v05-schema.js';
import {add,compare,rational,seconds,subtract} from '@camery/timeline';

/** A saved edit intention is not a fabricated asset or source interval. Materialization replaces this body under the same ID. */
export const PlannedShotTakeSchema=ShotTake.omit({media_asset_id:true,source_in:true,source_out:true}).extend({
  materialization:z.literal('planned'),media_asset_id:z.null(),source_in:z.null(),source_out:z.null(),planned_duration:z.number().positive()
});
export const NativeShotTakeSchema=z.union([ShotTake,PlannedShotTakeSchema]);
export type PlannedShotTake=z.infer<typeof PlannedShotTakeSchema>;
export type NativeShotTake=z.infer<typeof NativeShotTakeSchema>;
export type WithNativeShotTakes<T>=Omit<T,'shot_takes'>&{shot_takes:NativeShotTake[]};
const LineageIds=z.array(ShotTake.shape.id).min(1).max(65536).refine(ids=>new Set(ids).size===ids.length);
export const ShotTakeLineageSchema=z.strictObject({from_ids:LineageIds,to_ids:LineageIds,revision:z.int().positive().max(Number.MAX_SAFE_INTEGER)});
export const isPlannedShotTake=(take:NativeShotTake):take is PlannedShotTake=>take.media_asset_id===null;
export interface ShotTakeSourceIssue{code:string;field:string;message:string}
/** Exact pinned source declarations only. File availability and probe evidence remain outside the IR. */
export function shotTakeSourceIssues(take:NativeShotTake,shot:z.infer<typeof Shot>,segment:z.infer<typeof Segment>,asset:Pick<z.infer<typeof Asset>,'id'|'version'|'status'|'media_type'|'measured_seconds'|'generated_from_segment'>|null):ShotTakeSourceIssue[]{
  const issues:ShotTakeSourceIssue[]=[],error=(code:string,field:string,message:string)=>issues.push({code,field,message});
  if(segment.id!==take.segment_revision_id.id||segment.version!==take.segment_revision_id.version)error('TAKE_SOURCE','segment_revision_id','Expected exact pinned segment declaration');
  if(segment.rendition_id!==shot.rendition_id)error('TARGET','segment_revision_id','Take and segment belong to different renditions');
  if(isPlannedShotTake(take)){
    const required=rational(seconds(take.planned_duration).numerator*BigInt(take.playback_rate.numerator),seconds(take.planned_duration).denominator*BigInt(take.playback_rate.denominator));
    if(compare(required,subtract(subtract(seconds(segment.planned_duration),seconds(segment.handles.head)),seconds(segment.handles.tail)))>0)error('TAKE_PLAN_RANGE','planned_duration','Planned take exceeds the segment usable duration at its declared playback rate');
    return issues;
  }
  if(!asset||asset.id!==take.media_asset_id.id||asset.version!==take.media_asset_id.version){error('TAKE_SOURCE','media_asset_id','Expected exact pinned media declaration');return issues;}
  if(asset.generated_from_segment?.id!==segment.id||asset.generated_from_segment.version!==segment.version)error('TAKE_PROVENANCE','media_asset_id','Material was not generated from the pinned segment revision');
  if(asset.status!=='ready'||asset.media_type!=='video'||asset.measured_seconds==null)error('TAKE_MEDIA','media_asset_id','Concrete take requires declared ready video and measured duration');
  if(compare(seconds(take.source_out),seconds(take.source_in))<=0||compare(seconds(take.source_in),seconds(segment.handles.head))<0||asset.measured_seconds!=null&&compare(add(seconds(take.source_out),seconds(segment.handles.tail)),seconds(asset.measured_seconds))>0)error('TAKE_RANGE','source_out','Take lies outside the pinned material usable interval');
  return issues;
}
