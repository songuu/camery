import {useEffect,useRef,useState} from 'react';
import type {AnchorCastingCatalog,AnchorCastingProfileEntry} from '@camery/ir/anchor-casting';
import {ApiClient,ApiError} from './api.js';

interface Props{client:ApiClient;tenantId:string;userId:string;projectId:string;active:boolean;blocked:boolean;onSelect?:(catalog:AnchorCastingCatalog,entry:AnchorCastingProfileEntry)=>void}
type Evidence={source:string;modeVersion:string;verification:'unverified'|'documented'|'locally_verified';evaluationIds:string[]};
const verification={unverified:'尚未核实',documented:'文档声明',locally_verified:'安装方提供本地证据'};
export const castingBlockerLabels:Record<string,string>={ASPECT_RATIOS_UNKNOWN:'宽高比能力未知',ASPECT_RATIOS_EMPTY:'未声明可用宽高比',RESOLUTIONS_UNKNOWN:'尺寸能力未知',RESOLUTIONS_EMPTY:'未声明可用尺寸',PROMPT_LIMITS_UNKNOWN:'提示词上限未知',TOKENIZER_REQUIRED:'提示词长度需要对应分词器',CONCURRENCY_UNKNOWN:'并发能力未知',REFERENCE_LIMIT_UNKNOWN:'参考图数量能力未知',REFERENCE_LIMIT_EXCEEDED:'工作流所需参考图超出声明上限',REFERENCE_SLOTS_UNKNOWN:'参考槽能力未知',REFERENCE_SLOT_UNSUPPORTED:'工作流参考槽不受声明支持',REFERENCE_TRANSFER_REQUIRED:'参考图仍需实际传输',COST_UNKNOWN:'候选费用未知',BUDGET_CURRENCY_MISMATCH:'预算币种与价格声明不一致',BUDGET_CAP_EXCEEDED:'估算费用超过本轮预算帽'};
function Source({value}: {value:Evidence}){return <p className="anchor-native-note">{verification[value.verification]} · 模式 {value.modeVersion} · 来源：{value.source||'未提供'}{value.evaluationIds.length>0&&<> · 证据引用 {value.evaluationIds.join('、')}</>}</p>;}
export function formatCastingAmount(micros:string,currency:string):string{
  const padded=micros.padStart(7,'0'),fraction=padded.slice(-6).replace(/0+$/,'');
  return `${currency} ${padded.slice(0,-6)}${fraction?'.'+fraction:''}`;
}
function Profile({entry,onChoose,disabled}:{entry:AnchorCastingProfileEntry;onChoose?:()=>void;disabled:boolean}){
  const caps=entry.capabilities,cost=entry.costPerCandidate;
  return <details className="anchor-casting-profile"><summary><strong>{entry.label}</strong><span>{entry.mode.id} / {entry.mode.version}</span></summary>
    {entry.description&&<p>{entry.description}</p>}<p>配置 <code>{entry.id}</code> · {entry.supportsView?'可准备根图派生视图':'用于根锚点准备'} · {entry.rootImage==='required'?'需要根参考图':'不使用根参考图'} · {entry.styleImage==='required'?'需要画风参考图':'不使用画风参考图'}</p>
    <dl className="anchor-casting-facts"><div><dt>单候选声明估算</dt><dd>{cost.status==='estimated'&&cost.unitMicros!==null&&cost.currency?formatCastingAmount(cost.unitMicros,cost.currency):'未知'}</dd></div><div><dt>参考图数量声明</dt><dd>{caps.maxReferenceImages.value??'未知'}</dd></div><div><dt>并发声明</dt><dd>{caps.maxConcurrency.value??'未知'}</dd></div></dl>
    <p className="anchor-native-note">价格来源：{cost.source||'未提供'} · {verification[cost.verification]}{cost.reason&&<> · {cost.reason}</>}。实际费用尚无调用回执。</p>
    <h5>尺寸与比例</h5><p>{caps.resolutions.value===null?'尺寸未知':caps.resolutions.value.length?caps.resolutions.value.map(size=>`${size.width} × ${size.height}`).join('、'):'声明列表为空'}</p><Source value={caps.resolutions}/><p>{caps.aspectRatios.value===null?'宽高比未知':caps.aspectRatios.value.join('、')||'声明列表为空'}</p><Source value={caps.aspectRatios}/>
    <h5>提示词与参考</h5><p>{entry.supportsStyleText?'可加入画风文字':'未包含画风文字段'} · {entry.supportsNotes?'可加入备注':'未包含备注段'}；根图槽：{entry.referenceSlots.root??'不使用'}，画风槽：{entry.referenceSlots.style??'不使用'}。</p>
    <p>{caps.promptLimits.value?`长度单位 ${caps.promptLimits.value.unit}，软上限 ${caps.promptLimits.value.softMax??'未知'}，硬上限 ${caps.promptLimits.value.hardMax??'未知'}`:'提示词长度能力未知'}</p><Source value={caps.promptLimits}/><Source value={caps.maxReferenceImages}/><Source value={caps.maxConcurrency}/>
    {entry.blockers.length>0&&<><h5>准备与执行仍需处理</h5><ul>{entry.blockers.map(code=><li key={code}>{castingBlockerLabels[code]??code}</li>)}</ul></>}
    <details><summary>固定版本标识</summary><p>模式 digest：<code>{entry.mode.digest}</code></p><p>配置 digest：<code>{entry.configurationDigest}</code></p><p>工作流 digest：<code>{entry.workflowDigest}</code></p></details>
    {onChoose&&<button type="button" disabled={disabled} onClick={onChoose}>用于这份试镜准备</button>}
  </details>;
}
/** Read-only installed declarations. Kept separate from native edits and future generation intent ownership. */
export function AnchorCastingCatalogPane({client,tenantId,userId,projectId,active,blocked,onSelect}:Props){
  const [catalog,setCatalog]=useState<AnchorCastingCatalog|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const alive=useRef(false),serial=useRef(0),controller=useRef<AbortController|null>(null),inFlight=useRef(false);
  const key=JSON.stringify([tenantId,userId,projectId,active,blocked]),binding=useRef({key,client,epoch:0,active,blocked});
  if(binding.current.key!==key||binding.current.client!==client)binding.current={key,client,epoch:binding.current.epoch+1,active,blocked};
  const epoch=binding.current.epoch;
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;serial.current++;controller.current?.abort();};},[]);
  useEffect(()=>{serial.current++;controller.current?.abort();inFlight.current=false;setBusy(false);},[epoch]);
  async function read(){
    if(!binding.current.active||binding.current.blocked||inFlight.current)return;
    const ticket={epoch,client,serial:++serial.current,controller:new AbortController()};controller.current?.abort();controller.current=ticket.controller;inFlight.current=true;setBusy(true);setError('');
    const current=()=>alive.current&&binding.current.epoch===ticket.epoch&&binding.current.client===ticket.client&&serial.current===ticket.serial&&binding.current.active&&!binding.current.blocked&&!ticket.controller.signal.aborted;
    try{const value=await client.readAnchorCastingCatalog(projectId,tenantId,userId,ticket.controller.signal);if(current())setCatalog(value);}
    catch(problem){if(current()){const code=problem instanceof ApiError?problem.code:'UNKNOWN';setError(code==='NOT_FOUND'?'此服务未提供试镜配置目录，或当前项目尚未接入。':code==='SOURCE_POLICY_MISSING'?'服务尚未安装当前项目的试镜目录配置。':code==='INPUT_LIMIT'?'完整配置目录超过预算，没有显示截断结果。':code==='FORBIDDEN'?'当前身份无法读取这个项目的配置。':'未取得当前项目的可靠试镜配置；已有声明保留。');}}
    finally{if(current()){inFlight.current=false;setBusy(false);}}
  }
  const visible=catalog?.tenantId===tenantId&&catalog.subjectId===userId&&catalog.projectKey===projectId?catalog:null;
  return <section className="anchor-casting-catalog" aria-label="试镜模式目录"><header><span>CASTING / INSTALLED PROFILES</span><h3>先看这一项目能怎样试镜</h3><p>按宿主已安装的配置阅读模式、参考要求与费用声明。</p></header>
    <button type="button" disabled={!active||blocked||busy} onClick={()=>{void read();}}>读取试镜配置目录</button>{busy&&<p role="status">正在读取当前项目配置…</p>}{error&&<p role="alert" className="anchor-native-error">{error}</p>}
    {visible?<><p>{visible.preparationsEnabled?'宿主允许保存新准备单。':'宿主暂未开放新准备单，原已存记录仍可读取和重放。'} ComfyUI 连接尚未探测；本次读取没有生成媒体。</p><p className="anchor-native-note">原生项目 <code>{visible.nativeProjectId}</code> · 安装摘要 <code>{visible.deploymentDigest}</code></p>
      {visible.profiles.length?visible.profiles.map(entry=><Profile key={`${visible.digest}:${entry.id}`} entry={entry} disabled={!active||blocked||busy||!visible.preparationsEnabled} {...(onSelect?{onChoose:()=>onSelect(visible,entry)}:{})}/>):<p>当前项目未绑定试镜配置。此目录没有默认模式或示例候选。</p>}
    </>:<p className="anchor-native-note">尚未读取目录。读取后再查看各项声明。</p>}
  </section>;
}
