import {useEffect,useRef,useState} from 'react';
import type {EditorialHeader} from '@camery/ir/editorial-review';
import {EditorialNativeConsumptionQuerySchema,type EditorialNativeConsumption} from '@camery/ir/editorial-native-consumption';
import {ApiError,type ApiClient} from './api.js';
import './quality-consumption.css';

interface Props{client:ApiClient;generation:number;projectId:string;expectedTenantId:string;expectedUserId:string;header:EditorialHeader;available:boolean;active:boolean;blocked:boolean;onFailure:(problem:unknown)=>void;onStale:(message:string)=>void}
export function NativeQualityConsumptionPane(props:Props){
  const owner=useRef({...props,key:0}),previous=owner.current;
  if(previous.client!==props.client||previous.generation!==props.generation||previous.projectId!==props.projectId||previous.expectedTenantId!==props.expectedTenantId||previous.expectedUserId!==props.expectedUserId||previous.header!==props.header)owner.current={...props,key:previous.key+1};
  const binding=owner.current;return <NativeConsumptionSession key={binding.key} {...props} bindingCurrent={()=>owner.current===binding}/>;
}
function NativeConsumptionSession(props:Props&{bindingCurrent:()=>boolean}){
  const[proof,setProof]=useState<EditorialNativeConsumption|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const alive=useRef(true),latest=useRef(props),controller=useRef<AbortController|null>(null),epoch=useRef(0),loaded=useRef<EditorialNativeConsumption|null>(null);latest.current=props;
  const allowed=()=>alive.current&&latest.current.active&&!latest.current.blocked&&latest.current.available&&latest.current.bindingCurrent();
  const cancel=()=>{controller.current?.abort();controller.current=null;epoch.current++;if(alive.current)setBusy(false);};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();controller.current=null;epoch.current++;};},[]);
  useEffect(()=>{if(!props.active||props.blocked||!props.available){cancel();loaded.current=null;setProof(null);setError('');}},[props.active,props.blocked,props.available]);
  const source=props.header.sources.toSorted((left,right)=>left.cycle-right.cycle).at(-1),origin=source?.nativeOrigin,uniqueCycles=new Set(props.header.sources.map(item=>item.cycle)).size===props.header.sources.length;
  const ready=props.header.kind==='quality'&&props.header.status==='reviewed_candidate'&&uniqueCycles&&source?.kind==='screenplay'&&source.variant==='reviewed'&&source.currentness==='current'&&!!origin;
  async function read(){
    if(!allowed()||!ready||!source||!origin||controller.current!==null)return;
    const captured=latest.current,expected=source,adoption=origin,abort=new AbortController(),job=++epoch.current;controller.current=abort;setBusy(true);setError('');loaded.current=null;setProof(null);
    const current=()=>allowed()&&controller.current===abort&&epoch.current===job&&!abort.signal.aborted;
    try{
      const query=EditorialNativeConsumptionQuerySchema.parse({runId:captured.header.runId,expectedRunDigest:captured.header.runDigest,expectedReportDigest:captured.header.reportDigest,nativeProjectId:adoption.target.projectId,episodeId:expected.objectId,scriptChangeId:adoption.changeId,expectedScriptDigest:adoption.receiptDigest});
      const value=await captured.client.editorialNativeQualityConsumption(captured.projectId,query,captured.expectedTenantId,captured.expectedUserId,abort.signal);if(!current())return;
      if(value.proof.cycle!==expected.cycle||value.source.digest!==expected.digest||value.source.objectId!==expected.objectId||value.nativeSource.target.tenantId!==adoption.target.tenantId||value.nativeSource.target.projectId!==adoption.target.projectId||value.nativeSource.changeId!==adoption.changeId||value.nativeSource.expectedReceiptDigest!==adoption.receiptDigest)throw new ApiError('BAD_RESPONSE');
      loaded.current=value;setProof(value);
    }catch(problem){if(!current())return;const code=problem instanceof ApiError?problem.code:'UNKNOWN',stale=['CONFLICT','BAD_RESPONSE','SNAPSHOT_STALE','WRITE_VERSION_CONFLICT'].includes(code),message=stale?'报告、当前来源或原生采用绑定已变化，请明确重读原报告后继续。':code==='SOURCE_POLICY_MISSING'?'当前正式剧本的质量消费读取尚未接入。':'本次未取得完整的原生质量证明；缺记录或读取失败不表示原任务没有执行。';setError(message);if(stale)latest.current.onStale(message);if(['UNAUTHENTICATED','FORBIDDEN','PRINCIPAL_BINDING_MISSING'].includes(code))latest.current.onFailure(problem);
    }finally{if(controller.current===abort){controller.current=null;if(alive.current)setBusy(false);}}
  }
  function download(){
    if(!proof||!allowed()||controller.current!==null||loaded.current!==proof)return;
    try{const url=URL.createObjectURL(new Blob([JSON.stringify(proof,null,2)],{type:'application/json;charset=utf-8'}));try{const link=document.createElement('a');link.href=url;link.download=`quality-native-proof-${proof.runId}.json`;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}catch{setError('完整原生质量证明未能导出，请明确重试。');}
  }
  if(props.header.kind!=='quality')return null;
  return <section className="quality-consumption" aria-label="当前正式剧本质量消费证明"><header><p>NATIVE SCRIPT / CURRENT QUALITY PROOF</p><h2>把当前质量证明，连回实际采用的剧本。</h2><p>另读当前来源、三阶段与原消息证明，确认最后周期确实以这一原生采用证明为来源。历史匹配本身不替代这次读取。</p></header>
    {!props.available?<p>当前部署尚未接入正式剧本质量消费读取，历史报告仍可独立阅读。</p>:!origin?<p>{origin===null?'最后周期明确使用普通写作来源，不能升级成正式剧本的质量证明。':'报告未加载最后周期的原生来源信息，请明确重读支持此信息的报告。'}</p>:!ready?<p>须完成最后周期归并并保持原生来源当前，再另行读取；未取得证明不表示模型或投递未发生。</p>:<p>分集 {source.objectId} · 原生变更 {origin.changeId}。这里的报告选择信息只是读取地址，服务仍会重放真实来源。</p>}
    <button type="button" disabled={!props.active||props.blocked||busy||!props.available||!ready} onClick={()=>{void read();}}>{busy?'正在读取当前原生质量证明…':'明确读取当前正式剧本的质量证明'}</button>{busy&&<button type="button" onClick={cancel}>停止本次证明读取</button>}{error&&<p className="quality-consumption-warning" role="alert">{error}</p>}
    {proof&&!props.blocked&&<article><h3>本次读取取得原生来源与文本质量证明</h3><p>周期 {proof.proof.cycle} · 原生变更 {proof.nativeSource.changeId} · 核对 {proof.proof.sharedItems} 条原共享消息。共享条数包括历史 Issue／Question，不是当前未处理问题数。</p><p>来源与原生采用按本次读取重放，有效性 snapshot_at_read；后续操作仍须重新读取条件。这不替代四账采用、真人交接、成片质量或法律签核。</p><details><summary>完整本次证明与原生来源</summary><pre>{JSON.stringify(proof,null,2)}</pre></details><button type="button" disabled={!props.active||props.blocked||busy} onClick={download}>导出完整原生质量证明 JSON</button></article>}
  </section>;
}
