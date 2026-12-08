import {useEffect,useId,useRef,useState,type ReactNode} from 'react';
import {EditorialWaiverContextQuerySchema,EditorialWaiveCommandSchema,type EditorialWaiverContextQuery,type EditorialWaiverContext,type EditorialWaiveReceipt} from '@camery/ir/editorial-waiver';
import {ApiClient,ApiError} from './api.js';
import {exportEditorialWaiverPending,type EditorialWaiverPending} from './editorial-waiver-pending.js';
import './editorial-waiver-styles.css';

interface Props{
  client:ApiClient;generation:number;projectId:string;expectedTenantId:string;expectedUserId:string;active:boolean;
  selection:EditorialWaiverContextQuery|null;canRecord:boolean;blocked:boolean;
  onFailure:(problem:unknown)=>void;onPendingChange:(entry:EditorialWaiverPending|null)=>void;
  onLockChange:(locked:boolean)=>void;onRecorded:(receipt:EditorialWaiveReceipt)=>void;onStale:()=>void;
}
type Phase='confirm'|'sending'|'uncertain'|'rejected';
interface Ticket{epoch:number;controller:AbortController;selectionKey:string}
const staleCodes=['CONFLICT','SNAPSHOT_STALE','WRITE_VERSION_CONFLICT','SCHEMA_UPGRADE_REQUIRED','BAD_RESPONSE'];
const knownRejections=['INVALID_INPUT','INVALID_REQUEST','NOT_FOUND','INPUT_LIMIT','UNAUTHENTICATED','FORBIDDEN','CONFLICT','SNAPSHOT_STALE','WRITE_VERSION_CONFLICT','SCHEMA_UPGRADE_REQUIRED','SOURCE_POLICY_MISSING','PRINCIPAL_BINDING_MISSING'];
const reasons:Record<EditorialWaiverContext['reason'],string>={available:'服务端允许为此原问题保存保留理由。',writes_disabled:'宿主尚未开启人工理由保存；当前仅可阅读。',role_read_only:'当前身份没有保存此理由的权限。',writer_not_configured:'原仓库写入能力尚未接入；当前仅可阅读。',not_waivable:'原问题不可作此类人工保留记录。',source_changed:'原来源已变化；只能按历史上下文阅读。',closed_cycle:'该周期的保存窗口已关闭；不会重新打开或推进阶段。'};
function problemMessage(problem:unknown):string{
  const code=problem instanceof ApiError?problem.code:'UNKNOWN';
  return ({UNAUTHENTICATED:'会话已不可用；冻结的原命令仍保留供手动导出。',FORBIDDEN:'当前身份无此操作权限；原待处理命令不会丢失。',PRINCIPAL_BINDING_MISSING:'当前身份绑定不满足原操作要求。',CONFLICT:'原来源、周期或理由身份不再满足要求，请明确重读报告。',SNAPSHOT_STALE:'来源条件已变化，请明确重读报告。',WRITE_VERSION_CONFLICT:'原读取条件已变化，请明确重读报告。',SCHEMA_UPGRADE_REQUIRED:'原来源协议不再满足本次读取或保存要求。',SOURCE_POLICY_MISSING:'原来源尚未提供此保存能力。',NOT_FOUND:'所选原问题或原运行不存在。',INVALID_INPUT:'原命令未被接受，请保留原理由并核对上下文。',INVALID_REQUEST:'请填写有效的原理由和上下文。',INPUT_LIMIT:'原记录超出接口预算，没有以截断内容替代。',BAD_RESPONSE:'响应与原问题、身份或命令绑定不完整，不能确认保存结果。',NETWORK_FAILED:'连接中断，原理由是否保存尚未确认。',TIMEOUT:'响应超时，原理由是否保存尚未确认。',STORAGE_FAILED:'原仓库暂不可用，保存结果尚未确认。'} as Record<string,string>)[code]??'尚未取得可靠结果；请保留冻结的原命令。';
}
function Rows({rows}:{rows:ReadonlyArray<readonly [string,ReactNode]>}){
  return <dl className="editorial-waiver-metadata">{rows.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}
function targetLabel(target:EditorialWaiverContext['target']):string{return target.kind==='free'?'free / 文本规则原问题':`model / ${target.phase} / 批次 ${target.index}（0-based）`;}

export function EditorialWaiverPane(props:Props){
  const scope=useRef({client:props.client,generation:props.generation,projectId:props.projectId,tenantId:props.expectedTenantId,userId:props.expectedUserId,key:0});
  if(scope.current.client!==props.client||scope.current.generation!==props.generation||scope.current.projectId!==props.projectId||scope.current.tenantId!==props.expectedTenantId||scope.current.userId!==props.expectedUserId)scope.current={client:props.client,generation:props.generation,projectId:props.projectId,tenantId:props.expectedTenantId,userId:props.expectedUserId,key:scope.current.key+1};
  return <WaiverSession key={scope.current.key} {...props}/>;
}
function WaiverSession({client,projectId,expectedTenantId,expectedUserId,active,selection,canRecord,blocked,onFailure,onPendingChange,onLockChange,onRecorded,onStale}:Props){
  const [context,setContext]=useState<EditorialWaiverContext|null>(null),[reason,setReason]=useState(''),[entry,setEntry]=useState<EditorialWaiverPending|null>(null),[phase,setPhase]=useState<Phase>('confirm');
  const [receipt,setReceipt]=useState<EditorialWaiveReceipt|null>(null),[reading,setReading]=useState(false),[writing,setWriting]=useState(false),[needsReread,setNeedsReread]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const alive=useRef(true),visible=useRef(active),pending=useRef<EditorialWaiverPending|null>(null),loaded=useRef<EditorialWaiverContext|null>(null),readBusy=useRef(false),writeBusy=useRef(false),unknown=useRef(false),readEpoch=useRef(0),postEpoch=useRef(0),controller=useRef<AbortController|null>(null),lastLock=useRef(false);
  const callbacks=useRef({onFailure,onPendingChange,onLockChange,onRecorded,onStale}),selected=useRef(selection),selectionKey=selection===null?'':JSON.stringify(selection),selectedKey=useRef(selectionKey),contextKey=useRef(''),reasonId=useId();
  visible.current=active;selected.current=selection;selectedKey.current=selectionKey;callbacks.current={onFailure,onPendingChange,onLockChange,onRecorded,onStale};
  const syncLock=()=>{const next=pending.current!==null||readBusy.current||writeBusy.current;if(lastLock.current!==next){lastLock.current=next;callbacks.current.onLockChange(next);}};
  const publish=(value:EditorialWaiverPending|null)=>{pending.current=value;setEntry(value);syncLock();callbacks.current.onPendingChange(value);};
  const cancelRead=()=>{controller.current?.abort();controller.current=null;readEpoch.current++;readBusy.current=false;if(alive.current)setReading(false);syncLock();};
  const current=(ticket:Ticket)=>alive.current&&visible.current&&readEpoch.current===ticket.epoch&&!ticket.controller.signal.aborted&&selectedKey.current===ticket.selectionKey;
  const finish=(ticket:Ticket)=>{if(current(ticket)){readBusy.current=false;setReading(false);syncLock();}};
  const failed=(problem:unknown)=>{
    setError(problemMessage(problem));
    if(problem instanceof ApiError&&staleCodes.includes(problem.code)){setNeedsReread(true);callbacks.current.onStale();}
    if(problem instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN','PRINCIPAL_BINDING_MISSING'].includes(problem.code))callbacks.current.onFailure(problem);
  };
  const readContext=async(query:EditorialWaiverContextQuery):Promise<void>=>{
    if(!alive.current||!visible.current||blocked||pending.current||writeBusy.current)return;
    const parsed=EditorialWaiverContextQuerySchema.safeParse(query);if(!parsed.success){failed(new ApiError('INVALID_REQUEST'));return;}
    const key=JSON.stringify(query);if(key!==selectedKey.current)return;
    cancelRead();loaded.current=null;contextKey.current='';setContext(null);setReceipt(null);setError('');setNotice('');
    const request=new AbortController(),ticket={epoch:readEpoch.current,controller:request,selectionKey:key};controller.current=request;readBusy.current=true;setReading(true);syncLock();
    try{
      const value=await client.editorialWaiverContext(projectId,parsed.data,expectedTenantId,request.signal);if(!current(ticket))return;
      loaded.current=value;contextKey.current=key;setContext(value);setNeedsReread(false);
    }catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}
  };
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();readEpoch.current++;postEpoch.current++;readBusy.current=false;if(!pending.current&&!writeBusy.current)syncLock();};},[]);
  useEffect(()=>{if(!active)cancelRead();},[active]);
  // The parent changes selection only after an explicit row action. Never let an old reply replace a new draft.
  useEffect(()=>{
    if(pending.current||writeBusy.current)return;
    cancelRead();loaded.current=null;contextKey.current='';setContext(null);setReceipt(null);setReason('');setNeedsReread(false);setError('');setNotice('');
    if(selected.current&&!blocked&&visible.current)void readContext(selected.current);
  },[selectionKey]);
  const freeze=()=>{
    const source=loaded.current;
    if(!alive.current||!visible.current||blocked||needsReread||pending.current||readBusy.current||writeBusy.current||!canRecord||!source?.canRecord||!source.waivable||source.reason!=='available'||contextKey.current!==selectedKey.current)return;
    const parsed=EditorialWaiveCommandSchema.safeParse({kind:'quality',runId:source.runId,cycle:source.cycle,target:source.target,resultDigest:source.resultDigest,finding:{id:source.findingId,reason}});
    if(!parsed.success){failed(new ApiError('INVALID_REQUEST'));return;}
    Object.freeze(parsed.data.target);Object.freeze(parsed.data.finding);Object.freeze(parsed.data);
    unknown.current=false;setReceipt(null);setPhase('confirm');setError('');setNotice('');publish(parsed.data);
  };
  const send=async(retry=false):Promise<void>=>{
    const command=pending.current,source=loaded.current;
    if(!command||!alive.current||!visible.current||writeBusy.current||readBusy.current)return;
    if(retry?phase!=='uncertain':phase!=='confirm'||blocked||!canRecord||!source?.canRecord||!source.waivable||source.reason!=='available'||needsReread)return;
    cancelRead();writeBusy.current=true;setWriting(true);setPhase('sending');syncLock();setError('');setNotice('');const operation=++postEpoch.current;
    try{
      const saved=await client.editorialWaive(projectId,command,expectedTenantId,expectedUserId);
      // An unmounted scope leaves its original-command mirror intact, even when a late write settles.
      if(!alive.current||operation!==postEpoch.current)return;
      setReceipt(saved);setNeedsReread(true);publish(null);setNotice('已取得原理由保存回执。它不关闭原问题、不代表人工审阅通过，也不推进阶段。');
      try{callbacks.current.onRecorded(saved);}catch{setError('原理由回执已确认；父报告状态提示未完成，请保留回执后明确重读。');}
    }catch(problem){
      if(!alive.current||operation!==postEpoch.current)return;
      const code=problem instanceof ApiError?problem.code:'UNKNOWN';
      if(unknown.current||!knownRejections.includes(code)){unknown.current=true;setPhase('uncertain');}else setPhase('rejected');
      // The parent already received the frozen command before any authentication failure can unmount this scope.
      failed(problem);
    }finally{if(alive.current&&operation===postEpoch.current){writeBusy.current=false;setWriting(false);syncLock();}}
  };
  const discard=()=>{if(!pending.current||writeBusy.current||unknown.current)return;publish(null);setNeedsReread(true);setNotice('已手动放弃该冻结命令；请先明确重读原上下文再准备新理由。');setError('');};
  const exportPending=()=>{if(!pending.current)return;try{exportEditorialWaiverPending(projectId,pending.current);}catch(problem){setError(problemMessage(problem));}};
  const validReason=reason.trim().length>0&&reason.length<=2000&&reason.isWellFormed()&&!reason.includes('\0');
  const canFreeze=active&&!blocked&&!needsReread&&!reading&&!writing&&!entry&&canRecord&&context?.canRecord&&context.waivable&&context.reason==='available'&&contextKey.current===selectionKey&&validReason;
  return <section className="editorial-waiver-pane" aria-label="原质量问题人工保留理由"><header className="editorial-waiver-heading"><div><p>HUMAN REASON / ORIGINAL FINDING</p><h2>为原问题保留判断理由</h2></div><span>{canRecord?'人工理由入口':'只读身份 / 保存未开启'}</span></header>
    <p className="editorial-waiver-caption">仅向原 quality 仓库保存一个实际问题的理由，不关闭问题、不推进阶段，也不构成合规或成片签核。</p>
    {error&&<p className="editorial-waiver-error" role="alert">{error}</p>}{notice&&<p className="editorial-waiver-notice" role="status">{notice}</p>}
    {entry&&<section className="editorial-waiver-pending"><h3>{phase==='confirm'?'再次确认已冻结的原理由':phase==='sending'?'正在保存原命令':phase==='uncertain'?'原理由保存结果尚未确认':'原命令已被明确拒绝'}</h3><Rows rows={[
      ['原 runId',<code>{entry.runId}</code>],['周期 / 目标',`${entry.cycle} / ${targetLabel(entry.target)}`],['原 findingId',<code>{entry.finding.id}</code>],['原 resultDigest',<code>{entry.resultDigest}</code>],['原理由',<p className="editorial-waiver-original-reason">{entry.finding.reason}</p>],
    ]}/><p>原 scope / run / cycle / finding、target、resultDigest 与理由已经固定。不生成新的 UUID 或幂等头，也不会更改原正文。</p>{phase==='uncertain'&&<p>先前结果未知，即使后续重试被明确拒绝，也不能据此推断首次没有保存；原命令继续保留。</p>}<div className="editorial-waiver-actions">{phase==='confirm'&&<button type="button" disabled={!active||writing||blocked||!canRecord||needsReread||!context?.canRecord} onClick={()=>{void send();}}>明确确认保存原理由</button>}{phase==='uncertain'&&<button type="button" disabled={!active||writing||reading} onClick={()=>{void send(true);}}>重试完全相同的原命令</button>}<button type="button" onClick={exportPending}>手动导出原待处理命令</button>{!unknown.current&&phase!=='sending'&&<button type="button" disabled={writing} onClick={discard}>手动放弃此冻结命令</button>}</div><details><summary>完整冻结命令 JSON</summary><pre>{JSON.stringify(entry,null,2)}</pre></details></section>}
    {!context&&!entry&&<p className="editorial-waiver-empty">{reading?'正在读取所选原问题的真实保存上下文。':selection?'所选原问题尚未载入可靠上下文，请明确读取。':'请从父报告的实际 quality 问题行选择一个对象。不会自动扫描报告或创建问题。'}</p>}
    {selection&&!entry&&<div className="editorial-waiver-actions"><button type="button" disabled={!active||blocked||reading||writing} onClick={()=>{if(selected.current)void readContext(selected.current);}}>明确重读所选原上下文</button>{needsReread&&<span>父报告或原上下文已过期；如父页要求，请先重读报告头。</span>}</div>}
    {context&&<section className="editorial-waiver-context"><div className="editorial-waiver-context-title"><h3>实际问题 · {context.code}</h3><span>{context.reason}</span></div><Rows rows={[
      ['实际 findingId',<code>{context.findingId}</code>],['原 runId',<code>{context.runId}</code>],['周期 / target',`${context.cycle} / ${targetLabel(context.target)}`],['原 waivable',String(context.waivable)],['服务端 canRecord',String(context.canRecord)],['当前用户',<code>{expectedUserId}</code>],
    ]}/><p className="editorial-waiver-context-state">{reasons[context.reason]}</p>{!canRecord&&<p className="editorial-waiver-caption">当前父级能力为只读。未冻结的理由可以编辑留存，但不能发起新的保存；未知原命令仍可请求服务端按当前身份核对重放。</p>}
      {context.record.encoding==='inline'?<><p className="editorial-waiver-problem">{context.problem}</p><details><summary>完整原始 Finding JSON · 保留 evidence、影响、建议及全部字段</summary><pre>{JSON.stringify(context.record.value,null,2)}</pre></details></>:<p className="editorial-waiver-deferred">完整原问题尚未载入；上下文只提供保存地址及值引用，不以摘要或占位文字冒充完整问题。请回父报告原行明确读取并导出完整 JSON。</p>}
      <details><summary>原来源、状态与值摘要</summary><Rows rows={[
        ['sourceDigest',<code>{context.sourceDigest}</code>],['stateDigest',<code>{context.stateDigest}</code>],['runDigest',<code>{context.runDigest}</code>],['元信息 / 状态 reportDigest',<code>{context.reportDigest}</code>],['resultDigest',<code>{context.resultDigest}</code>],['完整 Finding digest',<code>{context.record.digest}</code>],['完整值 UTF-8 bytes',context.record.byteLength],
      ]}/><p className="editorial-waiver-caption">保存窗口与可写性以服务端 reason / canRecord 为准；source_changed 表示历史来源，closed_cycle 表示周期已关闭。摘要本身不证明问题已解决。</p></details>
      {!entry&&<div className="editorial-waiver-editor"><label htmlFor={reasonId}>针对这一原问题的人工保留理由</label><textarea id={reasonId} value={reason} maxLength={2000} disabled={!active||reading||writing} onChange={event=>setReason(event.target.value)} placeholder="记录为何保留此问题及判断边界；不会自动保存。"/><div><span>{reason.length} / 2000 UTF-16 单元 · 非空、完整 Unicode、无 NUL</span><span>编辑中尚未保存；换选对象会清除未冻结草稿。</span></div><button type="button" disabled={!canFreeze} onClick={freeze}>冻结原问题与理由，进入确认</button></div>}
    </section>}
    {receipt&&<section className="editorial-waiver-receipt"><p>ORIGINAL RECORD / 保存回执</p><h3>原理由已有可靠记录</h3><Rows rows={[
      ['实际 actorId / at',`${receipt.record.actorId} / ${receipt.record.at}`],['原 findingId',<code>{receipt.record.findingId}</code>],['周期 / target',`${receipt.record.cycle} / ${targetLabel(receipt.record.target)}`],['原 reason',<p className="editorial-waiver-original-reason">{receipt.record.reason}</p>],['runDigest',<code>{receipt.record.runDigest}</code>],['sourceDigest',<code>{receipt.record.sourceDigest}</code>],['resultDigest',<code>{receipt.record.resultDigest}</code>],['原记录 digest',<code>{receipt.record.digest}</code>],['历史完整性 / 推进阶段',`${receipt.sourceStatus} / ${String(receipt.advancesStage)}`],
    ]}/><p>这是原作者、原时间与原理由的历史回执，不表示问题已消失或报告已审阅通过。父报告需明确重读，才可显示新的理由汇总。</p><details><summary>完整回执与原 record JSON</summary><pre>{JSON.stringify(receipt,null,2)}</pre></details></section>}
  </section>;
}
