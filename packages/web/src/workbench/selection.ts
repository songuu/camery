import {z} from 'zod';
import {RevisionRef} from '@camery/ir';
import type {StoryboardWorkbench} from '@camery/ir/storyboard-workbench';
import {storyboardPin,type StoryboardViewRow} from './projection.js';

export const StoryboardSelectionSchema=z.strictObject({shot:RevisionRef.nullable(),beat:RevisionRef.nullable(),line:RevisionRef.nullable()}).refine(value=>(value.shot===null||value.beat===null&&value.line===null)&&(value.line===null||value.beat!==null));
export type StoryboardSelection=z.infer<typeof StoryboardSelectionSchema>;
export const emptyStoryboardSelection=():StoryboardSelection=>({shot:null,beat:null,line:null});
export function storyboardSelection(value:StoryboardWorkbench,kind:'shot'|'beat'|'line',pin:{id:string;version:number}):StoryboardSelection{
  const key=storyboardPin(pin),source=kind==='shot'?value.rhythm.source.shots:kind==='beat'?value.beats:value.lines,row=source.find(row=>storyboardPin(row)===key);if(!row)throw new Error('Selection does not belong to this exact storyboard source');
  if(kind==='shot')return {shot:pin,beat:null,line:null};if(kind==='beat')return {shot:null,beat:pin,line:null};const line=value.lines.find(row=>storyboardPin(row)===key)!,beat=value.beats.find(row=>row.id===line.beat_id)!;return {shot:null,beat:{id:beat.id,version:beat.version},line:pin};
}
export function linkedStoryboardShots(value:StoryboardWorkbench,rows:readonly StoryboardViewRow[],selection:StoryboardSelection){
  if(selection.shot)return new Set(rows.filter(row=>storyboardPin(row.ref)===storyboardPin(selection.shot!)).map(row=>row.ref.id));
  const line=selection.line?value.lines.find(row=>storyboardPin(row)===storyboardPin(selection.line!)):null;if(line?.only_rendition_ids&&!line.only_rendition_ids.includes(value.rhythm.source.rendition.id))return new Set<string>();
  return new Set(selection.beat?rows.filter(row=>row.shot.beat_refs.includes(selection.beat!.id)).map(row=>row.ref.id):[]);
}
