import type {ScreenplayDraft} from '@camery/script/screenplay/contracts';
import {screenplayDraftIdsUnique} from './screenplay-issue-location.js';

interface Address{sceneId:string;beatId:string}
export type ScreenplayTransferRequest=
  |(Address&{kind:'beat';target:{sceneId:string;beforeBeatId:string|null}})
  |(Address&{kind:'line';lineId:string;target:{sceneId:string;beatId:string;beforeLineId:string|null}});
export type ScreenplayTransferResult=
  |{status:'ready';draft:ScreenplayDraft;sceneId:string;beatId:string;lineIndex:number|null}
  |{status:'unavailable';reason:'ambiguous_ids'|'missing_source'|'missing_target'|'same_container'|'empty_scene'|'target_full'};

/** Move complete original objects. No ID, actor, origin, hook, module or continuity reference is rewritten. */
export function transferScreenplayDraft(draft:ScreenplayDraft,request:ScreenplayTransferRequest):ScreenplayTransferResult{
  const unavailable=(reason:Extract<ScreenplayTransferResult,{status:'unavailable'}>['reason']):ScreenplayTransferResult=>({status:'unavailable',reason});
  if(!screenplayDraftIdsUnique(draft))return unavailable('ambiguous_ids');
  const sourceScene=draft.scenes.find(scene=>scene.id===request.sceneId),sourceBeat=sourceScene?.beats.find(beat=>beat.id===request.beatId);
  if(!sourceScene||!sourceBeat)return unavailable('missing_source');
  const targetScene=draft.scenes.find(scene=>scene.id===request.target.sceneId);
  if(!targetScene)return unavailable('missing_target');
  if(request.kind==='beat'){
    const {beforeBeatId}=request.target;
    if(sourceScene.id===targetScene.id)return unavailable('same_container');
    if(sourceScene.beats.length<=1)return unavailable('empty_scene');
    if(targetScene.beats.length>=2048)return unavailable('target_full');
    const position=beforeBeatId===null?targetScene.beats.length:targetScene.beats.findIndex(beat=>beat.id===beforeBeatId);
    if(position<0)return unavailable('missing_target');
    const scenes=draft.scenes.map(scene=>scene.id===sourceScene.id?{...scene,beats:scene.beats.filter(beat=>beat.id!==sourceBeat.id)}:scene.id===targetScene.id?{...scene,beats:[...scene.beats.slice(0,position),sourceBeat,...scene.beats.slice(position)]}:scene);
    return {status:'ready',draft:{...draft,scenes},sceneId:targetScene.id,beatId:sourceBeat.id,lineIndex:null};
  }
  const {lineId}=request,{beatId:targetBeatId,beforeLineId}=request.target;
  const line=sourceBeat.lines.find(row=>row.id===lineId);if(!line)return unavailable('missing_source');
  const targetBeat=targetScene.beats.find(beat=>beat.id===targetBeatId);
  if(!targetBeat)return unavailable('missing_target');
  if(sourceBeat.id===targetBeat.id)return unavailable('same_container');
  if(targetBeat.lines.length>=8192)return unavailable('target_full');
  const position=beforeLineId===null?targetBeat.lines.length:targetBeat.lines.findIndex(row=>row.id===beforeLineId);
  if(position<0)return unavailable('missing_target');
  const from={...sourceBeat,lines:sourceBeat.lines.filter(row=>row.id!==line.id)},to={...targetBeat,lines:[...targetBeat.lines.slice(0,position),line,...targetBeat.lines.slice(position)]};
  const scenes=draft.scenes.map(scene=>scene.id!==sourceScene.id&&scene.id!==targetScene.id?scene:{...scene,beats:scene.beats.map(beat=>beat.id===sourceBeat.id?from:beat.id===targetBeat.id?to:beat)});
  return {status:'ready',draft:{...draft,scenes},sceneId:targetScene.id,beatId:targetBeat.id,lineIndex:position};
}
