import {useEffect,useRef,useState} from 'react';
import type {EditorialHeader,EditorialRunCatalogPage} from '@camery/ir/editorial-review';
import type {ShootabilityReport} from '@camery/ir/shootability';
import {ApiError,type ApiClient} from './api.js';
import {shootabilityReviewReference,type ShootabilityReviewReference} from './shootability-review-navigation.js';
import './shootability-review-runs.css';

interface Props{client:ApiClient;generation:number;projectId:string;expectedTenantId:string;expectedUserId:string;report:ShootabilityReport;active:boolean;blocked:boolean;onFailure:(problem:unknown)=>void;onOpen:(reference:ShootabilityReviewReference)=>void}
interface Match{header:EditorialHeader;references:ShootabilityReviewReference[]}
interface View{page:EditorialRunCatalogPage;matches:Match[];unavailable:Array<{runId:string;code:string}>;notMatched:number;trail:Array<string|undefined>;index:number}
export function ShootabilityReviewRunsPane(props:Props){
  const owner=useRef({...props,key:0}),previous=owner.current;
  if(previous.client!==props.client||previous.generation!==props.generation||previous.projectId!==props.projectId||previous.expectedTenantId!==props.expectedTenantId||previous.expectedUserId!==props.expectedUserId||previous.report!==props.report)owner.current={...props,key:previous.key+1};
  const binding=owner.current;return <ReviewRunsSession key={binding.key} {...props} bindingCurrent={()=>owner.current===binding}/>;
}
function ReviewRunsSession(props:Props&{bindingCurrent:()=>boolean}){
  const[view,setView]=useState<View|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const alive=useRef(true),latest=useRef(props),controller=useRef<AbortController|null>(null),epoch=useRef(0),loaded=useRef<View|null>(null);latest.current=props;
  const allowed=()=>alive.current&&latest.current.active&&!latest.current.blocked&&latest.current.bindingCurrent();
  const cancel=()=>{controller.current?.abort();controller.current=null;epoch.current++;if(alive.current)setBusy(false);};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();controller.current=null;epoch.current++;};},[]);
  useEffect(()=>{if(!props.active||props.blocked)cancel();},[props.active,props.blocked]);
  async function read(cursor?:string,trail:Array<string|undefined>=[undefined],index=0){
    if(!allowed()||controller.current!==null)return;
    const captured=latest.current;if(captured.report.scope.kind!=='episode')return;
    const abort=new AbortController(),job=++epoch.current;controller.current=abort;setBusy(true);setError('');
    const current=()=>allowed()&&controller.current===abort&&epoch.current===job&&!abort.signal.aborted;
    try{
      const capabilities=await captured.client.editorialRunCatalogCapabilities(captured.projectId,abort.signal);if(!current())return;
      if(!capabilities.enabled||!capabilities.kinds.includes('quality'))throw new ApiError('SOURCE_POLICY_MISSING');
      const page=await captured.client.editorialRunCatalog(captured.projectId,{kind:'quality',...(cursor?{cursor}:{})},captured.expectedTenantId,captured.expectedUserId,abort.signal);if(!current())return;
      if(new Set(page.items.map(item=>item.runId)).size!==page.items.length||page.nextCursor!==null&&trail.slice(0,index+1).includes(page.nextCursor))throw new ApiError('BAD_RESPONSE');
      const matches:Match[]=[],unavailable:View['unavailable']=[];let notMatched=0;
      for(const item of page.items){
        if(!current())return;
        try{
          const header=await captured.client.editorialHeader(captured.projectId,{kind:'quality',runId:item.runId},captured.expectedTenantId,abort.signal);if(!current())return;
          if(header.runDigest!==item.runDigest||new Set(header.sources.map(source=>source.cycle)).size!==header.sources.length)throw new ApiError('BAD_RESPONSE');
          const references=header.sources.flatMap(source=>{const reference=shootabilityReviewReference(captured.report,header,source.cycle,{tenantId:captured.expectedTenantId,projectKey:captured.projectId,subjectId:captured.expectedUserId});return reference?[reference]:[];});
          if(references.length)matches.push({header,references});else notMatched++;
        }catch(problem){
          if(!current())return;
          if(problem instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN','PRINCIPAL_BINDING_MISSING'].includes(problem.code))throw problem;
          unavailable.push({runId:item.runId,code:problem instanceof ApiError?problem.code:'UNKNOWN'});
        }
      }
      if(!current())return;const next={page,matches,unavailable,notMatched,trail,index};loaded.current=next;setView(next);
    }catch(problem){
      if(!current())return;
      setError(problem instanceof ApiError&&problem.code==='SOURCE_POLICY_MISSING'?'质量运行目录尚未接入，不能判断此分集是否已有制作审阅。':'本页查找未完成，不能据此判断没有制作审阅。已有页面保留原范围，请明确重试。');
      if(problem instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN','PRINCIPAL_BINDING_MISSING'].includes(problem.code))latest.current.onFailure(problem);
    }finally{if(controller.current===abort){controller.current=null;if(alive.current)setBusy(false);}}
  }
  function choose(value:View,match:Match,reference:ShootabilityReviewReference){
    if(!allowed()||controller.current!==null||loaded.current!==value||!value.matches.includes(match)||!match.references.includes(reference))return;
    latest.current.onOpen(reference);
  }
  const disabled=!props.active||props.blocked||busy;
  return <section className="shoot-review-runs" aria-label="分集历史制作审阅"><header><p className="shoot-eyebrow">EPISODE / PRODUCTION REVIEW</p><h2>已有的制作审阅，留了哪些意见。</h2></header><p>按同一业务项目和分集 ID 查找历史质量运行，每次读取一页目录及最多 20 份报告头。关联不证明与当前正式版本一致；原生采用证明未加载，词法画像与模型意见分别阅读。</p>
    {props.report.scope.kind!=='episode'?<p>先选择一个分集，再查找它的历史审阅；不把全项目画像对应到任意一集。</p>:<><p>画像窗口 r{props.report.source.snapshotRevision} / w{props.report.source.writeVersion} · 分集 {props.report.scope.episodeId}</p><div className="shoot-review-actions"><button type="button" disabled={disabled} onClick={()=>{void read();}}>查找此分集的已有质量报告</button>{busy&&<button type="button" onClick={cancel}>停止本次查找</button>}</div></>}
    {error&&<p className="shoot-notice warning" role="alert">{error}</p>}{busy&&<p role="status">正在逐项读取本页真实报告头…</p>}
    {view&&!props.blocked&&<><p className="shoot-caption">目录第 {view.index+1} 页：{view.page.items.length} 个运行；关联 {view.matches.length} 个，不关联 {view.notMatched} 个，未读到可靠报告 {view.unavailable.length} 个。仅描述本页，不表示全项目已查完。</p>{view.matches.length===0&&<p>本页未找到可展示的分集关联。未读项和后续页仍需另读，不能认定没有审阅。</p>}
      <div className="shoot-review-list">{view.matches.map(match=><article key={match.header.runId}><header><h3>{match.header.runId}</h3><span>原状态 {match.header.status}</span></header><p>记录时间 {match.header.createdAt} · {match.header.policy.id} / v{match.header.policy.revision}</p>{match.references.map(reference=>{const source=match.header.sources.find(item=>item.cycle===reference.cycle)!,coverage=match.header.coverage.filter(item=>item.cycle===reference.cycle&&item.phase==='production'),production=coverage.length===1?coverage[0]:null;return <section key={reference.cycle}><h4>周期 {reference.cycle} · 原稿 {source.variant}</h4><p>原审阅来源状态：{source.currentness}。此状态描述原记录来源，不证明当前画像版本已审。</p>{production?<p>制作批次 {production.recordedBatches??'未知'} / {production.expectedBatches} · {production.complete?'记录声明覆盖完整':'覆盖尚未完整'} · 问题 {production.issueCount??'未知'} 条。</p>:<p>未提供唯一的制作阶段覆盖记录，不能推断已审。</p>}<button type="button" disabled={disabled} onClick={()=>choose(view,match,reference)}>带入此周期，阅读制作审阅</button></section>;})}</article>)}</div>
      {view.unavailable.length>0&&<details><summary>本页未读项 · {view.unavailable.length}</summary><ul>{view.unavailable.map(item=><li key={item.runId}>{item.runId} · {item.code}</li>)}</ul></details>}
      <nav aria-label="分集审阅目录分页"><button type="button" disabled={disabled||view.index===0} onClick={()=>{if(loaded.current!==view)return;const index=view.index-1;void read(view.trail[index],view.trail,index);}}>上一页</button><span>第 {view.index+1} 页</span><button type="button" disabled={disabled||view.page.nextCursor===null} onClick={()=>{if(loaded.current===view&&view.page.nextCursor)void read(view.page.nextCursor,[...view.trail.slice(0,view.index+1),view.page.nextCursor],view.index+1);}}>下一页</button></nav>
    </>}
  </section>;
}
