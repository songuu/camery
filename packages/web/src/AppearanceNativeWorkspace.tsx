import {useEffect,useMemo,useRef,useState} from 'react';
import type {WorkbenchCandidateDetail} from '@camery/ir/workbench';
import {ApiClient,ApiError,type Identity} from './api.js';
import {newAnchorId} from './anchor-library-file.js';
import type {AnchorCandidateNavigation} from './anchor-native-pending.js';
import {sameRecognitionScope,type RecognitionScope} from './appearance-recognition-pending.js';
import {captureAppearanceReviewReceipt,compilePendingAppearanceReview} from './appearance-review-pending.js';
import {APPEARANCE_NATIVE_PENDING_FILE_BYTES,captureAppearanceNativeSource,captureAppearanceNativePending,captureAppearanceNativeCandidate,readAppearanceNativePending,exportAppearanceNativePending,type AppearanceNativeSource,type AppearanceNativePending} from './appearance-native-pending.js';

interface Props{client:ApiClient|null;identity:Identity|null;generation:number;projectId:string;active:boolean;blocked:boolean;onOpen:()=>void;onCandidate:(value:Omit<AnchorCandidateNavigation,'sequence'>)=>void}
type Retained={entry:AppearanceNativePending;client:ApiClient|null;epoch:number|null;sent:boolean;sourceConfirmed:boolean};
type Operation={kind:'freeze'|'send'|'read'|'restore'|'file';client:ApiClient|null;epoch:number;activity:number;controller:AbortController};
const states:Record<WorkbenchCandidateDetail['status'],string>={prepared:'已保存原意图，原生提交尚未确认',candidate:'等待版本审阅',adopted:'已采用',rejected:'已拒绝',conflicted:'存在冲突',unchanged:'没有变更'};
const blockerLabels:Record<string,string>={SOURCE_STALE:'原剧本消费范围已变化',SOURCE_UNAVAILABLE:'原审阅来源暂不可用',SOURCE_POLICY_MISSING:'缺少原来源接入',PREPARATION_INCOMPLETE:'原生提交尚未完成',READ_DEPENDENCY_CHANGED:'原依赖版本已变化',REVIEW_PERMISSION_REQUIRED:'当前身份不能审阅',PREVIEW_UNAVAILABLE:'完整预览暂不可用'};
function message(problem:unknown){const code=problem instanceof ApiError?problem.code:'UNKNOWN';return ({NOT_FOUND:'暂未查到原造型候选；这不证明此前请求没有发生。',CONFLICT:'原人审计划、剧本范围、身份或候选存在冲突，完整原命令保留。',SNAPSHOT_STALE:'原候选快照已变化，没有更新原请求的快照重发。',WRITE_VERSION_CONFLICT:'原写版本已变化，没有更换请求键。',SCHEMA_UPGRADE_REQUIRED:'请在锚点工作区另行准备并人审采用 v09 项目升级。',INVALID_REQUEST:'恢复文件或完整原人审计划不符合协议。',BAD_RESPONSE:'候选未能与完整原人审计划对应，结果尚未确认。',HASH_FAILED:'完整原人审摘要未能读取。',FORBIDDEN:'当前身份不能准备正式候选，请保留原请求。',UNAUTHENTICATED:'连接已失效，请回到原身份后恢复。',INPUT_LIMIT:'完整候选或恢复内容超出上限，没有裁剪变体、原文或依赖。',SOURCE_POLICY_MISSING:'宿主尚未接入正式造型来源；已有原候选仍按原命令查询。',NETWORK_FAILED:'连接中断，原候选提交尚未确认。',TIMEOUT:'响应超时，原候选提交尚未确认。',STORAGE_FAILED:'服务暂未确认完整候选，原请求保留。',CANCELLED:'读取已取消，已发送的候选没有被撤销。'} as Record<string,string>)[code]??'本次结果尚未确认，请保留完整原造型候选请求。';}

/** Independent unkeyed owner: clearing a review or leaving a source page cannot discard an uncertain native POST. */
export function useAppearanceNativeWorkspace({client,identity,generation,projectId,active,blocked,onOpen,onCandidate}:Props){
  const scope:RecognitionScope|null=identity&&projectId?{tenantId:identity.tenantId,userId:identity.userId,projectId}:null,key=JSON.stringify([generation,scope]),binding=useRef({key,client,epoch:0,activity:0,active,blocked});
  if(binding.current.key!==key||binding.current.client!==client)binding.current={key,client,epoch:binding.current.epoch+1,activity:binding.current.activity+1,active,blocked};else if(binding.current.active!==active||binding.current.blocked!==blocked)binding.current={...binding.current,active,blocked,activity:binding.current.activity+1};
  const epoch=binding.current.epoch,activity=binding.current.activity,alive=useRef(false),pendingRef=useRef<Retained|null>(null),operationRef=useRef<Operation|null>(null);
  const [pending,setPending]=useState<Retained|null>(null),[operation,setOperation]=useState<Operation|null>(null),[candidate,setCandidate]=useState<{entry:AppearanceNativePending;value:WorkbenchCandidateDetail}|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState('');
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;if(operationRef.current?.kind!=='send')operationRef.current?.controller.abort();};},[]);
  useEffect(()=>{const ticket=operationRef.current;if(ticket&&ticket.kind!=='send'&&ticket.kind!=='file'){ticket.controller.abort();operationRef.current=null;setOperation(null);}setError('');setNotice('');},[epoch,activity]);
  function start(kind:Operation['kind']):Operation|null{if(operationRef.current||!binding.current.active||binding.current.epoch!==epoch||binding.current.activity!==activity||binding.current.client!==client)return null;const ticket={kind,client,epoch,activity,controller:new AbortController()};operationRef.current=ticket;setOperation(ticket);setError('');setNotice('');return ticket;}
  function current(ticket:Operation){return alive.current&&operationRef.current===ticket&&binding.current.epoch===ticket.epoch&&binding.current.activity===ticket.activity&&binding.current.client===ticket.client&&binding.current.active&&!ticket.controller.signal.aborted;}
  function finish(ticket:Operation){if(operationRef.current===ticket){operationRef.current=null;if(alive.current)setOperation(null);}}
  function retain(value:Retained|null){pendingRef.current=value;setPending(value);setCandidate(null);setError('');setNotice('');}
  const owner=!!pending&&sameRecognitionScope(pending.entry.review.source.recognition.source,scope),bound=owner&&pending?.client===client&&pending?.epoch===epoch,known=active&&bound&&pending&&candidate?.entry===pending.entry?candidate.value:null;
  async function actualReview(source:AppearanceNativeSource,ticket:Operation){
    if(!client||!scope)throw new ApiError('UNAUTHENTICATED');const receipt=await captureAppearanceReviewReceipt(await client.readAppearanceRecognitionReview(scope.projectId,source.review.command,scope.tenantId,scope.userId,ticket.controller.signal),source.review);if(receipt.digest!==source.acceptedReview.digest)throw new ApiError('BAD_RESPONSE');return receipt;
  }
  async function head(source:AppearanceNativeSource,ticket:Operation){
    if(!client||!scope)throw new ApiError('UNAUTHENTICATED');const value=await client.getWorkbenchState(scope.projectId,ticket.controller.signal);if(value.projectId!==source.acceptedReview.reference.nativeProjectId||value.actorId!==source.acceptedReview.reference.authorId)throw new ApiError('CONFLICT');if(!value.canWrite)throw new ApiError('FORBIDDEN');if(value.schemaVersion!=='0.9.0-draft')throw new ApiError('SCHEMA_UPGRADE_REQUIRED');return value;
  }
  async function offer(input:AppearanceNativeSource){
    if(!client||!scope||blocked||pendingRef.current||!sameRecognitionScope(input.review.source.recognition.source,scope))return;const ticket=start('freeze');if(!ticket)return;
    try{
      const source=await captureAppearanceNativeSource(input),acceptedReview=await actualReview(source,ticket);if(!current(ticket))return;const native=await head(source,ticket);if(!current(ticket))return;
      const entry=await captureAppearanceNativePending({schema:'camery.appearance-native-pending/local-v1',review:source.review,acceptedReview,command:{applicationId:newAnchorId(),reference:acceptedReview.reference,reviewId:acceptedReview.reviewId,expectedReviewDigest:acceptedReview.reviewDigest,expectedProjectId:native.projectId,expectedSnapshotRevision:native.snapshotRevision,expectedWriteVersion:native.writeVersion}});
      if(current(ticket)&&!pendingRef.current){retain({entry,client,epoch,sent:false,sourceConfirmed:true});setNotice('实际原人审和当前正式双版本已固定，尚未提交候选。可先导出，再明确准备完整造型候选。');}
    }catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}
  }
  function original(){const value=pendingRef.current;return value&&client&&scope&&value.client===client&&value.epoch===epoch&&sameRecognitionScope(value.entry.review.source.recognition.source,scope)?value:null;}
  async function send(){
    const retained=original();if(!retained||!client||!scope||blocked||!retained.sourceConfirmed||known&&known.status!=='prepared')return;const ticket=start('send');if(!ticket)return;const entry=retained.entry;pendingRef.current={...retained,sent:true};setPending(pendingRef.current);
    try{const value=captureAppearanceNativeCandidate(await client.prepareAppearanceNativeCandidate(scope.projectId,entry.command,scope.tenantId,scope.userId),entry);if(alive.current&&operationRef.current===ticket&&pendingRef.current?.entry===entry)setCandidate({entry,value});}
    catch(problem){if(current(ticket)&&pendingRef.current?.entry===entry)setError(message(problem)+' 请先查原候选；重试保留完整原命令。');}finally{finish(ticket);}
  }
  async function readOriginal(){
    const retained=original();if(!retained||!client||!scope)return;const ticket=start('read');if(!ticket)return;const entry=retained.entry;
    try{const value=captureAppearanceNativeCandidate(await client.readAppearanceNativeCandidate(scope.projectId,entry.command,scope.tenantId,scope.userId,ticket.controller.signal),entry);if(current(ticket)&&pendingRef.current?.entry===entry){setCandidate({entry,value});setNotice('已读取实际原造型候选，没有补写原生提交或采用。');}}
    catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}
  }
  async function restore(){
    const retained=pendingRef.current;if(!retained||!client||!scope||!sameRecognitionScope(retained.entry.review.source.recognition.source,scope))return;const ticket=start('restore');if(!ticket)return;const entry=retained.entry;
    try{
      let value:WorkbenchCandidateDetail|null=null;
      try{value=captureAppearanceNativeCandidate(await client.readAppearanceNativeCandidate(scope.projectId,entry.command,scope.tenantId,scope.userId,ticket.controller.signal),entry);}catch(problem){if(!(problem instanceof ApiError)||problem.code!=='NOT_FOUND')throw problem;}
      if(!current(ticket))return;if(!value){await actualReview(entry,ticket);if(!current(ticket))return;await head(entry,ticket);}
      if(!current(ticket)||pendingRef.current?.entry!==entry)return;pendingRef.current={...retained,client,epoch,sourceConfirmed:true};setPending(pendingRef.current);setCandidate(value?{entry,value}:null);setNotice(value?'已恢复实际原候选；原人审摘要、版本和全部变体身份保持不变。':'暂未查到原候选，已重读实际原人审并确认原项目连接；原双版本没有更新，需明确按原命令准备。');
    }catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}
  }
  async function open(file:File){
    if(pendingRef.current)return;const ticket=start('file');if(!ticket)return;
    try{if(file.size>APPEARANCE_NATIVE_PENDING_FILE_BYTES)throw new ApiError('INPUT_LIMIT');const entry=await readAppearanceNativePending(new Uint8Array(await file.arrayBuffer()));if(alive.current&&operationRef.current===ticket&&!pendingRef.current){retain({entry,client:null,epoch:null,sent:true,sourceConfirmed:false});setNotice('已保留完整原候选请求，尚未确认候选提交。回到原身份与项目后明确恢复。');}}
    catch(problem){if(alive.current&&operationRef.current===ticket)setError(message(problem));}finally{finish(ticket);}
  }
  async function download(){const retained=pendingRef.current;if(!retained)return;try{await exportAppearanceNativePending(retained.entry);if(alive.current&&pendingRef.current?.entry===retained.entry)setNotice('已请求导出完整原造型候选请求，文件含原文和人工决定，请自行保管；不含凭据，也不证明候选已提交。');}catch(problem){if(alive.current&&pendingRef.current?.entry===retained.entry)setError(message(problem));}}
  function localCurrent(){return binding.current.active&&binding.current.epoch===epoch&&binding.current.activity===activity&&binding.current.client===client;}
  function clear(){if(operationRef.current||!pendingRef.current||!owner||!localCurrent())return;retain(null);setNotice('已移出本地原候选请求，没有删除服务端候选或撤销已采用的造型。');}
  function openCandidate(){if(!known||!pending||!scope||blocked||operationRef.current||!localCurrent()||known.status==='prepared')return;onCandidate({...scope,nativeProjectId:pending.entry.command.expectedProjectId,candidateId:known.candidateId,applicationId:pending.entry.command.applicationId});}
  const entry=pending?.entry,plan=useMemo(()=>entry&&bound&&active?compilePendingAppearanceReview(entry.review):null,[entry,bound,active]);
  const pane=<>
    {pending&&(!active||!bound)&&<section className="anchor-native-recovery" aria-label="正式造型原候选恢复"><h2>保留了一份正式造型原候选请求</h2><p>归属 {pending.entry.command.reference.tenantId} / {pending.entry.command.reference.subjectId} / {pending.entry.command.reference.projectKey} · 原键 <code>{pending.entry.command.applicationId}</code>。</p><button type="button" onClick={()=>{void download();}}>导出完整原候选请求</button><button type="button" onClick={onOpen}>打开正式造型候选</button>{owner&&client&&active&&<><button type="button" disabled={!!operation} onClick={()=>{void restore();}}>明确恢复原连接并查原候选</button><button type="button" disabled={!!operation} onClick={clear}>明确移出本窗口记录</button></>}</section>}
    {active&&<section className="appearance-timeline appearance-native-workspace" aria-label="正式造型候选准备"><header><span>APPEARANCE / NATIVE CANDIDATE</span><h2>把完整人审变体交给版本审阅</h2><p>先固定实际人审与正式双版本，再明确准备全部变体；正式采用在版本审阅中单独进行。</p></header>
      {!pending&&<><p>在实际人审回执下固定一份正式候选请求，或读入完整原候选恢复文件。</p><label>读入原候选恢复文件<input type="file" accept="application/json,.json" disabled={!!operation} onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void open(file);}}/></label></>}
      {pending&&bound&&plan&&<article><h3>全部 {plan.variants.length} 个造型变体 · 原请求已固定</h3><p>候选基线 {pending.entry.command.expectedSnapshotRevision} / {pending.entry.command.expectedWriteVersion} · 原人审 <code>{pending.entry.command.reviewId}</code>。{pending.sent?'可能已发送或从文件恢复，以实际原候选为准。':'尚未由本窗口发送。'}</p><p>将准备已有 Appearance 集合的完整文字造型候选，图片引用为空；这里不生成图片或自动采用。</p>{plan.variants.map(variant=><section key={variant.id}><h4>{variant.label}</h4><p>{variant.description}</p><p>连续 {variant.sceneIds.length} 场 · 编入观察 {variant.observationIds.length} 条。</p><details><summary>完整原场景范围</summary><ol>{variant.sceneIds.map(id=><li key={id}>{pending.entry.review.source.recognition.source.context.scenes.find(scene=>scene.id===id)?.label}</li>)}</ol></details></section>)}<div className="appearance-timeline-actions"><button type="button" disabled={!!operation} onClick={()=>{void readOriginal();}}>只读查询原造型候选</button><button type="button" disabled={blocked||!!operation||!pending.sourceConfirmed||!!known&&known.status!=='prepared'} onClick={()=>{void send();}}>{pending.sent?'按完整原命令继续准备':'明确准备全部正式造型候选'}</button><button type="button" onClick={()=>{void download();}}>导出完整原候选请求</button><button type="button" disabled={!!operation} onClick={clear}>明确移出本地原请求</button></div><details><summary>原请求身份、版本与人审摘要</summary><pre>{JSON.stringify(pending.entry.command,null,2)}</pre></details></article>}
      {known&&<article><h3>实际原候选 · {states[known.status]}</h3><p>当前观察快照 {known.snapshotRevision} / 写版本 {known.writeVersion}。完整变体操作不可拆选，最终采用仍由原来源和当前剧本范围检查决定。</p>{known.blockingReasons.length>0&&<p>当前阻塞：{[...new Set(known.blockingReasons.map(code=>blockerLabels[code]??'需要进一步审阅'))].join('、')}。</p>}<button type="button" disabled={blocked||!!operation||known.status==='prepared'} onClick={openCandidate}>进入版本审阅，读取完整实际差异</button></article>}
      {operation&&<p role="status">{operation.kind==='send'?'正在确认原候选提交，完整请求已保留；离开不会撤销已发送操作。':'正在读取或固定完整原造型候选…'}</p>}{error&&<p role="alert" className="anchor-native-error">{error}</p>}{notice&&<p role="status">{notice}</p>}<p className="anchor-native-note">原请求在本窗口内存中保留，关闭前请主动导出。恢复不刷新人审、基线或变体身份；移出本地记录不撤销服务端状态。</p>
    </section>}
  </>;
  return {offer,pane,occupied:!!pending||!!operation};
}
