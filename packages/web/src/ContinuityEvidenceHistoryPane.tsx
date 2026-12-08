import {useEffect,useRef,useState} from 'react';
import type {LedgerEvidence} from '@camery/ir';
import {ApiError,type ApiClient} from './api.js';
import {readContinuityEvidenceHistory,type ContinuityEvidenceHistory} from './continuity-evidence-history.js';
import './continuity-evidence-history.css';

export interface ContinuityEvidenceReader{client:ApiClient;generation:number;projectId:string;tenantId:string;userId:string;onFailure:(problem:unknown)=>void}
interface Props{reader:ContinuityEvidenceReader;nativeProjectId:string;ledgerSnapshotRevision:number;sourceDigest:string;evidence:LedgerEvidence;active:boolean}
const voices={on_screen:'画内对白',inner_monologue:'内心独白',off_screen:'画外音',narration:'旁白'};
function Raw({value}:{value:unknown}){const [open,setOpen]=useState(false);return <details onToggle={event=>setOpen(event.currentTarget.open)}><summary>这一版本的完整历史对象 JSON</summary>{open&&<pre>{JSON.stringify(value,null,2)}</pre>}</details>;}
export function ContinuityEvidenceHistoryPane(props:Props){
  const key=JSON.stringify([props.reader.generation,props.reader.projectId,props.reader.tenantId,props.reader.userId,props.nativeProjectId,props.ledgerSnapshotRevision,props.sourceDigest,props.evidence]),scope=useRef({key,client:props.reader.client,revision:0});
  if(scope.current.key!==key||scope.current.client!==props.reader.client)scope.current={key,client:props.reader.client,revision:scope.current.revision+1};
  return <HistorySession key={scope.current.revision} {...props}/>;
}
function HistorySession(props:Props){
  const[value,setValue]=useState<ContinuityEvidenceHistory|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const alive=useRef(true),latest=useRef(props),controller=useRef<AbortController|null>(null),epoch=useRef(0);latest.current=props;
  const cancel=()=>{controller.current?.abort();controller.current=null;epoch.current++;if(alive.current)setBusy(false);};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();epoch.current++;};},[]);
  useEffect(()=>{if(!props.active)cancel();},[props.active]);
  const read=async()=>{
    const captured=latest.current;if(!alive.current||!captured.active||controller.current!==null)return;cancel();const abort=new AbortController(),ticket=epoch.current;controller.current=abort;setBusy(true);setError('');setValue(null);
    const current=()=>alive.current&&latest.current.active&&epoch.current===ticket&&!abort.signal.aborted;
    try{const result=await readContinuityEvidenceHistory(captured.reader.client,captured.reader.projectId,captured.nativeProjectId,captured.ledgerSnapshotRevision,captured.evidence,abort.signal,current);if(current())setValue(result);}
    catch(problem){if(current()){const code=problem instanceof ApiError?problem.code:'UNKNOWN';setError(code==='NOT_FOUND'?'本次未读到这一个版本的完整原文，或该版本记录为删除；原引用保留，不改用当前正文。':code==='INPUT_LIMIT'?'这一版本完整对象超过读取预算，没有截断为完整原文。':code==='SNAPSHOT_STALE'||code==='WRITE_VERSION_CONFLICT'?'历史读取窗口已变化，请明确重试；账本引用没有重定位。':'未取得与原对象、版本和引用一致的完整正文，请明确重试。');if(['UNAUTHENTICATED','FORBIDDEN','PRINCIPAL_BINDING_MISSING'].includes(code))latest.current.reader.onFailure(problem);}}
    finally{if(alive.current&&epoch.current===ticket){controller.current=null;setBusy(false);}}
  };
  return <section className="continuity-evidence-history" aria-label="四账证据原版本正文"><button type="button" disabled={!props.active||busy} onClick={()=>{void read();}}>明确读取证据对象这一版本的完整原文</button>{busy&&<><span role="status">正在读取原版本…</span><button type="button" onClick={cancel}>停止本次读取</button></>}{error&&<p role="alert">{error}</p>}
    {value&&<><p>原对象版本 {value.evidence.evidence.event.version} · 历史存储修订 {value.recordedSnapshotRevision} · 本次读取窗口 r{value.snapshotRevision} / w{value.writeVersion}。</p><p>原字段 {value.field} · 直接父引用 {value.parent.collection} / {value.parent.id}。祖先历史未加载，不证明当前分集或当前正文仍处于原状态。</p>
      <pre>{value.selection?<>{value.text.slice(0,value.selection.start)}<mark>{value.text.slice(value.selection.start,value.selection.end)}</mark>{value.text.slice(value.selection.end)}</>:value.text}</pre><p>{value.selection?`原引用在这一版本唯一出现，标记 UTF-16 [${value.selection.start}, ${value.selection.end})；账本本身未保存这个选区。`:'原引用在这一版本出现多次，账本未保存选区；这里保留完整原文，没有猜测唯一位置。'}</p>
      {value.line&&<><p>原声音 {voices[value.line.kind]} · 原说话人 {value.line.speakerId} · 此版本 locked: {String(value.line.locked)}，不代表当前锁状态。</p><h5>原 delivery</h5><div className="continuity-evidence-delivery">{value.line.delivery}</div></>}<Raw value={value.record}/><p>读取不恢复或修改正文、不解锁、不保存人审或重新采用四账。</p>
    </>}
  </section>;
}
