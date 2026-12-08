import {useEffect,useRef,useState} from 'react';
import {ComplianceLaunchCommandSchema,type ComplianceLaunchCommand,type ComplianceLaunchReceipt,type ComplianceLaunchSourceQuery,type ComplianceNativeSourceResult} from '@camery/ir/compliance-launch';
import {snapshotJson} from '@camery/methods/json';
import {ApiError,type ApiClient,type Identity} from './api.js';
import {captureScreenplayEditorialReference,complianceScreenplaySourceMatches,type ScreenplayEditorialNavigation,type ScreenplayEditorialReference} from './screenplay-editorial-navigation.js';
import {freezeScreenplayPreparation} from './screenplay-prepare-pending.js';
import {captureComplianceNativeReference,complianceNativeForm,complianceNativeReadQuery,complianceNativeReferenceMatches,type ComplianceNativeSourceNavigation} from './compliance-native-navigation.js';
import './compliance-launch.css';
import {CompliancePolicyDraftPane} from './CompliancePolicyDraftPane.js';
import type {CompliancePolicyDraft} from './compliance-policy-draft.js';

type ReceiptAddress=Pick<ComplianceLaunchReceipt,'tenantId'|'projectKey'|'actorId'|'runId'|'runDigest'>;
interface Props {client:ApiClient|null;generation:number;projectId:string;identity:Pick<Identity,'tenantId'|'userId'>|null;active:boolean;incomingSource?:ScreenplayEditorialNavigation;incomingNative?:ComplianceNativeSourceNavigation;onOpen:()=>void;onReport:(receipt:ReceiptAddress)=>void;onFailure:(error:unknown)=>void}
interface Pending {readonly tenantId:string;readonly userId:string;readonly projectId:string;readonly scope:string;readonly attached:boolean;readonly command:ComplianceLaunchCommand;readonly status:'frozen'|'unknown'}
type Caps=Awaited<ReturnType<ApiClient['complianceLaunchCapabilities']>>;
type Source=Awaited<ReturnType<ApiClient['complianceLaunchSource']>>|ComplianceNativeSourceResult;

/** Fixed root lifetime keeps original advisory scan intent across project/session changes. */
export function ComplianceLaunchWorkspace({client,generation,projectId,identity,active,incomingSource,incomingNative,onOpen,onReport,onFailure}:Props){
  const baseScope=JSON.stringify([generation,projectId,identity?.tenantId??null,identity?.userId??null]),sourceOwner=useRef({baseScope,client,serial:0});
  if(sourceOwner.current.baseScope!==baseScope||sourceOwner.current.client!==client)sourceOwner.current={baseScope,client,serial:sourceOwner.current.serial+1};
  const scope=`${baseScope}:${sourceOwner.current.serial}`,context=useRef({scope,client,active}),pending=useRef<Pending|null>(null);
  const selectedSource=useRef<{scope:string;key:string;sequence:number;reference:ScreenplayEditorialReference}|null>(null);
  const selectedNativeSource=useRef<{scope:string;key:string;sequence:number;reference:ComplianceNativeSourceResult}|null>(null);
  const policyDrafts=useRef(new Map<string,CompliancePolicyDraft>());
  const alive=useRef(true),epoch=useRef(0),controller=useRef<AbortController|null>(null),posting=useRef(false);
  const[,render]=useState(0),[reading,setReading]=useState(false),[writing,setWriting]=useState(false);
  const[caps,setCaps]=useState<{scope:string;value:Caps}|null>(null),[source,setSource]=useState<{scope:string;key:string;value:Source}|null>(null),[receipt,setReceipt]=useState<{scope:string;value:ComplianceLaunchReceipt}|null>(null);
  const[form,setForm]=useState<{scope:string;value:ComplianceLaunchSourceQuery}>({scope,value:{candidateId:'',variant:'reviewed'}}),[error,setError]=useState<{scope:string;text:string}|null>(null),[notice,setNotice]=useState<{scope:string;text:string}|null>(null);
  // A→B→A must remain detached; matching the old scope string alone cannot revive an outstanding intent.
  if(context.current.scope!==scope||context.current.client!==client){if(pending.current)pending.current={...pending.current,attached:false};controller.current?.abort();epoch.current++;}
  context.current={scope,client,active};
  const connected=!!client&&!!identity&&!!projectId,entry=pending.current,currentCaps=caps?.scope===scope?caps.value:null,fields=form.scope===scope?form.value:{candidateId:'',variant:'reviewed' as const},formKey=JSON.stringify(fields);
  const currentSource=source?.scope===scope&&source.key===formKey?source.value:null,currentReceipt=receipt?.scope===scope?receipt.value:null;
  const selected=selectedSource.current?.scope===scope&&selectedSource.current.key===formKey?selectedSource.current:null,incoming=incomingSource?.reference;
  const incomingMatches=!!incoming&&incoming.tenantId===identity?.tenantId&&incoming.projectKey===projectId&&incoming.subjectId===identity?.userId,incomingAccepted=!!selected&&selected.sequence===incomingSource?.sequence&&selected.reference.preparationDigest===incoming?.preparationDigest&&selected.reference.reviewDigest===incoming?.reviewDigest;
  const nativeSelected=selectedNativeSource.current?.scope===scope&&selectedNativeSource.current.key===formKey?selectedNativeSource.current:null,nativeIncoming=incomingNative?.reference;
  const nativeMatches=!!nativeIncoming&&nativeIncoming.tenantId===identity?.tenantId&&nativeIncoming.projectKey===projectId&&nativeIncoming.subjectId===identity?.userId,nativeAccepted=!!nativeSelected&&nativeSelected.sequence===incomingNative?.sequence&&!!nativeIncoming&&complianceNativeReferenceMatches(nativeSelected.reference,nativeIncoming);
  const sameOwner=!!entry&&identity?.tenantId===entry.tenantId&&identity?.userId===entry.userId&&projectId===entry.projectId,attached=!!entry&&sameOwner&&entry.scope===scope&&entry.attached;
  const retain=(value:Pending|null)=>{pending.current=value;if(alive.current)render(previous=>previous+1);};
  const cancel=()=>{controller.current?.abort();epoch.current++;if(alive.current)setReading(false);};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();epoch.current++;};},[]);
  const showError=(problem:unknown,tag=scope)=>{if(!alive.current||context.current.scope!==tag)return;setError({scope:tag,text:problem instanceof ApiError?`操作未确认（${problem.code}）。保留原命令，缺记录不代表原操作未执行。`:'操作未确认，请保留完整原命令后明确重试。'});if(problem instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN'].includes(problem.code))onFailure(problem);};
  async function read(which:'capabilities'|'source'|'record'){
    const binding=context.current,owner=identity,original=pending.current;if(binding.scope!==scope||binding.client!==client||!binding.client||!owner||!projectId||!binding.active||posting.current)return;
    if(which==='source'&&original||which==='record'&&(!original||!attached))return;
    cancel();const job=epoch.current,abort=new AbortController();controller.current=abort;setReading(true);setError(null);setNotice(null);
    const current=()=>alive.current&&context.current.scope===binding.scope&&context.current.client===binding.client&&context.current.active&&!abort.signal.aborted&&epoch.current===job;
    try{
      if(which==='capabilities'){const value=await binding.client.complianceLaunchCapabilities(projectId,abort.signal);if(current())setCaps({scope:binding.scope,value});}
      else if(which==='source'){
        setSource(null);
        if(nativeSelected){const value=await binding.client.complianceNativeSource(projectId,complianceNativeReadQuery(nativeSelected.reference),owner.tenantId,owner.userId,abort.signal);if(current()){if(selectedNativeSource.current!==nativeSelected||!complianceNativeReferenceMatches(nativeSelected.reference,value))throw new ApiError('SOURCE_SUPERSEDED');setSource({scope:binding.scope,key:formKey,value});}}
        else{const value=await binding.client.complianceLaunchSource(projectId,fields,owner.tenantId,abort.signal);if(current()){if(selected&&(!complianceScreenplaySourceMatches(selected.reference,value.source)||selectedSource.current!==selected)||selectedNativeSource.current?.scope===scope)throw new ApiError('SOURCE_SUPERSEDED');setSource({scope:binding.scope,key:formKey,value});}}
      }
      else if(original){const value=await binding.client.complianceLaunchRecord(original.projectId,original.command,original.tenantId,original.userId,abort.signal);if(current()&&pending.current===original){retain(null);setReceipt({scope:binding.scope,value});setNotice({scope:binding.scope,text:'已确认原预审运行保存；没有请求批次入队，分类与人审进度须另读。'});}}
    }catch(problem){if(current())showError(problem,binding.scope);}finally{if(current())setReading(false);}
  }
  useEffect(()=>{cancel();if(active&&connected&&caps?.scope!==scope)void read('capabilities');},[scope,active]);
  function freeze(){
    if(context.current.scope!==scope||context.current.client!==client||!connected||!context.current.active||reading||posting.current||pending.current||!currentCaps?.canStart||!currentCaps.preset||!currentSource||currentCaps.authorId!==identity!.userId)return;
    try{if(selected!==((selectedSource.current?.scope===scope)?selectedSource.current:null)||selected&&!complianceScreenplaySourceMatches(selected.reference,currentSource.source))throw new ApiError('SOURCE_SUPERSEDED');if(nativeSelected!==((selectedNativeSource.current?.scope===scope)?selectedNativeSource.current:null)||nativeSelected&&(!('sourceStatus' in currentSource)||!complianceNativeReferenceMatches(nativeSelected.reference,currentSource))||!nativeSelected&&'sourceStatus' in currentSource)throw new ApiError('SOURCE_SUPERSEDED');const command=ComplianceLaunchCommandSchema.parse(snapshotJson({runId:`precheck-${crypto.randomUUID()}`,expectedPresetDigest:currentCaps.preset.digest,source:currentSource.source},32768));freezeScreenplayPreparation(command);retain({tenantId:identity!.tenantId,userId:identity!.userId,projectId,scope,attached:true,command,status:'frozen'});setReceipt(null);setError(null);setNotice({scope,text:'原预审命令已冻结，尚未发送；确认后才保存一次 advisory 运行。'});}catch(problem){showError(problem);}
  }
  async function send(){
    const original=pending.current,binding=context.current;if(binding.scope!==scope||binding.client!==client||!original||!original.attached||original.scope!==scope||!attached||!binding.client||!binding.active||reading||posting.current)return;
    const sent:Pending={...original,status:'unknown'};retain(sent);posting.current=true;setWriting(true);setError(null);setNotice({scope:binding.scope,text:'正在提交原体。任何未确认结果保留原 runId、来源与规则指纹。'});
    try{const value=await binding.client.complianceLaunchStart(sent.projectId,sent.command,sent.tenantId,sent.userId);if(alive.current&&context.current.scope===binding.scope&&context.current.client===binding.client&&pending.current===sent){retain(null);setReceipt({scope:binding.scope,value});setNotice({scope:binding.scope,text:'原预审运行已保存；没有请求批次入队，没有完成分类、人审或法务签核。'});}}
    catch(problem){if(alive.current&&context.current.scope===binding.scope&&context.current.client===binding.client&&pending.current===sent)showError(problem,binding.scope);}finally{posting.current=false;if(alive.current)setWriting(false);}
  }
  function download(value:unknown,name:string){const blob=new Blob([JSON.stringify(value,null,2)],{type:'application/json;charset=utf-8'}),url=URL.createObjectURL(blob);try{const link=document.createElement('a');link.href=url;link.download=name;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}
  function exportOriginal(){const original=pending.current;if(!original)return;try{download({schema:'camery.compliance-launch-pending/local-v1',tenantId:original.tenantId,projectId:original.projectId,userId:original.userId,status:original.status,command:original.command},`compliance-launch-${original.command.runId}.json`);}catch(problem){showError(problem);}}
  function acceptNativeSource(){
    if(context.current.scope!==scope||context.current.client!==client||!context.current.active||!connected||reading||posting.current||pending.current||!incomingNative||!nativeMatches)return;
    try{const reference=captureComplianceNativeReference(incomingNative.reference),value=complianceNativeForm(reference);cancel();selectedSource.current=null;selectedNativeSource.current={scope,key:JSON.stringify(value),sequence:incomingNative.sequence,reference};setForm({scope,value});setSource(null);setReceipt(null);setError(null);setNotice({scope,text:'已带入已采用剧本的原生证明。请明确重读来源，再固定一次 advisory 预审命令；未创建运行或作法律签核。'});}catch(problem){showError(problem);}
  }
  function acceptSource(){
    if(context.current.scope!==scope||context.current.client!==client||!context.current.active||!connected||reading||posting.current||pending.current||!incomingSource||!incomingMatches)return;
    try{const reference=captureScreenplayEditorialReference(incomingSource.reference),value:ComplianceLaunchSourceQuery={candidateId:reference.candidateId,variant:reference.variant};cancel();selectedNativeSource.current=null;selectedSource.current={scope,key:JSON.stringify(value),sequence:incomingSource.sequence,reference};setForm({scope,value});setSource(null);setReceipt(null);setError(null);setNotice({scope,text:'已带入原记录的候选与版本。请明确读取原稿，准备及审稿摘要须与原记录一致，再冻结预审。'});}catch(problem){showError(problem);}
  }
  const change=(next:ComplianceLaunchSourceQuery)=>{if(context.current.scope!==scope||context.current.client!==client||reading||posting.current||pending.current)return;const hadNative=selectedNativeSource.current?.scope===scope;cancel();selectedSource.current=null;selectedNativeSource.current=null;setForm({scope,value:next});setSource(null);setError(null);setNotice(hadNative?{scope,text:'已手工修改来源，解除原生采用证明；请按普通写作记录重新读取来源。'}:null);};
  if(!active&&!entry)return null;
  const disabled=!connected||!active||reading||writing||entry!==null;
  return <section className="compliance-launch" aria-label="合规预审明确创建"><header><p>COMPLIANCE / ADVISORY PRECHECK</p><h2>核对规则和原稿，再建立预审。</h2><p>这里只有 advisory 扫描运行。分类由独立 worker 接续，不自动签核、采用或标记法律通过。</p></header>
    {error?.scope===scope&&<p className="compliance-launch-warning" role="alert">{error.text}</p>}{notice?.scope===scope&&<p role="status">{notice.text}</p>}
    {active&&nativeMatches&&<aside className="compliance-launch-source"><h3>来自已读取的原生剧本采用证明</h3><p>原生变更 {nativeIncoming!.scriptChangeId} · 分集 {nativeIncoming!.episodeId} · 原采用修订 {nativeIncoming!.adoptedRevision}。带入只填写来源，不创建预审运行。</p><button type="button" disabled={disabled||nativeAccepted} onClick={acceptNativeSource}>{nativeAccepted?'原生证明已带入':'明确带入这份原生定稿证明'}</button></aside>}
    {active&&nativeSelected&&<p role="status">已固定实际编剧候选与原生采用证明。手工修改来源会解除证明；须明确重读一致后才可固定原命令。</p>}
    {active&&<>{incomingMatches&&<aside className="compliance-launch-source"><h3>来自已读取的剧本记录</h3><p>{incoming!.candidateId} · {incoming!.variant}。带入只填写来源，不读取或创建预审。</p><button type="button" disabled={disabled||incomingAccepted} onClick={acceptSource}>{incomingAccepted?'原记录来源已带入':'明确带入这份原稿'}</button></aside>}{selected&&<p role="status">已固定原记录的准备与审稿摘要；手动修改来源会解除这次固定。当前来源不一致时，请回原记录明确重读。</p>}<button type="button" disabled={!connected||reading||writing} onClick={()=>{void read('capabilities');}}>刷新显式规则与模型配置</button>{currentCaps&&!currentCaps.canStart&&<p>当前不能新建预审：尚未完整配置规则／模型、开关未开启或身份无此权限。原命令仍可独立只读确认。</p>}
      {currentCaps?.preset&&<section className="compliance-launch-policy"><h3>{currentCaps.preset.policy.label}</h3><p>规则 {currentCaps.preset.policy.id} · 修订 {currentCaps.preset.policy.revision} · {currentCaps.preset.policy.categories} 个类别／{currentCaps.preset.policy.rules} 条字面规则。authority: unverified_configuration，尚未签核。</p><p>这是当前部署配置；原待确认命令仍使用原规则和执行指纹，不会被这里的新配置替换。</p><details><summary>完整原规则 JSON</summary><pre>{currentCaps.preset.policy.json}</pre><button type="button" disabled={reading||writing} onClick={()=>{try{download(JSON.parse(currentCaps.preset!.policy.json),`compliance-policy-${currentCaps.preset!.policy.id}-${currentCaps.preset!.policy.revision}.json`);}catch(problem){showError(problem);}}}>导出当前完整规则</button></details><details><summary>模型与完整预算字段 · {currentCaps.preset.label}</summary><pre>{JSON.stringify(currentCaps.preset.execution,null,2)}</pre><p>这是固定配置与预留／限额，实际用量和费用需另读，不以预留替代实际支付。</p></details></section>}
      {currentCaps?.preset&&identity&&<CompliancePolicyDraftPane key={scope} owner={{tenantId:identity.tenantId,projectKey:projectId,subjectId:identity.userId}} base={{presetDigest:currentCaps.preset.digest,policy:currentCaps.preset.policy}} active={active} blocked={reading||writing} initial={policyDrafts.current.get(scope)??null} onRemember={value=>policyDrafts.current.set(scope,value)}/>}
      <div className="compliance-launch-fields"><label>原剧本 candidateId<input maxLength={128} disabled={disabled} value={fields.candidateId} onChange={event=>change({...fields,candidateId:event.target.value})}/></label><label>来源版本<select disabled={disabled} value={fields.variant} onChange={event=>change({...fields,variant:event.target.value as 'candidate'|'reviewed'})}><option value="reviewed">已审稿</option><option value="candidate">尚未审阅的原候选</option></select></label></div><button type="button" disabled={disabled||!fields.candidateId||!currentCaps?.enabled&&!nativeSelected} onClick={()=>{void read('source');}}>明确读取真实原稿条件</button>
      {currentSource&&<details open><summary>真实原稿摘要条件</summary><pre>{JSON.stringify(currentSource.source,null,2)}</pre><p>{'sourceStatus' in currentSource?`已重放原生采用与当前写作依赖，交接状态 ${currentSource.handoffState}；创建时仍重读来源，不代表预审、人审或法律签核通过。`:'当前新鲜度未检查，未请求原生定稿证明；创建时仍由原仓库检查实际来源。'}</p></details>}
      <button type="button" disabled={disabled||!currentSource||!currentCaps?.canStart} onClick={freeze}>冻结一次预审命令（尚不创建）</button>
    </>}
    {entry&&<aside className="compliance-launch-pending"><h3>{entry.status==='frozen'?'原预审命令尚未发送':'原预审结果仍待确认'}</h3><p>项目 {entry.projectId} · 原作者 {entry.userId} · run {entry.command.runId}。仅保留在当前窗口；关闭前可导出。移除不撤销可能已保存的运行。</p><details><summary>完整原命令</summary><pre>{JSON.stringify(entry.command,null,2)}</pre></details>{!attached&&<p>原命令已与当前工作区分离。回到原身份与项目后明确恢复，不向其他工作区发送。</p>}<div><button type="button" onClick={exportOriginal}>导出完整原命令</button><button type="button" disabled={!connected||!sameOwner||writing} onClick={()=>{const original=pending.current;if(!original||!sameOwner)return;retain({...original,scope,attached:true});onOpen();}}>在原身份与项目恢复并打开审阅页</button><button type="button" disabled={!attached||!active||reading||writing} onClick={()=>{void read('record');}}>只读确认原运行</button><button type="button" disabled={!attached||!active||reading||writing} onClick={()=>{void send();}}>{entry.status==='frozen'?'确认创建原预审运行':'仅以原体重试创建'}</button><button type="button" disabled={writing||reading} onClick={()=>{retain(null);setNotice({scope,text:'已移除本地命令，没有撤销服务端可能已保存的运行。'});}}>明确移除本地记录</button></div></aside>}
    {active&&currentReceipt&&<section className="compliance-launch-receipt"><h3>原预审运行已保存</h3><p>{currentReceipt.runId} · 计划 {currentReceipt.batchCount} 批 · 保存时字面规则记录 {currentReceipt.literalFindingCount} 条发现。零字面发现不表示分类、人审或法律通过。</p><p>本次没有请求批次入队；常驻 worker 可能随后发现运行，实际阶段、费用与人工处置须另读。</p><details><summary>完整真实原运行回执</summary><pre>{JSON.stringify(currentReceipt,null,2)}</pre></details><button type="button" disabled={reading||writing||!!entry} onClick={()=>onReport(currentReceipt)}>把真实 runId 带入合规报告阅读（不读取）</button></section>}
  </section>;
}
