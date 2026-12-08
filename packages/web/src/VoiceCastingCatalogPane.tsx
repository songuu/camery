import {useEffect,useRef,useState} from 'react';
import type {VoiceCastingCatalog,VoiceCastingProfileEntry} from '@camery/ir/voice-casting-catalog';
import {ApiClient,ApiError} from './api.js';
import {formatCastingAmount} from './AnchorCastingCatalogPane.js';

interface Props{client:ApiClient;tenantId:string;userId:string;projectId:string;active:boolean;blocked:boolean;onSelect?:(catalog:VoiceCastingCatalog,profile:VoiceCastingProfileEntry)=>void}
const verification={unverified:'尚未核实',documented:'文档声明',locally_verified:'安装方提供本地证据'};
const blockers:Record<string,string>={PROMPT_LIMITS_UNKNOWN:'声音指令长度上限未知',TOKENIZER_REQUIRED:'指令长度需要对应分词器',CONCURRENCY_UNKNOWN:'并发能力未知',AUDIO_INPUT_SLOTS_UNKNOWN:'音频输入槽位能力未知',AUDIO_INPUT_SLOT_UNSUPPORTED:'所需音频槽位未获支持声明',AUDIO_REFERENCE_TRANSFER_REQUIRED:'参考音频仍需实际传输',COST_UNKNOWN:'单候选费用未知'};
type Evidence={source:string;modeVersion:string;verification:keyof typeof verification;evaluationIds:string[]};
function EvidenceSource({value}:{value:Evidence}){return <p className="anchor-native-note">{verification[value.verification]} · 模式 {value.modeVersion} · 来源：{value.source||'未提供'}{value.evaluationIds.length>0&&<> · 证据引用：{value.evaluationIds.join('、')}</>}</p>;}
function Profile({value,onSelect,disabled}:{value:VoiceCastingProfileEntry;onSelect?:(()=>void)|undefined;disabled:boolean}){
  const cost=value.costPerCandidate,caps=value.capabilities;
  return <details className="anchor-casting-profile"><summary><strong>{value.label}</strong><span>{value.mode.id} / {value.mode.version}</span></summary>
    {value.description&&<p>{value.description}</p>}<p>{value.supportsView?'声明可准备根声音的派生视图':'用于根声音准备'} · {value.supportsEmotion?'包含情绪指令':'未包含情绪指令'}。</p>
    <dl className="anchor-casting-facts"><div><dt>单候选声明报价</dt><dd>{cost.status==='estimated'&&cost.verification!=='unverified'&&cost.unitMicros!==null&&cost.currency?formatCastingAmount(cost.unitMicros,cost.currency):'未知'}</dd></div><div><dt>输出要求</dt><dd>PCM16 WAV · {value.audio.sampleRate} Hz · {value.audio.channels} 声道</dd></div><div><dt>最长接受音频</dt><dd>{value.audio.maximumSeconds} 秒</dd></div></dl>
    <p className="anchor-native-note">价格：{cost.source||'未提供来源'} · {verification[cost.verification]}{cost.reason&&<> · {cost.reason}</>}。实际费用尚无调用回执；输出要求仍须按实际字节核对。</p>
    <h5>本配置的输入要求</h5><p>根身份音频：{value.rootAudio==='required'?'需要':'不使用'}；克隆参考音频：{value.cloneAudio==='required'?'需要':'不使用'}。{value.seed==='required'?'工作流声明需要固定种子。':'未声明种子输入，不伪造可复现性。'}</p><p>逐字读音提示：{value.pronunciation==='unavailable'?'未提供适配；有读音提示时不能静默忽略。':'已声明对应格式的工作流适配；实际处理仍待执行证据。'}</p>
    <h5>声音指令与并发声明</h5><p>{caps.promptLimits.value?`指令长度单位 ${caps.promptLimits.value.unit}，软上限 ${caps.promptLimits.value.softMax??'未知'}，硬上限 ${caps.promptLimits.value.hardMax??'未知'}`:'声音指令长度能力未知'}</p><EvidenceSource value={caps.promptLimits}/><p>并发值：{caps.maxConcurrency.value??'未知'}</p><EvidenceSource value={caps.maxConcurrency}/><p>音频槽位：{caps.inputSlots.value?.filter(slot=>slot.modality==='audio').map(slot=>slot.name).join('、')||'未声明音频输入'}</p><EvidenceSource value={caps.inputSlots}/>
    {value.blockers.length>0&&<><h5>仍需处理</h5><ul>{value.blockers.map(code=><li key={code}>{blockers[code]??code}</li>)}</ul></>}
    <details><summary>完整配置声明与固定版本</summary><pre>{JSON.stringify(value,null,2)}</pre></details>{onSelect&&<button type="button" disabled={disabled} onClick={onSelect}>明确选择此配置用于原声音来源</button>}
  </details>;
}

/** Installed declarations; selecting one only offers a local draft, never saves or launches. */
export function VoiceCastingCatalogPane({client,tenantId,userId,projectId,active,blocked,onSelect}:Props){
  const key=JSON.stringify([tenantId,userId,projectId,active,blocked]),binding=useRef({key,client,epoch:0,active,blocked});
  if(binding.current.key!==key||binding.current.client!==client)binding.current={key,client,epoch:binding.current.epoch+1,active,blocked};
  const epoch=binding.current.epoch,alive=useRef(false),operation=useRef<{epoch:number;controller:AbortController}|null>(null),[catalog,setCatalog]=useState<{epoch:number;value:VoiceCastingCatalog}|null>(null),[error,setError]=useState<{epoch:number;text:string}|null>(null),[busy,setBusy]=useState(false);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;operation.current?.controller.abort();};},[]);
  useEffect(()=>{operation.current?.controller.abort();operation.current=null;setBusy(false);setError(null);setCatalog(null);},[epoch]);
  async function read(){
    if(!active||blocked||operation.current||binding.current.epoch!==epoch||binding.current.client!==client||!binding.current.active||binding.current.blocked)return;
    const ticket={epoch,controller:new AbortController()};operation.current=ticket;setBusy(true);setError(null);
    const current=()=>alive.current&&operation.current===ticket&&binding.current.epoch===ticket.epoch&&binding.current.client===client&&binding.current.active&&!binding.current.blocked&&!ticket.controller.signal.aborted;
    try{const value=await client.readVoiceCastingCatalog(projectId,tenantId,userId,ticket.controller.signal);if(current())setCatalog({epoch,value});}
    catch(problem){if(current()){const code=problem instanceof ApiError?problem.code:'UNKNOWN';setError({epoch,text:code==='NOT_FOUND'||code==='SOURCE_POLICY_MISSING'?'当前服务尚未提供该项目的 TTS 配置目录。':code==='INPUT_LIMIT'?'完整目录超过预算，没有显示裁剪结果。':code==='BAD_RESPONSE'?'响应未对应原项目、身份或完整目录摘要。':'本次配置读取未完成；没有提交准备或生成任务。'});}}
    finally{if(operation.current===ticket){operation.current=null;if(alive.current)setBusy(false);}}
  }
  const shown=active&&catalog?.epoch===epoch&&catalog.value.tenantId===tenantId&&catalog.value.subjectId===userId&&catalog.value.projectKey===projectId?catalog.value:null;
  return <section className="anchor-native-workspace voice-casting-catalog" style={{display:active?'block':'none'}} aria-label="TTS 已安装配置目录"><header><span>VOICE / INSTALLED PROFILES</span><h2>本项目的声音试镜配置</h2><p>阅读声音模式、参考要求与报价声明；原始台词和声音指令分别映射，读取目录不会生成音频。</p></header><button type="button" disabled={!active||blocked||busy} onClick={()=>{void read();}}>读取 TTS 配置目录</button>
    {shown&&<><p>{shown.preparationsEnabled?'新准备记录入口已启用。':'新准备记录入口暂未启用，原记录仍可恢复。'} {shown.launchesEnabled?'显式启动存储入口已启用。':'新启动入口暂未启用。'} ComfyUI 连接未探测，执行器与音频归档仍需独立装配。</p><p className="anchor-native-note">原生项目 <code>{shown.nativeProjectId}</code> · 安装摘要 <code>{shown.deploymentDigest}</code></p>{shown.profiles.length?shown.profiles.map(profile=><Profile key={`${shown.digest}:${profile.id}`} value={profile} disabled={!active||blocked||busy||!shown.preparationsEnabled} onSelect={onSelect?()=>{if(binding.current.epoch===epoch&&binding.current.client===client&&binding.current.active&&!binding.current.blocked&&!operation.current&&shown.preparationsEnabled)onSelect(shown,profile);}:undefined}/>):<p>当前项目未绑定 TTS 配置，没有填入默认工作流或示例音频。</p>}</>}
    {busy&&<p role="status">正在读取完整已安装声明…</p>}{active&&error?.epoch===epoch&&<p role="alert" className="anchor-native-error">{error.text}</p>}
  </section>;
}
