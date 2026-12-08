import type {ScreenplayIssueLocation} from './screenplay-issue-location.js';

/** Resolve only known editor markers; IDs are compared as data, never interpolated into selectors. */
export function screenplayEditorNode(owner:HTMLElement,target:ScreenplayIssueLocation):HTMLElement|null{
  if(target.kind==='line')return Array.from(owner.querySelectorAll<HTMLElement>('[data-screenplay-line]')).find(row=>row.dataset['screenplayLine']===target.lineId)??null;
  if(target.kind==='beat')return Array.from(owner.querySelectorAll<HTMLElement>('[data-screenplay-beat]')).find(row=>row.dataset['screenplayBeat']===target.beatId)??null;
  if(target.kind==='scene')return Array.from(owner.querySelectorAll<HTMLElement>('[data-screenplay-scene]')).find(row=>row.dataset['screenplayScene']===target.sceneId)??null;
  if(target.kind==='title')return owner.querySelector<HTMLTextAreaElement>('[data-screenplay-field="剧本标题"] textarea');
  if(target.kind==='structure'){
    const {field,index}=target;
    const node=field!=='modules'?Array.from(owner.querySelectorAll<HTMLElement>('[data-screenplay-hook]')).find(row=>row.dataset['screenplayHook']===field):index===null?null:Array.from(owner.querySelectorAll<HTMLElement>('[data-screenplay-module]')).find(row=>row.dataset['screenplayModule']===String(index));
    return node??owner.querySelector<HTMLElement>('[data-screenplay-structure]');
  }
  if(target.kind==='context'&&target.section==='structure')return owner.querySelector<HTMLElement>('[data-screenplay-structure]');
  return null;
}
