import {useEffect,useRef,useState} from 'react';
import {ApiError,type ApiClient,type Identity} from './api.js';
import {adaptationBibleRunMatches,adaptationOutlineRunMatches,captureAdaptationProductionRunReference} from './adaptation-production-navigation.js';
import type {AdaptationProductionLocatedRun,AdaptationProductionRunNavigation} from './adaptation-production-navigation.js';
import './adaptation-production-handoff-styles.css';

interface Props{
  client:ApiClient;generation:number;projectId:string;identity:Identity;navigation:AdaptationProductionRunNavigation;active:boolean;blocked:boolean;
  captureFence:()=>null|(()=>boolean);onLocated:(run:AdaptationProductionLocatedRun)=>void;onDismiss:()=>void;onFailure:(problem:unknown)=>void;
}
export function AdaptationProductionRunHandoffPane(props:Props){
  const owner=useRef({...props,key:0});
  if(owner.current.client!==props.client||owner.current.generation!==props.generation||owner.current.projectId!==props.projectId||owner.current.identity.tenantId!==props.identity.tenantId||owner.current.identity.userId!==props.identity.userId||owner.current.navigation!==props.navigation)owner.current={...props,key:owner.current.key+1};
  const binding=owner.current;return <HandoffSession key={binding.key} {...props} bindingCurrent={()=>owner.current===binding}/>;
}
function HandoffSession(props:Props&{bindingCurrent:()=>boolean}){
  const[busy,setBusy]=useState(false),[error,setError]=useState('');
  const alive=useRef(true),latest=useRef(props),controller=useRef<AbortController|null>(null),epoch=useRef(0);latest.current=props;
  const allowed=()=>alive.current&&latest.current.active&&latest.current.bindingCurrent();
  const cancel=()=>{controller.current?.abort();controller.current=null;epoch.current++;if(alive.current)setBusy(false);};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();controller.current=null;epoch.current++;};},[]);
  useEffect(()=>{if(!props.active)cancel();},[props.active]);
  async function locate(){
    if(!allowed()||latest.current.blocked||controller.current!==null)return;
    const fence=latest.current.captureFence();if(!fence)return;
    const request=new AbortController();controller.current=request;const nonce=++epoch.current;setBusy(true);setError('');
    const current=()=>allowed()&&epoch.current===nonce&&controller.current===request&&!request.signal.aborted;
    try{
      const value=latest.current,reference=captureAdaptationProductionRunReference(value.navigation.reference);
      if(reference.tenantId!==value.identity.tenantId||reference.projectKey!==value.projectId||reference.subjectId!==value.identity.userId)throw new ApiError('INVALID_REQUEST');
      if(reference.kind==='bible'){
        const view=await value.client.bibleRead(value.projectId,reference.runId,request.signal);if(!current()||!fence()||latest.current.blocked)return;
        if(!adaptationBibleRunMatches(reference,view))throw new ApiError('BAD_RESPONSE');latest.current.onLocated({kind:'bible',view});
      }else{
        const view=await value.client.outlineRead(value.projectId,reference.runId,request.signal);if(!current()||!fence()||latest.current.blocked)return;
        if(!adaptationOutlineRunMatches(reference,view))throw new ApiError('BAD_RESPONSE');latest.current.onLocated({kind:'outline',view});
      }
    }catch(problem){
      if(!current()||!fence()||latest.current.blocked)return;
      const code=problem instanceof ApiError?problem.code:'UNKNOWN';
      setError(code==='BAD_RESPONSE'?'原运行、来源或已观察摘要不一致，请回到批次重新读取；当前工作区未切换。':code==='NOT_FOUND'?'尚未找到这份原运行，请回到批次重新读取。':'读取未完成，当前工作区保留，可以明确重试。');
      if(['UNAUTHENTICATED','FORBIDDEN'].includes(code))latest.current.onFailure(problem);
    }finally{if(current()){controller.current=null;setBusy(false);}}
  }
  const reference=props.navigation.reference;
  return <section className="adaptation-production-handoff" aria-label="定位制片批次原运行">
    <p className="adaptation-production-handoff-kicker">FROM PRODUCTION / 原批次定位</p><h2>接着处理这份{reference.kind==='bible'?'故事材料':'五件套'}。</h2>
    <p>批次 {reference.productionId} · 原运行 {reference.runId}</p><p>明确读取并核对后切到原运行；已有简报和新运行来源选择保留，人工审阅与正式采用仍需分别操作。</p>
    {props.blocked&&<p>当前操作或原待确认命令仍未处理，请先恢复原操作。</p>}{error&&<p role="alert">{error}</p>}
    <div><button type="button" disabled={!props.active||props.blocked||busy} onClick={()=>{void locate();}}>读取并定位原运行</button>{busy&&<button type="button" onClick={cancel}>停止本次读取</button>}<button type="button" disabled={busy} onClick={()=>{if(allowed()&&controller.current===null)latest.current.onDismiss();}}>暂不带入</button></div>
  </section>;
}
