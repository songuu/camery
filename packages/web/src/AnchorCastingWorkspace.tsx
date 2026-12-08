import {useEffect,useRef,useState} from 'react';
import type {AnchorCastingReceipt} from '@camery/ir/anchor-casting';
import type {AnchorCastingLaunchReceipt} from '@camery/ir/anchor-casting-launch';
import {ApiClient,ApiError,type Identity} from './api.js';
import {AnchorCastingEditor} from './AnchorCastingEditor.js';
import {AnchorCastingProgressPane} from './AnchorCastingProgressPane.js';
import {formatCastingAmount,castingBlockerLabels} from './AnchorCastingCatalogPane.js';
import {captureCastingPending,captureCastingReceipt,exportCastingPending,sameCastingScope,type CastingPending,type CastingPendingScope} from './anchor-casting-pending.js';
import {CASTING_LAUNCH_PENDING_FILE_BYTES,captureCastingLaunchPending,captureCastingLaunchReceipt,castingLaunchReady,readCastingRecovery,exportCastingLaunchPending,type CastingLaunchPending} from './anchor-casting-launch-pending.js';
import {newAnchorId} from './anchor-library-file.js';
import {useAnchorCastingSelectionWorkspace} from './AnchorCastingSelectionWorkspace.js';
import type {AnchorCandidateNavigation} from './anchor-native-pending.js';

interface Props{client:ApiClient|null;identity:Identity|null;generation:number;projectId:string;active:boolean;blocked:boolean;onOpen:()=>void;onCandidate:(value:Omit<AnchorCandidateNavigation,'sequence'>)=>void}
type Retained={entry:CastingPending;client:ApiClient|null;epoch:number|null;sent:boolean;launch?:{intent:CastingLaunchPending;sent:boolean}};
type Operation={id:number;kind:'save'|'read'|'restore'|'file'|'launch_freeze'|'launch_read'|'launch';connectionEpoch:number;activityEpoch:number;client:ApiClient|null;controller:AbortController};
function message(error:unknown):string{const code=error instanceof ApiError?error.code:'UNKNOWN';return ({NOT_FOUND:'尚未查到原准备记录；原命令保留，不能据此认定此前请求未发生。',BAD_RESPONSE:'回执与完整原命令不匹配，保存结果尚未确认。',HASH_FAILED:'回执摘要未能确认，保留完整原命令。',FORBIDDEN:'当前身份不能完成此操作，请保留原命令。',UNAUTHENTICATED:'连接已失效，回到原身份后恢复。',CONFLICT:'来源、配置或原命令有冲突；没有更换 ID、来源或种子。',SNAPSHOT_STALE:'新保存所用快照已变化；如可能已发送，先读原记录。',WRITE_VERSION_CONFLICT:'新保存所用写版本已变化，原命令保留。',SOURCE_POLICY_MISSING:'宿主未开放新准备，或所选配置已改变／不支持。原已存记录仍应按原 ID 读取。',INVALID_REQUEST:'内容或恢复文件不符合协议，未替换已有原命令。',INPUT_LIMIT:'完整内容超过预算，没有截断保存。',NETWORK_FAILED:'连接中断，保存结果尚未确认。',TIMEOUT:'响应超时，保存结果尚未确认。',CANCELLED:'读取已取消；这不会撤销已经发送的保存。',STORAGE_FAILED:'服务未能确认完整结果；原命令保留。'} as Record<string,string>)[code]??'本次操作未能确认，保留完整原命令。';}
function launchMessage(error:unknown):string{const code=error instanceof ApiError?error.code:'UNKNOWN';return ({NOT_FOUND:'尚未查到原启动；这不证明此前请求没有发生。',BAD_RESPONSE:'启动回执与完整原请求不匹配。',CONFLICT:'原启动、来源或预算存在冲突；没有更换原命令。',SOURCE_POLICY_MISSING:'新启动未开放，或原费用／能力尚不具备入队条件；原受理记录仍按原键读取。',SNAPSHOT_STALE:'新启动所用原快照已变化，原请求仍保留。',WRITE_VERSION_CONFLICT:'新启动所用原写版本已变化，原请求仍保留。',NETWORK_FAILED:'连接中断，原启动结果尚未确认。',TIMEOUT:'响应超时，原启动结果尚未确认。',CANCELLED:'读取已取消；已发送的原启动没有被撤销。'} as Record<string,string>)[code]??message(error);}
function Receipt({value}:{value:AnchorCastingReceipt}){
  const p=value.preparation,cost=p.cost;
  return <section className="anchor-casting-receipt"><h3>原准备单已保存</h3><p>保存于 {value.createdAt}。此回执只证明准备单已存；入队、预算和媒体状态需分别读取。</p><p>准备 ID <code>{p.preparationId}</code> · 来源快照 {p.source.snapshotRevision} / 写版本 {p.source.writeVersion}</p><p>固定根 <code>{p.source.root.id} / v{p.source.root.version}</code>{p.source.rootLock&&<> · 根图锁 <code>{p.source.rootLock.id} / v{p.source.rootLock.version}</code></>}</p>
    {p.source.appearance&&<section aria-label="原正式造型图像来源"><h4>{p.source.appearance.character.label} · {p.source.appearance.label} / v{p.source.appearance.version}</h4><p>原正式造型适用 {p.source.appearance.sceneIds.length} 场；原角色版本 v{p.source.appearance.character.version}，身份使用所选已锁定角色根图。</p><details><summary>完整原造型描述与适用场景</summary><p>{p.source.appearance.description}</p><ol>{p.source.appearance.sceneIds.map(id=><li key={id}><code>{id}</code></li>)}</ol></details></section>}
    <p>本轮声明估算：{cost.status==='estimated'&&cost.totalMicros!==null&&cost.currency?formatCastingAmount(cost.totalMicros,cost.currency):'未知'}；预算帽：{formatCastingAmount(p.budgetCap.maximumMicros,p.budgetCap.currency)}。</p>
    {p.blockers.length>0&&<p>执行前待处理：{p.blockers.map(code=>castingBlockerLabels[code]??code).join('、')}。</p>}<ol>{p.candidates.map(candidate=><li key={candidate.id}>候选 {candidate.index+1} · 种子 {candidate.seed} · <code>{candidate.id}</code></li>)}</ol>
    {p.references.length>0&&<p>原参考图计划：{p.references.map(ref=>`${ref.slot} → ${ref.asset.assetId} / v${ref.asset.assetVersion}`).join('；')}。当前传输状态不包含在这份保存回执中。</p>}<details><summary>原准备提示词与固定摘要</summary><pre>{p.prompt.text}</pre><p>准备 digest：<code>{p.digest}</code></p><p>记录 digest：<code>{value.recordDigest}</code></p></details>
  </section>;
}

/** Never keyed by project or identity: a possibly-sent original survives disconnects and scope changes. */
export function AnchorCastingWorkspace({client,identity,generation,projectId,active,blocked,onOpen,onCandidate}:Props){
  const scope:CastingPendingScope|null=identity&&projectId?{tenantId:identity.tenantId,userId:identity.userId,projectId}:null;
  const connectionKey=JSON.stringify([generation,scope]),binding=useRef({key:connectionKey,client,epoch:0,active,blocked,activity:0});
  if(binding.current.key!==connectionKey||binding.current.client!==client)binding.current={key:connectionKey,client,epoch:binding.current.epoch+1,active,blocked,activity:binding.current.activity+1};
  else if(binding.current.active!==active||binding.current.blocked!==blocked)binding.current={...binding.current,active,blocked,activity:binding.current.activity+1};
  const epoch=binding.current.epoch,activity=binding.current.activity;
  const [retained,setRetained]=useState<Retained|null>(null),retainedRef=useRef<Retained|null>(null),[receipt,setReceipt]=useState<{entry:CastingPending;value:AnchorCastingReceipt}|null>(null);
  const [launchReceipt,setLaunchReceipt]=useState<{entry:CastingPending;intent:CastingLaunchPending;value:AnchorCastingLaunchReceipt}|null>(null);
  const [operation,setOperation]=useState<Operation|null>(null),operationRef=useRef<Operation|null>(null),serial=useRef(0),alive=useRef(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const selection=useAnchorCastingSelectionWorkspace({client,identity,generation,projectId,active,blocked:blocked||!!operation,onOpen,onCandidate});
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;operationRef.current?.controller.abort();};},[]);
  useEffect(()=>{const current=operationRef.current;if(current&&current.kind!=='save'&&current.kind!=='launch'&&current.kind!=='file'){current.controller.abort();operationRef.current=null;setOperation(null);}setError('');setNotice('');},[epoch,activity]);
  function start(kind:Operation['kind']):Operation|null{if(operationRef.current||kind!=='file'&&(!binding.current.active||binding.current.epoch!==epoch||binding.current.activity!==activity||binding.current.client!==client))return null;const ticket={id:++serial.current,kind,connectionEpoch:epoch,activityEpoch:activity,client,controller:new AbortController()};operationRef.current=ticket;setOperation(ticket);setError('');setNotice('');return ticket;}
  function current(ticket:Operation):boolean{return alive.current&&operationRef.current===ticket&&binding.current.epoch===ticket.connectionEpoch&&binding.current.activity===ticket.activityEpoch&&binding.current.client===ticket.client&&binding.current.active&&!ticket.controller.signal.aborted;}
  function finish(ticket:Operation){if(operationRef.current===ticket){operationRef.current=null;if(alive.current)setOperation(null);}}
  function keep(value:Retained|null){retainedRef.current=value;setRetained(value);setReceipt(null);setLaunchReceipt(null);setError('');setNotice('');}
  const owner=retained?sameCastingScope(retained.entry.scope,scope):false,bound=!!retained&&owner&&retained.client===client&&retained.epoch===epoch;
  const knownLaunch=launchReceipt&&retained?.launch&&launchReceipt.entry===retained.entry&&launchReceipt.intent===retained.launch.intent?launchReceipt.value:null;
  function freeze(entry:CastingPending){if(!client||!scope||!binding.current.active||binding.current.blocked||retainedRef.current||operationRef.current||binding.current.epoch!==epoch||binding.current.client!==client||!sameCastingScope(entry.scope,scope))return;keep({entry:captureCastingPending(entry),client,epoch,sent:false});}
  async function send(){
    const original=retainedRef.current;if(!original||original.launch||!client||!scope||!active||blocked||original.client!==client||original.epoch!==epoch||!sameCastingScope(original.entry.scope,scope))return;
    const ticket=start('save');if(!ticket)return;const entry=original.entry;retainedRef.current={...original,sent:true};setRetained(retainedRef.current);
    try{
      // The original call is not aborted on navigation. Its actual ACK can only attach to this exact retained entry.
      const raw=await client.prepareAnchorCasting(entry.scope.projectId,entry.command,entry.scope.tenantId,entry.scope.userId);
      const value=await captureCastingReceipt(raw,entry);
      if(alive.current&&retainedRef.current?.entry===entry&&operationRef.current===ticket)setReceipt({entry,value});
    }catch(problem){if(current(ticket)&&retainedRef.current?.entry===entry)setError(message(problem));}
    finally{finish(ticket);}
  }
  async function readOriginal(){
    const original=retainedRef.current;if(!original||!client||!scope||!active||original.client!==client||original.epoch!==epoch||!sameCastingScope(original.entry.scope,scope))return;
    const ticket=start('read');if(!ticket)return;const entry=original.entry;
    try{const raw=await client.readAnchorCastingPreparation(entry.scope.projectId,entry.command.preparationId,entry.scope.tenantId,entry.scope.userId,ticket.controller.signal),value=await captureCastingReceipt(raw,entry);if(original.launch&&(value.recordDigest!==original.launch.intent.saved.recordDigest||value.preparation.digest!==original.launch.intent.saved.preparation.digest))throw new ApiError('BAD_RESPONSE');if(current(ticket)&&retainedRef.current?.entry===entry)setReceipt({entry,value});}
    catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}
  }
  async function restore(){
    const original=retainedRef.current;if(!original||!client||!scope||!active||!sameCastingScope(original.entry.scope,scope))return;const ticket=start('restore');if(!ticket)return;
    try{
      const head=await client.getWorkbenchState(scope.projectId,ticket.controller.signal);if(!current(ticket))return;
      const catalog=await client.readAnchorCastingCatalog(scope.projectId,scope.tenantId,scope.userId,ticket.controller.signal);if(!current(ticket)||retainedRef.current?.entry!==original.entry)return;
      const base=original.entry.baseline;
      if(head.projectId!==base.nativeProjectId||head.actorId!==base.authorId||catalog.nativeTenantId!==base.nativeTenantId||catalog.nativeProjectId!==base.nativeProjectId||catalog.authorId!==base.authorId)throw new ApiError('BAD_RESPONSE');
      // Only bind the connection. Original CAS, configuration pin, IDs and seeds are intentionally not refreshed.
      retainedRef.current={...original,client,epoch};setRetained(retainedRef.current);setNotice('已恢复到当前原归属连接；原快照、配置和全部命令字段未更新。请先读取原记录。');
    }catch(problem){if(current(ticket))setError(message(problem));}finally{finish(ticket);}
  }
  async function open(file:File){
    if(retainedRef.current||operationRef.current)return;const ticket=start('file');if(!ticket)return;
    try{if(file.size>CASTING_LAUNCH_PENDING_FILE_BYTES)throw new ApiError('INPUT_LIMIT');const {entry,launch}=await readCastingRecovery(new Uint8Array(await file.arrayBuffer()));if(alive.current&&operationRef.current===ticket&&!retainedRef.current){keep({entry,client:null,epoch:null,sent:true,...(launch?{launch:{intent:launch,sent:true}}:{})});setNotice('完整原命令已读入，尚未绑定当前连接或确认服务端状态。回到原身份和项目后明确恢复，先读取原准备及原启动。');}}
    catch(problem){if(alive.current&&operationRef.current===ticket)setError(message(problem));}finally{finish(ticket);}
  }
  async function download(){const original=retainedRef.current;if(!original)return;try{if(original.launch)await exportCastingLaunchPending(original.launch.intent);else exportCastingPending(original.entry);if(alive.current&&retainedRef.current?.entry===original.entry&&retainedRef.current.launch?.intent===original.launch?.intent)setNotice('已请求导出完整原命令；如有原启动也一并保留，请自行保管文件。');}catch(problem){if(alive.current&&retainedRef.current?.entry===original.entry)setError(message(problem));}}
  async function acceptLaunch(raw:unknown,original:Retained,saved:AnchorCastingReceipt,ticket:Operation){
    const value=await captureCastingLaunchReceipt(raw,original.entry,saved,original.launch?.intent.command),intent=original.launch?.intent??await captureCastingLaunchPending({schema:'camery.anchor-casting-launch-pending/local-v1',preparation:original.entry,saved,command:value.command});
    const latest=retainedRef.current;if(!current(ticket)||latest?.entry!==original.entry||latest.launch?.intent!==original.launch?.intent)return;
    retainedRef.current={...latest,launch:{intent,sent:true}};setRetained(retainedRef.current);setLaunchReceipt({entry:original.entry,intent,value});return value;
  }
  async function readLaunchOriginal(){
    const original=retainedRef.current;if(!original||!client||!scope||!active||original.client!==client||original.epoch!==epoch||!sameCastingScope(original.entry.scope,scope)||receipt?.entry!==original.entry)return;
    const ticket=start('launch_read');if(!ticket)return;
    try{const raw=await client.readAnchorCastingLaunch(scope.projectId,original.entry.command.preparationId,scope.tenantId,scope.userId,ticket.controller.signal);await acceptLaunch(raw,original,receipt.value,ticket);}
    catch(problem){if(current(ticket))setError(launchMessage(problem)+' 原启动命令未更换。');}finally{finish(ticket);}
  }
  async function freezeLaunch(){
    const original=retainedRef.current;if(!original||original.launch||!client||!scope||!active||blocked||original.client!==client||original.epoch!==epoch||!sameCastingScope(original.entry.scope,scope)||receipt?.entry!==original.entry)return;
    const ticket=start('launch_freeze');if(!ticket)return;const saved=receipt.value;
    try{
      // Recover a server original before consulting current source or the flag for a new launch.
      try{const raw=await client.readAnchorCastingLaunch(scope.projectId,original.entry.command.preparationId,scope.tenantId,scope.userId,ticket.controller.signal);if(await acceptLaunch(raw,original,saved,ticket))setNotice('已取得服务端原启动并保留其完整原命令；没有创建另一轮。');return;}
      catch(problem){if(!(problem instanceof ApiError)||problem.code!=='NOT_FOUND')throw problem;}
      if(!current(ticket)||!castingLaunchReady(saved))throw new ApiError('SOURCE_POLICY_MISSING');
      const catalog=await client.readAnchorCastingCatalog(scope.projectId,scope.tenantId,scope.userId,ticket.controller.signal);if(!current(ticket))return;
      const head=await client.getWorkbenchState(scope.projectId,ticket.controller.signal);if(!current(ticket))return;const p=saved.preparation;
      if(!catalog.launchesEnabled)throw new ApiError('SOURCE_POLICY_MISSING');
      if(catalog.authorId!==p.authorId||catalog.nativeTenantId!==p.source.nativeTenantId||catalog.nativeProjectId!==p.source.projectId||head.projectId!==p.source.projectId||head.actorId!==p.authorId||head.snapshotRevision!==p.source.snapshotRevision||head.writeVersion!==p.source.writeVersion)throw new ApiError('CONFLICT');
      const intent=await captureCastingLaunchPending({schema:'camery.anchor-casting-launch-pending/local-v1',preparation:original.entry,saved,command:{launchId:newAnchorId(),preparationId:p.preparationId,expectedRecordDigest:saved.recordDigest,expectedPreparationDigest:p.digest}}),latest=retainedRef.current;
      if(!current(ticket)||latest?.entry!==original.entry||latest.launch)return;retainedRef.current={...latest,launch:{intent,sent:false}};setRetained(retainedRef.current);setNotice('原启动请求已冻结，尚未发送；下一步明确预占预算并入队。');
    }catch(problem){if(current(ticket))setError(launchMessage(problem)+' 未创建替代候选或更新原来源。');}finally{finish(ticket);}
  }
  async function sendLaunch(){
    const original=retainedRef.current;if(!original?.launch||!client||!scope||!active||blocked||original.client!==client||original.epoch!==epoch||!sameCastingScope(original.entry.scope,scope)||receipt?.entry!==original.entry)return;
    const intent=original.launch.intent,saved=receipt.value;if(saved.recordDigest!==intent.saved.recordDigest||saved.preparation.digest!==intent.saved.preparation.digest){setError('原准备记录与保留的启动不一致；完整原启动仍保留。');return;}if(!castingLaunchReady(saved)){setError('原费用或能力尚不具备入队条件；完整原请求保留，没有发送启动。');return;}
    const ticket=start('launch');if(!ticket)return;
    // Preserve the complete original and mark possibly sent synchronously, before entering the POST path.
    retainedRef.current={...original,launch:{intent,sent:true}};setRetained(retainedRef.current);
    try{
      const raw=await client.launchAnchorCasting(scope.projectId,intent.command,scope.tenantId,scope.userId),value=await captureCastingLaunchReceipt(raw,original.entry,saved,intent.command);
      if(alive.current&&operationRef.current===ticket&&retainedRef.current?.entry===original.entry&&retainedRef.current.launch?.intent===intent)setLaunchReceipt({entry:original.entry,intent,value});
    }catch(problem){if(current(ticket))setError(launchMessage(problem)+' 启动结果尚未确认；请先读取原启动，重试仍使用同一完整命令。');}finally{finish(ticket);}
  }
  function clear(){const original=retainedRef.current;if(!original||operationRef.current||binding.current.epoch!==epoch||binding.current.client!==client||!sameCastingScope(original.entry.scope,scope))return;keep(null);setNotice('已明确移出本地记录；没有撤销可能已保存的准备、启动、预算或任务。保管的原文件仍可恢复。');}
  return <>
    {retained&&(!active||!bound)&&<section className="anchor-native-recovery" aria-label="试镜原命令恢复"><h2>保留了一轮试镜原请求</h2><p>归属：{retained.entry.scope.tenantId} / {retained.entry.scope.userId} / {retained.entry.scope.projectId}；准备 ID <code>{retained.entry.command.preparationId}</code>{retained.launch&&<>；原启动 <code>{retained.launch.intent.command.launchId}</code></>}。</p><button type="button" onClick={()=>{void download();}}>导出完整原请求</button><button type="button" onClick={onOpen}>打开试镜准备</button>{owner&&client&&active&&<button type="button" disabled={!!operation} onClick={()=>{void restore();}}>明确恢复到当前原归属连接</button>}<p>回到原身份和项目后恢复；没有自动换键、重算或提交。</p></section>}
    <section className="anchor-native-workspace anchor-casting-workspace" style={{display:active?'block':'none'}} aria-label="试镜准备单"><header><span>CASTING / FROZEN PREPARATION</span><h2>把试镜这一轮先定下来</h2><p>从正式来源准备候选清单，核对后明确保存；生成任务随后另行启动。</p></header>
      <label>读取试镜原命令文件<input type="file" accept=".json,application/json" disabled={!!retained||!!operation||!active} onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void open(file);}}/></label>
      {retained?bound?<aside className="anchor-native-stage"><h3>{retained.sent?'原命令保留，保存状态见实际回执':'已冻结，尚未由本窗口发送'}</h3><p>准备 <code>{retained.entry.command.preparationId}</code> · {retained.entry.command.candidateIds.length} 个固定候选 · 模式 {retained.entry.command.mode.id} / {retained.entry.command.mode.version}</p><p>目标 <code>{retained.entry.command.target.id} / v{retained.entry.command.target.version}</code> · 原快照 {retained.entry.baseline.snapshotRevision} / 写版本 {retained.entry.baseline.writeVersion}</p><ol>{retained.entry.command.candidateIds.map((id,index)=><li key={id}>候选 {index+1} · 种子 {retained.entry.command.seeds[index]} · <code>{id}</code></li>)}</ol>
        <button type="button" onClick={()=>{void download();}}>{retained.launch?'导出完整准备与原启动':'导出完整原命令'}</button>{bound?<><button type="button" disabled={!!operation} onClick={()=>{void readOriginal();}}>读取原已存准备单</button><button type="button" disabled={!!operation||blocked||!!retained.launch||receipt?.entry===retained.entry} onClick={()=>{void send();}}>{retained.sent?'按完整原命令重试保存':'明确保存这份准备单'}</button></>:owner&&client&&<button type="button" disabled={!!operation} onClick={()=>{void restore();}}>明确恢复到当前原归属连接</button>}
        <p className="anchor-native-note">移出本地记录不会撤销可能已保存的准备、启动、预算或任务；结果不明时先导出，保管完整原文件后可恢复。</p><button type="button" disabled={!!operation} onClick={clear}>{retained.sent||retained.launch?'明确移出本地待确认':'清除本地未发送预览'}</button><details><summary>完整原命令与保留来源理由</summary><pre>{JSON.stringify(retained.entry.command,null,2)}</pre></details>
      </aside>:<p>已有原归属的完整命令保留。请先使用上方恢复区回到原归属连接，不创建另一份准备替代它。</p>:client&&scope?<AnchorCastingEditor key={epoch} client={client} scope={scope} active={active} blocked={blocked||!!operation} onFreeze={freeze}/>:<p>连接工作区并选择项目后，可读取试镜模式和正式来源。</p>}
      {bound&&retained&&receipt?.entry===retained.entry&&<><Receipt value={receipt.value}/><section className="anchor-native-stage" aria-label="试镜原启动"><h3>明确启动这一轮</h3><p>启动会预占这份准备单的声明预算并记录原任务；专用 worker 随后执行，入队不表示图片已经生成。</p>
        <button type="button" disabled={!!operation} onClick={()=>{void readLaunchOriginal();}}>读取服务端原启动</button>
        {retained.launch?<><p>原启动 <code>{retained.launch.intent.command.launchId}</code> · {retained.launch.sent?'可能已发送或已读取原受理；以实际回执为准':'已冻结，尚未由本窗口发送'}。</p><button type="button" onClick={()=>{void download();}}>导出完整准备与原启动</button><button type="button" disabled={!!operation||blocked||!!knownLaunch} onClick={()=>{void sendLaunch();}}>{retained.launch.sent?'按完整原命令重试入队':'明确预占预算并入队'}</button><details><summary>完整原启动命令</summary><pre>{JSON.stringify(retained.launch.intent.command,null,2)}</pre></details></>:<><button type="button" disabled={!!operation||blocked||!castingLaunchReady(receipt.value)} onClick={()=>{void freezeLaunch();}}>冻结原启动请求</button>{!castingLaunchReady(receipt.value)&&<p>费用或能力仍有入队阻塞；保留原准备，当前不会创建启动请求。</p>}<p>冻结先查已有原启动；没有读到时，才核当前来源与开放状态并保留一份原命令。冻结本身不预占预算。</p></>}
        {knownLaunch&&<p className="anchor-native-note">原启动已受理于 {knownLaunch.createdAt}，当时预占 {formatCastingAmount(knownLaunch.budget.reservedMicros,knownLaunch.budget.currency)}。当前任务、预算与媒体状态仍需分别读取。</p>}
      </section></>}
      {operation&&<p role="status">{operation.kind==='save'?'正在确认原准备保存；离开页面不会撤销已经发送的保存。':operation.kind==='launch'?'正在确认原启动；完整原命令已保留，离开页面不会撤销已发送的入队。':'正在读取完整原记录或恢复连接…'}</p>}{error&&<p role="alert" className="anchor-native-error">{error}</p>}{notice&&<p role="status">{notice}</p>}
      {bound&&client&&retained&&receipt?.entry===retained.entry&&<AnchorCastingProgressPane client={client} entry={retained.entry} preparation={receipt.value} active={active} selectionBlocked={blocked||!!operation||selection.occupied} onSelect={input=>{void selection.offer(input);}} {...(retained.launch?{expectedCommand:retained.launch.intent.command}:{})}/>}
      <p className="anchor-native-note">原命令只留在本窗口内存，关闭前请主动导出。恢复文件不包含访问凭据，也不授予权限；准备单保存本身不证明已有候选图片。</p>
    </section>
    {selection.pane}
  </>;
}
