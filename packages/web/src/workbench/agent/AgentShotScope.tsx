import {useMemo,useState} from 'react';
import type {StoryboardWorkbench} from '@camery/ir/storyboard-workbench';

export interface AgentShotSource{projection:StoryboardWorkbench;shots:readonly {id:string;version:number}[]}
const pin=(value:{id:string;version:number})=>value.id+'/'+value.version;
const PAGE_SIZE=20;
/** A subset of the current explicit selection; never trim a large relation to its first eight members. */
export function useAgentShotScope(source:AgentShotSource|null,scope:string|null,disabled:boolean){
  const offered=JSON.stringify(source?.shots??[]);
  const [choice,setChoice]=useState<{projection:StoryboardWorkbench|null;scope:string|null;offered:string;shots:Array<{id:string;version:number}>;page:number}>({projection:null,scope:null,offered:'',shots:[],page:0});
  const bound=!!source&&choice.projection===source.projection&&choice.scope===scope&&choice.offered===offered;
  const selected=bound?choice.shots:source&&source.shots.length<=8?[...source.shots]:[];
  const page=bound?choice.page:0,last=Math.max(0,Math.ceil((source?.shots.length??0)/PAGE_SIZE)-1),at=Math.min(page,last);
  const rows=useMemo(()=>new Map(source?.projection.rhythm.source.shots.map(row=>[pin(row),row])??[]),[source?.projection]);
  function retain(shots:Array<{id:string;version:number}>,nextPage=at){if(!source||disabled)return;setChoice({projection:source.projection,scope,offered,shots,page:nextPage});}
  function toggle(value:{id:string;version:number},checked:boolean){if(!source?.shots.some(row=>pin(row)===pin(value)))return;const next=checked?[...selected,value]:selected.filter(row=>pin(row)!==pin(value));if(next.length>8||new Set(next.map(pin)).size!==next.length)return;const wanted=new Set(next.map(pin));retain(source.shots.filter(row=>wanted.has(pin(row))));}
  const pane=source?<fieldset className="workbench-agent-shot-scope" disabled={disabled}><legend>本次交给助手的镜头 · {selected.length}/8</legend><p>三视图当前关联 {source.shots.length} 镜。1–8 镜时沿用当前明确选择；超过 8 镜须勾选子集，不自动取前八镜。起草后范围固定，后续选择不改原任务。</p>
    <div className="workbench-agent-task__actions"><button type="button" disabled={source.shots.length>8} onClick={()=>retain([...source.shots])}>明确使用当前全部选择</button><button type="button" onClick={()=>retain([])}>清空本次子集</button></div>
    <ol start={at*PAGE_SIZE+1}>{source.shots.slice(at*PAGE_SIZE,(at+1)*PAGE_SIZE).map(value=>{const checked=selected.some(row=>pin(row)===pin(value)),shot=rows.get(pin(value));return <li key={pin(value)}><label><input type="checkbox" checked={checked} disabled={!checked&&selected.length>=8} onChange={event=>toggle(value,event.currentTarget.checked)}/><span>{shot?.display_no??'原镜头'} · {shot?.visual_purpose??'确切正文未读'}<small>{pin(value)}</small></span></label></li>;})}</ol>
    {last>0&&<nav aria-label="助手镜头范围分页"><button type="button" disabled={at===0} onClick={()=>retain(selected,at-1)}>上一页范围</button><span>{at+1}/{last+1}</span><button type="button" disabled={at===last} onClick={()=>retain(selected,at+1)}>下一页范围</button></nav>}
    {selected.length>0&&<p>已明确范围：{selected.map(pin).join(' / ')}</p>}<p>这里仅选择当前正式投影的已有镜头，未创建任务、扩大字段权限或调用模型。</p>
  </fieldset>:null;
  return {pane,shots:selected};
}
