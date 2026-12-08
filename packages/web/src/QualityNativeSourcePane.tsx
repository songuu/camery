import {useEffect,useRef,useState} from 'react';
import type {SharedCandidateHandoff} from '@camery/ir/shared-candidate-decisions';
import type {QualityNativeSourceResult} from '@camery/ir/quality-launch';
import type {ComplianceNativeSourceResult} from '@camery/ir/compliance-launch';
import {ApiError,type ApiClient} from './api.js';
import {captureQualityNativeReference} from './quality-native-navigation.js';
import {captureComplianceNativeReference} from './compliance-native-navigation.js';
import './quality-native-source.css';

interface Props{client:ApiClient;generation:number;projectId:string;tenantId:string;userId:string;handoff:SharedCandidateHandoff;active:boolean;blocked:boolean;onFailure:(problem:unknown)=>void;onOpen?:(reference:QualityNativeSourceResult)=>void;onOpenCompliance?:(reference:ComplianceNativeSourceResult)=>void}
type Reading={kind:'quality';value:QualityNativeSourceResult}|{kind:'compliance';value:ComplianceNativeSourceResult};
export function QualityNativeSourcePane(props:Props){
  const owner=useRef({...props,key:0}),previous=owner.current;
  if(previous.client!==props.client||previous.generation!==props.generation||previous.projectId!==props.projectId||previous.tenantId!==props.tenantId||previous.userId!==props.userId||previous.handoff!==props.handoff)owner.current={...props,key:previous.key+1};
  const binding=owner.current;return <NativeSourceSession key={binding.key} {...props} bindingCurrent={()=>owner.current===binding}/>;
}
function NativeSourceSession(props:Props&{bindingCurrent:()=>boolean}){
  const[source,setSource]=useState<Reading|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const alive=useRef(true),latest=useRef(props),controller=useRef<AbortController|null>(null),epoch=useRef(0),loaded=useRef<Reading|null>(null);latest.current=props;
  const allowed=()=>alive.current&&latest.current.active&&!latest.current.blocked&&latest.current.bindingCurrent();
  const cancel=()=>{controller.current?.abort();controller.current=null;epoch.current++;if(alive.current)setBusy(false);};
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;controller.current?.abort();controller.current=null;epoch.current++;};},[]);
  useEffect(()=>{if(!props.active||props.blocked)cancel();},[props.active,props.blocked]);
  async function read(kind:Reading['kind']){
    if(!allowed()||controller.current!==null||kind==='quality'&&!latest.current.onOpen||kind==='compliance'&&!latest.current.onOpenCompliance)return;const captured=latest.current,abort=new AbortController(),job=++epoch.current;controller.current=abort;setBusy(true);setError('');loaded.current=null;setSource(null);
    const current=()=>allowed()&&controller.current===abort&&epoch.current===job&&!abort.signal.aborted;
    try{
      const handoff=captured.handoff;if(handoff.projectKey!==captured.projectId||handoff.candidateId!==handoff.handoff.script.changeId)throw new ApiError('INVALID_REQUEST');
      const capabilities=await (kind==='quality'?captured.client.qualityNativeSourceCapabilities(captured.projectId,abort.signal):captured.client.complianceNativeSourceCapabilities(captured.projectId,abort.signal));if(!current())return;if(!capabilities.enabled)throw new ApiError('SOURCE_POLICY_MISSING');
      const query={nativeProjectId:handoff.projectId,episodeId:handoff.handoff.episodeId,scriptChangeId:handoff.handoff.script.changeId,expectedScriptDigest:handoff.handoff.script.digest};
      const reading:Reading=kind==='quality'?{kind,value:captureQualityNativeReference(await captured.client.qualityNativeSource(captured.projectId,query,captured.tenantId,captured.userId,abort.signal))}:{kind,value:captureComplianceNativeReference(await captured.client.complianceNativeSource(captured.projectId,query,captured.tenantId,captured.userId,abort.signal))};if(!current())return;
      if(reading.value.adoptedRevision!==handoff.handoff.script.toRevision)throw new ApiError('BAD_RESPONSE');loaded.current=reading;setSource(reading);
    }catch(problem){if(!current())return;const code=problem instanceof ApiError?problem.code:'UNKNOWN';setError(code==='SOURCE_POLICY_MISSING'?'这一原生审阅来源读取尚未接入，保留原交接记录。':['CONFLICT','SNAPSHOT_STALE','BAD_RESPONSE'].includes(code)?'原采用证明或当前写作依赖已变化，请重读真实交接记录后继续。':'本次未读到可靠的原生审阅来源，请明确重试。');if(['UNAUTHENTICATED','FORBIDDEN','PRINCIPAL_BINDING_MISSING'].includes(code))latest.current.onFailure(problem);
    }finally{if(controller.current===abort){controller.current=null;if(alive.current)setBusy(false);}}
  }
  const disabled=!props.active||props.blocked||busy;
  return <section className="quality-native-source" aria-label="从原生定稿读取审阅来源"><header><p>NATIVE SCRIPT / REVIEW SOURCE</p><h4>用真实采用证明，继续质量审阅或合规预审。</h4></header><p>以下读取针对上方交接记录的剧本变更 {props.handoff.handoff.script.changeId}。原生采用、四账交接、质量审阅和合规预审分别保留，不从其中一项推定其他项完成。</p><div>{props.onOpen&&<button type="button" disabled={disabled} onClick={()=>{void read('quality');}}>读取这份已采用剧本的质量来源</button>}{props.onOpenCompliance&&<button type="button" disabled={disabled} onClick={()=>{void read('compliance');}}>读取这份已采用剧本的合规来源</button>}{busy&&<button type="button" onClick={cancel}>停止本次来源读取</button>}</div>{error&&<p role="alert">{error}</p>}
    {source&&<><p>本次读取：{source.kind==='quality'?'质量来源':'合规来源'} · 原编剧候选 {source.kind==='compliance'?source.value.source.candidateId:source.value.source.kind==='screenplay'?source.value.source.candidateId:'不可用'} · Native 变更 {source.value.scriptChangeId}<br/>原采用修订 {source.value.adoptedRevision} · 本次交接状态 {source.value.handoffState}</p><p>本次已重放采用与当前写作依赖；创建运行时仍会重新读取来源，不代表审阅、人审、预算或法律签核完成。</p><button type="button" disabled={disabled} onClick={()=>{if(!allowed()||controller.current!==null||loaded.current!==source)return;if(source.kind==='quality')latest.current.onOpen?.(source.value);else latest.current.onOpenCompliance?.(source.value);}}>带入原生证明到{source.kind==='quality'?'质量启动页':'合规预审页'}</button><details><summary>本次读取的来源与证明</summary><pre>{JSON.stringify(source.value,null,2)}</pre></details></>}
  </section>;
}
