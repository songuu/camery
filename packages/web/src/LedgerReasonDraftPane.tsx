import {useEffect,useRef,useState} from 'react';
import type {ScreenplayLedgerPrepareCommand} from '@camery/ir/screenplay-ledger';
import type {ScreenplayLedgerReviewContext} from '@camery/ir/screenplay-ledger-review';
import {LEDGER_REASON_DRAFT_BYTES,LedgerReasonDraftError,readLedgerReasonDraft,exportLedgerReasonDraft,ledgerReasonDraftMatch,type LedgerReasonDraftOwner,type LedgerReasonDraftFile,type LedgerReasonDraftMatch} from './ledger-reason-draft.js';
import './ledger-reason-draft.css';

interface Props{owner:LedgerReasonDraftOwner;source:ScreenplayLedgerPrepareCommand;view:ScreenplayLedgerReviewContext;reasons:ReadonlyMap<string,string>;active:boolean;blocked:boolean;canEdit:boolean;onApply:(file:LedgerReasonDraftFile,view:ScreenplayLedgerReviewContext,baseline:ReadonlyMap<string,string>)=>boolean}
const matchText:Record<LedgerReasonDraftMatch,string>={same_source:'原身份、准备命令、候选、问题和上下文摘要一致，只可恢复本地理由。',different_owner:'文件租户、项目或用户不同，不能载入。',different_source:'原准备命令、候选或审阅窗口已变化，不能把旧理由改绑新来源。',unavailable:'当前候选已有人审或原来源不可用，不恢复成未提交状态。'};
function problemText(problem:unknown){return problem instanceof LedgerReasonDraftError&&problem.code==='INPUT_LIMIT'?'完整理由草稿超过 8 MiB，未读入或导出截断内容。':problem instanceof LedgerReasonDraftError&&problem.code==='UNAVAILABLE_SOURCE'?'原候选或审阅来源不可用，当前理由保持。':'草稿文件结构或原理由键不完整，当前理由保持。';}
export function LedgerReasonDraftPane(props:Props){
  const key=JSON.stringify(props.owner),owner=useRef({key,source:props.source,view:props.view,serial:0}),before=owner.current;
  if(before.key!==key||before.source!==props.source||before.view!==props.view)owner.current={key,source:props.source,view:props.view,serial:before.serial+1};
  const binding=owner.current;return <DraftSession key={binding.serial} {...props} bindingCurrent={()=>owner.current===binding}/>;
}
function DraftSession(props:Props&{bindingCurrent:()=>boolean}){
  const [loaded,setLoaded]=useState<{file:LedgerReasonDraftFile;baseline:ReadonlyMap<string,string>;edit:number}|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[showReasons,setShowReasons]=useState(false);
  const alive=useRef(true),latest=useRef(props),epoch=useRef(0),reading=useRef(false),edit=useRef({reasons:props.reasons,sequence:0});latest.current=props;if(edit.current.reasons!==props.reasons)edit.current={reasons:props.reasons,sequence:edit.current.sequence+1};
  const allowed=()=>alive.current&&latest.current.active&&!latest.current.blocked&&latest.current.bindingCurrent();
  const cancel=()=>{epoch.current++;reading.current=false;if(alive.current)setBusy(false);};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;epoch.current++;};},[]);
  useEffect(()=>{if(!props.active||props.blocked)cancel();},[props.active,props.blocked]);
  function save(){const actual=latest.current;if(!allowed()||reading.current)return;setError('');try{exportLedgerReasonDraft(actual.owner,actual.source,actual.view,actual.reasons);setNotice('当前原理由已交给浏览器保存为草稿，未冻结、保存人审或采用四账。');}catch(problem){setError(problemText(problem));}}
  async function readFile(file:File){
    if(!allowed()||reading.current)return;const actual=latest.current,baseline=actual.reasons,sequence=edit.current.sequence,job=++epoch.current;reading.current=true;setBusy(true);setLoaded(null);setShowReasons(false);setError('');setNotice('');
    const current=()=>allowed()&&epoch.current===job&&edit.current.sequence===sequence&&latest.current.reasons===baseline;
    try{if(file.size>LEDGER_REASON_DRAFT_BYTES)throw new LedgerReasonDraftError('INPUT_LIMIT');const bytes=new Uint8Array(await file.arrayBuffer());if(!current())return;const value=readLedgerReasonDraft(bytes);if(current()){setLoaded({file:value,baseline,edit:sequence});setNotice('文件只进入预览，当前理由和原问题接收状态保持。');}}
    catch(problem){if(current())setError(problemText(problem));}
    finally{if(alive.current&&epoch.current===job){reading.current=false;setBusy(false);if(allowed()&&edit.current.sequence!==sequence)setNotice('载入期间当前理由已编辑，未采用旧结果，请明确重读文件。');}}
  }
  function apply(){
    const actual=latest.current;if(!allowed()||reading.current||!actual.canEdit||!loaded||loaded.edit!==edit.current.sequence||loaded.baseline!==actual.reasons||ledgerReasonDraftMatch(loaded.file,actual.owner,actual.source,actual.view)!=='same_source')return;
    if(actual.onApply(loaded.file,actual.view,loaded.baseline)){setLoaded(null);setShowReasons(false);setError('');setNotice('已替换本地未提交理由。原完整目录和逐组理由条件继续计算，尚未冻结或保存人审。');}else setError('当前来源、理由或人审状态已变化，请重新读取原问题和文件后继续。');
  }
  const match=loaded?ledgerReasonDraftMatch(loaded.file,props.owner,props.source,props.view):null,stale=loaded!==null&&(loaded.edit!==edit.current.sequence||loaded.baseline!==props.reasons),disabled=!props.active||props.blocked||busy;
  return <section className="ledger-reason-draft" aria-label="四账人审未提交理由草稿"><header><p>CONTINUITY / LOCAL REASONS</p><h3>留住原理由，再明确确认。</h3></header><p>可保存当前全部原 code / path 理由，包括空值和未完成文字。文件保留原身份、准备命令及候选／问题摘要，不含原问题正文或已审证明。</p>
    <div className="ledger-reason-draft-actions"><button type="button" disabled={disabled} onClick={save}>保存当前未提交理由草稿</button><label>读取本地理由草稿预览<input type="file" accept=".json,application/json" disabled={disabled} onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void readFile(file);}}/></label>{busy&&<button type="button" onClick={cancel}>停止本次理由载入</button>}</div>
    {error&&<p className="screenplay-ledger-review-warning" role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
    {loaded&&match&&<article><h4>文件中的原理由草稿</h4><dl><div><dt>保存时间</dt><dd>{loaded.file.savedAt}</dd></div><div><dt>原租户 / 项目 / 用户</dt><dd>{loaded.file.owner.tenantId} / {loaded.file.owner.projectKey} / {loaded.file.owner.subjectId}</dd></div><div><dt>原四账候选</dt><dd>{loaded.file.pin.source.candidateId}</dd></div><div><dt>原 contextDigest</dt><dd><code>{loaded.file.pin.contextDigest}</code></dd></div><div><dt>原 issuesDigest</dt><dd><code>{loaded.file.pin.issuesDigest}</code></dd></div><div><dt>原理由项数</dt><dd>{loaded.file.reasons.length} 项，含空值 {loaded.file.reasons.filter(row=>row.reason==='').length} 项</dd></div></dl>
      <p>{matchText[match]}</p>{stale&&<p className="screenplay-ledger-review-warning">预览后当前理由已编辑，请重读文件，避免覆盖后来输入。</p>}{!props.canEdit&&<p>请先完整读取原问题目录，并保留当前可审阅状态；第一组重读仍会按原流程清除未冻结理由。</p>}
      <details onToggle={event=>setShowReasons(event.currentTarget.open)}><summary>全部原 code / path 和原始理由</summary>{showReasons&&<pre>{JSON.stringify(loaded.file.reasons,null,2)}</pre>}</details>
      <div className="ledger-reason-draft-actions"><button type="button" disabled={disabled||!props.canEdit||stale||match!=='same_source'} onClick={apply}>用文件原理由替换本地理由</button><button type="button" disabled={disabled} onClick={()=>{setLoaded(null);setShowReasons(false);setNotice('已关闭文件预览，当前理由保持。');}}>关闭文件预览</button></div></article>}
    <p className="ledger-reason-draft-boundary">最多 8 MiB · 先完整读取原问题目录，再明确恢复理由。文件不会标记目录已接收、放行 error 或产生豁免回执；已有冻结／未知命令继续使用原恢复入口。</p>
  </section>;
}
