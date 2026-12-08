import {useEffect,useRef,useState} from 'react';
import type {VoiceAuditionContext,VoiceAuditionContextCommand} from '@camery/ir/voice-audition-context';
import type {WorkbenchState} from '@camery/ir/workbench';
import {ApiClient,ApiError} from './api.js';
import type {VoiceCastingSourceOffer} from './voice-casting-pending.js';
import {sameAnchorHead} from './anchor-native-catalog.js';

interface Props{client:ApiClient;projectId:string;head:WorkbenchState;target:VoiceAuditionContextCommand['target'];active:boolean;blocked:boolean;castingBlocked?:boolean|undefined;onCastingOffer?:((value:VoiceCastingSourceOffer)=>void)|undefined;onClose:()=>void}
const blockers:Record<VoiceAuditionContext['blockers'][number],string>={TTS_EXECUTOR_NOT_CONFIGURED:'TTS 执行器尚未接入，当前仅准备文字上下文。',PRONUNCIATION_CONFLICT:'读音提示存在歧义或重叠，请修订根词典。',VOICE_AUTHORIZATION_NOT_RECORDED:'克隆声音尚无授权记录。',VOICE_AUTHORIZATION_WITHDRAWN:'克隆声音的授权声明已撤回。',VOICE_CLONING_NOT_PERMITTED_BY_RECORD:'现有声明没有允许克隆声音。'};
function message(problem:unknown){const code=problem instanceof ApiError?problem.code:'UNKNOWN';return ({CONFLICT:'正式状态或固定来源已变化。保留原选择，请明确处理旧来源或从新基线打开。',SNAPSHOT_STALE:'原快照已变化，请从新的正式版本重新打开。',INVALID_INPUT:'需要完整声音根；正式台词的说话人必须匹配根档案关联的角色。',INVALID_REQUEST:'请补齐样文或正式台词的确切 ID／版本，以及保留理由。',NOT_FOUND:'声音、角色、台词或确切历史不存在。',INPUT_LIMIT:'完整声音档案、台词或读音证据超过预算，没有截断。',BAD_RESPONSE:'响应未对应本次声音来源、完整原文或读音证据。'} as Record<string,string>)[code]??'本次上下文读取未完成，没有调用 TTS 或写入内容。';}

/** Read-only audition planning; no audio element is created from an unproven declaration. */
export function VoiceAuditionContextPane({client,projectId,head,target,active,blocked,castingBlocked,onCastingOffer,onClose}:Props){
  const key=JSON.stringify([projectId,head.projectId,head.snapshotRevision,head.writeVersion,target,active,blocked]),binding=useRef({key,client,epoch:0,active,blocked});
  if(binding.current.key!==key||binding.current.client!==client)binding.current={key,client,epoch:binding.current.epoch+1,active,blocked};
  const epoch=binding.current.epoch,alive=useRef(false),operation=useRef<{epoch:number;controller:AbortController}|null>(null),revision=useRef(0);
  const [kind,setKind]=useState<'sample'|'line'>('sample'),[sample,setSample]=useState(''),[lineId,setLineId]=useState(''),[lineVersion,setLineVersion]=useState('');
  const [retain,setRetain]=useState(false),[retainLine,setRetainLine]=useState(false),[reason,setReason]=useState(''),[busy,setBusy]=useState(false);
  const [result,setResult]=useState<{epoch:number;command:VoiceAuditionContextCommand;value:VoiceAuditionContext}|null>(null),[error,setError]=useState<{epoch:number;text:string}|null>(null);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;operation.current?.controller.abort();};},[]);
  useEffect(()=>{operation.current?.controller.abort();operation.current=null;setBusy(false);setResult(null);setError(null);},[epoch]);
  function changed(){revision.current++;setResult(null);setError(null);}
  const disabled=!active||blocked||busy;
  async function read(){
    if(disabled||operation.current||binding.current.epoch!==epoch||binding.current.client!==client||!binding.current.active||binding.current.blocked)return;
    const ticket={epoch,controller:new AbortController()},atRevision=revision.current;operation.current=ticket;setBusy(true);setError(null);setResult(null);
    const current=()=>alive.current&&operation.current===ticket&&binding.current.epoch===epoch&&binding.current.client===client&&binding.current.active&&!binding.current.blocked&&revision.current===atRevision&&!ticket.controller.signal.aborted;
    const retainedSources:NonNullable<VoiceAuditionContextCommand['retainedSources']>=[];
    if(retain)retainedSources.push({pin:{collection:target.kind==='root'?'anchors':'anchor_views',id:target.id,version:target.version},reason:reason.trim()});
    if(kind==='line'&&retainLine)retainedSources.push({pin:{collection:'lines',id:lineId,version:Number(lineVersion)},reason:reason.trim()});
    const command:VoiceAuditionContextCommand={expectedProjectId:head.projectId,expectedSnapshotRevision:head.snapshotRevision,expectedWriteVersion:head.writeVersion,target,utterance:kind==='sample'?{kind:'sample',text:sample}:{kind:'line',line:{id:lineId,version:Number(lineVersion)}},...(retainedSources.length?{retainedSources}:{})};
    try{
      const actual=await client.getWorkbenchState(projectId,ticket.controller.signal);if(!current())return;if(!sameAnchorHead(actual,head))throw new ApiError('CONFLICT');
      const value=await client.readVoiceAuditionContext(projectId,command,ticket.controller.signal);if(!current())return;setResult({epoch,command,value});
    }catch(problem){if(current())setError({epoch,text:message(problem)});}finally{if(operation.current===ticket){operation.current=null;if(alive.current)setBusy(false);}}
  }
  const shown=active&&result?.epoch===epoch?result.value:null;
  return <section className="voice-audition-context"><header><h3>声音试音上下文</h3><p>固定 {target.kind} <code>{target.id} / v{target.version}</code> · 原快照／写版本 {head.snapshotRevision}/{head.writeVersion}。当前准备实际来源与读音提示，尚未执行试音。</p><button type="button" onClick={onClose}>关闭只读上下文</button></header>
    <fieldset disabled={disabled}><legend>选择本次试音文字</legend><label>文字来源<select value={kind} onChange={event=>{const next=event.target.value;if(next==='sample'||next==='line'){changed();setKind(next);setRetainLine(false);}}}><option value="sample">人工输入样文</option><option value="line">正式台词的确切版本</option></select></label>
      {kind==='sample'?<label>完整样文<textarea value={sample} maxLength={8000} onChange={event=>{changed();setSample(event.target.value);}}/></label>:<><label>正式台词 ID<input value={lineId} maxLength={26} onChange={event=>{changed();setLineId(event.target.value);setRetainLine(false);}}/></label><label>台词版本<input type="number" min="1" step="1" value={lineVersion} onChange={event=>{changed();setLineVersion(event.target.value);setRetainLine(false);}}/></label><label className="anchor-native-retention-choice"><input type="checkbox" checked={retainLine} onChange={event=>{changed();setRetainLine(event.target.checked);}}/><span>明确保留这份确切旧台词；不修改已锁正文。</span></label></>}
      <label className="anchor-native-retention-choice"><input type="checkbox" checked={retain} onChange={event=>{changed();setRetain(event.target.checked);}}/><span>明确保留本声音根／派生及其固定角色、音频声明来源；由原生历史读取。</span></label>{(retain||retainLine)&&<label>保留理由<textarea value={reason} maxLength={500} onChange={event=>{changed();setReason(event.target.value);}}/></label>}
      <button type="button" disabled={kind==='sample'?!sample.trim()||(retain||retainLine)&&!reason.trim():!lineId||!lineVersion||(retain||retainLine)&&!reason.trim()} onClick={()=>{void read();}}>读取完整试音上下文</button>
    </fieldset>
    {shown&&<section className="voice-audition-context-result"><h4>{shown.voiceRoot.label} · 根 v{shown.voiceRoot.version}</h4>{shown.character&&<p>角色：{shown.character.name} / v{shown.character.version}</p>}<h5>原始文字</h5><p>{shown.utterance.text}</p>{shown.utterance.kind==='line'&&<p>正式台词 <code>{shown.utterance.line.id} / v{shown.utterance.line.version}</code> · {shown.utterance.locked?'正文已锁定':'未声明正文锁定'}。原文未改写。</p>}<h5>声音身份与表达</h5><p>{shown.instructions.identity}</p><p>语言：{shown.instructions.language}；基线：{shown.instructions.baselineDelivery}</p>{shown.instructions.emotion&&<p>情绪：{shown.instructions.emotion.label}（{shown.instructions.emotion.key}）· {shown.instructions.emotion.direction}</p>}{shown.instructions.viewDirection&&<p>派生说明：{shown.instructions.viewDirection}</p>}{shown.instructions.lineDelivery&&<p>原台词表达：{shown.instructions.lineDelivery}</p>}<h5>逐字读音提示</h5><p>命中 {shown.pronunciation.matches.length} 项，冲突 {shown.pronunciation.conflicts.length} 项。位置为原文 UTF-16 区间。</p><ol>{shown.pronunciation.matches.map(match=><li key={`${match.start}:${match.end}:${match.term}`}><code>[{match.start},{match.end})</code> {match.term} → {match.pronunciation}{match.context&&<span> · {match.context}</span>}</li>)}</ol><ul>{shown.pronunciation.conflicts.map((conflict,index)=><li key={index}>{conflict.kind==='ambiguous'?'读音分歧':'词项重叠'} · [{conflict.start},{conflict.end})</li>)}</ul><h5>执行边界</h5><ul>{shown.blockers.map(code=><li key={code}>{blockers[code]}</li>)}</ul><p>授权记录仅是声明；日期、范围、许可及文件仍未核实。没有音频播放地址、生成、费用预留或正式改动。</p>{onCastingOffer&&<button type="button" disabled={disabled||castingBlocked} onClick={()=>{if(result?.epoch===epoch&&binding.current.epoch===epoch&&binding.current.client===client&&binding.current.active&&!binding.current.blocked&&!operation.current&&!castingBlocked)onCastingOffer({command:result.command,context:shown});}}>把这份实际原声音上下文交给试镜准备</button>}<details><summary>完整来源与上下文</summary><pre>{JSON.stringify(shown,null,2)}</pre></details></section>}
    {busy&&<p role="status">正在读取原生声音与文字来源…</p>}{active&&error?.epoch===epoch&&<p role="alert" className="anchor-native-error">{error.text}</p>}
  </section>;
}
