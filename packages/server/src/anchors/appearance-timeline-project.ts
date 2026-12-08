import type {StoryboardPackage} from '@camery/ir';
import type {AppearanceTimelineQuery,AppearanceTimelineRow} from '@camery/ir/appearance-timeline';
import {ProjectApplicationError} from '../projects/intent-contracts.js';

const compare=(a:{order_key:string;id:string},b:{order_key:string;id:string})=>a.order_key<b.order_key?-1:a.order_key>b.order_key?1:a.id<b.id?-1:a.id>b.id?1:0;
const named=(row:{id:string;version:number},label:string)=>({id:row.id,version:row.version,label});
function fail(context:string):never{throw new ProjectApplicationError('STORAGE_FAILED','appearance timeline '+context);}
/** Complete native applicability only. No text recognition, inferred continuity, rendition merge or new appearance identities. */
export function projectAppearanceTimeline(head:StoryboardPackage,query:AppearanceTimelineQuery){
  if(head.revision.status!=='adopted')fail('adopted snapshot required');
  const episodes=new Map(head.episodes.map(row=>[row.id,row])),scenes=new Map(head.scenes.map(row=>[row.id,row])),characters=new Map(head.characters.map(row=>[row.id,row])),beats=new Map(head.beats.map(row=>[row.id,row]));
  if(episodes.size!==head.episodes.length||scenes.size!==head.scenes.length||characters.size!==head.characters.length||beats.size!==head.beats.length)fail('duplicate native identity');
  const scriptScenes=new Map<string,Set<string>>(),dialogueScenes=new Map<string,Set<string>>(),applicabilityScenes=new Map<string,Set<string>>(),appearances=new Map<string,StoryboardPackage['appearances']>(),scenesByEpisode=new Map<string,StoryboardPackage['scenes']>();
  const add=(map:Map<string,Set<string>>,characterId:string,sceneId:string)=>{if(!characters.has(characterId)||!scenes.has(sceneId))fail('character and scene ancestry');let values=map.get(characterId);if(!values){values=new Set();map.set(characterId,values);}values.add(sceneId);};
  for(const scene of head.scenes){if(!episodes.has(scene.episode_id))fail('scene episode ancestry');const values=scenesByEpisode.get(scene.episode_id)??[];values.push(scene);scenesByEpisode.set(scene.episode_id,values);for(const id of scene.character_ids)add(scriptScenes,id,scene.id);}
  for(const line of head.lines){const beat=beats.get(line.beat_id);if(!beat)fail('dialogue beat ancestry');add(dialogueScenes,line.speaker_id,beat.scene_id);}
  for(const row of head.appearances){if(!characters.has(row.character_id))fail('appearance character');const values=appearances.get(row.character_id)??[];values.push(row);appearances.set(row.character_id,values);for(const id of row.scene_ids)add(applicabilityScenes,row.character_id,id);}
  if(query.section==='characters')return {section:query.section,items:head.characters.toSorted((a,b)=>a.id<b.id?-1:a.id>b.id?1:0).map(row=>({...named(row,row.name),appearanceCount:appearances.get(row.id)?.length??0,scriptSceneCount:new Set([...(scriptScenes.get(row.id)??[]),...(dialogueScenes.get(row.id)??[])]).size,applicabilitySceneCount:applicabilityScenes.get(row.id)?.size??0}))};
  const character=characters.get(query.characterId);if(!character)throw new ProjectApplicationError('NOT_FOUND','appearance timeline native character');
  const variants=appearances.get(character.id)??[],byScene=new Map<string,typeof variants>();
  for(const variant of variants)for(const id of new Set(variant.scene_ids)){const values=byScene.get(id)??[];values.push(variant);byScene.set(id,values);}
  if(query.section==='variants'){
    const scene=scenes.get(query.sceneId);if(!scene)throw new ProjectApplicationError('NOT_FOUND','appearance timeline native scene');
    return {section:query.section,character:named(character,character.name),scene:named(scene,scene.title),items:(byScene.get(scene.id)??[]).toSorted((a,b)=>a.id<b.id?-1:a.id>b.id?1:0).map(row=>({...named(row,row.label),descriptionLength:row.description.length,referenceCount:row.reference_asset_ref_ids.length}))};
  }
  if(query.episodeId&&!episodes.has(query.episodeId))throw new ProjectApplicationError('NOT_FOUND','appearance timeline native episode');
  const included=new Set([...(scriptScenes.get(character.id)??[]),...(dialogueScenes.get(character.id)??[]),...(applicabilityScenes.get(character.id)??[])]);
  const ordered=head.episodes.toSorted(compare).flatMap(episode=>query.episodeId&&episode.id!==query.episodeId?[]:(scenesByEpisode.get(episode.id)??[]).filter(row=>included.has(row.id)).toSorted(compare));
  const items:AppearanceTimelineRow[]=[];let previous:AppearanceTimelineRow|null=null;
  for(const [index,scene]of ordered.entries()){
    const episode=episodes.get(scene.episode_id)!,applicable=byScene.get(scene.id)??[],one=applicable.length===1?applicable[0]!:null;
    const transition=!previous?'start_of_scope':!previous.appearance||!one?'undetermined':previous.appearance.id===one.id&&previous.appearance.version===one.version?'same_applicable':'applicability_changed';
    const row:AppearanceTimelineRow={sequence:index+1,episode:named(episode,episode.title),scene:named(scene,scene.title),scriptPresence:scriptScenes.get(character.id)?.has(scene.id)??false,dialoguePresence:dialogueScenes.get(character.id)?.has(scene.id)??false,applicableCount:applicable.length,appearance:one?named(one,one.label):null,applicability:one?'single_applicable':applicable.length?'overlapping_applicability':'unassigned',transition,previous:previous?{episode:{id:previous.episode.id,version:previous.episode.version},scene:{id:previous.scene.id,version:previous.scene.version},applicableCount:previous.applicableCount,appearance:previous.appearance?{id:previous.appearance.id,version:previous.appearance.version}:null}:null};
    items.push(row);previous=row;
  }
  return {section:query.section,character:named(character,character.name),episodeId:query.episodeId??null,counts:{scenes:items.length,unassigned:items.filter(row=>row.applicability==='unassigned').length,overlapping:items.filter(row=>row.applicability==='overlapping_applicability').length,changed:items.filter(row=>row.transition==='applicability_changed').length},items};
}
