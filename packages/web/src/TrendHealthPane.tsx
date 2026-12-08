import {useEffect,useRef,useState} from 'react';
import type {TrendHealthPage,TrendHealthQuery} from '@camery/ir/trend-health';
import type {TrendReviewConfigurations} from '@camery/ir/trend-review-sources';
import {ApiError,type ApiClient} from './api.js';
import './trend-health-styles.css';
import {TrendFreshnessSummary} from './TrendFreshnessSummary.js';

interface Props{client:ApiClient;generation:number;projectId:string;expectedTenantId:string;expectedUserId:string;active:boolean;onFailure:(problem:unknown)=>void}
type Caps=Awaited<ReturnType<ApiClient['trendHealthCapabilities']>>;
type Configuration=TrendReviewConfigurations['items'][number];
interface Page<T>{value:T;trail:Array<string|undefined>;index:number}
interface Ticket{epoch:number;controller:AbortController}
function message(problem:unknown){const code=problem instanceof ApiError?problem.code:'UNKNOWN';return ({UNAUTHENTICATED:'会话已不可用，请重新连接原工作区。',FORBIDDEN:'当前身份没有读取同租户状态的权限。',SOURCE_POLICY_MISSING:'采集器状态阅读尚未接入。',NOT_FOUND:'没有找到所选真实配置。',CONFLICT:'配置或分页快照已变化，请明确刷新配置或从第一页重读状态。',BAD_RESPONSE:'原身份、配置、快照或分页关系不一致，本次结果未显示。',INVALID_REQUEST:'请从真实配置目录选择版本，再明确读取状态。',INVALID_INPUT:'本次快照时间或分页条件不可用，请从第一页重读。',INPUT_LIMIT:'配置内历史或完整状态超过读取上限，没有以截断结果代替。',HASH_FAILED:'完整响应摘要暂不可用，没有显示未经确认的状态。',STORAGE_FAILED:'实际接收记录暂不可读，请明确重试。'} as Record<string,string>)[code]??'本次状态尚未确认；未据此认定采集器正常或中断。';}
function Pagination({index,next,disabled,onPrevious,onNext}:{index:number;next:string|null;disabled:boolean;onPrevious:()=>void;onNext:()=>void}){return <nav aria-label="状态目录分页"><button type="button" disabled={disabled||index===0} onClick={onPrevious}>上一页</button><span>第 {index+1} 页</span><button type="button" disabled={disabled||next===null} onClick={onNext}>下一页</button></nav>;}
function FullJson({value}:{value:unknown}){const[open,setOpen]=useState(false);return <details onToggle={event=>setOpen(event.currentTarget.open)}><summary>展开本页完整读取记录</summary>{open&&<pre>{JSON.stringify(value,null,2)}</pre>}</details>;}

export function TrendHealthPane(props:Props){
  const binding=useRef({client:props.client,generation:props.generation,projectId:props.projectId,tenantId:props.expectedTenantId,userId:props.expectedUserId,serial:0});
  if(binding.current.client!==props.client||binding.current.generation!==props.generation||binding.current.projectId!==props.projectId||binding.current.tenantId!==props.expectedTenantId||binding.current.userId!==props.expectedUserId)binding.current={client:props.client,generation:props.generation,projectId:props.projectId,tenantId:props.expectedTenantId,userId:props.expectedUserId,serial:binding.current.serial+1};
  return <HealthSession key={binding.current.serial} {...props}/>;
}
function HealthSession({client,projectId,expectedTenantId,expectedUserId,active,onFailure}:Props){
  const[caps,setCaps]=useState<Caps|null>(null),[catalog,setCatalog]=useState<Page<TrendReviewConfigurations>|null>(null),[chosen,setChosen]=useState<Configuration|null>(null),[page,setPage]=useState<Page<TrendHealthPage>|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const alive=useRef(true),visible=useRef(active),failure=useRef(onFailure),controller=useRef<AbortController|null>(null),epoch=useRef(0),busyRef=useRef(false),loadedCatalog=useRef<Page<TrendReviewConfigurations>|null>(null),selected=useRef<Configuration|null>(null),loadedPage=useRef<Page<TrendHealthPage>|null>(null);
  visible.current=active;failure.current=onFailure;
  const cancel=()=>{controller.current?.abort();controller.current=null;epoch.current++;busyRef.current=false;if(alive.current)setBusy(false);};
  const begin=():Ticket|null=>{if(!alive.current||!visible.current||busyRef.current)return null;cancel();const abort=new AbortController();controller.current=abort;busyRef.current=true;setBusy(true);setError('');return {epoch:epoch.current,controller:abort};};
  const current=(ticket:Ticket)=>alive.current&&visible.current&&epoch.current===ticket.epoch&&controller.current===ticket.controller&&!ticket.controller.signal.aborted;
  const finish=(ticket:Ticket)=>{if(current(ticket)){controller.current=null;busyRef.current=false;setBusy(false);}};
  const clearPage=()=>{loadedPage.current=null;setPage(null);};
  const clearConfiguration=()=>{selected.current=null;setChosen(null);clearPage();};
  const failed=(problem:unknown)=>{clearPage();setError(message(problem));if(problem instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN','PRINCIPAL_BINDING_MISSING'].includes(problem.code))failure.current(problem);};
  async function capabilities(){const ticket=begin();if(!ticket)return;try{const value=await client.trendHealthCapabilities(projectId,ticket.controller.signal);if(!current(ticket))return;setCaps(value);if(!value.enabled){loadedCatalog.current=null;setCatalog(null);clearConfiguration();}}catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}}
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();controller.current=null;busyRef.current=false;epoch.current++;};},[]);
  useEffect(()=>{if(!active)cancel();else if(caps===null)void capabilities();},[active]);
  async function configurations(cursor?:string,trail:Array<string|undefined>=[undefined],index=0){
    if(!caps?.enabled)return;const ticket=begin();if(!ticket)return;loadedCatalog.current=null;setCatalog(null);clearConfiguration();
    try{const value=await client.trendHealthConfigurations(projectId,cursor?{cursor}:{},expectedTenantId,expectedUserId,ticket.controller.signal);if(!current(ticket))return;if(value.nextCursor!==null&&trail.slice(0,index+1).includes(value.nextCursor))throw new ApiError('BAD_RESPONSE');const next={value,trail,index};loadedCatalog.current=next;setCatalog(next);}catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}
  }
  function choose(view:Page<TrendReviewConfigurations>,item:Configuration){if(!alive.current||!visible.current||busyRef.current||loadedCatalog.current!==view||!view.value.items.includes(item))return;cancel();selected.current=item;setChosen(item);clearPage();setError('');}
  async function snapshot(previous?:Page<TrendHealthPage>,cursor?:string,trail:Array<string|undefined>=[undefined],index=0){
    const item=selected.current;if(!caps?.enabled||!item||previous&&loadedPage.current!==previous)return;const ticket=begin();if(!ticket)return;clearPage();
    const query:TrendHealthQuery={configVersion:item.version,expectedConfigHash:item.configHash,...(previous?{asOf:previous.value.asOf,expectedSnapshotDigest:previous.value.snapshotDigest}:{}),...(cursor?{cursor}:{})};
    try{const value=await client.trendHealthSnapshot(projectId,query,expectedTenantId,expectedUserId,ticket.controller.signal);if(!current(ticket)||selected.current!==item)return;if(value.offset!==index*20||value.nextCursor!==null&&trail.slice(0,index+1).includes(value.nextCursor)||previous&&(value.snapshotDigest!==previous.value.snapshotDigest||JSON.stringify(value.summary)!==JSON.stringify(previous.value.summary)||JSON.stringify(value.freshness)!==JSON.stringify(previous.value.freshness)||value.timeZone!==previous.value.timeZone||value.scheduleEnabled!==previous.value.scheduleEnabled||value.inactiveAfterDays!==previous.value.inactiveAfterDays))throw new ApiError('BAD_RESPONSE');const next={value,trail,index};loadedPage.current=next;setPage(next);}catch(problem){if(current(ticket))failed(problem);}finally{finish(ticket);}
  }
  function catalogPage(view:Page<TrendReviewConfigurations>,next:boolean){if(loadedCatalog.current!==view)return;const index=view.index+(next?1:-1),cursor=next?view.value.nextCursor??undefined:view.trail[index];if(index<0||next&&!cursor)return;void configurations(cursor,next?[...view.trail.slice(0,view.index+1),cursor]:view.trail,index);}
  function healthPage(view:Page<TrendHealthPage>,next:boolean){if(loadedPage.current!==view)return;const index=view.index+(next?1:-1),cursor=next?view.value.nextCursor??undefined:view.trail[index];if(index<0||next&&!cursor)return;void snapshot(view,cursor,next?[...view.trail.slice(0,view.index+1),cursor]:view.trail,index);}
  if(!active)return null;
  return <section className="trend-health-pane" aria-label="采集器接收状态"><header><div><p>COLLECTOR SIGNALS / LAST 24 HOURS</p><h2>推送有没有到，先看接收记录。</h2><span>独立读取同租户已存观测与批次。本次快照不修改历史日报，不连接上游采集服务。</span></div><button type="button" disabled={busy} onClick={()=>{void capabilities();}}>刷新状态阅读能力</button></header>
    {error&&<p role="alert" className="trend-health-warning">{error}</p>}{busy&&<p role="status">正在读取实际状态…</p>}
    {!caps?<p>等待状态阅读能力。</p>:!caps.enabled?<p>采集器状态阅读未接入。历史日报仍可单独阅读，当前状态未知。</p>:<>
      <div className="trend-health-actions"><button type="button" disabled={busy} onClick={()=>{void configurations();}}>读取已保存配置目录</button>{busy&&<button type="button" onClick={cancel}>停止本次读取</button>}</div>
      {catalog&&<div className="trend-health-configurations"><ul>{catalog.value.items.map(item=><li key={item.version}><button type="button" disabled={busy} aria-pressed={chosen===item} onClick={()=>choose(catalog,item)}><b>{item.version}</b><span>{item.timeZone} · {item.collectorCount} 个登记采集器</span></button></li>)}</ul>{catalog.value.items.length===0&&<p>本页没有已保存配置。</p>}<Pagination index={catalog.index} next={catalog.value.nextCursor} disabled={busy} onPrevious={()=>catalogPage(catalog,false)} onNext={()=>catalogPage(catalog,true)}/></div>}
      {chosen&&<div className="trend-health-actions"><span>所选真实配置：{chosen.version}</span><button type="button" disabled={busy} onClick={()=>{void snapshot();}}>明确读取／刷新当前状态</button></div>}
      {page&&<><section className="trend-health-summary"><p>截至 {page.value.asOf} · 最近连续 24 小时，自 {page.value.windowStart} 起；不是当地自然日。</p><dl><div><dt>已登记</dt><dd>{page.value.summary.registered}</dd></div><div><dt>无推送告警</dt><dd>{page.value.summary.inactive}</dd></div><div><dt>窗口内有拒收</dt><dd>{page.value.summary.rejecting}</dd></div><div><dt>无推送记录</dt><dd>{page.value.summary.neverPushed}</dd></div></dl><p>无推送阈值 {page.value.inactiveAfterDays} × 24 小时。日报配置{page.value.scheduleEnabled?'启用':'已停用'}，工作器运行状态未读；没有根据接收状态判断上游是否在线。</p><TrendFreshnessSummary value={page.value.freshness}/></section>
        <ul className="trend-health-collectors">{page.value.items.map(item=>{const total=item.counts.accepted+item.counts.duplicate+item.counts.rejected;return <li key={item.collectorId} data-warning={item.inactive||item.counts.rejected>0}><h3>{item.label}</h3><p>{item.inactive?'已触发无推送阈值':'尚未触发无推送阈值'} · {item.collectorId}</p><dl><div><dt>最后推送接收</dt><dd>{item.lastBatchAt??'配置范围内未找到推送记录'}</dd></div><div><dt>最后采集</dt><dd>{item.lastCollectedAt??'配置覆盖内未找到观测'}</dd></div><div><dt>最近 24 小时</dt><dd>接受 {item.counts.accepted} ／ 重复 {item.counts.duplicate} ／ 拒收 {item.counts.rejected}</dd></div><div><dt>拒收率</dt><dd>{item.rejectionRate===null?'窗口内没有可计算的接收计数':`约 ${(item.rejectionRate*100).toFixed(1)}%（${item.counts.rejected}/${total}，含重复）`}</dd></div></dl>{item.notices.map(note=><p className="trend-health-warning" key={note.code}>{note.message}</p>)}<details><summary>原登记平台与启用时间</summary><p>{item.platforms.length?item.platforms.join('、'):'未配置平台'} · {item.enabledAt}</p></details></li>;})}</ul><Pagination index={page.index} next={page.value.nextCursor} disabled={busy} onPrevious={()=>healthPage(page,false)} onNext={()=>healthPage(page,true)}/><p>本页 {page.value.items.length}／{page.value.summary.registered} 个采集器；分页固定同一时间与完整状态摘要。没有自动轮询。</p><FullJson value={page.value}/>
      </>}
    </>}
  </section>;
}
