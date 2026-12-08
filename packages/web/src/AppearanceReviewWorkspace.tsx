import {useEffect,useRef,useState} from 'react';
import type {AppearanceRecognitionReviewReceipt,AppearanceRecognitionReviewPlan} from '@camery/ir/appearance-recognition-review';
import {ApiClient,ApiError,type Identity} from './api.js';
import {newAnchorId} from './anchor-library-file.js';
import {sameRecognitionScope,type RecognitionScope} from './appearance-recognition-pending.js';
import {AppearanceReviewEditor,type AppearanceReviewDraft} from './AppearanceReviewEditor.js';
import type {AppearanceNativeSource} from './appearance-native-pending.js';
import {APPEARANCE_REVIEW_PENDING_FILE_BYTES,captureAppearanceReviewPending,compilePendingAppearanceReview,captureAppearanceReviewReceipt,readAppearanceReviewPending,exportAppearanceReviewPending,readAppearanceReviewSource,type AppearanceReviewSource,type AppearanceReviewPending,type AppearanceReviewOffer} from './appearance-review-pending.js';

interface Props{client:ApiClient|null;identity:Identity|null;generation:number;projectId:string;active:boolean;blocked:boolean;onOpen:()=>void;nativeBlocked:boolean;onNativeOffer:(value:AppearanceNativeSource)=>Promise<void>}
type Draft={value:AppearanceReviewDraft;client:ApiClient;epoch:number};
type Retained={entry:AppearanceReviewPending;plan:AppearanceRecognitionReviewPlan;client:ApiClient|null;epoch:number|null;sent:boolean;sourceConfirmed:boolean};
type Operation={kind:'load'|'freeze'|'send'|'read'|'restore'|'draft-restore'|'file';client:ApiClient|null;epoch:number;activity:number;controller:AbortController};
type Accepted={entry:AppearanceReviewPending;value:AppearanceRecognitionReviewReceipt};
function message(problem:unknown){const code=problem instanceof ApiError?problem.code:'UNKNOWN';return ({NOT_FOUND:'暂未查到原审阅回执；这不证明此前请求没有发生。',CONFLICT:'原任务尚未完成，或结果、范围、身份存在冲突；没有换用其他结果。',INVALID_REQUEST:'请完成每条原观察的决定和理由、覆盖决定，以及接受观察所属变体的完整描述和非重叠范围。恢复文件也须保留完整原体。',BAD_RESPONSE:'返回内容未能与原任务、原审阅或完整原文对应，结果尚未确认。',HASH_FAILED:'完整原文、结果或原命令摘要未能读取。',FORBIDDEN:'当前身份不能保存人工审阅；原记录保留。',UNAUTHENTICATED:'连接已失效，请回到原身份后恢复。',INPUT_LIMIT:'完整原记录超过处理上限，没有截断保存。',SOURCE_POLICY_MISSING:'宿主暂未接入人审保存，或原完成结果尚不可用。',NETWORK_FAILED:'连接中断，保存结果尚未确认。',TIMEOUT:'响应超时，保存结果尚未确认。',CANCELLED:'读取已取消，已发送的原审阅没有被撤销。',STORAGE_FAILED:'服务暂未确认完整结果，原审阅保留。'} as Record<string,string>)[code]??'本次操作尚未确认，请保留原审阅。';}
function sameResult(left:AppearanceReviewSource,right:AppearanceReviewSource){return left.recognition.source.digest===right.recognition.source.digest&&left.progress.result!.generatedDigest===right.progress.result!.generatedDigest&&left.progress.result!.outputDigest===right.progress.result!.outputDigest&&JSON.stringify(left.launch.reference)===JSON.stringify(right.launch.reference);}

/** Unkeyed human owner, separate from result/source panes and the generation pending owner. */
export function useAppearanceReviewWorkspace({client,identity,generation,projectId,active,blocked,onOpen,nativeBlocked,onNativeOffer}:Props){
  const scope:RecognitionScope|null=identity&&projectId?{tenantId:identity.tenantId,userId:identity.userId,projectId}:null,key=JSON.stringify([generation,scope]),binding=useRef({key,client,epoch:0,activity:0,active,blocked});
  if(binding.current.key!==key||binding.current.client!==client)binding.current={key,client,epoch:binding.current.epoch+1,activity:binding.current.activity+1,active,blocked};
  else if(binding.current.active!==active||binding.current.blocked!==blocked)binding.current={...binding.current,active,blocked,activity:binding.current.activity+1};
  const epoch=binding.current.epoch,activity=binding.current.activity,alive=useRef(false),draftRef=useRef<Draft|null>(null),pendingRef=useRef<Retained|null>(null),operationRef=useRef<Operation|null>(null),acceptedRef=useRef<Accepted|null>(null);
  const [draft,setDraft]=useState<Draft|null>(null),[pending,setPending]=useState<Retained|null>(null),[operation,setOperation]=useState<Operation|null>(null),[accepted,setAccepted]=useState<Accepted|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState('');
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;if(operationRef.current?.kind!=='send')operationRef.current?.controller.abort();};},[]);
  useEffect(()=>{const ticket=operationRef.current;if(ticket&&ticket.kind!=='send'&&ticket.kind!=='file'){ticket.controller.abort();operationRef.current=null;setOperation(null);}setError('');setNotice('');},[epoch,activity]);
  function start(kind:Operation['kind']):Operation|null{if(operationRef.current||!binding.current.active||binding.current.epoch!==epoch||binding.current.activity!==activity||binding.current.client!==client)return null;const ticket={kind,client,epoch,activity,controller:new AbortController()};operationRef.current=ticket;setOperation(ticket);setError('');setNotice('');return ticket;}
  function current(ticket:Operation){return alive.current&&operationRef.current===ticket&&binding.current.epoch===ticket.epoch&&binding.current.activity===ticket.activity&&binding.current.client===ticket.client&&binding.current.active&&!ticket.controller.signal.aborted;}
  function finish(ticket:Operation){if(operationRef.current===ticket){operationRef.current=null;if(alive.current)setOperation(null);}}
  function retain(value:Retained|null){pendingRef.current=value;setPending(value);acceptedRef.current=null;setAccepted(null);setError('');setNotice('');}
  function saveDraft(value:Draft|null){draftRef.current=value;setDraft(value);}
  function acknowledge(entry:AppearanceReviewPending,value:AppearanceRecognitionReviewReceipt){const ack={entry,value};acceptedRef.current=ack;setAccepted(ack);}
  async function human(source:AppearanceReviewSource,ticket:Operation){
    if(!client||!scope)throw new ApiError('UNAUTHENTICATED');const head=await client.getWorkbenchState(scope.projectId,ticket.controller.signal);if(!head.canReview)throw new ApiError('FORBIDDEN');if(head.projectId!==source.recognition.source.context.projectId||head.actorId!==source.launch.authorId)throw new ApiError('CONFLICT');
  }
  async function offer(input:AppearanceReviewOffer){
    if(!client||!scope||blocked||pendingRef.current||draftRef.current||!sameRecognitionScope(input.entry.source,scope))return;const ticket=start('load');if(!ticket)return;
    try{
      const source=await readAppearanceReviewSource(client,input.entry,input.launch,ticket.controller.signal);if(!current(ticket))return;await human(source,ticket);
      if(current(ticket)&&!pendingRef.current&&!draftRef.current){saveDraft({client,epoch,value:{source,decisions:source.output.observations.map(row=>({observationId:row.id,state:'',reason:''})),coverageState:'',coverageReason:'',variants:[]}});setNotice('已读取同一原结果的全部观察与覆盖，草稿没有默认决定。完成后先冻结，再明确保存。');}
    }catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}
  }
  const pendingOwner=!!pending&&sameRecognitionScope(pending.entry.source.recognition.source,scope),pendingBound=pendingOwner&&pending?.client===client&&pending?.epoch===epoch;
  const draftOwner=!!draft&&sameRecognitionScope(draft.value.source.recognition.source,scope),draftBound=draftOwner&&draft?.client===client&&draft?.epoch===epoch;
  const editable=active&&draftBound?draft:null,known=active&&pendingBound&&pending&&accepted?.entry===pending.entry?accepted.value:null;
  function change(value:AppearanceReviewDraft){const original=draftRef.current;if(!original||original!==editable||operationRef.current||pendingRef.current||blocked||!binding.current.active||binding.current.epoch!==epoch||binding.current.activity!==activity||binding.current.client!==client||value.source!==original.value.source)return;saveDraft({...original,value});setError('');setNotice('');}
  async function freeze(){
    const original=draftRef.current;if(!original||original!==editable||!client||!scope||blocked||pendingRef.current)return;const ticket=start('freeze');if(!ticket)return;
    try{
      const value=original.value,entry=await captureAppearanceReviewPending({schema:'camery.appearance-review-pending/local-v1',source:value.source,command:{reviewId:newAnchorId(),reference:value.source.launch.reference,expectedGeneratedDigest:value.source.progress.result!.generatedDigest,decisions:value.decisions,coverageReview:{state:value.coverageState,reason:value.coverageReason},variants:value.variants}}),plan=compilePendingAppearanceReview(entry);
      if(current(ticket)&&draftRef.current===original&&!pendingRef.current){retain({entry,plan,client,epoch,sent:false,sourceConfirmed:true});saveDraft(null);setNotice('完整原审阅已冻结，尚未保存到服务端。可先导出原请求，再明确保存。');}
    }catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}
  }
  function original(){const value=pendingRef.current;return value&&client&&scope&&value.client===client&&value.epoch===epoch&&sameRecognitionScope(value.entry.source.recognition.source,scope)?value:null;}
  async function send(){
    const retained=original();if(!retained||!client||!scope||blocked||!retained.sourceConfirmed||acceptedRef.current?.entry===retained.entry)return;const ticket=start('send');if(!ticket)return;const entry=retained.entry;
    pendingRef.current={...retained,sent:true};setPending(pendingRef.current);
    try{const value=await captureAppearanceReviewReceipt(await client.reviewAppearanceRecognition(scope.projectId,entry.command,scope.tenantId,scope.userId),entry);if(alive.current&&operationRef.current===ticket&&pendingRef.current?.entry===entry)acknowledge(entry,value);}
    catch(problem){if(current(ticket)&&pendingRef.current?.entry===entry)setError(message(problem)+' 请先查原审阅回执；重试保留同一完整命令。');}finally{finish(ticket);}
  }
  async function readOriginal(){
    const retained=original();if(!retained||!client||!scope)return;const ticket=start('read');if(!ticket)return;const entry=retained.entry;
    try{const value=await captureAppearanceReviewReceipt(await client.readAppearanceRecognitionReview(scope.projectId,entry.command,scope.tenantId,scope.userId,ticket.controller.signal),entry);if(current(ticket)&&pendingRef.current?.entry===entry){acknowledge(entry,value);setNotice('已读取实际原审阅回执，没有补写审阅或采用。');}}
    catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}
  }
  async function restore(){
    const retained=pendingRef.current;if(!retained||!client||!scope||!sameRecognitionScope(retained.entry.source.recognition.source,scope))return;const ticket=start('restore');if(!ticket)return;const entry=retained.entry;
    try{
      let receipt:AppearanceRecognitionReviewReceipt|null=null;
      try{receipt=await captureAppearanceReviewReceipt(await client.readAppearanceRecognitionReview(scope.projectId,entry.command,scope.tenantId,scope.userId,ticket.controller.signal),entry);}catch(problem){if(!(problem instanceof ApiError)||problem.code!=='NOT_FOUND')throw problem;}
      if(!current(ticket))return;
      if(!receipt){const actual=await readAppearanceReviewSource(client,entry.source.recognition,entry.source.launch,ticket.controller.signal);if(!sameResult(actual,entry.source))throw new ApiError('BAD_RESPONSE');if(!current(ticket))return;await human(entry.source,ticket);}
      if(!current(ticket)||pendingRef.current?.entry!==entry)return;pendingRef.current={...retained,client,epoch,sourceConfirmed:true};setPending(pendingRef.current);
      if(receipt)acknowledge(entry,receipt);else{acceptedRef.current=null;setAccepted(null);}setNotice(receipt?'已从原身份与项目读取实际原审阅；没有刷新原范围或原决定。':'暂未查到原审阅回执，已重读实际完整原结果。完整原命令已恢复，仍需明确保存。');
    }catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}
  }
  async function restoreDraft(){
    const original=draftRef.current;if(!original||!client||!scope||!sameRecognitionScope(original.value.source.recognition.source,scope))return;const ticket=start('draft-restore');if(!ticket)return;
    try{const actual=await readAppearanceReviewSource(client,original.value.source.recognition,original.value.source.launch,ticket.controller.signal);if(!sameResult(actual,original.value.source))throw new ApiError('BAD_RESPONSE');if(!current(ticket))return;await human(original.value.source,ticket);if(current(ticket)&&draftRef.current===original){saveDraft({...original,client,epoch});setNotice('已重读同一实际原结果并恢复本窗口草稿，人工决定和变体范围保持原样。');}}
    catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}
  }
  async function open(file:File){
    if(pendingRef.current||draftRef.current)return;const ticket=start('file');if(!ticket)return;
    try{if(file.size>APPEARANCE_REVIEW_PENDING_FILE_BYTES)throw new ApiError('INPUT_LIMIT');const entry=await readAppearanceReviewPending(new Uint8Array(await file.arrayBuffer())),plan=compilePendingAppearanceReview(entry);if(alive.current&&operationRef.current===ticket&&!pendingRef.current&&!draftRef.current){retain({entry,plan,client:null,epoch:null,sent:true,sourceConfirmed:false});setNotice('已保留完整原审阅文件，尚未确认保存。回到原身份与项目后，明确恢复连接并查原回执。');}}
    catch(problem){if(alive.current&&operationRef.current===ticket)setError(message(problem));}finally{finish(ticket);}
  }
  async function download(){const retained=pendingRef.current;if(!retained)return;try{await exportAppearanceReviewPending(retained.entry);if(alive.current&&pendingRef.current?.entry===retained.entry)setNotice('已请求导出完整原审阅；文件含原文和人工决定，请自行保管。文件不含凭据，也不证明已保存。');}catch(problem){if(alive.current&&pendingRef.current?.entry===retained.entry)setError(message(problem));}}
  function localCurrent(){return !operationRef.current&&binding.current.active&&binding.current.epoch===epoch&&binding.current.activity===activity&&binding.current.client===client;}
  function clear(){if(!localCurrent()||!pendingRef.current||!pendingOwner)return;retain(null);setNotice('已移出本地原审阅，没有删除服务端审阅或撤销已采用的对象。');}
  function clearDraft(){if(!localCurrent()||!draftRef.current||!draftOwner)return;saveDraft(null);setError('');setNotice('已移出本窗口未冻结草稿，没有提交或删除服务端记录。');}
  const retainedSource=pending?.entry.source??draft?.value.source,owner=pending?pendingOwner:draftOwner,bound=pending?pendingBound:draftBound;
  const pane=<>
    {retainedSource&&(!active||!bound)&&<section className="anchor-native-recovery" aria-label="造型人工审阅恢复"><h2>{pending?'保留了一份冻结的原审阅请求':'保留了一份未冻结的人审草稿'}</h2><p>归属 {retainedSource.recognition.source.tenantId} / {retainedSource.recognition.source.subjectId} / {retainedSource.recognition.source.projectKey}。</p>{pending&&<button type="button" onClick={()=>{void download();}}>导出完整原审阅</button>}<button type="button" onClick={onOpen}>打开造型人工审阅</button>{owner&&client&&active&&<><button type="button" disabled={!!operation} onClick={()=>{if(pending)void restore();else void restoreDraft();}}>明确恢复原连接并读取原记录</button><button type="button" disabled={!!operation} onClick={pending?clear:clearDraft}>明确移出本窗口记录</button></>}</section>}
    {active&&<section className="appearance-timeline appearance-review-workspace" aria-label="造型人工审阅工作区"><header><span>APPEARANCE / HUMAN REVIEW</span><h2>由人决定变化与变体范围</h2><p>读取完整原结果后逐条决定。冻结、保存审阅和准备正式造型候选分别进行。</p></header>
      {!pending&&!draft&&<><p>在已完成的原识别结果中明确读取全部观察，开始人审；或读入完整原审阅恢复文件。</p><label>读入原审阅恢复文件<input type="file" accept="application/json,.json" disabled={!!operation} onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void open(file);}}/></label></>}
      {editable&&<AppearanceReviewEditor value={editable.value} disabled={blocked||!!operation} onChange={change} onFreeze={()=>{void freeze();}} onClear={clearDraft}/>}
      {pending&&pendingBound&&<article><h3>完整原审阅已冻结 · {pending.plan.state==='reviewed'?'全部决定已完成':'仍有需要处理的决定'}</h3><p>接受 {pending.plan.counts.accepted} 条 · 拒绝 {pending.plan.counts.rejected} 条 · 需处理 {pending.plan.counts.needsWork} 条 · 变体计划 {pending.plan.counts.variants} 项。</p><p>{pending.sent?'可能已发送或从文件恢复，以原服务端回执为准。':'尚未由本窗口发送。'} 原审阅键 <code>{pending.entry.command.reviewId}</code>。</p><details><summary>完整原决定与理由</summary><ol>{pending.entry.command.decisions.map(row=><li key={row.observationId}><strong>{row.observationId} · {row.state==='accept'?'接受':row.state==='reject'?'拒绝':'需处理'}</strong><p>{row.reason}</p></li>)}</ol><p>覆盖决定：{pending.entry.command.coverageReview.state==='confirmed'?'确认覆盖':'需处理'} · {pending.entry.command.coverageReview.reason}</p></details>{pending.plan.variants.map(variant=><section key={variant.id}><h4>{variant.label}</h4><p>{variant.description}</p><p>连续范围 {variant.sceneIds.length} 场；编入观察 {variant.observationIds.length} 条。</p><details><summary>完整原场景范围</summary><ol>{variant.sceneIds.map(id=><li key={id}>{pending.entry.source.recognition.source.context.scenes.find(scene=>scene.id===id)?.label}</li>)}</ol></details></section>)}<div className="appearance-timeline-actions"><button type="button" disabled={!!operation} onClick={()=>{void readOriginal();}}>只读查询原审阅回执</button><button type="button" disabled={blocked||!!operation||!pending.sourceConfirmed||!!known} onClick={()=>{void send();}}>{pending.sent?'按完整原审阅明确重试':'明确保存这份人工审阅'}</button><button type="button" onClick={()=>{void download();}}>导出完整原审阅</button><button type="button" disabled={!!operation} onClick={clear}>明确移出本地原审阅</button></div></article>}
      {known&&<article><h3>已读取实际原审阅回执</h3><p>保存时间 {known.createdAt} · {known.state==='reviewed'?'完整人审计划已保存':'需继续处理的人审计划已保存'}。正式造型和图像变体尚未由此创建或采用。</p><details><summary>原审阅与结果摘要</summary><p>审阅 <code>{known.reviewDigest}</code></p><p>原结果 <code>{known.generatedDigest}</code></p></details>{known.state==='reviewed'&&known.counts.variants>0&&<button type="button" disabled={nativeBlocked||!!operation} onClick={()=>{if(!pending||nativeBlocked||operationRef.current||pendingRef.current?.entry!==pending.entry||acceptedRef.current?.value.digest!==known.digest||!binding.current.active||binding.current.epoch!==epoch||binding.current.activity!==activity||binding.current.client!==client)return;void onNativeOffer({review:pending.entry,acceptedReview:known});}}>固定完整正式造型候选请求，暂不提交</button>}</article>}
      {operation&&<p role="status">{operation.kind==='send'?'正在确认原审阅保存，完整原请求已保留；离开页面不会撤销已发送操作。':'正在读取完整原结果或固定原审阅…'}</p>}{error&&<p role="alert" className="anchor-native-error">{error}</p>}{notice&&<p role="status">{notice}</p>}
      <p className="anchor-native-note">草稿和原请求留在本窗口内存。完成草稿后请冻结并主动导出，关闭窗口不会自动保存文件。恢复不会更换原结果、范围、决定或请求键。</p>
    </section>}
  </>;
  return {offer,pane,occupied:!!draft||!!pending||!!operation};
}
