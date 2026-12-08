import {useEffect,useRef,useState} from 'react';
import {QualityRelayCommandSchema,type QualityRelayCommand} from '@camery/ir/quality-relay';
import {snapshotJson} from '@camery/methods/json';
import {ApiError,type ApiClient,type Identity} from './api.js';
import './quality-relay.css';

type RelayContext=Awaited<ReturnType<ApiClient['qualityRelayContext']>>;
type Page=Awaited<ReturnType<ApiClient['qualityRelayOutbox']>>;
type Row=Page['items'][number];
type Receipt=Awaited<ReturnType<ApiClient['qualityRelayRecord']>>;
interface Props {client:ApiClient|null;generation:number;projectId:string;identity:Pick<Identity,'tenantId'|'userId'>|null;active:boolean;onOpen:()=>void;onCrew:(receipt:Pick<Receipt,'tenantId'|'projectKey'|'subjectId'|'taskId'>)=>void;onFailure:(error:unknown)=>void}
interface Pending {readonly tenantId:string;readonly userId:string;readonly projectId:string;readonly scope:string;readonly attached:boolean;readonly command:QualityRelayCommand;readonly status:'frozen'|'unknown'}
interface Selection {scope:string;digest:string;pendingOnly:boolean;rows:readonly Row[]}

/** This fixed root owns an unknown batch even when the visible project changes. */
export function QualityRelayWorkspace({client,generation,projectId,identity,active,onOpen,onCrew,onFailure}:Props){
  const scope=JSON.stringify([generation,projectId,identity?.tenantId??null,identity?.userId??null]);
  const binding=useRef({scope,client,active}),pending=useRef<Pending|null>(null),alive=useRef(true),epoch=useRef(0),controller=useRef<AbortController|null>(null),posting=useRef(false);
  const[,render]=useState(0),[reading,setReading]=useState(false),[writing,setWriting]=useState(false);
  const[form,setForm]=useState({scope,runId:'',pendingOnly:true});
  const[context,setContext]=useState<{scope:string;value:RelayContext}|null>(null);
  const[page,setPage]=useState<{scope:string;value:Page;trail:readonly (string|undefined)[];index:number}|null>(null);
  const[selection,setSelection]=useState<Selection|null>(null),[receipt,setReceipt]=useState<{scope:string;value:Receipt}|null>(null);
  const[error,setError]=useState<{scope:string;text:string}|null>(null),[notice,setNotice]=useState<{scope:string;text:string}|null>(null);
  // Cloning detaches the sent object, including on A→B→A; old callbacks cannot acknowledge a new binding.
  if(binding.current.scope!==scope||binding.current.client!==client){if(pending.current)pending.current={...pending.current,attached:false};controller.current?.abort();epoch.current++;}
  binding.current={scope,client,active};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();epoch.current++;};},[]);
  useEffect(()=>{controller.current?.abort();epoch.current++;setReading(false);},[scope,client,active]);
  const fields=form.scope===scope?form:{scope,runId:'',pendingOnly:true},entry=pending.current;
  const currentContext=context?.scope===scope&&context.value.runId===fields.runId?context.value:null;
  const currentPage=page?.scope===scope&&page.value.runId===fields.runId&&page.value.runDigest===currentContext?.runDigest&&page.value.pendingOnly===fields.pendingOnly?page:null;
  const selected=selection?.scope===scope&&selection.digest===currentContext?.runDigest&&selection.pendingOnly===fields.pendingOnly?selection.rows:[];
  const currentReceipt=receipt?.scope===scope?receipt.value:null,connected=!!client&&!!identity&&!!projectId;
  const sameOwner=!!entry&&entry.tenantId===identity?.tenantId&&entry.userId===identity?.userId&&entry.projectId===projectId;
  const attached=!!entry&&sameOwner&&entry.scope===scope&&entry.attached,locked=!connected||!active||reading||writing||!!entry;
  const retain=(value:Pending|null)=>{pending.current=value;if(alive.current)render(value=>value+1);};
  const showError=(problem:unknown,tag=scope)=>{if(!alive.current||binding.current.scope!==tag)return;setError({scope:tag,text:problem instanceof ApiError?`操作未确认（${problem.code}）。原批次如已冻结会继续保留；缺记录不表示没有投递。`:'操作未确认，请保留原批次后明确重试。'});if(problem instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN'].includes(problem.code))onFailure(problem);};
  function change(runId:string,pendingOnly:boolean){if(locked)return;controller.current?.abort();epoch.current++;setForm({scope,runId,pendingOnly});setPage(null);setSelection(null);setReceipt(null);setError(null);setNotice(null);if(runId!==fields.runId)setContext(null);}
  async function read(which:'context'|'page'|'record',cursor?:string,trail:readonly (string|undefined)[]=[undefined],index=0){
    const captured=binding.current,owner=identity,original=pending.current;
    if(!captured.client||!owner||!projectId||!captured.active||posting.current||reading)return;
    if(which==='record'?(!original||!attached):!!original)return;
    if(which==='page'&&!currentContext)return;
    controller.current?.abort();const job=++epoch.current,abort=new AbortController();controller.current=abort;setReading(true);setError(null);setNotice(null);
    const current=()=>alive.current&&binding.current.scope===captured.scope&&binding.current.client===captured.client&&binding.current.active&&!abort.signal.aborted&&epoch.current===job;
    try{
      if(which==='context'){
        setContext(null);setPage(null);setSelection(null);const value=await captured.client.qualityRelayContext(projectId,fields.runId,owner.tenantId,abort.signal);
        if(current())setContext({scope:captured.scope,value});
      }else if(which==='page'&&currentContext){
        const value=await captured.client.qualityRelayOutbox(projectId,{runId:currentContext.runId,expectedRunDigest:currentContext.runDigest,pendingOnly:fields.pendingOnly,...(cursor?{cursor}:{})},owner.tenantId,owner.userId,abort.signal);
        if(current()){
          if(value.taskId!==currentContext.taskId||value.authorId!==currentContext.authorId)throw new ApiError('BAD_RESPONSE');
          if(value.nextCursor!==null&&trail.slice(0,index+1).includes(value.nextCursor))throw new ApiError('BAD_RESPONSE');
          setPage({scope:captured.scope,value,trail,index});
        }
      }else if(original){
        const value=await captured.client.qualityRelayRecord(original.projectId,original.command,original.tenantId,original.userId,abort.signal);
        if(current()&&pending.current===original){retain(null);setReceipt({scope:captured.scope,value});setNotice({scope:captured.scope,text:'已确认所选原消息存在于共享收件箱；任务接续与人工处置须另读。'});}
      }
    }catch(problem){if(current())showError(problem,captured.scope);}finally{if(current())setReading(false);}
  }
  function choose(row:Row,checked:boolean){
    if(locked||!currentContext||!currentPage||!currentPage.value.items.includes(row))return;
    const rows=selected.filter(item=>item.outboxId!==row.outboxId);
    if(checked){if(rows.length>=20){setError({scope,text:'一次最多选择 20 条；可先取消其他原消息。'});return;}rows.push(row);}
    setSelection({scope,digest:currentContext.runDigest,pendingOnly:fields.pendingOnly,rows});
  }
  function freeze(){
    if(locked||!currentContext?.canRelay||currentContext.authorId!==identity?.userId||!selected.length)return;
    try{
      const items=selected.map(({outboxId,outboxDigest,payloadDigest})=>({outboxId,outboxDigest,payloadDigest})).sort((a,b)=>a.outboxId<b.outboxId?-1:a.outboxId>b.outboxId?1:0);
      const command=QualityRelayCommandSchema.parse(snapshotJson({runId:currentContext.runId,expectedRunDigest:currentContext.runDigest,items},32768));
      command.items.forEach(Object.freeze);Object.freeze(command.items);Object.freeze(command);
      retain({tenantId:identity!.tenantId,userId:identity!.userId,projectId,scope,attached:true,command,status:'frozen'});setReceipt(null);setError(null);setNotice({scope,text:'精确批次已冻结，尚未投递。确认后才向共享收件箱保存这些原消息。'});
    }catch(problem){showError(problem);}
  }
  async function send(){
    const original=pending.current,captured=binding.current;if(!original||!attached||!captured.client||!captured.active||reading||posting.current)return;
    const sent:Pending={...original,status:'unknown'};retain(sent);posting.current=true;setWriting(true);setError(null);setNotice({scope:captured.scope,text:'正在提交原批次，未确认结果会保留完整原体。'});
    const current=()=>alive.current&&binding.current.scope===captured.scope&&binding.current.client===captured.client&&pending.current===sent;
    try{const value=await captured.client.qualityRelayStart(sent.projectId,sent.command,sent.tenantId,sent.userId);if(current()){retain(null);setReceipt({scope:captured.scope,value});setNotice({scope:captured.scope,text:'已确认所选原消息的完整共享记录；没有回答问题，也没有认定任务恢复或人工通过。'});}}
    catch(problem){if(current())showError(problem,captured.scope);}finally{posting.current=false;if(alive.current)setWriting(false);}
  }
  function exportOriginal(){
    const original=pending.current;if(!original)return;
    try{const blob=new Blob([JSON.stringify({schema:'camery.quality-relay-pending/local-v1',tenantId:original.tenantId,userId:original.userId,projectId:original.projectId,status:original.status,command:original.command},null,2)],{type:'application/json;charset=utf-8'}),url=URL.createObjectURL(blob);try{const link=document.createElement('a');link.href=url;link.download=`quality-relay-${original.command.runId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}catch(problem){showError(problem);}
  }
  if(!active&&!entry)return null;
  return <section className="quality-relay" aria-label="精确投递质量审阅消息">
    <header><p>QUALITY / SHARED INBOX</p><h2>把原审阅意见，交到剧组手上。</h2><p>明确读取、选择和确认。投递保留原 Issue／Question 身份；回答、任务接续和人工处置另行进行。</p></header>
    {error?.scope===scope&&<p className="quality-relay-warning" role="alert">{error.text}</p>}{notice?.scope===scope&&<p role="status">{notice.text}</p>}
    {active&&<>
      <div className="quality-relay-toolbar"><label>质量 runId<input maxLength={128} value={fields.runId} disabled={locked} onChange={event=>change(event.target.value,fields.pendingOnly)}/></label><button type="button" disabled={locked||!fields.runId} onClick={()=>{void read('context');}}>读取原运行投递条件</button></div>
      {currentContext&&<><p>原作者 {currentContext.authorId} · 原任务 {currentContext.taskId}。来源新鲜度未检查。</p><code>{currentContext.runDigest}</code>{!currentContext.canRelay&&<p>当前不能新投递（{currentContext.reason}）；原批次可独立只读确认。</p>}
        <div className="quality-relay-toolbar"><label><input type="checkbox" checked={fields.pendingOnly} disabled={locked} onChange={event=>change(fields.runId,event.target.checked)}/>仅列出来源尚未记 ACK 的消息</label><button type="button" disabled={locked} onClick={()=>{void read('page');}}>明确读取原消息目录</button></div>
      </>}
      {currentPage&&<><p>第 {currentPage.index+1} 页 · 已选 {selected.length} / 20。来源 ACK 标记不代替完整共享记录确认。</p><div className="quality-relay-items">{currentPage.value.items.length===0?<p>本页没有匹配原消息。</p>:currentPage.value.items.map(row=><label className="quality-relay-item" key={row.outboxId}><input type="checkbox" disabled={locked||selected.length>=20&&!selected.some(item=>item.outboxId===row.outboxId)} checked={selected.some(item=>item.outboxId===row.outboxId&&item.outboxDigest===row.outboxDigest&&item.payloadDigest===row.payloadDigest)} onChange={event=>choose(row,event.target.checked)}/><span><strong>{row.kind==='issue'?'审阅意见':'待决问题'} · 第 {row.cycle} 轮</strong><p>{row.preview}{row.previewTruncated?'（预览截断）':''}</p><code>{row.outboxId}</code><small>{row.delivery==='pending'?'来源尚未记 ACK':'来源已记 ACK'} · 共享完整记录尚未读取</small></span></label>)}</div><div className="quality-relay-toolbar"><button type="button" disabled={locked||currentPage.index===0} onClick={()=>{const index=currentPage.index-1;void read('page',currentPage.trail[index],currentPage.trail,index);}}>上一页</button><button type="button" disabled={locked||!currentPage.value.nextCursor} onClick={()=>{const cursor=currentPage.value.nextCursor;if(cursor)void read('page',cursor,[...currentPage.trail.slice(0,currentPage.index+1),cursor],currentPage.index+1);}}>下一页</button></div></>}
      {selected.length>0&&<details open><summary>将冻结的完整选择 · {selected.length} 条</summary>{selected.map(row=><article key={row.outboxId}><p>{row.kind} · {row.payloadId} · {row.preview}{row.previewTruncated?'（预览截断）':''}</p><code>{row.outboxId}</code><code>{row.outboxDigest}</code><code>{row.payloadDigest}</code></article>)}<button type="button" disabled={locked} onClick={()=>setSelection(null)}>清空当前选择</button></details>}
      <button type="button" disabled={locked||!currentContext?.canRelay||!selected.length} onClick={freeze}>冻结所选原消息（尚不投递）</button>
    </>}
    {entry&&<aside className="quality-relay-pending"><h3>{entry.status==='frozen'?'原批次尚未发送':'原批次结果仍待确认'}</h3><p>项目 {entry.projectId} · 原作者 {entry.userId} · {entry.command.items.length} 条消息。仅保留在当前窗口；关闭前可导出。移除不撤销共享收件箱中的记录。</p><details><summary>完整不可替换的原命令</summary><pre>{JSON.stringify(entry.command,null,2)}</pre></details>{!attached&&<p>原批次已与当前工作区分离；回到原身份与项目后明确恢复。</p>}<div className="quality-relay-toolbar"><button type="button" onClick={exportOriginal}>导出完整原批次</button><button type="button" disabled={!connected||!sameOwner||writing||reading} onClick={()=>{const original=pending.current;if(original&&sameOwner){retain({...original,scope,attached:true});onOpen();}}}>在原身份与项目恢复并打开审阅页</button><button type="button" disabled={!attached||!active||reading||writing} onClick={()=>{void read('record');}}>只读确认原共享记录</button><button type="button" disabled={!attached||!active||reading||writing} onClick={()=>{void send();}}>{entry.status==='frozen'?'确认投递原批次':'仅以原批次重试投递'}</button><button type="button" disabled={reading||writing} onClick={()=>{retain(null);setNotice({scope,text:'仅移除了本地原批次，没有撤销服务端可能存在的共享消息。'});}}>明确移除本地记录</button></div></aside>}
    {active&&currentReceipt&&<section className="quality-relay-receipt"><h3>所选原消息的共享记录已确认</h3><p>{currentReceipt.items.length} 条 · 原任务 {currentReceipt.taskId}。投递时间未记录，任务接续与人工处置尚未读取。</p><details><summary>完整真实共享回执</summary><pre>{JSON.stringify(currentReceipt,null,2)}</pre></details><button type="button" disabled={reading||writing||!!entry} onClick={()=>onCrew(currentReceipt)}>带入剧组任务（不回答）</button></section>}
  </section>;
}
