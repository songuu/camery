import {useEffect,useRef,useState,type ReactNode} from 'react';
import {EditorialResolutionQuerySchema,EditorialResolveCommandSchema,type EditorialResolutionQuery,type EditorialResolutionContext,type EditorialResolveReceipt} from '@camery/ir/editorial-resolution';
import {ApiClient,ApiError} from './api.js';
import {exportEditorialResolutionPending,type EditorialResolutionPending} from './editorial-resolution-pending.js';
import './editorial-resolution-styles.css';

interface Props{
  client:ApiClient;generation:number;projectId:string;expectedTenantId:string;expectedUserId:string;active:boolean;
  selection:EditorialResolutionQuery|null;canResolve:boolean;blocked:boolean;onFailure:(problem:unknown)=>void;
  onPendingChange:(entry:EditorialResolutionPending|null)=>void;onLockChange:(locked:boolean)=>void;
  onRecorded:(receipt:EditorialResolveReceipt)=>void;onStale:()=>void;
}
type Phase='confirm'|'sending'|'uncertain'|'rejected';
type Resolution=NonNullable<EditorialResolutionContext['resolution']>;
type ValueReference=EditorialResolveReceipt['record'];
interface Ticket{epoch:number;controller:AbortController;selectionKey:string}
const stageOrder=['story','continuity','production'] as const;
const stageNames={story:'故事',continuity:'连续性',production:'制作'} as const;
const staleCodes=['CONFLICT','SNAPSHOT_STALE','WRITE_VERSION_CONFLICT','SCHEMA_UPGRADE_REQUIRED','BAD_RESPONSE'];
const knownRejections=['INVALID_INPUT','INVALID_REQUEST','NOT_FOUND','INPUT_LIMIT','UNAUTHENTICATED','FORBIDDEN','CONFLICT','SNAPSHOT_STALE','WRITE_VERSION_CONFLICT','SCHEMA_UPGRADE_REQUIRED','SOURCE_POLICY_MISSING','PRINCIPAL_BINDING_MISSING'];
const reasons:Record<EditorialResolutionContext['reason'],string>={available:'服务端允许按该原周期上下文归并质量状态。',writes_disabled:'宿主尚未开启周期归并保存；当前仅可阅读。',role_read_only:'当前身份没有保存周期归并的权限。',writer_not_configured:'原仓库归并写入尚未接入。',incomplete_stages:'原周期的三阶段记录尚不完整，不能归并。',closed_cycle:'原周期已关闭，不能发起新的归并。',source_changed:'原来源已变化；当前仅展示历史上下文。'};
function queryKey(query:EditorialResolutionQuery|null):string{return query===null?'':JSON.stringify([query.kind,query.runId,query.expectedReportDigest,query.cycle]);}
function problemMessage(problem:unknown):string{
  const code=problem instanceof ApiError?problem.code:'UNKNOWN';
  return ({UNAUTHENTICATED:'会话已不可用；原归并命令仍保留供手动导出。',FORBIDDEN:'当前身份无此权限；冻结的原命令不会丢失。',PRINCIPAL_BINDING_MISSING:'当前身份绑定不满足原归并要求。',CONFLICT:'原运行、来源、状态或理由集合条件不再满足要求，请明确重读报告。',SNAPSHOT_STALE:'原来源条件已变化，请明确重读。',WRITE_VERSION_CONFLICT:'原状态条件已变化，请明确重读。',SCHEMA_UPGRADE_REQUIRED:'原来源协议不满足当前归并要求。',SOURCE_POLICY_MISSING:'原仓库尚未提供此归并能力。',NOT_FOUND:'原运行或质量周期不存在。',INVALID_INPUT:'原归并命令未被接受。',INVALID_REQUEST:'请选择有效的原周期上下文。',INPUT_LIMIT:'原记录超出传输预算，没有以截断内容替代。',BAD_RESPONSE:'响应与原 scope、命令或实际作者绑定不完整，不能确认保存结果。',NETWORK_FAILED:'连接中断，原归并是否保存尚未确认。',TIMEOUT:'响应超时，原归并是否保存尚未确认。',STORAGE_FAILED:'原仓库暂不可用，保存结果尚未确认。'} as Record<string,string>)[code]??'尚未取得可靠结果；请保留原归并命令。';
}
function Rows({rows}:{rows:ReadonlyArray<readonly [string,ReactNode]>}){return <dl className="editorial-resolution-metadata">{rows.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;}
function ResolutionDetails({value}:{value:Resolution}){
  return <><Rows rows={[
    ['原文本规则可保留开口数',value.openGateWaivable],...stageOrder.map((phase,index)=>[`${phase} 原阶段开口数`,value.openStageIssues[index]] as const),
    ['原 waiverDigest',value.waiverDigest===null?'null（该归并未引用理由集合摘要）':<code>{value.waiverDigest}</code>],
  ]}/><details><summary>原 resolution 完整 JSON · gate / stage / source 摘要</summary><pre>{JSON.stringify(value,null,2)}</pre></details></>;
}
function OriginalValue({label,value}:{label:string;value:ValueReference}){
  const title=label==='question'?'原问题 / question（待投递）':label==='control record'?'原控制记录 / record':label;
  return <section className="editorial-resolution-value"><h4>{title}</h4><Rows rows={[
    ['完整值 digest',<code>{value.digest}</code>],['完整值 UTF-8 bytes',value.byteLength],['编码',value.encoding],
  ]}/>{label==='question'&&<p className="editorial-resolution-caption">这是原问题的待投递记录；此回执不确认它已经进入收件箱。</p>}{value.encoding==='inline'?<details><summary>完整原始 {title} JSON</summary><pre>{JSON.stringify(value.value,null,2)}</pre></details>:<p className="editorial-resolution-deferred">完整 {title} 尚未加载。这里只展示原值引用和长度，不将其当作已读取的完整正文或交接确认。</p>}</section>;
}

export function EditorialResolutionPane(props:Props){
  const scope=useRef({client:props.client,generation:props.generation,projectId:props.projectId,tenantId:props.expectedTenantId,userId:props.expectedUserId,key:0});
  if(scope.current.client!==props.client||scope.current.generation!==props.generation||scope.current.projectId!==props.projectId||scope.current.tenantId!==props.expectedTenantId||scope.current.userId!==props.expectedUserId)scope.current={client:props.client,generation:props.generation,projectId:props.projectId,tenantId:props.expectedTenantId,userId:props.expectedUserId,key:scope.current.key+1};
  return <ResolutionSession key={scope.current.key} {...props}/>;
}
function ResolutionSession({client,projectId,expectedTenantId,expectedUserId,active,selection,canResolve,blocked,onFailure,onPendingChange,onLockChange,onRecorded,onStale}:Props){
  const [context,setContext]=useState<EditorialResolutionContext|null>(null),[entry,setEntry]=useState<EditorialResolutionPending|null>(null),[phase,setPhase]=useState<Phase>('confirm'),[receipt,setReceipt]=useState<EditorialResolveReceipt|null>(null);
  const [reading,setReading]=useState(false),[writing,setWriting]=useState(false),[needsReread,setNeedsReread]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const alive=useRef(true),visible=useRef(active),pending=useRef<EditorialResolutionPending|null>(null),loaded=useRef<EditorialResolutionContext|null>(null),readBusy=useRef(false),writeBusy=useRef(false),unknown=useRef(false),readEpoch=useRef(0),postEpoch=useRef(0),controller=useRef<AbortController|null>(null),lastLock=useRef(false);
  const callbacks=useRef({onFailure,onPendingChange,onLockChange,onRecorded,onStale}),selected=useRef(selection),selectionKey=queryKey(selection),selectedKey=useRef(selectionKey),contextKey=useRef('');
  visible.current=active;selected.current=selection;selectedKey.current=selectionKey;callbacks.current={onFailure,onPendingChange,onLockChange,onRecorded,onStale};
  const syncLock=()=>{const next=pending.current!==null||readBusy.current||writeBusy.current;if(lastLock.current!==next){lastLock.current=next;callbacks.current.onLockChange(next);}};
  const publish=(value:EditorialResolutionPending|null)=>{pending.current=value;setEntry(value);syncLock();callbacks.current.onPendingChange(value);};
  const cancelRead=()=>{controller.current?.abort();controller.current=null;readEpoch.current++;readBusy.current=false;if(alive.current)setReading(false);syncLock();};
  const current=(ticket:Ticket)=>alive.current&&visible.current&&readEpoch.current===ticket.epoch&&!ticket.controller.signal.aborted&&selectedKey.current===ticket.selectionKey;
  const finish=(ticket:Ticket)=>{if(current(ticket)){readBusy.current=false;setReading(false);syncLock();}};
  const failed=(problem:unknown)=>{
    setError(problemMessage(problem));
    if(problem instanceof ApiError&&staleCodes.includes(problem.code)){setNeedsReread(true);callbacks.current.onStale();}
    if(problem instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN','PRINCIPAL_BINDING_MISSING'].includes(problem.code))callbacks.current.onFailure(problem);
  };
  const readContext=async(query:EditorialResolutionQuery):Promise<void>=>{
    if(!alive.current||!visible.current||blocked||pending.current||writeBusy.current)return;
    const parsed=EditorialResolutionQuerySchema.safeParse(query);if(!parsed.success){failed(new ApiError('INVALID_REQUEST'));return;}
    const key=queryKey(parsed.data);if(key!==selectedKey.current)return;
    cancelRead();loaded.current=null;contextKey.current='';setContext(null);setReceipt(null);setError('');setNotice('');
    const request=new AbortController(),ticket={epoch:readEpoch.current,controller:request,selectionKey:key};controller.current=request;readBusy.current=true;setReading(true);syncLock();
    try{
      const value=await client.editorialResolutionContext(projectId,parsed.data,expectedTenantId,request.signal);if(!current(ticket))return;
      loaded.current=value;contextKey.current=key;setContext(value);setNeedsReread(false);
    }catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}
  };
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();readEpoch.current++;postEpoch.current++;readBusy.current=false;if(!pending.current&&!writeBusy.current)syncLock();};},[]);
  useEffect(()=>{if(!active)cancelRead();},[active]);
  // Selection is supplied only by the parent's explicit quality-cycle action, never by an automatic run scan.
  useEffect(()=>{
    if(pending.current||writeBusy.current)return;
    cancelRead();loaded.current=null;contextKey.current='';setContext(null);setReceipt(null);setNeedsReread(false);setError('');setNotice('');
    if(selected.current&&!blocked&&visible.current)void readContext(selected.current);
  },[selectionKey]);
  const freeze=()=>{
    const source=loaded.current;
    if(!alive.current||!visible.current||blocked||needsReread||pending.current||readBusy.current||writeBusy.current||!canResolve||!source?.canResolve||source.reason!=='available'||!source.resolution||contextKey.current!==selectedKey.current)return;
    const parsed=EditorialResolveCommandSchema.safeParse({kind:'quality',runId:source.runId,cycle:source.cycle,expectedRunDigest:source.runDigest,expectedSourceDigest:source.sourceDigest,expectedStateDigest:source.stateDigest,expectedWaiverDigest:source.resolution.waiverDigest});
    if(!parsed.success){failed(new ApiError('INVALID_REQUEST'));return;}
    Object.freeze(parsed.data);unknown.current=false;setReceipt(null);setPhase('confirm');setError('');setNotice('');publish(parsed.data);
  };
  const send=async(retry=false):Promise<void>=>{
    const command=pending.current,source=loaded.current;
    if(!command||!alive.current||!visible.current||writeBusy.current||readBusy.current)return;
    if(retry?phase!=='uncertain':phase!=='confirm'||blocked||!canResolve||!source?.canResolve||source.reason!=='available'||!source.resolution||needsReread)return;
    cancelRead();writeBusy.current=true;setWriting(true);setPhase('sending');syncLock();setError('');setNotice('');const operation=++postEpoch.current;
    try{
      const saved=await client.editorialResolve(projectId,command,expectedTenantId,expectedUserId);
      // The old scope's pending mirror survives a late response after authentication or project unmount.
      if(!alive.current||operation!==postEpoch.current)return;
      setReceipt(saved);setNeedsReread(true);publish(null);setNotice('已取得原周期归并控制回执；这不是原生采用、法务放行或成片质量通过。');
      try{callbacks.current.onRecorded(saved);}catch{setError('归并回执已确认；父报告状态提示未完成，请保留回执并明确重读。');}
    }catch(problem){
      if(!alive.current||operation!==postEpoch.current)return;
      const code=problem instanceof ApiError?problem.code:'UNKNOWN';
      if(unknown.current||!knownRejections.includes(code)){unknown.current=true;setPhase('uncertain');}else setPhase('rejected');
      // Publishing precedes the request, so an authorization failure cannot erase the original command.
      failed(problem);
    }finally{if(alive.current&&operation===postEpoch.current){writeBusy.current=false;setWriting(false);syncLock();}}
  };
  const discard=()=>{if(!pending.current||writeBusy.current||unknown.current)return;publish(null);setNeedsReread(true);setNotice('已手动放弃该冻结命令；准备新归并前请明确重读原周期上下文。');setError('');};
  const exportPending=()=>{if(!pending.current)return;try{exportEditorialResolutionPending(projectId,pending.current);}catch(problem){setError(problemMessage(problem));}};
  const canFreeze=active&&!blocked&&!needsReread&&!reading&&!writing&&!entry&&canResolve&&context?.canResolve&&context.reason==='available'&&context.resolution!==null&&contextKey.current===selectionKey;
  return <section className="editorial-resolution-pane" aria-label="原质量周期归并"><header className="editorial-resolution-heading"><div><p>CYCLE RESOLUTION / ORIGINAL CONTROL</p><h2>归并原周期，保留控制依据。</h2></div><span>{canResolve?'归并入口已接入':'只读身份 / 保存未开启'}</span></header>
    <p className="editorial-resolution-caption">只根据原文本规则、story → continuity → production 记录及已存人工理由归并当前周期。不运行模型、修订来源、采用正文、转交问题或生成第三周期。</p>
    {error&&<p className="editorial-resolution-error" role="alert">{error}</p>}{notice&&<p className="editorial-resolution-notice" role="status">{notice}</p>}
    {entry&&<section className="editorial-resolution-pending"><h3>{phase==='confirm'?'再次确认冻结的原归并命令':phase==='sending'?'正在保存原归并命令':phase==='uncertain'?'原归并结果尚未确认':'原归并命令已被明确拒绝'}</h3><Rows rows={[
      ['原 runId / 周期',`${entry.runId} / ${entry.cycle}`],['expectedRunDigest',<code>{entry.expectedRunDigest}</code>],['expectedSourceDigest',<code>{entry.expectedSourceDigest}</code>],['expectedStateDigest',<code>{entry.expectedStateDigest}</code>],['expectedWaiverDigest',entry.expectedWaiverDigest===null?'null':<code>{entry.expectedWaiverDigest}</code>],
    ]}/><p>本次确认固定到上面的原周期、状态和理由集合；确认期间若理由集合变化，需要重新读取后再决定。</p>{phase==='uncertain'&&<p>先前结果未知；之后重试即使被明确拒绝，也不证明首次没有保存。只能重试相同原体或手动导出。</p>}<div className="editorial-resolution-actions">{phase==='confirm'&&<button type="button" disabled={!active||writing||blocked||!canResolve||needsReread||!context?.canResolve} onClick={()=>{void send();}}>明确确认保存原周期归并</button>}{phase==='uncertain'&&<button type="button" disabled={!active||writing||reading} onClick={()=>{void send(true);}}>重试完全相同的原命令</button>}<button type="button" onClick={exportPending}>手动导出原待处理命令</button>{!unknown.current&&phase!=='sending'&&<button type="button" disabled={writing} onClick={discard}>手动放弃此冻结命令</button>}</div><details><summary>完整冻结命令 JSON</summary><pre>{JSON.stringify(entry,null,2)}</pre></details></section>}
    {!context&&!entry&&<p className="editorial-resolution-empty">{reading?'正在读取所选原周期的真实上下文。':selection?'尚未载入可靠周期上下文，请明确读取。':'请从父质量报告选择一个真实周期；不会自动扫描运行或创建归并结果。'}</p>}
    {selection&&!entry&&<div className="editorial-resolution-actions"><button type="button" disabled={!active||blocked||reading||writing} onClick={()=>{if(selected.current)void readContext(selected.current);}}>明确重读所选原周期上下文</button>{needsReread&&<span>原上下文已过期；父页要求时请先重读报告头。</span>}</div>}
    {context&&<section className="editorial-resolution-context"><div className="editorial-resolution-title"><h3>原周期 {context.cycle} · {context.runId}</h3><span>{context.reason}</span></div><Rows rows={[
      ['已存 status',context.status],['projectedStatus（推算值）',context.projectedStatus??'未知 / 尚不可计算'],['服务端 resolved',String(context.resolved)],['最新周期',context.latestCycle],['实际 nonWaivable',context.nonWaivable],['服务端 canResolve',String(context.canResolve)],['当前用户',<code>{expectedUserId}</code>],
    ]}/><p className="editorial-resolution-context-state">{reasons[context.reason]}</p>{!canResolve&&<p className="editorial-resolution-caption">当前父级能力为只读，不可新冻结或首次保存；结果未知的原命令仍可请求服务端按当前身份核对重放。</p>}
      <h4>三阶段真实覆盖记录</h4><div className="editorial-resolution-stages">{stageOrder.map(stage=>{const item=context.stages.find(value=>value.phase===stage);return <article key={stage}><header><strong>{stageNames[stage]}</strong><code>{stage}</code></header>{item?<Rows rows={[
        ['expectedBatches',item.expectedBatches],['completedBatches',item.completedBatches],['原 issueCount',item.issueCount],['阶段 digest',<code>{item.digest}</code>],
      ]}/>:<p>未返回此阶段的真实记录；不推断已完成或零问题。</p>}</article>;})}</div><p className="editorial-resolution-caption">计数仅描述原阶段记录的覆盖与问题数量，不表示这些证据已经由人逐条阅读或问题已经消失。</p>
      {context.resolution?<><h4>服务端计算的实际归并开口数</h4><ResolutionDetails value={context.resolution}/></>:<p className="editorial-resolution-deferred">resolution: null，原归并依据尚不完整。开口数及理由集合摘要保持未知，不能冻结新命令。</p>}
      <details><summary>原运行 / 来源 / 状态 / 报告绑定</summary><Rows rows={[
        ['runDigest',<code>{context.runDigest}</code>],['sourceDigest',<code>{context.sourceDigest}</code>],['stateDigest',<code>{context.stateDigest}</code>],['reportDigest · 元信息 / 状态摘要',<code>{context.reportDigest}</code>],
      ]}/><pre>{JSON.stringify(context,null,2)}</pre></details><button type="button" className="editorial-resolution-freeze" disabled={!canFreeze} onClick={freeze}>冻结完整原命令，进入确认</button>
    </section>}
    {receipt&&<section className="editorial-resolution-receipt"><p>ORIGINAL CONTROL / 历史控制回执</p><h3>原周期归并已有可靠回执</h3><Rows rows={[
      ['runId / 周期',`${receipt.runId} / ${receipt.cycle}`],['原 control.actorId / at',`${receipt.control.actorId} / ${receipt.control.at}`],['原 control.sequence',receipt.control.sequence],['已存 status',receipt.status],['sourceStatus',receipt.sourceStatus],['nativeAdopted',String(receipt.nativeAdopted)],['mediaQualityVerified',String(receipt.mediaQualityVerified)],['runDigest',<code>{receipt.runDigest}</code>],['sourceDigest',<code>{receipt.sourceDigest}</code>],['原 expectedStateDigest',<code>{receipt.expectedStateDigest}</code>],['原 expectedWaiverDigest',receipt.expectedWaiverDigest===null?'null':<code>{receipt.expectedWaiverDigest}</code>],['结果 stateDigest',<code>{receipt.stateDigest}</code>],['control.digest',<code>{receipt.control.digest}</code>],['control.requestDigest',<code>{receipt.control.requestDigest}</code>],
    ]}/><p>这是原作者、原时间和原控制结果的历史回执。reviewed_candidate 也不代表原生采用、法务放行或成片质量通过；revision_required / needs_human 不会在此自动触发修订或问题转交。</p><ResolutionDetails value={receipt.resolution}/><OriginalValue label="control record" value={receipt.record}/>{receipt.question?<OriginalValue label="question" value={receipt.question}/>:<p className="editorial-resolution-caption">question: null，回执未提供问题值；不据此推断所有问题均已消失。</p>}<details><summary>完整回执 JSON · 保留原控制与值引用</summary><pre>{JSON.stringify(receipt,null,2)}</pre></details></section>}
  </section>;
}
