import {useEffect,useRef,useState} from 'react';
import type {VoiceCastingCatalog,VoiceCastingProfileEntry} from '@camery/ir/voice-casting-catalog';
import {ApiClient,ApiError} from './api.js';
import {VoiceCastingCatalogPane} from './VoiceCastingCatalogPane.js';
import {newAnchorId} from './anchor-library-file.js';
import {castingBudgetMicros,castingSeeds} from './anchor-casting-pending.js';
import {captureVoiceCastingChoice,captureVoiceCastingPending,voiceCastingSelectedProfile,type VoiceCastingSource,type VoiceCastingChoice,type VoiceCastingPending} from './voice-casting-pending.js';

interface Props{client:ApiClient;source:VoiceCastingSource;active:boolean;blocked:boolean;onFreeze:(entry:VoiceCastingPending,isCurrent:()=>boolean)=>Promise<void>}
/** Local draft only. Fixed IDs are minted once when freezing the complete intent, never when sending it. */
export function VoiceCastingEditor({client,source,active,blocked,onFreeze}:Props){
  const [choice,setChoice]=useState<VoiceCastingChoice|null>(null),[count,setCount]=useState(''),[seeds,setSeeds]=useState(''),[useRootAudio,setUseRootAudio]=useState(false),[currency,setCurrency]=useState(''),[budget,setBudget]=useState(''),[notes,setNotes]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const revision=useRef(0),alive=useRef(false),lock=useRef(false),binding=useRef({client,source,active,blocked,epoch:0});
  if(binding.current.client!==client||binding.current.source!==source||binding.current.active!==active||binding.current.blocked!==blocked)binding.current={client,source,active,blocked,epoch:binding.current.epoch+1};
  const epoch=binding.current.epoch;
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;revision.current++;};},[]);
  function changed(){revision.current++;setError('');}
  const current=(atRevision:number)=>alive.current&&revision.current===atRevision&&binding.current.epoch===epoch&&binding.current.active&&!binding.current.blocked;
  async function select(catalog:VoiceCastingCatalog,profile:VoiceCastingProfileEntry){
    if(!active||blocked||lock.current||binding.current.epoch!==epoch)return;changed();const atRevision=revision.current;setChoice(null);lock.current=true;setBusy(true);
    try{const next=await captureVoiceCastingChoice({catalog,profileId:profile.id},source);if(current(atRevision)){setChoice(next);setUseRootAudio(false);setSeeds('');}}
    catch{if(current(atRevision))setError('所选完整配置未能固定，请重新明确选择。');}finally{lock.current=false;if(alive.current)setBusy(false);}
  }
  async function freeze(){
    if(!choice||!active||blocked||lock.current||binding.current.epoch!==epoch)return;const atRevision=revision.current;lock.current=true;setBusy(true);setError('');
    try{
      if(!/^[1-8]$/.test(count))throw new ApiError('INVALID_REQUEST');const profile=voiceCastingSelectedProfile(choice),number=Number(count),declaredSeeds=profile.seed==='required'?castingSeeds(seeds):Array.from({length:number},()=>null);
      if(declaredSeeds.length!==number)throw new ApiError('INVALID_REQUEST');
      const entry=await captureVoiceCastingPending({schema:'camery.voice-casting-pending/local-v1',source,choice,command:{preparationId:newAnchorId(),source:source.command,profileId:profile.id,expectedProfileDigest:profile.configurationDigest,mode:profile.mode,candidateIds:Array.from({length:number},()=>newAnchorId()),seeds:declaredSeeds,useRootAudio,audio:profile.audio,notes,budgetCap:{currency,maximumMicros:castingBudgetMicros(budget)}}});
      if(current(atRevision))await onFreeze(entry,()=>current(atRevision));
    }catch(problem){if(current(atRevision))setError(problem instanceof ApiError&&problem.code==='INPUT_LIMIT'?'完整原请求超过预算，未裁剪保存。':'未能固定本次完整请求；请检查候选数、种子、币种、预算及所选配置的输入要求。');}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  }
  const profile=choice?voiceCastingSelectedProfile(choice):null,disabled=!active||blocked||busy;
  return <section style={{display:active?'block':'none'}} aria-label="声音试镜未发送草稿">
    <h3>原声音来源已保留 · 尚未保存准备单</h3><p>{source.context.voiceRoot.label} / v{source.context.voiceRoot.version} · 原快照／写版本 {source.command.expectedSnapshotRevision}/{source.command.expectedWriteVersion}</p>
    <details><summary>完整原文、来源和读音提示</summary><pre>{JSON.stringify(source.context,null,2)}</pre></details>
    <VoiceCastingCatalogPane client={client} tenantId={source.scope.tenantId} userId={source.scope.userId} projectId={source.scope.projectId} active={active} blocked={disabled} onSelect={(catalog,value)=>{void select(catalog,value);}}/>
    {profile&&<><h4>明确选择：{profile.label}</h4><p>固定配置 <code>{profile.configurationDigest}</code>。改变目录不会替换这份选择；需要时请明确重新选择。</p>
      <fieldset disabled={disabled}><legend>本次完整准备请求</legend><label>候选数量（1 至 8）<input value={count} inputMode="numeric" maxLength={1} onChange={event=>{changed();setCount(event.target.value);}}/></label>
        {profile.seed==='required'?<label>每个候选的固定种子，按顺序填写<input value={seeds} maxLength={128} onChange={event=>{changed();setSeeds(event.target.value);}}/></label>:<p>配置未提供种子参数，每个候选明确保存 null。</p>}
        {profile.rootAudio==='required'&&<label><input type="checkbox" checked={useRootAudio} onChange={event=>{changed();setUseRootAudio(event.target.checked);}}/>本次使用这份根版本的身份音频声明（实际传输后补）</label>}
        <label>预算币种（三位大写）<input value={currency} maxLength={3} onChange={event=>{changed();setCurrency(event.target.value);}}/></label><label>总预算上限（主币单位，最多六位小数）<input value={budget} maxLength={128} onChange={event=>{changed();setBudget(event.target.value);}}/></label>
        <label>本次声音指令补充<textarea value={notes} maxLength={4000} onChange={event=>{changed();setNotes(event.target.value);}}/></label>
        <button type="button" onClick={()=>{void freeze();}}>仅固定完整原请求，尚不发送</button>
      </fieldset></>}
    {busy&&<p role="status">正在固定本次选择与原来源…</p>}{error&&<p role="alert" className="anchor-native-error">{error}</p>}
  </section>;
}
