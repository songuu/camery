import {useEffect,useRef,useState} from 'react';
import type {OutlineCandidate} from '@camery/ir/outline-adoption';
import type {OutlineProductionSource} from '@camery/ir/outline-production';
import {ApiError,type ApiClient,type Identity} from './api.js';
import './outline-navigation.css';

interface Props{client:ApiClient;generation:number;projectId:string;identity:Identity;candidate:OutlineCandidate;active:boolean;blocked:boolean;captureFence:()=>null|(()=>boolean);onContinue:(source:OutlineProductionSource)=>void;onFailure:(problem:unknown)=>void}
export function OutlineProductionHandoffPane(props:Props){
  const owner=useRef({...props,key:0});
  if(owner.current.client!==props.client||owner.current.generation!==props.generation||owner.current.projectId!==props.projectId||owner.current.identity.tenantId!==props.identity.tenantId||owner.current.identity.userId!==props.identity.userId||owner.current.candidate!==props.candidate)owner.current={...props,key:owner.current.key+1};
  const binding=owner.current;return <Handoff key={binding.key} {...props} bindingCurrent={()=>owner.current===binding}/>;
}
function Handoff(props:Props&{bindingCurrent:()=>boolean}){
  const[value,setValue]=useState<OutlineProductionSource|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const alive=useRef(true),latest=useRef(props),controller=useRef<AbortController|null>(null),epoch=useRef(0),loaded=useRef<{value:OutlineProductionSource;fence:()=>boolean}|null>(null);latest.current=props;
  const allowed=()=>alive.current&&latest.current.active&&latest.current.bindingCurrent();
  const cancel=()=>{controller.current?.abort();controller.current=null;epoch.current++;if(alive.current)setBusy(false);};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();controller.current=null;epoch.current++;};},[]);
  useEffect(()=>{if(!props.active)cancel();},[props.active]);
  async function read(){
    if(!allowed()||latest.current.blocked||controller.current!==null)return;const fence=latest.current.captureFence();if(!fence)return;
    const captured=latest.current,candidate=captured.candidate;if(candidate.status!=='adopted')return;
    const abort=new AbortController();controller.current=abort;const job=++epoch.current;setBusy(true);loaded.current=null;setValue(null);setError('');
    const current=()=>allowed()&&epoch.current===job&&controller.current===abort&&!abort.signal.aborted;
    try{
      const result=await captured.client.outlineProductionSource(captured.projectId,candidate.candidateId,{expectedRunId:candidate.runId,expectedApplicationId:candidate.applicationId,expectedSnapshotRevision:candidate.snapshotRevision,expectedWriteVersion:candidate.writeVersion},captured.identity.tenantId,captured.identity.userId,abort.signal);
      if(!current()||!fence()||latest.current.blocked)return;loaded.current={value:result,fence};setValue(result);
    }catch(problem){if(!current()||!fence()||latest.current.blocked)return;const code=problem instanceof ApiError?problem.code:'UNKNOWN';setError(code==='CONFLICT'?'实际采用、计划版本或依赖已有变化，请先刷新正式候选后重读。':'尚未读到可接续的原生采用记录，当前稿件保留。');if(['UNAUTHENTICATED','FORBIDDEN'].includes(code))latest.current.onFailure(problem);}finally{if(current()){controller.current=null;setBusy(false);}}
  }
  function continueToProduction(){const current=loaded.current;if(!allowed()||latest.current.blocked||controller.current!==null||!current||current.value!==value||!current.fence())return;latest.current.onContinue(current.value);}
  return <section className="outline-source-handoff" aria-label="已采用五件套接续多集剧本"><p className="outline-navigation-kicker">ADOPTED OUTLINE / NEXT BATCH</p><h2>让这份已采用蓝图，接着写成剧本。</h2><p>先读取真实采用记录和分集版本，再带入多集制片准备。写作规则与保存批次仍需你分别确认。</p><div className="outline-incoming-actions"><button type="button" disabled={!props.active||props.blocked||busy} onClick={()=>{void read();}}>读取采用后的计划与分集</button>{busy&&<button type="button" onClick={cancel}>停止本次读取</button>}</div>{error&&<p role="alert">{error}</p>}{value&&<><p>计划 v{value.outline.plan.version} · {value.plannedEpisodes.length} 集 · 实际采用修订 {value.adoption.to_revision}，本次读取修订 {value.snapshotRevision}。</p><p>仅为本次读取快照；进入制片准备后还会核对当前原生计划和所选前缀。</p><button type="button" disabled={!props.active||props.blocked||busy} onClick={continueToProduction}>带入多集剧本制片准备（尚不保存）</button></>}</section>;
}
