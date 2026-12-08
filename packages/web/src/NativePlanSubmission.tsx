import {useEffect,useRef,useState,type ReactNode} from 'react';
import type {WorkbenchCandidateDetail} from '@camery/ir/workbench';
import {ApiClient,ApiError,type Identity} from './api.js';
import type {AnchorCandidateNavigation} from './anchor-native-pending.js';

export interface NativePlanPending{scope:{tenantId:string;userId:string;projectId:string};actorId:string;command:{applicationId:string;expectedProjectId:string;expectedSnapshotRevision:number;expectedWriteVersion:number}}
export interface NativePlanSubmissionProps{client:ApiClient|null;identity:Identity|null;generation:number;projectId:string;active:boolean;blocked:boolean;importBlocked:boolean;onCandidate:(value:Omit<AnchorCandidateNavigation,'sequence'>)=>void}
export interface NativePlanSubmissionAdapter<E extends NativePlanPending>{label:string;subjectLabel?:string;className:string;fileBytes:number;capture:(input:unknown)=>E;read:(bytes:Uint8Array)=>Promise<E>;export:(entry:E)=>void;title:(entry:E)=>string;lookup:(client:ApiClient,entry:E,signal?:AbortSignal)=>Promise<WorkbenchCandidateDetail>;prepare:(client:ApiClient,entry:E)=>Promise<WorkbenchCandidateDetail>;renderCandidate?:(entry:E,value:WorkbenchCandidateDetail,controls:{disabled:boolean})=>ReactNode}
const scopeKey=(scope:NativePlanPending['scope'])=>JSON.stringify([scope.tenantId,scope.userId,scope.projectId]);
function message(problem:unknown){const code=problem instanceof ApiError?problem.code:'UNKNOWN';return ({NOT_FOUND:'未找到原候选意图；没有补交。可明确按原命令准备。',CONFLICT:'原命令、版本或来源存在冲突；完整原记录保留。',SNAPSHOT_STALE:'原快照已变化；请先读取原回执，原命令未换键。',WRITE_VERSION_CONFLICT:'原写版本已变化；完整原命令保留。',BAD_RESPONSE:'回执未对应本次原命令，结果尚未确认。',INVALID_REQUEST:'原文件、身份或命令不符合协议。',FORBIDDEN:'当前身份不能执行此操作。',INPUT_LIMIT:'完整记录超过预算，没有截断。'} as Record<string,string>)[code]??'本次结果尚未确认，完整原命令保留。';}
function candidate<E extends NativePlanPending>(value:WorkbenchCandidateDetail,entry:E){if(value.authorId!==entry.actorId||value.authorKey!==entry.scope.userId)throw new ApiError('BAD_RESPONSE');return value;}

/** The original command and late POST ACK survive navigation. No decision endpoint is called by this owner. */
export function useNativePlanSubmission<E extends NativePlanPending>(props:NativePlanSubmissionProps,adapter:NativePlanSubmissionAdapter<E>){
  const {client,identity,generation,projectId,active,blocked,onCandidate}=props,scope=identity&&projectId?JSON.stringify([identity.tenantId,identity.userId,projectId]):null,key=JSON.stringify([scope,generation]);
  const live=useRef({key,client,scope,active,blocked,epoch:0});if(live.current.key!==key||live.current.client!==client)live.current={key,client,scope,active,blocked,epoch:live.current.epoch+1};else live.current={...live.current,scope,active,blocked};
  const alive=useRef(false),operation=useRef<{sent:boolean;epoch:number;controller:AbortController}|null>(null),entryRef=useRef<E|null>(null);
  const importBlocked=useRef(props.importBlocked);importBlocked.current=props.importBlocked;
  const [entry,setEntry]=useState<E|null>(null),[ack,setAck]=useState<{entry:E;epoch:number;value:WorkbenchCandidateDetail}|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const epoch=live.current.epoch,bound=!!entry&&scopeKey(entry.scope)===scope,known=ack?.entry===entry&&ack.epoch===epoch?ack.value:null;
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;const pending=operation.current;if(pending&&!pending.sent)pending.controller.abort();};},[]);
  useEffect(()=>{setError('');},[epoch]);
  useEffect(()=>{
    const pending=operation.current;
    // Releasing a local read never cancels an already-sent candidate preparation.
    if(pending&&!pending.sent&&(pending.epoch!==epoch||!active||blocked)){pending.controller.abort();operation.current=null;setBusy(false);}
  },[epoch,active,blocked]);
  function retain(value:E|null){entryRef.current=value;setEntry(value);setAck(null);}
  function offer(input:E){const now=live.current;if(!alive.current||!now.active||now.blocked||!now.client||operation.current||entryRef.current)return;const value=adapter.capture(input);if(scopeKey(value.scope)!==now.scope)throw new ApiError('INVALID_REQUEST');retain(value);setError('');}
  function begin(){const now=live.current;if(!alive.current||!now.active||now.blocked||!now.client||!now.scope||operation.current)return null;const ticket={sent:false,epoch:now.epoch,controller:new AbortController(),client:now.client,scope:now.scope};operation.current=ticket;setBusy(true);setError('');return ticket;}
  function current(ticket:NonNullable<ReturnType<typeof begin>>){const now=live.current;return alive.current&&operation.current===ticket&&now.epoch===ticket.epoch&&now.client===ticket.client&&now.scope===ticket.scope&&now.active&&!now.blocked&&!ticket.controller.signal.aborted;}
  function finish(ticket:NonNullable<ReturnType<typeof begin>>){if(operation.current===ticket){operation.current=null;if(alive.current)setBusy(false);}}
  async function restore(send:boolean){
    const original=entryRef.current;if(!original||scopeKey(original.scope)!==live.current.scope)return;const ticket=begin();if(!ticket)return;
    try{
      const head=await ticket.client.getWorkbenchState(original.scope.projectId,ticket.controller.signal);if(!current(ticket)||entryRef.current!==original)return;if(head.projectId!==original.command.expectedProjectId||head.actorId!==original.actorId)throw new ApiError('INVALID_REQUEST');
      let actual:WorkbenchCandidateDetail|null=null;try{actual=candidate(await adapter.lookup(ticket.client,original,ticket.controller.signal),original);}catch(problem){if(!(problem instanceof ApiError)||problem.code!=='NOT_FOUND')throw problem;if(!send)throw problem;}
      if(!current(ticket)||entryRef.current!==original)return;
      if(actual){setAck({entry:original,epoch:ticket.epoch,value:actual});if(!send||actual.status!=='prepared')return;}
      // From here, preserve the same complete command even if navigation changes while POST is in flight.
      ticket.sent=true;
      const value=candidate(await adapter.prepare(ticket.client,original),original);if(alive.current&&entryRef.current===original)setAck({entry:original,epoch:ticket.epoch,value});
    }catch(problem){if(current(ticket)&&entryRef.current===original)setError(message(problem));}finally{finish(ticket);}
  }
  async function open(file:File){if(importBlocked.current||entryRef.current)return;const ticket=begin();if(!ticket)return;try{if(file.size>adapter.fileBytes)throw new ApiError('INPUT_LIMIT');const bytes=new Uint8Array(await file.arrayBuffer());if(!current(ticket)||entryRef.current||importBlocked.current)return;const value=await adapter.read(bytes);if(!current(ticket)||entryRef.current||importBlocked.current)return;if(scopeKey(value.scope)!==ticket.scope)throw new ApiError('INVALID_REQUEST');retain(value);}catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}}
  function navigate(){const value=entryRef.current,now=live.current;if(!value||!known||!now.active||now.blocked||operation.current||scopeKey(value.scope)!==now.scope||known.status==='prepared')return;onCandidate({...value.scope,nativeProjectId:value.command.expectedProjectId,candidateId:known.candidateId,applicationId:value.command.applicationId});}
  const pane=<section className={adapter.className} style={{display:active?'block':'none'}}><h3>正式{adapter.label}候选</h3>{!entry&&<label>恢复完整原命令<input type="file" accept=".json,application/json" disabled={blocked||busy||props.importBlocked||!client||!scope} onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void open(file);}}/></label>}{entry&&!bound&&<p>完整原请求仍保留，请回到原身份与项目后恢复。</p>}{entry&&bound&&<><p>原请求 {entry.command.applicationId} · {adapter.subjectLabel??'场次'} {adapter.title(entry)} · 原快照／写版本 {entry.command.expectedSnapshotRevision}/{entry.command.expectedWriteVersion}</p><details><summary>完整原内容、来源和固定命令</summary><pre>{JSON.stringify(entry,null,2)}</pre></details>{ack?.entry===entry&&ack.epoch!==epoch&&<p role="status">原连接读到的回执仍保留；请只读恢复，确认本次连接下的原候选状态。</p>}<button type="button" disabled={blocked||busy||!client} onClick={()=>{void restore(false);}}>只读恢复原候选回执</button><button type="button" disabled={blocked||busy||!client} onClick={()=>{void restore(true);}}>明确按原命令准备候选</button><button type="button" disabled={busy} onClick={()=>{const value=entryRef.current;if(value&&live.current.active&&scopeKey(value.scope)===live.current.scope)try{adapter.export(value);}catch(problem){setError(message(problem));}}}>导出完整原请求</button>{known&&<><p>实际候选：{known.candidateId} · {known.status}</p>{adapter.renderCandidate?.(entry,known,{disabled:!active||blocked||busy||!client})}<button type="button" disabled={blocked||busy||known.status==='prepared'} onClick={navigate}>打开正式差异审阅与人工采用</button></>}</>}{entry&&<button type="button" disabled={busy} onClick={()=>{if(operation.current)return;retain(null);setError('');}}>明确移除本地原请求记录</button>}<p>导入仅恢复本地意图；准备、审阅与采用分别操作。移除本地记录不撤销服务端候选，关闭窗口前请导出。</p>{busy&&<p role="status">正在确认原命令的实际回执…</p>}{error&&<p role="alert" className="anchor-native-error">{error}</p>}</section>;
  return {occupied:!!entry||busy,isOccupied:()=>!!entryRef.current||!!operation.current,isBusy:()=>!!operation.current,offer,pane};
}
