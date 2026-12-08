import {captureScreenplay} from './boundary.js';
import {SCREENPLAY_OUTPUT_BYTES,ScreenplayLineBookSchema,ScreenplayError} from './contracts.js';
import {screenplayLineBookEntries} from './line-book-order.js';

const voices={on_screen:'画内对白',inner_monologue:'内心独白',off_screen:'画外对白',narration:'旁白'} as const;
/** A human-readable companion to the authoritative JSON; never normalize authored text or merge equal names. */
export function renderScreenplayLineBookText(input:unknown):string{
  const book=captureScreenplay(ScreenplayLineBookSchema,input,'line book text export',SCREENPLAY_OUTPUT_BYTES);
  const entries=screenplayLineBookEntries(book,'line book text export');
  const blocks=[`台词本：${book.title}`,`原分集：${book.episodeId}`,`完整台词数：${book.lineCount}`,'声音类型与原顺序保留；对白口型仅为原适用标记，不是已实测时长或正式采用证明。'];
  for(const {group,line} of entries){blocks.push(`[${String(line.sequence).padStart(4,'0')}] ${voices[line.kind]} · ${group.name}\n角色：${group.character.id} / v${group.character.version}\n场景：${line.sceneId} · 节拍：${line.beatId} · 台词：${line.id}\n口型适用：${line.lipSync}\n演绎原文：\n${line.delivery}\n台词原文：\n${line.text}`);}
  const text=blocks.join('\n\n')+'\n';if(new TextEncoder().encode(text).length>8_388_608)throw new ScreenplayError('INPUT_LIMIT','line book text export','text');return text;
}
