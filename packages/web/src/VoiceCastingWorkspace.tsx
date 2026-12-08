import {useEffect,useRef,useState} from 'react';
import type {VoiceCastingReceipt} from '@camery/ir/voice-casting';
import type {VoiceCastingLaunchReceipt} from '@camery/ir/voice-casting-launch';
import {ApiClient,ApiError,type Identity} from './api.js';
import {newAnchorId} from './anchor-library-file.js';
import {screenplayPreparationHash} from './screenplay-prepare-pending.js';
import {VoiceCastingEditor} from './VoiceCastingEditor.js';
import {VoiceCastingCatalogPane} from './VoiceCastingCatalogPane.js';
import {VoiceCastingProgressPane} from './VoiceCastingProgressPane.js';
import {useVoiceCastingSelectionWorkspace} from './VoiceCastingSelectionWorkspace.js';
import type {AnchorCandidateNavigation} from './anchor-native-pending.js';
import {captureVoiceCastingSource,captureVoiceCastingPending,captureVoiceCastingPreparationReceipt,captureVoiceCastingLaunchReceipt,readVoiceCastingPending,exportVoiceCastingPending,sameVoiceCastingScope,sameVoiceCastingProfile,VOICE_CASTING_PENDING_FILE_BYTES,type VoiceCastingScope,type VoiceCastingSource,type VoiceCastingSourceOffer,type VoiceCastingPending} from './voice-casting-pending.js';

interface Props{client:ApiClient|null;identity:Identity|null;generation:number;projectId:string;active:boolean;blocked:boolean;onOpen:()=>void;onCandidate:(value:Omit<AnchorCandidateNavigation,'sequence'>)=>void}
type Draft={value:VoiceCastingSource;epoch:number;client:ApiClient};
type Retained={entry:VoiceCastingPending;epoch:number|null;client:ApiClient|null;sent:boolean;sourceConfirmed:boolean;preparation:VoiceCastingReceipt|null;launch:VoiceCastingLaunchReceipt|null};
type Operation={kind:'read'|'write'|'local';epoch:number;client:ApiClient|null;controller:AbortController;allowBlocked:boolean};
function message(problem:unknown):string{
  const code=problem instanceof ApiError?problem.code:'UNKNOWN';return ({NOT_FOUND:'原记录尚未找到；原请求保留，没有换键或自动发送。',CONFLICT:'原来源、配置或双版本已有变化，原请求保留。',SNAPSHOT_STALE:'原快照已变化，不能用新基线替换这份原请求。',WRITE_VERSION_CONFLICT:'原写版本已变化，原请求保持不变。',BAD_RESPONSE:'返回内容未对应完整原请求，结果尚未确认。',INPUT_LIMIT:'完整原请求超过预算，没有裁剪。',INVALID_REQUEST:'原请求或恢复文件不符合完整协议。',FORBIDDEN:'当前连接无法完成这项操作，原请求保留。',SOURCE_POLICY_MISSING:'当前服务未装配此入口，原请求仍可导出。',NETWORK_FAILED:'连接中断，已发送结果不明；请查询原回执。',TIMEOUT:'响应超时，已发送结果不明；请查询原回执。'} as Record<string,string>)[code]??'本次操作未能确认，完整原请求保留；请先查询原回执。';
}
function launchQuoteAllowed(receipt:VoiceCastingReceipt):boolean{
  const plan=receipt.preparation,cost=plan.cost;return cost.status==='estimated'&&cost.verification!=='unverified'&&cost.currency===plan.budgetCap.currency&&cost.totalMicros!==null&&BigInt(cost.totalMicros)<=BigInt(plan.budgetCap.maximumMicros)&&BigInt(cost.totalMicros)<=BigInt(Number.MAX_SAFE_INTEGER)&&plan.context.pronunciation.conflicts.length===0;
}

/** Unkeyed owner: reads may be cancelled; submitted writes retain their original body and accept late receipts. */
export function useVoiceCastingWorkspace({client,identity,generation,projectId,active,blocked,onOpen,onCandidate}:Props){
  const scope:VoiceCastingScope|null=identity&&projectId?{tenantId:identity.tenantId,userId:identity.userId,projectId}:null;
  const key=JSON.stringify([generation,scope]),binding=useRef({key,client,scope,active,blocked,epoch:0});
  if(binding.current.key!==key||binding.current.client!==client)binding.current={key,client,scope,active,blocked,epoch:binding.current.epoch+1};else binding.current={...binding.current,scope,active,blocked};
  const epoch=binding.current.epoch,alive=useRef(false),op=useRef<Operation|null>(null),draftRef=useRef<Draft|null>(null),pendingRef=useRef<Retained|null>(null);
  const [draft,setDraft]=useState<Draft|null>(null),[pending,setPending]=useState<Retained|null>(null),[operation,setOperation]=useState<Operation|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState('');
  function retain(value:Retained|null){pendingRef.current=value;setPending(value);}
  function retainDraft(value:Draft|null){draftRef.current=value;setDraft(value);}
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;op.current?.controller.abort();};},[]);
  useEffect(()=>{if(op.current?.kind==='read'){op.current.controller.abort();op.current=null;setOperation(null);}setError('');setNotice('');},[epoch,active]);
  function begin(kind:Operation['kind'],allowBlocked=false){
    const now=binding.current;if(!alive.current||op.current||!now.active||!allowBlocked&&now.blocked||now.epoch!==epoch||now.client!==client)return null;
    const ticket={kind,epoch,client,controller:new AbortController(),allowBlocked};op.current=ticket;setOperation(ticket);setError('');setNotice('');return ticket;
  }
  function current(ticket:Operation){const now=binding.current;return alive.current&&op.current===ticket&&now.epoch===ticket.epoch&&now.client===ticket.client&&now.active&&(ticket.allowBlocked||!now.blocked)&&!ticket.controller.signal.aborted;}
  function finish(ticket:Operation){if(op.current===ticket){op.current=null;if(alive.current)setOperation(null);}}
  const draftBound=!!draft&&draft.epoch===epoch&&draft.client===client&&sameVoiceCastingScope(draft.value.scope,scope);
  const bound=!!pending&&pending.epoch===epoch&&pending.client===client&&sameVoiceCastingScope(pending.entry.source.scope,scope);
  const selection=useVoiceCastingSelectionWorkspace({client,identity,generation,projectId,active,blocked:blocked||!!operation,onOpen,onCandidate});

  async function checkSource(source:VoiceCastingSource,ticket:Operation,entry?:VoiceCastingPending){
    if(!ticket.client||!sameVoiceCastingScope(source.scope,binding.current.scope))throw new ApiError('CONFLICT');const owned=ticket.client,signal=ticket.controller.signal;
    const head=await owned.getWorkbenchState(source.scope.projectId,signal);if(!current(ticket))return false;
    if(!head.canWrite||head.schemaVersion!=='0.9.0-draft'||!head.actorId||head.projectId!==source.command.expectedProjectId||head.snapshotRevision!==source.command.expectedSnapshotRevision||head.writeVersion!==source.command.expectedWriteVersion)throw new ApiError('CONFLICT');
    const context=await owned.readVoiceAuditionContext(source.scope.projectId,source.command,signal);if(!current(ticket))return false;
    if(await screenplayPreparationHash(context)!==await screenplayPreparationHash(source.context))throw new ApiError('CONFLICT');if(!current(ticket))return false;
    if(entry){const catalog=await owned.readVoiceCastingCatalog(source.scope.projectId,source.scope.tenantId,source.scope.userId,signal);if(!current(ticket))return false;if(!catalog.preparationsEnabled||head.actorId!==entry.choice.catalog.authorId||!sameVoiceCastingProfile(entry.choice,catalog))throw new ApiError('CONFLICT');}
    return current(ticket);
  }
  async function offer(input:VoiceCastingSourceOffer){
    if(!scope||!client||draftRef.current||pendingRef.current)return;const ticket=begin('read');if(!ticket)return;
    try{const value=captureVoiceCastingSource({scope,...input});if(await checkSource(value,ticket)&&!draftRef.current&&!pendingRef.current){retainDraft({value,epoch,client});onOpen();setNotice('已保留完整原声音来源。请明确选择实际配置并填写准备请求。');}}
    catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}
  }
  async function freeze(entry:VoiceCastingPending,isEditorCurrent:()=>boolean){
    const original=draftRef.current;if(!original||!draftBound||pendingRef.current||!isEditorCurrent())return;const ticket=begin('read');if(!ticket)return;
    try{const captured=await captureVoiceCastingPending(entry);if(!current(ticket)||!isEditorCurrent())return;if(await screenplayPreparationHash(captured.source)!==await screenplayPreparationHash(original.value))throw new ApiError('CONFLICT');
      if(await checkSource(captured.source,ticket,captured)&&isEditorCurrent()&&draftRef.current===original&&!pendingRef.current){retain({entry:captured,epoch,client,sent:false,sourceConfirmed:true,preparation:null,launch:null});retainDraft(null);setNotice('完整原请求已固定，尚未保存准备单或启动。');}}
    catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}
  }
  async function restoreDraft(){
    const original=draftRef.current;if(!original||!scope||!client||!sameVoiceCastingScope(original.value.scope,scope))return;const ticket=begin('read');if(!ticket)return;
    try{if(await checkSource(original.value,ticket)&&draftRef.current===original){retainDraft({...original,client,epoch});setNotice('原来源仍对应原双版本，已恢复本窗口草稿。');}}
    catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}
  }
  async function restore(){
    const original=pendingRef.current;if(!original||!client||!scope||!sameVoiceCastingScope(original.entry.source.scope,scope))return;const ticket=begin('read',true);if(!ticket)return;
    const entry=original.entry,owner=entry.source.scope;
    try{
      // Receipt lookup precedes fresh-head/configuration reads: completed originals survive later configuration changes.
      if(entry.launch){
        try{const value=await client.readVoiceCastingLaunch(owner.projectId,entry.command.preparationId,owner.tenantId,owner.userId,ticket.controller.signal),receipt=await captureVoiceCastingLaunchReceipt(value,entry);if(current(ticket)&&pendingRef.current?.entry===entry){retain({...original,epoch,client,launch:receipt});setNotice('已读取实际原启动回执；只确认历史排队与额度预留，当前音频未加载。');}return;}
        catch(problem){if(!current(ticket))return;if(!(problem instanceof ApiError)||problem.code!=='NOT_FOUND')throw problem;}
      }
      try{const value=await client.readVoiceCastingPreparation(owner.projectId,entry.command.preparationId,owner.tenantId,owner.userId,ticket.controller.signal),receipt=await captureVoiceCastingPreparationReceipt(value,entry);if(!current(ticket))return;
        if(entry.launch&&receipt.recordDigest!==entry.launch.command.expectedRecordDigest)throw new ApiError('BAD_RESPONSE');
        if(pendingRef.current?.entry===entry){retain({...original,epoch,client,preparation:receipt});setNotice(entry.launch?'原启动尚未找到；实际原准备单已读取，没有自动启动。':'实际原准备单已读取，没有自动启动。');}return;}
      catch(problem){if(!current(ticket))return;if(!(problem instanceof ApiError)||problem.code!=='NOT_FOUND'||entry.launch)throw problem;}
      if(await checkSource(entry.source,ticket,entry)&&pendingRef.current?.entry===entry){retain({...original,epoch,client,sourceConfirmed:true});setNotice('原准备单尚未找到，原来源与所选配置仍对应；可明确按原请求保存。');}
    }catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}
  }
  async function send(){
    const original=pendingRef.current;if(!original||!bound||!client||original.launch||!original.entry.launch&&(!original.sourceConfirmed||original.preparation)||original.entry.launch&&!original.preparation)return;
    const ticket=begin('write');if(!ticket)return;const entry=original.entry,owner=entry.source.scope;retain({...original,sent:true});
    try{
      // No navigation signal: leaving a pane cannot cancel a possibly committed write or lose its late acknowledgement.
      if(entry.launch){const value=await client.launchVoiceCasting(owner.projectId,entry.launch.command,owner.tenantId,owner.userId),receipt=await captureVoiceCastingLaunchReceipt(value,entry);if(alive.current&&pendingRef.current?.entry===entry)retain({...pendingRef.current,launch:receipt});}
      else{const value=await client.prepareVoiceCasting(owner.projectId,entry.command,owner.tenantId,owner.userId),receipt=await captureVoiceCastingPreparationReceipt(value,entry);if(alive.current&&pendingRef.current?.entry===entry)retain({...pendingRef.current,preparation:receipt});}
      if(current(ticket))setNotice(entry.launch?'已取得原启动回执：历史排队与额度预留已确认，尚无音频。':'已取得实际原准备单保存回执，尚未启动。');
    }catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}
  }
  async function freezeLaunch(){
    const original=pendingRef.current;if(!original||!bound||!original.preparation||original.entry.launch||!launchQuoteAllowed(original.preparation))return;const ticket=begin('local');if(!ticket)return;
    try{const receipt=original.preparation,entry=await captureVoiceCastingPending({...original.entry,launch:{command:{launchId:newAnchorId(),preparationId:original.entry.command.preparationId,expectedRecordDigest:receipt.recordDigest,expectedPreparationDigest:receipt.preparation.digest},preparation:receipt}});if(current(ticket)&&pendingRef.current===original){retain({...original,entry,sent:false});setNotice('原启动键与正文已固定，尚未发送启动。');}}
    catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}
  }
  async function open(file:File){
    if(pendingRef.current||draftRef.current)return;const ticket=begin('local',true);if(!ticket)return;
    try{if(file.size>VOICE_CASTING_PENDING_FILE_BYTES)throw new ApiError('INPUT_LIMIT');const entry=await readVoiceCastingPending(new Uint8Array(await file.arrayBuffer()));if(current(ticket)&&!pendingRef.current&&!draftRef.current){retain({entry,client:null,epoch:null,sent:true,sourceConfirmed:false,preparation:null,launch:null});setNotice('已读入原意图；文件内回执副本不是实际保存证明，请查询服务端原回执。');}}
    catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}
  }
  async function download(){const original=pendingRef.current;if(!original||!sameVoiceCastingScope(original.entry.source.scope,binding.current.scope))return;const ticket=begin('local',true);if(!ticket)return;try{await exportVoiceCastingPending(original.entry,()=>current(ticket)&&pendingRef.current===original&&sameVoiceCastingScope(original.entry.source.scope,binding.current.scope));}catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}}
  function clear(){if(op.current)return;retain(null);retainDraft(null);setError('');setNotice('已明确移出本窗口记录；服务端原准备、排队与额度预留不会撤销。');}
  const detached=!!pending&&!bound||!!draft&&!draftBound,owned=!!scope&&(pending?sameVoiceCastingScope(pending.entry.source.scope,scope):draft?sameVoiceCastingScope(draft.value.scope,scope):false);
  const pane=<section className="anchor-native-workspace voice-casting-workspace" style={{display:active?'block':'none'}} aria-label="声音试镜原请求工作区">
    <header><span>VOICE / CASTING INTENT</span><h2>固定原声源，再明确保存与启动</h2><p>完整台词、声音指令、配置和预算分别保留；原请求不会因项目切换或结果不明而换键。</p></header>
    {!draft&&!pending&&<><p>从正式锚点目录读取声音试音上下文，再明确交给本工作区。</p><label>恢复完整原请求<input type="file" accept="application/json,.json" disabled={!!operation} onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void open(file);}}/></label>{client&&scope&&<VoiceCastingCatalogPane key={epoch} client={client} tenantId={scope.tenantId} userId={scope.userId} projectId={scope.projectId} active={active} blocked={blocked||!!operation}/>}</>}
    {detached&&<aside><p>本窗口保留另一连接或基线下的完整原记录。请回到原身份和项目，再明确恢复。</p><button type="button" disabled={!owned||!client||!!operation} onClick={()=>{void (pending?restore():restoreDraft());}}>查询原回执／恢复原来源</button></aside>}
    {draft&&<VoiceCastingEditor client={draft.client} source={draft.value} active={active&&draftBound} blocked={blocked} onFreeze={freeze}/>}
    {pending&&bound&&<article><h3>{pending.entry.launch?'原启动请求已固定':'原准备请求已固定'}</h3><p>准备 ID <code>{pending.entry.command.preparationId}</code> · {pending.entry.command.candidateIds.length} 个候选 · {pending.sent?'可能已经发送；请以实际原回执为准。':'本步骤尚未发送。'}</p><p>原快照／写版本 {pending.entry.source.command.expectedSnapshotRevision}/{pending.entry.source.command.expectedWriteVersion}。原始台词未改写。</p>
      <button type="button" disabled={!!operation} onClick={()=>{void restore();}}>只读查询原回执／恢复原来源</button>
      {!pending.preparation&&!pending.entry.launch&&<button type="button" disabled={blocked||!!operation||!pending.sourceConfirmed} onClick={()=>{void send();}}>明确按完整原请求保存准备单</button>}
      {pending.preparation&&<><h4>实际原准备单已保存</h4><p>历史报价：{pending.preparation.preparation.cost.totalMicros??'未知'} 微单位 / {pending.preparation.preparation.cost.currency??'币种未知'}。尚未产生实际费用结算。</p><details><summary>完整实际准备单、报价与阻断声明</summary><pre>{JSON.stringify(pending.preparation,null,2)}</pre></details>{!pending.entry.launch&&<button type="button" disabled={blocked||!!operation||!launchQuoteAllowed(pending.preparation)} onClick={()=>{void freezeLaunch();}}>仅固定原启动请求，尚不发送</button>}</>}
      {pending.entry.launch&&!pending.launch&&<button type="button" disabled={blocked||!!operation||!pending.preparation} onClick={()=>{void send();}}>明确按原键启动排队与额度预留</button>}
      {pending.launch&&<><h4>实际原启动回执已读取</h4><p>确认历史任务入队和额度 held 预留。当前执行状态、实际费用、音频归档与试听尚未加载。</p><details><summary>完整实际原启动回执</summary><pre>{JSON.stringify(pending.launch,null,2)}</pre></details></>}
      <details><summary>完整冻结原意图（含来源和本地回执副本）</summary><pre>{JSON.stringify(pending.entry,null,2)}</pre></details>
    </article>}
    {client&&pending&&bound&&(pending.preparation||pending.launch)&&<VoiceCastingProgressPane client={client} entry={pending.entry} active={active&&bound} selectionBlocked={blocked||!!operation||selection.occupied} onSelectionOffer={value=>{if(binding.current.client===client&&binding.current.epoch===epoch&&binding.current.active&&!binding.current.blocked)void selection.offer(value);}}/>}
    {selection.pane}
    {(draft||pending)&&<div className="appearance-timeline-actions">{pending&&<button type="button" disabled={!!operation||!owned} onClick={()=>{void download();}}>导出完整原请求</button>}<button type="button" disabled={!!operation} onClick={clear}>明确移出本窗口记录</button></div>}
    {operation&&<p role="status">{operation.kind==='write'?'正在确认原写入回执；离开不会撤销已发送操作。':'正在读取或固定完整原记录…'}</p>}{error&&<p role="alert" className="anchor-native-error">{error}</p>}{notice&&<p role="status">{notice}</p>}
    <p className="anchor-native-note">记录保留在本窗口内存；冻结后可主动导出。文件含完整原文与授权声明，请妥善保管。授权声明不代表法务签核；实际执行与正式采用各以对应回执为准。</p>
  </section>;
  return {pane,offer,occupied:!!draft||!!pending||!!operation||selection.occupied};
}
