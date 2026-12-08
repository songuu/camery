import {useEffect,useRef,useState} from 'react';
import type {EditorialRunCatalogPage,EditorialRunCatalogQuery} from '@camery/ir/editorial-review';
import {ApiError,type ApiClient} from './api.js';
import './editorial-run-catalog.css';

type Kind=EditorialRunCatalogQuery['kind'];
interface Props {client:ApiClient;projectId:string;expectedTenantId:string;expectedUserId:string;kind:Kind;active:boolean;blocked:boolean;onChoose:(entry:{kind:Kind;runId:string;runDigest:string})=>void;onFailure:(error:unknown)=>void}
interface View {page:EditorialRunCatalogPage;trail:Array<string|undefined>;index:number}

/** Catalog reads never take a human-review lock or claim that a report is complete or current. */
export function EditorialRunCatalogPane({client,projectId,expectedTenantId,expectedUserId,kind,active,blocked,onChoose,onFailure}:Props){
  const[caps,setCaps]=useState<Awaited<ReturnType<ApiClient['editorialRunCatalogCapabilities']>>|null>(null),[view,setView]=useState<View|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const alive=useRef(true),visible=useRef(active),epoch=useRef(0),controller=useRef<AbortController|null>(null);visible.current=active;
  const cancel=()=>{controller.current?.abort();epoch.current++;if(alive.current)setBusy(false);};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();epoch.current++;};},[]);
  const report=(problem:unknown)=>{setError(problem instanceof ApiError&&problem.code==='SOURCE_POLICY_MISSING'?'此类型的运行目录尚未接入。':problem instanceof ApiError&&problem.code==='INVALID_INPUT'?'目录游标已不可用，请从第一页重新读取。':'运行目录暂不可读，请明确重试；这不表示没有审阅记录。');if(problem instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN'].includes(problem.code))onFailure(problem);};
  async function loadCapabilities(){
    if(!visible.current||busy)return;
    cancel();const job=epoch.current,abort=new AbortController();controller.current=abort;setBusy(true);setError('');
    const current=()=>alive.current&&visible.current&&!abort.signal.aborted&&epoch.current===job;
    try{const value=await client.editorialRunCatalogCapabilities(projectId,abort.signal);if(current()){setCaps(value);if(!value.enabled||!value.kinds.includes(kind))setView(null);}}
    catch(problem){if(current()){setCaps(null);setView(null);report(problem);}}finally{if(current())setBusy(false);}
  }
  useEffect(()=>{if(!active)cancel();else if(caps===null)void loadCapabilities();},[active]);
  async function read(cursor?:string,trail:Array<string|undefined>=[undefined],index=0){
    if(!visible.current||blocked||busy||!caps?.enabled||!caps.kinds.includes(kind))return;
    cancel();const job=epoch.current,abort=new AbortController();controller.current=abort;setBusy(true);setView(null);setError('');
    const current=()=>alive.current&&visible.current&&!abort.signal.aborted&&epoch.current===job;
    try{
      const page=await client.editorialRunCatalog(projectId,{kind,...(cursor?{cursor}:{})},expectedTenantId,expectedUserId,abort.signal);if(!current())return;
      if(page.nextCursor&&trail.slice(0,index+1).includes(page.nextCursor))throw new ApiError('BAD_RESPONSE');
      setView({page,trail,index});
    }catch(problem){if(current())report(problem);}finally{if(current())setBusy(false);}
  }
  const disabled=!active||blocked||busy,enabled=!!caps?.enabled&&caps.kinds.includes(kind);
  return <section className="editorial-run-catalog" aria-label="已有审阅运行目录"><div className="editorial-run-catalog-heading"><div><p>DISCOVER / SAVED RUNS</p><h2>先找到那次审阅。</h2></div><button type="button" disabled={!active||busy} onClick={()=>{void loadCapabilities();}}>刷新目录能力</button></div>
    <p>当前类型：{kind==='quality'?'质量三轮审阅':'合规预审'}。每页最多 20 条，按原 runId 稳定排序，不表示创建时间或审阅进度。</p>
    <p>选择仅带入记录身份；仍需点击“明确读取报告头”加载实际报告、来源状态及人工处置。</p>
    {caps&&!enabled&&<p>此类型的目录尚未接入。仍可在下方填写已知 runId，沿原阅读入口查看。</p>}
    <button type="button" disabled={disabled||!enabled} onClick={()=>{void read();}}>{busy?'正在读取…':'读取已有运行第一页'}</button>{error&&<p role="alert">{error}</p>}
    {view&&<><p>第 {view.index+1} 页 · {view.page.items.length} 条目录元信息</p>{view.page.items.length===0&&<p>当前页没有目录项；不据此推断其他类型、其他页或未接入存储中没有记录。</p>}
      <ul>{view.page.items.map(item=><li key={item.runId}><button type="button" disabled={disabled} onClick={()=>onChoose({kind,runId:item.runId,runDigest:item.runDigest})}>带入 {item.runId}</button><details><summary>运行摘要</summary><code>{item.runDigest}</code></details></li>)}</ul>
      <nav aria-label="审阅运行目录分页"><button type="button" disabled={disabled||view.index===0} onClick={()=>{const index=view.index-1;void read(view.trail[index],view.trail,index);}}>上一目录页</button><button type="button" disabled={disabled||view.page.nextCursor===null} onClick={()=>{const next=view.page.nextCursor;if(next)void read(next,[...view.trail.slice(0,view.index+1),next],view.index+1);}}>下一目录页</button></nav></>}
  </section>;
}
