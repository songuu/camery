import {useEffect,useRef,useState} from 'react';
import type {AppearanceRecognitionSource} from '@camery/ir/appearance-recognition';
import type {AppearanceRecognitionCatalog} from '@camery/ir/appearance-recognition-catalog';
import {ApiClient,ApiError} from './api.js';
import type {AppearanceRecognitionOffer} from './appearance-recognition-pending.js';
import {appearanceRecognitionCost as cost} from './appearance-recognition-format.js';

interface Props{client:ApiClient;source:AppearanceRecognitionSource;active:boolean;blocked:boolean;onOffer:(value:AppearanceRecognitionOffer)=>Promise<void>}
function message(problem:unknown){
  const code=problem instanceof ApiError?problem.code:'UNKNOWN';
  return ({SOURCE_POLICY_MISSING:'尚未安装识别配置；原文来源仍可查看。',BAD_RESPONSE:'配置目录未能对应当前项目，未展示配置。',HASH_FAILED:'本次配置目录未能完整读取。',FORBIDDEN:'当前身份不能读取此项目的识别配置。',UNAUTHENTICATED:'连接已失效，请回到原身份后重新读取。',CANCELLED:'目录读取已取消，没有提交识别任务。'} as Record<string,string>)[code]??'暂时无法读取识别配置；没有提交任务或预占费用。';
}

/** Declarations and an explicit freeze offer; the unkeyed owner alone retains or sends the request. */
export function AppearanceRecognitionCatalogPane({client,source,active,blocked,onOffer}:Props){
  const key=JSON.stringify([source.digest,active]),binding=useRef({key,client,epoch:0,active});
  if(binding.current.key!==key||binding.current.client!==client)binding.current={key,client,epoch:binding.current.epoch+1,active};
  const epoch=binding.current.epoch,alive=useRef(false),operation=useRef<{epoch:number;controller:AbortController}|null>(null);
  const [busy,setBusy]=useState(false),[loaded,setLoaded]=useState<{epoch:number;value:AppearanceRecognitionCatalog}|null>(null),[error,setError]=useState<{epoch:number;text:string}|null>(null);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;operation.current?.controller.abort();};},[]);
  useEffect(()=>{operation.current?.controller.abort();operation.current=null;setBusy(false);setLoaded(null);setError(null);},[epoch]);
  function current(ticket:NonNullable<typeof operation.current>){return alive.current&&operation.current===ticket&&binding.current.epoch===ticket.epoch&&binding.current.client===client&&binding.current.active&&!ticket.controller.signal.aborted;}
  async function read(){
    if(!active||operation.current||binding.current.epoch!==epoch||binding.current.client!==client||!binding.current.active)return;
    const ticket={epoch,controller:new AbortController()};operation.current=ticket;setBusy(true);setLoaded(null);setError(null);
    try{
      const value=await client.readAppearanceRecognitionCatalog(source.projectKey,source.tenantId,source.subjectId,ticket.controller.signal);
      if(value.nativeTenantId!==source.nativeTenantId||value.nativeProjectId!==source.context.projectId)throw new ApiError('BAD_RESPONSE');
      if(current(ticket))setLoaded({epoch:ticket.epoch,value});
    }catch(problem){if(current(ticket))setError({epoch:ticket.epoch,text:message(problem)});}
    finally{if(operation.current===ticket){operation.current=null;if(alive.current)setBusy(false);}}
  }
  const visible=active&&loaded?.epoch===epoch?loaded.value:null;
  return <section aria-label="造型识别配置目录">
    <h4>识别配置与费用预占</h4>
    <p>查看已安装配置的模型名称和单次识别上限。读取目录不会探测模型连接、提交任务或预占费用。</p>
    <button type="button" disabled={!active||busy} onClick={()=>{void read();}}>读取已安装识别配置</button>
    {busy&&<p role="status">正在读取识别配置目录…</p>}
    {active&&error?.epoch===epoch&&<p role="alert" className="anchor-native-error">{error.text}</p>}
    {visible&&<>
      <p>{visible.startsEnabled?'宿主已开启新识别请求。':'宿主暂未开启新识别请求。'}{visible.canStart?'选择配置并冻结请求后，仍需另行明确提交。':'当前无法提交新识别请求。'}</p>
      {visible.profiles.length===0?<p>目录中尚无识别配置。</p>:<div className="appearance-timeline-characters">{visible.profiles.map(profile=><article key={profile.id}>
        <h5>{profile.label}</h5>{profile.description&&<p>{profile.description}</p>}
        <p>模型：{profile.model.modelIdentity} · {profile.model.evidence==='synthetic_replay'?'合成回放配置':'模型调用配置'}；连接尚未探测。</p>
        <dl><dt>单次 token 预占上限</dt><dd>{profile.reservation.tokens}</dd><dt>费用预占上限</dt><dd>{cost(profile.reservation.costMicros,profile.reservation.currency)}</dd><dt>实际费用</dt><dd>尚未读取</dd></dl>
        {profile.pricing?<p>配置报价：每百万输入 token {cost(profile.pricing.inputMicrosPerMillionTokens,profile.reservation.currency)}；每百万输出 token {cost(profile.pricing.outputMicrosPerMillionTokens,profile.reservation.currency)}。报价不代表实际扣费。</p>:<p>配置未提供报价；预占上限不代表实际费用。</p>}
        <button type="button" disabled={!active||busy||blocked||!visible.canStart} onClick={()=>{if(!active||busy||blocked||!visible.canStart||binding.current.epoch!==epoch||binding.current.client!==client||!binding.current.active)return;void onOffer({source,catalog:visible,profileId:profile.id});}}>固定此配置与原文，暂不提交</button>
        <details><summary>配置身份与摘要</summary><p>配置 <code>{profile.id}</code></p><p>连接 <code>{profile.model.connectionId}</code></p><p>配置摘要 <code>{profile.profileDigest}</code></p><p>模型模式摘要 <code>{profile.model.modeDigest}</code></p></details>
      </article>)}</div>}
    </>}
  </section>;
}
