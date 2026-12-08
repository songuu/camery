import {useEffect,useRef,useState} from 'react';
import {snapshotJson} from '@camery/methods/json';
import {ScreenplayRulesSchema} from '@camery/script/screenplay/contracts';
import {ScreenplayProductionSourceQuerySchema,ScreenplayProductionStartCommandSchema,type ScreenplayProductionSourceQuery,type ScreenplayProductionStartReceipt} from '@camery/ir/screenplay-production-start';
import {ApiError,type ApiClient,type Identity} from './api.js';
import {SCREENPLAY_PRODUCTION_PENDING_BYTES,captureScreenplayProductionPending,exportScreenplayProductionPending,parseScreenplayProductionPendingFile,screenplayProductionReceiptMatches,type ScreenplayProductionPendingPayload} from './screenplay-production-pending.js';
import './screenplay-production-start-styles.css';
import {captureOutlineProductionSource,outlineProductionSourceMatches,type OutlineProductionNavigation} from './outline-production-navigation.js';
import type {OutlineProductionSource} from '@camery/ir/outline-production';
import {UpstreamProductionQuerySchema,type UpstreamProductionQuery} from '@camery/ir/production-lineage';

interface Props{client:ApiClient|null;generation:number;projectId:string;identity:Pick<Identity,'tenantId'|'userId'>|null;active:boolean;onOpen:()=>void;onProgress:(receipt:ScreenplayProductionStartReceipt)=>void;onFailure:(problem:unknown)=>void;incomingOutline?:OutlineProductionNavigation}
interface Form{count:string;rules:string;notes:string}
interface Pending{readonly payload:Readonly<ScreenplayProductionPendingPayload>;readonly scope:string;readonly attached:boolean;readonly fileName?:string;readonly fileVersion?:1|2}
type Caps=Awaited<ReturnType<ApiClient['screenplayProductionStartCapabilities']>>;
type Source=Awaited<ReturnType<ApiClient['screenplayProductionSource']>>;
interface OutlineSelection{scope:string;reference:OutlineProductionSource;sequence:number;upstream?:UpstreamProductionQuery}
interface SourceRead{scope:string;key:string;query:ScreenplayProductionSourceQuery;value:Source;outlineSelection:OutlineSelection|null}
interface Ticket{scope:string;client:ApiClient;epoch:number;controller:AbortController}
const emptyForm=():Form=>({count:'10',rules:'',notes:''});
function Raw({value,label}:{value:unknown;label:string}){const[open,setOpen]=useState(false);return <details onToggle={event=>setOpen(event.currentTarget.open)}><summary>{label}</summary>{open&&<pre>{JSON.stringify(value,null,2)}</pre>}</details>;}
function message(problem:unknown){const code=problem instanceof ApiError?problem.code:'UNKNOWN';return ({UNAUTHENTICATED:'会话已不可用，请重新连接；原命令仍保留。',FORBIDDEN:'当前身份不能执行本次操作；原命令仍保留。',SOURCE_POLICY_MISSING:'当前部署尚未接通这项操作；原命令可在接通只读入口后独立确认。',NOT_FOUND:'未找到原记录；这不足以判断此前请求没有保存，原命令继续保留。',CONFLICT:'来源、模型配置或原命令条件发生冲突，请保留原体；新计划需要明确重读。',SNAPSHOT_STALE:'正式快照已变化，请明确重读来源；已冻结原命令不会自动换版本。',WRITE_VERSION_CONFLICT:'项目写入版本已变化，请明确重读来源。',BAD_RESPONSE:'来源身份或完整回执不一致，本次操作未确认。',INPUT_LIMIT:'完整输入超过上限，没有截断成另一个命令。',INVALID_REQUEST:'请填写 1–100 的整数集数、完整真实规则与有效写作要求。',INVALID_INPUT:'输入或原命令不符合当前操作条件。',HASH_FAILED:'原摘要暂不可用，没有重新分配批次身份。',STORAGE_FAILED:'原记录暂不可读，结果保持未确认。',PENDING_FILE_INVALID:'文件编码、结构或原命令字段不符合恢复格式，未载入。',PENDING_FILE_MISMATCH:'文件中的完整载荷、原命令、规则、来源或模型摘要不一致，未载入。'} as Record<string,string>)[code]??'操作未确认；请保留完整原命令后明确重试。';}

/** Fixed root lifetime. Scope/client changes detach the original body before any effect or late request callback. */
export function ScreenplayProductionStartWorkspace({client,generation,projectId,identity,active,onOpen,onProgress,onFailure,incomingOutline}:Props){
  const baseScope=JSON.stringify([generation,projectId,identity?.tenantId??null,identity?.userId??null]);
  const selectedOutline=useRef<OutlineSelection|null>(null),dismissedOutline=useRef<OutlineProductionNavigation|null>(null);
  const binding=useRef({baseScope,client,active,serial:0}),pending=useRef<Pending|null>(null),alive=useRef(true),controller=useRef<AbortController|null>(null),epoch=useRef(0),readBusy=useRef(false),posting=useRef(false);
  const[,render]=useState(0),[reading,setReading]=useState(false),[fileReading,setFileReading]=useState(false),[writing,setWriting]=useState(false),[form,setForm]=useState<{scope:string;value:Form}>({scope:'',value:emptyForm()}),[caps,setCaps]=useState<{scope:string;value:Caps}|null>(null),[source,setSource]=useState<SourceRead|null>(null),[receipt,setReceipt]=useState<{scope:string;value:ScreenplayProductionStartReceipt}|null>(null),[error,setError]=useState<{scope:string;text:string}|null>(null),[notice,setNotice]=useState<{scope:string;text:string}|null>(null),[episodePage,setEpisodePage]=useState(0);
  if(binding.current.baseScope!==baseScope||binding.current.client!==client){
    if(pending.current)pending.current={...pending.current,attached:false};controller.current?.abort();epoch.current++;readBusy.current=false;binding.current={baseScope,client,active,serial:binding.current.serial+1};
  }else binding.current.active=active;
  const scope=baseScope+':'+binding.current.serial,fields=form.scope===scope?form.value:emptyForm(),outlineChoice=selectedOutline.current?.scope===scope?selectedOutline.current:null,sourceKey=JSON.stringify([fields.count,fields.rules,outlineChoice?.reference.handoffDigest??null,outlineChoice?.upstream??null]),currentCaps=caps?.scope===scope?caps.value:null,currentSource=source?.scope===scope&&source.key===sourceKey&&source.outlineSelection===outlineChoice?source:null,currentReceipt=receipt?.scope===scope?receipt.value:null,entry=pending.current;
  const connected=!!client&&!!identity&&!!projectId,sameOwner=!!entry&&entry.payload.tenantId===identity?.tenantId&&entry.payload.userId===identity?.userId&&entry.payload.projectId===projectId,attached=!!entry&&sameOwner&&entry.attached&&entry.scope===scope;
  const scopeNow=()=>binding.current.baseScope+':'+binding.current.serial;
  const renderCurrent=()=>alive.current&&scopeNow()===scope&&binding.current.client===client;
  const retain=(value:Pending|null)=>{pending.current=value;if(alive.current)render(before=>before+1);};
  const cancel=()=>{controller.current?.abort();controller.current=null;epoch.current++;readBusy.current=false;if(alive.current){setReading(false);setFileReading(false);}};
  const fail=(problem:unknown,tag=scope)=>{if(!alive.current||scopeNow()!==tag)return;setError({scope:tag,text:message(problem)});if(problem instanceof ApiError&&['CONFLICT','SNAPSHOT_STALE','WRITE_VERSION_CONFLICT','BAD_RESPONSE'].includes(problem.code))setSource(null);if(problem instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN','PRINCIPAL_BINDING_MISSING'].includes(problem.code))onFailure(problem);};
  function begin():Ticket|null{
    const current=binding.current;if(!renderCurrent()||!current.active||!current.client||!identity||!projectId||posting.current||readBusy.current)return null;cancel();const abort=new AbortController();controller.current=abort;readBusy.current=true;setReading(true);setError(null);setNotice(null);return {scope:scopeNow(),client:current.client,epoch:epoch.current,controller:abort};
  }
  const current=(ticket:Ticket)=>alive.current&&scopeNow()===ticket.scope&&binding.current.client===ticket.client&&binding.current.active&&epoch.current===ticket.epoch&&!ticket.controller.signal.aborted;
  const finish=(ticket:Ticket)=>{if(current(ticket)){controller.current=null;readBusy.current=false;setReading(false);}};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();epoch.current++;};},[]);
  useEffect(()=>{cancel();if(active&&connected&&!pending.current&&!posting.current&&caps?.scope!==scope)void readCapabilities();},[scope,active]);
  async function readCapabilities(){
    const ticket=begin();if(!ticket)return;try{const value=await ticket.client.screenplayProductionStartCapabilities(projectId,ticket.controller.signal);if(current(ticket))setCaps({scope:ticket.scope,value});}catch(problem){if(current(ticket))fail(problem,ticket.scope);}finally{finish(ticket);}
  }
  async function readSource(){
    if(pending.current||!currentCaps?.enabled||!currentCaps.preset)return;
    if(selectedOutline.current?.scope===scope&&selectedOutline.current.upstream&&currentCaps.upstreamEnabled!==true){fail(new ApiError('SOURCE_POLICY_MISSING'));return;}
    let rules:ScreenplayProductionSourceQuery['rules'],count:number;
    try{if(!/^(?:[1-9]|[1-9][0-9]|100)$/.test(fields.count))throw new Error();count=Number(fields.count);rules=ScreenplayRulesSchema.parse(snapshotJson(JSON.parse(fields.rules),32768,65536));}catch{fail(new ApiError('INVALID_REQUEST'));return;}
    const ticket=begin();if(!ticket)return;const owner=identity!,outlineAtRead=selectedOutline.current?.scope===scope?selectedOutline.current:null;if(outlineAtRead&&count>outlineAtRead.reference.plannedEpisodes.length){finish(ticket);setError({scope,text:`这份已采用计划只有 ${outlineAtRead.reference.plannedEpisodes.length} 集，请调整前缀集数。`});return;}setSource(null);setReceipt(null);setEpisodePage(0);
    try{
      const head=await ticket.client.getWorkbenchState(projectId,ticket.controller.signal);if(!current(ticket))return;
      if(outlineAtRead&&head.projectId!==outlineAtRead.reference.nativeProjectId)throw new ApiError('CONFLICT');
      const catalog=await ticket.client.formalScriptCatalog(projectId,{expectedSnapshotRevision:head.snapshotRevision,expectedWriteVersion:head.writeVersion,collection:'episodes',limit:1},head.projectId,ticket.controller.signal);if(!current(ticket))return;
      if(catalog.collection!=='episodes'||catalog.projectId!==head.projectId||catalog.schemaVersion!==head.schemaVersion||catalog.snapshotRevision!==head.snapshotRevision||catalog.writeVersion!==head.writeVersion)throw new ApiError('BAD_RESPONSE');
      if(catalog.items.length===0){setError({scope:ticket.scope,text:'当前正式快照尚无分集，请先完成并采用分集大纲。'});return;}
      if(catalog.items.length!==1)throw new ApiError('BAD_RESPONSE');
      if(catalog.total<count){setError({scope:ticket.scope,text:`当前正式快照实际只有 ${catalog.total} 集，请调整本批集数后重新读取。`});return;}const first=catalog.items[0]!;
      const query=ScreenplayProductionSourceQuerySchema.parse(snapshotJson({nativeProjectId:head.projectId,episodeId:first.id,expectedSnapshotRevision:head.snapshotRevision,rules,episodeCount:count,...(outlineAtRead?.upstream?{upstream:outlineAtRead.upstream}:{})},32768,65536)),value=await ticket.client.screenplayProductionSource(projectId,query,owner.tenantId,owner.userId,ticket.controller.signal);
      if(!current(ticket))return;if(value.packageId!==catalog.packageId||value.plannedEpisodes[0]!.version!==first.version)throw new ApiError('BAD_RESPONSE');
      if((selectedOutline.current?.scope===scope?selectedOutline.current:null)!==outlineAtRead)throw new ApiError('CONFLICT');
      if(outlineAtRead&&!outlineProductionSourceMatches(outlineAtRead.reference,value,outlineAtRead.upstream))throw new ApiError('CONFLICT');
      setSource({scope:ticket.scope,key:sourceKey,query,value,outlineSelection:outlineAtRead});setNotice({scope:ticket.scope,text:'已读取真实前缀计划；尚未保存批次。来源变化时，保存和首集生成仍会按原条件停下。'});
    }catch(problem){if(current(ticket))fail(problem,ticket.scope);}finally{finish(ticket);}
  }
  function change(next:Form,sourceChanged:boolean){if(!renderCurrent()||pending.current||posting.current||readBusy.current)return;cancel();setForm({scope,value:next});setReceipt(null);setError(null);setNotice(null);if(sourceChanged){setSource(null);setEpisodePage(0);}}
  const notesValid=fields.notes.length>0&&fields.notes.length<=2000&&fields.notes.trim().length>0&&fields.notes.isWellFormed()&&!fields.notes.includes('\0');
  const canFreeze=connected&&active&&!!currentSource&&currentCaps?.canStart&&currentCaps.authorId===identity?.userId&&currentCaps.preset?.digest===currentSource.value.presetDigest&&notesValid&&!entry&&!reading&&!writing;
  function freeze(){
    if(!renderCurrent()||!canFreeze||!currentSource||!currentCaps?.preset||!identity||pending.current||posting.current||readBusy.current)return;
    const choice=selectedOutline.current?.scope===scope?selectedOutline.current:null;
    if(currentSource.outlineSelection!==choice||choice&&!outlineProductionSourceMatches(choice.reference,currentSource.value,choice.upstream))return;
    try{
      const command=ScreenplayProductionStartCommandSchema.parse(snapshotJson({...currentSource.query,productionId:'production.'+crypto.randomUUID(),expectedPackageDigest:currentSource.value.packageDigest,expectedContextDigest:currentSource.value.contextDigest,expectedPresetDigest:currentSource.value.presetDigest,notes:fields.notes},32768,65536)),payload=captureScreenplayProductionPending({tenantId:identity.tenantId,userId:identity.userId,projectId,status:'frozen',command,source:currentSource.value,preset:currentCaps.preset});
      retain({payload,scope,attached:true});setReceipt(null);setError(null);setNotice({scope,text:'整批原命令已冻结，尚未发送。确认保存后，已启用的制片 worker 可以逐集开始原编剧任务。'});
    }catch(problem){fail(problem);}
  }
  async function send(){
    const original=pending.current,captured=binding.current,capturedScope=scopeNow();if(!renderCurrent()||!original||!attached||!original.attached||original.scope!==capturedScope||!captured.client||!captured.active||posting.current||readBusy.current)return;
    let sent:Pending;try{sent={...original,payload:captureScreenplayProductionPending({...original.payload,status:'unknown'})};}catch(problem){fail(problem,capturedScope);return;}retain(sent);posting.current=true;setWriting(true);setError(null);setNotice({scope:capturedScope,text:'正在提交冻结原体；结果确认前不会分配另一个批次身份。'});
    const same=()=>alive.current&&scopeNow()===capturedScope&&binding.current.client===captured.client&&pending.current===sent;
    try{const value=await captured.client.screenplayProductionStart(sent.payload.projectId,sent.payload.command,sent.payload.tenantId,sent.payload.userId);if(same()){if(!screenplayProductionReceiptMatches(sent.payload,value))throw new ApiError('BAD_RESPONSE');retain(null);setSource(null);setReceipt({scope:capturedScope,value});setNotice({scope:capturedScope,text:'已确认整批意图保存；实际集次进度与任务费用请另行读取。'});}}
    catch(problem){if(same())fail(problem,capturedScope);}finally{posting.current=false;if(alive.current)setWriting(false);}
  }
  async function recordOriginal(){
    const original=pending.current;if(!original||!attached)return;const ticket=begin();if(!ticket)return;
    try{const value=await ticket.client.screenplayProductionStartRecord(original.payload.projectId,original.payload.command,original.payload.tenantId,original.payload.userId,ticket.controller.signal);if(current(ticket)&&pending.current===original){if(!screenplayProductionReceiptMatches(original.payload,value))throw new ApiError('BAD_RESPONSE');retain(null);setSource(null);setReceipt({scope:ticket.scope,value});setNotice({scope:ticket.scope,text:'已只读确认原意图保存，没有请求生成或派发任务。'});}}
    catch(problem){if(current(ticket)&&pending.current===original)fail(problem,ticket.scope);}finally{finish(ticket);}
  }
  async function openOriginalFile(file:File){
    if(!renderCurrent()||!binding.current.active||pending.current||posting.current||readBusy.current)return;
    const capturedScope=scopeNow(),capturedClient=binding.current.client;cancel();const abort=new AbortController(),job=epoch.current;controller.current=abort;readBusy.current=true;setReading(true);setFileReading(true);setSource(null);setReceipt(null);setError(null);setNotice(null);
    const currentFile=()=>alive.current&&scopeNow()===capturedScope&&binding.current.client===capturedClient&&binding.current.active&&epoch.current===job&&!abort.signal.aborted;
    try{
      if(file.size>SCREENPLAY_PRODUCTION_PENDING_BYTES)throw new ApiError('INPUT_LIMIT');const bytes=new Uint8Array(await file.slice(0,SCREENPLAY_PRODUCTION_PENDING_BYTES+1).arrayBuffer());if(!currentFile())return;
      const recovered=await parseScreenplayProductionPendingFile(bytes,abort.signal,()=>currentFile()&&pending.current===null);if(!currentFile()||pending.current)return;
      retain({payload:recovered.payload,scope:capturedScope,attached:false,fileName:file.name,fileVersion:recovered.fileVersion});setNotice({scope:capturedScope,text:'仅恢复了本地原意图，结果保持未确认。回到原身份与项目后明确恢复，建议先只读确认；没有发送请求。'});
    }catch(problem){if(currentFile()&&!(problem instanceof ApiError&&problem.code==='CANCELLED'))fail(problem,capturedScope);}
    finally{if(currentFile()){controller.current=null;readBusy.current=false;setReading(false);setFileReading(false);}}
  }
  async function exportOriginal(){const original=pending.current;if(!original)return;try{await exportScreenplayProductionPending(original.payload);}catch(problem){fail(problem);}}
  const incoming=incomingOutline&&incomingOutline!==dismissedOutline.current&&incomingOutline.reference.tenantId===identity?.tenantId&&incomingOutline.reference.projectKey===projectId&&incomingOutline.reference.subjectId===identity?.userId?incomingOutline:null;
  function acceptOutline(){
    if(!renderCurrent()||!binding.current.active||!incoming||pending.current||posting.current||readBusy.current)return;
    try{
      const reference=captureOutlineProductionSource(incoming.reference);if(reference.tenantId!==identity?.tenantId||reference.projectKey!==projectId||reference.subjectId!==identity?.userId)return;
      const upstream=incoming.upstream?Object.freeze(UpstreamProductionQuerySchema.parse(snapshotJson(incoming.upstream,2048))):null;
      const count=/^(?:[1-9]|[1-9][0-9]|100)$/.test(fields.count)?Math.min(Number(fields.count),reference.plannedEpisodes.length):Math.min(10,reference.plannedEpisodes.length);
      selectedOutline.current={scope,reference,sequence:incoming.sequence,...(upstream?{upstream}:{})};dismissedOutline.current=incoming;setForm({scope,value:{...fields,count:String(count)}});setSource(null);setReceipt(null);setEpisodePage(0);setError(null);setNotice({scope,text:'已选择这份实际采用计划用于下次来源读取；写作规则和要求保留，尚未读取或保存剧本批次。'});
    }catch(problem){fail(problem);}
  }
  function clearOutline(){if(!renderCurrent()||!binding.current.active||pending.current||posting.current||readBusy.current)return;selectedOutline.current=null;setSource(null);setReceipt(null);setNotice({scope,text:'已解除本次计划及上游关联要求；写作规则、集数与要求保留，尚未重新读取来源。'});}
  if(!active&&!entry)return null;
  const locked=!connected||!active||reading||writing||!!entry;
  return <section className="screenplay-production-start" aria-label="创建多集制片批次"><header><p>PRODUCTION / EXPLICIT BATCH</p><h2>从一份大纲，排出下一批剧本。</h2><span>读取真实前 N 集，冻结原命令，再明确保存整批意图。各集的人审、采用与四账仍需原流程完成。</span></header>
    {error?.scope===scope&&<p role="alert" className="screenplay-production-start-warning">{error.text}</p>}{notice?.scope===scope&&<p role="status">{notice.text}</p>}
    {active&&<><div className="screenplay-production-start-actions"><button type="button" disabled={!connected||reading||writing} onClick={()=>{void readCapabilities();}}>刷新创建能力与模型配置</button>{reading&&<button type="button" onClick={cancel}>停止本次读取</button>}</div>
      <details className="screenplay-production-file"><summary>打开上次导出的完整原命令</summary><p>文件仅在当前浏览器读取，最多 256 KiB；不证明原批次已保存，也不提供权限。导入不会生成新批次身份或发送请求。</p><label>选择原命令 JSON 文件<input type="file" accept=".json,application/json" disabled={reading||writing||!!entry} onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void openOriginalFile(file);}}/></label>{fileReading&&<p role="status">正在读取本地原命令；可以停止本次读取。</p>}{entry&&<p>已有待处理原命令，不能被另一个文件覆盖。</p>}</details>
      {currentCaps&&!currentCaps.canStart&&<p className="screenplay-production-start-caption">当前不能保存新批次：入口可能未接入、创建开关未开、模型未配置或当前身份不是部署编剧作者。原命令仍可独立只读确认。</p>}
      {currentCaps?.preset&&<section className="screenplay-production-start-profile"><h3>{currentCaps.preset.label}</h3><p>以下配置按每集使用，不是整批预留，也不是实际费用。</p><Raw value={currentCaps.preset.execution} label="查看固定模型、价格、单集预留与限制"/></section>}
      {incoming&&<aside className="screenplay-production-start-source"><h3>来自已采用五件套的计划</h3><p>原运行 {incoming.reference.run.id} · 计划 v{incoming.reference.outline.plan.version} · {incoming.reference.plannedEpisodes.length} 集。带入只选择下次读取的计划；现有规则和写作要求保留。</p>{incoming.upstream&&<p>原上游批次 {incoming.upstream.productionId}；接受后将保留该关联要求，并在来源准备时读取原证明。</p>}{entry&&<p>原待确认命令仍需先恢复，不能覆盖。</p>}<button type="button" disabled={locked} onClick={acceptOutline}>用这份已采用计划准备下次来源</button><button type="button" disabled={reading||writing} onClick={()=>{if(!renderCurrent()||posting.current||readBusy.current)return;dismissedOutline.current=incoming;render(before=>before+1);}}>暂不带入</button></aside>}
      {outlineChoice&&<aside className="screenplay-production-start-source"><p>下次来源固定计划：{outlineChoice.reference.outline.plan.id} v{outlineChoice.reference.outline.plan.version} · 最多 {outlineChoice.reference.plannedEpisodes.length} 集。来源读取和原命令固定都会核对同一计划与分集前缀。</p>{outlineChoice.upstream&&<p>本次还要求关联上游批次 {outlineChoice.upstream.productionId}；服务端将读取原批次与真实人审，不能在失败时自动去掉关联。</p>}<button type="button" disabled={locked} onClick={clearOutline}>{outlineChoice.upstream?'解除本次计划与上游关联':'解除本次计划定位'}</button></aside>}
      <div className="screenplay-production-start-fields"><label>从第 1 集开始，共几集<input inputMode="numeric" maxLength={3} value={fields.count} disabled={locked} onChange={event=>change({...fields,count:event.target.value},true)}/></label><label>完整写作规则 JSON<textarea rows={7} maxLength={32768} value={fields.rules} disabled={locked} onChange={event=>change({...fields,rules:event.target.value},true)} aria-describedby="production-rules-help"/><small id="production-rules-help">沿用真实语速与首集五模块配置；不会补造默认规则。</small></label><label>本批写作要求<textarea rows={4} maxLength={2000} value={fields.notes} disabled={locked} onChange={event=>change({...fields,notes:event.target.value},false)}/><small>最多 2000 个 UTF-16 单元，保留原文。</small></label></div>
      <button type="button" disabled={locked||!currentCaps?.enabled||!currentCaps.preset||!fields.rules} onClick={()=>{void readSource();}}>读取已采用大纲与真实前 N 集</button>
      {currentSource&&<section className="screenplay-production-start-source"><h3>本次来源 · 第 1–{currentSource.value.plannedEpisodes.length} 集</h3><p>真实快照 {currentSource.value.snapshotRevision} · 原大纲 v{currentSource.value.outline.plan.version}。尚未保存批次。</p><ol start={episodePage*20+1}>{currentSource.value.plannedEpisodes.slice(episodePage*20,(episodePage+1)*20).map(episode=><li key={episode.id}>第 {episode.number} 集 · 分集版本 {episode.version} · 分集计划 v{episode.episodePlan.version}</li>)}</ol><nav aria-label="来源计划集次分页"><button type="button" disabled={locked||episodePage===0} onClick={()=>setEpisodePage(before=>before-1)}>前 20 集</button><span>第 {episodePage+1} / {Math.ceil(currentSource.value.plannedEpisodes.length/20)} 页</span><button type="button" disabled={locked||(episodePage+1)*20>=currentSource.value.plannedEpisodes.length} onClick={()=>setEpisodePage(before=>before+1)}>后 20 集</button></nav><Raw value={currentSource.value} label="展开完整来源身份、版本与摘要"/>{currentCaps?.preset?.digest!==currentSource.value.presetDigest&&<p className="screenplay-production-start-warning">模型配置已变化，请明确刷新配置并重新读取来源；原待处理命令不会换配置。</p>}</section>}
      {currentSource?.value.upstream&&<p>已核对上游原批次 {currentSource.value.upstream.productionId} 及其五件套人审；关联将随本次原命令固定，实际后续进度仍需另读。</p>}
      <button type="button" disabled={locked||!canFreeze} onClick={freeze}>冻结整批原命令（尚不保存）</button>
    </>}
    {entry&&<aside className="screenplay-production-start-pending"><h3>{entry.payload.status==='frozen'?'原批次命令尚未发送':'原批次保存结果仍待确认'}</h3><p>原项目 {entry.payload.projectId} · 原作者 {entry.payload.userId} · 批次 {entry.payload.command.productionId} · 第 1–{entry.payload.command.episodeCount} 集。仅保留在当前窗口，关闭前可导出；移除不撤销可能已保存的意图或任务。</p>{entry.fileName&&<p>从本地文件打开：{entry.fileName}。文件不证明服务端保存状态；打开文件不会发送请求。</p>}{entry.fileVersion===1&&<p>旧版文件未携带完整载荷和原命令摘要；其来源、规则与模型摘要已在本地匹配，仍须向服务端只读确认原体。</p>}<Raw value={entry.payload} label="查看完整原命令、固定来源和模型配置"/>{!attached&&<p>原命令已与当前工作区分离；回到原身份与项目后明确恢复。</p>}<div className="screenplay-production-start-actions"><button type="button" onClick={()=>{void exportOriginal();}}>导出完整原命令</button><button type="button" disabled={!connected||!sameOwner||reading||writing} onClick={()=>{const original=pending.current;if(!renderCurrent()||!original||!sameOwner||posting.current||readBusy.current)return;retain({...original,scope:scopeNow(),attached:true});onOpen();}}>回原身份与项目恢复</button><button type="button" disabled={!attached||!active||reading||writing} onClick={()=>{void recordOriginal();}}>只读确认原批次</button><button type="button" disabled={!attached||!active||reading||writing} onClick={()=>{void send();}}>{entry.payload.status==='frozen'?'确认保存并允许 worker 推进':'仅以原命令重试保存'}</button><button type="button" disabled={reading||writing} onClick={()=>{if(!renderCurrent()||posting.current||readBusy.current)return;retain(null);setSource(null);setNotice({scope,text:'仅移除了本地原命令，没有撤销服务端可能保存的批次或任务。'});}}>明确移除本地记录</button></div></aside>}
    {active&&currentReceipt&&<section className="screenplay-production-start-receipt"><h3>整批意图已实际保存</h3><p>{currentReceipt.productionId} · {currentReceipt.totalEpisodes} 集。本次回执不代表稿件完成；已启用的 worker 可能独立推进，实际状态需另读。</p><Raw value={currentReceipt} label="查看完整原批次保存回执"/><button type="button" disabled={reading||writing||!!entry} onClick={()=>{if(!binding.current.active||posting.current||readBusy.current||pending.current||scopeNow()!==scope)return;onProgress(currentReceipt);}}>把此批次带入进度阅读（尚不读取）</button></section>}
  </section>;
}
