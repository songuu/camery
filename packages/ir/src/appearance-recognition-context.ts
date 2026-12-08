import type {StoryboardPackage} from './schema.js';
import {AppearanceRecognitionQuerySchema,AppearanceRecognitionContextSchema,AppearanceRecognitionError,type AppearanceRecognitionQuery,type AppearanceRecognitionContext} from './appearance-recognition.js';

const compare=(a:{order_key:string;id:string},b:{order_key:string;id:string})=>a.order_key<b.order_key?-1:a.order_key>b.order_key?1:a.id<b.id?-1:a.id>b.id?1:0;
function fail(code:AppearanceRecognitionError['code'],context:string):never{throw new AppearanceRecognitionError(code,context);}
/** Trusted native head projection. All selected scene text remains present, even when the character is absent from its index. */
export function projectAppearanceRecognitionContext(head:StoryboardPackage,input:AppearanceRecognitionQuery):AppearanceRecognitionContext{
  const parsed=AppearanceRecognitionQuerySchema.safeParse(input);if(!parsed.success)fail('INVALID_INPUT','source query');const query=parsed.data;
  if(head.revision.status!=='adopted'||head.project.id!==query.expectedProjectId||head.package_id!==query.expectedPackageId||head.revision.number!==query.expectedSnapshotRevision)fail('CONFLICT','original adopted native source');
  const episode=head.episodes.find(row=>row.id===query.episodeId),character=head.characters.find(row=>row.id===query.characterId);if(!episode||!character)fail('NOT_FOUND','native episode or character');
  const ordered=head.scenes.filter(row=>row.episode_id===episode.id).toSorted(compare);let selected=ordered;
  if(query.sceneRange){const first=ordered.findIndex(row=>row.id===query.sceneRange!.firstSceneId),last=ordered.findIndex(row=>row.id===query.sceneRange!.lastSceneId);if(first<0||last<first)fail('INVALID_INPUT','contiguous original scene range');selected=ordered.slice(first,last+1);}
  if(selected.length===0)fail('INCOMPLETE','selected episode has no scenes');if(selected.length>256)fail('INPUT_LIMIT','complete scene range');
  const sceneIds=new Set(selected.map(row=>row.id)),readSet=new Map<string,{id:string;version:number}>(),blocks:AppearanceRecognitionContext['blocks']=[];
  const add=(row:{id:string;version:number})=>{if(readSet.has(row.id))fail('INVALID_INPUT','duplicate source identity');readSet.set(row.id,{id:row.id,version:row.version});};add(episode);add(character);
  const beatsByScene=new Map<string,StoryboardPackage['beats']>(),linesByBeat=new Map<string,StoryboardPackage['lines']>();
  for(const beat of head.beats)if(sceneIds.has(beat.scene_id)){const values=beatsByScene.get(beat.scene_id)??[];values.push(beat);beatsByScene.set(beat.scene_id,values);}
  const selectedBeatIds=new Set([...beatsByScene.values()].flatMap(rows=>rows.map(row=>row.id)));
  for(const line of head.lines)if(selectedBeatIds.has(line.beat_id)){const values=linesByBeat.get(line.beat_id)??[];values.push(line);linesByBeat.set(line.beat_id,values);}
  const block=(sceneId:string,collection:'scenes'|'beats'|'lines',row:{id:string;version:number},field:AppearanceRecognitionContext['blocks'][number]['source']['field'],text:string,speakerId:string|null=null,lineKind:AppearanceRecognitionContext['blocks'][number]['lineKind']=null)=>{blocks.push({id:`${collection}.${row.id}.${field}`,sceneId,source:{collection,id:row.id,version:row.version,field},text,speakerId,lineKind});};
  for(const scene of selected){
    add(scene);for(const field of ['script_text','start_state','end_state'] as const)block(scene.id,'scenes',scene,field,scene[field]);
    for(const beat of (beatsByScene.get(scene.id)??[]).toSorted(compare)){add(beat);block(scene.id,'beats',beat,'summary',beat.summary);
      for(const line of (linesByBeat.get(beat.id)??[]).toSorted(compare)){add(line);for(const field of ['text','delivery'] as const)block(scene.id,'lines',line,field,line[field],line.speaker_id,line.kind);}
    }
  }
  const appearances=head.appearances.filter(row=>row.character_id===character.id).toSorted((a,b)=>a.id<b.id?-1:a.id>b.id?1:0).map(row=>{add(row);return {id:row.id,version:row.version,label:row.label,description:row.description,applicableSceneIds:[...new Set(row.scene_ids.filter(id=>sceneIds.has(id)))]};});
  const value={contractVersion:1,projectId:head.project.id,packageId:head.package_id,schemaVersion:head.schema_version,snapshotRevision:head.revision.number,episode:{id:episode.id,version:episode.version,label:episode.title},character:{id:character.id,version:character.version,label:character.name,role:character.role},sceneRange:query.sceneRange,scenes:selected.map((row,index)=>({id:row.id,version:row.version,label:row.title,sequence:index+1,characterIds:[...row.character_ids]})),blocks,appearances,readSet:[...readSet.values()],coverage:'all_native_text_in_selected_scenes',mediaProof:'not_loaded'};
  const context=AppearanceRecognitionContextSchema.safeParse(value);if(!context.success)fail('INPUT_LIMIT','complete native text projection or bounded fields');return context.data;
}
