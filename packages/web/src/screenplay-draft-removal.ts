import type {ScreenplayDraft} from '@camery/script/screenplay/contracts';
import {screenplayDraftIdsUnique} from './screenplay-issue-location.js';

type Scene=ScreenplayDraft['scenes'][number];
type Beat=Scene['beats'][number];
type Line=Beat['lines'][number];
export type ScreenplayRemovalRequest=
  |{kind:'scene';sceneId:string}
  |{kind:'beat';sceneId:string;beatId:string}
  |{kind:'line';sceneId:string;beatId:string;lineId:string};
export interface ScreenplayRemovalReference{path:string;label:string;ownerId:string|null;targetKind:'beat'|'line';targetId:string}
export type ScreenplayRemovalResult=
  |{status:'ready';draft:ScreenplayDraft;sourceValue:Scene|Beat|Line;sourceId:string;counts:{scenes:number;beats:number;lines:number};references:ScreenplayRemovalReference[]}
  |{status:'unavailable';reason:'ambiguous_ids'|'missing_source'|'last_scene'|'last_beat'};

/** Project a local removal and enumerate exact references that remain in the resulting draft. */
export function prepareScreenplayRemoval(draft:ScreenplayDraft,request:ScreenplayRemovalRequest):ScreenplayRemovalResult{
  if(!screenplayDraftIdsUnique(draft))return {status:'unavailable',reason:'ambiguous_ids'};
  const scene=draft.scenes.find(row=>row.id===request.sceneId);if(!scene)return {status:'unavailable',reason:'missing_source'};
  const beatId=request.kind==='scene'?null:request.beatId,beat=beatId===null?null:scene.beats.find(row=>row.id===beatId);
  let removedBeats:Beat[]=[],removedLine:Line|null=null,sourceValue:Scene|Beat|Line,next:ScreenplayDraft;
  if(request.kind==='scene'){
    if(draft.scenes.length<=1)return {status:'unavailable',reason:'last_scene'};
    sourceValue=scene;removedBeats=scene.beats;next={...draft,scenes:draft.scenes.filter(row=>row.id!==scene.id)};
  }else{
    if(!beat)return {status:'unavailable',reason:'missing_source'};
    if(request.kind==='beat'){
      if(scene.beats.length<=1)return {status:'unavailable',reason:'last_beat'};
      sourceValue=beat;removedBeats=[beat];next={...draft,scenes:draft.scenes.map(row=>row.id===scene.id?{...row,beats:row.beats.filter(item=>item.id!==beat.id)}:row)};
    }else{
      const {lineId}=request;removedLine=beat.lines.find(row=>row.id===lineId)??null;if(!removedLine)return {status:'unavailable',reason:'missing_source'};
      sourceValue=removedLine;next={...draft,scenes:draft.scenes.map(row=>row.id===scene.id?{...row,beats:row.beats.map(item=>item.id===beat.id?{...item,lines:item.lines.filter(line=>line.id!==lineId)}:item)}:row)};
    }
  }
  const beatIds=new Set(removedBeats.map(row=>row.id)),lineIds=new Set(removedBeats.flatMap(row=>row.lines.map(line=>line.id)));
  if(removedLine)lineIds.add(removedLine.id);
  const references:ScreenplayRemovalReference[]=[];
  for(const key of ['openingHook','closingHook'] as const){const hook=draft[key];if(hook&&beatIds.has(hook.beatId))references.push({path:`/${key}/beatId`,label:key==='openingHook'?'开场钩子':'集末卡点',ownerId:null,targetKind:'beat',targetId:hook.beatId});}
  draft.modules.forEach((module,index)=>module.beatIds.forEach((id,at)=>{if(beatIds.has(id))references.push({path:`/modules/${index}/beatIds/${at}`,label:`第 ${index+1} 项首集模块映射`,ownerId:module.moduleId,targetKind:'beat',targetId:id});}));
  draft.continuity.forEach((event,index)=>{
    const target=event.evidence.event;
    if((target.kind==='beat'?beatIds:lineIds).has(target.id))references.push({path:`/continuity/${index}/evidence/event`,label:`第 ${index+1} 项四账声明 · ${event.op}`,ownerId:event.id,targetKind:target.kind,targetId:target.id});
  });
  return {status:'ready',draft:next,sourceValue,sourceId:sourceValue.id,counts:{scenes:request.kind==='scene'?1:0,beats:beatIds.size,lines:lineIds.size},references};
}
