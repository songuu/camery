import {useEffect,useRef,useState} from 'react';
import type {OutlineSourceLocateQuery,OutlineSourceLocateResult,OutlineSourceSelection} from '@camery/script/outline/http';
import {ApiError,type ApiClient} from './api.js';
import './outline-navigation.css';

interface Props {client:ApiClient;projectId:string;hint:OutlineSourceLocateQuery|null;active:boolean;blocked:boolean;onContinue:(source:OutlineSourceSelection)=>void;onFailure:(error:unknown)=>void}

/** Only reads exact catalog metadata. Navigation does not save a brief, start a run or adopt content. */
export function OutlineSourceHandoffPane({client,projectId,hint,active,blocked,onContinue,onFailure}:Props){
  const[result,setResult]=useState<OutlineSourceLocateResult|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const alive=useRef(true),visible=useRef(active),epoch=useRef(0),controller=useRef<AbortController|null>(null);visible.current=active;
  const cancel=()=>{controller.current?.abort();epoch.current++;if(alive.current)setBusy(false);};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();epoch.current++;};},[]);
  useEffect(()=>{if(!active)cancel();},[active]);
  async function locate(){
    if(!hint||!visible.current||blocked||busy)return;
    cancel();const job=epoch.current,abort=new AbortController();controller.current=abort;setBusy(true);setResult(null);setError('');
    const current=()=>alive.current&&visible.current&&!abort.signal.aborted&&epoch.current===job;
    try{const value=await client.outlineLocateSource(projectId,hint,abort.signal);if(current())setResult(value);}
    catch(problem){if(current()){setResult(null);setError(problem instanceof ApiError&&problem.code==='NOT_FOUND'?'五件套入口尚未配置，或当前已审来源没有对应目录记录。':problem instanceof ApiError&&problem.code==='CONFLICT'?'人审或来源与当前记录不一致，请刷新原记录后再带入。':'暂时无法读取对应来源，请稍后重试。');if(problem instanceof ApiError&&['UNAUTHENTICATED','FORBIDDEN'].includes(problem.code))onFailure(problem);}}
    finally{if(current())setBusy(false);}
  }
  const disabled=busy||blocked||!active;
  return <section className="outline-source-handoff" aria-label="从已审结果进入五件套"><p className="outline-navigation-kicker">NEXT / 五件套与分集地图</p><h2>沿着已确认的故事，继续。</h2>
    <p>先查找与当前审阅摘要完全对应的来源，再带入五件套页。导航不保存简报、不启动模型，也不采用内容。</p>
    {!hint&&<p>请打开并确认当前 StoryBible，或完成原创设定与分集的人审；来源变化时请先刷新核对。</p>}
    <button type="button" className="button subtle" disabled={disabled||!hint} onClick={()=>{void locate();}}>{busy?'正在读取对应来源…':'查找本次已审来源'}</button>
    {error&&<p role="alert">{error}</p>}
    {result&&<div className="outline-navigation-result"><p>{result.source.kind==='bible'?'StoryBible':'原创开发'} · {result.source.runId}</p><p className="outline-navigation-digest">运行摘要 {result.source.runDigest}</p><p>已找到对应目录元信息，当前新鲜度仍未确认。开始生成时仍由原来源服务核对版本。</p><button type="button" className="button primary" disabled={disabled} onClick={()=>onContinue(result.source)}>带入五件套页 <span aria-hidden="true">↗</span></button></div>}
  </section>;
}
