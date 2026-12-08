import {useEffect,useRef,useState} from 'react';
import type {EditorialHeader,EditorialQualityConsumption} from '@camery/ir/editorial-review';
import {ApiError,type ApiClient} from './api.js';
import './quality-consumption.css';

interface Props {client:ApiClient;generation:number;projectId:string;expectedTenantId:string;expectedUserId:string;header:EditorialHeader;available:boolean;active:boolean;blocked:boolean;onFailure:(problem:unknown)=>void;onStale:(message:string)=>void}

/** A report-bound read panel owns no write intent and never locks the parent review workflow. */
export function QualityConsumptionPane(props:Props){
  const identity=useRef({client:props.client,generation:props.generation,projectId:props.projectId,tenantId:props.expectedTenantId,userId:props.expectedUserId,runDigest:props.header.runDigest,reportDigest:props.header.reportDigest,key:0});
  const previous=identity.current;
  if(previous.client!==props.client||previous.generation!==props.generation||previous.projectId!==props.projectId||previous.tenantId!==props.expectedTenantId||previous.userId!==props.expectedUserId||previous.runDigest!==props.header.runDigest||previous.reportDigest!==props.header.reportDigest)identity.current={client:props.client,generation:props.generation,projectId:props.projectId,tenantId:props.expectedTenantId,userId:props.expectedUserId,runDigest:props.header.runDigest,reportDigest:props.header.reportDigest,key:previous.key+1};
  return <ConsumptionSession key={identity.current.key} {...props}/>;
}

function ConsumptionSession({client,projectId,expectedTenantId,expectedUserId,header,available,active,blocked,onFailure,onStale}:Props){
  const[proof,setProof]=useState<EditorialQualityConsumption|null>(null),[reading,setReading]=useState(false),[error,setError]=useState('');
  const alive=useRef(true),epoch=useRef(0),controller=useRef<AbortController|null>(null),currentView=useRef({active,blocked,available}),inFlight=useRef(false);
  currentView.current={active,blocked,available};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();epoch.current++;};},[]);
  // A new human review or hidden tab invalidates this read window without discarding any parent command.
  useEffect(()=>{controller.current?.abort();epoch.current++;inFlight.current=false;setReading(false);setProof(null);setError('');},[active,blocked,available]);
  const source=header.sources.at(-1),ready=header.kind==='quality'&&header.status==='reviewed_candidate'&&source?.currentness==='current';
  async function read(){
    const view=currentView.current;if(!view.active||view.blocked||!view.available||!ready||inFlight.current)return;
    controller.current?.abort();const job=++epoch.current,abort=new AbortController();controller.current=abort;inFlight.current=true;setReading(true);setError('');setProof(null);
    const current=()=>alive.current&&currentView.current.active&&!currentView.current.blocked&&currentView.current.available&&!abort.signal.aborted&&epoch.current===job;
    try{
      const value=await client.editorialQualityConsumption(projectId,{runId:header.runId,expectedRunDigest:header.runDigest,expectedReportDigest:header.reportDigest},expectedTenantId,expectedUserId,abort.signal);
      if(!current())return;
      if(!source||value.proof.cycle!==source.cycle||value.source.kind!==source.kind||value.source.objectId!==source.objectId||value.source.variant!==source.variant||value.source.digest!==source.digest)throw new ApiError('BAD_RESPONSE');
      setProof(value);
    }catch(problem){
      if(!current())return;
      const code=problem instanceof ApiError?problem.code:'UNKNOWN';
      const text=({CONFLICT:'报告、来源或共享投递条件尚不满足当前消费。请明确重读报告，再处理未归并或未投递的原消息。',BAD_RESPONSE:'当前证明的完整摘要或来源绑定不一致，请重读原报告。',NOT_FOUND:'原运行或共享记录不存在，未取得当前消费证明。',STORAGE_FAILED:'未取得可靠的完整共享证明；缺记录不会在此自动创建或修复。',SOURCE_POLICY_MISSING:'原生当前消费读取尚未接入。',INPUT_LIMIT:'完整证明超过传输预算，未以截断内容替代。'} as Record<string,string>)[code]??'本次未取得当前消费证明，请明确重读。';
      setError(text);
      if(['CONFLICT','BAD_RESPONSE','SNAPSHOT_STALE','WRITE_VERSION_CONFLICT'].includes(code))onStale(text);
      if(['UNAUTHENTICATED','FORBIDDEN'].includes(code))onFailure(problem);
    }finally{if(alive.current&&epoch.current===job){inFlight.current=false;setReading(false);}}
  }
  function download(){
    if(!proof||!active||blocked||reading)return;
    try{const url=URL.createObjectURL(new Blob([JSON.stringify(proof,null,2)],{type:'application/json;charset=utf-8'}));try{const link=document.createElement('a');link.href=url;link.download=`quality-current-proof-${proof.runId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}catch{setError('完整证明未能导出，请明确重试。');}
  }
  if(header.kind!=='quality')return null;
  return <section className="quality-consumption" aria-label="质量当前消费证明"><header><p>QUALITY / CURRENT READ PROOF</p><h2>单独读取当前结果的完整证明。</h2><p>原报告是历史记录。此处另行读取当前来源、三阶段与人类处置摘要，以及全部原消息的实际共享记录；不会保存批准或修改剧本。</p></header>
    {!available&&<p>当前部署尚未接入原生消费读取；历史报告仍可独立阅读。</p>}{available&&!ready&&<p>须先完成原周期归并并保持最后一轮来源当前，才能读取 reviewed_candidate 的消费证明。未取得证明不表示原模型调用或投递从未发生。</p>}
    <button type="button" disabled={!active||blocked||reading||!available||!ready} onClick={()=>{void read();}}>{reading?'正在读取原生当前证明…':'明确读取当前消费证明'}</button>
    {error&&<p className="quality-consumption-warning" role="alert">{error}</p>}
    {proof&&!blocked&&<article><h3>已取得本次读取窗口的文本证明</h3><p>第 {proof.proof.cycle} 轮 · 核对 {proof.proof.sharedItems} 条原共享消息。共享条数包含 Issue 与历史 Question，不代表当前未处理问题数量。</p><p>来源 current_at_read · 共享 complete_records_at_read · 有效性 snapshot_at_read。之后来源、理由或共享记录仍可能变化，后续操作必须重新走原生条件。</p><dl><div><dt>原 runDigest</dt><dd><code>{proof.runDigest}</code></dd></div><div><dt>报告窗口</dt><dd><code>{proof.reportDigest}</code></dd></div><div><dt>原 stateDigest</dt><dd><code>{proof.proof.stateDigest}</code></dd></div><div><dt>原 sourceDigest</dt><dd><code>{proof.proof.sourceDigest}</code></dd></div><div><dt>原理由集合摘要</dt><dd>{proof.proof.waiverDigest===null?'null · 原归并没有引用理由集合':<code>{proof.proof.waiverDigest}</code>}</dd></div></dl><p>原生采用尚未读取；此文本证明不表示真人交接、成片质量或法律放行。</p><details><summary>完整原生证明及读取上下文</summary><pre>{JSON.stringify(proof,null,2)}</pre></details><button type="button" disabled={!active||blocked||reading} onClick={download}>导出完整本次证明（只读副本）</button></article>}
  </section>;
}
