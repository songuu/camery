import {useMemo,useState} from 'react';
import type {ScreenplayDraft} from '@camery/script/screenplay/contracts';
import {screenplayDraftSearchRows,type ScreenplaySearchKind,type ScreenplaySearchRow} from './screenplay-draft-search.js';
import {screenplayVoiceNames} from './screenplay-draft-presentation.js';
import './screenplay-draft-search.css';

interface Props{draft:ScreenplayDraft;disabled:boolean;onLocate:(row:ScreenplaySearchRow,expected:ScreenplayDraft)=>void}
function Fields({row,search}:{row:ScreenplaySearchRow;search:string}){
  const [open,setOpen]=useState(false),matched=search===''?[]:row.fields.filter(field=>field.text.includes(search));
  return <>{matched.length>0&&<dl>{matched.map((field,index)=><div key={index}><dt>匹配字段 · {field.label}</dt><dd className="screenplay-search-prose">{field.text===''?'（原字段为空字符串）':field.text}</dd></div>)}</dl>}<details onToggle={event=>setOpen(event.currentTarget.open)}><summary>本条全部索引字段 · {row.fields.length} 项</summary>{open&&<dl>{row.fields.map((field,index)=><div key={index}><dt>{field.label}</dt><dd className="screenplay-search-prose">{field.text===''?'（原字段为空字符串）':field.text}</dd></div>)}</dl>}</details></>;
}
export function ScreenplayDraftSearchPane(props:Props){
  const [open,setOpen]=useState(false);
  return <details className="screenplay-search-disclosure" onToggle={event=>setOpen(event.currentTarget.open)}><summary>在当前整稿中查找场景、节拍与台词</summary>{open&&<SearchSession {...props}/>}</details>;
}
function SearchSession({draft,disabled,onLocate}:Props){
  const [search,setSearch]=useState(''),[kind,setKind]=useState<'all'|ScreenplaySearchKind>('all'),[voice,setVoice]=useState<'all'|keyof typeof screenplayVoiceNames>('all'),[page,setPage]=useState(0);
  const searching=search!==''||kind!=='all'||voice!=='all';
  const rows=useMemo(()=>screenplayDraftSearchRows(draft),[draft]),matches=useMemo(()=>searching?rows.filter(row=>(kind==='all'||row.kind===kind)&&(voice==='all'||row.voice===voice)&&(search===''||row.fields.some(field=>field.text.includes(search)))):[],[rows,kind,voice,search,searching]);
  const pages=Math.max(1,Math.ceil(matches.length/20)),position=Math.min(page,pages-1),start=position*20;
  return <section className="screenplay-draft-search" aria-label="当前整稿全文查找与定位"><header><div><p>SCREENPLAY / FIND IN DRAFT</p><h3>在整稿里，找到这一处。</h3></div><span>{rows.length} 个编辑条目</span></header>
    <div className="screenplay-search-controls"><label>查找原文或 ID<input value={search} maxLength={160} disabled={disabled} onChange={event=>{setSearch(event.target.value);setPage(0);}}/></label><label>编辑条目<select value={kind} disabled={disabled} onChange={event=>{setKind(event.target.value as typeof kind);setVoice('all');setPage(0);}}><option value="all">全部条目</option><option value="scene">场景</option><option value="beat">节拍</option><option value="line">台词</option></select></label><label>声音<select value={voice} disabled={disabled||kind==='scene'||kind==='beat'} onChange={event=>{const value=event.target.value as typeof voice;setVoice(value);if(value!=='all')setKind('line');setPage(0);}}><option value="all">全部声音</option>{Object.entries(screenplayVoiceNames).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label></div>
    <p>查找已载入节拍编辑器的完整当前草稿，包含场景状态、节拍摘要／引文、台词、说话人 ID、声音与演绎。逐字段匹配，区分大小写、保留原空白；不使用正则表达式或只搜可见页。</p><p role="status">{searching?`匹配 ${matches.length} 个条目`:'输入查找内容，或选择分区／声音开始浏览'}，每页 20 个，保原场景→节拍→台词顺序。定位只改变阅读位置，不改正文、预览、人审理由或撤回历史。</p>
    {searching&&(matches.length===0?<p>当前筛选没有匹配条目，完整草稿保持。</p>:<ol start={start+1}>{matches.slice(start,start+20).map(row=><li key={row.path}><header><h4>{row.label}</h4><button type="button" disabled={disabled} onClick={()=>onLocate(row,draft)}>定位到编辑位置</button></header><code>{row.id} · {row.path}</code><Fields row={row} search={search}/></li>)}</ol>)}
    <nav aria-label="当前整稿查找结果分页"><button type="button" disabled={disabled||position===0} onClick={()=>setPage(position-1)}>上一页结果</button><span>{position+1} / {pages}</span><button type="button" disabled={disabled||position+1>=pages} onClick={()=>setPage(position+1)}>下一页结果</button></nav>
  </section>;
}
