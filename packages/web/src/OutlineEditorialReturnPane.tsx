import {useEffect,useRef,useState} from 'react';
import type {OutlineRunView} from '@camery/script/outline/http';
import {ApiError,type ApiClient,type Identity} from './api.js';
import {captureOutlineRecordReturnReference,outlineRecordReturnMatches,type OutlineRecordNavigation} from './outline-record-navigation.js';
import './outline-navigation.css';

interface Props{client:ApiClient;generation:number;projectId:string;identity:Identity;navigation:OutlineRecordNavigation;active:boolean;blocked:boolean;captureFence:()=>null|(()=>boolean);onLocated:(view:OutlineRunView,navigation:OutlineRecordNavigation)=>void;onFailure:(problem:unknown)=>void}
export function OutlineEditorialReturnPane(props:Props){
  const owner=useRef({...props,key:0}),previous=owner.current;
  if(previous.client!==props.client||previous.generation!==props.generation||previous.projectId!==props.projectId||previous.identity.tenantId!==props.identity.tenantId||previous.identity.userId!==props.identity.userId||previous.navigation!==props.navigation)owner.current={...props,key:previous.key+1};
  const binding=owner.current;return <ReturnSession key={binding.key} {...props} bindingCurrent={()=>owner.current===binding}/>;
}
function ReturnSession(props:Props&{bindingCurrent:()=>boolean}){
  const[busy,setBusy]=useState(false),[error,setError]=useState('');
  const alive=useRef(true),latest=useRef(props),controller=useRef<AbortController|null>(null),epoch=useRef(0);latest.current=props;
  const allowed=()=>alive.current&&latest.current.active&&!latest.current.blocked&&latest.current.bindingCurrent();
  const cancel=()=>{controller.current?.abort();controller.current=null;epoch.current++;if(alive.current)setBusy(false);};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();controller.current=null;epoch.current++;};},[]);
  useEffect(()=>{if(!props.active||props.blocked)cancel();},[props.active,props.blocked]);
  async function read(){
    if(!allowed()||controller.current!==null)return;const fence=latest.current.captureFence();if(!fence)return;
    const captured=latest.current,abort=new AbortController();controller.current=abort;const job=++epoch.current;setBusy(true);setError('');
    const current=()=>allowed()&&controller.current===abort&&epoch.current===job&&!abort.signal.aborted;
    try{
      const reference=captureOutlineRecordReturnReference(captured.navigation.reference);
      if(reference.tenantId!==captured.identity.tenantId||reference.projectKey!==captured.projectId||reference.subjectId!==captured.identity.userId)throw new ApiError('BAD_RESPONSE');
      const view=await captured.client.outlineRead(captured.projectId,reference.selection.runId,abort.signal);if(!current()||!fence())return;
      if(!outlineRecordReturnMatches(reference,view))throw new ApiError('CONFLICT');
      latest.current.onLocated(view,captured.navigation);
    }catch(problem){
      if(!current()||!fence())return;
      setError(problem instanceof ApiError&&['CONFLICT','BAD_RESPONSE'].includes(problem.code)?'原运行、候选或人审摘要与报告引用不一致，当前稿件保留；请回原报告明确重读。':'本次读取未完成，当前简报、来源和稿件保留，请明确重试。');
      if(problem instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN','PRINCIPAL_BINDING_MISSING'].includes(problem.code))latest.current.onFailure(problem);
    }finally{if(controller.current===abort){controller.current=null;if(alive.current)setBusy(false);}}
  }
  const reference=props.navigation.reference;
  return <section className="outline-incoming-source" aria-label="质量报告引用的原大纲"><p className="outline-navigation-kicker">FROM QUALITY / ORIGINAL OUTLINE</p><h2>回到这一周期引用的五件套。</h2><p>原报告 {reference.reportRunId} · 周期 {reference.cycle} · 原大纲 {reference.selection.runId} · {reference.selection.variant}。</p><p>明确读取后核原运行、候选与人审摘要，再定位原变体；现有简报、下一次生成来源与待确认命令保留，不自动审阅或采用。</p>{error&&<p role="alert">{error}</p>}<div className="outline-incoming-actions"><button type="button" disabled={!props.active||props.blocked||busy} onClick={()=>{void read();}}>明确读取并定位报告原大纲</button>{busy&&<button type="button" onClick={cancel}>停止本次读取</button>}</div></section>;
}
