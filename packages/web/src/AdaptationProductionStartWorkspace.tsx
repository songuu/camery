import {useEffect,useRef,useState} from 'react';
import type {SourceSummary,SourcePage} from '@camery/ingest/contracts';
import type {OutlineBriefSummary,OutlineBriefView} from '@camery/script/outline/http';
import {AdaptationProductionPreparationQuerySchema,AdaptationProductionStartCommandSchema} from '@camery/ir/adaptation-production-start';
import type {AdaptationProductionPreparationQuery,AdaptationProductionStartReceipt} from '@camery/ir/adaptation-production-start';
import {ApiError,type ApiClient,type Identity} from './api.js';
import {ADAPTATION_PRODUCTION_PENDING_BYTES,captureAdaptationProductionPending,exportAdaptationProductionPending,parseAdaptationProductionPendingFile,adaptationProductionReceiptMatches,type AdaptationProductionPendingPayload} from './adaptation-production-pending.js';
import './adaptation-production-start-styles.css';

interface Props{client:ApiClient|null;generation:number;projectId:string;identity:Pick<Identity,'tenantId'|'userId'>|null;active:boolean;onOpen:()=>void;onProgress:(receipt:AdaptationProductionStartReceipt)=>void;onFailure:(problem:unknown)=>void}
interface Pending{readonly payload:Readonly<AdaptationProductionPendingPayload>;readonly scope:string;readonly attached:boolean;readonly fileName?:string}
interface Ticket{scope:string;client:ApiClient;epoch:number;controller:AbortController}
interface Scoped<T>{scope:string;value:T}
interface Directory<T> extends Scoped<T>{trail:Array<string|undefined>;index:number}
type Caps=Awaited<ReturnType<ApiClient['adaptationProductionStartCapabilities']>>;
type Preparation=Awaited<ReturnType<ApiClient['adaptationProductionPreparation']>>;
type Sources=Awaited<ReturnType<ApiClient['list']>>;
type Briefs=Awaited<ReturnType<ApiClient['outlineBriefList']>>;
type SourcePin=Pick<SourcePage,'documentId'|'title'|'kind'|'revision'|'sourceDigest'>;
interface Prepared extends Scoped<Preparation>{query:AdaptationProductionPreparationQuery;key:string}
const defaultLimits=()=>({characters:'12000',bytes:'48000'});
function Raw({value,label}:{value:unknown;label:string}){const[open,setOpen]=useState(false);return <details onToggle={event=>setOpen(event.currentTarget.open)}><summary>{label}</summary>{open&&<pre>{JSON.stringify(value,null,2)}</pre>}</details>;}
function money(amount:number,currency:string){const value=BigInt(amount);return `${currency} ${value/1_000_000n}.${String(value%1_000_000n).padStart(6,'0')}`;}
function message(problem:unknown){const code=problem instanceof ApiError?problem.code:'UNKNOWN';return ({UNAUTHENTICATED:'会话已不可用，请重新连接；原命令保留。',FORBIDDEN:'当前身份不能执行本次操作；原命令保留。',SOURCE_POLICY_MISSING:'当前入口或配置尚未接通；原命令可在阅读入口可用后独立确认。',NOT_FOUND:'未找到本次原记录；原命令仍保留，不能据此判断此前请求未执行。',CONFLICT:'来源、简报、模型配置或原命令已不满足本次条件，请保留原体后明确重读。',BAD_RESPONSE:'完整记录或原身份不一致，本次结果未确认。',INPUT_LIMIT:'整篇分块或完整文件超过限制；没有截取部分来源或生成另一个命令。',INVALID_REQUEST:'请选择已保存的来源和简报，并填写有效的整数分块限制。',INVALID_INPUT:'输入或原命令不符合当前条件。',HASH_FAILED:'完整摘要暂不可用，没有重新分配批次编号。',STORAGE_FAILED:'原记录暂不可读，保存结果保持未确认。',PENDING_FILE_INVALID:'文件编码、结构或完整字段不符合恢复格式，未载入。',PENDING_FILE_MISMATCH:'文件的载荷、命令或准备摘要不一致，未载入。'} as Record<string,string>)[code]??'操作尚未确认，请保留完整原命令后明确重试。';}

/** Fixed root lifetime: scope/client changes detach the original body synchronously, before effects or late replies. */
export function AdaptationProductionStartWorkspace({client,generation,projectId,identity,active,onOpen,onProgress,onFailure}:Props){
  const baseScope=JSON.stringify([generation,projectId,identity?.tenantId??null,identity?.userId??null]);
  const binding=useRef({baseScope,client,active,projectId,tenantId:identity?.tenantId??null,userId:identity?.userId??null,serial:0}),pending=useRef<Pending|null>(null),alive=useRef(true),controller=useRef<AbortController|null>(null),epoch=useRef(0),readBusy=useRef(false),posting=useRef(false);
  const[,render]=useState(0),[reading,setReading]=useState(false),[writing,setWriting]=useState(false),[fileReading,setFileReading]=useState(false);
  const[caps,setCaps]=useState<Scoped<Caps>|null>(null),[source,setSource]=useState<Scoped<SourcePin>|null>(null),[brief,setBrief]=useState<Scoped<OutlineBriefView>|null>(null),[preparation,setPreparation]=useState<Prepared|null>(null),[receipt,setReceipt]=useState<Scoped<AdaptationProductionStartReceipt>|null>(null);
  const[sources,setSources]=useState<Directory<Sources>|null>(null),[briefs,setBriefs]=useState<Directory<Briefs>|null>(null),[limits,setLimits]=useState({scope:'',value:defaultLimits()}),[error,setError]=useState<Scoped<string>|null>(null),[notice,setNotice]=useState<Scoped<string>|null>(null);
  const capsRef=useRef<Scoped<Caps>|null>(null),sourceRef=useRef<Scoped<SourcePin>|null>(null),briefRef=useRef<Scoped<OutlineBriefView>|null>(null),preparedRef=useRef<Prepared|null>(null),receiptRef=useRef<Scoped<AdaptationProductionStartReceipt>|null>(null),sourcesRef=useRef<Directory<Sources>|null>(null),briefsRef=useRef<Directory<Briefs>|null>(null),fieldsRef=useRef({scope:'',value:defaultLimits()});
  if(binding.current.baseScope!==baseScope||binding.current.client!==client){
    if(pending.current)pending.current={...pending.current,attached:false};controller.current?.abort();controller.current=null;epoch.current++;readBusy.current=false;
    binding.current={baseScope,client,active,projectId,tenantId:identity?.tenantId??null,userId:identity?.userId??null,serial:binding.current.serial+1};
  }else binding.current.active=active;
  const scope=baseScope+':'+binding.current.serial,scopeNow=()=>binding.current.baseScope+':'+binding.current.serial;
  const fields=limits.scope===scope?limits.value:defaultLimits();fieldsRef.current={scope,value:fields};
  const currentCaps=caps?.scope===scope?caps.value:null,currentSource=source?.scope===scope?source.value:null,currentBrief=brief?.scope===scope?brief.value:null,currentPrepared=preparation?.scope===scope?preparation:null,currentReceipt=receipt?.scope===scope?receipt.value:null;
  const sourceDirectory=sources?.scope===scope?sources:null,briefDirectory=briefs?.scope===scope?briefs:null,entry=pending.current,connected=!!client&&!!identity&&!!projectId;
  const owner=(value:Pending)=>value.payload.projectId===binding.current.projectId&&value.payload.tenantId===binding.current.tenantId&&value.payload.userId===binding.current.userId;
  const sameOwner=!!entry&&owner(entry),attached=!!entry&&sameOwner&&entry.attached&&entry.scope===scope;
  const renderCurrent=()=>alive.current&&scopeNow()===scope&&binding.current.client===client;
  const retain=(value:Pending|null)=>{pending.current=value;if(alive.current)render(before=>before+1);};
  const keepPrepared=(value:Prepared|null)=>{preparedRef.current=value;setPreparation(value);};
  const keepReceipt=(value:Scoped<AdaptationProductionStartReceipt>|null)=>{receiptRef.current=value;setReceipt(value);};
  const cancel=()=>{controller.current?.abort();controller.current=null;epoch.current++;readBusy.current=false;if(alive.current){setReading(false);setFileReading(false);}};
  const fail=(problem:unknown,tag=scope)=>{
    if(!alive.current||scopeNow()!==tag)return;setError({scope:tag,value:message(problem)});
    if(problem instanceof ApiError&&['CONFLICT','BAD_RESPONSE'].includes(problem.code))keepPrepared(null);
    if(problem instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN','PRINCIPAL_BINDING_MISSING'].includes(problem.code)){capsRef.current=null;setCaps(null);sourceRef.current=null;setSource(null);briefRef.current=null;setBrief(null);sourcesRef.current=null;setSources(null);briefsRef.current=null;setBriefs(null);keepPrepared(null);onFailure(problem);}
  };
  function begin():Ticket|null{
    const current=binding.current;if(!renderCurrent()||!current.active||!current.client||!identity||!projectId||readBusy.current||posting.current)return null;
    cancel();const abort=new AbortController();controller.current=abort;readBusy.current=true;setReading(true);setError(null);setNotice(null);return {scope:scopeNow(),client:current.client,epoch:epoch.current,controller:abort};
  }
  const current=(ticket:Ticket)=>alive.current&&scopeNow()===ticket.scope&&binding.current.client===ticket.client&&binding.current.active&&epoch.current===ticket.epoch&&controller.current===ticket.controller&&!ticket.controller.signal.aborted;
  const finish=(ticket:Ticket)=>{if(current(ticket)){controller.current=null;readBusy.current=false;setReading(false);}};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();controller.current=null;epoch.current++;};},[]);
  useEffect(()=>{cancel();if(active&&connected&&!pending.current&&!posting.current&&capsRef.current?.scope!==scope)void readCapabilities();},[scope,active]);
  async function readCapabilities(){const ticket=begin();if(!ticket)return;capsRef.current=null;setCaps(null);try{const value=await ticket.client.adaptationProductionStartCapabilities(projectId,ticket.controller.signal);if(current(ticket)){const next={scope:ticket.scope,value};capsRef.current=next;setCaps(next);}}catch(problem){if(current(ticket))fail(problem,ticket.scope);}finally{finish(ticket);}}
  async function readSources(cursor?:string,trail:Array<string|undefined>=[undefined],index=0){
    if(pending.current)return;const ticket=begin();if(!ticket)return;sourcesRef.current=null;setSources(null);
    try{const value=await ticket.client.list(projectId,cursor,ticket.controller.signal);if(!current(ticket))return;if(value.nextCursor!==null&&trail.slice(0,index+1).includes(value.nextCursor))throw new ApiError('BAD_RESPONSE');const next={scope:ticket.scope,value,trail,index};sourcesRef.current=next;setSources(next);}catch(problem){if(current(ticket))fail(problem,ticket.scope);}finally{finish(ticket);}
  }
  async function readBriefs(cursor?:string,trail:Array<string|undefined>=[undefined],index=0){
    if(pending.current)return;const ticket=begin();if(!ticket)return;briefsRef.current=null;setBriefs(null);
    try{const value=await ticket.client.outlineBriefList(projectId,cursor,ticket.controller.signal);if(!current(ticket))return;if(value.nextCursor!==null&&trail.slice(0,index+1).includes(value.nextCursor))throw new ApiError('BAD_RESPONSE');const next={scope:ticket.scope,value,trail,index};briefsRef.current=next;setBriefs(next);}catch(problem){if(current(ticket))fail(problem,ticket.scope);}finally{finish(ticket);}
  }
  async function chooseSource(item:SourceSummary,directory:Directory<Sources>){
    if(pending.current||sourcesRef.current!==directory)return;const ticket=begin();if(!ticket)return;keepPrepared(null);keepReceipt(null);sourceRef.current=null;setSource(null);
    try{
      // A page supplies the whole document's identity only; the server preparation later rebuilds all of its text.
      const value=await ticket.client.read(projectId,item.kind,item.documentId,0,ticket.controller.signal);if(!current(ticket))return;
      if(value.revision!==item.revision)throw new ApiError('CONFLICT');
      const next={scope:ticket.scope,value:Object.freeze({documentId:value.documentId,title:value.title,kind:value.kind,revision:value.revision,sourceDigest:value.sourceDigest})};sourceRef.current=next;setSource(next);
    }catch(problem){if(current(ticket))fail(problem,ticket.scope);}finally{finish(ticket);}
  }
  async function chooseBrief(item:OutlineBriefSummary,directory:Directory<Briefs>){
    if(pending.current||briefsRef.current!==directory)return;const ticket=begin();if(!ticket)return;keepPrepared(null);keepReceipt(null);briefRef.current=null;setBrief(null);
    try{const value=await ticket.client.outlineBrief(projectId,item.briefId,item.revision,ticket.controller.signal);if(current(ticket)){const next={scope:ticket.scope,value};briefRef.current=next;setBrief(next);}}catch(problem){if(current(ticket))fail(problem,ticket.scope);}finally{finish(ticket);}
  }
  function query():AdaptationProductionPreparationQuery|null{
    const chosen=sourceRef.current,chosenBrief=briefRef.current,draft=fieldsRef.current;if(chosen?.scope!==scope||chosenBrief?.scope!==scope||draft.scope!==scope)return null;
    if(!/^[1-9][0-9]{0,4}$/.test(draft.value.characters)||!/^[1-9][0-9]{0,4}$/.test(draft.value.bytes))return null;
    const parsed=AdaptationProductionPreparationQuerySchema.safeParse({documentId:chosen.value.documentId,kind:chosen.value.kind,expectedRevision:chosen.value.revision,expectedSourceDigest:chosen.value.sourceDigest,briefId:chosenBrief.value.brief.briefId,expectedBriefRevision:chosenBrief.value.brief.revision,expectedBriefDigest:chosenBrief.value.brief.digest,chunkLimits:{maxCharacters:Number(draft.value.characters),maxBytes:Number(draft.value.bytes)}});return parsed.success?parsed.data:null;
  }
  function changeLimits(value:ReturnType<typeof defaultLimits>){if(!renderCurrent()||!binding.current.active||pending.current||posting.current||readBusy.current)return;fieldsRef.current={scope,value};setLimits({scope,value});keepPrepared(null);keepReceipt(null);setError(null);setNotice(null);}
  async function prepare(){
    if(pending.current||capsRef.current?.scope!==scope||!capsRef.current.value.enabled||!capsRef.current.value.biblePreset||!capsRef.current.value.outlinePreset)return;
    const command=query();if(!command){fail(new ApiError('INVALID_REQUEST'));return;}const ticket=begin();if(!ticket)return;const expectedKey=JSON.stringify(command),user=identity!;keepPrepared(null);keepReceipt(null);
    try{const value=await ticket.client.adaptationProductionPreparation(projectId,command,user.tenantId,user.userId,ticket.controller.signal);if(!current(ticket)||JSON.stringify(query())!==expectedKey)return;keepPrepared({scope:ticket.scope,key:expectedKey,query:command,value});setNotice({scope:ticket.scope,value:'已读取整篇分块与阶段预算；尚未固定或保存批次。'});}catch(problem){if(current(ticket))fail(problem,ticket.scope);}finally{finish(ticket);}
  }
  const profilesMatch=!!currentCaps?.biblePreset&&!!currentCaps.outlinePreset&&!!currentPrepared&&currentCaps.biblePreset.digest===currentPrepared.value.biblePresetDigest&&currentCaps.outlinePreset.digest===currentPrepared.value.outlinePresetDigest;
  const canFreeze=connected&&active&&currentCaps?.canStart&&currentCaps.authorId===identity?.userId&&profilesMatch&&!!currentPrepared&&!entry&&!reading&&!writing;
  function freeze(){
    if(!renderCurrent()||!binding.current.active||!canFreeze||!identity||pending.current||posting.current||readBusy.current||preparedRef.current!==currentPrepared||capsRef.current?.scope!==scope||capsRef.current.value!==currentCaps||JSON.stringify(query())!==currentPrepared?.key)return;
    try{
      const prepared=currentPrepared!,command=AdaptationProductionStartCommandSchema.parse({...prepared.query,productionId:'production.'+crypto.randomUUID(),expectedBiblePresetDigest:prepared.value.biblePresetDigest,expectedOutlinePresetDigest:prepared.value.outlinePresetDigest,expectedPreparationDigest:prepared.value.preparationDigest}),payload=captureAdaptationProductionPending({tenantId:identity.tenantId,userId:identity.userId,projectId,status:'frozen',command,preparation:prepared.value});
      retain({payload,scope,attached:true});keepReceipt(null);setError(null);setNotice({scope,value:'原命令已固定，尚未发送。保存后，已启用的制片流程可以推进；人工确认仍由你完成。'});
    }catch(problem){fail(problem);}
  }
  async function send(){
    const original=pending.current,captured=binding.current,capturedScope=scopeNow();if(!renderCurrent()||!original||!owner(original)||!original.attached||original.scope!==capturedScope||!captured.client||!captured.active||posting.current||readBusy.current)return;
    let sent:Pending;try{sent={...original,payload:captureAdaptationProductionPending({...original.payload,status:'unknown'})};}catch(problem){fail(problem,capturedScope);return;}
    retain(sent);posting.current=true;setWriting(true);setError(null);setNotice({scope:capturedScope,value:'正在保存完整原命令；确认前不会分配另一批次编号。'});
    const same=()=>alive.current&&scopeNow()===capturedScope&&binding.current.client===captured.client&&pending.current===sent;
    try{const value=await captured.client.adaptationProductionStart(sent.payload.projectId,sent.payload.command,sent.payload.tenantId,sent.payload.userId);if(same()){if(!adaptationProductionReceiptMatches(sent.payload,value))throw new ApiError('BAD_RESPONSE');retain(null);keepPrepared(null);keepReceipt({scope:capturedScope,value});setNotice({scope:capturedScope,value:'批次意图已保存；材料、人审及实际费用需另读原记录。'});}}catch(problem){if(same())fail(problem,capturedScope);}finally{posting.current=false;if(alive.current)setWriting(false);}
  }
  async function recordOriginal(){
    const original=pending.current;if(!original||!owner(original)||!original.attached||original.scope!==scopeNow())return;const ticket=begin();if(!ticket)return;
    try{const value=await ticket.client.adaptationProductionStartRecord(original.payload.projectId,original.payload.command,original.payload.tenantId,original.payload.userId,ticket.controller.signal);if(current(ticket)&&pending.current===original){if(!adaptationProductionReceiptMatches(original.payload,value))throw new ApiError('BAD_RESPONSE');retain(null);keepPrepared(null);keepReceipt({scope:ticket.scope,value});setNotice({scope:ticket.scope,value:'已只读确认原批次意图保存，没有请求新任务。'});}}catch(problem){if(current(ticket)&&pending.current===original)fail(problem,ticket.scope);}finally{finish(ticket);}
  }
  async function openFile(file:File){
    if(!renderCurrent()||!binding.current.active||pending.current||posting.current||readBusy.current)return;cancel();const capturedScope=scopeNow(),capturedClient=binding.current.client,abort=new AbortController(),job=epoch.current;controller.current=abort;readBusy.current=true;setReading(true);setFileReading(true);keepPrepared(null);keepReceipt(null);setError(null);setNotice(null);
    const currentFile=()=>alive.current&&scopeNow()===capturedScope&&binding.current.client===capturedClient&&binding.current.active&&epoch.current===job&&!abort.signal.aborted;
    try{if(file.size>ADAPTATION_PRODUCTION_PENDING_BYTES)throw new ApiError('INPUT_LIMIT');const bytes=new Uint8Array(await file.slice(0,ADAPTATION_PRODUCTION_PENDING_BYTES+1).arrayBuffer());if(!currentFile())return;const payload=await parseAdaptationProductionPendingFile(bytes,abort.signal,()=>currentFile()&&pending.current===null);if(!currentFile()||pending.current)return;retain({payload,scope:capturedScope,attached:false,fileName:file.name});setNotice({scope:capturedScope,value:'只恢复了本地原命令。回到原身份与项目后明确恢复，建议先只读确认；没有发送请求。'});}catch(problem){if(currentFile()&&!(problem instanceof ApiError&&problem.code==='CANCELLED'))fail(problem,capturedScope);}finally{if(currentFile()){controller.current=null;readBusy.current=false;setReading(false);setFileReading(false);}}
  }
  async function exportOriginal(){const original=pending.current,capturedScope=scopeNow();if(!original)return;try{await exportAdaptationProductionPending(original.payload);}catch(problem){fail(problem,capturedScope);}}
  const paginateSources=(view:Directory<Sources>,next:boolean)=>{if(sourcesRef.current!==view)return;const index=view.index+(next?1:-1),cursor=next?view.value.nextCursor??undefined:view.trail[index];if(index<0||next&&!cursor)return;void readSources(cursor,next?[...view.trail.slice(0,view.index+1),cursor]:view.trail,index);};
  const paginateBriefs=(view:Directory<Briefs>,next:boolean)=>{if(briefsRef.current!==view)return;const index=view.index+(next?1:-1),cursor=next?view.value.nextCursor??undefined:view.trail[index];if(index<0||next&&!cursor)return;void readBriefs(cursor,next?[...view.trail.slice(0,view.index+1),cursor]:view.trail,index);};
  if(!active&&!entry)return null;
  const locked=!connected||!active||reading||writing||!!entry;
  return <section className="adaptation-production-start" aria-label="创建原作到五件套制片批次"><header><p>PRODUCTION / FROM A WHOLE SOURCE</p><h2>给这部原作，安排一个故事蓝图。</h2><span>选择整篇来源与已保存简报，读取实际分块和预算，再固定原命令。两个人工审阅关口保持独立。</span></header>
    {error?.scope===scope&&<p role="alert" className="adaptation-production-start-warning">{error.value}</p>}{notice?.scope===scope&&<p role="status">{notice.value}</p>}
    {active&&<><div className="adaptation-production-start-actions"><button type="button" disabled={!connected||reading||writing} onClick={()=>{void readCapabilities();}}>刷新创建能力与模型配置</button>{reading&&<button type="button" onClick={cancel}>停止本次读取</button>}</div>
      <details><summary>打开之前导出的完整原命令</summary><p>仅在当前浏览器读取，UTF-8 JSON，最多 64 KiB。文件不提供权限，也不证明批次已保存。</p><label>选择原命令文件<input type="file" accept=".json,application/json" disabled={reading||writing||!!entry} onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void openFile(file);}}/></label>{fileReading&&<p role="status">正在读取本地原命令；可以停止本次读取。</p>}</details>
      {currentCaps&&!currentCaps.canStart&&<p className="adaptation-production-start-caption">当前不能创建新批次；入口、开关、模型或当前提出人条件尚不齐备。原命令仍可独立只读确认。</p>}
      {currentCaps&&(currentCaps.biblePreset||currentCaps.outlinePreset)&&<p className="adaptation-production-start-caption">故事材料：{currentCaps.biblePreset?.label??'尚未配置'} · 五件套：{currentCaps.outlinePreset?.label??'尚未配置'}</p>}
      <div className="adaptation-production-start-choices"><section><p className="adaptation-production-start-kicker">01 / SOURCE</p><h3>选一份完整原作</h3><button type="button" disabled={locked} onClick={()=>{void readSources();}}>读取来源目录</button>{currentSource&&<p>已选 {currentSource.title} · {currentSource.kind==='novel'?'小说':'剧本'} v{currentSource.revision}</p>}{sourceDirectory&&<><p>来源目录第 {sourceDirectory.index+1} 页 · 本页 {sourceDirectory.value.items.length} 项</p><ul>{sourceDirectory.value.items.map(item=><li key={item.kind+':'+item.documentId}><button type="button" disabled={locked} aria-pressed={currentSource?.documentId===item.documentId&&currentSource.kind===item.kind&&currentSource.revision===item.revision} onClick={()=>{void chooseSource(item,sourceDirectory);}}><strong>{item.title}</strong><span>{item.kind==='novel'?'小说':'剧本'} · v{item.revision}</span></button></li>)}</ul>{sourceDirectory.value.items.length===0&&<p>这次目录没有返回来源；可先到来源页导入。</p>}<nav aria-label="创建批次来源目录分页"><button type="button" disabled={locked||sourceDirectory.index===0} onClick={()=>paginateSources(sourceDirectory,false)}>上一页</button><button type="button" disabled={locked||sourceDirectory.value.nextCursor===null} onClick={()=>paginateSources(sourceDirectory,true)}>下一页</button></nav></>}</section>
        <section><p className="adaptation-production-start-kicker">02 / CREATIVE BRIEF</p><h3>选一份已保存简报</h3><button type="button" disabled={locked} onClick={()=>{void readBriefs();}}>读取简报目录</button>{currentBrief&&<p>{currentBrief.brief.briefId} · v{currentBrief.brief.revision} · {currentBrief.brief.episodeCount} 集</p>}{briefDirectory&&<><p>简报目录第 {briefDirectory.index+1} 页 · 本页 {briefDirectory.value.items.length} 项</p><ul>{briefDirectory.value.items.map(item=><li key={item.briefId+':'+item.revision}><button type="button" disabled={locked} aria-pressed={currentBrief?.brief.briefId===item.briefId&&currentBrief.brief.revision===item.revision} onClick={()=>{void chooseBrief(item,briefDirectory);}}><strong>{item.notesPreview}</strong><span>{item.briefId} · v{item.revision}</span></button></li>)}</ul>{briefDirectory.value.items.length===0&&<p>这次目录没有返回简报；可先在剧作大纲页保存创作要求。</p>}<nav aria-label="创建批次简报目录分页"><button type="button" disabled={locked||briefDirectory.index===0} onClick={()=>paginateBriefs(briefDirectory,false)}>上一页</button><button type="button" disabled={locked||briefDirectory.value.nextCursor===null} onClick={()=>paginateBriefs(briefDirectory,true)}>下一页</button></nav></>}</section></div>
      <div className="adaptation-production-start-limits"><label>单块字符上限<input inputMode="numeric" maxLength={5} value={fields.characters} disabled={locked} onChange={event=>changeLimits({...fields,characters:event.target.value})}/><small>2–20000 个 UTF-16 单元</small></label><label>单块 UTF-8 字节上限<input inputMode="numeric" maxLength={5} value={fields.bytes} disabled={locked} onChange={event=>changeLimits({...fields,bytes:event.target.value})}/><small>4–60000 字节</small></label></div>
      <button type="button" disabled={locked||!currentSource||!currentBrief||!currentCaps?.enabled||!currentCaps.biblePreset||!currentCaps.outlinePreset} onClick={()=>{void prepare();}}>读取整篇分块与阶段预算</button>
      {currentPrepared&&<section className="adaptation-production-start-prepared"><h3>整篇准备 · {currentPrepared.value.totalCharacters} 字符，{currentPrepared.value.totalChunks} 块</h3><p>五件套简报计划 {currentPrepared.value.episodeCount} 集。以下仅含故事抽取与五件套的预留，实际费用和逐集剧本另行读取。</p><table><caption>本次固定配置的阶段预留；两阶段币种分别展示。</caption><thead><tr><th scope="col">阶段</th><th scope="col">预留 tokens</th><th scope="col">预留金额</th></tr></thead><tbody><tr><th scope="row">故事材料 · {currentPrepared.value.totalChunks} 块</th><td>{currentPrepared.value.bibleReservation.tokens}</td><td>{money(currentPrepared.value.bibleReservation.costMicros,currentPrepared.value.bibleReservation.currency)}</td></tr><tr><th scope="row">五件套 · 1 次</th><td>{currentPrepared.value.outlineReservation.tokens}</td><td>{money(currentPrepared.value.outlineReservation.costMicros,currentPrepared.value.outlineReservation.currency)}</td></tr></tbody></table>{!profilesMatch&&<p className="adaptation-production-start-warning">模型配置与本次准备不一致，请明确刷新配置并重新准备。</p>}<Raw value={currentPrepared.value} label="查看完整准备版本、摘要与预算限制"/></section>}
      <button type="button" disabled={locked||!canFreeze} onClick={freeze}>固定整批原命令（尚不保存）</button>
    </>}
    {entry&&<aside className="adaptation-production-start-pending"><h3>{entry.payload.status==='frozen'?'原批次命令尚未发送':'原批次保存结果仍待确认'}</h3><p>项目 {entry.payload.projectId} · 提出人 {entry.payload.userId} · 批次 {entry.payload.command.productionId}</p><p>原文 {entry.payload.command.documentId} v{entry.payload.command.expectedRevision} · 简报 {entry.payload.command.briefId} v{entry.payload.command.expectedBriefRevision}。原体仅在当前窗口，关闭前可导出。</p>{entry.fileName&&<p>从本地文件打开：{entry.fileName}；尚未证明服务端保存结果。</p>}<Raw value={entry.payload} label="查看完整原命令和固定准备记录"/>{!attached&&<p>原命令已与当前工作区分离，请回到原身份与项目后明确恢复。</p>}<div className="adaptation-production-start-actions"><button type="button" onClick={()=>{void exportOriginal();}}>导出完整原命令</button>{!attached&&<button type="button" disabled={!connected||!sameOwner||reading||writing} onClick={()=>{const original=pending.current;if(!renderCurrent()||!original||!owner(original)||posting.current||readBusy.current)return;retain({...original,scope:scopeNow(),attached:true});onOpen();}}>回原身份与项目恢复</button>}<button type="button" disabled={!attached||!active||reading||writing} onClick={()=>{void recordOriginal();}}>只读确认原批次</button><button type="button" disabled={!attached||!active||reading||writing} onClick={()=>{void send();}}>{entry.payload.status==='frozen'?'确认保存并允许制片流程推进':'仅以原命令重试保存'}</button><button type="button" disabled={reading||writing} onClick={()=>{if(!renderCurrent()||posting.current||readBusy.current||pending.current!==entry)return;retain(null);keepPrepared(null);keepReceipt(null);setNotice({scope,value:'仅移除了本地原命令，没有撤销服务端可能保存的批次或任务。'});}}>明确移除本地记录</button></div><p>建议先只读确认；移除本地记录不撤销任何已保存意图或任务。</p></aside>}
    {active&&currentReceipt&&<section className="adaptation-production-start-receipt"><h3>批次意图已实际保存</h3><p>{currentReceipt.productionId}。这份回执不表示材料已完成；实际生成与人审进度需另读。</p><Raw value={currentReceipt} label="查看完整原批次保存回执"/><button type="button" disabled={reading||writing||!!entry} onClick={()=>{if(!renderCurrent()||!binding.current.active||posting.current||readBusy.current||pending.current||receiptRef.current?.scope!==scope||receiptRef.current.value!==currentReceipt)return;onProgress(currentReceipt);}}>把原批次带入进度阅读（尚不读取）</button></section>}
  </section>;
}
