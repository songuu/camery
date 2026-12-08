import type {ScreenplayDraft} from '@camery/script/screenplay/contracts';
import {screenplayDraftIdsUnique,type ScreenplayIssueLocation} from './screenplay-issue-location.js';

export type ScreenplayOrderSource=
  |{kind:'scene';sceneId:string}
  |{kind:'beat';sceneId:string;beatId:string}
  |{kind:'line';sceneId:string;beatId:string;lineId:string};
export type ScreenplayOrderRequest=ScreenplayOrderSource&{toIndex:number};
export type ScreenplayOrderLocation=Extract<ScreenplayIssueLocation,{kind:'scene'|'beat'|'line'}>;
export type ScreenplayOrderResult=
  |{status:'unavailable';reason:'ambiguous_ids'|'missing_source'|'invalid_position'|'same_position'}
  |{status:'ready';draft:ScreenplayDraft;sourceId:string;sourceValue:unknown;fromIndex:number;toIndex:number;count:number;affected:Array<{id:string;oldIndex:number;newIndex:number}>;location:ScreenplayOrderLocation};

function move<T>(rows:readonly T[],from:number,to:number):T[]{const next=[...rows],item=next.splice(from,1)[0]!;next.splice(to,0,item);return next;}
/** A final ordinal in the same container; every moved original object and all external references stay intact. */
export function prepareScreenplayOrder(draft:ScreenplayDraft,request:ScreenplayOrderRequest):ScreenplayOrderResult{
  if(!screenplayDraftIdsUnique(draft))return {status:'unavailable',reason:'ambiguous_ids'};
  const sceneIndex=draft.scenes.findIndex(scene=>scene.id===request.sceneId),scene=draft.scenes[sceneIndex];if(!scene)return {status:'unavailable',reason:'missing_source'};
  const beatIndex=request.kind==='scene'?-1:scene.beats.findIndex(beat=>beat.id===request.beatId),beat=scene.beats[beatIndex];
  if(request.kind!=='scene'&&!beat)return {status:'unavailable',reason:'missing_source'};
  const lineIndex=request.kind==='line'?beat!.lines.findIndex(line=>line.id===request.lineId):-1;
  const rows=request.kind==='scene'?draft.scenes:request.kind==='beat'?scene.beats:beat!.lines;
  const fromIndex=request.kind==='scene'?sceneIndex:request.kind==='beat'?beatIndex:lineIndex,toIndex=request.toIndex;
  if(fromIndex<0)return {status:'unavailable',reason:'missing_source'};
  if(!Number.isSafeInteger(toIndex)||toIndex<0||toIndex>=rows.length)return {status:'unavailable',reason:'invalid_position'};
  if(toIndex===fromIndex)return {status:'unavailable',reason:'same_position'};
  const reordered=move<{id:string}>(rows,fromIndex,toIndex),originalPositions=new Map(rows.map((row,index)=>[row.id,index]));
  const first=Math.min(fromIndex,toIndex),last=Math.max(fromIndex,toIndex),affected=reordered.slice(first,last+1).map((row,index)=>({id:row.id,oldIndex:originalPositions.get(row.id)!,newIndex:first+index}));
  let next:ScreenplayDraft,location:ScreenplayOrderLocation;
  if(request.kind==='scene'){
    next={...draft,scenes:move(draft.scenes,fromIndex,toIndex)};location={kind:'scene',sceneId:scene.id,label:`移至第 ${toIndex+1} 场`};
  }else if(request.kind==='beat'){
    next={...draft,scenes:draft.scenes.map((row,index)=>index===sceneIndex?{...scene,beats:move(scene.beats,fromIndex,toIndex)}:row)};location={kind:'beat',sceneId:scene.id,beatId:beat!.id,label:`本场移至第 ${toIndex+1} 拍`};
  }else{
    next={...draft,scenes:draft.scenes.map((row,index)=>index===sceneIndex?{...scene,beats:scene.beats.map((row,index)=>index===beatIndex?{...beat!,lines:move(beat!.lines,fromIndex,toIndex)}:row)}:row)};location={kind:'line',sceneId:scene.id,beatId:beat!.id,lineId:beat!.lines[lineIndex]!.id,lineIndex:toIndex,label:`本拍移至第 ${toIndex+1} 句`};
  }
  return {status:'ready',draft:next,sourceId:rows[fromIndex]!.id,sourceValue:rows[fromIndex]!,fromIndex,toIndex,count:rows.length,affected,location};
}
