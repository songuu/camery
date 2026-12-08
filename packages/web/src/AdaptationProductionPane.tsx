import {useEffect,useRef,useState} from 'react';
import type {AdaptationProductionCatalogPage,AdaptationProductionReadState,AdaptationProductionRecord} from '@camery/ir/adaptation-production';
import {ApiError,type ApiClient} from './api.js';
import './adaptation-production-styles.css';
import {adaptationProductionRunReference,type AdaptationProductionRunReference} from './adaptation-production-navigation.js';
import type {AdaptationProductionStartReceipt} from '@camery/ir/adaptation-production-start';

interface Props{client:ApiClient;generation:number;projectId:string;expectedTenantId:string;expectedUserId:string;active:boolean;onFailure:(problem:unknown)=>void;onOpenRun?:(reference:AdaptationProductionRunReference)=>void;incomingBatch?:{readonly receipt:AdaptationProductionStartReceipt;readonly token:string}}
type Caps=Awaited<ReturnType<ApiClient['adaptationProductionCapabilities']>>;
type Item=AdaptationProductionCatalogPage['items'][number];
interface Page{value:AdaptationProductionCatalogPage;trail:Array<string|undefined>;index:number}
interface Ticket{epoch:number;controller:AbortController}
const names:Record<AdaptationProductionReadState,string>={awaiting_bible_start:'等待建立故事抽取运行',awaiting_bible:'等待故事材料候选',awaiting_bible_review:'等待确认故事材料',bible_rejected:'故事材料已驳回',source_changed:'原作来源已变化',brief_changed:'五件套需求已变化',awaiting_outline_start:'等待建立五件套运行',awaiting_outline:'等待五件套候选',awaiting_outline_review:'等待五件套人工审阅',outline_rejected:'五件套已驳回',outline_reviewed:'五件套已有人工审阅'};
const currentNames={not_loaded:'本次未读取',current:'新运行准备时一致',changed:'与批次固定版本不同'};
function errorMessage(problem:unknown){const code=problem instanceof ApiError?problem.code:'UNKNOWN';return ({UNAUTHENTICATED:'会话已不可用，请重新连接。',FORBIDDEN:'当前身份不能读取这份批次。',SOURCE_POLICY_MISSING:'上游制片进度暂未开放。',NOT_FOUND:'尚未找到原批次或其依赖，请重新读取目录。',CONFLICT:'原批次或来源条件发生变化，请明确重读。',BAD_RESPONSE:'批次身份或完整记录不一致，本次结果未显示。',INPUT_LIMIT:'完整记录超过读取上限，没有截断显示。',STORAGE_FAILED:'原批次或领域记录暂不可读，请明确重试。',INVALID_INPUT:'目录位置已不可用，请从第一页重读。',HASH_FAILED:'记录摘要暂不可读，请稍后重试。'} as Record<string,string>)[code]??'暂时无法读取可靠的上游制片进度，请明确重试。';}
function Raw({record}:{record:AdaptationProductionRecord}){const[open,setOpen]=useState(false);return <details onToggle={event=>setOpen(event.currentTarget.open)}><summary>展开本次完整读取记录</summary>{open&&<pre>{JSON.stringify(record,null,2)}</pre>}</details>;}

export function AdaptationProductionPane(props:Props){
  const scope=useRef({client:props.client,generation:props.generation,projectId:props.projectId,tenantId:props.expectedTenantId,userId:props.expectedUserId,key:0});
  if(scope.current.client!==props.client||scope.current.generation!==props.generation||scope.current.projectId!==props.projectId||scope.current.tenantId!==props.expectedTenantId||scope.current.userId!==props.expectedUserId)scope.current={client:props.client,generation:props.generation,projectId:props.projectId,tenantId:props.expectedTenantId,userId:props.expectedUserId,key:scope.current.key+1};
  const binding=scope.current;return <ProductionSession key={binding.key} {...props} bindingCurrent={()=>scope.current===binding}/>;
}
function ProductionSession({client,projectId,expectedTenantId,expectedUserId,active,onFailure,onOpenRun,incomingBatch,bindingCurrent}:Props&{bindingCurrent:()=>boolean}){
  const[caps,setCaps]=useState<Caps|null>(null),[page,setPage]=useState<Page|null>(null),[selected,setSelected]=useState<Item|null>(null),[record,setRecord]=useState<AdaptationProductionRecord|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const alive=useRef(true),visible=useRef(active),callbacks=useRef({onFailure,bindingCurrent,onOpenRun}),controller=useRef<AbortController|null>(null),epoch=useRef(0),selection=useRef<Item|null>(null),loaded=useRef<AdaptationProductionRecord|null>(null),pageRef=useRef<Page|null>(null);
  visible.current=active;callbacks.current={onFailure,bindingCurrent,onOpenRun};
  const allowed=()=>alive.current&&visible.current&&callbacks.current.bindingCurrent();
  const keepRecord=(value:AdaptationProductionRecord|null)=>{loaded.current=value;setRecord(value);};
  const keepPage=(value:Page|null)=>{pageRef.current=value;setPage(value);};
  const clearSelection=()=>{selection.current=null;setSelected(null);keepRecord(null);};
  const cancel=()=>{controller.current?.abort();controller.current=null;epoch.current++;if(alive.current)setBusy(false);};
  const begin=():Ticket|null=>{if(!allowed()||controller.current!==null)return null;const request=new AbortController();controller.current=request;epoch.current++;setBusy(true);return {epoch:epoch.current,controller:request};};
  const current=(ticket:Ticket)=>allowed()&&epoch.current===ticket.epoch&&controller.current===ticket.controller&&!ticket.controller.signal.aborted;
  const finish=(ticket:Ticket)=>{if(current(ticket)){controller.current=null;setBusy(false);}};
  const failed=(problem:unknown)=>{
    keepRecord(null);setError(errorMessage(problem));
    if(problem instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN','PRINCIPAL_BINDING_MISSING'].includes(problem.code)){setCaps(null);keepPage(null);clearSelection();callbacks.current.onFailure(problem);}
  };
  const refreshCapabilities=async()=>{
    const ticket=begin();if(!ticket)return;setCaps(null);keepPage(null);clearSelection();setError('');
    try{const value=await client.adaptationProductionCapabilities(projectId,ticket.controller.signal);if(current(ticket))setCaps(value);}catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}
  };
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();controller.current=null;epoch.current++;};},[]);
  useEffect(()=>{if(!active)cancel();else if(caps===null)void refreshCapabilities();},[active]);
  const readCatalog=async(cursor?:string,trail:Array<string|undefined>=[undefined],index=0)=>{
    if(!caps?.canRead)return;const ticket=begin();if(!ticket)return;keepPage(null);clearSelection();setError('');
    try{const value=await client.adaptationProductionCatalog(projectId,cursor?{cursor}:{},expectedTenantId,expectedUserId,ticket.controller.signal);if(!current(ticket))return;if(value.nextCursor!==null&&trail.slice(0,index+1).includes(value.nextCursor))throw new ApiError('BAD_RESPONSE');keepPage({value,trail,index});}catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}
  };
  const readRecord=async(item:Item)=>{
    if(!caps?.canRead)return;const ticket=begin();if(!ticket)return;selection.current=item;setSelected(item);keepRecord(null);setError('');
    try{
      const value=await client.adaptationProductionRecord(projectId,{productionId:item.productionId,expectedIntentDigest:item.intentDigest},expectedTenantId,expectedUserId,ticket.controller.signal);
      if(!current(ticket)||selection.current!==item)return;
      if(value.bibleRunId!==item.bibleRunId||value.outlineRunId!==item.outlineRunId)throw new ApiError('BAD_RESPONSE');keepRecord(value);
    }catch(problem){if(current(ticket)&&selection.current===item)failed(problem);}finally{finish(ticket);}
  };
  const paginate=(view:Page,direction:'previous'|'next')=>{
    if(!allowed()||controller.current!==null||pageRef.current!==view)return;const index=direction==='previous'?view.index-1:view.index+1,cursor=direction==='previous'?view.trail[index]:view.value.nextCursor??undefined;
    if(index<0||direction==='next'&&!cursor)return;void readCatalog(cursor,direction==='next'?[...view.trail.slice(0,view.index+1),cursor]:view.trail,index);
  };
  const exportRecord=(value:AdaptationProductionRecord)=>{
    if(!allowed()||controller.current!==null||loaded.current!==value)return;
    try{
      const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)+'\n'],{type:'application/json;charset=utf-8'}));
      try{const link=document.createElement('a');link.href=url;link.download=`adaptation-production-${encodeURIComponent(value.productionId)}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
    }catch{setError('导出未完成，当前读取记录仍保留，请明确重试。');}
  };
  const openRun=(value:AdaptationProductionRecord,kind:'bible'|'outline')=>{
    if(!allowed()||controller.current!==null||loaded.current!==value||!callbacks.current.onOpenRun)return;
    try{callbacks.current.onOpenRun(adaptationProductionRunReference(value,kind));}catch(problem){failed(problem);}
  };
  const incoming=incomingBatch?.receipt.tenantId===expectedTenantId&&incomingBatch.receipt.projectKey===projectId&&incomingBatch.receipt.authorId===expectedUserId?incomingBatch:null;
  return <section className="adaptation-production-pane" aria-label="原作到五件套制片进度">
    <header className="adaptation-production-heading"><div><p>PRODUCTION / STORY TO OUTLINE</p><h2>从原作，到可审阅的故事蓝图。</h2><span>跟随一份固定来源，看清故事材料与五件套各自走到哪一步。</span></div><div className="adaptation-production-actions"><button type="button" disabled={!active||busy} onClick={()=>{void refreshCapabilities();}}>刷新阅读能力</button>{busy&&<button type="button" onClick={cancel}>停止本次读取</button>}</div></header>
    {error&&<p className="adaptation-production-error" role="alert">{error}</p>}
    {!caps?<p className="adaptation-production-note">{busy?'正在读取上游制片阅读能力…':'等待阅读能力；可以明确刷新。'}</p>:!caps.canRead?<div className="adaptation-production-empty"><h3>上游制片进度待接入</h3><p>当前尚未读取批次；其他工作台可以继续使用。</p></div>:<>
      <div className="adaptation-production-actions"><button type="button" disabled={!active||busy} onClick={()=>{void readCatalog();}}>读取我的上游批次</button><span>只读 · 手动刷新</span></div>
      {incoming&&<aside className="adaptation-production-freshness"><h3>来自保存回执的原批次</h3><p>{incoming.receipt.productionId} · 这里只带入原编号和摘要，尚未读取当前进度。</p><button type="button" disabled={!active||busy} onClick={()=>{if(!allowed()||controller.current!==null)return;const value=incoming.receipt;void readRecord({productionId:value.productionId,intentDigest:value.intentDigest,bibleRunId:value.bibleRunId,outlineRunId:value.outlineRunId});}}>明确读取此原批次进度</button></aside>}
      <div className="adaptation-production-layout"><aside className="adaptation-production-directory" aria-label="已保存上游批次"><h3>已保存批次</h3>
        {page?<><p>第 {page.index+1} 页 · 本页 {page.value.items.length} 批</p>{page.value.items.length?<ul>{page.value.items.map(item=><li key={item.productionId}><button type="button" aria-pressed={selected?.productionId===item.productionId} disabled={!active||busy} onClick={()=>{if(pageRef.current===page)void readRecord(item);}}>{item.productionId}</button></li>)}</ul>:<p>这次读取没有返回你的批次。</p>}<nav aria-label="上游批次分页"><button type="button" disabled={!active||busy||page.index===0} onClick={()=>paginate(page,'previous')}>上一页</button><button type="button" disabled={!active||busy||page.value.nextCursor===null} onClick={()=>paginate(page,'next')}>下一页</button></nav></>:<p>明确读取目录后，在此选择一份已保存批次。</p>}
      </aside><div className="adaptation-production-detail" aria-live="polite">
        {record?<>
          <p className="adaptation-production-kicker">{record.productionId} · 本次读取快照</p><h3>{names[record.state]}</h3>
          <p className="adaptation-production-note">{record.source.kind==='novel'?'小说':'剧本'} {record.source.documentId} · 固定来源 v{record.source.revision}<br/>五件套需求 {record.outlineBrief.briefId} · v{record.outlineBrief.revision}</p>
          <ol className="adaptation-production-stages"><li><span className="adaptation-production-number" aria-hidden="true">01</span><div><h4>故事材料 · StoryBible</h4>{onOpenRun&&record.bibleRunDigest&&<button type="button" disabled={!active||busy} onClick={()=>openRun(record,'bible')}>带入原运行</button>}<dl><dt>原运行</dt><dd>{record.bibleRunDigest?'已读取原记录':'尚未建立'}</dd><dt>候选</dt><dd>{record.bibleCandidateDigest?'已读取候选':'本次无候选记录'}</dd><dt>人工确认</dt><dd>{record.bibleReviewDigest?record.state==='bible_rejected'?'已驳回':'已确认':'本次无确认记录'}</dd></dl><code>{record.bibleRunId}</code></div></li>
            <li><span className="adaptation-production-number" aria-hidden="true">02</span><div><h4>五件套 · 故事蓝图</h4>{onOpenRun&&record.outlineRunDigest&&<button type="button" disabled={!active||busy} onClick={()=>openRun(record,'outline')}>带入原运行</button>}<dl><dt>原运行</dt><dd>{record.outlineRunDigest?'已读取原记录':'尚未建立'}</dd><dt>候选</dt><dd>{record.outlineCandidateDigest?'已读取候选':'本次无候选记录'}</dd><dt>人工审阅</dt><dd>{record.outlineReviewDigest?record.state==='outline_rejected'?'已驳回':'已有审阅记录':'本次无审阅记录'}</dd></dl><code>{record.outlineRunId}</code></div></li></ol>
          <div className="adaptation-production-freshness"><p>原作当前性：{currentNames[record.sourceCurrent]}</p><p>需求当前性：{currentNames[record.briefCurrent]}</p></div>
          <p className="adaptation-production-note">五件套正式采用、多集剧本、质量与合规未在本页读取。等待候选也可能涉及排队、来源变化或结果未知；具体任务和费用需在原工作台查看。</p>
          <div className="adaptation-production-actions"><button type="button" disabled={!active||busy||selected===null} onClick={()=>{const item=selection.current;if(item&&selected===item)void readRecord(item);}}>重新读取所选批次</button><button type="button" disabled={!active||busy} onClick={()=>exportRecord(record)}>导出本次读取记录</button></div>
          <p className="adaptation-production-note">导出交给浏览器下载，仅包含本次进度；重新读取不会创建任务或代替人工审阅。</p><Raw record={record}/>
        </>:<div className="adaptation-production-empty"><p>ONE SOURCE / TWO HUMAN GATES</p><h3>{selected?'等待这份批次的可靠记录':'选择一批，逐步看清。'}</h3><p>故事材料确认后才进入五件套；每一步由原记录说明。</p></div>}
      </div></div>
    </>}
  </section>;
}
