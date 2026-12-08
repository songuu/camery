import {useEffect,useId,useRef,useState,type ReactNode} from 'react';
import type {SharedCandidateDetail,SharedCandidateSourceKind} from '@camery/ir/shared-candidates';
import {SharedCandidateDecisionSchema} from '@camery/ir/shared-candidate-decisions';
import type {CandidateReceipt,CandidateReceiptPage} from '@camery/ir/candidate-receipts';
import {candidateSourceName} from './workbench/agent/candidate-origin.js';
import {ApiClient,ApiError} from './api.js';
import {exportSharedDecisionPending,type SharedDecisionPending} from './shared-decision-pending.js';
import {QualityNativeSourcePane} from './QualityNativeSourcePane.js';
import type {QualityNativeSourceResult} from '@camery/ir/quality-launch';
import type {ComplianceNativeSourceResult} from '@camery/ir/compliance-launch';
import './shared-candidate-decisions-styles.css';

interface Props{
  client:ApiClient;generation:number;projectId:string;active:boolean;detail:SharedCandidateDetail|null;canDecide:boolean;blocked:boolean;
  onFailure:(problem:unknown)=>void;onPendingChange:(entry:SharedDecisionPending|null)=>void;onLockChange:(locked:boolean)=>void;onConfirmed:(receipt:CandidateReceipt)=>void;
  expectedTenantId?:string;expectedUserId?:string;onQualitySource?:(reference:QualityNativeSourceResult)=>void;onComplianceSource?:(reference:ComplianceNativeSourceResult)=>void;
}
type Phase='confirm'|'sending'|'uncertain'|'conflict'|'rejected';
type Section='issues'|'warnings';
type Handoff=Awaited<ReturnType<ApiClient['sharedCandidateHandoff']>>;
interface ReceiptSource{receipt:CandidateReceipt;sourceKind:SharedCandidateSourceKind}
interface Cursor{token:string|undefined;offset:number}
interface MessagePage{page:CandidateReceiptPage;trail:Cursor[];index:number;offset:number}
interface Ticket{epoch:number;controller:AbortController}
const units={change:'变更',project:'项目',episode:'分集',ledger_snapshot:'四账快照'} as const;
const conflictCodes=['CONFLICT','SNAPSHOT_STALE','WRITE_VERSION_CONFLICT'];
const receiptKey=(value:ReceiptSource)=>JSON.stringify([value.sourceKind,value.receipt.projectKey,value.receipt.candidateId,value.receipt.kind,value.receipt.requestId,value.receipt.snapshotRevision,value.receipt.writeVersion,value.receipt.issueCount,value.receipt.warningCount]);
function message(problem:unknown):string{
  const code=problem instanceof ApiError?problem.code:'UNKNOWN';
  return ({UNAUTHENTICATED:'会话已不可用；已冻结命令仍保留供回执重放或手动导出。',FORBIDDEN:'当前身份没有本次操作权限；不会清除原待处理命令。',CONFLICT:'原事务、来源或双版本条件不再满足，请保留回执地址并明确重读。',SNAPSHOT_STALE:'正式快照已变化，请明确重读后再发起新决定。',WRITE_VERSION_CONFLICT:'写版本已变化，请明确重读后再发起新决定。',NOT_FOUND:'原候选或原事务回执不存在，请核对来源地址。',INVALID_INPUT:'决定或回执查询未被接受。',INVALID_REQUEST:'命令格式不符合当前协议。',BAD_RESPONSE:'响应绑定不完整，不能确认原决定的执行结果。',NETWORK_FAILED:'连接中断，原决定结果尚未确认。',TIMEOUT:'响应超时，原决定结果尚未确认。',STORAGE_FAILED:'原来源服务暂不可用，决定结果尚未确认。',INPUT_LIMIT:'完整回执行超出接口预算，未返回截断的完整记录。',SOURCE_POLICY_MISSING:'原来源尚未提供此决定或交接能力。'} as Record<string,string>)[code]??'尚未取得可靠结果，请保留原命令和请求标识。';
}
function Rows({rows}:{rows:ReadonlyArray<readonly [string,ReactNode]>}){
  return <dl className="shared-decision-metadata">{rows.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}

export function SharedCandidateDecisionPane(props:Props){
  const scope=useRef({client:props.client,generation:props.generation,projectId:props.projectId,key:0});
  if(scope.current.client!==props.client||scope.current.generation!==props.generation||scope.current.projectId!==props.projectId)scope.current={client:props.client,generation:props.generation,projectId:props.projectId,key:scope.current.key+1};
  return <DecisionSession key={scope.current.key} {...props}/>;
}
function DecisionSession({client,generation,projectId,active,detail,canDecide,blocked,onFailure,onPendingChange,onLockChange,onConfirmed,expectedTenantId,expectedUserId,onQualitySource,onComplianceSource}:Props){
  const [reason,setReason]=useState(''),[entry,setEntry]=useState<SharedDecisionPending|null>(null),[phase,setPhase]=useState<Phase>('confirm');
  const [record,setRecord]=useState<ReceiptSource|null>(null),[section,setSection]=useState<Section>('issues'),[pages,setPages]=useState<Partial<Record<Section,MessagePage>>>({}),[seen,setSeen]=useState<Record<Section,Set<number>>>(()=>({issues:new Set(),warnings:new Set()}));
  const [handoff,setHandoff]=useState<Handoff|null>(null),[reading,setReading]=useState(false),[writing,setWriting]=useState(false),[needsReread,setNeedsReread]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const alive=useRef(true),visible=useRef(active),pending=useRef<SharedDecisionPending|null>(null),receipt=useRef<ReceiptSource|null>(null),readBusy=useRef(false),writeBusy=useRef(false),unknown=useRef(false),readEpoch=useRef(0),postEpoch=useRef(0),controller=useRef<AbortController|null>(null),lastLock=useRef(false);
  const callbacks=useRef({onFailure,onPendingChange,onLockChange,onConfirmed}),reasonId=useId();
  visible.current=active;callbacks.current={onFailure,onPendingChange,onLockChange,onConfirmed};
  const syncLock=()=>{const next=pending.current!==null||readBusy.current||writeBusy.current;if(lastLock.current!==next){lastLock.current=next;callbacks.current.onLockChange(next);}};
  const publish=(value:SharedDecisionPending|null)=>{pending.current=value;setEntry(value);syncLock();callbacks.current.onPendingChange(value);};
  const cancelRead=()=>{controller.current?.abort();controller.current=null;readEpoch.current++;readBusy.current=false;if(alive.current)setReading(false);syncLock();};
  const beginRead=():Ticket|null=>{if(!alive.current||!visible.current||writeBusy.current)return null;cancelRead();const request=new AbortController();controller.current=request;readBusy.current=true;setReading(true);syncLock();return {epoch:readEpoch.current,controller:request};};
  const current=(ticket:Ticket)=>alive.current&&visible.current&&readEpoch.current===ticket.epoch&&!ticket.controller.signal.aborted;
  const finishRead=(ticket:Ticket)=>{if(current(ticket)){readBusy.current=false;setReading(false);syncLock();}};
  const failed=(problem:unknown)=>{setError(message(problem));if(problem instanceof ApiError&&(conflictCodes.includes(problem.code)||problem.code==='BAD_RESPONSE'))setNeedsReread(true);if(problem instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN'].includes(problem.code))callbacks.current.onFailure(problem);};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();readEpoch.current++;postEpoch.current++;readBusy.current=false;if(!pending.current&&!writeBusy.current)syncLock();};},[]);
  useEffect(()=>{if(!active)cancelRead();},[active]);
  useEffect(()=>{if(!pending.current)setReason('');},[detail?.candidateId,detail?.source.kind]);
  useEffect(()=>{if(!pending.current)setNeedsReread(false);},[detail]);
  const chooseReceipt=(value:ReceiptSource)=>{cancelRead();receipt.current=value;setRecord(value);setPages({});setSeen({issues:new Set(),warnings:new Set()});setSection('issues');};
  const freeze=(action:'adopt'|'reject')=>{
    if(!alive.current||!visible.current||!detail||!canDecide||blocked||needsReread||readBusy.current||writeBusy.current||pending.current||!detail.managed||detail.source.kind==='unmanaged'||!detail.atomicScope||!(action==='adopt'?detail.canAdopt:detail.canReject))return;
    try{
      const parsed=SharedCandidateDecisionSchema.safeParse({action,requestId:crypto.randomUUID(),candidateId:detail.candidateId,sourceKind:detail.source.kind,command:{expectedSnapshotRevision:detail.snapshotRevision,expectedWriteVersion:detail.writeVersion,scope:detail.atomicScope,...(action==='reject'?{reason}:{})}});
      if(!parsed.success)throw new ApiError('INVALID_REQUEST');
      Object.freeze(parsed.data.command.scope.scope);Object.freeze(parsed.data.command.scope);Object.freeze(parsed.data.command);Object.freeze(parsed.data);unknown.current=false;setPhase('confirm');setError('');setNotice('');publish(parsed.data);
    }catch(problem){failed(problem);}
  };
  const send=async(retry=false):Promise<void>=>{
    const value=pending.current;
    if(!value||!alive.current||!visible.current||writeBusy.current||!retry&&(phase!=='confirm'||!canDecide))return;
    cancelRead();writeBusy.current=true;setWriting(true);setPhase('sending');syncLock();const operation=++postEpoch.current;setError('');setNotice('');
    try{
      const saved=await client.sharedCandidateDecide(projectId,value);if(!alive.current||operation!==postEpoch.current)return;
      chooseReceipt({receipt:saved,sourceKind:value.sourceKind});publish(null);setNotice(`已取得原决定回执：${saved.status}。这是原事务历史结果，当前正式基线需另外读取。`);
      try{callbacks.current.onConfirmed(saved);}catch{setError('原决定回执已经确认，但父工作台更新提示未完成，请保留这份回执后重读。');}
    }catch(problem){if(!alive.current||operation!==postEpoch.current)return;
      const code=problem instanceof ApiError?problem.code:'UNKNOWN',knownConflict=conflictCodes.includes(code),knownReject=['INVALID_INPUT','INVALID_REQUEST','NOT_FOUND','INPUT_LIMIT','SOURCE_POLICY_MISSING','UNAUTHENTICATED','FORBIDDEN'].includes(code);
      if(unknown.current||!knownConflict&&!knownReject){unknown.current=true;setPhase('uncertain');}else setPhase(knownConflict?'conflict':'rejected');
      // Publish happened before the request; authentication cleanup cannot erase the parent's original-command mirror.
      failed(problem);
    }finally{if(alive.current&&operation===postEpoch.current){writeBusy.current=false;setWriting(false);syncLock();}}
  };
  const discard=()=>{if(!pending.current||writeBusy.current||unknown.current)return;publish(null);setError('');setNotice('已手动放弃尚未确认写入的决定命令；新决定仍需重新读取并明确选择。');};
  const readMessages=async(target:Section,cursor:Cursor={token:undefined,offset:0},trail:Cursor[]=[{token:undefined,offset:0}],index=0):Promise<void>=>{
    const source=receipt.current;if(!source)return;const ticket=beginRead();if(!ticket)return;setError('');const key=receiptKey(source);
    try{
      const value=await client.sharedCandidateReceiptMessages(projectId,{candidateId:source.receipt.candidateId,sourceKind:source.sourceKind,command:{kind:source.receipt.kind,requestId:source.receipt.requestId,section:target,limit:20,...(cursor.token?{cursor:cursor.token}:{})}},ticket.controller.signal);
      if(!current(ticket)||!receipt.current||receiptKey(receipt.current)!==key)return;
      const total=target==='issues'?source.receipt.issueCount:source.receipt.warningCount,end=cursor.offset+value.items.length;
      if(value.total!==total||end>total||(value.nextCursor===null?end!==total:value.items.length===0||end>=total))throw new ApiError('BAD_RESPONSE');
      setSection(target);setPages(previous=>({...previous,[target]:{page:value,trail,index,offset:cursor.offset}}));
      setSeen(previous=>{const next=new Set(previous[target]);for(let item=cursor.offset;item<end;item++)next.add(item);return {...previous,[target]:next};});
    }catch(problem){if(current(ticket))failed(problem);}finally{finishRead(ticket);}
  };
  let handoffTarget:{candidateId:string;episodeId:string;projectId:string|null}|null=null;
  if(detail?.source.kind==='screenplay'&&detail.status==='adopted'&&detail.atomicScope?.scope.kind==='episode')handoffTarget={candidateId:detail.candidateId,episodeId:detail.atomicScope.scope.id,projectId:detail.projectId};
  const adoptedReceipt=record?.sourceKind==='screenplay'&&record.receipt.status==='adopted'&&record.receipt.adoption?.scope.kind==='episode'?record.receipt:null;
  if(adoptedReceipt?.adoption&&detail?.candidateId===adoptedReceipt.candidateId&&detail.source.kind==='screenplay')handoffTarget={candidateId:adoptedReceipt.candidateId,episodeId:adoptedReceipt.adoption.scope.id,projectId:detail.projectId};
  const readHandoff=async():Promise<void>=>{
    const target=handoffTarget;if(!target)return;const ticket=beginRead();if(!ticket)return;setHandoff(null);setError('');
    try{
      const state=await client.getWorkbenchState(projectId,ticket.controller.signal);if(!current(ticket))return;
      if(target.projectId!==null&&state.projectId!==target.projectId)throw new ApiError('BAD_RESPONSE');
      const value=await client.sharedCandidateHandoff(projectId,{candidateId:target.candidateId,sourceKind:'screenplay',expectedSnapshotRevision:state.snapshotRevision,expectedWriteVersion:state.writeVersion},ticket.controller.signal);
      if(!current(ticket))return;
      if(value.projectId!==state.projectId||value.handoff.episodeId!==target.episodeId)throw new ApiError('BAD_RESPONSE');setHandoff(value);
    }catch(problem){if(current(ticket))failed(problem);}finally{finishRead(ticket);}
  };
  const managed=!!detail&&detail.managed&&detail.source.kind!=='unmanaged',newDisabled=!active||blocked||needsReread||reading||writing||entry!==null||!canDecide||!managed;
  const currentPage=pages[section],historical=!!record&&(detail===null||detail.candidateId!==record.receipt.candidateId||detail.source.kind!==record.sourceKind),unit=detail?.atomicScope?units[detail.atomicScope.unit]:'原子单位';
  const validReason=reason.trim().length>0&&reason.length<=500&&reason.isWellFormed()&&!reason.includes('\0');
  return <section className="shared-candidate-decisions" aria-label="共享候选决定与原事务回执"><header className="shared-decision-heading"><div><p>ORIGINAL TRANSACTION / HUMAN DECISION</p><h2>明确决定，保留原事务。</h2></div><span>{canDecide?'决定能力已接入':'只读 / 决定能力未开启'}</span></header>
    {error&&<p className="shared-decision-error" role="alert">{error}</p>}{notice&&<p className="shared-decision-notice" role="status">{notice}</p>}
    {needsReread&&<p className="shared-decision-caption">请明确重读候选详情后再发起新决定。原命令重试、历史回执分页与新基线交接读取仍可进行。</p>}
    {entry&&<section className="shared-decision-pending"><h3>{phase==='confirm'?'请再次确认冻结的整个原子单位':phase==='sending'?'正在发送原决定':phase==='uncertain'?'原决定结果尚未确认':'原决定等待手动处理'}</h3><Rows rows={[
      ['动作',entry.action],['原始来源',entry.sourceKind],['候选',<code>{entry.candidateId}</code>],['requestId',<code>{entry.requestId}</code>],['双版本',`${entry.command.expectedSnapshotRevision}/${entry.command.expectedWriteVersion}`],['整个原子单位',`${entry.command.scope.unit} / ${entry.command.scope.scope.kind} / ${entry.command.scope.scope.id}`],...(entry.action==='reject'?[['拒绝理由',entry.command.reason] as const]:[]),
    ]}/><p>原 requestId、原 scope、理由与双版本已经固定。不会换键重发，也不会根据 HTTP 成功就推断已采用。</p><div>{phase==='confirm'&&<button type="button" disabled={!active||writing||!canDecide} onClick={()=>{void send();}}>明确发送{entry.action==='adopt'?'整个原子单位的采用决定':'带理由的拒绝决定'}</button>}{phase==='uncertain'&&<button type="button" disabled={!active||writing} onClick={()=>{void send(true);}}>重试原 requestId 与原决定</button>}{!unknown.current&&phase!=='sending'&&<button type="button" disabled={!active||writing} onClick={discard}>手动放弃此决定命令</button>}<button type="button" onClick={()=>{try{exportSharedDecisionPending(projectId,entry);}catch{setError('未能导出原决定，请保留本页后重试。');}}}>导出原决定命令 JSON</button></div></section>}
    {detail?<section className="shared-decision-actions"><p><code>{detail.candidateId}</code> · 原始来源 {candidateSourceName(detail)} · {detail.status}</p>{detail.authorKind==='agent_run'&&<p className="shared-decision-caption">这份提议由 Agent 提出；以下采用或拒绝是你另行确认的人类决定，原 Agent 作者与任务出处保持不变。</p>}<p className="shared-decision-caption">按详情中的实际 canAdopt / canReject 分别控制。拒绝能力不代表可以采用，SC 候选始终按整个分集决定。</p><button type="button" disabled={newDisabled||!detail.canAdopt||!detail.atomicScope} onClick={()=>freeze('adopt')}>采用整个{unit}</button><label className="shared-decision-reason" htmlFor={reasonId}>拒绝理由<textarea id={reasonId} value={reason} rows={3} maxLength={500} disabled={newDisabled||!detail.canReject} onChange={event=>setReason(event.target.value)}/><small>{reason.length}/500</small></label><button type="button" disabled={newDisabled||!detail.canReject||!detail.atomicScope||!validReason} onClick={()=>freeze('reject')}>冻结带理由的拒绝决定</button>{detail.preparation&&<button className="shared-decision-preparation" type="button" disabled={!active||reading||writing} onClick={()=>{if(detail.preparation)chooseReceipt({receipt:detail.preparation,sourceKind:detail.source.kind});}}>查看此候选的真实准备回执</button>}{!managed&&<p className="shared-decision-caption">未托管候选仅供阅读，不发起采用或拒绝。</p>}</section>:<p className="shared-decision-caption">选择并读取一个真实来源候选后，可查看其决定能力。已取得的历史回执仍保留在下方。</p>}
    {record&&<section className="shared-decision-receipt"><header><h3>{historical?'历史原事务回执':'原事务回执'}</h3><span>{record.receipt.kind} / {record.receipt.status}</span></header>{historical&&<p className="shared-decision-history">当前没有选中同一来源候选；以下消息始终属于这个原 requestId，不与当前候选混合。</p>}<Rows rows={[
      ['候选',<code>{record.receipt.candidateId}</code>],['来源',record.sourceKind],['原请求',<code>{record.receipt.requestId}</code>],['回执 status',record.receipt.status],['原动作双版本',`${record.receipt.snapshotRevision}/${record.receipt.writeVersion}`],['完整问题 / 警告',`${record.receipt.issueCount} / ${record.receipt.warningCount}`],
    ]}/><p className="shared-decision-caption">这是历史原动作结果，不是当前正式状态；只有下面真实记录的 adoption / rejection 字段可作为该事务证据。</p>
      {record.receipt.adoption?<div className="shared-decision-proof"><h4>真实 adoption 记录</h4><Rows rows={[
        ['变更',<code>{record.receipt.adoption.change_set_id}</code>],['执行人',record.receipt.adoption.actor_id],['原子范围',`${record.receipt.adoption.scope.kind} / ${record.receipt.adoption.scope.id}`],['修订迁移',`${record.receipt.adoption.from_revision} → ${record.receipt.adoption.to_revision}`],['记录时间',record.receipt.adoption.at],
      ]}/></div>:<p className="shared-decision-caption">本回执没有 adoption 字段。</p>}
      {record.receipt.rejection?<div className="shared-decision-proof"><h4>真实 rejection 记录</h4><Rows rows={[
        ['执行人',record.receipt.rejection.actor_id],['拒绝理由',record.receipt.rejection.reason],['记录时间',record.receipt.rejection.at],
      ]}/></div>:<p className="shared-decision-caption">本回执没有 rejection 字段。</p>}
      <div className="shared-decision-tabs" role="group" aria-label="原事务回执消息">{(['issues','warnings'] as const).map(target=><button key={target} type="button" aria-pressed={section===target} disabled={!active||reading||writing} onClick={()=>{setSection(target);}}>{target==='issues'?'问题':'警告'} {target==='issues'?record.receipt.issueCount:record.receipt.warningCount}</button>)}</div>
      <p className="shared-decision-caption">已展示 {seen[section].size}/{section==='issues'?record.receipt.issueCount:record.receipt.warningCount} 条完整消息；未展示 {(section==='issues'?record.receipt.issueCount:record.receipt.warningCount)-seen[section].size} 条。“展示”不代表已读或通过。</p>
      {currentPage?<><ol className="shared-decision-messages" start={currentPage.offset+1}>{currentPage.page.items.map((issue,index)=><li key={currentPage.offset+index}><code>{issue.code} · {issue.where}</code><p>{issue.message}</p></li>)}</ol><nav className="shared-decision-pagination" aria-label="回执消息分页"><button type="button" disabled={!active||reading||writing||currentPage.index===0} onClick={()=>{const index=currentPage.index-1,cursor=currentPage.trail[index];if(cursor)void readMessages(section,cursor,currentPage.trail,index);}}>上一页</button><span>第 {currentPage.index+1} 页 · {currentPage.page.items.length} 条 / 完整 {currentPage.page.total} 条</span><button type="button" disabled={!active||reading||writing||currentPage.page.nextCursor===null} onClick={()=>{const token=currentPage.page.nextCursor;if(token){const cursor={token,offset:currentPage.offset+currentPage.page.items.length};void readMessages(section,cursor,[...currentPage.trail.slice(0,currentPage.index+1),cursor],currentPage.index+1);}}}>下一页</button></nav></>:<button type="button" disabled={!active||reading||writing} onClick={()=>{void readMessages(section);}}>显式读取原回执{section==='issues'?'问题':'警告'}（每页 20 条）</button>}
    </section>}
    <section className="shared-decision-handoff"><header><h3>SC 四账与交接证据</h3><span>只读 · 不确认真人交接</span></header><p>剧本 adopted、四账 adopted、真人交接确认是三个不同状态。读取前会取得新真实双版本，不沿用已过期的决定基线。</p>{handoffTarget&&<p className="shared-decision-caption">读取目标：候选 <code>{handoffTarget.candidateId}</code> / 分集 <code>{handoffTarget.episodeId}</code>。</p>}<button type="button" disabled={!active||reading||writing||handoffTarget===null} onClick={()=>{void readHandoff();}}>读取已采用剧本的真实四账交接证据</button>{!handoffTarget&&<small>需要已采用的 screenplay 详情，或同一候选本次真实 adoption 回执及其分集范围。</small>}
      {handoff&&<div className="shared-decision-handoff-proof"><h4>{handoff.handoff.state==='ledger_pending'?'ledger_pending · 四账采用证据待补':'handoff_ready · 已具备剧本与四账证明'}</h4>{detail?.candidateId!==handoff.candidateId&&<p className="shared-decision-history">以下交接记录属于先前读取的候选；候选标识和分集范围保留原值。</p>}<Rows rows={[
        ['候选 / 来源',`${handoff.candidateId} / ${handoff.sourceKind}`],['原生项目',handoff.projectId],['分集',handoff.handoff.episodeId],['读取双版本',`${handoff.snapshotRevision}/${handoff.writeVersion}`],['剧本变更',handoff.handoff.script.changeId],['剧本 digest',<code>{handoff.handoff.script.digest}</code>],['剧本采用修订',`${handoff.handoff.script.fromRevision} → ${handoff.handoff.script.toRevision}`],['台词数 / 警告数',`${handoff.handoff.lineCount} / ${handoff.handoff.warningCount}`],
      ]}/>{handoff.handoff.ledger?<Rows rows={[
        ['四账变更',handoff.handoff.ledger.changeId],['四账 proofDigest',<code>{handoff.handoff.ledger.proofDigest}</code>],['四账快照',`${handoff.handoff.ledger.snapshot.id} / v${handoff.handoff.ledger.snapshot.version}`],['四账采用修订',handoff.handoff.ledger.adoptedRevision],
      ]}/>:<p>服务没有返回四账采用证明，不能据剧本采用推定四账已采用。</p>}<p className="shared-decision-caption">本接口未记录真人交接确认；handoff_ready 仅表示上述真实证明已具备。</p>{expectedTenantId&&expectedUserId&&(onQualitySource||onComplianceSource)&&<QualityNativeSourcePane client={client} generation={generation} projectId={projectId} tenantId={expectedTenantId} userId={expectedUserId} handoff={handoff} active={active} blocked={blocked||reading||writing||entry!==null} onFailure={onFailure} {...(onQualitySource?{onOpen:onQualitySource}:{})} {...(onComplianceSource?{onOpenCompliance:onComplianceSource}:{})}/>}</div>}
    </section>
  </section>;
}
