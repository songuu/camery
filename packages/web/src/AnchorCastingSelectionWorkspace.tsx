import {useEffect,useRef,useState} from 'react';
import type {AnchorCastingReceipt} from '@camery/ir/anchor-casting';
import type {AnchorCastingLaunchReceipt} from '@camery/ir/anchor-casting-launch';
import type {AnchorCastingProgress} from '@camery/ir/anchor-casting-progress';
import type {WorkbenchCandidateDetail} from '@camery/ir/workbench';
import {ApiClient,ApiError,type Identity} from './api.js';
import {sameCastingScope,captureCastingReceipt,type CastingPending,type CastingPendingScope} from './anchor-casting-pending.js';
import {captureCastingLaunchReceipt} from './anchor-casting-launch-pending.js';
import {CASTING_SELECTION_PENDING_FILE_BYTES,captureCastingSelectionSource,captureCastingSelectionPending,captureCastingSelectionCandidate,readCastingSelectionPending,exportCastingSelectionPending,type CastingSelectionSource,type CastingSelectionPending} from './anchor-casting-selection-pending.js';
import type {AnchorCandidateNavigation} from './anchor-native-pending.js';
import {newAnchorId} from './anchor-library-file.js';
import './anchor-casting-selection.css';

interface Props{client:ApiClient|null;identity:Identity|null;generation:number;projectId:string;active:boolean;blocked:boolean;onOpen:()=>void;onCandidate:(value:Omit<AnchorCandidateNavigation,'sequence'>)=>void}
export interface CastingSelectionOffer{entry:CastingPending;preparation:AnchorCastingReceipt;launch:AnchorCastingLaunchReceipt;progress:AnchorCastingProgress;candidateId:string}
type Retained={entry:CastingSelectionPending;client:ApiClient|null;epoch:number|null;sent:boolean;sourceConfirmed:boolean};
type Draft={source:CastingSelectionSource;candidateId:string;client:ApiClient;epoch:number;activity:number};
type Operation={kind:'offer'|'freeze'|'send'|'read'|'restore'|'file';client:ApiClient|null;epoch:number;activity:number;controller:AbortController};
const candidateStates:Record<WorkbenchCandidateDetail['status'],string>={prepared:'已保存原意图，候选尚未提交',candidate:'待人工审阅',adopted:'已采用',rejected:'已拒绝',conflicted:'存在冲突',unchanged:'没有变更'};
const blockerLabels:Record<string,string>={SOURCE_POLICY_MISSING:'缺少来源接入',SOURCE_UNAVAILABLE:'原来源暂不可用',SOURCE_STALE:'原来源已变化',PREPARATION_INCOMPLETE:'候选准备未完成',REVIEW_PERMISSION_REQUIRED:'当前身份不能审阅',READ_DEPENDENCY_CHANGED:'原依赖版本已变化',LOCK_AUTHOR_REQUIRED:'须由原锁定发起人采用',PREVIEW_UNAVAILABLE:'完整候选预览暂不可用',COMPARISON_SCHEMA_UNSUPPORTED:'当前结构不能完整比较'};
function message(problem:unknown):string{
  const code=problem instanceof ApiError?problem.code:'UNKNOWN';
  return ({NOT_FOUND:'尚未查到原选择候选；这不证明此前请求没有发生。',CONFLICT:'原目标、归档或请求存在冲突，完整原命令保留。',SNAPSHOT_STALE:'原选择快照已变化，未把新版本填入原命令。',WRITE_VERSION_CONFLICT:'原选择写版本已变化，未更换请求键。',BAD_RESPONSE:'候选回执未能与完整原选择对应，结果尚未确认。',INVALID_REQUEST:'来源或恢复文件不符合完整原选择协议。',HASH_FAILED:'原来源摘要未能确认，没有更换归档或请求。',SOURCE_POLICY_MISSING:'宿主尚未开放新选择，或原文件／来源暂不可用；已有请求仍按原键读取。',FORBIDDEN:'当前身份不能执行此操作，请保留原命令。',UNAUTHENTICATED:'连接已失效，请回到原身份后恢复。',INPUT_LIMIT:'完整原选择超过预算，没有截断保存。',NETWORK_FAILED:'连接中断，候选准备结果尚未确认。',TIMEOUT:'响应超时，候选准备结果尚未确认。',CANCELLED:'读取已取消；已发送的候选准备没有被撤销。',STORAGE_FAILED:'服务未能确认完整结果，原请求保留。'} as Record<string,string>)[code]??'本次结果尚未确认，完整原选择仍保留。';
}

/** Lives in the unkeyed casting owner. Navigation must never replace a possibly-sent native selection. */
export function useAnchorCastingSelectionWorkspace({client,identity,generation,projectId,active,blocked,onOpen,onCandidate}:Props){
  const scope:CastingPendingScope|null=identity&&projectId?{tenantId:identity.tenantId,userId:identity.userId,projectId}:null;
  const key=JSON.stringify([generation,scope]),binding=useRef({key,client,epoch:0,activity:0,active,blocked});
  if(binding.current.key!==key||binding.current.client!==client)binding.current={key,client,epoch:binding.current.epoch+1,activity:binding.current.activity+1,active,blocked};
  else if(binding.current.active!==active||binding.current.blocked!==blocked)binding.current={...binding.current,active,blocked,activity:binding.current.activity+1};
  const epoch=binding.current.epoch,activity=binding.current.activity,alive=useRef(false),pendingRef=useRef<Retained|null>(null),operationRef=useRef<Operation|null>(null);
  const [pending,setPending]=useState<Retained|null>(null),[draft,setDraft]=useState<Draft|null>(null),[reason,setReason]=useState(''),[operation,setOperation]=useState<Operation|null>(null),[ack,setAck]=useState<{entry:CastingSelectionPending;value:WorkbenchCandidateDetail}|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState('');
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;operationRef.current?.controller.abort();};},[]);
  useEffect(()=>{const ticket=operationRef.current;if(ticket&&ticket.kind!=='send'&&ticket.kind!=='file'){ticket.controller.abort();operationRef.current=null;setOperation(null);}setDraft(null);setError('');setNotice('');},[epoch,activity]);
  function start(kind:Operation['kind']):Operation|null{
    if(operationRef.current||kind!=='file'&&(!binding.current.active||binding.current.epoch!==epoch||binding.current.activity!==activity||binding.current.client!==client))return null;
    const ticket={kind,client,epoch,activity,controller:new AbortController()};operationRef.current=ticket;setOperation(ticket);setError('');setNotice('');return ticket;
  }
  function current(ticket:Operation){return alive.current&&operationRef.current===ticket&&binding.current.epoch===ticket.epoch&&binding.current.activity===ticket.activity&&binding.current.client===ticket.client&&binding.current.active&&!ticket.controller.signal.aborted;}
  function finish(ticket:Operation){if(operationRef.current===ticket){operationRef.current=null;if(alive.current)setOperation(null);}}
  function retain(value:Retained|null){pendingRef.current=value;setPending(value);setAck(null);setDraft(null);setReason('');setError('');setNotice('');}
  const owner=!!pending&&sameCastingScope(pending.entry.launch.preparation.scope,scope),bound=owner&&pending?.client===client&&pending?.epoch===epoch;
  const known=active&&bound&&pending&&ack&&ack.entry===pending.entry?ack.value:null;
  const offered=!pending&&active&&draft&&draft.client===client&&draft.epoch===epoch&&draft.activity===activity?draft:null;
  async function offer(input:CastingSelectionOffer){
    if(!client||!scope||blocked||pendingRef.current||!sameCastingScope(input.entry.scope,scope))return;const ticket=start('offer');if(!ticket)return;
    try{
      const source=await captureCastingSelectionSource({launch:{schema:'camery.anchor-casting-launch-pending/local-v1',preparation:input.entry,saved:input.preparation,command:input.launch.command},acceptedLaunch:input.launch,progress:input.progress}),selected=source.progress.candidates.find(row=>row.id===input.candidateId);
      if(!selected?.archive||selected.steps.archive!=='completed'||selected.archive.specification!=='matched')throw new ApiError('SOURCE_POLICY_MISSING');
      if(current(ticket)&&!pendingRef.current){setDraft({source,candidateId:selected.id,client,epoch,activity});setReason('');setNotice('已选这张原归档。填写锁定理由后，明确冻结选择请求；此时尚未提交候选。');}
    }catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}
  }
  async function freeze(){
    if(!offered||!client||!scope||blocked||pendingRef.current)return;const ticket=start('freeze');if(!ticket)return;const original=offered,lockReason=reason.trim();
    try{
      const p=original.source.launch.saved.preparation,catalog=await client.readAnchorCastingCatalog(scope.projectId,scope.tenantId,scope.userId,ticket.controller.signal);if(!current(ticket))return;
      const head=await client.getWorkbenchState(scope.projectId,ticket.controller.signal);if(!current(ticket))return;
      if(!catalog.selectionsEnabled)throw new ApiError('SOURCE_POLICY_MISSING');
      if(catalog.nativeTenantId!==p.source.nativeTenantId||catalog.nativeProjectId!==p.source.projectId||catalog.authorId!==p.authorId||head.projectId!==p.source.projectId||head.actorId!==p.authorId||head.schemaVersion!=='0.9.0-draft'||!head.canWrite||head.snapshotRevision<p.source.snapshotRevision)throw new ApiError('CONFLICT');
      const selected=original.source.progress.candidates.find(row=>row.id===original.candidateId)!;
      const entry=await captureCastingSelectionPending({schema:'camery.anchor-casting-selection-pending/local-v1',...original.source,command:{applicationId:newAnchorId(),expectedProjectId:head.projectId,expectedSnapshotRevision:head.snapshotRevision,expectedWriteVersion:head.writeVersion,materialization:{reference:original.source.acceptedLaunch.reference,candidateId:selected.id,archiveDigest:selected.archive!.digest,assetId:newAnchorId()},lockId:newAnchorId(),lockReason,...(p.source.appearance?{appearanceReferenceId:newAnchorId()}:{})}});
      if(current(ticket)&&!pendingRef.current){retain({entry,client,epoch,sent:false,sourceConfirmed:true});setNotice('完整原选择已冻结，尚未发送。下一步明确准备图片 Asset、目标引用与锁候选。');}
    }catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}
  }
  async function send(){
    const original=pendingRef.current;if(!original||!client||!scope||blocked||original.client!==client||original.epoch!==epoch||!original.sourceConfirmed||!sameCastingScope(original.entry.launch.preparation.scope,scope))return;
    const ticket=start('send');if(!ticket)return;const entry=original.entry;
    // Capture the complete original and possibly-sent state before the non-aborted POST.
    pendingRef.current={...original,sent:true};setPending(pendingRef.current);
    try{const raw=await client.prepareAnchorCastingSelection(scope.projectId,entry.command,scope.tenantId,scope.userId),value=captureCastingSelectionCandidate(raw,entry);if(alive.current&&operationRef.current===ticket&&pendingRef.current?.entry===entry)setAck({entry,value});}
    catch(problem){if(current(ticket)&&pendingRef.current?.entry===entry)setError(message(problem)+' 请先查原选择候选；重试保留同一完整命令。');}finally{finish(ticket);}
  }
  async function readOriginal(){
    const original=pendingRef.current;if(!original||!client||!scope||original.client!==client||original.epoch!==epoch||!sameCastingScope(original.entry.launch.preparation.scope,scope))return;
    const ticket=start('read');if(!ticket)return;const entry=original.entry;
    try{const raw=await client.readAnchorCastingSelection(scope.projectId,entry.command,scope.tenantId,scope.userId,ticket.controller.signal),value=captureCastingSelectionCandidate(raw,entry);if(current(ticket)&&pendingRef.current?.entry===entry){setAck({entry,value});setNotice(value.status==='prepared'?'已读到原选择意图；原生候选提交尚未确认，可按原命令继续准备。':'已读取服务端原选择候选，没有补写提交或采用。');}}
    catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}
  }
  async function restore(){
    const original=pendingRef.current;if(!original||!client||!scope||!sameCastingScope(original.entry.launch.preparation.scope,scope))return;const ticket=start('restore');if(!ticket)return;const entry=original.entry;
    try{
      const saved=await captureCastingReceipt(await client.readAnchorCastingPreparation(scope.projectId,entry.launch.preparation.command.preparationId,scope.tenantId,scope.userId,ticket.controller.signal),entry.launch.preparation);if(!current(ticket))return;
      if(saved.recordDigest!==entry.launch.saved.recordDigest||saved.preparation.digest!==entry.launch.saved.preparation.digest)throw new ApiError('BAD_RESPONSE');
      await captureCastingLaunchReceipt(await client.readAnchorCastingLaunch(scope.projectId,entry.launch.command.preparationId,scope.tenantId,scope.userId,ticket.controller.signal),entry.launch.preparation,saved,entry.launch.command);if(!current(ticket))return;
      let value:WorkbenchCandidateDetail|null=null;
      try{value=captureCastingSelectionCandidate(await client.readAnchorCastingSelection(scope.projectId,entry.command,scope.tenantId,scope.userId,ticket.controller.signal),entry);}catch(problem){if(!(problem instanceof ApiError)||problem.code!=='NOT_FOUND')throw problem;}
      if(!current(ticket)||pendingRef.current?.entry!==entry)return;
      pendingRef.current={...original,client,epoch,sourceConfirmed:true};setPending(pendingRef.current);setAck(value?{entry,value}:null);setNotice(value?'已从原连接读取原准备、启动与选择候选；完整请求未更新。':'已确认原准备和启动并恢复连接；尚未查到原选择候选。原版本、归档与全部身份保持不变。');
    }catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}
  }
  async function open(file:File){
    if(pendingRef.current)return;const ticket=start('file');if(!ticket)return;
    try{if(file.size>CASTING_SELECTION_PENDING_FILE_BYTES)throw new ApiError('INPUT_LIMIT');const entry=await readCastingSelectionPending(new Uint8Array(await file.arrayBuffer()));if(alive.current&&operationRef.current===ticket&&!pendingRef.current){retain({entry,client:null,epoch:null,sent:true,sourceConfirmed:false});setNotice('已保留文件中的完整原选择，未确认服务端结果。回到原身份和项目后，明确恢复并读取原记录。');}}
    catch(problem){if(alive.current&&operationRef.current===ticket)setError(message(problem));}finally{finish(ticket);}
  }
  async function download(){
    const original=pendingRef.current;if(!original)return;
    try{await exportCastingSelectionPending(original.entry);if(alive.current&&pendingRef.current?.entry===original.entry)setNotice('已请求导出完整原选择，请自行保管；文件不包含凭据，也不证明已提交或采用。');}
    catch(problem){if(alive.current&&pendingRef.current?.entry===original.entry)setError(message(problem));}
  }
  function clear(){if(operationRef.current||!pendingRef.current||!owner||!binding.current.active||binding.current.epoch!==epoch||binding.current.activity!==activity||binding.current.client!==client)return;retain(null);setNotice('已移出本地原选择；没有撤销服务端候选、删除文件或解除已存在的锁。');}
  function openCandidate(){
    if(!known||!pending||!scope||!active||blocked||operationRef.current||!binding.current.active||binding.current.epoch!==epoch||binding.current.activity!==activity||binding.current.client!==client||known.status==='prepared')return;
    onCandidate({...scope,nativeProjectId:pending.entry.command.expectedProjectId,candidateId:known.candidateId,applicationId:pending.entry.command.applicationId});
  }
  const selected=offered?.source.progress.candidates.find(row=>row.id===offered.candidateId),storedChoice=pending?.entry.progress.candidates.find(row=>row.id===pending.entry.command.materialization.candidateId);
  const appearance=pending?.entry.launch.saved.preparation.source.appearance;
  const pane=<>
    {pending&&(!active||!bound)&&<section className="anchor-native-recovery" aria-label="试镜选择原请求恢复"><h2>保留了一份图片选择原请求</h2><p>归属 {pending.entry.launch.preparation.scope.tenantId} / {pending.entry.launch.preparation.scope.userId} / {pending.entry.launch.preparation.scope.projectId} · 原键 <code>{pending.entry.command.applicationId}</code>。</p><button type="button" onClick={()=>{void download();}}>导出完整原选择</button><button type="button" onClick={onOpen}>打开试镜选择</button>{owner&&client&&active&&<button type="button" disabled={!!operation} onClick={()=>{void restore();}}>明确恢复原连接并查原选择</button>}</section>}
    <section className="anchor-casting-selection" style={{display:active?'block':'none'}} aria-label="图片选择与原生候选"><header><span>CASTING / SELECTED ORIGINAL</span><h3>把选中的原图交给版本审阅</h3><p>先冻结一份完整选择，再明确准备候选。正式采用仍在版本审阅中完成。</p></header>
      {!pending&&!offered&&<p>在已读取的尺寸匹配原图下选择一张，或读入完整原选择恢复文件。</p>}
      {!pending&&<label>读入原选择恢复文件<input type="file" accept="application/json,.json" disabled={!!operation} onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void open(file);}}/></label>}
      {offered&&selected&&<div className="anchor-casting-selection-choice"><p>已选候选 {selected.index+1} · 固定种子 {selected.seed} · {selected.archive!.image.width} × {selected.archive!.image.height}。</p><p>原目标 <code>{offered.source.launch.saved.preparation.source.target.id}</code>，v{offered.source.launch.saved.preparation.source.target.version}；不会自动改选当前新版本。</p><label>锁定这张图片的理由<textarea maxLength={500} rows={3} value={reason} disabled={!!operation} onChange={event=>setReason(event.currentTarget.value)}/></label><button type="button" disabled={blocked||!!operation||!reason.trim()} onClick={()=>{void freeze();}}>冻结这张原图的完整选择</button><button type="button" disabled={!!operation} onClick={()=>{setDraft(null);setReason('');}}>收起尚未冻结的选择</button></div>}
      {pending&&bound&&<div className="anchor-casting-selection-choice"><h4>原选择：候选 {(storedChoice?.index??0)+1} · 种子 {storedChoice?.seed}</h4><p>原基线 {pending.entry.command.expectedSnapshotRevision} / {pending.entry.command.expectedWriteVersion} · {pending.sent?'可能已发送或由文件恢复；以实际原记录为准':'尚未由本窗口发送'}。</p><p>准备将把这张归档图片写入已配置的项目素材根，并提出图片 Asset、原目标引用与锁候选。</p><p>锁定理由：{pending.entry.command.lockReason}</p><div className="anchor-casting-selection-actions"><button type="button" disabled={!!operation} onClick={()=>{void readOriginal();}}>只读查询原选择候选</button><button type="button" disabled={blocked||!!operation||!pending.sourceConfirmed||!!known&&known.status!=='prepared'} onClick={()=>{void send();}}>{pending.sent?'按完整原选择继续准备':'明确准备图片与锁候选'}</button><button type="button" onClick={()=>{void download();}}>导出完整原选择</button><button type="button" disabled={!!operation} onClick={clear}>明确移出本地原选择</button></div><details><summary>完整原选择命令</summary><pre>{JSON.stringify(pending.entry.command,null,2)}</pre></details></div>}
      {pending&&bound&&appearance&&<p>此原图的生成来源固定为正式造型“{appearance.label}” · v{appearance.version}，角色 {appearance.character.label}，适用 {appearance.sceneIds.length} 场。完整候选还会新增 AssetReference 并更新这份 Appearance 的图片引用；五个操作不可拆选。</p>}
      {known&&<div className="anchor-casting-selection-result"><h4>已读取实际候选 · {candidateStates[known.status]}</h4><p>候选 <code>{known.candidateId}</code> · 当前观察 {known.snapshotRevision} / {known.writeVersion}。回执不证明当前文件、权利或正式采用已通过。</p>{known.blockingReasons.length>0&&<p>当前阻塞：{[...new Set(known.blockingReasons.map(code=>blockerLabels[code]??'需要进一步审阅'))].join('、')}。</p>}<button type="button" disabled={blocked||!!operation||known.status==='prepared'} onClick={openCandidate}>进入版本审阅，读取完整候选</button></div>}
      {operation&&<p role="status">{operation.kind==='send'?'正在确认原候选准备；完整请求已保留，离开页面不会撤销已发送的操作。':'正在读取或冻结原选择…'}</p>}{active&&error&&<p role="alert" className="anchor-native-error">{error}</p>}{active&&notice&&<p role="status">{notice}</p>}
      <p className="anchor-native-note">原选择留在本窗口内存中，关闭前请主动导出。恢复文件不授予身份或采用权限；新请求不会覆盖尚未处理的原选择。</p>
    </section>
  </>;
  return {offer,pane,occupied:!!pending||!!operation};
}
