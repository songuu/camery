import {useEffect,useRef,useState} from 'react';
import type {AppearanceRecognitionLaunchReceipt} from '@camery/ir/appearance-recognition-run';
import type {AppearanceRecognitionProgress} from '@camery/ir/appearance-recognition-read';
import {ApiClient,ApiError,type Identity} from './api.js';
import {newAnchorId} from './anchor-library-file.js';
import {AppearanceRecognitionResultPane} from './AppearanceRecognitionResultPane.js';
import {appearanceRecognitionCost as cost} from './appearance-recognition-format.js';
import type {AppearanceReviewOffer} from './appearance-review-pending.js';
import {RECOGNITION_PENDING_FILE_BYTES,captureAppearanceRecognitionPending,captureAppearanceRecognitionLaunch,captureAppearanceRecognitionProgress,readAppearanceRecognitionPending,exportAppearanceRecognitionPending,exportAppearanceRecognitionReference,sameRecognitionScope,type AppearanceRecognitionPending,type AppearanceRecognitionOffer,type RecognitionScope} from './appearance-recognition-pending.js';
import './appearance-timeline.css';

interface Props{client:ApiClient|null;identity:Identity|null;generation:number;projectId:string;active:boolean;blocked:boolean;onOpen:()=>void;reviewBlocked:boolean;onReviewOffer:(value:AppearanceReviewOffer)=>Promise<void>}
type Retained={entry:AppearanceRecognitionPending;client:ApiClient|null;epoch:number|null;sent:boolean;sourceConfirmed:boolean};
type Operation={kind:'freeze'|'send'|'read'|'restore'|'progress'|'file';client:ApiClient|null;epoch:number;activity:number;controller:AbortController};
type Accepted={entry:AppearanceRecognitionPending;value:AppearanceRecognitionLaunchReceipt};
const taskLabels:Record<AppearanceRecognitionProgress['task']['status'],string>={queued:'排队中',running:'执行中',waiting:'等待中',reconciling:'结果需确认',succeeded:'工作流已完成',failed:'任务失败',cancelled:'任务已取消'};
const stepLabels:Record<AppearanceRecognitionProgress['steps']['decision'],string>={not_recorded:'尚无记录',running:'执行中',waiting:'等待中',completed:'已记录完成',failed:'失败',unknown:'结果未知'};
function message(problem:unknown){
  const code=problem instanceof ApiError?problem.code:'UNKNOWN';
  return ({NOT_FOUND:'暂未查到原识别记录；这不证明此前请求没有发生。',CONFLICT:'原请求、配置或来源存在冲突，完整原命令保留。',SNAPSHOT_STALE:'原来源快照已变化，没有换成新快照重发。',WRITE_VERSION_CONFLICT:'原写版本已变化，没有更换请求键。',BAD_RESPONSE:'响应与完整原识别请求不对应，结果尚未确认。',INVALID_REQUEST:'内容或恢复文件不符合完整原识别协议。',HASH_FAILED:'本次完整内容摘要未能读取，请保留原请求。',SOURCE_POLICY_MISSING:'宿主配置、启动开关或原来源暂不可用；原回执仍按原键查询。',FORBIDDEN:'当前身份不能执行此操作，请回到原身份后恢复。',UNAUTHENTICATED:'连接已失效，原请求保留。',INPUT_LIMIT:'完整内容超过处理上限，没有截断保存。',NETWORK_FAILED:'连接中断，识别启动结果尚未确认。',TIMEOUT:'响应超时，识别启动结果尚未确认。',CANCELLED:'读取已取消，已发送的请求没有被撤销。',STORAGE_FAILED:'服务暂未确认完整结果，原请求保留。'} as Record<string,string>)[code]??'本次结果尚未确认，请保留完整原识别请求。';
}

/** Mounted in the unkeyed native workspace: possibly-sent requests outlive project/source panes. */
export function useAppearanceRecognitionWorkspace({client,identity,generation,projectId,active,blocked,onOpen,reviewBlocked,onReviewOffer}:Props){
  const scope:RecognitionScope|null=identity&&projectId?{tenantId:identity.tenantId,userId:identity.userId,projectId}:null;
  const key=JSON.stringify([generation,scope]),binding=useRef({key,client,epoch:0,activity:0,active,blocked});
  if(binding.current.key!==key||binding.current.client!==client)binding.current={key,client,epoch:binding.current.epoch+1,activity:binding.current.activity+1,active,blocked};
  else if(binding.current.active!==active||binding.current.blocked!==blocked)binding.current={...binding.current,active,blocked,activity:binding.current.activity+1};
  const epoch=binding.current.epoch,activity=binding.current.activity,alive=useRef(false),pendingRef=useRef<Retained|null>(null),operationRef=useRef<Operation|null>(null),acceptedRef=useRef<Accepted|null>(null);
  const [pending,setPending]=useState<Retained|null>(null),[operation,setOperation]=useState<Operation|null>(null),[accepted,setAccepted]=useState<Accepted|null>(null),[progress,setProgress]=useState<{entry:AppearanceRecognitionPending;launchDigest:string;value:AppearanceRecognitionProgress}|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState('');
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;if(operationRef.current?.kind!=='send')operationRef.current?.controller.abort();};},[]);
  useEffect(()=>{const ticket=operationRef.current;if(ticket&&ticket.kind!=='send'&&ticket.kind!=='file'){ticket.controller.abort();operationRef.current=null;setOperation(null);}setError('');setNotice('');},[epoch,activity]);
  function start(kind:Operation['kind']):Operation|null{
    if(operationRef.current||!binding.current.active||binding.current.epoch!==epoch||binding.current.activity!==activity||binding.current.client!==client)return null;
    const ticket={kind,client,epoch,activity,controller:new AbortController()};operationRef.current=ticket;setOperation(ticket);setError('');setNotice('');return ticket;
  }
  function current(ticket:Operation){return alive.current&&operationRef.current===ticket&&binding.current.epoch===ticket.epoch&&binding.current.activity===ticket.activity&&binding.current.client===ticket.client&&binding.current.active&&!ticket.controller.signal.aborted;}
  function finish(ticket:Operation){if(operationRef.current===ticket){operationRef.current=null;if(alive.current)setOperation(null);}}
  function retain(value:Retained|null){pendingRef.current=value;setPending(value);acceptedRef.current=null;setAccepted(null);setProgress(null);setError('');setNotice('');}
  function acknowledge(entry:AppearanceRecognitionPending,value:AppearanceRecognitionLaunchReceipt){const ack={entry,value};acceptedRef.current=ack;setAccepted(ack);setProgress(null);}
  const owner=!!pending&&sameRecognitionScope(pending.entry.source,scope),bound=owner&&pending?.client===client&&pending?.epoch===epoch;
  const known=active&&bound&&pending&&accepted?.entry===pending.entry?accepted.value:null;
  const observed=known&&pending&&progress?.entry===pending.entry&&progress.launchDigest===known.digest?progress.value:null;
  async function offer(input:AppearanceRecognitionOffer){
    if(!client||!scope||blocked||pendingRef.current||!sameRecognitionScope(input.source,scope)||!input.catalog.canStart)return;
    const ticket=start('freeze');if(!ticket)return;
    try{
      const profile=input.catalog.profiles.find(row=>row.id===input.profileId);if(!profile)throw new ApiError('INVALID_REQUEST');
      const entry=await captureAppearanceRecognitionPending({schema:'camery.appearance-recognition-pending/local-v1',source:input.source,catalog:input.catalog,command:{runId:newAnchorId(),source:input.source.command,expectedSourceDigest:input.source.digest,profileId:profile.id,expectedProfileDigest:profile.profileDigest}});
      if(current(ticket)&&!pendingRef.current){retain({entry,client,epoch,sent:false,sourceConfirmed:true});setNotice('完整原文、配置与原请求已冻结，尚未发送。可先导出，再明确提交识别。');}
    }catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}
  }
  function original(){const value=pendingRef.current;return value&&client&&scope&&value.client===client&&value.epoch===epoch&&sameRecognitionScope(value.entry.source,scope)?value:null;}
  async function send(){
    const retained=original();if(!retained||!client||!scope||blocked||!retained.sourceConfirmed||acceptedRef.current?.entry===retained.entry)return;
    const ticket=start('send');if(!ticket)return;const entry=retained.entry;
    // Preserve uncertainty before POST. Navigation never aborts or replaces this original write.
    pendingRef.current={...retained,sent:true};setPending(pendingRef.current);
    try{const raw=await client.startAppearanceRecognition(scope.projectId,entry.command,scope.tenantId,scope.userId),value=await captureAppearanceRecognitionLaunch(raw,entry);if(alive.current&&operationRef.current===ticket&&pendingRef.current?.entry===entry)acknowledge(entry,value);}
    catch(problem){if(current(ticket)&&pendingRef.current?.entry===entry)setError(message(problem)+' 请先查询原回执；重试保持完整原命令。');}finally{finish(ticket);}
  }
  async function readOriginal(){
    const retained=original();if(!retained||!client||!scope)return;const ticket=start('read');if(!ticket)return;const entry=retained.entry;
    try{
      const raw=await client.readAppearanceRecognitionLaunch(scope.projectId,entry.command,scope.tenantId,scope.userId,ticket.controller.signal),value=await captureAppearanceRecognitionLaunch(raw,entry);
      if(current(ticket)&&pendingRef.current?.entry===entry){acknowledge(entry,value);setNotice('已读取服务端原启动回执，没有补写启动、重复预占或调用模型。');}
    }catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}
  }
  async function restore(){
    const retained=pendingRef.current;if(!retained||!client||!scope||!sameRecognitionScope(retained.entry.source,scope))return;const ticket=start('restore');if(!ticket)return;const entry=retained.entry,s=entry.source;
    try{
      let launch:AppearanceRecognitionLaunchReceipt|null=null;
      // A committed historical original survives source advancement and disabled new-start flags.
      try{launch=await captureAppearanceRecognitionLaunch(await client.readAppearanceRecognitionLaunch(scope.projectId,entry.command,scope.tenantId,scope.userId,ticket.controller.signal),entry);}
      catch(problem){if(!(problem instanceof ApiError)||problem.code!=='NOT_FOUND')throw problem;}
      if(!current(ticket))return;
      if(!launch){
        const head=await client.getWorkbenchState(scope.projectId,ticket.controller.signal);if(!current(ticket))return;
        if(head.projectId!==s.context.projectId||head.actorId!==entry.catalog.authorId)throw new ApiError('CONFLICT');
        const actual=await client.readAppearanceRecognitionSource(scope.projectId,s.command,scope.tenantId,scope.userId,ticket.controller.signal);
        if(actual.digest!==s.digest||actual.contextDigest!==s.contextDigest||actual.nativeTenantId!==s.nativeTenantId)throw new ApiError('BAD_RESPONSE');
      }
      if(!current(ticket)||pendingRef.current?.entry!==entry)return;
      pendingRef.current={...retained,client,epoch,sourceConfirmed:true};setPending(pendingRef.current);
      if(launch)acknowledge(entry,launch);else{acceptedRef.current=null;setAccepted(null);setProgress(null);}
      setNotice(launch?'已从原身份和项目读取原启动回执。来源推进不会改写这份历史请求。':'暂未查到原启动回执，已重读匹配的原文来源。完整请求已恢复，需明确提交或重试。');
    }catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}
  }
  async function readProgress(){
    const retained=original(),ack=acceptedRef.current;if(!retained||!client||!scope||ack?.entry!==retained.entry)return;const ticket=start('progress');if(!ticket)return;const entry=retained.entry,launch=ack.value;setProgress(null);
    try{const raw=await client.readAppearanceRecognitionProgress(scope.projectId,{reference:launch.reference},scope.tenantId,scope.userId,ticket.controller.signal),value=await captureAppearanceRecognitionProgress(raw,entry,launch);if(current(ticket)&&pendingRef.current?.entry===entry&&acceptedRef.current?.value.digest===launch.digest)setProgress({entry,launchDigest:launch.digest,value});}
    catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}
  }
  async function open(file:File){
    if(pendingRef.current)return;const ticket=start('file');if(!ticket)return;
    try{if(file.size>RECOGNITION_PENDING_FILE_BYTES)throw new ApiError('INPUT_LIMIT');const entry=await readAppearanceRecognitionPending(new Uint8Array(await file.arrayBuffer()));if(alive.current&&operationRef.current===ticket&&!pendingRef.current){retain({entry,client:null,epoch:null,sent:true,sourceConfirmed:false});setNotice('已保留完整原请求文件，尚未确认服务端结果。回到原身份和项目后，明确恢复原连接。');}}
    catch(problem){if(alive.current&&operationRef.current===ticket)setError(message(problem));}finally{finish(ticket);}
  }
  async function download(){
    const retained=pendingRef.current;if(!retained)return;
    try{await exportAppearanceRecognitionPending(retained.entry);if(alive.current&&pendingRef.current?.entry===retained.entry)setNotice('已请求导出完整原识别请求，请自行保管。文件包含原文，不含访问凭据，也不证明已受理。');}
    catch(problem){if(alive.current&&pendingRef.current?.entry===retained.entry)setError(message(problem));}
  }
  function clear(){if(operationRef.current||!pendingRef.current||!owner||!binding.current.active||binding.current.epoch!==epoch||binding.current.activity!==activity||binding.current.client!==client)return;retain(null);setNotice('已移出本窗口原请求，没有撤销任务、释放预占或删除服务端结果。');}
  async function downloadReference(){
    const retained=original(),ack=acceptedRef.current;if(!retained||ack?.entry!==retained.entry||!binding.current.active||binding.current.epoch!==epoch||binding.current.activity!==activity||binding.current.client!==client)return;
    try{await exportAppearanceRecognitionReference(retained.entry,ack.value);if(alive.current&&pendingRef.current?.entry===retained.entry)setNotice('已请求导出实际原回执中的任务引用，供独立 worker 显式处理；导出本身不执行任务。');}
    catch(problem){if(alive.current&&pendingRef.current?.entry===retained.entry)setError(message(problem));}
  }
  const profile=pending?.entry.catalog.profiles.find(row=>row.id===pending.entry.command.profileId);
  const pane=<>
    {pending&&(!active||!bound)&&<section className="anchor-native-recovery" aria-label="造型识别原请求恢复"><h2>保留了一份造型识别原请求</h2><p>归属 {pending.entry.source.tenantId} / {pending.entry.source.subjectId} / {pending.entry.source.projectKey} · 原键 <code>{pending.entry.command.runId}</code>。</p><button type="button" onClick={()=>{void download();}}>导出完整原识别请求</button><button type="button" onClick={onOpen}>打开造型识别</button>{owner&&client&&active&&<button type="button" disabled={!!operation} onClick={()=>{void restore();}}>明确恢复原连接并查原回执</button>}</section>}
    {active&&<section className="appearance-timeline appearance-recognition-workspace" aria-label="造型识别原请求与进度"><header><span>APPEARANCE / ORIGINAL REQUEST</span><h2>提交一次有原文依据的识别</h2><p>先固定原文范围和模型配置，再明确提交；原结果留待人工审阅，不自动修改正式造型。</p></header>
      {!pending&&<><p>在下方时间线准备完整原文后，读取配置并冻结一份识别请求；也可读入完整恢复文件。</p><label>读入原识别恢复文件<input type="file" accept="application/json,.json" disabled={!!operation} onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void open(file);}}/></label></>}
      {pending&&bound&&profile&&<article><h3>{pending.entry.source.context.character.label} · {pending.entry.source.context.episode.label}</h3><p>{pending.entry.source.context.scenes.length} 场 · 原快照 {pending.entry.command.source.expectedSnapshotRevision} / 写版本 {pending.entry.command.source.expectedWriteVersion}。</p><p>识别配置：{profile.label} · {profile.model.modelIdentity} · {profile.model.evidence==='synthetic_replay'?'合成回放':'模型调用'}。</p><p>单次预占上限：{profile.reservation.tokens} token；{cost(profile.reservation.costMicros,profile.reservation.currency)}。实际费用以任务的实际账本记录为准。</p><p>{pending.sent?'可能已发送或从文件恢复；以服务端原记录为准。':'尚未由本窗口发送。'}</p><div className="appearance-timeline-actions"><button type="button" disabled={!!operation} onClick={()=>{void readOriginal();}}>只读查询原启动回执</button><button type="button" disabled={blocked||!!operation||!pending.sourceConfirmed||!!known} onClick={()=>{void send();}}>{pending.sent?'按完整原命令明确重试':'明确提交识别并预占额度'}</button><button type="button" onClick={()=>{void download();}}>导出完整原请求</button><button type="button" disabled={!!operation} onClick={clear}>明确移出本地原请求</button></div><details><summary>原请求身份与固定范围</summary><pre>{JSON.stringify(pending.entry.command,null,2)}</pre><p>来源摘要 <code>{pending.entry.source.digest}</code></p><p>配置摘要 <code>{pending.entry.command.expectedProfileDigest}</code></p><ol>{pending.entry.source.context.scenes.map(row=><li key={row.id}>{row.label} · v{row.version}</li>)}</ol></details></article>}
      {known&&<article><h3>已读取实际原启动回执</h3><p>原任务 <code>{known.task.id}</code> · 受理时间 {known.createdAt}。回执只证明当时原子受理与额度预占，当前执行和费用需另行读取。</p><div className="appearance-timeline-actions"><button type="button" disabled={!!operation} onClick={()=>{void readProgress();}}>读取此原任务的实际进度</button><button type="button" onClick={()=>{void downloadReference();}}>导出实际原任务引用</button></div></article>}
      {observed&&<article><h3>{taskLabels[observed.task.status]}</h3><p>观察时间 {observed.observedAt}；预算{observed.budget.state==='held'?'仍为预占':'已有账本结算记录'}。</p><dl><dt>额度分配</dt><dd>{stepLabels[observed.steps.allocation]}</dd><dt>Agent 绑定</dt><dd>{stepLabels[observed.steps.bind]}</dd><dt>识别响应</dt><dd>{stepLabels[observed.steps.decision]}</dd><dt>待审结果保存</dt><dd>{stepLabels[observed.steps.persist]}</dd></dl>{observed.decision&&<p>{observed.decision.state==='response_recorded'?'已记录模型响应；这不等于待审结果已保存。':'已记录识别调用错误。'} token 用量 {observed.decision.usage.tokens??'未知'}；费用 {observed.decision.usage.costMicros===null?'未知':cost(observed.decision.usage.costMicros,observed.budget.currency)}。</p>}<p>实际账本费用：{observed.budget.actual?cost(observed.budget.actual.costMicros,observed.budget.currency):'尚未确认，不使用预占上限代替实际费用'}。</p>{observed.result?<p>已保存待审结果：观察 {observed.result.observationCount} 项，覆盖 {observed.result.sceneCoverageCount} 场。当前人工审阅和正式采用尚未读取。</p>:<p>本次尚未读取到实际保存的待审结果。</p>}{observed.task.workflowResult==='blocked'&&<p>工作流记录为阻塞，未自动重新调用模型。需保留原任务进一步处理。</p>}<p>当前正式来源是否已推进尚未读取；本区展示原请求的历史来源。</p></article>}
      {client&&pending&&known&&observed?.result&&<AppearanceRecognitionResultPane client={client} entry={pending.entry} progress={observed} active={active} reviewBlocked={reviewBlocked||!!operation} onReviewOffer={()=>{void onReviewOffer({entry:pending.entry,launch:known});}}/>}
      {operation&&<p role="status">{operation.kind==='send'?'正在确认原识别启动，完整原请求已保留；离开不会撤销已发送操作。':'正在读取或固定完整原识别请求…'}</p>}{error&&<p role="alert" className="anchor-native-error">{error}</p>}{notice&&<p role="status">{notice}</p>}
      <p className="anchor-native-note">原请求保留在本窗口内存，关闭前请主动导出。恢复不会更换范围、请求键或配置；移出本地记录不等于撤销服务端任务。</p>
    </section>}
  </>;
  return {offer,pane,occupied:!!pending||!!operation};
}
