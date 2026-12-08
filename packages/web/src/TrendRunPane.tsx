import {useEffect,useRef,useState,type ReactNode} from 'react';
import {TrendRunQuerySchema,type TrendRunHeader,type TrendRunValueQuery} from '@camery/ir/trend-run';
import type {TrendArchiveHeader} from '@camery/ir/trend-archive';
import {ApiClient,ApiError} from './api.js';
import {TrendReviewRunDetails} from './TrendReviewRunPanel.js';
import {readTrendRunValue} from './trend-run-download.js';
import './trend-run-styles.css';

interface Props{client:ApiClient;generation:number;projectId:string;expectedTenantId:string;expectedUserId:string;active:boolean;selection:TrendArchiveHeader|null;mechanismIndex:number;onFailure:(problem:unknown)=>void}
type Caps=Awaited<ReturnType<ApiClient['trendRunCapabilities']>>;
interface Ticket{epoch:number;controller:AbortController;selectionKey:string}
function selectionKey(value:TrendArchiveHeader|null):string{return value===null?'':JSON.stringify([value.tenantId,value.projectKey,value.subjectId,value.taskId,value.reportId,value.reportDigest]);}
function Rows({rows}:{rows:ReadonlyArray<readonly [string,ReactNode]>}){return <dl className="trend-run-metadata">{rows.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;}
function FullJson({value,label}:{value:unknown;label:string}){const [open,setOpen]=useState(false);return <details onToggle={event=>setOpen(event.currentTarget.open)}><summary>{label} · 按需展开全部字段</summary>{open&&<pre>{JSON.stringify(value,null,2)}</pre>}</details>;}
function message(problem:unknown):string{const code=problem instanceof ApiError?problem.code:'UNKNOWN';return ({UNAUTHENTICATED:'会话已不可用，请重新连接工作区。',FORBIDDEN:'当前身份没有读取这份本人运行交付的权限。',CONFLICT:'原任务、运行交付或归档绑定不再满足要求，请明确重读运行信息。',BAD_RESPONSE:'租户、本人、任务 / 报告、原请求、机制计数或交付摘要绑定不完整，旧运行信息已失效。',NOT_FOUND:'所选归档没有可读取的原工作流运行交付；普通归档阅读仍可继续，不构造替代运行。',INVALID_REQUEST:'请先读取当前身份的真实任务 / 报告归档。',INVALID_INPUT:'原运行交付读取地址不符合条件。',INPUT_LIMIT:'完整交付超过 67,239,936 字节导出或接口预算，没有提供截断文件。',HASH_FAILED:'完整交付摘要暂时无法核对，没有提供未核对的下载。',STORAGE_FAILED:'原任务日志或运行交付暂不可用，请明确重试。'} as Record<string,string>)[code]??'暂时无法取得可靠的原运行交付；普通归档阅读仍可继续。';}

/** Bind the actual request and observed totals to the parent's already validated archived report metadata. */
function bindRun(value:TrendRunHeader,archive:TrendArchiveHeader):void{
  const {query}=value.request.analysis,origin=archive.source,selector=query.selector;
  if(query.configVersion!==archive.analysis.configVersion||query.expectedSnapshotRevision!==origin.snapshotRevision||query.expectedWriteVersion!==origin.writeVersion||selector.stage!==origin.selector.stage||selector.collection!==origin.selector.collection||selector.objectId!==origin.selector.objectId||selector.objectVersion!==origin.selector.objectVersion||selector.field!==origin.selector.field)throw new ApiError('BAD_RESPONSE');
  if(query.range?query.range.start!==origin.range.start||query.range.end!==origin.range.end:origin.range.start!==0||origin.range.end!==origin.textLength)throw new ApiError('BAD_RESPONSE');
  if((value.request.analysis.mode==='candidate')!==(origin.kind==='candidate_preview')||value.request.analysis.mode==='candidate'&&(origin.kind!=='candidate_preview'||value.request.analysis.candidateId!==origin.candidate.candidateId||value.request.analysis.sourceKind!==origin.candidate.sourceKind))throw new ApiError('BAD_RESPONSE');
  if(query.mechanisms.length!==archive.mechanisms.length||archive.mechanisms.some((entry,index)=>entry.index!==index||query.mechanisms[index]!==entry.mechanism||query.minDistinctItems!==entry.minDistinctItems))throw new ApiError('BAD_RESPONSE');
  if(value.availability!=='ready')return;
  const report=value.receipt.report,observed=value.receipt.observations,candidateId=origin.kind==='candidate_preview'?origin.candidate.candidateId:null;
  if(report.evidenceHash!==archive.analysis.evidenceHash||report.configHash!==archive.analysis.configHash||report.asOf!==archive.analysis.asOf||report.sourceKind!==origin.kind||report.objectId!==origin.selector.objectId||report.objectVersion!==origin.selector.objectVersion||report.candidateId!==candidateId||report.capturedSourceState!==archive.capturedSourceState)throw new ApiError('BAD_RESPONSE');
  if(observed.matches.length!==archive.mechanisms.length||observed.sourcePositions.length!==archive.mechanisms.length||observed.mechanismIndexes.some(index=>!archive.mechanisms.some(entry=>entry.index===index))||archive.mechanisms.some(entry=>observed.matches.find(row=>row.mechanismIndex===entry.index)?.total!==entry.matchCount||observed.sourcePositions.find(row=>row.mechanismIndex===entry.index)?.total!==entry.sourceOccurrenceCount))throw new ApiError('BAD_RESPONSE');
}

export function TrendRunPane(props:Props){
  const scope=useRef({client:props.client,generation:props.generation,projectId:props.projectId,tenantId:props.expectedTenantId,userId:props.expectedUserId,key:0});
  if(scope.current.client!==props.client||scope.current.generation!==props.generation||scope.current.projectId!==props.projectId||scope.current.tenantId!==props.expectedTenantId||scope.current.userId!==props.expectedUserId)scope.current={client:props.client,generation:props.generation,projectId:props.projectId,tenantId:props.expectedTenantId,userId:props.expectedUserId,key:scope.current.key+1};
  return <RunSession key={scope.current.key} {...props}/>;
}
function RunSession({client,projectId,expectedTenantId,expectedUserId,active,selection,mechanismIndex,onFailure}:Props){
  const [caps,setCaps]=useState<Caps|null>(null),[storedRun,setRun]=useState<TrendRunHeader|null>(null),[busy,setBusy]=useState(false),[stale,setStale]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const alive=useRef(true),visible=useRef(active),failure=useRef(onFailure),controller=useRef<AbortController|null>(null),epoch=useRef(0),selected=useRef(selection),key=selectionKey(selection),selectedKey=useRef(key),loaded=useRef<TrendRunHeader|null>(null);
  visible.current=active;failure.current=onFailure;selected.current=selection;selectedKey.current=key;
  const cancel=()=>{controller.current?.abort();controller.current=null;epoch.current++;if(alive.current)setBusy(false);};
  const begin=():Ticket|null=>{if(!alive.current||!visible.current)return null;cancel();const request=new AbortController();controller.current=request;setBusy(true);return {epoch:epoch.current,controller:request,selectionKey:selectedKey.current};};
  const current=(ticket:Ticket)=>alive.current&&visible.current&&epoch.current===ticket.epoch&&!ticket.controller.signal.aborted&&selectedKey.current===ticket.selectionKey;
  const finish=(ticket:Ticket)=>{if(current(ticket))setBusy(false);};
  const failed=(problem:unknown)=>{if(problem instanceof ApiError&&['CONFLICT','SNAPSHOT_STALE','WRITE_VERSION_CONFLICT','BAD_RESPONSE'].includes(problem.code)){loaded.current=null;setRun(null);setStale(true);}setError(message(problem));if(problem instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN','PRINCIPAL_BINDING_MISSING'].includes(problem.code))failure.current(problem);};
  const loadCapabilities=async():Promise<void>=>{const ticket=begin();if(!ticket)return;setError('');try{const value=await client.trendRunCapabilities(projectId,ticket.controller.signal);if(!current(ticket))return;setCaps(value);if(!value.enabled){loaded.current=null;setRun(null);}}catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();epoch.current++;};},[]);
  // Mechanism selection affects only rendering; the immutable run address is the task/report/owner/hash tuple.
  useEffect(()=>{cancel();loaded.current=null;setRun(null);setStale(false);setError('');setNotice('');},[key]);
  useEffect(()=>{if(!active)cancel();else if(caps===null)void loadCapabilities();},[active,key]);
  const readHeader=async():Promise<void>=>{
    const actual=selected.current;if(!caps?.enabled||!actual)return;
    if(actual.tenantId!==expectedTenantId||actual.projectKey!==projectId||actual.subjectId!==expectedUserId){failed(new ApiError('BAD_RESPONSE'));return;}
    const parsed=TrendRunQuerySchema.safeParse({taskId:actual.taskId,reportId:actual.reportId,expectedReportDigest:actual.reportDigest});if(!parsed.success){failed(new ApiError('INVALID_REQUEST'));return;}
    const ticket=begin();if(!ticket)return;loaded.current=null;setRun(null);setError('');setNotice('');
    try{const value=await client.trendRunHeader(projectId,parsed.data,expectedTenantId,expectedUserId,ticket.controller.signal);if(!current(ticket))return;bindRun(value,actual);loaded.current=value;setRun(value);setStale(false);}catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}
  };
  const exportDelivery=async():Promise<void>=>{
    const actual=loaded.current,archive=selected.current;if(!actual||actual.availability!=='ready'||!archive||actual.taskId!==archive.taskId||actual.reportId!==archive.reportId||actual.reportDigest!==archive.reportDigest)return;const ticket=begin();if(!ticket)return;setError('');setNotice('正在按完整 deliveryDigest 核对交付 JSON；不会触发任务、模型或结算。');
    const query:TrendRunValueQuery={taskId:actual.taskId,reportId:actual.reportId,expectedReportDigest:actual.reportDigest,expectedDeliveryDigest:actual.deliveryDigest};
    try{const blob=await readTrendRunValue(client,projectId,expectedTenantId,expectedUserId,query,actual.record,ticket.controller.signal,()=>current(ticket)&&loaded.current===actual);if(!current(ticket)||loaded.current!==actual)return;const url=URL.createObjectURL(blob);try{const link=document.createElement('a');link.href=url;link.download=`trend-review-delivery-${actual.reportId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}setNotice('完整原 delivery 包装已核对并交给浏览器下载，可用旧离线文件面板打开；未写入人工决定或预算状态。');}catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}
  };
  const run=storedRun&&selection&&selection.tenantId===expectedTenantId&&selection.projectKey===projectId&&selection.subjectId===expectedUserId&&storedRun.tenantId===expectedTenantId&&storedRun.projectKey===projectId&&storedRun.subjectId===expectedUserId&&storedRun.taskId===selection.taskId&&storedRun.reportId===selection.reportId&&storedRun.reportDigest===selection.reportDigest?storedRun:null;
  return <section className="trend-run-pane" aria-label="真实趋势审阅运行回执"><header className="trend-run-heading"><div><p>TASK JOURNAL / ACTUAL RUN RECEIPT</p><h2>原运行回执，与归档逐项绑定。</h2></div><button type="button" disabled={!active||busy} onClick={()=>{void loadCapabilities();}}>刷新运行阅读能力</button></header><p className="trend-run-caption">只读后台任务状态、原始初始分配日志与归档绑定的快照；预算当前状态未另读。不轮询、不启动模型、不批准、采用或结算。</p>
    {error&&<p className="trend-run-error" role="alert">{error}</p>}{notice&&<p className="trend-run-notice" role="status">{notice}</p>}{stale&&<p className="trend-run-warning">旧运行信息已失效，请明确重读；原归档可单独继续阅读。</p>}
    {!caps?<p className="trend-run-empty">{busy?'正在读取运行阅读能力…':'等待运行阅读能力。'}</p>:!caps.enabled?<p className="trend-run-empty">真实运行日志阅读未接入；普通归档和原离线文件阅读仍可使用。没有替代运行、费用或成功结果。</p>:<><div className="trend-run-actions"><button type="button" disabled={!active||busy||!selection} onClick={()=>{void readHeader();}}>明确读取所选归档的真实运行信息</button>{selection?<span>原 taskId: {selection.taskId} · reportId: {selection.reportId}</span>:<span>请先打开本人一份真实任务 / 报告归档；不自动枚举或寻找运行。</span>}</div>
      {run&&<><Rows rows={[
        ['当前租户 / 项目 / 原 subject',`${run.tenantId} / ${run.projectKey} / ${run.subjectId}`],['原 taskId / reportId',<>{run.taskId}<br/><code>{run.reportId}</code></>],['原 reportDigest',<code>{run.reportDigest}</code>],['来源 / 预算当前状态',`${run.sourceStatus} / ${run.budgetCurrentState}`],['人工决定',run.humanDecision],
      ]}/>{run.availability==='not_ready'?<section className="trend-run-not-ready"><h3>not_ready · 原任务尚无可交付的成功终态回执</h3><Rows rows={[
        ['实际 task.status',run.task.status],['实际 workflow / version',`${run.task.workflow} / ${run.task.version}`],['实际 attempts / fence',`${run.task.attempts} / ${run.task.fence}`],['原请求 role',run.request.role],['实际 charged / 成本', '未知：此响应没有终态运行回执或初始分配记录。'],['delivery / receipt', 'null / null（未就绪）'],
      ]}/><p>queued / running / waiting / reconciling / failed / cancelled 都按原状态显示；不推断成功、不把未知成本写成 0，也不宣称任务没有发生用量。可稍后明确再读，不自动轮询。</p><FullJson value={run.task} label="完整原非就绪任务状态"/><FullJson value={run.request} label="完整原任务请求"/></section>:selection&&<><TrendReviewRunDetails task={run.task} receipt={run.receipt} mechanisms={selection.mechanisms} mechanismIndex={mechanismIndex} source="task_journal_snapshot"/><div className="trend-run-delivery"><h3>完整原运行交付包装</h3><Rows rows={[
        ['完整 deliveryDigest',<code>{run.deliveryDigest}</code>],['完整值编码 / UTF-8 bytes',`${run.record.encoding} / ${run.record.byteLength}`],
      ]}/><p>完整交付包含该报告及原运行记录；仅明确下载时读取整包，保留原包装，最多 67,239,936 字节。</p><button type="button" disabled={!active||busy} onClick={()=>{void exportDelivery();}}>明确核对并下载完整原 delivery JSON</button><FullJson value={{task:run.task,request:run.request,receipt:run.receipt}} label="实际 task / request / receipt 元数据（完整交付另行读取）"/></div></>}</>}
    </>}
  </section>;
}
