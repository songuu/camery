import {z} from 'zod';
import {captureScreenplay} from './boundary.js';
import {SCREENPLAY_OUTPUT_BYTES,ScreenplayDraftSchema,ScreenplayTimingSchema,ScreenplayLineBookSchema,ScreenplayError} from './contracts.js';
import type {ScreenplayLineBook} from './contracts.js';

const Input=z.strictObject({draft:ScreenplayDraftSchema,timing:ScreenplayTimingSchema,lineBook:ScreenplayLineBookSchema});
const voices={on_screen:'画内对白',inner_monologue:'内心独白',off_screen:'画外对白',narration:'旁白'} as const;
const beats={action:'动作',dialogue:'对白',narration:'叙述'} as const;
const MAX_TEXT_BYTES=8_388_608;

/** Render original scene/beat order; textual export establishes neither adoption nor measured duration. */
export function renderScreenplayScriptText(input:unknown):string{
  const{draft,timing,lineBook}=captureScreenplay(Input,input,'script text export',SCREENPLAY_OUTPUT_BYTES);
  const invalid=(path:string):never=>{throw new ScreenplayError('INVALID_REFERENCE','script text export',path);};
  const range=(value:{minMs:number;maxMs:number})=>{if(value.minMs>value.maxMs)invalid('timing.range');return `${value.minMs}–${value.maxMs} ms`;};
  if(draft.episodeId!==timing.episodeId||draft.episodeId!==lineBook.episodeId||draft.title!==lineBook.title||draft.scenes.length!==timing.scenes.length||lineBook.lineCount!==lineBook.order.length)invalid('episode');
  type Group=ScreenplayLineBook['speakers'][number];type Line=Group['lines'][number];
  const groups=new Set<string>(),bookLines=new Map<string,{group:Group;line:Line}>();
  for(const group of lineBook.speakers){if(groups.has(group.character.id))invalid('speakers');groups.add(group.character.id);for(const line of group.lines){if(bookLines.has(line.id)||line.lipSync!==(line.kind==='on_screen'?'eligible_if_visible':'never'))invalid('lineBook.lines');bookLines.set(line.id,{group,line});}}
  if(bookLines.size!==lineBook.lineCount)invalid('lineBook.lineCount');
  const blocks:string[]=[],encoder=new TextEncoder();let size=1,lineIndex=0;
  const append=(text:string)=>{size+=encoder.encode(text).byteLength+(blocks.length===0?0:2);if(size>MAX_TEXT_BYTES)throw new ScreenplayError('INPUT_LIMIT','script text export','text');blocks.push(text);};
  append(`剧本：${draft.title}\n原分集：${draft.episodeId}\n完整场景：${draft.scenes.length} · 完整台词：${lineBook.lineCount}\n估时合计：${range(timing.total)}\n原语速配置：${timing.profile.id} / v${timing.profile.version}\n估时依据：${timing.basis}\n估时与计划停顿不是实测；本文件是原候选／审阅输出的可读副本，不是正式采用或定稿证明。`);
  const sceneIds=new Set<string>(),beatIds=new Set<string>(),lineIds=new Set<string>();
  for(const[sceneIndex,scene]of draft.scenes.entries()){
    const sceneTiming=timing.scenes[sceneIndex];if(!sceneTiming||sceneIds.has(scene.id)||sceneTiming.sceneId!==scene.id||sceneTiming.beats.length!==scene.beats.length)invalid('scenes');sceneIds.add(scene.id);
    append(`【场景 ${sceneIndex+1}】${scene.title}\n原场景：${scene.id}\n场地引用：${scene.locationId??'null · 未指定'}\n参与角色引用：${scene.characterIds.length?scene.characterIds.join('、'):'未记录'}\n原场景估时：${range(sceneTiming!.total)}\n开场状态原文：\n${scene.startState}\n结束状态原文：\n${scene.endState}`);
    for(const[beatIndex,beat]of scene.beats.entries()){
      const beatTiming=sceneTiming!.beats[beatIndex];if(!beatTiming||beatIds.has(beat.id)||beatTiming.beatId!==beat.id||beatTiming.lines.length!==beat.lines.length||beatTiming.plannedPause.minMs!==beat.plannedPause.minMs||beatTiming.plannedPause.maxMs!==beat.plannedPause.maxMs)invalid('beats');beatIds.add(beat.id);
      append(`［节拍 ${sceneIndex+1}.${beatIndex+1} · ${beats[beat.kind]}］${beat.id}\n原节拍估时：${range(beatTiming!.total)}\n原动作／停顿计划：${range(beat.plannedPause)}\n节拍摘要原文：\n${beat.summary}\n对应大纲节拍：${beat.outlineBeatIds.length?beat.outlineBeatIds.join('、'):'未记录'}\n来源类型：${beat.origin.kind}\n来源理由原文：\n${beat.origin.reason??'null · 未记录'}\n来源引用原记录：\n${JSON.stringify(beat.origin.citations,null,2)}`);
      for(const[localIndex,line]of beat.lines.entries()){
        const original=bookLines.get(line.id),estimate=beatTiming!.lines[localIndex];
        if(!original||!estimate||lineIds.has(line.id)||lineBook.order[lineIndex]!==line.id||original.line.sequence!==lineIndex+1||original.group.character.id!==line.speakerId||original.line.sceneId!==scene.id||original.line.beatId!==beat.id||original.line.kind!==line.kind||original.line.text!==line.text||original.line.delivery!==line.delivery||estimate.lineId!==line.id||estimate.kind!==line.kind)invalid('lines');
        lineIds.add(line.id);lineIndex++;
        append(`[${String(lineIndex).padStart(4,'0')}] ${voices[line.kind]} · ${original!.group.name}\n角色：${original!.group.character.id} / v${original!.group.character.version}\n原台词：${line.id}\n原发声估时：${range(estimate!.duration)} · 原计数单位：${estimate!.units}\n原口型适用：${original!.line.lipSync}\n演绎原文：\n${line.delivery}\n台词原文：\n${line.text}`);
      }
    }
  }
  if(lineIndex!==lineBook.lineCount)invalid('complete line coverage');
  for(const[kind,hook]of [['开场钩子',draft.openingHook],['集末卡点',draft.closingHook]] as const){if(hook&&!beatIds.has(hook.beatId))invalid('hook');append(`${kind}原记录：\n${hook?`节拍：${hook.beatId}\n类型：${hook.type}\n理由原文：\n${hook.reason}`:'null · 原稿未记录'}`);}
  for(const module of draft.modules)if(module.beatIds.some(id=>!beatIds.has(id)))invalid('modules');
  append(`首集模块对应原记录：\n${JSON.stringify(draft.modules,null,2)}`);
  append(`连续性事件原记录（候选事件，不代表四账采用）：\n${JSON.stringify(draft.continuity,null,2)}`);
  return blocks.join('\n\n')+'\n';
}
