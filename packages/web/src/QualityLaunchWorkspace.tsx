import {useEffect,useRef,useState} from 'react';
import {QualityLaunchCommandSchema,type QualityLaunchCommand,type QualityLaunchSourceQuery,type QualityLaunchReceipt,type QualityNativeSourceResult} from '@camery/ir/quality-launch';
import {QualityRevisionCommandSchema,type QualityRevisionCommand,type QualityRevisionContext,type QualityRevisionReceipt} from '@camery/ir/quality-revision';
import {snapshotJson} from '@camery/methods/json';
import {ApiError,type ApiClient,type Identity} from './api.js';
import {captureQualitySourceReference,qualityReferenceQuery,qualitySourceReferenceMatches,type QualitySourceNavigation,type QualitySourceReference} from './quality-source-navigation.js';
import {captureQualityNativeReference,qualityNativeForm,qualityNativeReadQuery,qualityNativeReferenceMatches,type QualityNativeSourceNavigation} from './quality-native-navigation.js';
import {freezeScreenplayPreparation} from './screenplay-prepare-pending.js';
import {QualityPolicyDraftPane} from './QualityPolicyDraftPane.js';
import type {QualityPolicyDraft} from './quality-policy-draft.js';
import './quality-launch.css';

type Receipt=QualityLaunchReceipt|QualityRevisionReceipt;
interface Props {client:ApiClient|null;generation:number;projectId:string;identity:Pick<Identity,'tenantId'|'userId'>|null;active:boolean;incomingSource?:QualitySourceNavigation;incomingNative?:QualityNativeSourceNavigation;onOpen:()=>void;onReport:(receipt:Pick<Receipt,'tenantId'|'projectKey'|'actorId'|'runId'|'runDigest'>)=>void;onFailure:(error:unknown)=>void}
interface PendingOwner {readonly tenantId:string;readonly userId:string;readonly projectId:string;readonly scope:string;readonly attached:boolean;readonly status:'frozen'|'unknown'}
type Pending=PendingOwner&({readonly kind:'start';readonly command:QualityLaunchCommand}|{readonly kind:'revision';readonly command:QualityRevisionCommand});
type Caps=Awaited<ReturnType<ApiClient['qualityLaunchCapabilities']>>;
type Source=Awaited<ReturnType<ApiClient['qualityLaunchSource']>>|QualityNativeSourceResult;
const phaseNames={story:'故事审稿',continuity:'场记审稿',production:'制作审稿'};
const revisionReasons:Record<QualityRevisionContext['reason'],string>={available:'当前原运行允许明确修订第二周期。',not_author:'仅原运行作者可创建第二周期。',role_read_only:'当前身份没有项目候选写权限。',writes_disabled:'宿主尚未开启第二周期修订。',writer_missing:'原修订写入或回执读取尚未接入。',cycle_limit:'原运行已有第二周期，不能创建第三周期。',not_revisable:'第一周期尚不处于可修订状态，请先完成原审阅与归并。'};
function money(micros:number,currency:string){const value=BigInt(micros);return `${currency} ${value/1_000_000n}.${String(value%1_000_000n).padStart(6,'0')}`;}

/** Fixed root lifetime retains original intent across project/session changes; it never persists credentials. */
export function QualityLaunchWorkspace({client,generation,projectId,identity,active,incomingSource,incomingNative,onOpen,onReport,onFailure}:Props){
  const baseScope=JSON.stringify([generation,projectId,identity?.tenantId??null,identity?.userId??null]),sourceOwner=useRef({baseScope,client,serial:0});
  if(sourceOwner.current.baseScope!==baseScope||sourceOwner.current.client!==client)sourceOwner.current={baseScope,client,serial:sourceOwner.current.serial+1};
  const scope=`${baseScope}:${sourceOwner.current.serial}`,context=useRef({scope,client,active});
  const selectedSource=useRef<{scope:string;key:string;sequence:number;reference:QualitySourceReference}|null>(null);
  const selectedNativeSource=useRef<{scope:string;key:string;sequence:number;reference:QualityNativeSourceResult}|null>(null);
  const policyDrafts=useRef(new Map<string,QualityPolicyDraft>());
  const pending=useRef<Pending|null>(null),alive=useRef(true),epoch=useRef(0),controller=useRef<AbortController|null>(null),posting=useRef(false);
  const[,render]=useState(0),[reading,setReading]=useState(false),[writing,setWriting]=useState(false);
  const[caps,setCaps]=useState<{scope:string;value:Caps}|null>(null),[source,setSource]=useState<{scope:string;key:string;value:Source}|null>(null),[receipt,setReceipt]=useState<{scope:string;value:Receipt}|null>(null);
  const[mode,setMode]=useState<{scope:string;value:'start'|'revision'}>({scope,value:'start'}),[revisionRun,setRevisionRun]=useState<{scope:string;runId:string}>({scope,runId:''}),[revisionContext,setRevisionContext]=useState<{scope:string;value:QualityRevisionContext}|null>(null);
  const[form,setForm]=useState<{scope:string;value:QualityLaunchSourceQuery}>({scope,value:{kind:'screenplay',objectId:'',variant:'reviewed'}}),[notice,setNotice]=useState<{scope:string;text:string}|null>(null),[error,setError]=useState<{scope:string;text:string}|null>(null);
  // Detach before effects, even if the user returns to the old project before the previous request completes.
  if(context.current.scope!==scope||context.current.client!==client){if(pending.current)pending.current={...pending.current,attached:false};controller.current?.abort();epoch.current++;}
  context.current={scope,client,active};
  const entry=pending.current,connected=!!client&&!!identity&&!!projectId,currentCaps=caps?.scope===scope?caps.value:null,fields=form.scope===scope?form.value:{kind:'screenplay' as const,objectId:'',variant:'reviewed' as const},formKey=JSON.stringify(fields);
  const currentSource=source?.scope===scope&&source.key===formKey?source.value:null,currentReceipt=receipt?.scope===scope?receipt.value:null;
  const selected=selectedSource.current?.scope===scope&&selectedSource.current.key===formKey?selectedSource.current:null,incoming=incomingSource?.reference;
  const incomingMatches=!!incoming&&incoming.tenantId===identity?.tenantId&&incoming.projectKey===projectId&&incoming.subjectId===identity?.userId,incomingAccepted=!!selected&&selected.sequence===incomingSource?.sequence&&JSON.stringify(selected.reference)===JSON.stringify(incoming);
  const nativeSelected=selectedNativeSource.current?.scope===scope&&selectedNativeSource.current.key===formKey?selectedNativeSource.current:null,nativeIncoming=incomingNative?.reference;
  const nativeMatches=!!nativeIncoming&&nativeIncoming.tenantId===identity?.tenantId&&nativeIncoming.projectKey===projectId&&nativeIncoming.subjectId===identity?.userId,nativeAccepted=!!nativeSelected&&nativeSelected.sequence===incomingNative?.sequence&&!!nativeIncoming&&qualityNativeReferenceMatches(nativeSelected.reference,nativeIncoming);
  const revisionMode=mode.scope===scope&&mode.value==='revision',revisionId=revisionRun.scope===scope?revisionRun.runId:'',currentRevision=revisionContext?.scope===scope&&revisionContext.value.runId===revisionId.trim()?revisionContext.value:null;
  const sameOwner=!!entry&&identity?.tenantId===entry.tenantId&&identity?.userId===entry.userId&&projectId===entry.projectId,attached=!!entry&&sameOwner&&entry.scope===scope&&entry.attached;
  const retain=(next:Pending|null)=>{pending.current=next;if(alive.current)render(value=>value+1);};
  const cancel=()=>{controller.current?.abort();epoch.current++;if(alive.current)setReading(false);};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();epoch.current++;};},[]);
  const showError=(problem:unknown,tag=scope)=>{if(context.current.scope!==tag||!alive.current)return;setError({scope:tag,text:problem instanceof ApiError?`操作未确认（${problem.code}）。原命令保留，不把缺记录当成未执行。`:'操作未确认，请保留原命令后明确重试。'});if(problem instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN'].includes(problem.code))onFailure(problem);};
  async function read(which:'capabilities'|'source'|'record'|'revision-context'){
    const binding=context.current,owner=identity,original=pending.current;
    if(binding.scope!==scope||binding.client!==client||!binding.client||!owner||!projectId||!binding.active||posting.current)return;
    if(which==='record'&&(!original||!attached))return;
    if((which==='source'||which==='revision-context')&&original)return;
    cancel();const job=epoch.current,abort=new AbortController();controller.current=abort;setReading(true);setError(null);setNotice(null);
    const current=()=>alive.current&&context.current.scope===binding.scope&&context.current.client===binding.client&&context.current.active&&!abort.signal.aborted&&epoch.current===job;
    try{
      if(which==='capabilities'){const value=await binding.client.qualityLaunchCapabilities(projectId,abort.signal);if(current())setCaps({scope:binding.scope,value});}
      else if(which==='source'){
        setSource(null);
        if(nativeSelected){const value=await binding.client.qualityNativeSource(projectId,qualityNativeReadQuery(nativeSelected.reference),owner.tenantId,owner.userId,abort.signal);if(current()){if(selectedNativeSource.current!==nativeSelected||!qualityNativeReferenceMatches(nativeSelected.reference,value))throw new ApiError('SOURCE_SUPERSEDED');setSource({scope:binding.scope,key:formKey,value});}}
        else{const value=await binding.client.qualityLaunchSource(projectId,fields,owner.tenantId,abort.signal);if(current()){if(selected&&(!qualitySourceReferenceMatches(selected.reference,value.source)||selectedSource.current!==selected)||selectedNativeSource.current?.scope===scope)throw new ApiError('SOURCE_SUPERSEDED');setSource({scope:binding.scope,key:formKey,value});}}
      }
      else if(which==='revision-context'){setRevisionContext(null);const value=await binding.client.qualityRevisionContext(projectId,revisionId.trim(),owner.tenantId,abort.signal);if(current())setRevisionContext({scope:binding.scope,value});}
      else if(original){const value=original.kind==='start'?await binding.client.qualityLaunchRecord(original.projectId,original.command,original.tenantId,original.userId,abort.signal):await binding.client.qualityRevisionRecord(original.projectId,original.command,original.tenantId,original.userId,abort.signal);if(current()&&pending.current===original){retain(null);setReceipt({scope:binding.scope,value});setNotice({scope:binding.scope,text:'已确认原运行或第二周期保存。没有请求任务入队；实际阶段进度须另读。'});}}
    }catch(problem){if(current())showError(problem,binding.scope);}finally{if(current())setReading(false);}
  }
  useEffect(()=>{cancel();if(active&&connected&&caps?.scope!==scope)void read('capabilities');},[scope,active]);
  function freeze(){
    if(context.current.scope!==scope||context.current.client!==client||!connected||!context.current.active||reading||posting.current||pending.current||!currentSource)return;
    try{
      if(selected!==((selectedSource.current?.scope===scope)?selectedSource.current:null)||selected&&!qualitySourceReferenceMatches(selected.reference,currentSource.source))throw new ApiError('SOURCE_SUPERSEDED');
      if(nativeSelected!==((selectedNativeSource.current?.scope===scope)?selectedNativeSource.current:null)||nativeSelected&&(!('sourceStatus' in currentSource)||!qualityNativeReferenceMatches(nativeSelected.reference,currentSource))||!nativeSelected&&'sourceStatus' in currentSource)throw new ApiError('SOURCE_SUPERSEDED');
      const owner={tenantId:identity!.tenantId,userId:identity!.userId,projectId,scope,attached:true,status:'frozen' as const};
      if(revisionMode){if(!currentRevision?.canRevise||currentRevision.authorId!==identity!.userId||currentSource.source.kind!==currentRevision.source.kind)return;const command=QualityRevisionCommandSchema.parse(snapshotJson({runId:currentRevision.runId,expectedRunDigest:currentRevision.runDigest,expectedStateDigest:currentRevision.stateDigest,source:currentSource.source},32768));freezeScreenplayPreparation(command);retain({...owner,kind:'revision',command});}
      else{if(!currentCaps?.canStart||!currentCaps.preset||currentCaps.authorId!==identity!.userId)return;const command=QualityLaunchCommandSchema.parse(snapshotJson({runId:`quality-${crypto.randomUUID()}`,expectedPresetDigest:currentCaps.preset.digest,source:currentSource.source},32768));freezeScreenplayPreparation(command);retain({...owner,kind:'start',command});}
      setReceipt(null);setError(null);setNotice({scope,text:'完整原命令已冻结，尚未发送。确认后才保存原运行或第二周期。'});
    }catch(problem){showError(problem);}
  }
  async function send(){
    const original=pending.current,binding=context.current;if(binding.scope!==scope||binding.client!==client||!original||!original.attached||original.scope!==scope||!attached||!binding.active||!binding.client||reading||posting.current)return;
    const sent:Pending={...original,status:'unknown'};retain(sent);posting.current=true;setWriting(true);setError(null);setNotice({scope:binding.scope,text:'正在提交原命令；任何未确认结果都保留原 runId 和完整正文。'});
    try{const value=sent.kind==='start'?await binding.client.qualityLaunchStart(sent.projectId,sent.command,sent.tenantId,sent.userId):await binding.client.qualityRevisionStart(sent.projectId,sent.command,sent.tenantId,sent.userId);if(alive.current&&context.current.scope===binding.scope&&context.current.client===binding.client&&pending.current===sent){retain(null);setReceipt({scope:binding.scope,value});setRevisionContext(null);setNotice({scope:binding.scope,text:'原质量运行或第二周期已保存，未在此请求入队，也未完成三轮或人审。'});}}
    catch(problem){if(alive.current&&context.current.scope===binding.scope&&context.current.client===binding.client&&pending.current===sent)showError(problem,binding.scope);}finally{posting.current=false;if(alive.current)setWriting(false);}
  }
  function exportOriginal(){const original=pending.current;if(!original)return;try{const blob=new Blob([JSON.stringify({schema:original.kind==='revision'?'camery.quality-revision-pending/local-v1':'camery.quality-launch-pending/local-v1',kind:original.kind,tenantId:original.tenantId,projectId:original.projectId,userId:original.userId,status:original.status,command:original.command},null,2)],{type:'application/json;charset=utf-8'}),url=URL.createObjectURL(blob);try{const link=document.createElement('a');link.href=url;link.download=`quality-launch-${original.command.runId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}catch(problem){showError(problem);}}
  function acceptNativeSource(){
    if(context.current.scope!==scope||context.current.client!==client||!context.current.active||!connected||reading||posting.current||pending.current||!incomingNative||!nativeMatches)return;
    try{const reference=captureQualityNativeReference(incomingNative.reference),value=qualityNativeForm(reference);cancel();selectedSource.current=null;selectedNativeSource.current={scope,key:JSON.stringify(value),sequence:incomingNative.sequence,reference};setForm({scope,value});setMode({scope,value:'start'});setRevisionRun({scope,runId:''});setRevisionContext(null);setSource(null);setReceipt(null);setError(null);setNotice({scope,text:'已带入已采用剧本的原生证明。请明确重读来源，保持原编剧候选与原生回执一致，再冻结命令；未创建运行。'});}catch(problem){showError(problem);}
  }
  function acceptSource(){
    if(context.current.scope!==scope||context.current.client!==client||!context.current.active||!connected||reading||posting.current||pending.current||!incomingSource||!incomingMatches)return;
    try{const reference=captureQualitySourceReference(incomingSource.reference),value=qualityReferenceQuery(reference);cancel();selectedNativeSource.current=null;selectedSource.current={scope,key:JSON.stringify(value),sequence:incomingSource.sequence,reference};setForm({scope,value});setMode({scope,value:'start'});setRevisionRun({scope,runId:''});setRevisionContext(null);setSource(null);setReceipt(null);setError(null);setNotice({scope,text:'已带入原记录的候选与版本。请明确读取来源；须与刚才选择的原记录一致，再冻结新运行。'});}catch(problem){showError(problem);}
  }
  const change=(next:QualityLaunchSourceQuery)=>{if(context.current.scope!==scope||context.current.client!==client||reading||posting.current||pending.current)return;const hadNative=selectedNativeSource.current?.scope===scope;cancel();selectedSource.current=null;selectedNativeSource.current=null;setForm({scope,value:next});setSource(null);setError(null);setNotice(hadNative?{scope,text:'已手工修改来源，解除原生证明；请按普通写作记录重新读取来源。'}:null);};
  if(!active&&!entry)return null;
  const disabled=!connected||!active||reading||writing||entry!==null;
  return <section className="quality-launch" aria-label="质量审稿明确启动"><header><p>QUALITY / EXPLICIT RUN</p><h2>从真实稿件，开始三轮审阅。</h2><p>读取原来源条件，冻结命令，再明确创建运行。这里不调用模型、不请求任务入队，也不归并周期或采用内容。</p></header>
    {error?.scope===scope&&<p className="quality-launch-warning" role="alert">{error.text}</p>}{notice?.scope===scope&&<p role="status">{notice.text}</p>}
    {active&&nativeMatches&&<aside className="quality-launch-source"><h3>来自已读取的原生剧本采用证明</h3><p>原生变更 {nativeIncoming!.scriptChangeId} · 分集 {nativeIncoming!.episodeId} · 原采用修订 {nativeIncoming!.adoptedRevision}。带入仅填写原来源，不创建运行。</p><button type="button" disabled={disabled||nativeAccepted} onClick={acceptNativeSource}>{nativeAccepted?'原生证明已带入':'明确带入这份原生定稿证明'}</button></aside>}
    {active&&nativeSelected&&<p role="status">当前固定原生采用证明及原编剧候选。手工修改来源将解除证明；明确重读后仍须保持原采用回执一致。</p>}
    {active&&<>{incomingMatches&&<aside className="quality-launch-source"><h3>{incoming!.sourceStatus==='observed_outline_record'?'来自已读取的五件套大纲':'来自已读取的剧本记录'}</h3><p>{qualityReferenceQuery(incoming!).objectId} · {incoming!.variant}。带入只填写来源，不读取或创建运行。</p><button type="button" disabled={disabled||incomingAccepted} onClick={acceptSource}>{incomingAccepted?'原记录来源已带入':'明确带入这份原稿，创建新运行'}</button></aside>}{selected&&<p role="status">已固定原记录的来源版本；手动修改来源会解除这次固定。当前来源不一致时，请回原记录明确重读。</p>}<div className="quality-launch-actions"><button type="button" aria-pressed={!revisionMode} disabled={disabled} onClick={()=>{setMode({scope,value:'start'});setSource(null);setRevisionContext(null);setReceipt(null);}}>创建新运行</button><button type="button" aria-pressed={revisionMode} disabled={disabled} onClick={()=>{setMode({scope,value:'revision'});setSource(null);setRevisionContext(null);setReceipt(null);}}>修订原运行第二周期</button></div>
      <button type="button" disabled={!connected||reading||writing} onClick={()=>{void read('capabilities');}}>刷新质量启动能力</button>{!revisionMode&&currentCaps&&!currentCaps.canStart&&<p>当前不能创建新运行：尚未配置完整审稿入口、开关未开启或身份无此权限。原命令仍可独立只读确认。</p>}
      {!revisionMode&&currentCaps?.preset&&<details><summary>部署审稿配置 · {currentCaps.preset.policy.label}</summary><p>规则状态 {currentCaps.preset.policy.guidanceStatus}，尚未证明创作效果或法律适用。配置可用不等于来源符合独立性、预算和闸门。</p>{currentCaps.preset.reviewers.map(reviewer=><p key={reviewer.phase}>{phaseNames[reviewer.phase]} · {reviewer.label} · {reviewer.modelIdentity}<br/>每批预留 {reviewer.reservation.tokens.toLocaleString('zh-CN')} tokens / {money(reviewer.reservation.costMicros,reviewer.currency)}；角色总限额 {reviewer.limits.steps} 步 / {reviewer.limits.tokens.toLocaleString('zh-CN')} tokens / {money(reviewer.limits.costMicros,reviewer.currency)}。预留不代表实际费用。</p>)}</details>}
      {!revisionMode&&currentCaps?.preset?.policy.configuration&&identity&&<QualityPolicyDraftPane key={scope} owner={{tenantId:identity.tenantId,projectKey:projectId,subjectId:identity.userId}} base={{presetDigest:currentCaps.preset.digest,policy:{...currentCaps.preset.policy,configuration:currentCaps.preset.policy.configuration}}} active={active} blocked={reading||writing||entry!==null} initial={policyDrafts.current.get(scope)??null} onRemember={value=>policyDrafts.current.set(scope,value)}/>}
      {!revisionMode&&currentCaps?.preset&&!currentCaps.preset.policy.configuration&&<p>当前入口只提供规则摘要，尚未提供完整规则，不能据摘要重建或导出规则草案。</p>}
      {revisionMode&&<section><h3>先读取原运行，再选择同一业务对象的新稿</h3><label>原质量 runId<input maxLength={128} disabled={disabled} value={revisionId} onChange={event=>{cancel();setRevisionRun({scope,runId:event.target.value});setRevisionContext(null);setError(null);}}/></label><button type="button" disabled={disabled||!revisionId.trim()} onClick={()=>{void read('revision-context');}}>明确读取原修订窗口</button><p>沿原运行的规则、审稿模型和两周期累计预算，不替换为当前新启动配置。此处最多创建第二周期，不自动归并或继续第三周期。</p>{currentRevision&&<><p>周期数 {currentRevision.cycleCount} · 当前状态 {currentRevision.status} · 原作者 {currentRevision.authorId}</p><p>{revisionReasons[currentRevision.reason]}</p><p>原来源对象 {currentRevision.source.objectId}。新稿必须仍属于这个对象，实际来源和预算条件由原事务判定。</p><details><summary>真实原状态摘要</summary><pre>{JSON.stringify(currentRevision,null,2)}</pre></details></>}</section>}
      <div className="quality-launch-fields"><label>来源类型<select disabled={disabled} value={fields.kind} onChange={event=>change({...fields,kind:event.target.value as 'outline'|'screenplay',objectId:''})}><option value="screenplay">剧本候选</option><option value="outline">五件套大纲</option></select></label><label>{fields.kind==='outline'?'原大纲 runId':'原剧本 candidateId'}<input maxLength={128} disabled={disabled} value={fields.objectId} onChange={event=>change({...fields,objectId:event.target.value})}/></label><label>来源版本<select value={fields.variant} disabled={disabled} onChange={event=>change({...fields,variant:event.target.value as 'candidate'|'reviewed'})}><option value="reviewed">已审稿</option><option value="candidate">尚未审阅的原候选</option></select></label></div>
      <button type="button" disabled={disabled||!fields.objectId||!currentCaps?.enabled&&!nativeSelected} onClick={()=>{void read('source');}}>明确读取原来源条件</button>
      {currentSource&&<details open><summary>真实来源摘要条件</summary><pre>{JSON.stringify(currentSource.source,null,2)}</pre><p>{'sourceStatus' in currentSource?`已重放原生采用与当前写作依赖，当前交接状态 ${currentSource.handoffState}；创建时仍重新读取来源，不能据此认定三轮通过或真人交接确认。`:'当前新鲜度未检查，未请求原生定稿证明；创建时仍由原服务读取真实来源并判定，不扩为其他稿件。'}</p></details>}
      {revisionMode&&currentRevision&&currentSource&&currentSource.source.kind!==currentRevision.source.kind&&<p>请选择与原运行相同类型、同一对象的新来源版本。</p>}
      <button type="button" disabled={disabled||!currentSource||(revisionMode?!currentRevision?.canRevise||currentSource.source.kind!==currentRevision.source.kind:!currentCaps?.canStart)} onClick={freeze}>{revisionMode?'冻结第二周期修订（尚不提交）':'冻结一次启动命令（尚不创建）'}</button>
    </>}
    {entry&&<aside className="quality-launch-pending"><h3>{entry.status==='frozen'?'原命令尚未发送':'原操作结果仍待确认'}</h3><p>{entry.kind==='revision'?'第二周期修订':'创建新运行'} · 项目 {entry.projectId} · 原作者 {entry.userId} · run {entry.command.runId}。仅保存在当前窗口；关闭前可导出。移除本地记录不会撤销可能已保存的运行。</p><details><summary>完整原命令</summary><pre>{JSON.stringify(entry.command,null,2)}</pre></details>
      {!attached&&<p>已与当前工作区分离。回到原身份和项目后明确恢复，不向其他工作区发送。</p>}
      <div className="quality-launch-actions"><button type="button" onClick={exportOriginal}>导出完整原命令</button><button type="button" disabled={!connected||!sameOwner||writing} onClick={()=>{const original=pending.current;if(!original||!sameOwner)return;retain({...original,scope,attached:true});setMode({scope,value:original.kind==='revision'?'revision':'start'});onOpen();}}>在原身份和项目恢复并打开审阅页</button><button type="button" disabled={!attached||!active||reading||writing} onClick={()=>{void read('record');}}>只读确认原操作</button><button type="button" disabled={!attached||!active||reading||writing} onClick={()=>{void send();}}>{entry.status==='frozen'?entry.kind==='revision'?'确认提交第二周期':'确认创建原质量运行':'仅以原体重试'}</button><button type="button" disabled={writing||reading} onClick={()=>{retain(null);setNotice({scope,text:'已移除本地命令记录，没有撤销服务端可能保存的运行。'});}}>明确移除本地记录</button></div>
    </aside>}
    {active&&currentReceipt&&<section className="quality-launch-receipt"><h3>{currentReceipt.sourceStatus==='historical_quality_revision'?'原第二周期修订已保存':'原质量运行已保存'}</h3><p>{currentReceipt.runId} · 初始状态 {currentReceipt.initialStatus}。这不是当前进度；常驻 worker 可能随后发现运行，实际任务、费用及阶段完成情况需另读。</p><details><summary>完整真实回执</summary><pre>{JSON.stringify(currentReceipt,null,2)}</pre></details><button type="button" disabled={reading||writing||!!entry} onClick={()=>onReport(currentReceipt)}>把真实 runId 带入报告阅读（不读取）</button></section>}
  </section>;
}
