import type {ScreenplayDraft} from '@camery/script/screenplay/contracts';
import {screenplayIssueLocation,type ScreenplayIssueLocation} from './screenplay-issue-location.js';
import {screenplayVoiceNames,screenplayBeatNames} from './screenplay-draft-presentation.js';

export type ScreenplaySearchKind='scene'|'beat'|'line';
export interface ScreenplaySearchField{label:string;text:string}
export interface ScreenplaySearchRow{kind:ScreenplaySearchKind;id:string;path:string;label:string;voice:keyof typeof screenplayVoiceNames|null;fields:readonly ScreenplaySearchField[]}
export type ScreenplaySearchLocation=Extract<ScreenplayIssueLocation,{kind:'scene'|'beat'|'line'}>;
export interface ScreenplaySearchFocus{sequence:number;draft:ScreenplayDraft;draftText:string;row:ScreenplaySearchRow;location:ScreenplaySearchLocation}
const field=(label:string,text:string):ScreenplaySearchField=>({label,text});

/** Index the complete current draft in authored scene/beat/line order, never only the visible editor page. */
export function screenplayDraftSearchRows(draft:ScreenplayDraft):ScreenplaySearchRow[]{
  const rows:ScreenplaySearchRow[]=[];
  draft.scenes.forEach((scene,si)=>{
    const path=`/scenes/${si}`;
    rows.push({kind:'scene',id:scene.id,path,label:`第 ${si+1} 场 · ${scene.title||'（原标题为空）'}`,voice:null,fields:[field('场景 ID',scene.id),field('场景标题',scene.title),...(scene.locationId===null?[]:[field('场地 ID',scene.locationId)]),...scene.characterIds.map(id=>field('参与角色 ID',id)),field('开始状态',scene.startState),field('结束状态',scene.endState)]});
    scene.beats.forEach((beat,bi)=>{
      const beatPath=`${path}/beats/${bi}`;
      rows.push({kind:'beat',id:beat.id,path:beatPath,label:`第 ${si+1} 场 · 第 ${bi+1} 拍 · ${screenplayBeatNames[beat.kind]}`,voice:null,fields:[field('节拍 ID',beat.id),field('节拍类别',beat.kind),field('类别名称',screenplayBeatNames[beat.kind]),field('完整节拍摘要',beat.summary),...beat.outlineBeatIds.map(id=>field('大纲节拍 ID',id)),field('来源类型',beat.origin.kind),...(beat.origin.reason===null?[]:[field('来源理由',beat.origin.reason)]),...beat.origin.citations.flatMap(citation=>[field('来源引用 ID',citation.referenceId),field('引用关系',citation.relationship),...(citation.quote===null?[]:[field('原引文',citation.quote)])]),field('计划停顿下限 ms',String(beat.plannedPause.minMs)),field('计划停顿上限 ms',String(beat.plannedPause.maxMs))]});
      beat.lines.forEach((line,li)=>rows.push({kind:'line',id:line.id,path:`${beatPath}/lines/${li}`,label:`第 ${si+1} 场 · 第 ${bi+1} 拍 · 第 ${li+1} 句`,voice:line.kind,fields:[field('台词 ID',line.id),field('原生说话人 ID',line.speakerId),field('声音枚举',line.kind),field('声音名称',screenplayVoiceNames[line.kind]),field('完整台词',line.text),field('演绎说明',line.delivery)]}));
    });
  });
  return rows;
}

/** Re-resolve the exact producer path and local ID in this draft; a former index is never enough. */
export function screenplayDraftSearchLocation(draft:ScreenplayDraft,row:ScreenplaySearchRow):ScreenplaySearchLocation|null{
  const target=screenplayIssueLocation(draft,row.path);
  if(!target||target.kind!==row.kind)return null;
  if(target.kind==='scene'&&target.sceneId===row.id||target.kind==='beat'&&target.beatId===row.id||target.kind==='line'&&target.lineId===row.id)return target;
  return null;
}
