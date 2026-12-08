import {useEffect,useId,useRef,useState} from 'react';
import type {SourcePreflightV1,SourceSearchPage,SourceWindow} from '@camery/ingest/contracts';
import {ApiError,type ApiClient} from './api.js';
import './source-search.css';

interface Props{client:ApiClient;projectId:string;view:SourcePreflightV1;active:boolean;blocked:boolean;onNavigate:(offset:number,pin:SourceWindow)=>void;onFailure:(problem:unknown)=>void}
interface Page{value:SourceSearchPage;trail:Array<number|undefined>;index:number}
export function SourceSearchPane(props:Props){
  const owner=useRef({...props,sequence:0}),before=owner.current;
  if(before.client!==props.client||before.projectId!==props.projectId||before.view!==props.view)owner.current={...props,sequence:before.sequence+1};
  const binding=owner.current;return <SearchSession key={binding.sequence} {...props} bindingCurrent={()=>owner.current===binding}/>;
}
function SearchSession(props:Props&{bindingCurrent:()=>boolean}){
  const [literal,setLiteral]=useState(''),[page,setPage]=useState<Page|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const inputId=useId(),alive=useRef(true),latest=useRef({...props,literal}),epoch=useRef(0),controller=useRef<AbortController|null>(null),loaded=useRef<Page|null>(null);latest.current={...props,literal};
  const allowed=()=>alive.current&&latest.current.active&&!latest.current.blocked&&latest.current.bindingCurrent();
  const cancel=()=>{controller.current?.abort();controller.current=null;epoch.current++;if(alive.current)setBusy(false);};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();epoch.current++;};},[]);
  useEffect(()=>{if(!props.active||props.blocked)cancel();},[props.active,props.blocked]);
  function change(text:string){
    if(!allowed())return;cancel();latest.current={...latest.current,literal:text};loaded.current=null;setLiteral(text);setPage(null);setError('');
  }
  async function read(afterIndex?:number,trail:Array<number|undefined>=[undefined],index=0,expectedTotal?:number){
    if(!allowed()||controller.current!==null||!latest.current.literal.length)return;
    const actual=latest.current,source=actual.view.sourceRef,abort=new AbortController(),job=++epoch.current;controller.current=abort;loaded.current=null;setPage(null);setBusy(true);setError('');
    const current=()=>allowed()&&epoch.current===job&&controller.current===abort&&!abort.signal.aborted&&latest.current.literal===actual.literal;
    try{
      const value=await actual.client.sourceSearch(actual.projectId,source.documentId,{kind:source.kind,expectedRevision:source.revision,expectedSourceDigest:source.sourceDigest,ordinalRanges:actual.view.selectedRanges.map(range=>({startOrdinal:range.startOrdinal,endOrdinal:range.endOrdinal})),literal:actual.literal,limit:20,...(afterIndex===undefined?{}:{afterIndex})},abort.signal);
      if(!current())return;
      if(expectedTotal!==undefined&&value.total!==expectedTotal||(Object.keys(source) as Array<keyof typeof source>).some(key=>value.sourceRef[key]!==source[key])||value.selectedRanges.length!==actual.view.selectedRanges.length||value.selectedRanges.some((range,position)=>{const original=actual.view.selectedRanges[position]!;return range.startOrdinal!==original.startOrdinal||range.endOrdinal!==original.endOrdinal||range.start!==original.start||range.end!==original.end;}))throw new ApiError('BAD_RESPONSE');
      const next={value,trail,index};loaded.current=next;setPage(next);
    }catch(problem){if(!current())return;const code=problem instanceof ApiError?problem.code:'UNKNOWN';setError(code==='CONFLICT'?'来源版本已变化，请重新打开来源并读取范围；未沿旧结果跳转。':code==='INVALID_REQUEST'?'请填写 1–256 个 UTF-16 单元的完整字面词句，不能包含 NUL 或不完整字符。':'原文查找未完成，请明确重试；未把读取失败当作零命中。');if(['UNAUTHENTICATED','FORBIDDEN','PRINCIPAL_BINDING_MISSING'].includes(code))latest.current.onFailure(problem);}
    finally{if(controller.current===abort){controller.current=null;if(alive.current)setBusy(false);}}
  }
  function paginate(original:Page,direction:'previous'|'next'){
    if(!allowed()||controller.current!==null||loaded.current!==original||original.value.literal!==latest.current.literal)return;
    const index=direction==='previous'?original.index-1:original.index+1,after=direction==='previous'?original.trail[index]:original.value.nextAfterIndex??undefined;
    if(index<0||direction==='next'&&after===undefined)return;
    void read(after,direction==='next'?[...original.trail.slice(0,original.index+1),after]:original.trail,index,original.value.total);
  }
  function locate(original:Page,item:SourceSearchPage['items'][number]){
    if(!allowed()||controller.current!==null||loaded.current!==original||original.value.literal!==latest.current.literal||!original.value.items.includes(item))return;
    const source=latest.current.view.sourceRef;latest.current.onNavigate(item.start,{expectedRevision:source.revision,expectedSourceDigest:source.sourceDigest});
  }
  const disabled=!props.active||props.blocked||busy;
  return <section className="source-search" aria-label="固定来源范围原文查找"><header><p>SOURCE / LITERAL FIND</p><h4>回到原句出现的地方。</h4></header><p>在刚读取的 {props.view.selectedRanges.length} 段范围内查找完整字面词句。大小写、空白和换行逐字匹配，保留重叠命中；不同范围不拼接。</p>
    <label htmlFor={inputId}>查找词句 · 最多 256 个 UTF-16 单元</label><textarea id={inputId} rows={2} maxLength={256} spellCheck={false} value={literal} disabled={!props.active||props.blocked} onChange={event=>change(event.target.value)}/>
    <div className="source-preflight-actions"><button type="button" className="button subtle" disabled={disabled||!literal.length} onClick={()=>{void read();}}>查找所选原文</button>{busy&&<button type="button" className="button subtle" onClick={cancel}>停止本次查找</button>}</div>
    {busy&&<p role="status">正在读取固定来源的完整命中范围…</p>}{error&&<p role="alert">{error}</p>}
    {page&&<><p role="status">共 {page.value.total.toLocaleString('zh-CN')} 处命中 · 本页 {page.value.items.length} 处 · 原修订 {page.value.sourceRef.revision}</p>
      {page.value.total===0&&<p>完整所选范围内没有这段原词句；未自动忽略大小写、空白或改搜相近表述。</p>}
      <ol start={(page.value.items[0]?.index??0)+1}>{page.value.items.map(item=>{const start=item.start-item.excerpt.start,end=item.end-item.excerpt.start;return <li key={item.index}><p>原范围 {item.rangeIndex+1} · UTF-16 [{item.start}, {item.end})</p><pre>{item.excerpt.start>page.value.selectedRanges[item.rangeIndex]!.start&&<span aria-label="前文未展示">…</span>}{item.excerpt.text.slice(0,start)}<mark>{item.excerpt.text.slice(start,end)}</mark>{item.excerpt.text.slice(end)}{item.excerpt.end<page.value.selectedRanges[item.rangeIndex]!.end&&<span aria-label="后文未展示">…</span>}</pre><button type="button" className="button subtle" disabled={disabled} onClick={()=>locate(page,item)}>定位这处原文</button></li>;})}</ol>
      <nav className="source-preflight-actions" aria-label="来源原文查找分页"><button type="button" className="button subtle" disabled={disabled||page.index===0} onClick={()=>paginate(page,'previous')}>上一页命中</button><span>第 {page.index+1} 页 · 每页最多 20 处</span><button type="button" className="button subtle" disabled={disabled||page.value.nextAfterIndex===null} onClick={()=>paginate(page,'next')}>下一页命中</button></nav>
    </>}
    <p className="source-search-boundary">只读查找不会改写来源、保存阅读位置、生成结构问题或启动提取。定位仍使用这份来源的原修订与摘要。</p>
  </section>;
}
