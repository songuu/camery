import {z} from 'zod';
import {StableId,RevisionRef} from './legacy/v05-schema.js';
import {compare,seconds} from '@camery/timeline';

export const RHYTHM_PLAN_BYTES=262144,RHYTHM_NATIVE_COMMAND_BYTES=262144;
const Revision=z.int().positive().max(Number.MAX_SAFE_INTEGER),Key=z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$(?![\s\S])/);
export const RhythmPlanMarkerSchema=z.strictObject({key:Key,shot:RevisionRef,offset:z.number().nonnegative(),text:z.string().min(1).max(1000).refine(value=>value.trim().length>0&&value.isWellFormed()&&!value.includes('\0'))});
export const RhythmPlanMarkersSchema=z.array(RhythmPlanMarkerSchema).max(128).refine(rows=>new Set(rows.map(row=>row.key)).size===rows.length);
export const RhythmPlanSchema=z.strictObject({id:StableId,version:Revision,basedOn:z.strictObject({projectId:StableId,packageId:StableId,snapshotRevision:Revision,episode:RevisionRef,rendition:RevisionRef,timing:z.enum(['planned','measured_if_available']),readSet:z.array(RevisionRef).min(2).max(258)}),markers:RhythmPlanMarkersSchema});
export type RhythmPlan=z.infer<typeof RhythmPlanSchema>;
export class RhythmPlanError extends Error{override readonly name='RhythmPlanError';constructor(readonly code:'INVALID_INPUT'|'INVALID_GRAPH'|'CONFLICT'|'NOT_FOUND'|'INPUT_LIMIT',readonly context:string){super(`${code}: ${context}`);}}
export interface RhythmPlanSource{
  episodes:Array<{id:string;version:number}>;renditions:Array<{id:string;version:number;kind:string}>;
  scenes:Array<{id:string;version:number;episode_id:string}>;
  shots:Array<{id:string;version:number;scene_id:string;rendition_id:string;duration:{planned:number;measured:number|null}}>;
}
const pin=(row:{id:string;version:number})=>({id:row.id,version:row.version}),same=(a:{id:string;version:number},b:{id:string;version:number})=>a.id===b.id&&a.version===b.version;
/** Only the marked shot, its original parent scene and exact episode/video sources are needed for a relative annotation. */
export function rhythmPlanReadSet(source:RhythmPlanSource,episodeId:string,renditionId:string,timing:RhythmPlan['basedOn']['timing'],markers:RhythmPlan['markers']){
  const episode=source.episodes.find(row=>row.id===episodeId),rendition=source.renditions.find(row=>row.id===renditionId);if(!episode||!rendition||rendition.kind!=='video')throw new RhythmPlanError('NOT_FOUND','original rhythm scope');
  const reads=new Map([episode,rendition].map(row=>[row.id,pin(row)]));
  for(const marker of markers){const shot=source.shots.find(row=>same(row,marker.shot)),scene=shot?source.scenes.find(row=>row.id===shot.scene_id):null;if(!shot||!scene||scene.episode_id!==episodeId||shot.rendition_id!==renditionId)throw new RhythmPlanError('CONFLICT','marked shot version and original episode / rendition');
    const duration=timing==='measured_if_available'&&shot.duration.measured!==null?shot.duration.measured:shot.duration.planned;if(compare(seconds(marker.offset),seconds(duration))>0)throw new RhythmPlanError('INVALID_INPUT','marker offset outside original shot');reads.set(shot.id,pin(shot));reads.set(scene.id,pin(scene));}
  return {episode:pin(episode),rendition:pin(rendition),readSet:[...reads.values()].toSorted((a,b)=>a.id<b.id?-1:a.id>b.id?1:a.version-b.version)};
}
export function rhythmPlanSourceMatches(plan:RhythmPlan,source:RhythmPlanSource):boolean{try{const basis=plan.basedOn,actual=rhythmPlanReadSet(source,basis.episode.id,basis.rendition.id,basis.timing,plan.markers),expected=new Set(actual.readSet.map(row=>row.id+'/'+row.version));return same(actual.episode,basis.episode)&&same(actual.rendition,basis.rendition)&&basis.readSet.length===expected.size&&new Set(basis.readSet.map(row=>row.id+'/'+row.version)).size===expected.size&&basis.readSet.every(row=>expected.has(row.id+'/'+row.version));}catch{return false;}}
