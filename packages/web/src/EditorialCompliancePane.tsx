import {useEffect,useRef,useState,type ReactNode} from 'react';
import {snapshotJson,JsonBoundaryError} from '@camery/methods/json';
import {EditorialComplianceQuerySchema,EditorialComplianceDispositionSchema,EditorialComplianceCommandSchema,EDITORIAL_COMPLIANCE_COMMAND_BYTES,type EditorialComplianceQuery,type EditorialComplianceContext,type EditorialComplianceCommand,type EditorialComplianceReceipt} from '@camery/ir/editorial-compliance';
import type {EditorialPage,EditorialPageQuery,EditorialValueQuery} from '@camery/ir/editorial-review';
import {ApiClient,ApiError} from './api.js';
import {readEditorialValue} from './editorial-download.js';
import {exportEditorialCompliancePending,type EditorialCompliancePending} from './editorial-compliance-pending.js';
import './editorial-compliance-styles.css';

interface Props{
  client:ApiClient;generation:number;projectId:string;expectedTenantId:string;expectedUserId:string;active:boolean;
  selection:EditorialComplianceQuery|null;canReview:boolean;blocked:boolean;onFailure:(problem:unknown)=>void;
  onPendingChange:(entry:EditorialCompliancePending|null)=>void;onLockChange:(locked:boolean)=>void;
  onRecorded:(receipt:EditorialComplianceReceipt)=>void;onStale:()=>void;
}
type Phase='confirm'|'sending'|'uncertain'|'rejected';
type Row=EditorialPage['items'][number];
type Decision=EditorialComplianceCommand['dispositions'][number]['decision'];
interface Draft{decision:Decision|'';reason:string}
interface DirectoryPage{value:EditorialPage;query:EditorialPageQuery}
interface Ticket{epoch:number;controller:AbortController;selectionKey:string}
const choices:ReadonlyArray<readonly [Decision,string]>=[['confirm','confirm · 确认原发现'],['dismiss','dismiss · 驳回原发现'],['needs_expert','needs_expert · 需要专家']];
const staleCodes=['CONFLICT','SNAPSHOT_STALE','WRITE_VERSION_CONFLICT','SCHEMA_UPGRADE_REQUIRED','BAD_RESPONSE'];
const knownRejections=['INVALID_INPUT','INVALID_REQUEST','NOT_FOUND','INPUT_LIMIT','UNAUTHENTICATED','FORBIDDEN','CONFLICT','SNAPSHOT_STALE','WRITE_VERSION_CONFLICT','SCHEMA_UPGRADE_REQUIRED','SOURCE_POLICY_MISSING','PRINCIPAL_BINDING_MISSING','HASH_FAILED'];
const reasons:Record<EditorialComplianceContext['reason'],string>={available:'服务端允许为这一原 target 保存完整的 advisory 人审处置。',writes_disabled:'宿主尚未开启合规处置保存；当前仅可阅读。',role_read_only:'当前身份没有保存这份处置的权限。',writer_not_configured:'原人审仓库写入尚未接入。',source_changed:'来源已经变化，当前仅按历史记录阅读。',already_reviewed:'原 target 已有不可覆盖的人审记录，不能创建另一份处置。'};
function queryKey(query:EditorialComplianceQuery|null):string{return query===null?'':JSON.stringify([query.kind,query.runId,query.expectedReportDigest,query.target.kind,query.target.kind==='model'?query.target.index:null]);}
function targetLabel(target:EditorialComplianceQuery['target']):string{return target.kind==='literal'?'literal · 原文本规则发现':`model · 原模型批次 ${target.index}（0-based）`;}
function problemMessage(problem:unknown):string{
  const code=problem instanceof ApiError?problem.code:'UNKNOWN';
  return ({UNAUTHENTICATED:'会话已不可用；冻结的原处置仍保留供手动导出。',FORBIDDEN:'当前身份无此权限；原命令不会丢失。',PRINCIPAL_BINDING_MISSING:'当前身份绑定不满足原处置要求。',CONFLICT:'原报告、target 或已存人审状态不再满足条件，请明确重读。',SNAPSHOT_STALE:'来源条件已变化，请明确重读报告。',WRITE_VERSION_CONFLICT:'原读取条件已变化，请明确重读。',SCHEMA_UPGRADE_REQUIRED:'原来源协议不满足此读取或保存要求。',SOURCE_POLICY_MISSING:'原来源尚未提供此人审保存能力。',NOT_FOUND:'原运行、target 或发现不存在。',INVALID_INPUT:'原处置命令未被接受，请保留理由并核对真实目录。',INVALID_REQUEST:'请完整填写每条实际发现的处置与理由。',INPUT_LIMIT:'完整原命令或值超过预算；没有保存截断的处置。',BAD_RESPONSE:'实际目录、摘要、scope 或原命令绑定不完整，不能确认结果。',HASH_FAILED:'本次请求前的本地摘要计算失败；原命令保留，未发出本次写请求。',NETWORK_FAILED:'连接中断，原处置是否保存尚未确认。',TIMEOUT:'响应超时，原处置是否保存尚未确认。',STORAGE_FAILED:'原仓库暂不可用，保存结果尚未确认。'} as Record<string,string>)[code]??'尚未取得可靠结果；请保留原处置命令。';
}
function Rows({rows}:{rows:ReadonlyArray<readonly [string,ReactNode]>}){return <dl className="editorial-compliance-metadata">{rows.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;}
function FullJson({label,value}:{label:string;value:unknown}){
  const [open,setOpen]=useState(false);
  return <details onToggle={event=>setOpen(event.currentTarget.open)}><summary>{label} · 按需展开全部字段</summary>{open&&<pre>{JSON.stringify(value,null,2)}</pre>}</details>;
}
function RecordReference({label,value}:{label:string;value:EditorialComplianceReceipt['record']}){
  return <section className="editorial-compliance-record"><h4>{label}</h4><Rows rows={[
    ['完整值 digest',<code>{value.digest}</code>],['UTF-8 bytes',value.byteLength],['编码',value.encoding],
  ]}/>{value.encoding==='inline'?<FullJson label={`完整原始 ${label} JSON`} value={value.value}/>:<p className="editorial-compliance-deferred">完整原记录尚未加载；这里仅保留值引用，不能把摘要当作已读取的全部处置或正文。</p>}</section>;
}
function FindingCard({row,draft,disabled,onDraft,onDownload,downloadDisabled}:{row:Row;draft:Draft;disabled:boolean;onDraft:(patch:Partial<Draft>)=>void;onDownload:()=>void;downloadDisabled:boolean}){
  return <article className="editorial-compliance-finding"><header><span>原索引 {row.index}</span><h4>{row.label}</h4>{row.summary.severity&&<strong>{row.summary.severity}</strong>}</header><Rows rows={[
    ['实际 findingId',<code>{row.label}</code>],['目录 row.id',<code>{row.id}</code>],['原 code',row.summary.code??'原记录未提供'],['原 path',row.summary.path??'原记录未提供'],['原 outcome',row.summary.outcome??'原记录未提供'],
  ]}/>{row.summary.text!==null&&<p className="editorial-compliance-summary">{row.summary.text}</p>}{row.record.encoding==='inline'?<FullJson label="完整原发现 JSON（包括原证据与全部字段）" value={row.record.value}/>:<p className="editorial-compliance-deferred">完整原发现未加载；摘要和引用不等于全部正文，可明确下载完整原 JSON。</p>}<div className="editorial-compliance-value"><span>{row.record.byteLength.toLocaleString()} UTF-8 bytes</span><code>{row.record.digest}</code><button type="button" disabled={downloadDisabled} onClick={onDownload}>明确核对并下载完整原发现</button></div><div className="editorial-compliance-draft"><label>这一原发现的处置<select value={draft.decision} disabled={disabled} onChange={event=>onDraft({decision:event.target.value as Draft['decision']})}><option value="">尚未选择 · 无默认处置</option>{choices.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><label>原处置理由<textarea value={draft.reason} maxLength={1000} disabled={disabled} onChange={event=>onDraft({reason:event.target.value})} placeholder="填写此实际发现的判断理由；不自动保存。"/></label><small>{draft.reason.length} / 1000 UTF-16 单元 · 非空、完整 Unicode、无 NUL</small></div></article>;
}

export function EditorialCompliancePane(props:Props){
  const scope=useRef({client:props.client,generation:props.generation,projectId:props.projectId,tenantId:props.expectedTenantId,userId:props.expectedUserId,key:0});
  if(scope.current.client!==props.client||scope.current.generation!==props.generation||scope.current.projectId!==props.projectId||scope.current.tenantId!==props.expectedTenantId||scope.current.userId!==props.expectedUserId)scope.current={client:props.client,generation:props.generation,projectId:props.projectId,tenantId:props.expectedTenantId,userId:props.expectedUserId,key:scope.current.key+1};
  return <ComplianceSession key={scope.current.key} {...props}/>;
}
function ComplianceSession({client,projectId,expectedTenantId,expectedUserId,active,selection,canReview,blocked,onFailure,onPendingChange,onLockChange,onRecorded,onStale}:Props){
  const [context,setContext]=useState<EditorialComplianceContext|null>(null),[pages,setPages]=useState<DirectoryPage[]>([]),[pageIndex,setPageIndex]=useState(0),[drafts,setDrafts]=useState<Map<string,Draft>>(()=>new Map()),[validCount,setValidCount]=useState(0);
  const [entry,setEntry]=useState<EditorialCompliancePending|null>(null),[phase,setPhase]=useState<Phase>('confirm'),[receipt,setReceipt]=useState<EditorialComplianceReceipt|null>(null),[reading,setReading]=useState(false),[writing,setWriting]=useState(false),[needsReread,setNeedsReread]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const alive=useRef(true),visible=useRef(active),pending=useRef<EditorialCompliancePending|null>(null),loaded=useRef<EditorialComplianceContext|null>(null),directory=useRef<DirectoryPage[]>([]),allRows=useRef<Row[]>([]),findingIds=useRef(new Set<string>()),rowIds=useRef(new Set<string>()),seenCursors=useRef(new Set<string>()),draftValues=useRef(new Map<string,Draft>()),readBusy=useRef(false),writeBusy=useRef(false),unknown=useRef(false),readEpoch=useRef(0),postEpoch=useRef(0),controller=useRef<AbortController|null>(null),lastLock=useRef(false);
  const callbacks=useRef({onFailure,onPendingChange,onLockChange,onRecorded,onStale}),selected=useRef(selection),selectionKey=queryKey(selection),selectedKey=useRef(selectionKey),contextKey=useRef('');
  visible.current=active;selected.current=selection;selectedKey.current=selectionKey;callbacks.current={onFailure,onPendingChange,onLockChange,onRecorded,onStale};
  const syncLock=()=>{const next=pending.current!==null||readBusy.current||writeBusy.current;if(lastLock.current!==next){lastLock.current=next;callbacks.current.onLockChange(next);}};
  const publish=(value:EditorialCompliancePending|null)=>{pending.current=value;setEntry(value);syncLock();callbacks.current.onPendingChange(value);};
  const cancelRead=()=>{controller.current?.abort();controller.current=null;readEpoch.current++;readBusy.current=false;if(alive.current)setReading(false);syncLock();};
  const current=(ticket:Ticket)=>alive.current&&visible.current&&readEpoch.current===ticket.epoch&&!ticket.controller.signal.aborted&&selectedKey.current===ticket.selectionKey;
  const beginRead=():Ticket|null=>{if(!alive.current||!visible.current||blocked||pending.current||writeBusy.current||readBusy.current)return null;cancelRead();const request=new AbortController();controller.current=request;readBusy.current=true;setReading(true);syncLock();return {epoch:readEpoch.current,controller:request,selectionKey:selectedKey.current};};
  const finish=(ticket:Ticket)=>{if(current(ticket)){readBusy.current=false;setReading(false);syncLock();}};
  const resetDirectory=()=>{directory.current=[];allRows.current=[];findingIds.current=new Set();rowIds.current=new Set();seenCursors.current=new Set();draftValues.current=new Map();setPages([]);setPageIndex(0);setDrafts(new Map());setValidCount(0);};
  const failed=(problem:unknown)=>{
    setError(problemMessage(problem));if(problem instanceof ApiError&&staleCodes.includes(problem.code)){setNeedsReread(true);callbacks.current.onStale();}
    if(problem instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN','PRINCIPAL_BINDING_MISSING'].includes(problem.code))callbacks.current.onFailure(problem);
  };
  const readContext=async(query:EditorialComplianceQuery):Promise<void>=>{
    const parsed=EditorialComplianceQuerySchema.safeParse(query);if(!parsed.success){failed(new ApiError('INVALID_REQUEST'));return;}if(queryKey(parsed.data)!==selectedKey.current)return;
    const ticket=beginRead();if(!ticket)return;loaded.current=null;contextKey.current='';setContext(null);setReceipt(null);resetDirectory();setError('');setNotice('');
    try{const value=await client.editorialComplianceContext(projectId,parsed.data,expectedTenantId,ticket.controller.signal);if(!current(ticket))return;loaded.current=value;contextKey.current=ticket.selectionKey;setContext(value);setNeedsReread(false);}catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}
  };
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();readEpoch.current++;postEpoch.current++;readBusy.current=false;if(!pending.current&&!writeBusy.current)syncLock();};},[]);
  useEffect(()=>{if(!active)cancelRead();},[active]);
  // The parent chooses a target explicitly. A target change invalidates both its old pages and its unfrozen drafts.
  useEffect(()=>{
    if(pending.current||writeBusy.current)return;cancelRead();loaded.current=null;contextKey.current='';setContext(null);setReceipt(null);resetDirectory();setNeedsReread(false);setError('');setNotice('');
    if(selected.current&&!blocked&&visible.current)void readContext(selected.current);
  },[selectionKey]);
  const readNext=async():Promise<void>=>{
    const source=loaded.current,last=directory.current.at(-1);if(!source||needsReread||contextKey.current!==selectedKey.current||last?.value.nextCursor===null)return;
    const query:EditorialPageQuery={kind:'compliance',runId:source.runId,expectedReportDigest:source.reportDigest,section:source.target.kind==='literal'?'literal_findings':'findings',limit:20,...(source.target.kind==='model'?{batchIndex:source.target.index}:{}),...(last?.value.nextCursor?{cursor:last.value.nextCursor}:{})};
    const ticket=beginRead();if(!ticket)return;setError('');setNotice('');
    try{
      const value=await client.editorialPage(projectId,query,expectedTenantId,ticket.controller.signal);if(!current(ticket)||loaded.current!==source)return;
      const offset=allRows.current.length,end=offset+value.items.length;
      if(value.availability!=='ready'||value.sliceDigest!==source.findingSliceDigest||value.total!==source.total||value.items.length>20||end>source.total||(value.nextCursor===null?end!==source.total:value.items.length===0||end>=source.total)||value.nextCursor!==null&&seenCursors.current.has(value.nextCursor))throw new ApiError('BAD_RESPONSE');
      const batchFindingIds=new Set<string>(),batchRowIds=new Set<string>();
      for(const [index,row] of value.items.entries()){
        if(row.index!==offset+index||!EditorialComplianceDispositionSchema.shape.findingId.safeParse(row.label).success||findingIds.current.has(row.label)||batchFindingIds.has(row.label)||rowIds.current.has(row.id)||batchRowIds.has(row.id))throw new ApiError('BAD_RESPONSE');batchFindingIds.add(row.label);batchRowIds.add(row.id);
      }
      if(value.nextCursor!==null)seenCursors.current.add(value.nextCursor);
      for(const findingId of batchFindingIds)findingIds.current.add(findingId);for(const rowId of batchRowIds)rowIds.current.add(rowId);
      allRows.current.push(...value.items);directory.current=[...directory.current,{value,query}];setPages(directory.current);setPageIndex(directory.current.length-1);
    }catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}
  };
  const editDraft=(findingId:string,patch:Partial<Draft>)=>{
    if(!visible.current||blocked||needsReread||pending.current||readBusy.current||writeBusy.current||!canReview||!loaded.current?.canReview||loaded.current.recordedReview||!findingIds.current.has(findingId))return;
    const before=draftValues.current.get(findingId)??{decision:'',reason:''},after={...before,...patch};
    const wasValid=EditorialComplianceDispositionSchema.safeParse({findingId,...before}).success,isValid=EditorialComplianceDispositionSchema.safeParse({findingId,...after}).success;
    const next=new Map(draftValues.current);next.set(findingId,after);draftValues.current=next;setDrafts(next);setValidCount(count=>count+Number(isValid)-Number(wasValid));
  };
  const exportFinding=async(view:DirectoryPage,row:Row):Promise<void>=>{
    if(!directory.current.includes(view)||!view.value.items.includes(row)||needsReread)return;const ticket=beginRead();if(!ticket)return;setError('');setNotice('正在读取并核对完整原发现，成功后才交给浏览器下载。');
    const query:EditorialValueQuery={...view.query,index:row.index,expectedDigest:row.record.digest,expectedSliceDigest:view.value.sliceDigest};delete query.cursor;delete query.limit;
    try{const blob=await readEditorialValue(client,projectId,expectedTenantId,query,row.record,ticket.controller.signal,()=>current(ticket));if(!current(ticket))return;const url=URL.createObjectURL(blob);try{const link=document.createElement('a');link.href=url;link.download=`compliance-finding-${view.query.runId}-${row.index}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}setNotice('完整原发现已核对并交给浏览器下载；下载不表示已审或已处置。');}catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}
  };
  const freeze=()=>{
    const source=loaded.current,last=directory.current.at(-1);
    if(!alive.current||!visible.current||blocked||needsReread||pending.current||readBusy.current||writeBusy.current||!canReview||!source?.canReview||source.recordedReview||source.reason!=='available'||contextKey.current!==selectedKey.current)return;
    if(!last||last.value.nextCursor!==null||allRows.current.length!==source.total||findingIds.current.size!==source.total||rowIds.current.size!==source.total){failed(new ApiError('INVALID_REQUEST'));return;}
    try{
      const dispositions=allRows.current.map((row,index)=>{const draft=draftValues.current.get(row.label);if(row.index!==index||!draft)throw new ApiError('INVALID_REQUEST');return {findingId:row.label,decision:draft.decision,reason:draft.reason};});
      const copied=snapshotJson({kind:'compliance',runId:source.runId,target:source.target,resultDigest:source.resultDigest,dispositions},EDITORIAL_COMPLIANCE_COMMAND_BYTES,65536),parsed=EditorialComplianceCommandSchema.safeParse(copied);
      if(!parsed.success||parsed.data.dispositions.length!==source.total)throw new ApiError('INVALID_REQUEST');
      for(const item of parsed.data.dispositions)Object.freeze(item);Object.freeze(parsed.data.dispositions);Object.freeze(parsed.data.target);Object.freeze(parsed.data);
      unknown.current=false;setReceipt(null);setPhase('confirm');setError('');setNotice('');publish(parsed.data);
    }catch(problem){failed(problem instanceof JsonBoundaryError?new ApiError(problem.code):problem);}
  };
  const send=async(retry=false):Promise<void>=>{
    const command=pending.current,source=loaded.current;if(!command||!alive.current||!visible.current||writeBusy.current||readBusy.current)return;
    if(retry?phase!=='uncertain':phase!=='confirm'||blocked||!canReview||!source?.canReview||source.recordedReview!==null||needsReread)return;
    cancelRead();writeBusy.current=true;setWriting(true);setPhase('sending');syncLock();setError('');setNotice('');const operation=++postEpoch.current;
    try{const saved=await client.editorialComplianceReview(projectId,command,expectedTenantId,expectedUserId);if(!alive.current||operation!==postEpoch.current)return;setReceipt(saved);setNeedsReread(true);publish(null);setNotice('已取得原 advisory 人审处置记录；不代表法律通过、阶段推进或原生采用。');try{callbacks.current.onRecorded(saved);}catch{setError('原人审回执已确认；父报告提示未完成，请保留回执后明确重读。');}}
    catch(problem){if(!alive.current||operation!==postEpoch.current)return;const code=problem instanceof ApiError?problem.code:'UNKNOWN';if(unknown.current||!knownRejections.includes(code)){unknown.current=true;setPhase('uncertain');}else setPhase('rejected');failed(problem);}
    finally{if(alive.current&&operation===postEpoch.current){writeBusy.current=false;setWriting(false);syncLock();}}
  };
  const discard=()=>{if(!pending.current||writeBusy.current||unknown.current)return;publish(null);setNeedsReread(true);setError('');setNotice('已手动放弃原冻结命令；准备新的处置前须明确重读上下文和全部目录。');};
  const exportPending=()=>{if(!pending.current)return;try{exportEditorialCompliancePending(projectId,pending.current);}catch{setError('无法导出可靠的原命令；原待处理数据仍保留。');}};
  const complete=!!context&&pages.length>0&&pages.at(-1)?.value.nextCursor===null&&allRows.current.length===context.total&&findingIds.current.size===context.total;
  const canFreeze=active&&!blocked&&!needsReread&&!reading&&!writing&&!entry&&canReview&&context?.canReview&&!context.recordedReview&&complete&&validCount===context.total;
  const disabledDraft=!active||blocked||needsReread||reading||writing||!!entry||!canReview||!context?.canReview||!!context.recordedReview,currentPage=pages[pageIndex];
  const pendingCounts=entry?entry.dispositions.reduce((counts,item)=>({...counts,[item.decision]:counts[item.decision]+1}),{confirm:0,dismiss:0,needs_expert:0}):null;
  return <section className="editorial-compliance-pane" aria-label="原合规 target 人工处置"><header className="editorial-compliance-heading"><div><p>ADVISORY / FINDING BY FINDING</p><h2>逐条判断，保留原处置。</h2></div><span>{canReview?'人审保存入口':'只读身份 / 保存未开启'}</span></header><p className="editorial-compliance-caption">同一原 target 的每一条实际发现都须明确选择 confirm / dismiss / needs_expert 并填写理由。没有默认处置，也不会以一页代替全部目录。</p>
    {error&&<p className="editorial-compliance-error" role="alert">{error}</p>}{notice&&<p className="editorial-compliance-notice" role="status">{notice}</p>}{needsReread&&<p className="editorial-compliance-caption">当前展示保留原上下文；准备新的处置需要明确重读报告、上下文与目录。结果未知的原命令仍可原体重试。</p>}
    {entry&&<section className="editorial-compliance-pending"><h3>{phase==='confirm'?'再次确认已冻结的完整处置':phase==='sending'?'正在保存原处置':phase==='uncertain'?'原处置结果尚未确认':'原命令已被明确拒绝'}</h3><Rows rows={[
      ['原 runId / target',`${entry.runId} / ${targetLabel(entry.target)}`],['原 resultDigest',<code>{entry.resultDigest}</code>],['完整实际发现数量',entry.dispositions.length],['明确处置计数',pendingCounts?`confirm ${pendingCounts.confirm} / dismiss ${pendingCounts.dismiss} / needs_expert ${pendingCounts.needs_expert}`:'无'],
    ]}/><p>每条原 findingId、处置与原理由已冻结。确认保存的只是 advisory 人审记录，不代表法律放行、成片通过或阶段推进。</p>{phase==='uncertain'&&<p>先前结果未知；后续重试被明确拒绝也不能证明首次未保存。原命令继续保留，不换键、不删行或改写理由。</p>}<div className="editorial-compliance-actions">{phase==='confirm'&&<button type="button" disabled={!active||writing||blocked||!canReview||needsReread||!context?.canReview} onClick={()=>{void send();}}>明确确认保存全部原处置</button>}{phase==='uncertain'&&<button type="button" disabled={!active||writing||reading} onClick={()=>{void send(true);}}>重试完全相同的原命令</button>}<button type="button" onClick={exportPending}>手动导出完整原待处理命令</button>{!unknown.current&&phase!=='sending'&&<button type="button" disabled={writing} onClick={discard}>手动放弃此冻结命令</button>}</div><FullJson label="完整冻结命令 JSON（含全部原理由）" value={entry}/></section>}
    {!context&&!entry&&<p className="editorial-compliance-empty">{reading?'正在读取所选原 target 的真实上下文。':selection?'尚未取得可靠上下文，请明确读取。':'请从父合规报告选择 literal 或某个真实模型批次；不会扫描或补造发现。'}</p>}
    {selection&&!entry&&<div className="editorial-compliance-actions"><button type="button" disabled={!active||blocked||reading||writing} onClick={()=>{if(selected.current)void readContext(selected.current);}}>明确重读上下文（清空未冻结目录与草稿）</button></div>}
    {context&&<section className="editorial-compliance-context"><div className="editorial-compliance-title"><h3>{targetLabel(context.target)}</h3><span>{context.reason}</span></div><Rows rows={[
      ['原 runId',<code>{context.runId}</code>],['原发现 total',context.total],['来源 currentness',context.sourceCurrentness],['服务端 canReview',String(context.canReview)],['当前用户',<code>{expectedUserId}</code>],['原 resultDigest',<code>{context.resultDigest}</code>],['原 findingSliceDigest',<code>{context.findingSliceDigest}</code>],
    ]}/><p className="editorial-compliance-state">{reasons[context.reason]}</p><details><summary>原运行 / 来源 / 报告元信息摘要</summary><Rows rows={[
      ['runDigest',<code>{context.runDigest}</code>],['sourceDigest',<code>{context.sourceDigest}</code>],['reportDigest · 元信息 / 状态摘要',<code>{context.reportDigest}</code>],['legalClearance / advancesStage',`${context.legalClearance} / ${context.advancesStage}`],
    ]}/></details>{context.recordedReview&&<section className="editorial-compliance-existing"><h4>原 target 已有历史人审记录 · 不可覆盖</h4><Rows rows={[
      ['实际 actorId / at',`${context.recordedReview.actorId} / ${context.recordedReview.at}`],['原处置数量',context.recordedReview.total],['原记录 digest',<code>{context.recordedReview.digest}</code>],['原 resultDigest',<code>{context.recordedReview.resultDigest}</code>],
    ]}/><RecordReference label="已存 advisory 人审记录" value={context.recordedReview.record}/></section>}
      <div className="editorial-compliance-progress"><strong>实际目录已接收 {allRows.current.length} / {context.total}</strong><span>已填有效处置 {validCount} / {context.total}</span><small>接收或填写计数不等于全文已读、法律通过或整体审阅完成。未接收 {Math.max(0,context.total-allRows.current.length)} 条。</small></div><div className="editorial-compliance-actions"><button type="button" disabled={!active||blocked||reading||writing||!!entry||needsReread||complete} onClick={()=>{void readNext();}}>{pages.length?'明确读取下一页实际发现':'明确读取首个目录页（最多 20 行）'}</button><span>只使用原服务端游标；完整目录接收后才允许冻结。</span></div>{context.total===0&&<p className="editorial-compliance-caption">该 target 声明 0 条发现；仍需明确读取空目录以核对，再可提交空处置。零发现不代表法律放行或无需人工审阅。</p>}
      {currentPage&&<><div className="editorial-compliance-page"><span>本地目录页 {pageIndex+1} / {pages.length} · 本页 {currentPage.value.items.length} 条</span><code>sliceDigest: {currentPage.value.sliceDigest}</code></div>{currentPage.value.items.map(row=><FindingCard key={`${row.index}:${row.id}`} row={row} draft={drafts.get(row.label)??{decision:'',reason:''}} disabled={disabledDraft} onDraft={patch=>editDraft(row.label,patch)} onDownload={()=>{void exportFinding(currentPage,row);}} downloadDisabled={!active||blocked||needsReread||reading||writing||!!entry}/>)}<nav className="editorial-compliance-pagination" aria-label="已接收发现目录分页"><button type="button" disabled={!active||reading||writing||pageIndex===0} onClick={()=>setPageIndex(index=>Math.max(0,index-1))}>上一已接收页</button><button type="button" disabled={!active||reading||writing||pageIndex+1>=pages.length} onClick={()=>setPageIndex(index=>Math.min(pages.length-1,index+1))}>下一已接收页</button></nav></>}
      {!entry&&<button type="button" className="editorial-compliance-freeze" disabled={!canFreeze} onClick={freeze}>冻结完整原 target 的逐条处置，进入确认</button>}
    </section>}
    {receipt&&<section className="editorial-compliance-receipt"><p>ORIGINAL ADVISORY / 历史人审回执</p><h3>原处置已有可靠记录</h3><Rows rows={[
      ['原 runId / target',`${receipt.runId} / ${targetLabel(receipt.target)}`],['实际 actorId / at',`${receipt.actorId} / ${receipt.at}`],['原 total',receipt.total],['原 resultDigest',<code>{receipt.resultDigest}</code>],['原 decisionDigest',<code>{receipt.decisionDigest}</code>],['原记录 digest',<code>{receipt.digest}</code>],['原 runDigest',<code>{receipt.runDigest}</code>],['sourceStatus',receipt.sourceStatus],['legalClearance / mediaQualityVerified / advancesStage',`${receipt.legalClearance} / ${receipt.mediaQualityVerified} / ${receipt.advancesStage}`],
    ]}/><p>回执只证明原作者在原时间保存了这份 advisory 人审处置，不表示法律放行、阶段推进、正文采用或成片质量通过。</p><RecordReference label="原 advisory 人审记录" value={receipt.record}/><FullJson label="完整原回执 JSON" value={receipt}/></section>}
  </section>;
}
