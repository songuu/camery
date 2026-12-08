import {useEffect,useRef,useState} from 'react';
import type {ScreenplayProductionCatalogPage,ScreenplayProductionRecord} from '@camery/ir/screenplay-production';
import type {ScreenplayProductionStartReceipt} from '@camery/ir/screenplay-production-start';
import {PRODUCTION_CHAIN_BYTES,type ProductionChain} from '@camery/ir/production-chain';
import {ApiError,type ApiClient} from './api.js';
import {productionRunReference,type ScreenplayProductionRunReference} from './screenplay-production-navigation.js';
import {productionEditorialReference} from './screenplay-production-editorial.js';
import type {ScreenplayEditorialReference} from './screenplay-editorial-navigation.js';
import {productionNativeReference,type ScreenplayProductionNativeReference} from './screenplay-production-native-navigation.js';
import type {QualityNativeSourceResult} from '@camery/ir/quality-launch';
import type {ComplianceNativeSourceResult} from '@camery/ir/compliance-launch';
import {productionNativeQualityReference,productionNativeComplianceReference} from './screenplay-production-native-review.js';
import './screenplay-production-styles.css';

interface Props{client:ApiClient;generation:number;projectId:string;expectedTenantId:string;expectedUserId:string;active:boolean;onFailure:(problem:unknown)=>void;incomingBatch?:{readonly receipt:ScreenplayProductionStartReceipt;readonly token:string};onOpenGeneration?:(reference:ScreenplayProductionRunReference)=>void;onOpenNative?:(reference:ScreenplayProductionNativeReference)=>void;onQualitySource?:(reference:ScreenplayEditorialReference)=>void;onComplianceSource?:(reference:ScreenplayEditorialReference)=>void;onNativeQualitySource?:(reference:QualityNativeSourceResult)=>void;onNativeComplianceSource?:(reference:ComplianceNativeSourceResult)=>void}
type Caps=Awaited<ReturnType<ApiClient['screenplayProductionCapabilities']>>;
type Item=ScreenplayProductionCatalogPage['items'][number];
type State=ScreenplayProductionRecord['state']|ScreenplayProductionRecord['episodes'][number]['state'];
interface Page{value:ScreenplayProductionCatalogPage;trail:Array<string|undefined>;index:number}
interface Ticket{epoch:number;controller:AbortController}
const stateNames:Record<State,string>={awaiting_start:'等待制片创建本集',awaiting_generation:'等待原运行交付',awaiting_review:'等待人工审稿',awaiting_native_adoption:'等待剧本采用',awaiting_handoff:'等待采用与连续性证据',awaiting_ledger_adoption:'等待四账采用',handoff_ready:'剧本与四账就绪',scripts_and_ledgers_ready:'整批剧本与四账就绪'};
function errorMessage(problem:unknown){const code=problem instanceof ApiError?problem.code:'UNKNOWN';return ({UNAUTHENTICATED:'会话已不可用，请重新连接。',FORBIDDEN:'当前身份不能读取这份原批次。',SOURCE_POLICY_MISSING:'制片进度阅读尚未接入。',NOT_FOUND:'尚未找到这份已保存的制片意图，请重新读取目录。',CONFLICT:'原来源、写作依赖或所选批次已不满足本次读取条件，请明确重读。',BAD_RESPONSE:'批次身份或完整进度记录不一致，本次结果未显示。',INPUT_LIMIT:'完整记录超过读取上限，没有截断显示为完整进度。',STORAGE_FAILED:'原批次或采用证据暂不可读，请明确重试。',INVALID_INPUT:'目录读取位置已不可用，请从第一页重读。',HASH_FAILED:'完整记录摘要暂不可读，请稍后重试。'} as Record<string,string>)[code]??'暂时无法读取可靠的制片进度，请明确重试。';}
function Raw({value,label}:{value:unknown;label:string}){const[open,setOpen]=useState(false);return <details onToggle={event=>setOpen(event.currentTarget.open)}><summary>{label}</summary>{open&&<pre>{JSON.stringify(value,null,2)}</pre>}</details>;}
function ChainSummary({value}:{value:ProductionChain}){
  const upstream=value.upstream;
  return <aside className="screenplay-production-chain" aria-label="跨批次制片链路">
    <p className="screenplay-production-chain-label">STORY / OUTLINE / SCRIPT</p>
    <h3>{value.state==='not_linked'?'这批剧本没有保存上游关联':value.state==='upstream_not_loaded'?'已有上游关联，当前尚未读取上游':'原上游关联与本次读取相符'}</h3>
    {value.state==='not_linked'?<p>本次只读取了剧本和四账进度。旧批次不会按标题或来源摘要自动补关联。</p>:value.state==='upstream_not_loaded'?<p>已保存上游批次 {value.downstream.upstream!.productionId}；当前项目尚未接入上游阅读，不能判断其当前状态。</p>:upstream&&<dl>
      <div><dt>原故事材料</dt><dd>{upstream.source.kind==='novel'?'小说':'剧本'} · {upstream.source.documentId} · v{upstream.source.revision}</dd></div>
      <div><dt>StoryBible 人工确认</dt><dd>本次读到原确认记录 · {upstream.bibleRunId}</dd></div>
      <div><dt>五件套人工审稿</dt><dd>本次读到原审稿记录 · {upstream.outlineRunId}</dd></div>
      <div><dt>多集剧本与四账</dt><dd>{value.downstream.completedEpisodes} / {value.downstream.totalEpisodes} 集就绪 · {stateNames[value.downstream.state]}</dd></div>
    </dl>}
    <p>上下游为分别读取的记录，可能在不同时间变化。原生大纲采用未在此重新读取；质量与合规未加载，不能据此判断整个阶段已完成。</p>
    <Raw value={value} label="展开上下游完整原记录与关联摘要"/>
  </aside>;
}

export function ScreenplayProductionPane(props:Props){
  const scope=useRef({client:props.client,generation:props.generation,projectId:props.projectId,tenantId:props.expectedTenantId,userId:props.expectedUserId,key:0});
  if(scope.current.client!==props.client||scope.current.generation!==props.generation||scope.current.projectId!==props.projectId||scope.current.tenantId!==props.expectedTenantId||scope.current.userId!==props.expectedUserId)scope.current={client:props.client,generation:props.generation,projectId:props.projectId,tenantId:props.expectedTenantId,userId:props.expectedUserId,key:scope.current.key+1};
  const binding=scope.current;return <ProductionSession key={binding.key} {...props} bindingCurrent={()=>scope.current===binding}/>;
}
function ProductionSession({client,projectId,expectedTenantId,expectedUserId,active,onFailure,bindingCurrent,incomingBatch,onOpenGeneration,onOpenNative,onQualitySource,onComplianceSource,onNativeQualitySource,onNativeComplianceSource}:Props&{bindingCurrent:()=>boolean}){
  const[caps,setCaps]=useState<Caps|null>(null),[page,setPage]=useState<Page|null>(null),[selected,setSelected]=useState<Item|null>(null),[record,setRecord]=useState<ScreenplayProductionRecord|null>(null),[chain,setChain]=useState<ProductionChain|null>(null),[episodePage,setEpisodePage]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const alive=useRef(true),visible=useRef(active),callbacks=useRef({onFailure,bindingCurrent,onOpenGeneration,onOpenNative,onQualitySource,onComplianceSource,onNativeQualitySource,onNativeComplianceSource}),controller=useRef<AbortController|null>(null),epoch=useRef(0),selection=useRef<Item|null>(null),loadedRecord=useRef<ScreenplayProductionRecord|null>(null),loadedChain=useRef<ProductionChain|null>(null);
  visible.current=active;callbacks.current={onFailure,bindingCurrent,onOpenGeneration,onOpenNative,onQualitySource,onComplianceSource,onNativeQualitySource,onNativeComplianceSource};
  const cancel=()=>{controller.current?.abort();controller.current=null;epoch.current++;if(alive.current)setBusy(false);};
  const begin=():Ticket|null=>{if(!alive.current||!visible.current||!callbacks.current.bindingCurrent())return null;cancel();const request=new AbortController();controller.current=request;setBusy(true);return {epoch:epoch.current,controller:request};};
  const current=(ticket:Ticket)=>alive.current&&visible.current&&callbacks.current.bindingCurrent()&&epoch.current===ticket.epoch&&!ticket.controller.signal.aborted;
  const finish=(ticket:Ticket)=>{if(current(ticket)){controller.current=null;setBusy(false);}};
  const keepRecord=(value:ScreenplayProductionRecord|null)=>{loadedChain.current=null;setChain(null);loadedRecord.current=value;setRecord(value);};
  const clearSelection=()=>{selection.current=null;setSelected(null);keepRecord(null);setEpisodePage(0);};
  const failed=(problem:unknown)=>{keepRecord(null);setError(errorMessage(problem));if(problem instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN','PRINCIPAL_BINDING_MISSING'].includes(problem.code))callbacks.current.onFailure(problem);};
  const refreshCapabilities=async()=>{const ticket=begin();if(!ticket)return;setCaps(null);setPage(null);clearSelection();setError('');try{const value=await client.screenplayProductionCapabilities(projectId,ticket.controller.signal);if(current(ticket))setCaps(value);}catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();epoch.current++;};},[]);
  useEffect(()=>{if(!active)cancel();else if(caps===null)void refreshCapabilities();},[active]);
  const readCatalog=async(cursor?:string,trail:Array<string|undefined>=[undefined],index=0)=>{
    if(!caps?.canRead)return;const ticket=begin();if(!ticket)return;setPage(null);clearSelection();setError('');
    try{const value=await client.screenplayProductionCatalog(projectId,cursor?{cursor}:{},expectedTenantId,expectedUserId,ticket.controller.signal);if(!current(ticket))return;if(value.nextCursor!==null&&trail.slice(0,index+1).includes(value.nextCursor))throw new ApiError('BAD_RESPONSE');setPage({value,trail,index});}catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}
  };
  const readRecord=async(item:Item)=>{
    if(!caps?.canRead)return;const ticket=begin();if(!ticket)return;selection.current=item;setSelected(item);keepRecord(null);setEpisodePage(0);setError('');
    try{const value=await client.screenplayProductionRecord(projectId,{productionId:item.productionId,expectedIntentDigest:item.intentDigest},expectedTenantId,expectedUserId,ticket.controller.signal);if(!current(ticket)||selection.current!==item)return;if(value.totalEpisodes!==item.totalEpisodes||value.outline.plan.id!==item.outlinePlan.id||value.outline.plan.version!==item.outlinePlan.version)throw new ApiError('BAD_RESPONSE');keepRecord(value);}catch(problem){if(current(ticket)&&selection.current===item)failed(problem);}finally{finish(ticket);}
  };
  const readChain=async(value:ScreenplayProductionRecord,item:Item)=>{
    if(!caps?.canRead||loadedRecord.current!==value||selection.current!==item)return;const ticket=begin();if(!ticket)return;loadedChain.current=null;setChain(null);setError('');
    try{
      const result=await client.screenplayProductionChain(projectId,{productionId:item.productionId,expectedIntentDigest:item.intentDigest},expectedTenantId,expectedUserId,ticket.controller.signal);
      if(!current(ticket)||selection.current!==item||loadedRecord.current!==value)return;
      if(result.downstream.totalEpisodes!==item.totalEpisodes||result.downstream.outline.plan.id!==item.outlinePlan.id||result.downstream.outline.plan.version!==item.outlinePlan.version)throw new ApiError('BAD_RESPONSE');
      keepRecord(result.downstream);loadedChain.current=result;setChain(result);
    }catch(problem){if(current(ticket)&&selection.current===item&&loadedRecord.current===value)failed(problem);}finally{finish(ticket);}
  };
  const paginate=(view:Page,direction:'previous'|'next')=>{const index=direction==='previous'?view.index-1:view.index+1,cursor=direction==='previous'?view.trail[index]:view.value.nextCursor??undefined;if(index<0||direction==='next'&&!cursor)return;void readCatalog(cursor,direction==='next'?[...view.trail.slice(0,view.index+1),cursor]:view.trail,index);};
  const exportRecord=(value:ScreenplayProductionRecord)=>{
    if(!active||busy||loadedRecord.current!==value||!callbacks.current.bindingCurrent())return;
    try{const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json;charset=utf-8'}));try{const link=document.createElement('a');link.href=url;link.download=`screenplay-production-${value.productionId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}catch{setError('导出未完成，当前读取记录仍保留，请明确重试。');}
  };
  const exportChain=(value:ProductionChain)=>{
    if(!visible.current||busy||controller.current!==null||loadedChain.current!==value||loadedRecord.current!==value.downstream||!callbacks.current.bindingCurrent())return;
    try{
      const text=JSON.stringify(value)+'\n';if(new TextEncoder().encode(text).byteLength>PRODUCTION_CHAIN_BYTES)throw new ApiError('INPUT_LIMIT');
      const url=URL.createObjectURL(new Blob([text],{type:'application/json;charset=utf-8'}));try{const link=document.createElement('a');link.href=url;link.download=`production-chain-${value.productionId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}
    }catch(problem){setError(problem instanceof ApiError?errorMessage(problem):'完整链路导出未完成，已读取记录仍保留，请明确重试。');}
  };
  const openGeneration=(value:ScreenplayProductionRecord,episodeId:string)=>{
    if(!visible.current||busy||controller.current!==null||loadedRecord.current!==value||!callbacks.current.bindingCurrent()||!callbacks.current.onOpenGeneration)return;
    try{callbacks.current.onOpenGeneration(productionRunReference(value,episodeId));}catch(problem){failed(problem);}
  };
  const openNative=(value:ScreenplayProductionRecord,episodeId:string)=>{
    if(!visible.current||busy||controller.current!==null||loadedRecord.current!==value||!callbacks.current.bindingCurrent()||!callbacks.current.onOpenNative)return;
    try{callbacks.current.onOpenNative(productionNativeReference(value,episodeId));}catch(problem){setError(errorMessage(problem));}
  };
  const openEditorial=async(value:ScreenplayProductionRecord,item:Item,episodeId:string,kind:'quality'|'compliance')=>{
    const open=kind==='quality'?callbacks.current.onQualitySource:callbacks.current.onComplianceSource;
    if(!visible.current||busy||controller.current!==null||loadedRecord.current!==value||selection.current!==item||!callbacks.current.bindingCurrent()||!open)return;
    const episode=value.episodes.find(row=>row.episodeId===episodeId);if(!episode?.preparationDigest||!episode.reviewDigest)return;
    const ticket=begin();if(!ticket)return;setError('');
    const sameSelection=()=>current(ticket)&&selection.current===item&&loadedRecord.current===value;
    try{
      const header=await client.screenplayRecordsHeader(projectId,{candidateId:episode.candidateId,variant:'reviewed'},expectedTenantId,ticket.controller.signal);
      if(!sameSelection())return;
      const reference=productionEditorialReference(value,episodeId,header);
      if(reference.tenantId!==expectedTenantId||reference.projectKey!==projectId||reference.subjectId!==expectedUserId)throw new ApiError('BAD_RESPONSE');
      const target=kind==='quality'?callbacks.current.onQualitySource:callbacks.current.onComplianceSource;target?.(reference);
    }catch(problem){
      if(!sameSelection())return;
      const code=problem instanceof ApiError?problem.code:'UNKNOWN',detail=code==='NOT_FOUND'?'尚未找到对应的已审稿记录，不改读其他候选或变体。':code==='CONFLICT'?'已审稿来源与本批次的原准备或人审摘要不一致。':code==='SOURCE_POLICY_MISSING'?'原编剧记录阅读尚未接入。':errorMessage(problem);
      setError(`尚未带入这集的${kind==='quality'?'质量审稿':'合规预审'}来源。${detail}当前批次记录保留，请明确重读后继续。`);
      if(problem instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN','PRINCIPAL_BINDING_MISSING'].includes(problem.code))callbacks.current.onFailure(problem);
    }finally{finish(ticket);}
  };
  const openNativeEditorial=async(value:ScreenplayProductionRecord,item:Item,episodeId:string,kind:'quality'|'compliance')=>{
    const open=kind==='quality'?callbacks.current.onNativeQualitySource:callbacks.current.onNativeComplianceSource;
    if(!visible.current||busy||controller.current!==null||loadedRecord.current!==value||selection.current!==item||!callbacks.current.bindingCurrent()||!open)return;
    const episode=value.episodes.find(row=>row.episodeId===episodeId);if(!episode?.changeId||!episode.scriptReceiptDigest||!episode.preparationDigest||!episode.reviewDigest)return;
    const ticket=begin();if(!ticket)return;setError('');
    const sameSelection=()=>current(ticket)&&selection.current===item&&loadedRecord.current===value;
    const query={nativeProjectId:value.nativeProjectId,episodeId:episode.episodeId,scriptChangeId:episode.changeId,expectedScriptDigest:episode.scriptReceiptDigest};
    try{
      if(kind==='quality'){
        const source=await client.qualityNativeSource(projectId,query,expectedTenantId,expectedUserId,ticket.controller.signal);if(!sameSelection())return;
        callbacks.current.onNativeQualitySource?.(productionNativeQualityReference(value,episodeId,source));
      }else{
        const source=await client.complianceNativeSource(projectId,query,expectedTenantId,expectedUserId,ticket.controller.signal);if(!sameSelection())return;
        callbacks.current.onNativeComplianceSource?.(productionNativeComplianceReference(value,episodeId,source));
      }
    }catch(problem){
      if(!sameSelection())return;
      const code=problem instanceof ApiError?problem.code:'UNKNOWN';
      setError(code==='CONFLICT'?'本集采用证明或原编剧审稿与这次制片观察不一致，请重新读取批次后继续。':code==='SOURCE_POLICY_MISSING'?'当前正式剧本的审阅来源读取尚未接入，批次记录保持。':'尚未取得这集的完整原生审阅来源，未切换其他候选；请明确重读后继续。');
      if(['UNAUTHENTICATED','FORBIDDEN','PRINCIPAL_BINDING_MISSING'].includes(code))callbacks.current.onFailure(problem);
    }finally{finish(ticket);}
  };
  const incoming=incomingBatch?.receipt.tenantId===expectedTenantId&&incomingBatch.receipt.projectKey===projectId&&incomingBatch.receipt.authorId===expectedUserId?incomingBatch:null;
  return <section className="screenplay-production-pane" aria-label="多集制片进度">
    <header className="screenplay-production-heading"><div><p>PRODUCTION / SCRIPT HANDOFF</p><h2>这批剧本，走到哪一集。</h2><span>逐集看交付、人审、采用与四账；进度由原记录读取。</span></div><button type="button" disabled={!active||busy} onClick={()=>{void refreshCapabilities();}}>刷新阅读能力</button></header>
    {error&&<p className="screenplay-production-error" role="alert">{error}</p>}
    {record&&(onQualitySource||onComplianceSource)&&<p className="screenplay-production-note">本集已有人工审稿时，可读取同一原准备与人审记录，带入质量或合规来源。目标工作台仍需明确接受、读取来源并确认创建；这不是质量通过、法律签核或新采用证明。</p>}
    {!caps?<p className="screenplay-production-empty">{busy?'正在读取制片进度阅读能力…':'等待阅读能力；可以明确刷新。'}</p>:!caps.enabled||!caps.canRead?<div className="screenplay-production-empty"><h3>多集制片进度待接入</h3><p>当前尚未读取批次目录或进度。其他剧组工作台可继续使用。</p></div>:<>
      <div className="screenplay-production-actions"><button type="button" disabled={!active||busy} onClick={()=>{void readCatalog();}}>读取我的制片批次</button>{busy&&<button type="button" onClick={cancel}>停止本次读取</button>}<span>只读，手动刷新。</span></div>
      {incoming&&<aside className="screenplay-production-address"><h3>来自保存回执的原批次</h3><p>{incoming.receipt.productionId} · 第 1–{incoming.receipt.totalEpisodes} 集。这里只带入原身份与摘要，尚未读取当前进度。</p><button type="button" disabled={!active||busy} onClick={()=>{if(!visible.current||!callbacks.current.bindingCurrent())return;const value=incoming.receipt;void readRecord({productionId:value.productionId,intentDigest:value.intentDigest,totalEpisodes:value.totalEpisodes,outlinePlan:value.outline.plan});}}>明确读取此原批次进度</button></aside>}
      <div className="screenplay-production-layout"><aside className="screenplay-production-directory" aria-label="我的已保存制片批次"><h3>已保存批次</h3>
        {page?<><p>第 {page.index+1} 页 · 本页 {page.value.items.length} 批</p>{page.value.items.length?<ul>{page.value.items.map(item=><li key={item.productionId}><button type="button" aria-pressed={selected?.productionId===item.productionId} disabled={!active||busy} onClick={()=>{void readRecord(item);}}><strong>{item.productionId}</strong><span>第 1–{item.totalEpisodes} 集 · 大纲 v{item.outlinePlan.version}</span></button></li>)}</ul>:<p>这次目录读取没有返回你的批次。</p>}<nav aria-label="制片批次分页"><button type="button" disabled={!active||busy||page.index===0} onClick={()=>paginate(page,'previous')}>上一页</button><button type="button" disabled={!active||busy||page.value.nextCursor===null} onClick={()=>paginate(page,'next')}>下一页</button></nav></>:<p>先读取自己的已保存批次。目录只显示批次信息，选中后再读进度。</p>}
      </aside><div className="screenplay-production-content">
        {record?<><header className="screenplay-production-summary"><div><p>本次读取 · {record.productionId}</p><h3>{stateNames[record.state]}</h3><span>质量与合规未加载；本页不判断阶段 1 已完成。</span></div><div className="screenplay-production-count"><strong>{record.completedEpisodes}<small> / {record.totalEpisodes}</small></strong><span>集的剧本与四账就绪</span></div></header><div className="screenplay-production-meter" role="img" aria-label={`${record.totalEpisodes} 集中 ${record.completedEpisodes} 集的剧本与四账在本次读取时就绪`}><span style={{width:`${record.completedEpisodes/record.totalEpisodes*100}%`}}/></div>
          {record.upstream&&!chain&&<p className="screenplay-production-note">创建时固定的上游关联：{record.upstream.productionId} · 原五件套运行 {record.upstream.outlineRunId}。这是已保存的关联；可明确读取上下游链路。</p>}
          <div className="screenplay-production-actions"><button type="button" disabled={!active||busy||selected===null} onClick={()=>{if(selected)void readRecord(selected);}}>重新读取所选批次</button><button type="button" disabled={!active||busy} onClick={()=>exportRecord(record)}>导出本次完整记录</button><button type="button" disabled={!active||busy||selected===null} onClick={()=>{if(selected)void readChain(record,selected);}}>读取上游与本批次链路</button></div>
          {chain&&chain.downstream===record&&<><ChainSummary value={chain}/><div className="screenplay-production-actions"><button type="button" disabled={!active||busy} onClick={()=>exportChain(chain)}>导出上下游完整链路</button><span>完整 JSON，最大 320 KiB；下载结果以浏览器为准。</span></div></>}
          <div className="screenplay-production-table-wrap"><table><caption>从第 1 集读取到首个等待点；其后集次仅列计划，标为“未读取”。</caption><thead><tr><th scope="col">集次</th><th scope="col">当前读取状态</th><th scope="col">交付</th><th scope="col">人审</th><th scope="col">剧本采用</th><th scope="col">四账采用</th>{onOpenGeneration&&<th scope="col">原运行</th>}{(onQualitySource||onComplianceSource||onNativeQualitySource||onNativeComplianceSource)&&<th scope="col">审阅接续</th>}{onOpenNative&&<th scope="col">采用与四账</th>}</tr></thead><tbody>{record.plannedEpisodes.slice(episodePage*20,(episodePage+1)*20).map(plan=>{const actual=record.episodes[plan.number-1];return <tr key={plan.id} data-ready={actual?.state==='handoff_ready'}><th scope="row">{String(plan.number).padStart(2,'0')}</th><td>{actual?stateNames[actual.state]:<span className="screenplay-production-unknown">未读取</span>}</td>{(['preparationDigest','reviewDigest','scriptReceiptDigest','previousDigest'] as const).map(field=><td key={field}>{!actual?'未读取':actual[field]?'已确认记录':'本次未确认'}</td>)}{onOpenGeneration&&<td>{actual?.runDigest?<button type="button" disabled={!active||busy} onClick={()=>openGeneration(record,plan.id)}>带入原运行</button>:<span className="screenplay-production-unknown">{actual?'本次无运行记录':'未读取'}</span>}</td>}{(onQualitySource||onComplianceSource||onNativeQualitySource||onNativeComplianceSource)&&<td>{actual?.reviewDigest?<div className="screenplay-production-editorial-actions">{onQualitySource&&<button type="button" disabled={!active||busy||selected===null} onClick={()=>{if(selected)void openEditorial(record,selected,plan.id,'quality');}}>读取已审稿并带入质量来源</button>}{onComplianceSource&&<button type="button" disabled={!active||busy||selected===null} onClick={()=>{if(selected)void openEditorial(record,selected,plan.id,'compliance');}}>读取已审稿并带入合规来源</button>}{actual.changeId&&actual.scriptReceiptDigest&&onNativeQualitySource&&<button type="button" data-native-review disabled={!active||busy||selected===null} onClick={()=>{if(selected)void openNativeEditorial(record,selected,plan.id,'quality');}}>读取采用证明，前往已有质量报告</button>}{actual.changeId&&actual.scriptReceiptDigest&&onNativeComplianceSource&&<button type="button" data-native-review disabled={!active||busy||selected===null} onClick={()=>{if(selected)void openNativeEditorial(record,selected,plan.id,'compliance');}}>读取采用证明，前往已有预审报告</button>}</div>:<span className="screenplay-production-unknown">{actual?'等待本集人工审稿':'未读取'}</span>}</td>}{onOpenNative&&<td>{actual?.changeId?<button type="button" disabled={!active||busy} onClick={()=>openNative(record,plan.id)}>打开原生采用／四账入口</button>:<span className="screenplay-production-unknown">{actual?'本次尚无原生绑定':'未读取'}</span>}</td>}</tr>;})}</tbody></table></div>
          <nav className="screenplay-production-pagination" aria-label="计划集次分页"><button type="button" disabled={!active||busy||episodePage===0} onClick={()=>setEpisodePage(before=>before-1)}>前 20 集</button><span>第 {episodePage+1} / {Math.ceil(record.totalEpisodes/20)} 页</span><button type="button" disabled={!active||busy||(episodePage+1)*20>=record.totalEpisodes} onClick={()=>setEpisodePage(before=>before+1)}>后 20 集</button></nav>
          {(onNativeQualitySource||onNativeComplianceSource)&&<p className="screenplay-production-native-review-note">有采用回执的分集，可先读取当前采用证明，再查看对应的历史质量／预审报告。报告需在审阅页明确查找并读取；此处不会把该集标为质量通过或法律放行。</p>}
          <p className="screenplay-production-note">等待原运行交付可能涉及排队、结果未知或来源变化；具体任务与费用未在本页加载。读取不会创建下一集、回答问题或采用候选。</p><Raw value={record} label="展开完整原身份、版本与本次记录"/>
        </>:<div className="screenplay-production-empty"><p>EPISODE BY EPISODE</p><h3>{selected?`尚未读到批次 ${selected.productionId} 的可靠进度`:'选一批，看清每一步。'}</h3><p>只有实际交付、人工审稿、剧本采用和四账采用记录才能显示为就绪。尚未读到的状态保持未知。</p></div>}
      </div></div>
    </>}
  </section>;
}
