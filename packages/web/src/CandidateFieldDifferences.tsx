import {useState} from 'react';
import type {SharedCandidateDifference} from '@camery/ir/shared-candidates';
import {compareSharedCandidateFields,type CandidateFieldComparison,type CandidateFieldSide} from './shared-candidate-field-diff.js';
import './candidate-field-differences.css';

function FieldValue({side}:{side:CandidateFieldSide}){
  return side.present?<pre>{JSON.stringify(side.value,null,2)}</pre>:<p className="version-field-absent">该路径不存在</p>;
}

/** Bind local pages to the exact original row so another comparison cannot inherit an old result. */
export function CandidateFieldDifferences({row,busy,completeFields,onReadCompleteFields}:{row:SharedCandidateDifference;busy:boolean;completeFields?:CandidateFieldComparison|undefined;onReadCompleteFields?:(()=>void)|undefined}){
  const [stored,setStored]=useState<{row:SharedCandidateDifference;value:CandidateFieldComparison}|null>(null),[page,setPage]=useState(0);
  const result=completeFields??(stored?.row===row?stored.value:null),deferred=row.before?.encoding==='base64url-json-utf8'||row.after?.encoding==='base64url-json-utf8';
  const changes=result?.status==='complete'?result.changes:null,start=page*10;
  return <section className="version-field-differences" aria-label="原对象字段差异">
    <header><div><p>FIELD NOTES</p><h4>具体改了哪些字段</h4></div><button type="button" disabled={busy||deferred&&!onReadCompleteFields} onClick={()=>{setPage(0);if(deferred){onReadCompleteFields?.();return;}setStored({row,value:compareSharedCandidateFields(row)});}}>{deferred?'明确读取完整原值并展开字段差异':'按原值展开字段差异'}</button></header>
    <p className="version-hint">路径使用 JSON Pointer；数组按原位置比较，新增或删除的字段保留整值。字段浏览不改变服务端原子采用单位。</p>
    {deferred&&<p className="version-deferred">{completeFields?.status==='complete'?'双方存在的原值已完整读取并用于字段比较；原行仍保留服务端给出的摘要和延迟值身份。':'原行包含需要按需读取的完整值；可以明确读取后在页内比较，或使用下方完整 JSON 下载入口。'}</p>}
    {result?.status==='unavailable'&&<p className="version-message version-warning" role="status">{result.reason==='limit'?'字段比较超出本地 983,040 字节、20,000 个节点或 1,000 条差异预算，未展示不完整列表；请使用下方完整 JSON 下载入口。':result.reason==='not_loaded'?'完整值尚未读取，未生成字段差异。':'完整原值无法形成可靠的本地字段比较；请阅读原 JSON。'}</p>}
    {changes&&<><p className="version-hint">当前原对象共有 {changes.length} 处字段差异；这不是候选全部对象的差异总数。</p>{changes.length===0?<p>字段值相同；对象字段的排列顺序不计为内容变化。原摘要与原 JSON 仍按下方记录保留。</p>:<>
      <ol start={start+1}>{changes.slice(start,start+10).map(change=><li key={change.path}><header><code>{change.path===''?'""（对象根）':change.path}</code><span>{{add:'新增',remove:'删除',replace:'改写'}[change.kind]}</span></header><div className="version-field-values"><section><h5>左侧 / before</h5><FieldValue side={change.before}/></section><section><h5>右侧 / after</h5><FieldValue side={change.after}/></section></div></li>)}</ol>
      <nav className="version-pagination" aria-label="当前对象字段差异分页"><button type="button" disabled={busy||page===0} onClick={()=>setPage(value=>Math.max(0,value-1))}>上一组字段</button><span>{start+1}–{Math.min(start+10,changes.length)} / {changes.length}</span><button type="button" disabled={busy||start+10>=changes.length} onClick={()=>setPage(value=>value+1)}>下一组字段</button></nav>
    </>}</>}
  </section>;
}
