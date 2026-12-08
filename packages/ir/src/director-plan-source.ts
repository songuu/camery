import type {StoryboardPackageV09} from './anchor-native-schema.js';
import {DIRECTOR_SOURCE_LIMITS,DirectorPlanError,type DirectorPlan} from './director-plan.js';

export type DirectorSource=Pick<StoryboardPackageV09,'scenes'|'episodes'|'beats'|'lines'|'characters'>;
const order=<T extends {id:string;order_key:string}>(rows:T[])=>rows.toSorted((a,b)=>a.order_key<b.order_key?-1:a.order_key>b.order_key?1:a.id<b.id?-1:a.id>b.id?1:0);
/** Complete membership of one actual captured source view, including line speakers absent from scene.character_ids. */
export function collectDirectorSceneSource(source:DirectorSource,sceneId:string){
  const scene=source.scenes.find(row=>row.id===sceneId);if(!scene)throw new DirectorPlanError('NOT_FOUND','source scene '+sceneId);
  const episode=source.episodes.find(row=>row.id===scene.episode_id);if(!episode)throw new DirectorPlanError('NOT_FOUND','source parent episode '+scene.episode_id);
  const beats=order(source.beats.filter(row=>row.scene_id===scene.id));if(beats.length>DIRECTOR_SOURCE_LIMITS.beats)throw new DirectorPlanError('INPUT_LIMIT','complete director source beats');
  const positions=new Map(beats.map((row,index)=>[row.id,index])),lines=source.lines.filter(row=>positions.has(row.beat_id)).toSorted((a,b)=>positions.get(a.beat_id)!-positions.get(b.beat_id)!||(a.order_key<b.order_key?-1:a.order_key>b.order_key?1:a.id<b.id?-1:a.id>b.id?1:0));if(lines.length>DIRECTOR_SOURCE_LIMITS.lines)throw new DirectorPlanError('INPUT_LIMIT','complete director source lines');
  const ids=new Set([...scene.character_ids,...lines.map(row=>row.speaker_id)]),characters=source.characters.filter(row=>ids.has(row.id)).toSorted((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);if(characters.length>DIRECTOR_SOURCE_LIMITS.characters)throw new DirectorPlanError('INPUT_LIMIT','complete director source characters');if(characters.length!==ids.size)throw new DirectorPlanError('NOT_FOUND','complete director source characters');
  const readSet=[scene,episode,...beats,...lines,...characters].map(({id,version})=>({id,version})).toSorted((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);if(new Set(readSet.map(pin=>pin.id)).size!==readSet.length)throw new DirectorPlanError('INVALID_GRAPH','unique director source identities');
  return {scene,episode,beats,lines,characters,readSet};
}
/** Membership comparison only. The host must prove this source view belongs to the actual pinned native snapshot. */
export function directorPlanSourceMatches(plan:DirectorPlan,source:ReturnType<typeof collectDirectorSceneSource>):boolean{
  const basis=plan.basedOn,pins=new Map(source.readSet.map(row=>[row.id,row.version]));return basis.scene.id===source.scene.id&&basis.scene.version===source.scene.version&&basis.episode.id===source.episode.id&&basis.episode.version===source.episode.version&&basis.readSet.length===pins.size&&basis.readSet.every(pin=>pins.get(pin.id)===pin.version);
}
