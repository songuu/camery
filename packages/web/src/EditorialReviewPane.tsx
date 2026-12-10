import {useEffect,useRef,useState,type ReactNode} from 'react';
import {EditorialRunQuerySchema,EditorialPageQuerySchema,type EditorialHeader,type EditorialRunQuery,type EditorialPageQuery,type EditorialPage,type EditorialValueQuery} from '@camery/ir/editorial-review';
import {ApiClient,ApiError} from './api.js';
import {readEditorialValue} from './editorial-download.js';
import {EditorialWaiverContextQuerySchema,type EditorialWaiverContextQuery} from '@camery/ir/editorial-waiver';
import {EditorialWaiverPane} from './EditorialWaiverPane.js';
import type {EditorialWaiverPending} from './editorial-waiver-pending.js';
import {EditorialResolutionQuerySchema,type EditorialResolutionQuery} from '@camery/ir/editorial-resolution';
import {EditorialResolutionPane} from './EditorialResolutionPane.js';
import type {EditorialResolutionPending} from './editorial-resolution-pending.js';
import {EditorialComplianceQuerySchema,type EditorialComplianceQuery} from '@camery/ir/editorial-compliance';
import {EditorialCompliancePane} from './EditorialCompliancePane.js';
import type {EditorialCompliancePending} from './editorial-compliance-pending.js';
import './editorial-review-styles.css';
import {EditorialRunCatalogPane} from './EditorialRunCatalogPane.js';
import {QualityConsumptionPane} from './QualityConsumptionPane.js';
import {NativeQualityConsumptionPane} from './NativeQualityConsumptionPane.js';
import {ComplianceReviewCoveragePane,type ComplianceCoverageRecordPick} from './ComplianceReviewCoveragePane.js';
import {EditorialSourceRunsPane,type EditorialSourceRunNavigation} from './EditorialSourceRunsPane.js';
import {matchingEditorialSources,matchingEditorialVersionSources,type EditorialSourceRunPick,type EditorialNativeRunReference} from './editorial-source-runs.js';
import type {QualityNativeSourceNavigation} from './quality-native-navigation.js';
import type {ComplianceNativeSourceNavigation} from './compliance-native-navigation.js';
import type {QualityLaunchSourceQuery} from '@camery/ir/quality-launch';
import type {QualitySourceReference} from './quality-source-navigation.js';
import {editorialScreenplayRecordReference,type ScreenplayRecordReturnReference} from './screenplay-record-navigation.js';
import {editorialOutlineRecordReference,type OutlineRecordReturnReference} from './outline-record-navigation.js';
import {captureShootabilityReviewReference,shootabilityReviewMatches,type ShootabilityReviewReference} from './shootability-review-navigation.js';
import {EditorialFindingDetails} from './EditorialFindingDetails.js';
import {EditorialFindingSourcePane} from './EditorialFindingSourcePane.js';
import {EditorialComplianceRecordDetails} from './EditorialComplianceRecordDetails.js';
import type {EditorialComplianceRecord} from '@camery/ir/editorial-compliance-record';
import {canReadEditorialFinding,captureEditorialQualityFinding,EDITORIAL_FINDING_BYTES} from './editorial-quality-finding.js';
import {ComplianceStoredReviewDetails} from './ComplianceStoredReviewDetails.js';
import {canReadComplianceStoredReview,captureComplianceStoredReview} from './editorial-compliance-review.js';
import {EDITORIAL_COMPLIANCE_COMMAND_BYTES,type EditorialComplianceStoredReview} from '@camery/ir/editorial-compliance';

interface Props{client:ApiClient;generation:number;projectId:string;expectedTenantId:string;expectedUserId:string;active:boolean;onFailure:(problem:unknown)=>void;onWaiverPendingChange:(entry:EditorialWaiverPending|null)=>void;onResolutionPendingChange:(entry:EditorialResolutionPending|null)=>void;onCompliancePendingChange:(entry:EditorialCompliancePending|null)=>void;incomingRun?:{readonly kind?:Kind;readonly sequence:number;readonly runId:string;readonly runDigest:string;readonly shootabilityReference?:ShootabilityReviewReference}|null;incomingSource?:EditorialSourceRunNavigation|null;incomingNative?:QualityNativeSourceNavigation|null;incomingNativeCompliance?:ComplianceNativeSourceNavigation|null;onOpenScreenplayRecord?:(reference:ScreenplayRecordReturnReference)=>void;onOpenOutlineRecord?:(reference:OutlineRecordReturnReference)=>void}
type Caps=Awaited<ReturnType<ApiClient['editorialCapabilities']>>;
type Kind=EditorialRunQuery['kind'];
type Section=EditorialPageQuery['section'];
type Phase=NonNullable<EditorialPageQuery['phase']>;
type Row=EditorialPage['items'][number];
interface Rules{cycle:boolean;phase:boolean;batch:'none'|'required'|'optional'}
interface PageView{value:EditorialPage;query:EditorialPageQuery;trail:Array<string|undefined>;index:number}
interface Ticket{epoch:number;controller:AbortController}
const sectionNames:Record<Section,string>={policy:'策略与依据',literal_findings:'文本规则发现',segments:'原始片段',manifest:'批次清单',assessments:'归一化判定',raw_outputs:'原始模型 DTO',findings:'模型发现',model_receipts:'模型调用回执',human_reviews:'已存人类处置',waivers:'逐条人工保留理由',structural:'文本结构规则',configured:'已配置规则',unknown_roles:'未知审阅角色',scores:'评分',controls:'控制与豁免摘要',stages:'阶段记录',units:'阶段单元',common:'共同维度',topics:'主题维度'};
const phases:Phase[]=['story','continuity','production'];
const phaseNames={compliance:'合规',story:'故事',continuity:'连续性',production:'制作'} as const;
function rules(kind:Kind,section:Section):Rules|null{
  if(kind==='compliance'){
    if(['policy','literal_findings','segments','manifest'].includes(section))return {cycle:false,phase:false,batch:'none'};
    if(['assessments','raw_outputs','findings','model_receipts'].includes(section))return {cycle:false,phase:false,batch:'required'};
    if(section==='human_reviews')return {cycle:false,phase:false,batch:'optional'};return null;
  }
  if(['policy','controls'].includes(section))return {cycle:false,phase:false,batch:'none'};
  if(['waivers','structural','configured','unknown_roles','scores','stages'].includes(section))return {cycle:true,phase:false,batch:'none'};
  if(section==='manifest')return {cycle:true,phase:true,batch:'none'};
  if(['units','common','topics','assessments','raw_outputs','findings','model_receipts'].includes(section))return {cycle:true,phase:true,batch:'required'};
  return null;
}
function group(section:Section):string{
  if(['literal_findings','structural','configured','unknown_roles'].includes(section))return '文本 / 结构规则';
  if(['assessments','raw_outputs','findings','model_receipts'].includes(section))return '模型阶段记录';
  if(['human_reviews','waivers','controls'].includes(section))return '人类处置 / 控制记录';return '来源与报告资料';
}
function message(problem:unknown){const code=problem instanceof ApiError?problem.code:'UNKNOWN';return ({UNAUTHENTICATED:'会话已不可用，请重新连接工作区。',FORBIDDEN:'当前身份没有读取此报告的权限。',CONFLICT:'历史报告或分区绑定已变化，旧页失效，请明确重读报告头。',SNAPSHOT_STALE:'来源条件已变化，请明确重读报告头。',WRITE_VERSION_CONFLICT:'来源读取上下文已变化，请明确重读。',BAD_RESPONSE:'租户、来源、摘要或分页绑定不完整，旧页失效，请明确重读报告头。',NOT_FOUND:'该实际 runId 或原记录不存在。',INVALID_REQUEST:'请填写符合协议的 runId 和选择器。',INVALID_INPUT:'当前 section/cycle/phase/batch 组合不受支持。',INPUT_LIMIT:'完整记录超过下载或传输预算，没有用截断文件替代。',STORAGE_FAILED:'历史报告服务暂不可用，请明确重试。'} as Record<string,string>)[code]??'暂时无法读取可靠的历史报告，请保留真实 runId 后重试。';}
function Metadata({rows}:{rows:ReadonlyArray<readonly [string,ReactNode]>}){return <dl className="editorial-metadata">{rows.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;}
function object(value:unknown):Record<string,unknown>|null{return value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:null;}
function originalValue(value:unknown):ReactNode{
  if(value===undefined)return '原记录未提供';if(value===null)return 'null';
  if(typeof value==='string'||typeof value==='number')return value;if(typeof value==='boolean')return String(value);
  return <pre>{JSON.stringify(value,null,2)}</pre>;
}
function WaiverSummaries({header}:{header:EditorialHeader}){
  if(header.kind!=='quality')return null;
  return <div className="editorial-waiver-summaries"><p className="editorial-hint">{header.humanReviewDetail==='available'?'available 表示可按需读取原仓库记录，不表示全部记录已加载或已人读。':'逐条原仓库读取尚未配置或未载入；controls 聚合不替代原理由。'}</p>{header.waiverSummaries.length?header.waiverSummaries.map(item=><section key={item.cycle}><header><strong>周期 {item.cycle}</strong><span>已存理由 {item.total}</span></header>{item.total===0&&<p>未存该周期理由，不等于没有问题或无需审阅。</p>}<Metadata rows={[
    ['sourceDigest',<code>{item.sourceDigest}</code>],['stateDigest',<code>{item.stateDigest}</code>],['理由集合 digest',item.digest===null?'未提供（null）':<code>{item.digest}</code>],
  ]}/></section>):<p className="editorial-hint">未提供逐周期原理由汇总；旧服务默认空数组不代表该项目没有人审记录。</p>}</div>;
}
function WaiverRecord({record}:{record:Record<string,unknown>}){
  const waiver=object(record['waiver']),finding=object(record['finding']);
  if(!waiver||!finding)return null;
  const issue=object(finding['issue']),target=object(waiver['target']),key=object(waiver['key']);
  if(typeof waiver['findingId']!=='string'||waiver['findingId']!==finding['id'])return <p className="editorial-warning">完整内联记录未给出一致的 waiver.findingId / finding.id 绑定。保留原 JSON，不把它当作已核实的人审明细。</p>;
  return <section className="editorial-waiver-record"><header><h4>已存人工保留理由</h4><span>历史记录 · 只读</span></header><Metadata rows={[
    ['实际 actorId',originalValue(waiver['actorId'])],['原记录 at',originalValue(waiver['at'])],['周期',originalValue(waiver['cycle'])],['原 findingId',originalValue(waiver['findingId'])],['原仓库 runId',originalValue(key?.['runId'])],['target.kind',originalValue(target?.['kind'])],...(target?.['kind']==='model'?[
      ['模型 phase',originalValue(target['phase'])] as const,['模型批次 index（0-based）',originalValue(target['index'])] as const,
    ]:[]),['sourceDigest',originalValue(waiver['sourceDigest'])],['runDigest',originalValue(waiver['runDigest'])],['resultDigest',originalValue(waiver['resultDigest'])],['原理由 digest',originalValue(waiver['digest'])],
  ]}/><h4>原始 reason</h4><div className="editorial-waiver-reason">{originalValue(waiver['reason'])}</div><p className="editorial-hint">这里仅展示该作者当时存下的保留理由；不宣称原问题已消失、法务放行或成片质量通过。来源 currentness 已 changed 时仍按历史记录阅读。</p><h4>所绑定的原始问题</h4><Metadata rows={[
    ['finding.id',originalValue(finding['id'])],['原问题来源 / 阶段',<>{originalValue(finding['origin'])} / {originalValue(finding['phase'])}</>],['原 code',originalValue(finding['code'])],['原 path',originalValue(issue?.['path'])],['原 severity',originalValue(issue?.['severity'])],['原 finding.sourceDigest',originalValue(finding['sourceDigest'])],
  ]}/>{(['problem','audienceImpact','suggestion','ripple'] as const).map(field=><details className="editorial-evidence" key={field} open={field==='problem'}><summary>{({problem:'原问题 / problem',audienceImpact:'观众影响 / audienceImpact',suggestion:'原建议 / suggestion',ripple:'原波及事项 / ripple'})[field]}</summary><div className="editorial-original-field">{originalValue(issue?.[field])}</div></details>)}<details className="editorial-evidence"><summary>原问题证据路径与引用 / evidence</summary>{Array.isArray(finding['evidence'])?finding['evidence'].map((entry,index)=>{const evidence=object(entry);return <section className="editorial-waiver-evidence" key={index}><Metadata rows={[
    ['path',originalValue(evidence?.['path'])],['UTF-16 start / end',<>{originalValue(evidence?.['start'])} / {originalValue(evidence?.['end'])}</>],
  ]}/>{typeof evidence?.['quote']==='string'?<blockquote>{evidence['quote']}</blockquote>:<p className="editorial-hint">原 quote：{originalValue(evidence?.['quote'])}；不补造引用正文。</p>}</section>;}):originalValue(finding['evidence'])}</details></section>;
}
function InlineRecord({record}:{record:Record<string,unknown>}){
  const issue=object(record['issue'])??record;
  const fields=Object.entries(issue).filter(([key])=>/evidence|quote|path|impact|suggest|recommend|ripple|effect/i.test(key));
  const outer=issue===record?[]:Object.entries(record).filter(([key])=>key!=='issue'&&/evidence|quote|path|impact|suggest|recommend|ripple|effect/i.test(key));
  return <><WaiverRecord record={record}/>{[...fields,...outer].map(([key,value],index)=><details className="editorial-evidence" key={`${key}:${index}`}><summary>{key}</summary>{typeof value==='string'?<p>{value}</p>:<pre>{JSON.stringify(value,null,2)}</pre>}</details>)}<details className="editorial-raw"><summary>完整内联 JSON · 保留所有原字段</summary><pre>{JSON.stringify(record,null,2)}</pre></details></>;
}
function ReportRow({row,busy,onDownload,onRecordReason,onReadFinding,findingDetails,readRecordLabel='完整读取这条问题，在页内阅读'}:{row:Row;busy:boolean;onDownload:()=>void;onRecordReason?:(()=>void)|undefined;onReadFinding?:(()=>void)|undefined;findingDetails?:ReactNode;readRecordLabel?:string}){
  return <article className="editorial-row">
    <header><span className="editorial-row-index">{String(row.index).padStart(3,'0')}</span><div><h3>{row.label}</h3><code>{row.id}</code></div>{row.summary.severity&&<strong>{row.summary.severity}</strong>}</header>
    <div className="editorial-row-flags">{row.summary.code!==null&&<code>{row.summary.code}</code>}{row.summary.outcome!==null&&<span>记录 outcome：{row.summary.outcome}</span>}</div>
    {row.summary.text!==null&&<p className="editorial-row-text">{row.summary.text}</p>}
    {row.summary.path!==null&&<p className="editorial-row-path">原路径 <code>{row.summary.path}</code></p>}
    {row.record.encoding==='inline'?<InlineRecord record={row.record.value}/>:<p className="editorial-deferred">完整值尚未读取；当前只包含这一行的摘要、digest 与字节长度，不把摘要冒充完整发现或人审记录。</p>}
    {findingDetails}
    <div className="editorial-row-value"><span>{row.record.byteLength.toLocaleString()} UTF-8 bytes</span><code>{row.record.digest}</code>{onReadFinding&&<button type="button" disabled={busy} onClick={onReadFinding}>{readRecordLabel}</button>}<button type="button" disabled={busy} onClick={onDownload}>明确读取并核对完整 JSON 后下载</button>{onRecordReason&&<button type="button" disabled={busy} onClick={onRecordReason}>查看人工保留上下文</button>}</div>
  </article>;
}
function downloadBlob(blob:Blob,name:string){const url=URL.createObjectURL(blob);try{const link=document.createElement('a');link.href=url;link.download=name;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}

export function EditorialReviewPane(props:Props){
  const scope=useRef({client:props.client,generation:props.generation,projectId:props.projectId,tenantId:props.expectedTenantId,userId:props.expectedUserId,key:0});
  if(scope.current.client!==props.client||scope.current.generation!==props.generation||scope.current.projectId!==props.projectId||scope.current.tenantId!==props.expectedTenantId||scope.current.userId!==props.expectedUserId)scope.current={client:props.client,generation:props.generation,projectId:props.projectId,tenantId:props.expectedTenantId,userId:props.expectedUserId,key:scope.current.key+1};
  return <EditorialSession key={scope.current.key} {...props}/>;
}
function EditorialSession({client,generation,projectId,expectedTenantId,expectedUserId,active,onFailure,onWaiverPendingChange,onResolutionPendingChange,onCompliancePendingChange,incomingRun,incomingSource,incomingNative,incomingNativeCompliance,onOpenScreenplayRecord,onOpenOutlineRecord}:Props){
  const [caps,setCaps]=useState<Caps|null>(null),[kind,setKind]=useState<Kind>('compliance'),[runId,setRunId]=useState(''),[header,setHeader]=useState<EditorialHeader|null>(null);
  const pickedRun=useRef<{kind:Kind;runId:string;runDigest:string;sourceTarget?:QualityLaunchSourceQuery;versionReference?:QualitySourceReference;shootabilityReference?:ShootabilityReviewReference;nativeReference?:EditorialNativeRunReference}|null>(null);
  const [handledIncoming,setHandledIncoming]=useState<number|null>(null);
  const [section,setSection]=useState<Section>('policy'),[cycle,setCycle]=useState<1|2>(1),[phase,setPhase]=useState<Phase>('story'),[batch,setBatch]=useState('0'),[humanBatch,setHumanBatch]=useState(false);
  const [page,setPage]=useState<PageView|null>(null),[received,setReceived]=useState<Set<number>>(()=>new Set()),[reading,setBusy]=useState(false),[stale,setStale]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [findingDetail,setFindingDetail]=useState<{view:PageView;row:Row;header:EditorialHeader;finding:ReturnType<typeof captureEditorialQualityFinding>}|null>(null);
  const [complianceDetail,setComplianceDetail]=useState<{view:PageView;row:Row;header:EditorialHeader;value:EditorialComplianceRecord}|null>(null);
  const [storedReviewDetail,setStoredReviewDetail]=useState<{view:PageView;row:Row;header:EditorialHeader;record:EditorialComplianceStoredReview}|null>(null);
  const [reviewFindingDetail,setReviewFindingDetail]=useState<{review:NonNullable<typeof storedReviewDetail>;index:number;value:EditorialComplianceRecord}|null>(null);
  const [waiverSelection,setWaiverSelection]=useState<EditorialWaiverContextQuery|null>(null),[waiverLocked,setWaiverLocked]=useState(false);
  const [resolutionSelection,setResolutionSelection]=useState<EditorialResolutionQuery|null>(null),[resolutionLocked,setResolutionLocked]=useState(false);
  const [complianceSelection,setComplianceSelection]=useState<EditorialComplianceQuery|null>(null),[complianceLocked,setComplianceLocked]=useState(false);
  const childLocks=useRef({waiver:false,resolution:false,compliance:false}),reviewLock=useRef(false),busy=reading||waiverLocked||resolutionLocked||complianceLocked;
  const lockWaiver=(value:boolean)=>{childLocks.current.waiver=value;reviewLock.current=childLocks.current.waiver||childLocks.current.resolution||childLocks.current.compliance;setWaiverLocked(value);};
  const lockResolution=(value:boolean)=>{childLocks.current.resolution=value;reviewLock.current=childLocks.current.waiver||childLocks.current.resolution||childLocks.current.compliance;setResolutionLocked(value);};
  const lockCompliance=(value:boolean)=>{childLocks.current.compliance=value;reviewLock.current=childLocks.current.waiver||childLocks.current.resolution||childLocks.current.compliance;setComplianceLocked(value);};
  const clearSelections=()=>{setWaiverSelection(null);setResolutionSelection(null);setComplianceSelection(null);};
  const alive=useRef(true),visible=useRef(active),failure=useRef(onFailure),controller=useRef<AbortController|null>(null),epoch=useRef(0),loadedHeader=useRef<EditorialHeader|null>(null),loadedPage=useRef<PageView|null>(null);
  const coverageFocus=useRef<{header:EditorialHeader;target:ComplianceCoverageRecordPick['target'];valueDigest:string}|null>(null);
  visible.current=active;failure.current=onFailure;
  const cancel=()=>{controller.current?.abort();controller.current=null;epoch.current++;if(alive.current)setBusy(false);};
  const begin=():Ticket|null=>{if(!alive.current||!visible.current||reviewLock.current)return null;cancel();const request=new AbortController();controller.current=request;setBusy(true);return {epoch:epoch.current,controller:request};};
  const current=(ticket:Ticket)=>alive.current&&visible.current&&epoch.current===ticket.epoch&&!ticket.controller.signal.aborted;
  const finish=(ticket:Ticket)=>{if(current(ticket))setBusy(false);};
  const clearPage=()=>{loadedPage.current=null;setPage(null);setReceived(new Set());setFindingDetail(null);setComplianceDetail(null);setStoredReviewDetail(null);setReviewFindingDetail(null);};
  const clearHeader=()=>{loadedHeader.current=null;setHeader(null);coverageFocus.current=null;clearPage();};
  const failed=(problem:unknown)=>{
    if(problem instanceof ApiError&&['CONFLICT','SNAPSHOT_STALE','WRITE_VERSION_CONFLICT','BAD_RESPONSE'].includes(problem.code)){clearHeader();setStale(true);}
    setError(message(problem));if(problem instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN'].includes(problem.code))failure.current(problem);
  };
  const loadCapabilities=async():Promise<void>=>{
    const ticket=begin();if(!ticket)return;setError('');try{const value=await client.editorialCapabilities(projectId,ticket.controller.signal);if(!current(ticket))return;setCaps(value);if(!value.kinds.includes(kind)&&value.kinds[0]){pickedRun.current=null;clearSelections();clearHeader();setKind(value.kinds[0]);}}catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}
  };
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();epoch.current++;};},[]);
  useEffect(()=>{if(!active)cancel();else if(caps===null)void loadCapabilities();},[active]);
  const acceptIncomingRun=()=>{
    if(!incomingRun||reviewLock.current||!visible.current||reading||!caps?.enabled||!caps.kinds.includes(incomingRun.kind??'quality'))return;
    let reference:ShootabilityReviewReference|undefined;
    try{if(incomingRun.shootabilityReference){reference=captureShootabilityReviewReference(incomingRun.shootabilityReference);if((incomingRun.kind??'quality')!=='quality'||reference.tenantId!==expectedTenantId||reference.subjectId!==expectedUserId||reference.projectKey!==projectId||reference.runId!==incomingRun.runId||reference.runDigest!==incomingRun.runDigest)throw new ApiError('INVALID_REQUEST');}}catch{setError('画像关联地址与当前身份或报告不一致，原阅读窗口保持。');return;}
    cancel();clearSelections();clearHeader();pickedRun.current={kind:incomingRun.kind??'quality',runId:incomingRun.runId,runDigest:incomingRun.runDigest,...(reference?{shootabilityReference:reference}:{})};setKind(incomingRun.kind??'quality');setRunId(incomingRun.runId);setHandledIncoming(incomingRun.sequence);setStale(false);setError('');setNotice(reference?'已带入分集关联报告及指定周期，请明确读取报告头后进入制作批次清单；未确认与画像原生版本一致。':'已带入原审阅运行与摘要，请明确读取报告头。');
  };
  const loadHeader=async():Promise<void>=>{
    if(reviewLock.current||!caps?.enabled||!caps.kinds.includes(kind))return;const command=EditorialRunQuerySchema.safeParse({kind,runId:runId.trim()});if(!command.success){setError('请选择已接入的报告类型并填写真实、有效的 runId。');return;}
    const ticket=begin();if(!ticket)return;clearSelections();clearHeader();setError('');setNotice('');
    const picked=pickedRun.current?.kind===command.data.kind&&pickedRun.current.runId===command.data.runId?pickedRun.current:null;
    try{
      const value=await client.editorialHeader(projectId,command.data,expectedTenantId,ticket.controller.signal);if(!current(ticket))return;if(picked&&value.runDigest!==picked.runDigest)throw new ApiError('BAD_RESPONSE');const related=picked?.nativeReference?matchingEditorialVersionSources(value,picked.nativeReference):picked?.versionReference?matchingEditorialVersionSources(value,picked.versionReference):picked?.sourceTarget?matchingEditorialSources(value,picked.sourceTarget):null;if(related&&related.length===0)throw new ApiError('CONFLICT');if(picked?.shootabilityReference&&!shootabilityReviewMatches(picked.shootabilityReference,value))throw new ApiError('CONFLICT');loadedHeader.current=value;setHeader(value);setRunId(value.runId);setSection(picked?.shootabilityReference&&value.sections.includes('manifest')?'manifest':value.sections[0]??'policy');setCycle(picked?.shootabilityReference?.cycle??related?.[0]?.cycle??value.sources[0]!.cycle);setPhase(picked?.shootabilityReference?'production':'story');setBatch('0');setHumanBatch(false);setStale(false);
    }catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}
  };
  const selectionChanged=()=>{if(reviewLock.current)return false;cancel();coverageFocus.current=null;clearSelections();clearPage();setNotice('');setError('');return true;};
  const reasonQuery=(view:PageView,row:Row):EditorialWaiverContextQuery|null=>{
    const query=view.query;
    const parsed=EditorialWaiverContextQuerySchema.safeParse({kind:query.kind,runId:query.runId,expectedReportDigest:query.expectedReportDigest,section:query.section,...(query.cycle!==undefined?{cycle:query.cycle}:{}),...(query.phase!==undefined?{phase:query.phase}:{}),...(query.batchIndex!==undefined?{batchIndex:query.batchIndex}:{}),findingId:row.label});
    return parsed.success?parsed.data:null;
  };
  const selectReason=(query:EditorialWaiverContextQuery)=>{if(busy||reviewLock.current||!active||stale)return;cancel();setResolutionSelection(null);setComplianceSelection(null);setWaiverSelection(query);};
  const selectResolution=(selectedCycle:1|2)=>{
    const source=loadedHeader.current;if(busy||reviewLock.current||!active||stale||source?.kind!=='quality'||!source.sources.some(item=>item.cycle===selectedCycle))return;
    const parsed=EditorialResolutionQuerySchema.safeParse({kind:source.kind,runId:source.runId,expectedReportDigest:source.reportDigest,cycle:selectedCycle});
    if(!parsed.success)return;cancel();setWaiverSelection(null);setComplianceSelection(null);setResolutionSelection(parsed.data);
  };
  const compliancePageQuery=(view:PageView|null):EditorialComplianceQuery|null=>{
    if(!view||view.value.availability!=='ready'||view.query.kind!=='compliance'||view.query.section!=='findings'||view.query.batchIndex===undefined)return null;
    const parsed=EditorialComplianceQuerySchema.safeParse({kind:'compliance',runId:view.query.runId,expectedReportDigest:view.query.expectedReportDigest,target:{kind:'model',index:view.query.batchIndex}});
    return parsed.success?parsed.data:null;
  };
  const selectCompliance=(query:EditorialComplianceQuery)=>{
    const source=loadedHeader.current;if(busy||reviewLock.current||!active||stale||source?.kind!=='compliance'||query.runId!==source.runId||query.expectedReportDigest!==source.reportDigest)return;
    const parsed=EditorialComplianceQuerySchema.safeParse(query);if(!parsed.success)return;
    if(parsed.data.target.kind==='model'){
      const actual=compliancePageQuery(loadedPage.current);if(!actual||actual.target.kind!=='model'||actual.target.index!==parsed.data.target.index||actual.runId!==parsed.data.runId||actual.expectedReportDigest!==parsed.data.expectedReportDigest)return;
    }
    cancel();setWaiverSelection(null);setResolutionSelection(null);setComplianceSelection(parsed.data);
  };
  const staleReport=()=>{cancel();clearHeader();setStale(true);};
  const openScreenplayRecord=(sourceCycle:1|2)=>{
    const original=loadedHeader.current;
    if(!onOpenScreenplayRecord||!original||original!==header||!alive.current||!visible.current||reading||reviewLock.current||stale)return;
    try{onOpenScreenplayRecord(editorialScreenplayRecordReference(original,sourceCycle,expectedUserId));}
    catch(problem){setError(problem instanceof ApiError&&problem.code==='SOURCE_POLICY_MISSING'?'原报告未加载这一周期的剧本版本选择摘要，未猜测原候选地址。':message(problem));}
  };
  const openOutlineRecord=(sourceCycle:1|2)=>{
    const original=loadedHeader.current;
    if(!onOpenOutlineRecord||!original||original!==header||!alive.current||!visible.current||reading||reviewLock.current||stale)return;
    try{onOpenOutlineRecord(editorialOutlineRecordReference(original,sourceCycle,expectedUserId));}
    catch(problem){setError(problem instanceof ApiError&&problem.code==='SOURCE_POLICY_MISSING'?'原报告未加载这一周期的大纲版本选择摘要，未猜测原运行地址。':message(problem));}
  };
  const matrix=header?rules(header.kind,section):null;
  const cycles=header?[...new Set([...header.sources.map(source=>source.cycle),...header.coverage.map(item=>item.cycle),...header.waiverSummaries.map(item=>item.cycle)])].sort((a,b)=>a-b):[];
  const coverage=header?.coverage.find(item=>header.kind==='compliance'?item.phase==='compliance':item.cycle===cycle&&item.phase===phase);
  const usesBatch=matrix?.batch==='required'||matrix?.batch==='optional'&&humanBatch;
  const batchValue=/^(?:0|[1-9][0-9]*)$/.test(batch)&&Number.isSafeInteger(Number(batch))?Number(batch):null;
  let selectorProblem='';
  if(header&&!header.sections.includes(section))selectorProblem='这份实际报告头没有提供该分区。';
  else if(header&&!matrix)selectorProblem='该报告类型没有这一选择器组合，不构造替代查询。';
  else if(matrix?.cycle&&!cycles.includes(cycle))selectorProblem='所选周期不在报告头已记录的周期中。';
  else if(usesBatch&&!coverage)selectorProblem='报告头没有这一范围的 expectedBatches，不能推断有效批次索引。';
  else if(usesBatch&&coverage?.expectedBatches===0)selectorProblem='这一范围 expectedBatches 为 0，没有可选批次；这不代表零问题或审阅通过。';
  else if(usesBatch&&(batchValue===null||batchValue>8191||batchValue>=(coverage?.expectedBatches??0)))selectorProblem='请填写实际 expectedBatches 范围内的 0-based 批次索引，协议最大 8191。';
  const buildQuery=():EditorialPageQuery|null=>{
    if(!header||!matrix||selectorProblem)return null;
    const parsed=EditorialPageQuerySchema.safeParse({kind:header.kind,runId:header.runId,expectedReportDigest:header.reportDigest,section,limit:20,...(matrix.cycle?{cycle}:{}),...(matrix.phase?{phase}:{}),...(usesBatch&&batchValue!==null?{batchIndex:batchValue}:{})});return parsed.success?parsed.data:null;
  };
  const readPage=async(query:EditorialPageQuery,trail:Array<string|undefined>=[undefined],index=0):Promise<void>=>{
    const captured=loadedHeader.current;if(!captured||query.kind!==captured.kind||query.runId!==captured.runId||query.expectedReportDigest!==captured.reportDigest)return;const previous=loadedPage.current,ticket=begin();if(!ticket)return;setError('');setNotice('');
    try{
      const value=await client.editorialPage(projectId,query,expectedTenantId,ticket.controller.signal);if(!current(ticket))return;
      const focus=coverageFocus.current;
      if(focus&&focus.header===captured&&query.kind==='compliance'&&query.section==='human_reviews'){
        const expectedIndex=focus.target.kind==='model'?focus.target.index:undefined;
        if(query.batchIndex!==expectedIndex||value.availability!=='ready'||value.total!==1||value.items.length!==1||value.items[0]!.index!==0||value.items[0]!.record.digest!==focus.valueDigest)throw new ApiError('BAD_RESPONSE');
      }
      if(previous&&(value.sliceDigest!==previous.value.sliceDigest||value.total!==previous.value.total))throw new ApiError('BAD_RESPONSE');
      const waiverSummary=query.section==='waivers'?captured.waiverSummaries.find(item=>item.cycle===query.cycle):undefined;
      if(waiverSummary&&value.availability==='ready'&&value.total!==waiverSummary.total)throw new ApiError('BAD_RESPONSE');
      const next={value,query,trail,index};loadedPage.current=next;setPage(next);setReceived(before=>{const next=new Set(before);for(const row of value.items)next.add(row.index);return next;});
    }catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}
  };
  const canReadComplianceRecord=(query:EditorialPageQuery)=>query.kind==='compliance'&&['literal_findings','findings','assessments'].includes(query.section);
  const readComplianceRecord=async(view:PageView,row:Row):Promise<void>=>{
    const captured=loadedHeader.current,section=view.query.section;
    if(!captured||captured.kind!=='compliance'||loadedPage.current!==view||!view.value.items.includes(row)||stale||(section!=='literal_findings'&&section!=='findings'&&section!=='assessments'))return;
    const ticket=begin();if(!ticket)return;setError('');setNotice('正在读取这一原预审记录的完整片段和原配置依据。');const bindingCurrent=()=>current(ticket)&&loadedHeader.current===captured&&loadedPage.current===view;
    try{
      if(captured.sources.length!==1)throw new ApiError('BAD_RESPONSE');
      const value=await client.editorialComplianceRecord(projectId,{kind:'compliance',runId:view.query.runId,expectedRunDigest:captured.runDigest,expectedReportDigest:view.query.expectedReportDigest,expectedSourceDigest:captured.sources[0]!.digest,section,...(view.query.batchIndex!==undefined?{batchIndex:view.query.batchIndex}:{}),index:row.index,expectedDigest:row.record.digest,expectedSliceDigest:view.value.sliceDigest},expectedTenantId,ticket.controller.signal);if(!bindingCurrent())return;
      if(value.policy.id!==captured.policy.id||value.policy.revision!==captured.policy.revision)throw new ApiError('BAD_RESPONSE');setFindingDetail(null);setStoredReviewDetail(null);setComplianceDetail({view,row,header:captured,value});setNotice('原预审记录、完整片段及原配置已读入；未保存人类处置或作法律放行。');
    }catch(problem){if(bindingCurrent()){setNotice('本次完整预审记录未读入，未把行摘要当作原文或依据。');failed(problem);}}finally{finish(ticket);}
  };
  const readFinding=async(view:PageView,row:Row):Promise<void>=>{
    const captured=loadedHeader.current;
    if(!captured||loadedPage.current!==view||!view.value.items.includes(row)||!canReadEditorialFinding(view.query)||stale)return;
    const ticket=begin();if(!ticket)return;setError('');setNotice('正在按原页地址读取完整问题，取得完整原记录后才展示影响、建议和引用。');
    const query:EditorialValueQuery={...view.query,index:row.index,expectedDigest:row.record.digest,expectedSliceDigest:view.value.sliceDigest};delete query.cursor;delete query.limit;
    const bindingCurrent=()=>current(ticket)&&loadedHeader.current===captured&&loadedPage.current===view;
    try{
      if(row.record.byteLength>EDITORIAL_FINDING_BYTES)throw new ApiError('INPUT_LIMIT');
      const blob=await readEditorialValue(client,projectId,expectedTenantId,query,row.record,ticket.controller.signal,bindingCurrent);if(!bindingCurrent())return;
      const input:unknown=JSON.parse(await blob.text());if(!bindingCurrent())return;
      const finding=captureEditorialQualityFinding(input,captured,view.query);setComplianceDetail(null);setStoredReviewDetail(null);setFindingDetail({view,row,header:captured,finding});setNotice('完整原问题已读入页面。阅读不代表已审阅、豁免或解决此问题；原文引用未扩展为完整原稿。');
    }catch(problem){if(bindingCurrent())failed(problem);}finally{finish(ticket);}
  };
  const readStoredReview=async(view:PageView,row:Row):Promise<void>=>{
    const captured=loadedHeader.current;
    if(!captured||loadedPage.current!==view||!view.value.items.includes(row)||!canReadComplianceStoredReview(view.query)||stale)return;
    const ticket=begin();if(!ticket)return;setError('');setNotice('正在读取原人工处置的完整记录。');
    const query:EditorialValueQuery={...view.query,index:row.index,expectedDigest:row.record.digest,expectedSliceDigest:view.value.sliceDigest};delete query.cursor;delete query.limit;
    const bindingCurrent=()=>current(ticket)&&loadedHeader.current===captured&&loadedPage.current===view;
    try{
      if(row.record.byteLength>EDITORIAL_COMPLIANCE_COMMAND_BYTES)throw new ApiError('INPUT_LIMIT');
      const blob=await readEditorialValue(client,projectId,expectedTenantId,query,row.record,ticket.controller.signal,bindingCurrent);if(!bindingCurrent())return;
      let input:unknown;try{input=JSON.parse(await blob.text());}catch{throw new ApiError('BAD_RESPONSE');}if(!bindingCurrent())return;
      const record=await captureComplianceStoredReview(input,captured,view.query);if(!bindingCurrent())return;
      setFindingDetail(null);setComplianceDetail(null);setReviewFindingDetail(null);setStoredReviewDetail({view,row,header:captured,record});setNotice('完整已存处置已读入，保留实际作者、时间和每一条原理由；未修改或提交人审草稿。');
    }catch(problem){if(bindingCurrent())failed(problem);}finally{finish(ticket);}
  };
  const readReviewFinding=async(detail:NonNullable<typeof storedReviewDetail>,index:number):Promise<void>=>{
    if(storedReviewDetail!==detail||loadedHeader.current!==detail.header||loadedPage.current!==detail.view||!detail.view.value.items.includes(detail.row)||stale)return;
    const disposition=detail.record.dispositions[index],source=detail.header.sources[0];if(!Number.isInteger(index)||index<0||!disposition||detail.header.sources.length!==1||!source)return;
    const ticket=begin();if(!ticket)return;setError('');setNotice('正在读取这条已存处置当时对应的原发现与依据。');
    const bindingCurrent=()=>current(ticket)&&loadedHeader.current===detail.header&&loadedPage.current===detail.view;
    try{
      const value=await client.editorialComplianceReviewFinding(projectId,{kind:'compliance',runId:detail.header.runId,expectedRunDigest:detail.header.runDigest,expectedReportDigest:detail.header.reportDigest,expectedSourceDigest:source.digest,target:detail.record.target,expectedReviewDigest:detail.record.digest,expectedReviewValueDigest:detail.row.record.digest,expectedResultDigest:detail.record.resultDigest,dispositionIndex:index,findingId:disposition.findingId},expectedTenantId,ticket.controller.signal);if(!bindingCurrent())return;
      if(value.disposition.decision!==disposition.decision||value.disposition.reason!==disposition.reason||value.finding.policy.id!==detail.header.policy.id||value.finding.policy.revision!==detail.header.policy.revision)throw new ApiError('BAD_RESPONSE');
      setReviewFindingDetail({review:detail,index,value:value.finding});setNotice('该已存处置的原发现、完整片段及原配置依据已读入；没有重新处置或修改稿件。');
    }catch(problem){if(bindingCurrent())failed(problem);}finally{finish(ticket);}
  };
  const findingEvidenceSource=(view:PageView,row:Row,evidenceIndex:number):ReactNode=>{
    const detail=findingDetail;if(!detail||detail.view!==view||detail.row!==row||detail.header!==loadedHeader.current||loadedPage.current!==view)return null;
    return <EditorialFindingSourcePane client={client} generation={generation} projectId={projectId} tenantId={expectedTenantId} report={detail.header} page={view.value} query={view.query} row={row} finding={detail.finding} evidenceIndex={evidenceIndex} active={active} blocked={busy||stale} onFailure={problem=>{if(loadedPage.current===view&&loadedHeader.current===detail.header)failure.current(problem);}} onStale={()=>{if(loadedPage.current===view&&loadedHeader.current===detail.header)failed(new ApiError('CONFLICT'));}}/>;
  };
  const openCoverageRecord=(captured:EditorialHeader,entry:ComplianceCoverageRecordPick)=>{
    if(!alive.current||!visible.current||reading||reviewLock.current||stale||loadedHeader.current!==captured||captured.kind!=='compliance'||!caps?.canReadComplianceReviewCoverage)return;
    cancel();clearPage();coverageFocus.current=entry.valueDigest?{header:captured,target:entry.target,valueDigest:entry.valueDigest}:null;
    setSection(entry.valueDigest?'human_reviews':entry.target.kind==='literal'?'literal_findings':'findings');setHumanBatch(!!entry.valueDigest&&entry.target.kind==='model');setBatch(entry.target.kind==='model'?String(entry.target.index):'0');setError('');setNotice('已带入原读取选择器，请明确读取分区；现有人工处置草稿保持原目标，没有提交或替换。');
  };
  const chooseSourceRun=(entry:EditorialSourceRunPick)=>{
    if(!visible.current||reviewLock.current||reading||!caps?.enabled||!caps.kinds.includes(entry.kind))return;
    cancel();clearSelections();clearHeader();pickedRun.current=entry;setKind(entry.kind);setRunId(entry.runId);setStale(false);setError('');setNotice(entry.nativeReference?'已带入原稿及历史原生采用证明匹配的运行；请明确读取报告头后再次核对，不能据此认定来源当前或审阅通过。':entry.versionReference?'已带入原稿摘要匹配的历史运行；请明确读取报告头后再次核对。摘要匹配不代表来源当前、质量通过或法律放行。':'已带入同一对象与变体的关联运行。请明确读取报告头；仍需查看原来源摘要，不能据关联认定同一审稿版本或审阅通过。');
  };
  const rowDetails=(view:PageView,row:Row):ReactNode=>{
    if(storedReviewDetail?.view===view&&storedReviewDetail.row===row&&storedReviewDetail.header===loadedHeader.current){const detail=storedReviewDetail;return <ComplianceStoredReviewDetails key={detail.record.digest} record={detail.record} valueDigest={row.record.digest} active={active&&!busy&&!stale} onClose={()=>{if(loadedPage.current===view&&!reviewLock.current){setStoredReviewDetail(null);setReviewFindingDetail(null);}}} onReadFinding={index=>{void readReviewFinding(detail,index);}} renderFinding={index=>reviewFindingDetail?.review===detail&&reviewFindingDetail.index===index?<EditorialComplianceRecordDetails value={reviewFindingDetail.value} active={active&&!busy&&!stale} onClose={()=>{if(loadedPage.current===view&&!reviewLock.current)setReviewFindingDetail(null);}}/>:null}/>;}
    if(complianceDetail?.view===view&&complianceDetail.row===row&&complianceDetail.header===loadedHeader.current)return <EditorialComplianceRecordDetails value={complianceDetail.value} active={active&&!busy} onClose={()=>{if(loadedPage.current===view&&!reviewLock.current)setComplianceDetail(null);}}/>;
    if(findingDetail?.view===view&&findingDetail.row===row)return <EditorialFindingDetails finding={findingDetail.finding} renderEvidenceSource={index=>findingEvidenceSource(view,row,index)} cycle={view.query.cycle!} reportDigest={view.query.expectedReportDigest} active={active&&!busy} onClose={()=>{if(loadedPage.current===view&&!reviewLock.current)setFindingDetail(null);}}/>;
    return null;
  };
  const exportValue=async(view:PageView,row:Row):Promise<void>=>{
    if(loadedPage.current!==view)return;const ticket=begin();if(!ticket)return;setError('');setNotice('正在按原页地址读取完整值，完整核对后才会下载。');
    const query:EditorialValueQuery={...view.query,index:row.index,expectedDigest:row.record.digest,expectedSliceDigest:view.value.sliceDigest};delete query.cursor;delete query.limit;
    try{
      const blob=await readEditorialValue(client,projectId,expectedTenantId,query,row.record,ticket.controller.signal,()=>current(ticket));if(!current(ticket))return;downloadBlob(blob,`editorial-${view.query.kind}-${view.query.runId}-${view.query.section}-${row.index}.json`);setNotice(`原记录 ${row.index} 的 ${row.record.byteLength.toLocaleString()} 字节完整值已核对并交给浏览器下载。`);
    }catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}
  };
  const paginate=(view:PageView,direction:'previous'|'next')=>{
    const index=direction==='previous'?view.index-1:view.index+1,token=direction==='previous'?view.trail[index]:view.value.nextCursor??undefined;if(direction==='next'&&!token)return;
    const query={...view.query};delete query.cursor;if(token)query.cursor=token;void readPage(query,direction==='next'?[...view.trail.slice(0,view.index+1),token]:view.trail,index);
  };
  return <section className="editorial-review" aria-label="合规与质量审阅"><header className="editorial-heading"><div><p>CAMERY / EDITORIAL RECORDS</p><h1>审阅记录，回到真实依据。</h1><span>分清文本规则、模型意见和已存人类处置，保留覆盖范围与未知项。</span></div><button type="button" disabled={!active||busy} onClick={()=>{void loadCapabilities();}}>刷新审阅能力</button></header>
    {incomingRun&&incomingRun.sequence!==handledIncoming&&<section className="editorial-run-catalog" aria-label="带入已创建审阅运行"><h2>带入已保存的{incomingRun.kind==='compliance'?'合规':'质量'}运行</h2><p>{incomingRun.runId}。只替换阅读地址，不自动查询，也不替换待确认的人审命令。</p>{(!caps?.enabled||!caps.kinds.includes(incomingRun.kind??'quality'))&&<p>对应报告阅读尚未接入，原运行标识保留在这里。</p>}<button type="button" disabled={!active||busy||!caps?.enabled||!caps.kinds.includes(incomingRun.kind??'quality')} onClick={acceptIncomingRun}>带入地址，稍后明确读取</button></section>}
    {error&&<p className="editorial-error" role="alert">{error}</p>}{notice&&<p className="editorial-notice" role="status">{notice}</p>}{stale&&<p className="editorial-warning">旧报告头与分页已失效。请使用真实 runId 明确重读，不沿用旧摘要绑定。</p>}
    {!caps?<div className="editorial-empty"><span>01 / 接入能力</span><h2>{busy?'正在读取报告能力…':'等待读取报告能力'}</h2></div>:!caps.enabled?<div className="editorial-empty"><span>READ ONLY</span><h2>合规与质量记录待接入</h2><p>没有读取来源，不生成替代报告。</p></div>:<>
      <section className="editorial-run-form"><label>报告类型<select value={kind} disabled={!active||busy} onChange={event=>{if(reviewLock.current)return;cancel();pickedRun.current=null;clearSelections();clearHeader();setKind(event.target.value as Kind);setStale(false);setError('');setNotice('');}}>{caps.kinds.map(value=><option key={value} value={value}>{value==='compliance'?'合规记录 / compliance':'质量记录 / quality'}</option>)}</select></label><label>实际 runId<input value={runId} maxLength={128} disabled={!active||busy} onChange={event=>{if(reviewLock.current)return;cancel();pickedRun.current=null;clearSelections();clearHeader();setRunId(event.target.value);setStale(false);setError('');setNotice('');}} placeholder="也可手动填写真实运行标识"/></label><button type="button" disabled={!active||busy||!runId.trim()||!caps.kinds.includes(kind)} onClick={()=>{void loadHeader();}}>明确读取报告头</button></section>
      {incomingSource&&<EditorialSourceRunsPane client={client} generation={generation} projectId={projectId} expectedTenantId={expectedTenantId} expectedUserId={expectedUserId} navigation={incomingSource} active={active} blocked={busy||!caps.enabled||!caps.kinds.includes(incomingSource.kind)} onFailure={onFailure} onChoose={chooseSourceRun}/>}
      {incomingNative&&<EditorialSourceRunsPane client={client} generation={generation} projectId={projectId} expectedTenantId={expectedTenantId} expectedUserId={expectedUserId} navigation={{kind:'quality',reference:incomingNative.reference,sequence:incomingNative.sequence}} active={active} blocked={busy||!caps.enabled||!caps.kinds.includes('quality')} onFailure={onFailure} onChoose={chooseSourceRun}/>}
      {incomingNativeCompliance&&<EditorialSourceRunsPane client={client} generation={generation} projectId={projectId} expectedTenantId={expectedTenantId} expectedUserId={expectedUserId} navigation={{kind:'compliance',reference:incomingNativeCompliance.reference,sequence:incomingNativeCompliance.sequence}} active={active} blocked={busy||!caps.enabled||!caps.kinds.includes('compliance')} onFailure={onFailure} onChoose={chooseSourceRun}/>}
      <EditorialRunCatalogPane key={JSON.stringify([generation,projectId,expectedTenantId,expectedUserId,kind])} client={client} projectId={projectId} expectedTenantId={expectedTenantId} expectedUserId={expectedUserId} kind={kind} active={active} blocked={busy} onFailure={onFailure} onChoose={entry=>{if(!visible.current||reviewLock.current||reading)return;cancel();clearSelections();clearHeader();pickedRun.current=entry;setKind(entry.kind);setRunId(entry.runId);setStale(false);setError('');setNotice('已带入目录记录。请明确读取实际报告头，目录本身不代表审阅或法务通过。');}}/>
      {header?<><section className="editorial-report-header"><div className="editorial-report-title"><div><p>{header.kind.toUpperCase()} / STORED RECORD</p><h2>{header.runId}</h2></div><span>记录 status：{header.status}</span></div><div className="editorial-boundaries"><span>requiresHumanReview: {String(header.requiresHumanReview)}</span><span>mediaQualityVerified: {String(header.mediaQualityVerified)}</span><span>legalClearance: {String(header.legalClearance)}</span></div><p className="editorial-warning">本记录状态不构成法务放行或成片质量通过；文本规则、模型意见与人类处置各自保留原始身份，仍需人工审阅。</p><Metadata rows={[
        ['租户 / 项目',`${header.tenantId} / ${header.projectKey}`],['策略 ID / 修订',`${header.policy.id} / ${header.policy.revision}`],['策略 authority',header.policy.authority],['创建时间',header.createdAt],['历史完整性 sourceStatus',header.sourceStatus],['人审详情',header.humanReviewDetail],...(header.kind==='quality'?[['逐周期原始保留理由汇总',<WaiverSummaries header={header}/>] as const]:[]),
      ]}/><details className="editorial-header-digests"><summary>报告绑定摘要</summary><Metadata rows={[
        ['runDigest',<code>{header.runDigest}</code>],['reportDigest · 元信息 / 状态摘要',<><code>{header.reportDigest}</code><p className="editorial-hint">该摘要绑定报告元信息与状态；具体 section 完整 rows 由分页返回的 sliceDigest 绑定，不把它视为整份报告所有正文的 hash。</p></>],
      ]}/></details><h3 className="editorial-subheading">逐周期来源对照</h3><p className="editorial-hint">historical_integrity 描述历史记录完整性；下列 currentness 是各周期来源对照，不互相替代，也不推断未确认来源为 current。</p><div className="editorial-sources">{header.sources.map(source=><article key={source.cycle}><header><strong>周期 {source.cycle}</strong><span>{source.currentness}</span></header><Metadata rows={[
        ['来源 / 变体',`${source.kind} / ${source.variant}`],['原生对象',source.objectId],['源 digest',<code>{source.digest}</code>],
      ]}/></article>)}</div><h3 className="editorial-subheading">实际覆盖记录</h3><div className="editorial-coverage-wrap"><table className="editorial-coverage"><caption>unknown / null 保留为未知，不按 0 个批次或已完成处理。</caption><thead><tr><th scope="col">周期 / 阶段</th><th scope="col">expectedBatches</th><th scope="col">recordedBatches</th><th scope="col">complete</th><th scope="col">issueCount</th></tr></thead><tbody>{header.coverage.map((item,index)=><tr key={`${item.cycle}:${item.phase}:${index}`}><th scope="row">{item.cycle} / {phaseNames[item.phase]}</th><td>{item.expectedBatches}</td><td>{item.recordedBatches===null?'未知':item.recordedBatches}</td><td>{String(item.complete)}</td><td>{item.issueCount===null?'未读取':item.issueCount}</td></tr>)}</tbody></table></div>{header.coverage.length===0&&<p className="editorial-hint">报告头没有覆盖批次记录，不推断模型周期已经完成。</p>}{header.kind==='quality'&&<p className="editorial-hint">阶段顺序为 story → continuity → production；只有表中真实记录的周期和批次可用于判断覆盖，未出现的结果保持未知。</p>}{header.kind==='quality'&&header.humanReviewDetail==='not_loaded'&&<p className="editorial-warning">humanReviewDetail: not_loaded。controls 仅含控制 / waiver 摘要，不包含逐条豁免理由，不能称全部人审已加载。</p>}</section>
        {onOpenScreenplayRecord&&header.sources.some(source=>source.kind==='screenplay')&&<section className="editorial-run-catalog" aria-label="返回报告引用的原剧本">
          <h2>回到报告引用的原剧本。</h2><p>只带入真实原选择器与报告来源，进入原编剧记录页后再明确读取；保留报告引用的 candidate／reviewed 变体，不改变稿件或正式采用。</p>
          {header.sources.filter(source=>source.kind==='screenplay').map(source=><article key={source.cycle}>
            <h3>周期 {source.cycle} · {source.variant}</h3>{source.recordSelection?.kind==='screenplay'?<p>原候选 {source.recordSelection.candidateId} · 原准备摘要 <code>{source.recordSelection.expectedPreparationDigest}</code></p>:<p>原稿版本选择摘要尚未加载，不能从分集主体 ID 猜候选。</p>}
            <button type="button" disabled={!active||busy||stale||source.recordSelection?.kind!=='screenplay'} onClick={()=>openScreenplayRecord(source.cycle)}>带入这一周期的原剧本地址</button>
          </article>)}
        </section>}
        {pickedRun.current?.shootabilityReference&&shootabilityReviewMatches(pickedRun.current.shootabilityReference,header)&&<section className="editorial-run-catalog" aria-label="可拍性画像关联说明"><h2>从分集画像进入的历史制作审阅</h2><p>分集 {pickedRun.current.shootabilityReference.episodeId} · 画像窗口 r{pickedRun.current.shootabilityReference.snapshotRevision} / w{pickedRun.current.shootabilityReference.writeVersion} · 原报告周期 {pickedRun.current.shootabilityReference.cycle}。</p><p>本次关联仅依据同一业务项目、分集 ID 和原报告来源摘要，未加载原生版本证明，不能认定该画像对应的正式版本已审。制作批次与问题仍需明确读取。</p>{header.reportDigest!==pickedRun.current.shootabilityReference.observedReportDigest&&<p>报告进度摘要已更新；保留原运行及周期来源绑定，当前展示新读取的实际覆盖状态。</p>}</section>}
        {onOpenOutlineRecord&&header.kind==='quality'&&header.sources.some(source=>source.kind==='outline')&&<section className="editorial-run-catalog" aria-label="返回报告引用的原大纲">
          <h2>回到报告引用的原五件套。</h2><p>带入真实原运行与候选／人审摘要，到大纲页明确读取后定位原变体；不覆盖现有简报或下一次生成来源。</p>
          {header.sources.filter(source=>source.kind==='outline').map(source=><article key={source.cycle}>
            <h3>周期 {source.cycle} · {source.variant}</h3>{source.recordSelection?.kind==='outline'?<p>原运行 {source.recordSelection.runId} · 原候选摘要 <code>{source.recordSelection.expectedCandidateDigest}</code></p>:<p>原稿版本选择摘要尚未加载，不能从蓝图主体 ID 猜原运行。</p>}
            <button type="button" disabled={!active||busy||stale||source.recordSelection?.kind!=='outline'} onClick={()=>openOutlineRecord(source.cycle)}>带入这一周期的原大纲地址</button>
          </article>)}
        </section>}
        {header.kind==='quality'&&<><QualityConsumptionPane client={client} generation={generation} projectId={projectId} expectedTenantId={expectedTenantId} expectedUserId={expectedUserId} header={header} available={caps.canReadQualityConsumption} active={active} blocked={busy||stale} onFailure={onFailure} onStale={text=>{staleReport();setError(text);}}/><NativeQualityConsumptionPane client={client} generation={generation} projectId={projectId} expectedTenantId={expectedTenantId} expectedUserId={expectedUserId} header={header} available={caps.canReadNativeQualityConsumption} active={active} blocked={busy||stale} onFailure={onFailure} onStale={text=>{staleReport();setError(text);}}/><div className="editorial-selectors" aria-label="原质量周期归并上下文">{[...new Set(header.sources.map(source=>source.cycle))].map(value=><button type="button" key={value} disabled={!active||busy||stale} onClick={()=>selectResolution(value)}>明确读取周期 {value} 归并上下文</button>)}<p className="editorial-hint">只读取所选真实周期的上下文；冻结并再次确认后才会保存原归并，不自动运行模型或采用正文。</p></div></>}
        {header.kind==='compliance'&&<ComplianceReviewCoveragePane client={client} generation={generation} projectId={projectId} expectedTenantId={expectedTenantId} expectedUserId={expectedUserId} header={header} available={caps.canReadComplianceReviewCoverage} active={active} blocked={busy||stale} onFailure={onFailure} onStale={text=>{staleReport();setError(text);}} onOpenRecord={entry=>openCoverageRecord(header,entry)}/>}
        {header.kind==='compliance'&&header.sources.length===1&&header.sources[0]!.nativeOrigin&&<ComplianceReviewCoveragePane nativeMode client={client} generation={generation} projectId={projectId} expectedTenantId={expectedTenantId} expectedUserId={expectedUserId} header={header} available={caps.canReadNativeComplianceReviewCoverage} active={active} blocked={busy||stale} onFailure={onFailure} onStale={text=>{staleReport();setError(text);}} onOpenRecord={entry=>openCoverageRecord(header,entry)}/>}
        {header.kind==='compliance'&&<div className="editorial-selectors" aria-label="原合规文本规则人审上下文"><button type="button" disabled={!active||busy||stale} onClick={()=>selectCompliance({kind:'compliance',runId:header.runId,expectedReportDigest:header.reportDigest,target:{kind:'literal'}})}>明确读取 literal 原文本规则人审上下文</button><p className="editorial-hint">只读取原 target 的上下文；实际发现为 0 时也需核对原空目录，不据此判断法律通过。</p></div>}
        <div className="editorial-layout"><aside className="editorial-sections"><h2>报告分区</h2><p>仅显示该报告头提供的分区。</p>{[...new Set(header.sections)].map(value=><button key={value} type="button" aria-pressed={section===value} disabled={!active||busy||rules(header.kind,value)===null} onClick={()=>{if(!selectionChanged())return;setSection(value);setBatch('0');setHumanBatch(false);}}><span>{group(value)}</span><strong>{sectionNames[value]}</strong><code>{value}</code></button>)}</aside><section className="editorial-content"><div className="editorial-section-heading"><div><p>{group(section)}</p><h2>{sectionNames[section]}</h2></div><span>只读历史记录</span></div><div className="editorial-selectors">{matrix?.cycle&&<label>实际周期<select value={cycle} disabled={!active||busy} onChange={event=>{if(!selectionChanged())return;setCycle(Number(event.target.value) as 1|2);setBatch('0');}}>{cycles.map(value=><option key={value} value={value}>周期 {value}</option>)}</select></label>}{matrix?.phase&&<label>阶段<select value={phase} disabled={!active||busy} onChange={event=>{if(!selectionChanged())return;setPhase(event.target.value as Phase);setBatch('0');}}>{phases.map(value=><option key={value} value={value}>{value} / {phaseNames[value]}</option>)}</select></label>}{matrix?.batch==='optional'&&<label className="editorial-human-mode"><input type="checkbox" checked={humanBatch} disabled={!active||busy} onChange={event=>{if(!selectionChanged())return;setHumanBatch(event.target.checked);setBatch('0');}}/>读取模型批次的人类处置（不勾选为 literal 原人审）</label>}{usesBatch&&<label>batchIndex · 0-based<input type="number" min={0} max={coverage?Math.min(8191,Math.max(0,coverage.expectedBatches-1)):8191} step={1} value={batch} disabled={!active||busy} onChange={event=>{if(!selectionChanged())return;setBatch(event.target.value);}}/></label>}<button type="button" disabled={!active||busy||selectorProblem!==''||!matrix||!header.sections.includes(section)} onClick={()=>{if(reviewLock.current)return;const query=buildQuery();if(query){clearPage();void readPage(query);}}}>明确读取本分区（默认每页 20 行）</button></div>{usesBatch&&<p className="editorial-hint">该范围 expectedBatches：{coverage?.expectedBatches??'未知'}；索引从 0 开始，只能读取已声明范围。recordedBatches：{coverage?.recordedBatches??'未知'}。</p>}{selectorProblem&&<p className="editorial-warning">{selectorProblem}</p>}
          {page?.query.section==='waivers'&&page.value.availability==='ready'&&page.value.total===0&&<p className="editorial-hint">未存该周期理由，不等于没有问题或无需审阅。</p>}
          {header.kind==='compliance'&&page&&compliancePageQuery(page)&&<div className="editorial-selectors" aria-label="已读取原模型批次人审上下文"><button type="button" disabled={!active||busy||stale} onClick={()=>{const query=compliancePageQuery(page);if(query)selectCompliance(query);}}>明确读取此已存模型批次的人审上下文</button><p className="editorial-hint">入口仅绑定这一实际 ready findings 页的原 batchIndex；不以输入框或覆盖范围推断某批次结果已经存在。</p></div>}
          {page&&<><div className="editorial-page-context"><strong>availability: {page.value.availability}</strong><span>完整 {page.value.total} 行 · 本页返回 {page.value.items.length} 行 · 本分区累计接收 {received.size} 行</span><small>接收数量只记录实际返回的 row.index，不表示已读、已审或已处置。</small><details><summary>原页选择器与 sliceDigest</summary><pre>{JSON.stringify(page.query,null,2)}</pre><code>{page.value.sliceDigest}</code></details></div>{page.value.availability==='missing'?<p className="editorial-warning">所选结果尚未存在 / 尚未记录，total: 0 不表示零问题、批次通过或报告完成。</p>:page.value.items.length===0?<p className="editorial-hint">这个已记录的分区页没有返回行；报告仍须结合覆盖范围和人审要求阅读。</p>:page.value.items.map(row=>{const query=reasonQuery(page,row);return <ReportRow key={`${row.index}:${row.id}`} row={row} busy={!active||busy} readRecordLabel={page.query.kind==='compliance'?(page.query.section==='human_reviews'?'完整阅读这条已存处置记录':page.query.section==='assessments'?'完整阅读这条分类记录':'完整阅读这条预审发现'):'完整读取这条问题，在页内阅读'} onReadFinding={canReadComplianceStoredReview(page.query)?()=>{void readStoredReview(page,row);}:canReadComplianceRecord(page.query)?()=>{void readComplianceRecord(page,row);}:canReadEditorialFinding(page.query)?()=>{void readFinding(page,row);}:undefined} findingDetails={rowDetails(page,row)} onDownload={()=>{void exportValue(page,row);}} onRecordReason={query?()=>selectReason(query):undefined}/>;})}<nav className="editorial-pagination" aria-label="历史报告分区分页"><button type="button" disabled={!active||busy||page.index===0} onClick={()=>paginate(page,'previous')}>上一页</button><span>第 {page.index+1} 页 · 按服务端游标读取</span><button type="button" disabled={!active||busy||page.value.nextCursor===null} onClick={()=>paginate(page,'next')}>下一页</button></nav></>}
        </section></div>
      </>:<div className="editorial-empty"><span>02 / 真实运行标识</span><h2>先打开一份已存报告</h2><p>不会自动枚举运行、补造批次结果、发起模型调用或保存人类处置。</p></div>}
      <EditorialWaiverPane client={client} generation={generation} projectId={projectId} expectedTenantId={expectedTenantId} expectedUserId={expectedUserId} active={active} selection={waiverSelection} canRecord={caps.canRecordQualityReason} blocked={reading||stale||!header||resolutionLocked||complianceLocked} onFailure={onFailure} onPendingChange={onWaiverPendingChange} onLockChange={lockWaiver} onRecorded={()=>{staleReport();setNotice('已取得原理由保存回执；不关闭问题或推进阶段，请明确重读报告头与理由汇总。');}} onStale={staleReport}/>
      <EditorialResolutionPane client={client} generation={generation} projectId={projectId} expectedTenantId={expectedTenantId} expectedUserId={expectedUserId} active={active} selection={resolutionSelection} canResolve={caps.canResolveQualityCycle} blocked={reading||stale||!header||waiverLocked||complianceLocked} onFailure={onFailure} onPendingChange={onResolutionPendingChange} onLockChange={lockResolution} onRecorded={()=>{staleReport();setNotice('已取得原周期归并控制结果，请明确重读报告；它不表示已采用、法律放行或成片质量通过。');}} onStale={staleReport}/>
      <EditorialCompliancePane client={client} generation={generation} projectId={projectId} expectedTenantId={expectedTenantId} expectedUserId={expectedUserId} active={active} selection={complianceSelection} canReview={caps.canReviewCompliance} blocked={reading||stale||!header||waiverLocked||resolutionLocked} onFailure={onFailure} onPendingChange={onCompliancePendingChange} onLockChange={lockCompliance} onRecorded={()=>{staleReport();setNotice('已取得原 advisory 人审处置回执，请明确重读报告；它不表示法律通过、阶段推进或原生采用。');}} onStale={staleReport}/>
    </>}<footer className="editorial-footer"><span>CAMERY / EDITORIAL DESK</span><span>历史完整性 · 实际覆盖 · 人工仍须判断</span></footer>
  </section>;
}
