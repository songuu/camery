import {useEffect,useRef,useState} from 'react';
import {SharedCandidateSelectionAddressSchema} from '@camery/ir/shared-candidate-http';
import type {SharedCandidateSummary,SharedCandidateDetail,SharedCandidateSourceKind,SharedCandidateCompareSelector,SharedCandidateCatalogQuery,SharedCandidateCompareQuery,SharedCandidateDifference,SharedCandidateValueReference,SharedCandidateEvidencePage} from '@camery/ir/shared-candidates';
import type {WorkbenchPreviewResult,WorkbenchCandidateDetail} from '@camery/ir/workbench';
import {ApiClient,ApiError} from './api.js';
import {readSharedCandidateValue} from './shared-candidate-download.js';
import {CandidateFieldDifferences} from './CandidateFieldDifferences.js';
import {readSharedCandidateObjectPair,type CandidateObjectPair} from './shared-candidate-field-read.js';
import {compareLoadedJsonFields,type CandidateFieldComparison} from './shared-candidate-field-diff.js';
import {SharedDirectorPlanReview} from './DirectorPlanReview.js';
import {SharedBlockingPlanReview} from './BlockingPlanReview.js';
import {captureProductionNativeReference,productionNativeDetailMatches,type ScreenplayProductionNativeNavigation} from './screenplay-production-native-navigation.js';
import {exportSharedSelectionPending,type SharedSelectionPending} from './shared-selection-pending.js';
import {SharedCandidateDecisionPane} from './SharedCandidateDecisionPane.js';
import type {SharedDecisionPending} from './shared-decision-pending.js';
import type {CandidateReceipt} from '@camery/ir/candidate-receipts';
import {ScreenplayLedgerPane,type ScreenplayLedgerSelection} from './ScreenplayLedgerPane.js';
import type {ScreenplayLedgerPending} from './screenplay-ledger-pending.js';
import type {ScreenplayLedgerReviewPending} from './screenplay-ledger-review-pending.js';
import type {LedgerNativePending} from './ledger-native-pending.js';
import type {ContinuityNextNavigation} from '@camery/ir/continuity-next-episode';
import type {QualityNativeSourceResult} from '@camery/ir/quality-launch';
import type {ComplianceNativeSourceResult} from '@camery/ir/compliance-launch';
import {createTrendCandidateHandoff,trendCandidateHeadMatches,type TrendCandidateHandoff} from './trend-candidate-handoff.js';
import './trend-candidate-handoff-styles.css';
import './version-compare-styles.css';
import {captureAnchorCandidateNavigation,type AnchorCandidateNavigation} from './anchor-native-pending.js';
import {captureDirectorCatalogReadback} from './director-candidate-readback.js';
import type {DirectorReadbackTarget} from './director-plan-readback.js';
import {candidateSourceName} from './workbench/agent/candidate-origin.js';
import {WorkbenchAgentChangePreview} from './workbench/agent/ChangePreview.js';
import {WorkbenchCompensationProvenance} from './workbench/agent/CompensationProvenance.js';
import {captureCompensationTarget,type CompensationTarget} from './workbench/agent/undo-data.js';

interface Props{client:ApiClient;generation:number;projectId:string;expectedTenantId:string;expectedUserId:string;active:boolean;incomingAnchorCandidate?:AnchorCandidateNavigation;externalScreenplayCandidateId?:string|undefined;incomingProductionNative?:ScreenplayProductionNativeNavigation;initialLedgerPending?:ScreenplayLedgerPending|undefined;initialLedgerReviewPending?:ScreenplayLedgerReviewPending|undefined;initialLedgerNativePending?:LedgerNativePending|undefined;onLedgerNativePendingChange:(entry:LedgerNativePending|null)=>void;onLedgerReviewPendingChange:(entry:ScreenplayLedgerReviewPending|null)=>void;onLedgerPendingChange:(entry:ScreenplayLedgerPending|null)=>void;onFailure:(problem:unknown)=>void;onPendingChange:(entry:SharedSelectionPending|null)=>void;onDecisionPendingChange:(entry:SharedDecisionPending|null)=>void;onNavigateNext:(target:ContinuityNextNavigation)=>void;onQualitySource?:(reference:QualityNativeSourceResult)=>void;onComplianceSource?:(reference:ComplianceNativeSourceResult)=>void;onCompensation?:(target:CompensationTarget)=>void;onDirectorReadback?:((target:DirectorReadbackTarget)=>void)|undefined;onTrendCandidate?:(selection:Readonly<TrendCandidateHandoff>)=>void}
type Caps=Awaited<ReturnType<ApiClient['sharedCandidateCapabilities']>>;
type Head=Awaited<ReturnType<ApiClient['getWorkbenchState']>>;
type Catalog=Awaited<ReturnType<ApiClient['sharedCandidateCatalog']>>;
type Comparison=Awaited<ReturnType<ApiClient['sharedCandidateCompare']>>;
type Section=SharedCandidateEvidencePage['section'];
type Operation=Extract<SharedCandidateEvidencePage,{section:'operations'}>['items'][number];
interface Page<T>{value:T;cursors:Array<string|undefined>;index:number}
interface CatalogPage extends Page<Catalog>{query:SharedCandidateCatalogQuery}
interface ComparePage extends Page<Comparison>{query:SharedCandidateCompareQuery}
type FieldView=ComparePage|Extract<SharedCandidateEvidencePage,{section:'differences'}>;
type Phase='previewing'|'previewed'|'preview_failed'|'sending'|'uncertain'|'conflict'|'rejected';
interface Ticket{epoch:number;controller:AbortController}
const sourceNames:Record<SharedCandidateSourceKind,string>={manual:'编辑候选',development:'故事开发',outline:'改编大纲',screenplay:'剧本候选',unmanaged:'未托管原生候选'};
const sourceStates={current:'来源已校验',stale:'来源已过期',unavailable:'来源不可用',pending:'来源待生成',unchecked:'来源未校验（目录）'} as const;
const sectionNames:Record<Section,string>={operations:'原操作',differences:'正文差异',issues:'问题',warnings:'警告'};
const conflictCodes=['CONFLICT','SNAPSHOT_STALE','WRITE_VERSION_CONFLICT'];
function message(problem:unknown):string{
  const code=problem instanceof ApiError?problem.code:'UNKNOWN';
  return ({UNAUTHENTICATED:'会话已失效，请重新连接工作区。',FORBIDDEN:'当前身份没有读取或准备局部候选的权限。',CONFLICT:'基线、来源或比较能力不再满足要求，请明确重读；跨 Schema 比较暂不支持。',SNAPSHOT_STALE:'正式快照已变化，请明确重读。',WRITE_VERSION_CONFLICT:'写版本已变化，请明确重读。',NOT_FOUND:'候选或比较对象已不存在，请重读目录。',INVALID_REQUEST:'选择或命令格式不符合当前协议。',INVALID_INPUT:'服务未接受当前选择。',INPUT_LIMIT:'内容超出本次读取或准备预算，未截断为完整结果。',SOURCE_LIMIT:'完整值超过下载预算，未导出截断文件。',BAD_RESPONSE:'响应绑定或完整性检查未满足要求，不能确认本次结果。',NETWORK_FAILED:'连接中断，本次结果尚未确认。',TIMEOUT:'响应超时，本次结果尚未确认。',STORAGE_FAILED:'共享候选服务暂不可用；写操作结果尚未确认。',SOURCE_POLICY_MISSING:'该来源暂不支持当前操作。',PROJECT_BINDING_MISSING:'业务项目尚未关联原生项目。'} as Record<string,string>)[code]??'暂时无法得到可靠结果，请保留原命令后重试。';
}
function sameHead(value:{projectId:string;snapshotRevision:number;writeVersion:number},head:Head){
  if(value.projectId!==head.projectId)throw new ApiError('BAD_RESPONSE');
  if(value.snapshotRevision!==head.snapshotRevision||value.writeVersion!==head.writeVersion)throw new ApiError('CONFLICT');
}
function expectation(head:Head){return {expectedSnapshotRevision:head.snapshotRevision,expectedWriteVersion:head.writeVersion};}
function selectorValue(value:SharedCandidateCompareSelector){return value.kind==='head'?'head':`${value.kind}:${value.candidateId}`;}
function selector(value:string):SharedCandidateCompareSelector{
  if(value==='head')return {kind:'head'};const [kind,candidateId]=value.split(':');
  if((kind!=='candidate'&&kind!=='base')||!candidateId)throw new ApiError('INVALID_REQUEST');return {kind,candidateId};
}
function changeId():string{
  const now=Date.now();if(!Number.isSafeInteger(now)||now<0||now>281474976710655)throw new ApiError('INVALID_REQUEST');
  let value=BigInt(now);for(const byte of crypto.getRandomValues(new Uint8Array(10)))value=value*256n+BigInt(byte);
  const alphabet='0123456789ABCDEFGHJKMNPQRSTVWXYZ';let result='';for(let index=0;index<26;index++){result=alphabet[Number(value&31n)]+result;value>>=5n;}return result;
}
function saveBlob(blob:Blob,name:string){const url=URL.createObjectURL(blob);try{const link=document.createElement('a');link.href=url;link.download=name;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}
function Difference({row,busy,onDownload,completeFields,completeObjects,onReadCompleteFields}:{row:SharedCandidateDifference;busy:boolean;onDownload:(side:'before'|'after',reference:SharedCandidateValueReference)=>void;completeFields?:CandidateFieldComparison|undefined;completeObjects?:CandidateObjectPair|undefined;onReadCompleteFields?:(()=>void)|undefined}){
  return <article className="version-difference"><header><strong>{row.collection}</strong><span>{row.kind}</span><code>{row.id}</code></header><SharedDirectorPlanReview row={row} busy={busy} objects={completeObjects} onRead={onReadCompleteFields}/><SharedBlockingPlanReview row={row} busy={busy} objects={completeObjects} onRead={onReadCompleteFields}/><CandidateFieldDifferences row={row} busy={busy} completeFields={completeFields} onReadCompleteFields={onReadCompleteFields}/><div>{(['before','after'] as const).map(side=>{const value=row[side];return <section key={side}><h4>{side==='before'?'左侧 / before':'右侧 / after'}</h4>{value?<><p>{value.byteLength.toLocaleString()} UTF-8 bytes · {value.encoding==='inline'?'完整内联 JSON':'完整值需分块读取'}</p><code className="version-digest">{value.digest}</code>{value.encoding==='inline'?<pre>{JSON.stringify(value.value,null,2)}</pre>:<p className="version-deferred">原行只携带其摘要与长度；完整原值可用于上方字段阅读，或另行下载原 JSON。</p>}<button type="button" disabled={busy} onClick={()=>onDownload(side,value)}>读取并核对完整值后导出 JSON</button></>:<p>该侧没有此对象。</p>}</section>;})}</div></article>;
}
function Pagination({page,next,busy,onPrevious,onNext}:{page:number;next:string|null;busy:boolean;onPrevious:()=>void;onNext:()=>void}){
  return <nav className="version-pagination" aria-label="结果分页"><button type="button" disabled={busy||page===0} onClick={onPrevious}>上一页</button><span>第 {page+1} 页</span><button type="button" disabled={busy||next===null} onClick={onNext}>下一页</button></nav>;
}

export function VersionComparePane(props:Props){
  const context=useRef({client:props.client,generation:props.generation,projectId:props.projectId,tenantId:props.expectedTenantId,userId:props.expectedUserId,key:0});
  if(context.current.client!==props.client||context.current.generation!==props.generation||context.current.projectId!==props.projectId||context.current.tenantId!==props.expectedTenantId||context.current.userId!==props.expectedUserId)context.current={client:props.client,generation:props.generation,projectId:props.projectId,tenantId:props.expectedTenantId,userId:props.expectedUserId,key:context.current.key+1};
  return <VersionCompareSession key={context.current.key} {...props}/>;
}
function VersionCompareSession({client,generation,projectId,expectedTenantId,expectedUserId,active,incomingAnchorCandidate,externalScreenplayCandidateId,incomingProductionNative,initialLedgerPending,initialLedgerReviewPending,initialLedgerNativePending,onLedgerNativePendingChange,onLedgerReviewPendingChange,onLedgerPendingChange,onFailure,onPendingChange,onDecisionPendingChange,onNavigateNext,onQualitySource,onComplianceSource,onTrendCandidate,onCompensation,onDirectorReadback}:Props){
  const [caps,setCaps]=useState<Caps|null>(null),[head,setHead]=useState<Head|null>(null),[catalog,setCatalog]=useState<CatalogPage|null>(null),[pool,setPool]=useState<SharedCandidateSummary[]>([]);
  const [sourceFilter,setSourceFilter]=useState<SharedCandidateSourceKind|''>(''),[runFilter,setRunFilter]=useState(''),[detail,setDetail]=useState<SharedCandidateDetail|null>(null),[section,setSection]=useState<Section>('operations'),[evidence,setEvidence]=useState<Page<SharedCandidateEvidencePage>|null>(null);
  const [left,setLeft]=useState<SharedCandidateCompareSelector>({kind:'head'}),[right,setRight]=useState<SharedCandidateCompareSelector>({kind:'head'}),[comparison,setComparison]=useState<ComparePage|null>(null);
  const [loadedFields,setLoadedFields]=useState<{view:FieldView;row:SharedCandidateDifference;value:CandidateFieldComparison;objects?:CandidateObjectPair}|null>(null);
  const fieldViews=useRef({head,comparison,evidence:evidence?.value,detail});fieldViews.current={head,comparison,evidence:evidence?.value,detail};
  const [operationIds,setOperationIds]=useState<Set<string>>(()=>new Set()),[entry,setEntry]=useState<SharedSelectionPending|null>(null),[phase,setPhase]=useState<Phase>('previewed'),[preview,setPreview]=useState<WorkbenchPreviewResult|null>(null),[prepared,setPrepared]=useState<WorkbenchCandidateDetail|null>(null);
  const [reading,setReading]=useState(false),[writing,setWriting]=useState(false),[stale,setStale]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [decisionLocked,setDecisionLocked]=useState(false);const decisionLock=useRef(false);
  const lockDecision=(value:boolean)=>{decisionLock.current=value;setDecisionLocked(value);};
  const [ledgerLocked,setLedgerLocked]=useState(!!initialLedgerPending||!!initialLedgerReviewPending||!!initialLedgerNativePending),ledgerLock=useRef(!!initialLedgerPending||!!initialLedgerReviewPending||!!initialLedgerNativePending),[ledgerSelection,setLedgerSelection]=useState<ScreenplayLedgerSelection|null>(null),[adoptionReceipt,setAdoptionReceipt]=useState<CandidateReceipt|null>(null);
  const lockLedger=(value:boolean)=>{ledgerLock.current=value;setLedgerLocked(value);};
  const alive=useRef(true),visible=useRef(active),failure=useRef(onFailure),notify=useRef(onPendingChange),pending=useRef<SharedSelectionPending|null>(null),controller=useRef<AbortController|null>(null),epoch=useRef(0),postEpoch=useRef(0),inPost=useRef(false),wasUnknown=useRef(false),operations=useRef(new Map<string,Operation>());
  visible.current=active;failure.current=onFailure;notify.current=onPendingChange;
  const publish=(value:SharedSelectionPending|null)=>{pending.current=value;setEntry(value);notify.current(value);};
  const cancelRead=()=>{controller.current?.abort();controller.current=null;epoch.current++;if(alive.current)setReading(false);};
  const begin=(frozen=false,capability=false):Ticket|null=>{if(!alive.current||!visible.current||inPost.current||decisionLock.current||ledgerLock.current&&!capability||pending.current&&!frozen)return null;cancelRead();const request=new AbortController();controller.current=request;setReading(true);return {epoch:epoch.current,controller:request};};
  const current=(ticket:Ticket)=>alive.current&&visible.current&&epoch.current===ticket.epoch&&!ticket.controller.signal.aborted;
  const finish=(ticket:Ticket)=>{if(current(ticket))setReading(false);};
  const clearViews=()=>{setCatalog(null);setPool([]);setDetail(null);setLedgerSelection(null);setAdoptionReceipt(null);setEvidence(null);setComparison(null);setLoadedFields(null);setOperationIds(new Set());operations.current.clear();setLeft({kind:'head'});setRight({kind:'head'});};
  const failed=(problem:unknown)=>{
    if(problem instanceof ApiError&&(conflictCodes.includes(problem.code)||problem.code==='BAD_RESPONSE')){clearViews();setPreview(null);setStale(true);}
    setError(message(problem));if(problem instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN'].includes(problem.code))failure.current(problem);
  };
  const loadCapabilities=async():Promise<void>=>{const ticket=begin(false,true);if(!ticket)return;setError('');try{const value=await client.sharedCandidateCapabilities(projectId,ticket.controller.signal);if(current(ticket))setCaps(value);}catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();epoch.current++;postEpoch.current++;};},[]);
  useEffect(()=>{if(!active){cancelRead();if(pending.current&&phase==='previewing')setPhase('preview_failed');}else if(caps===null)void loadCapabilities();},[active]);
  const remember=(items:SharedCandidateSummary[])=>setPool(previous=>{const rows=new Map(previous.map(item=>[item.candidateId,item]));for(const item of items)rows.set(item.candidateId,item);return [...rows.values()];});
  const reload=async():Promise<void>=>{
    if(!caps?.enabled||pending.current)return;const ticket=begin();if(!ticket)return;setError('');setNotice('');
    try{
      const state=await client.getWorkbenchState(projectId,ticket.controller.signal);if(!current(ticket))return;
      const query:SharedCandidateCatalogQuery={...expectation(state),limit:20,...(sourceFilter?{sourceKind:sourceFilter}:{}),...(runFilter.trim()?{runId:runFilter.trim()}:{})};
      const value=await client.sharedCandidateCatalog(projectId,query,ticket.controller.signal);if(!current(ticket))return;sameHead(value,state);
      clearViews();setHead(state);setCatalog({value,query,cursors:[undefined],index:0});setPool(value.items);setStale(false);
    }catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}
  };
  const catalogPage=async(cursor:string|undefined,cursors:Array<string|undefined>,index:number):Promise<void>=>{
    if(!catalog||!head)return;const ticket=begin();if(!ticket)return;
    const base=catalog.query,query:SharedCandidateCatalogQuery={...expectation(head),limit:20,...(base.sourceKind?{sourceKind:base.sourceKind}:{}),...(base.runId?{runId:base.runId}:{}),...(cursor?{cursor}:{})};
    try{const value=await client.sharedCandidateCatalog(projectId,query,ticket.controller.signal);if(!current(ticket))return;sameHead(value,head);setCatalog({value,query,cursors,index});remember(value.items);}catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}
  };
  const readDetail=async(candidate:SharedCandidateSummary):Promise<void>=>{
    if(!head||stale)return;const ticket=begin();if(!ticket)return;setDetail(null);setLedgerSelection(null);setAdoptionReceipt(null);setEvidence(null);setOperationIds(new Set());operations.current.clear();setError('');
    try{const value=await client.sharedCandidateDetail(projectId,{candidateId:candidate.candidateId,sourceKind:candidate.source.kind,...expectation(head)},ticket.controller.signal);if(!current(ticket))return;sameHead(value,head);setDetail(value);}catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}
  };
  const external=useRef(externalScreenplayCandidateId);external.current=externalScreenplayCandidateId;
  const anchorNative=useRef(incomingAnchorCandidate);anchorNative.current=incomingAnchorCandidate;
  const readAnchorNative=async()=>{
    const navigation=anchorNative.current;if(!navigation||!caps?.enabled||pending.current||decisionLock.current||ledgerLock.current||inPost.current)return;
    const ticket=begin();if(!ticket)return;const same=()=>current(ticket)&&anchorNative.current===navigation;setError('');setNotice('');
    try{
      const {sequence:ignoredSequence,...raw}=navigation;void ignoredSequence;const reference=captureAnchorCandidateNavigation(raw);
      if(reference.tenantId!==expectedTenantId||reference.userId!==expectedUserId||reference.projectId!==projectId)throw new ApiError('BAD_RESPONSE');
      const actual=await client.getWorkbenchState(projectId,ticket.controller.signal);if(!same())return;if(actual.projectId!==reference.nativeProjectId)throw new ApiError('CONFLICT');
      const value=await client.sharedCandidateDetail(projectId,{candidateId:reference.candidateId,sourceKind:'manual',...expectation(actual)},ticket.controller.signal);if(!same())return;
      sameHead(value,actual);if(!value.managed||value.source.kind!=='manual'||value.applicationId!==reference.applicationId)throw new ApiError('BAD_RESPONSE');
      clearViews();setPreview(null);setPrepared(null);setHead(actual);setDetail(value);remember([value]);setRight({kind:'candidate',candidateId:value.candidateId});setStale(false);setNotice('已读取同一原生项目与原请求键的实际编辑候选。请明确读取完整差异后另行采用；没有自动写入。');
    }catch(problem){if(same())failed(problem);}finally{finish(ticket);}
  };
  const productionNative=useRef(incomingProductionNative);productionNative.current=incomingProductionNative;
  const readProductionNative=async()=>{
    const navigation=productionNative.current;if(!navigation||!caps?.enabled||pending.current||decisionLock.current||ledgerLock.current||inPost.current)return;
    const ticket=begin();if(!ticket)return;setError('');setNotice('');
    const sameNavigation=()=>current(ticket)&&productionNative.current===navigation;
    try{
      const reference=captureProductionNativeReference(navigation.reference);
      if(reference.tenantId!==expectedTenantId||reference.projectKey!==projectId||reference.subjectId!==expectedUserId)throw new ApiError('BAD_RESPONSE');
      const actual=await client.getWorkbenchState(projectId,ticket.controller.signal);if(!sameNavigation())return;
      if(actual.projectId!==reference.nativeProjectId)throw new ApiError('CONFLICT');
      const value=await client.sharedCandidateDetail(projectId,{candidateId:reference.nativeCandidateId,sourceKind:'screenplay',...expectation(actual)},ticket.controller.signal);if(!sameNavigation())return;
      sameHead(value,actual);if(!productionNativeDetailMatches(reference,value))throw new ApiError('BAD_RESPONSE');
      clearViews();setPreview(null);setPrepared(null);setHead(actual);setDetail(value);remember([value]);setRight({kind:'candidate',candidateId:value.candidateId});setStale(false);
      setNotice('已读取同一原生项目／分集及原来源候选／运行的实际详情。采用、原事务与四账证明仍分别操作，未因进度导航执行写入。');
    }catch(problem){if(sameNavigation())failed(problem);}finally{finish(ticket);}
  };
  const readExternal=async()=>{const id=external.current;if(!id||!caps?.enabled||pending.current||decisionLock.current||inPost.current)return;const ticket=begin();if(!ticket)return;clearViews();setError('');try{const actual=await client.getWorkbenchState(projectId,ticket.controller.signal);if(!current(ticket)||external.current!==id)return;const value=await client.sharedCandidateDetail(projectId,{candidateId:id,sourceKind:'screenplay',...expectation(actual)},ticket.controller.signal);if(!current(ticket)||external.current!==id)return;sameHead(value,actual);setHead(actual);setDetail(value);remember([value]);setRight({kind:'candidate',candidateId:value.candidateId});setStale(false);setNotice('已明确读取真实原生剧本候选详情，比较选项保留这份实际详情与正式 head；请另行明确读取差异。未采用，可读取原操作与原事务消息。');}catch(problem){if(current(ticket)&&external.current===id)failed(problem);}finally{finish(ticket);}};
  const readEvidence=async(target:Section,cursor?:string,cursors:Array<string|undefined>=[undefined],index=0):Promise<void>=>{
    if(!detail||!head||stale)return;const ticket=begin();if(!ticket)return;setError('');
    try{
      const value=await client.sharedCandidateEvidence(projectId,{candidateId:detail.candidateId,sourceKind:detail.source.kind,...expectation(head),section:target,limit:20,...(cursor?{cursor}:{})},ticket.controller.signal);
      if(!current(ticket))return;sameHead(value,head);
      if(value.total!==detail.counts[target])throw new ApiError('CONFLICT');
      if(value.section==='operations')for(const operation of value.items){const old=operations.current.get(operation.operationId);if(old&&JSON.stringify(old)!==JSON.stringify(operation))throw new ApiError('CONFLICT');operations.current.set(operation.operationId,operation);}
      setSection(target);setEvidence({value,cursors,index});
    }catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}
  };
  const compare=async(cursor?:string,cursors:Array<string|undefined>=[undefined],index=0):Promise<void>=>{
    if(!head||stale)return;const ticket=begin();if(!ticket)return;setError('');
    const query:SharedCandidateCompareQuery={...expectation(head),left,right,limit:20,...(cursor?{cursor}:{})};
    try{const value=await client.sharedCandidateCompare(projectId,query,ticket.controller.signal);if(!current(ticket))return;sameHead(value,head);setComparison({value,query,cursors,index});}catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}
  };
  const readFields=async(view:FieldView,row:SharedCandidateDifference):Promise<void>=>{
    if(!head||stale)return;const capturedHead=head,capturedDetail=detail,isComparison='query' in view;
    if(isComparison?(comparison!==view||!view.value.items.includes(row)):(evidence?.value!==view||!view.items.includes(row)||!capturedDetail||view.candidateId!==capturedDetail.candidateId))return;
    const pair=isComparison?{left:view.query.left,right:view.query.right}:{left:{kind:'base' as const,candidateId:view.candidateId},right:{kind:'candidate' as const,candidateId:view.candidateId}},ticket=begin();if(!ticket)return;setError('');setNotice('正在按原比较地址读取完整原值，读取完双方后才列字段差异。');setLoadedFields(null);
    const bindingCurrent=()=>current(ticket)&&fieldViews.current.head===capturedHead&&(isComparison?fieldViews.current.comparison===view:fieldViews.current.evidence===view&&fieldViews.current.detail===capturedDetail);
    try{
      sameHead(isComparison?view.value:view,capturedHead);
      const objects=await readSharedCandidateObjectPair(client,projectId,{projectId:capturedHead.projectId,snapshotRevision:capturedHead.snapshotRevision,writeVersion:capturedHead.writeVersion},pair,row,ticket.controller.signal,bindingCurrent);if(!bindingCurrent())return;
      const value:CandidateFieldComparison=objects.status==='complete'?compareLoadedJsonFields(objects.before,objects.after):objects;
      setLoadedFields({view,row,value,...(objects.status==='complete'&&(row.collection==='director_plans'||row.collection==='blocking_plans')?{objects}:{})});setNotice(value.status==='complete'?'存在的左右原值已完整读入字段对照；没有生成或采用新候选。':'本地字段预算或内容条件不足，未展示不完整列表；可另行明确下载完整原 JSON。');
    }catch(problem){if(bindingCurrent())failed(problem);}finally{finish(ticket);}
  };
  const download=async(row:SharedCandidateDifference,side:'before'|'after',reference:SharedCandidateValueReference,pair:{left:SharedCandidateCompareSelector;right:SharedCandidateCompareSelector}):Promise<void>=>{
    if(!head||stale)return;const ticket=begin();if(!ticket)return;setError('');setNotice('正在读取完整值；核对全部字节后才会交给浏览器下载。');
    try{
      const blob=await readSharedCandidateValue(client,projectId,{projectId:head.projectId,snapshotRevision:head.snapshotRevision,writeVersion:head.writeVersion},{...expectation(head),...pair,side,collection:row.collection,id:row.id,expectedDigest:reference.digest,limit:131072},reference,ticket.controller.signal,()=>current(ticket));
      if(!current(ticket))return;saveBlob(blob,`shared-value-${row.collection.replace(/[^A-Za-z0-9_.-]/g,'_')}-${row.id}-${side}.json`);setNotice(`完整值已核对并交给浏览器下载：${reference.byteLength.toLocaleString()} bytes。`);
    }catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}
  };
  const toggle=(operation:Operation)=>{
    if(!operation.selectable||!caps?.canPrepareSelection||!head?.canWrite||pending.current||decisionLock.current||reading||stale)return;
    setOperationIds(previous=>{const next=new Set(previous);if(next.has(operation.operationId))next.delete(operation.operationId);else if(next.size<500)next.add(operation.operationId);return next;});
  };
  const readPreview=async(value:SharedSelectionPending):Promise<void>=>{
    const ticket=begin(true);if(!ticket)return;setPhase('previewing');setPreview(null);setError('');
    try{const result=await client.sharedCandidatePreviewSelection(projectId,value,ticket.controller.signal);if(!current(ticket))return;setPreview(result);setPhase('previewed');}
    catch(problem){if(current(ticket)){setPhase(problem instanceof ApiError&&conflictCodes.includes(problem.code)?'conflict':'preview_failed');failed(problem);}}finally{finish(ticket);}
  };
  const freeze=()=>{
    if(!head||!detail||!caps?.canPrepareSelection||!head.canWrite||stale||pending.current||decisionLock.current||ledgerLock.current||reading||operationIds.size<1||operationIds.size>500||!['manual','development'].includes(detail.source.kind))return;
    if([...operationIds].some(id=>!operations.current.get(id)?.selectable)){setError('操作选择已经不可核实，请重读原候选操作页。');return;}
    try{
      const parsed=SharedCandidateSelectionAddressSchema.safeParse({candidateId:detail.candidateId,sourceKind:detail.source.kind,command:{...expectation(head),applicationId:crypto.randomUUID(),changeId:changeId(),operationIds:[...operationIds]}});
      if(!parsed.success)throw new ApiError('INVALID_REQUEST');Object.freeze(parsed.data.command.operationIds);Object.freeze(parsed.data.command);Object.freeze(parsed.data);setPrepared(null);wasUnknown.current=false;publish(parsed.data);void readPreview(parsed.data);
    }catch(problem){failed(problem);}
  };
  const prepare=async(retry=false):Promise<void>=>{
    const value=pending.current;if(!value||!visible.current||!alive.current||inPost.current||decisionLock.current||ledgerLock.current||!caps?.canPrepareSelection||!head?.canWrite||!retry&&(phase!=='previewed'||preview?.status!=='candidate'))return;
    cancelRead();inPost.current=true;const operation=++postEpoch.current;setPrepared(null);setWriting(true);setPhase('sending');setError('');setNotice('');
    try{
      const result=await client.sharedCandidatePrepareSelection(projectId,value);if(!alive.current||operation!==postEpoch.current)return;
      setPrepared(result);publish(null);setPreview(null);clearViews();setStale(true);setNotice(`已收到新候选 ${result.candidateId} 的准备结果。旧候选 ${value.candidateId} 保留，未自动采用；请明确重读目录。`);
    }catch(problem){if(!alive.current||operation!==postEpoch.current)return;
      const code=problem instanceof ApiError?problem.code:'UNKNOWN',knownConflict=conflictCodes.includes(code),knownReject=['INVALID_REQUEST','INVALID_INPUT','NOT_FOUND','INPUT_LIMIT','SOURCE_POLICY_MISSING','UNAUTHENTICATED','FORBIDDEN'].includes(code);
      if(wasUnknown.current||!knownConflict&&!knownReject){wasUnknown.current=true;setPhase('uncertain');}else setPhase(knownConflict?'conflict':'rejected');
      failed(problem);
    }finally{if(alive.current&&operation===postEpoch.current){inPost.current=false;setWriting(false);}}
  };
  const discard=()=>{if(inPost.current||wasUnknown.current)return;cancelRead();publish(null);setPreview(null);setOperationIds(new Set());setNotice('已手动放弃尚未确认写入的命令。后续操作需重新选择并明确预览。');};
  const decisionConfirmed=(receipt:CandidateReceipt)=>{
    if(receipt.adoption&&receipt.status==='adopted'&&detail?.candidateId===receipt.candidateId&&detail.source.kind==='screenplay')setAdoptionReceipt(receipt);
    cancelRead();setCatalog(null);setComparison(null);setEvidence(null);setPreview(null);setPrepared(null);setOperationIds(new Set());operations.current.clear();setStale(true);
    // Retain the original detail only as the receipt's address; new actions require a fresh parent baseline.
    setNotice(`已取得 ${receipt.candidateId} 的原动作回执（${receipt.status}）；正式目录与比较基线需明确重读，四账交接另读真实证明。`);
  };
  const locked=reading||writing||entry!==null||decisionLocked||ledgerLocked,browseDisabled=!active||locked||stale;
  const adoptedDetail=detail?.source.kind==='screenplay'&&detail.atomicScope?.scope.kind==='episode'&&(detail.status==='adopted'||adoptionReceipt?.candidateId===detail.candidateId&&adoptionReceipt.status==='adopted'&&adoptionReceipt.adoption!==null)?detail:null;
  const trendEpoch=epoch.current,trendSelection=detail?createTrendCandidateHandoff({tenantId:expectedTenantId,userId:expectedUserId,projectKey:projectId},detail):null;
  const openTrendCandidate=()=>{
    if(!onTrendCandidate||!trendSelection||!caps?.enabled||!head||!alive.current||!visible.current||reading||stale||pending.current||inPost.current||decisionLock.current||ledgerLock.current||epoch.current!==trendEpoch||fieldViews.current.head!==head||fieldViews.current.detail!==detail||!trendCandidateHeadMatches(trendSelection,head))return;
    onTrendCandidate(trendSelection);setNotice('已带入趋势审阅的候选待接收项；没有读取正文、保存任务或采用候选。');
  };
  const evidenceValue=evidence?.value,originalPair=detail?{left:{kind:'base' as const,candidateId:detail.candidateId},right:{kind:'candidate' as const,candidateId:detail.candidateId}}:null;
  const openDirectorReadback=async()=>{
    const originalHead=head,originalDetail=detail,originalEvidence=evidence?.value;
    if(!onDirectorReadback||!originalHead||!originalDetail||originalEvidence?.section!=='differences'||stale||reading||writing||originalDetail.status!=='adopted'||originalDetail.source.kind!=='manual')return;
    const ticket=begin();if(!ticket)return;setError('');setNotice('正在读取这份已采用候选的完整原生导演版本；尚未读取当前正式体。');
    const same=()=>current(ticket)&&fieldViews.current.head===originalHead&&fieldViews.current.detail===originalDetail&&fieldViews.current.evidence===originalEvidence;
    try{
      const actual=await client.getWorkbenchCandidate(projectId,originalDetail.candidateId,ticket.controller.signal);if(!same())return;
      const target=await captureDirectorCatalogReadback({tenantId:expectedTenantId,userId:expectedUserId,projectId},originalHead,originalDetail,originalEvidence,actual);if(!same())return;
      onDirectorReadback(target);
    }catch(problem){if(same())failed(problem);}finally{finish(ticket);}
  };

  const openCompensation=()=>{
    if(!onCompensation||!active||locked||stale||!head||!detail||fieldViews.current.detail!==detail||detail.projectKey!==projectId||detail.status!=='adopted')return;
    try{onCompensation(captureCompensationTarget({scope:{tenantId:expectedTenantId,userId:expectedUserId,projectId},nativeProjectId:detail.projectId,originalChangeId:detail.candidateId}));}catch(problem){failed(problem);}
  };

  return <section className="version-compare" aria-label="版本对比"><header className="version-heading"><div><p>CAMERY / CANDIDATE COMPARISON</p><h1>把不同版本，放在一起看。</h1><span>来源各自保留，局部选择只生成新候选。</span></div><button type="button" disabled={!active||locked} onClick={()=>{void loadCapabilities();}}>刷新接入能力</button></header>
    {error&&<p className="version-message version-error" role="alert">{error}</p>}{notice&&<p className="version-message" role="status">{notice}</p>}{stale&&<p className="version-message version-warning">旧页与选择已失效。基线、来源或比较能力需重新确认；请明确读取正式双版本与目录。</p>}
    {incomingAnchorCandidate&&<section className="version-message"><p>从实际准备回执带入的编辑候选：<code>{incomingAnchorCandidate.candidateId}</code>。尚未因跳转读取或采用。</p><button type="button" disabled={!active||locked||!caps?.enabled} onClick={()=>{void readAnchorNative();}}>明确读取当前双版本与这份人工候选</button></section>}
    {externalScreenplayCandidateId&&<section className="version-message"><p>从原生剧本准备回执带入的实际候选：<code>{externalScreenplayCandidateId}</code>。尚未因跳转读取或采用。</p><button type="button" disabled={!active||locked||!caps?.enabled} onClick={()=>{void readExternal();}}>明确读取当前双版本与这份真实剧本候选</button></section>}
    {incomingProductionNative&&incomingProductionNative.reference.tenantId===expectedTenantId&&incomingProductionNative.reference.projectKey===projectId&&incomingProductionNative.reference.subjectId===expectedUserId&&<section className="version-message" aria-label="制片进度原生候选地址">
      <p>批次 {incomingProductionNative.reference.productionId} · 第 {incomingProductionNative.reference.episodeNumber} 集。</p>
      <p>实际原生候选 <code>{incomingProductionNative.reference.nativeCandidateId}</code> · 原编剧候选 <code>{incomingProductionNative.reference.screenplayCandidateId}</code>。地址来自本次原生绑定观察，尚未读取当前详情。</p>
      <button type="button" disabled={!active||locked||!caps?.enabled} onClick={()=>{void readProductionNative();}}>明确读取当前双版本及同一原生候选</button><details><summary>原批次观察与实际来源地址</summary><pre>{JSON.stringify(incomingProductionNative.reference,null,2)}</pre></details>
      <p>原准备／人审摘要为批次观察值；具体采用、锁与四账条件由各自实际来源读取，不据导航认定完成。</p>
    </section>}
    {entry&&<section className="version-pending"><h2>{phase==='sending'?'正在准备原局部候选命令':phase==='uncertain'?'准备结果尚未确认':'局部候选命令已固定'}</h2><p>原候选 <code>{entry.candidateId}</code> · 新候选 <code>{entry.command.changeId}</code></p><p>applicationId <code>{entry.command.applicationId}</code> · 原操作 {entry.command.operationIds.length} 个 · 固定双版本 {entry.command.expectedSnapshotRevision}/{entry.command.expectedWriteVersion}</p><small>这些标识只分配一次。结果未知时不会从相似正文推断成功，也不会换键重发。</small><div>{phase==='uncertain'?<button type="button" disabled={!active||writing||!caps?.canPrepareSelection||!head?.canWrite} onClick={()=>{void prepare(true);}}>重试原准备操作</button>:!writing&&<><button type="button" disabled={!active||reading||phase==='previewing'} onClick={()=>{void readPreview(entry);}}>重读原命令预览</button><button type="button" disabled={!active||reading||wasUnknown.current} onClick={discard}>手动放弃此命令</button></>}<button type="button" onClick={()=>{try{exportSharedSelectionPending(projectId,entry);}catch{setError('未能导出原命令，请保留当前页面后重试。');}}}>导出原局部候选命令</button></div></section>}
    {!caps?<div className="version-empty"><span>01 / 接入能力</span><h2>{reading?'正在读取工作台能力…':'等待读取共享候选能力'}</h2></div>:!caps.enabled?<div className="version-empty"><span>SHARED CANDIDATES</span><h2>跨来源候选工作台待接入</h2><p>只有明确接入后才读取真实候选；当前不提交任何内容。</p></div>:<>
      <section className="version-source-controls"><label>来源<select value={sourceFilter} disabled={!active||locked} onChange={event=>setSourceFilter(event.target.value as typeof sourceFilter)}><option value="">全部来源</option>{caps.sourceKinds.map(kind=><option key={kind} value={kind}>{sourceNames[kind]}</option>)}</select></label><label>生成 runId（可选）<input value={runFilter} maxLength={128} disabled={!active||locked} onChange={event=>setRunFilter(event.target.value)}/></label><button type="button" disabled={!active||locked} onClick={()=>{void reload();}}>读取正式双版本与候选目录</button>{head&&<span>已读快照 {head.snapshotRevision} / 写版本 {head.writeVersion}</span>}</section>
      {!caps.canPrepareSelection&&<p className="version-readonly">局部新候选只读：{caps.reason==='preparations_disabled'?'宿主尚未开启准备开关。':'当前身份没有候选写入能力。'}</p>}
      <div className="version-layout"><aside className="version-catalog"><div className="version-section-heading"><h2>候选目录</h2><span>{catalog?`${catalog.value.total} 个匹配`:'尚未读取'}</span></div><p>目录的 unchecked 只表示来源尚未复核；不等同于 current。</p>{catalog?.value.items.map(candidate=><article key={candidate.candidateId} data-selected={detail?.candidateId===candidate.candidateId}><span>{candidateSourceName(candidate)} · {candidate.status}</span><code>{candidate.candidateId}</code><strong>{sourceStates[candidate.source.state]}</strong><small>基线 {candidate.baseRevision} · 原子单位 {candidate.atomicScope?.unit??'未提供'}</small><div><button type="button" disabled={browseDisabled} onClick={()=>{void readDetail(candidate);}}>读取详情</button><button type="button" disabled={browseDisabled} onClick={()=>{cancelRead();setLeft({kind:'candidate',candidateId:candidate.candidateId});setComparison(null);}}>设为左侧</button><button type="button" disabled={browseDisabled} onClick={()=>{cancelRead();setRight({kind:'candidate',candidateId:candidate.candidateId});setComparison(null);}}>设为右侧</button></div></article>)}{catalog&&<Pagination page={catalog.index} next={catalog.value.nextCursor} busy={browseDisabled} onPrevious={()=>{const index=catalog.index-1;void catalogPage(catalog.cursors[index],catalog.cursors,index);}} onNext={()=>{const cursor=catalog.value.nextCursor;if(cursor)void catalogPage(cursor,[...catalog.cursors.slice(0,catalog.index+1),cursor],catalog.index+1);}}/>}</aside>
        <section className="version-main"><section className="version-comparison"><div className="version-section-heading"><h2>单候选 / 双候选比较</h2><span>保留 head、base 与 candidate 身份</span></div><div className="version-comparison-selectors">{(['left','right'] as const).map(side=><label key={side}>{side==='left'?'左侧':'右侧'}<select value={selectorValue(side==='left'?left:right)} disabled={browseDisabled} onChange={event=>{cancelRead();const value=selector(event.target.value);if(side==='left')setLeft(value);else setRight(value);setComparison(null);}}><option value="head">正式 head</option>{pool.flatMap(candidate=>[<option key={`candidate:${candidate.candidateId}`} value={`candidate:${candidate.candidateId}`}>{candidateSourceName(candidate)} candidate · {candidate.candidateId}</option>,<option key={`base:${candidate.candidateId}`} value={`base:${candidate.candidateId}`}>候选 base · {candidate.candidateId}</option>])}</select></label>)}<button type="button" disabled={browseDisabled||!head} onClick={()=>{void compare();}}>读取真实差异</button></div><p className="version-hint">跨 Schema 比较不受支持时会停止，不生成替代比较结果。</p>
          {comparison&&<><p className="version-hint">完整 {comparison.value.total} 个对象差异 · 本页 {comparison.value.items.length} 个 · 固定双版本 {comparison.value.snapshotRevision}/{comparison.value.writeVersion}</p>{comparison.value.items.map(row=><Difference key={`${row.collection}:${row.id}`} row={row} busy={browseDisabled} completeFields={loadedFields?.view===comparison&&loadedFields.row===row?loadedFields.value:undefined} completeObjects={loadedFields?.view===comparison&&loadedFields.row===row?loadedFields.objects:undefined} onReadCompleteFields={()=>{void readFields(comparison,row);}} onDownload={(side,reference)=>{void download(row,side,reference,{left:comparison.query.left,right:comparison.query.right});}}/>)}{comparison.value.total===0&&<p>在这两个真实选择之间没有对象差异。</p>}<Pagination page={comparison.index} next={comparison.value.nextCursor} busy={browseDisabled} onPrevious={()=>{const index=comparison.index-1;void compare(comparison.cursors[index],comparison.cursors,index);}} onNext={()=>{const cursor=comparison.value.nextCursor;if(cursor)void compare(cursor,[...comparison.cursors.slice(0,comparison.index+1),cursor],comparison.index+1);}}/></>}
        </section>
        {detail&&<section className="version-detail"><div className="version-section-heading"><h2>原来源候选详情</h2><span>{detail.status} / {sourceStates[detail.source.state]}</span></div><p>{candidateSourceName(detail)} · <code>{detail.candidateId}</code></p><WorkbenchAgentChangePreview detail={detail}/><WorkbenchCompensationProvenance detail={detail}/>{onCompensation&&detail.status==='adopted'&&<button type="button" disabled={browseDisabled} onClick={openCompensation}>查看此已采用变更的条件补偿</button>}{onTrendCandidate&&trendSelection&&<div className="version-trend-handoff"><button type="button" disabled={browseDisabled} onClick={openTrendCandidate}>带入趋势审阅准备</button><p>接收后会重读这份实际候选。旧来源状态保留，尚未分析、保存任务或采用。</p></div>}{detail.retainedSources&&detail.retainedSources.length>0&&<section><h3>本候选明确保留的原生来源</h3><p>以下理由来自实际原候选记录，不代表权限、媒体文件或法律许可已通过。</p><ol>{detail.retainedSources.map(value=><li key={`${value.pin.collection}:${value.pin.id}:${value.pin.version}`}><code>{value.pin.collection} {value.pin.id} / v{value.pin.version}</code><p>{value.reason}</p></li>)}</ol></section>}<dl><div><dt>实际原始来源</dt><dd>{detail.source.kind} · sourceKey {detail.source.sourceKey??'无'} · runId {detail.source.runId??'无'}</dd></div><div><dt>正式读取版本</dt><dd>{detail.snapshotRevision}/{detail.writeVersion} · 原生项目 {detail.projectId}</dd></div><div><dt>原子单位</dt><dd>{detail.atomicScope?`${detail.atomicScope.unit} / ${detail.atomicScope.scope.kind} / ${detail.atomicScope.scope.id}`:'未提供，不推定可操作'}</dd></div><div><dt>完整计数</dt><dd>操作 {detail.counts.operations} · 差异 {detail.counts.differences??'不可比较'} · 问题 {detail.counts.issues} · 警告 {detail.counts.warnings}</dd></div></dl>{detail.blockingReasons.includes('COMPARISON_SCHEMA_UNSUPPORTED')&&<p className="version-message version-warning">这份来源的 Schema 比较能力尚未支持，不能生成正文差异，也不能借其他 Schema 伪装比较。</p>}{detail.blockingReasons.length>0&&<ul className="version-blockers">{detail.blockingReasons.map(reason=><li key={reason}><code>{reason}</code></li>)}</ul>}
          {onDirectorReadback&&detail.status==='adopted'&&detail.source.kind==='manual'&&detail.counts.operations===1&&detail.counts.differences===1&&evidenceValue?.section==='differences'&&evidenceValue.candidateId===detail.candidateId&&evidenceValue.total===1&&evidenceValue.items.length===1&&evidenceValue.nextCursor===null&&evidenceValue.items[0]?.collection==='director_plans'&&evidenceValue.items[0]?.kind!=='remove'&&<section className="version-message"><p>此份已采用候选含单个完整导演对象。可读取它的原生版本并带入导演工作区，再分别读取当前正式体或原采用版本历史。</p><button type="button" disabled={browseDisabled} onClick={()=>{void openDirectorReadback();}}>读取已采用导演版本，带入正式回看</button></section>}
          <div className="version-tabs" role="group" aria-label="候选证据类型">{(Object.keys(sectionNames) as Section[]).map(target=><button key={target} type="button" aria-pressed={section===target} disabled={browseDisabled||target==='differences'&&detail.counts.differences===null} onClick={()=>{setEvidence(null);setSection(target);void readEvidence(target);}}>{sectionNames[target]}</button>)}</div>
          {evidenceValue&&<><p className="version-hint">原来源 {evidenceValue.sourceKind} · 完整 {evidenceValue.total} 条 · 本页 {evidenceValue.items.length} 条 · 双版本 {evidenceValue.snapshotRevision}/{evidenceValue.writeVersion}</p>{evidenceValue.section==='operations'?<ol className="version-operations">{evidenceValue.items.map(operation=><li key={operation.operationId}><label><input type="checkbox" checked={operationIds.has(operation.operationId)} disabled={browseDisabled||!operation.selectable||!caps.canPrepareSelection||!head?.canWrite||operationIds.size>=500&&!operationIds.has(operation.operationId)} onChange={()=>toggle(operation)}/><span><strong>{operation.kind}</strong> · {operation.collection??'原生操作'}<code>{operation.operationId}</code><small>目标 {operation.target??'无'} · {operation.selectable?'服务端允许局部选择':'服务端未允许局部选择'}</small></span></label></li>)}</ol>:evidenceValue.section==='differences'&&originalPair?evidenceValue.items.map(row=><Difference key={`${row.collection}:${row.id}`} row={row} busy={browseDisabled} completeFields={loadedFields?.view===evidenceValue&&loadedFields.row===row?loadedFields.value:undefined} completeObjects={loadedFields?.view===evidenceValue&&loadedFields.row===row?loadedFields.objects:undefined} onReadCompleteFields={()=>{if(evidenceValue.section==='differences')void readFields(evidenceValue,row);}} onDownload={(side,reference)=>{void download(row,side,reference,originalPair);}}/>):evidenceValue.section==='issues'||evidenceValue.section==='warnings'?<ol className="version-issues">{evidenceValue.items.map((issue,index)=><li key={index}><code>{issue.code} · {issue.where}</code><p>{issue.message}</p></li>)}</ol>:null}{evidence&&<Pagination page={evidence.index} next={evidenceValue.nextCursor} busy={browseDisabled} onPrevious={()=>{const index=evidence.index-1;void readEvidence(section,evidence.cursors[index],evidence.cursors,index);}} onNext={()=>{const cursor=evidenceValue.nextCursor;if(cursor)void readEvidence(section,cursor,[...evidence.cursors.slice(0,evidence.index+1),cursor],evidence.index+1);}}/>}</>}
          <section className="version-selection"><div><h3>局部操作 → 新候选</h3><p>已选原操作 {operationIds.size}/500。跨页选择只保留同一候选与双版本的原始操作 ID，核心按原操作次序处理。</p></div><button type="button" disabled={browseDisabled||operationIds.size===0||!caps.canPrepareSelection||!head?.canWrite||!['manual','development'].includes(detail.source.kind)} onClick={freeze}>固定命令并预览局部候选</button><small>只对服务端标记 selectable 的操作开放；不会改写旧候选、锁或正式内容。</small></section>
        </section>}
        {preview&&<section className="version-preview"><div className="version-section-heading"><h2>冻结命令的完整预览</h2><span>{preview.status} · {preview.snapshotRevision}/{preview.writeVersion}</span></div><h3>问题 · {preview.issues.length}</h3><ul className="version-issues">{preview.issues.map((issue,index)=><li key={index}><code>{issue.code} · {issue.where}</code><p>{issue.message}</p></li>)}</ul><h3>警告 · {preview.warnings.length}</h3><ul className="version-issues">{preview.warnings.map((issue,index)=><li key={index}><code>{issue.code} · {issue.where}</code><p>{issue.message}</p></li>)}</ul><details><summary>完整预览对象差异 · {preview.differences.length}</summary><pre>{JSON.stringify(preview.differences,null,2)}</pre></details><p>预览不会写入；准备会生成一个保留派生来源的新候选，仍需另外的人工决定。</p><button type="button" disabled={!active||reading||writing||phase!=='previewed'||preview.status!=='candidate'||!caps.canPrepareSelection||!head?.canWrite} onClick={()=>{void prepare();}}>明确准备这个新候选</button></section>}
        {prepared&&<section className="version-prepared"><h2>已取得新候选准备结果</h2><p><code>{prepared.candidateId}</code> · {prepared.status} · 响应双版本 {prepared.snapshotRevision}/{prepared.writeVersion}</p><p>派生自 <code>{prepared.derivation?.sourceChangeId??'未提供'}</code>。此处没有自动采用操作。</p><details><summary>完整新候选回执与问题</summary><pre>{JSON.stringify(prepared,null,2)}</pre></details></section>}
        <SharedCandidateDecisionPane client={client} generation={generation} projectId={projectId} expectedTenantId={expectedTenantId} expectedUserId={expectedUserId} {...(onQualitySource?{onQualitySource}:{})} {...(onComplianceSource?{onComplianceSource}:{})} active={active} detail={detail} canDecide={caps.canDecide} blocked={reading||writing||entry!==null||stale||ledgerLocked} onFailure={onFailure} onPendingChange={onDecisionPendingChange} onLockChange={lockDecision} onConfirmed={decisionConfirmed}/>
        {!head&&!reading&&<div className="version-empty"><span>02 / 原生双版本</span><h2>先读取真实的比较基线</h2><p>目录、来源详情与正文差异都绑定正式快照和写版本；本页不会用示例候选填充。</p></div>}
      </section></div>
    </>}{adoptedDetail&&<section className="version-message"><p>实际已采用剧本 {adoptedDetail.candidateId}。可读取原脚本证明并准备四账候选；已有交接摘要不代替新的四账采用证明。</p><button type="button" disabled={!active||locked} onClick={()=>{if(ledgerLock.current||decisionLock.current||pending.current||inPost.current||!adoptedDetail.atomicScope)return;setLedgerSelection({scriptCandidateId:adoptedDetail.candidateId,nativeProjectId:adoptedDetail.projectId,episodeId:adoptedDetail.atomicScope.scope.id});}}>选择这份已采用剧本的四账入口</button></section>}
    <ScreenplayLedgerPane client={client} generation={generation} projectId={projectId} expectedTenantId={expectedTenantId} expectedUserId={expectedUserId} active={active} selection={ledgerSelection} blocked={reading||writing||entry!==null||decisionLocked} initialPending={initialLedgerPending} initialReviewPending={initialLedgerReviewPending} initialNativePending={initialLedgerNativePending} onNativePendingChange={onLedgerNativePendingChange} onReviewPendingChange={onLedgerReviewPendingChange} onPendingChange={onLedgerPendingChange} onLockChange={lockLedger} onFailure={onFailure} onNavigateNext={onNavigateNext}/>
    <footer className="version-footer"><span>CAMERY / VERSION DESK</span><span>完整 JSON · 原始来源 · 新候选仍待人工决定</span></footer>
  </section>;
}
