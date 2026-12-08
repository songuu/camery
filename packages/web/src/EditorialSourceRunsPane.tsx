import {useEffect,useRef,useState} from 'react';
import type {EditorialHeader,EditorialRunCatalogPage,EditorialRunQuery} from '@camery/ir/editorial-review';
import type {QualityLaunchSourceQuery} from '@camery/ir/quality-launch';
import {ApiError,type ApiClient} from './api.js';
import {captureEditorialRunSourceReference,editorialReferenceQuery,matchingEditorialSources,editorialSourceVersion,type EditorialSourceRunPick,type EditorialRunSourceReference} from './editorial-source-runs.js';
import './editorial-source-runs.css';

export interface EditorialSourceRunNavigation{readonly kind:EditorialRunQuery['kind'];readonly reference:EditorialRunSourceReference;readonly sequence:number}
interface Props{client:ApiClient;generation:number;projectId:string;expectedTenantId:string;expectedUserId:string;navigation:EditorialSourceRunNavigation;active:boolean;blocked:boolean;onChoose:(entry:EditorialSourceRunPick)=>void;onFailure:(problem:unknown)=>void}
interface Match{header:EditorialHeader;sources:EditorialHeader['sources']}
interface View{page:EditorialRunCatalogPage;target:QualityLaunchSourceQuery;reference:EditorialRunSourceReference;matches:Match[];unavailable:Array<{runId:string;code:string}>;notMatched:number;trail:Array<string|undefined>;index:number}

export function EditorialSourceRunsPane(props:Props){
  const owner=useRef({...props,key:0});
  const previous=owner.current;
  if(previous.client!==props.client||previous.generation!==props.generation||previous.projectId!==props.projectId||previous.expectedTenantId!==props.expectedTenantId||previous.expectedUserId!==props.expectedUserId||previous.navigation.reference!==props.navigation.reference||previous.navigation.kind!==props.navigation.kind||previous.navigation.sequence!==props.navigation.sequence)owner.current={...props,key:previous.key+1};
  const binding=owner.current;return <SourceRunsSession key={binding.key} {...props} bindingCurrent={()=>owner.current===binding}/>;
}

/** A bounded page of real headers, without creating, resuming, approving or repairing any run. */
function SourceRunsSession(props:Props&{bindingCurrent:()=>boolean}){
  const[view,setView]=useState<View|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const alive=useRef(true),latest=useRef(props),controller=useRef<AbortController|null>(null),epoch=useRef(0),loaded=useRef<View|null>(null);latest.current=props;
  const allowed=()=>alive.current&&latest.current.active&&!latest.current.blocked&&latest.current.bindingCurrent();
  const cancel=()=>{controller.current?.abort();controller.current=null;epoch.current++;if(alive.current)setBusy(false);};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();controller.current=null;epoch.current++;};},[]);
  useEffect(()=>{if(!props.active||props.blocked)cancel();},[props.active,props.blocked]);
  async function read(cursor?:string,trail:Array<string|undefined>=[undefined],index=0){
    if(!allowed()||controller.current!==null)return;
    const captured=latest.current,abort=new AbortController();controller.current=abort;const job=++epoch.current;setBusy(true);loaded.current=null;setView(null);setError('');
    const current=()=>allowed()&&controller.current===abort&&epoch.current===job&&!abort.signal.aborted;
    try{
      const kind=captured.navigation.kind,reference=captureEditorialRunSourceReference(captured.navigation.reference,kind),target=editorialReferenceQuery(reference);
      if(reference.tenantId!==captured.expectedTenantId||reference.projectKey!==captured.projectId||reference.subjectId!==captured.expectedUserId||kind==='compliance'&&target.kind!=='screenplay')throw new ApiError('INVALID_REQUEST');
      const capabilities=await captured.client.editorialRunCatalogCapabilities(captured.projectId,abort.signal);if(!current())return;
      if(!capabilities.enabled||!capabilities.kinds.includes(kind))throw new ApiError('SOURCE_POLICY_MISSING');
      const page=await captured.client.editorialRunCatalog(captured.projectId,{kind,...(cursor?{cursor}:{})},captured.expectedTenantId,captured.expectedUserId,abort.signal);if(!current())return;
      if(page.nextCursor!==null&&trail.slice(0,index+1).includes(page.nextCursor))throw new ApiError('BAD_RESPONSE');
      const matches:Match[]=[],unavailable:View['unavailable']=[];let notMatched=0;
      for(const item of page.items){
        if(!current())return;
        try{
          const header=await captured.client.editorialHeader(captured.projectId,{kind,runId:item.runId},captured.expectedTenantId,abort.signal);if(!current())return;
          if(header.runDigest!==item.runDigest||new Set(header.sources.map(source=>source.cycle)).size!==header.sources.length)throw new ApiError('BAD_RESPONSE');
          if(header.sources.some(source=>!source.origin))throw new ApiError('SOURCE_ORIGIN_NOT_LOADED');
          const sources=matchingEditorialSources(header,target);if(sources.length)matches.push({header,sources});else notMatched++;
        }catch(problem){
          if(!current())return;
          if(problem instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN','PRINCIPAL_BINDING_MISSING'].includes(problem.code))throw problem;
          unavailable.push({runId:item.runId,code:problem instanceof ApiError?problem.code:'UNKNOWN'});
        }
      }
      if(!current())return;const result={page,target,reference,matches,unavailable,notMatched,trail,index};loaded.current=result;setView(result);
    }catch(problem){
      if(!current())return;
      setError(problem instanceof ApiError&&problem.code==='SOURCE_POLICY_MISSING'?'此类型的运行目录尚未接入，不能判断有没有关联审阅。':'本页查找未完成，不能据此判断没有关联审阅。请明确重读。');
      if(problem instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN','PRINCIPAL_BINDING_MISSING'].includes(problem.code))latest.current.onFailure(problem);
    }finally{if(controller.current===abort){controller.current=null;if(alive.current)setBusy(false);}}
  }
  function choose(value:View,match:Match,requireVersion=false){
    if(!allowed()||controller.current!==null||loaded.current!==value||!value.matches.includes(match))return;
    if(requireVersion&&!match.sources.some(source=>editorialSourceVersion(source,value.reference)==='matched'))return;
    latest.current.onChoose({kind:value.page.kind,runId:match.header.runId,runDigest:match.header.runDigest,sourceTarget:{...value.target},...(requireVersion?(value.reference.sourceStatus==='native_screenplay_adoption'?{nativeReference:value.reference}:{versionReference:value.reference}):{})});
  }
  const reference=props.navigation.reference,target=editorialReferenceQuery(reference),disabled=!props.active||props.blocked||busy,native=reference.sourceStatus==='native_screenplay_adoption';
  const versionLabels=native?{matched:'原稿与原生采用证明匹配',different:'原稿或原生采用证明不同',not_loaded:'未加载原稿或原生采用选择信息'}:{matched:'原稿摘要匹配',different:'原稿摘要不同',not_loaded:'未加载原稿选择摘要'};
  return <section className="editorial-source-runs" aria-label="查找稿件关联的已有审阅">
    <header><p>THIS DRAFT / SAVED REVIEWS</p><h2>这份稿件，已有哪几次审阅。</h2></header>
    <p>{target.kind==='outline'?'五件套':'剧本'} {target.objectId} · {target.variant} · {props.navigation.kind==='quality'?'质量运行':'合规预审运行'}。</p>
    {native&&<p>本次查找原生变更 {reference.scriptChangeId} · 分集 {reference.episodeId} · 原采用修订 {reference.adoptedRevision}。同时比较原编剧准备／人审摘要与历史原生 target／change／receipt，不能从写作记录相同推定采用证明相同。</p>}
    <p>每次读取一页目录及最多 20 份原报告头。先按原对象与变体查关联，再按原选择器的准备／人审摘要区分版本；原稿摘要匹配仍不代表来源当前、质量通过或法律放行。</p>
    <div className="editorial-source-runs-actions"><button type="button" disabled={disabled} onClick={()=>{void read();}}>查找关联运行第一页</button>{busy&&<button type="button" onClick={()=>{cancel();setError('已停止本页读取，未形成完整结果；不能据此判断没有关联运行。');}}>停止本页查找</button>}</div>
    {error&&<p role="alert" className="editorial-source-runs-warning">{error}</p>}
    {view&&<><p>第 {view.index+1} 页 · 读取 {view.page.items.length} 个运行 · 关联 {view.matches.length} · 本次未关联 {view.notMatched} · 未能确认 {view.unavailable.length}。这些是本页计数。</p>
      {view.matches.length===0&&<p>本页没有读到匹配的关联记录；{view.unavailable.length?'仍有读取未知项，':' '}{view.page.nextCursor!==null?'目录还有后续页。':'目录此次已到末页；这不覆盖未接入存储或以后新增的运行。'}</p>}
      <p>其中 {view.matches.filter(match=>match.sources.some(source=>editorialSourceVersion(source,view.reference)==='matched')).length} 个运行含{native?'原稿与采用证明均匹配':'原稿摘要匹配'}的周期；这不是已完成审阅数量，也不证明当前 Native 版本已审。</p>
      <ul>{view.matches.map(match=>{
        const versionMatched=match.sources.some(source=>editorialSourceVersion(source,view.reference)==='matched');
        return <li key={match.header.runId}><header><h3>{match.header.runId}</h3><span>原状态 {match.header.status}</span></header>
          <p>原创建时间 {match.header.createdAt}。状态和来源均为此次分别读取的历史窗口。</p>
          {match.sources.map(source=><section className="editorial-source-run-cycle" key={source.cycle}>
            <p>关联周期 {source.cycle} · 原来源 {source.currentness} · <code>{source.digest}</code></p>
            <p className="editorial-source-version" data-state={editorialSourceVersion(source,view.reference)}>{versionLabels[editorialSourceVersion(source,view.reference)]}</p>
            {source.recordSelection&&<details><summary>原稿版本选择摘要</summary><pre>{JSON.stringify(source.recordSelection,null,2)}</pre></details>}
            {native&&(source.nativeOrigin===undefined?<p>旧响应未提供原生来源选择信息，未据此判断为普通稿或证明不匹配。</p>:source.nativeOrigin===null?<p>这一周期明确使用普通写作来源，未带入原生采用证明。</p>:<details><summary>历史原生来源选择 · 只读观察</summary><pre>{JSON.stringify(source.nativeOrigin,null,2)}</pre><p>原记录选择信息不授予采用或当前来源权限，不能据此推定审阅通过。</p></details>)}
            {native&&props.navigation.kind==='compliance'&&source.nativeOrigin&&source.nativeOrigin.episodeId===undefined&&<p>原生选择信息未加载实际分集，无法用候选 ID 代替分集进行精确比较。</p>}
          </section>)}
          <div className="editorial-source-runs-actions"><button type="button" disabled={disabled} onClick={()=>choose(view,match)}>仅按关联带入原运行地址</button><button type="button" disabled={disabled||!versionMatched} onClick={()=>choose(view,match,true)}>{native?'按原稿与采用证明匹配带入':'按匹配原稿摘要带入'}</button></div>
        </li>;
      })}</ul>
      {view.unavailable.length>0&&<aside className="editorial-source-runs-warning"><h3>这些原运行本次未能确认</h3><ul>{view.unavailable.map(item=><li key={item.runId}><code>{item.runId}</code> · {item.code}</li>)}</ul><p>不能把读取错误当作没有审阅；可以重读本页。</p></aside>}
      <nav aria-label="稿件关联运行目录分页"><button type="button" disabled={disabled||view.index===0} onClick={()=>{const index=view.index-1;void read(view.trail[index],view.trail,index);}}>上一目录页</button><button type="button" disabled={disabled} onClick={()=>{void read(view.trail[view.index],view.trail,view.index);}}>重读本页</button><button type="button" disabled={disabled||view.page.nextCursor===null} onClick={()=>{const next=view.page.nextCursor;if(next)void read(next,[...view.trail.slice(0,view.index+1),next],view.index+1);}}>下一目录页</button></nav>
    </>}
  </section>;
}
