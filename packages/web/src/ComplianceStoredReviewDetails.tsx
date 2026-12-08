import {useMemo,useState,type ReactNode} from 'react';
import type {EditorialComplianceStoredReview} from '@camery/ir/editorial-compliance';
import './compliance-stored-review.css';

type Decision=EditorialComplianceStoredReview['dispositions'][number]['decision'];
const names:Record<Decision,string>={confirm:'确认原发现',dismiss:'驳回原发现',needs_expert:'需专家处理'};
const PAGE_SIZE=20;
export function ComplianceStoredReviewDetails({record,valueDigest,active,onClose,onReadFinding,renderFinding}:{record:EditorialComplianceStoredReview;valueDigest:string;active:boolean;onClose:()=>void;onReadFinding?:(index:number)=>void;renderFinding?:(index:number)=>ReactNode}){
  const [filter,setFilter]=useState<Decision|'all'>('all'),[page,setPage]=useState(0),[rawOpen,setRawOpen]=useState(false);
  const counts=useMemo(()=>{const result={confirm:0,dismiss:0,needs_expert:0};for(const entry of record.dispositions)result[entry.decision]++;return result;},[record]);
  const rows=useMemo(()=>record.dispositions.map((entry,index)=>({entry,index})).filter(({entry})=>filter==='all'||entry.decision===filter),[record,filter]);
  const pages=Math.max(1,Math.ceil(rows.length/PAGE_SIZE)),position=Math.min(page,pages-1);
  return <section className="compliance-stored-review" aria-label="完整已存人工处置记录">
    <header><div><p>ADVISORY / HUMAN RECORD</p><h4>当时存下的每一条处置。</h4></div><button type="button" disabled={!active} onClick={onClose}>收起完整记录</button></header>
    <dl><div><dt>实际处置人</dt><dd>{record.actorId}</dd></div><div><dt>原记录时间</dt><dd><time dateTime={record.at}>{record.at}</time></dd></div><div><dt>原处置目标</dt><dd>{record.target.kind==='literal'?'字面规则发现':`模型批次 ${record.target.index}（从 0 开始）`}</dd></div><div><dt>原 runId</dt><dd>{record.key.runId}</dd></div></dl>
    <p>“确认”表示确认原发现；“需专家处理”仍保留为待处理。这里展示历史决定，不修改当前稿件或人审草稿，也不构成法律放行。</p>
    <div className="compliance-stored-review-counts"><span>原记录共 {record.dispositions.length} 条</span>{(Object.keys(names) as Decision[]).map(key=><span key={key}>{names[key]} {counts[key]}</span>)}</div>
    {record.dispositions.length===0?<p>这是一条已明确保存、处置项为空的原记录，不等于缺少人审记录，也不表示整份报告通过。</p>:<>
      <label>按原决定筛选<select value={filter} disabled={!active} onChange={event=>{setFilter(event.target.value as Decision|'all');setPage(0);}}><option value="all">全部处置</option>{(Object.keys(names) as Decision[]).map(key=><option key={key} value={key}>{names[key]}</option>)}</select></label>
      <p role="status">当前筛选 {rows.length} 条 · 每页最多 {PAGE_SIZE} 条</p>
      {rows.slice(position*PAGE_SIZE,(position+1)*PAGE_SIZE).map(({entry,index})=><article key={entry.findingId}><header><strong>原第 {index+1} 条 · {names[entry.decision]}</strong><code>{entry.decision}</code></header><p>原 findingId <code>{entry.findingId}</code></p><h5>完整处置理由</h5><div className="compliance-stored-review-reason">{entry.reason}</div>{onReadFinding&&<button type="button" disabled={!active} onClick={()=>onReadFinding(index)}>阅读这条处置对应的原发现与依据</button>}{renderFinding?.(index)}</article>)}
      {rows.length===0&&<p>原记录中没有这一种决定。</p>}
      <nav aria-label="已存人工处置条目分页"><button type="button" disabled={!active||position===0} onClick={()=>setPage(position-1)}>上一页处置</button><span>第 {position+1} / {pages} 页</span><button type="button" disabled={!active||position+1>=pages} onClick={()=>setPage(position+1)}>下一页处置</button></nav>
    </>}
    <details><summary>原记录摘要</summary><dl><div><dt>原 runDigest</dt><dd>{record.runDigest}</dd></div><div><dt>原 resultDigest</dt><dd>{record.resultDigest}</dd></div><div><dt>原人审 digest（不含自身字段）</dt><dd>{record.digest}</dd></div><div><dt>完整值摘要（含 digest 字段）</dt><dd>{valueDigest}</dd></div></dl></details>
    <details onToggle={event=>setRawOpen(event.currentTarget.open)}><summary>完整原始 JSON · 展开后加载</summary>{rawOpen&&<pre>{JSON.stringify(record,null,2)}</pre>}</details>
  </section>;
}
