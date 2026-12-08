import {useEffect,useRef,useState} from 'react';
import type {SourcePreflightV1,SourcePreflightIssuePage,SourceWindow} from '@camery/ingest/contracts';
import {ApiError,type ApiClient} from './api.js';
import {sourcePreflightIssueMessage} from './source-labels.js';

interface Props{client:ApiClient;projectId:string;view:SourcePreflightV1;active:boolean;blocked:boolean;onNavigate:(offset:number,pin:SourceWindow)=>void;onFailure:(problem:unknown)=>void}
interface Page{value:SourcePreflightIssuePage;trail:Array<number|undefined>;index:number}
export function SourcePreflightIssuesPane(props:Props){
  const owner=useRef({...props,key:0}),previous=owner.current;
  if(previous.client!==props.client||previous.projectId!==props.projectId||previous.view!==props.view)owner.current={...props,key:previous.key+1};
  const binding=owner.current;return <IssueSession key={binding.key} {...props} bindingCurrent={()=>owner.current===binding}/>;
}
function IssueSession(props:Props&{bindingCurrent:()=>boolean}){
  const [page,setPage]=useState<Page|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const alive=useRef(true),latest=useRef(props),epoch=useRef(0),controller=useRef<AbortController|null>(null),loaded=useRef<Page|null>(null);latest.current=props;
  const allowed=()=>alive.current&&latest.current.active&&!latest.current.blocked&&latest.current.bindingCurrent();
  const cancel=()=>{controller.current?.abort();controller.current=null;epoch.current++;if(alive.current)setBusy(false);};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();epoch.current++;};},[]);
  useEffect(()=>{if(!props.active||props.blocked)cancel();},[props.active,props.blocked]);
  async function read(afterIndex?:number,trail:Array<number|undefined>=[undefined],index=0){
    if(!allowed()||controller.current!==null)return;
    const captured=latest.current,source=captured.view.sourceRef,abort=new AbortController(),job=++epoch.current;controller.current=abort;setBusy(true);setError('');loaded.current=null;setPage(null);
    const current=()=>allowed()&&controller.current===abort&&epoch.current===job&&!abort.signal.aborted;
    try{
      const value=await captured.client.sourcePreflightIssues(captured.projectId,source.documentId,{kind:source.kind,expectedRevision:source.revision,expectedSourceDigest:source.sourceDigest,ordinalRanges:captured.view.selectedRanges.map(range=>({startOrdinal:range.startOrdinal,endOrdinal:range.endOrdinal})),limit:20,...(afterIndex===undefined?{}:{afterIndex})},abort.signal);
      if(!current())return;
      if(value.total!==captured.view.issueCount||(Object.keys(source) as Array<keyof typeof source>).some(key=>value.sourceRef[key]!==source[key])||value.selectedRanges.length!==captured.view.selectedRanges.length||value.selectedRanges.some((range,position)=>{const original=captured.view.selectedRanges[position]!;return range.startOrdinal!==original.startOrdinal||range.endOrdinal!==original.endOrdinal||range.start!==original.start||range.end!==original.end;}))throw new ApiError('BAD_RESPONSE');
      const next={value,trail,index};loaded.current=next;setPage(next);
    }catch(problem){if(!current())return;const code=problem instanceof ApiError?problem.code:'UNKNOWN';setError(code==='CONFLICT'?'来源版本已变化，请重新打开来源并读取范围；不沿旧问题定位。':'完整问题页未能读取，请明确重试；没有把前 200 条当作全量。');if(['UNAUTHENTICATED','FORBIDDEN','PRINCIPAL_BINDING_MISSING'].includes(code))latest.current.onFailure(problem);}
    finally{if(controller.current===abort){controller.current=null;if(alive.current)setBusy(false);}}
  }
  function paginate(view:Page,direction:'previous'|'next'){
    if(!allowed()||loaded.current!==view||controller.current!==null)return;
    const index=direction==='previous'?view.index-1:view.index+1,after=direction==='previous'?view.trail[index]:view.value.nextAfterIndex??undefined;
    if(index<0||direction==='next'&&after===undefined)return;
    void read(after,direction==='next'?[...view.trail.slice(0,view.index+1),after]:view.trail,index);
  }
  function locate(view:Page,item:SourcePreflightIssuePage['items'][number]){
    if(!allowed()||controller.current!==null||loaded.current!==view||!view.value.items.includes(item)||item.issue.locator.kind!=='unit')return;
    latest.current.onNavigate(item.issue.locator.start,{expectedRevision:props.view.sourceRef.revision,expectedSourceDigest:props.view.sourceRef.sourceDigest});
  }
  return <section className="source-preflight-issues" aria-label="全部来源结构问题分页"><header><h4>后续问题也能逐条回到原文。</h4><p>这一固定来源范围共有 {props.view.issueCount.toLocaleString('zh-CN')} 条结构提示。按原顺序逐页读取，每页最多 20 条；文档级提示没有虚构的单元位置。</p></header><div className="source-preflight-actions"><button type="button" className="button subtle" disabled={!props.active||props.blocked||busy} onClick={()=>{void read();}}>从第一条读取完整问题目录</button>{props.view.issuesTruncated&&<button type="button" className="button subtle" disabled={!props.active||props.blocked||busy} onClick={()=>{const after=props.view.issues.length-1;if(after>=0)void read(after,[after],0);}}>从预览后继续（原第 {props.view.issues.length+1} 条）</button>}{busy&&<button type="button" className="button subtle" onClick={cancel}>停止本次问题读取</button>}</div>{error&&<p role="alert">{error}</p>}
    {page&&<><p role="status">本页 {page.value.items.length} 条 / 全范围 {page.value.total.toLocaleString('zh-CN')} 条 · 原修订 {page.value.sourceRef.revision}</p><ol start={(page.value.items[0]?.index??0)+1}>{page.value.items.map(item=><li key={item.index}><strong>原第 {item.index+1} 条 · <code>{item.issue.code}</code></strong><span> · {item.issue.severity==='block'?'阻止':'提示'}</span><p>{sourcePreflightIssueMessage(item.issue.code,item.issue.messageKey)}</p>{item.issue.locator.kind==='unit'?<><p>原单元 {item.issue.locator.ordinal+1} · UTF-16 [{item.issue.locator.start}, {item.issue.locator.end})</p><button type="button" className="button subtle" disabled={!props.active||props.blocked||busy} onClick={()=>locate(page,item)}>定位这条问题的原单元</button></>:<p>文档级提示，原解析器没有提供精确位置。</p>}</li>)}</ol>{page.value.items.length===0&&<p>此有效范围没有后续问题条目，不代表内容质量或合规已通过。</p>}<nav className="source-preflight-actions" aria-label="完整来源问题分页"><button type="button" className="button subtle" disabled={!props.active||props.blocked||busy||page.index===0} onClick={()=>paginate(page,'previous')}>上一页问题</button><span>第 {page.index+1} 页 · 固定原范围</span><button type="button" className="button subtle" disabled={!props.active||props.blocked||busy||page.value.nextAfterIndex===null} onClick={()=>paginate(page,'next')}>下一页问题</button></nav></>}
  </section>;
}
