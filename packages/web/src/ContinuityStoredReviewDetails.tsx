import {useMemo,useRef,useState} from 'react';
import {continuityWaiverKey,type StoredContinuityReview} from './continuity-stored-review.js';
import {continuityRecordContains} from './continuity-ledger-reading.js';
import './continuity-stored-review.css';

type Reviewed=Extract<StoredContinuityReview,{status:'reviewed'}>;
type Issue=Reviewed['output']['issues'][number];
interface IndexedIssue{issue:Issue;index:number}
interface Props{record:StoredContinuityReview;valueDigest:string;active:boolean}
function Waiver({entry,index,issues,active}:{entry:Reviewed['waivers'][number];index:number;issues:readonly IndexedIssue[];active:boolean}){
  const [open,setOpen]=useState(false),[page,setPage]=useState(0),pages=Math.max(1,Math.ceil(issues.length/20)),position=Math.min(page,pages-1);
  return <article><h5>原第 {index+1} 组 · {entry.code}</h5><p>原完整 path <code>{entry.path}</code></p><h5>完整人工保留理由</h5><div className="continuity-stored-review-reason">{entry.reason}</div><details onToggle={event=>setOpen(event.currentTarget.open)}><summary>对应原人审输出中的问题行 · {issues.length} 条</summary>{open&&<><ol>{issues.slice(position*20,(position+1)*20).map(({issue,index})=><li key={index} value={index+1}><strong>原问题索引 {index} · {issue.severity}</strong><p>原 eventId：{issue.eventId??'null'}</p><div className="continuity-stored-review-reason">{issue.message}</div></li>)}</ol><nav aria-label="此理由组原问题分页"><button type="button" disabled={!active||position===0} onClick={()=>setPage(position-1)}>上一组原问题</button><span>第 {position+1} / {pages} 页</span><button type="button" disabled={!active||position+1>=pages} onClick={()=>setPage(position+1)}>下一组原问题</button></nav></>}</details></article>;
}
function ReviewedReasons({record,active}:{record:Reviewed;active:boolean}){
  const [search,setSearch]=useState(''),[page,setPage]=useState(0);
  const groups=useMemo(()=>{const result=new Map<string,IndexedIssue[]>();record.output.issues.forEach((issue,index)=>{const key=continuityWaiverKey(issue),rows=result.get(key)??[];rows.push({issue,index});result.set(key,rows);});return result;},[record]);
  const indices=useMemo(()=>record.waivers.flatMap((entry,index)=>search===''||continuityRecordContains(entry,search)?[index]:[]),[record,search]),pages=Math.max(1,Math.ceil(indices.length/20)),position=Math.min(page,pages-1);
  return <><p>原人审输出 {record.output.issues.length} 条问题 · 实际保留理由 {record.waivers.length} 组。每组按原 code 与完整 path 绑定，重复问题行仍逐条保留。</p><p>原人审输出包含 {record.output.draft.events.length} 条连续性声明；事实 {record.output.ledger.facts.length}、知情 {record.output.ledger.knowledge.length}、角色 {record.output.ledger.characters.length}、伏笔 {record.output.ledger.threads.length}。完整原输出仍保留在下方原 JSON 中。</p>
    {record.waivers.length===0?<p>这条已存审阅没有保留理由组，不等于没有人审记录，也不表示原生采用或真人交接已完成。</p>:<><label>按原 code／path／理由搜索<input value={search} maxLength={120} disabled={!active} onChange={event=>{setSearch(event.target.value);setPage(0);}}/></label><p role="status">当前筛选 {indices.length} 组 · 每页 20 组，按原保存顺序并保留原编号。</p>{indices.length===0?<p>原保留理由中没有符合此字面搜索的记录。</p>:indices.slice(position*20,(position+1)*20).map(index=>{const entry=record.waivers[index]!;return <Waiver key={index} entry={entry} index={index} issues={groups.get(continuityWaiverKey(entry))??[]} active={active}/>;})}<nav aria-label="已存四账人审理由分页"><button type="button" disabled={!active||position===0} onClick={()=>setPage(position-1)}>上一页理由</button><span>第 {position+1} / {pages} 页</span><button type="button" disabled={!active||position+1>=pages} onClick={()=>setPage(position+1)}>下一页理由</button></nav></>}
    <details><summary>原人审输出 digest</summary><code>{record.output.digest}</code><p>输出自身摘要与完整人审记录摘要分别保留，不与当前原生采用证明混用。</p></details>
  </>;
}
export function ContinuityStoredReviewDetails(props:Props){
  const scope=useRef({record:props.record,valueDigest:props.valueDigest,key:0});if(scope.current.record!==props.record||scope.current.valueDigest!==props.valueDigest)scope.current={record:props.record,valueDigest:props.valueDigest,key:scope.current.key+1};
  return <ReviewDetails key={scope.current.key} {...props}/>;
}
function ReviewDetails({record,valueDigest,active}:Props){return <section className="continuity-stored-review" aria-label="已存四账人工审阅决定"><header><p>STORED / HUMAN DECISION</p><h4>当时保存的决定与理由。</h4></header><dl><div><dt>原决定</dt><dd>{record.status==='reviewed'?'已审阅 · reviewed':'已拒绝 · rejected'}</dd></div><div><dt>实际审阅人</dt><dd>{record.actorId}</dd></div><div><dt>原记录时间</dt><dd><time dateTime={record.at}>{record.at}</time></dd></div><div><dt>所审原候选 digest</dt><dd>{record.candidateDigest}</dd></div></dl><p>历史决定按原作者和原时间阅读；当前阅读者可以是另一人。这里不会覆盖理由、重新审阅、采用四账或确认真人交接。</p>{record.status==='rejected'?<><h5>完整原拒绝理由</h5><div className="continuity-stored-review-reason">{record.reason}</div></>:<ReviewedReasons record={record} active={active}/>}<details><summary>原记录与完整值摘要</summary><dl><div><dt>原人审 digest（不含自身字段）</dt><dd>{record.digest}</dd></div><div><dt>完整原值摘要（包含 digest 字段）</dt><dd>{valueDigest}</dd></div></dl></details><p>完整原 JSON 及原字节导出仍在下方入口保留。</p></section>;}
