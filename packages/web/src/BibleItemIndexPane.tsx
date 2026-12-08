import {useMemo,useState} from 'react';
import type {BibleCandidateView} from '@camery/bible/http';
import type {BibleDraft} from './bible-review-state.js';
import {bibleIndexRows,type BibleItemTarget} from './bible-item-navigation.js';
import './bible-item-navigation.css';

interface Props{candidate:BibleCandidateView;draft:BibleDraft;disabled:boolean;reviewStatus:'confirmed'|'rejected'|null;reviewDecisionLoaded:boolean;onLocate:(target:BibleItemTarget)=>void}
const kinds:Record<string,string>={entity:'实体',character:'人物',place:'地点',prop:'物件',organization:'组织',concept:'概念',relation:'关系',fact:'事实',world_rule:'世界规则',timeline:'时间线',foreshadowing:'伏笔',reveal:'揭示'};
export function BibleItemIndexPane({candidate,draft,disabled,reviewStatus,reviewDecisionLoaded,onLocate}:Props){
  const [search,setSearch]=useState(''),[kind,setKind]=useState<'all'|BibleItemTarget['kind']>('all'),[page,setPage]=useState(0);
  const originals=useMemo(()=>bibleIndexRows(candidate),[candidate]);
  const partition=useMemo(()=>{
    const groups=new Map<string,string[]>();for(const group of draft.groups)for(const id of group.memberIds)groups.set(id,[...(groups.get(id)??[]),group.name]);
    return {groups,rejected:new Set(draft.rejectedEntityIds),relations:new Set(draft.selectedRelationIds),claims:new Set(draft.selectedClaimIds)};
  },[draft]);
  const rows=useMemo(()=>originals.filter(row=>(kind==='all'||row.target.kind===kind)&&(search===''||row.values.some(value=>value.includes(search))||(row.target.kind==='entity'&&(partition.groups.get(row.target.id)??[]).some(value=>value.includes(search))))),[originals,kind,search,partition]);
  const pages=Math.max(1,Math.ceil(rows.length/20)),position=Math.min(page,pages-1),start=position*20;
  const state=(target:BibleItemTarget)=>{
    if(reviewStatus==='rejected')return '整次候选已拒绝；以下为原条目';
    if(reviewStatus==='confirmed'&&!reviewDecisionLoaded)return '原记录已确认；逐项原决定未加载';
    const prefix=reviewStatus==='confirmed'?'已存决定':'当前未保存选择';
    if(target.kind==='entity'){
      const names=partition.groups.get(target.id)??[];
      return `${prefix}：${partition.rejected.has(target.id)?'拒绝原条目':names.length===1?`分组「${names[0]}」`:names.length===0?'未分组':'存在多个分组'}`;
    }
    return `${prefix}：${(target.kind==='relation'?partition.relations:partition.claims).has(target.id)?'选中':'未选中'}`;
  };
  return <section className="bible-item-index" aria-label="StoryBible 原条目搜索与定位"><header><div><p>STORY ARCHIVE / ORIGINAL INDEX</p><h3>按线索，找到原条目。</h3></div><span>{originals.length} 条</span></header>
    <p>搜索本次完整候选中的原 ID、名称、别名、正文、引文和当前分组名称。定位按原 ID 进入实际页码；同名条目分别保留。</p>
    <div className="bible-index-controls"><label>条目分区<select value={kind} disabled={disabled} onChange={event=>{setKind(event.target.value as typeof kind);setPage(0);}}><option value="all">全部原条目</option><option value="entity">实体 · {candidate.entities.length}</option><option value="relation">关系 · {candidate.relations.length}</option><option value="claim">事实与线索 · {candidate.claims.length}</option></select></label><label>按原文搜索<input value={search} maxLength={160} disabled={disabled} onChange={event=>{setSearch(event.target.value);setPage(0);}}/></label></div>
    <p role="status">当前匹配 {rows.length} 条，每页 20 条；区分大小写并保留原空白。按实体、关系、线索分区及各自原顺序列出；搜索和定位不改变分组、勾选或确认决定。</p>
    {rows.length===0?<p>{originals.length===0?'本次候选三个原数组均为空。':'没有符合本次搜索的条目，原候选保持。'}</p>:<ol start={start+1}>{rows.slice(start,start+20).map(row=><li key={`${row.target.kind}:${row.index}`}><header><span>{kinds[row.kind]??row.kind} · 原分区第 {row.index+1} 条</span><button type="button" disabled={disabled} onClick={()=>onLocate(row.target)}>定位原条目</button></header><code>{row.target.id}</code><h4>{row.title}</h4>{row.body&&<div className="bible-index-prose">{row.body}</div>}<p>{state(row.target)}</p>{row.entityIds.length>0&&<details><summary>按原引用定位实体 · {row.entityIds.length} 项</summary><ul>{row.entityIds.map((id,index)=><li key={index}><button type="button" disabled={disabled} onClick={()=>onLocate({kind:'entity',id})}>{id}</button></li>)}</ul></details>}</li>)}</ol>}
    <nav aria-label="StoryBible 原条目索引分页"><button type="button" disabled={disabled||position===0} onClick={()=>setPage(position-1)}>上一页条目</button><span>第 {position+1} / {pages} 页</span><button type="button" disabled={disabled||position+1>=pages} onClick={()=>setPage(position+1)}>下一页条目</button></nav>
  </section>;
}
