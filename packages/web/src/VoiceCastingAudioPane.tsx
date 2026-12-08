import {useEffect,useRef,useState} from 'react';
import type {VoiceCastingProgress} from '@camery/ir/voice-casting-progress';
import {ApiClient,ApiError} from './api.js';

type Candidate=VoiceCastingProgress['candidates'][number];
type Preview={epoch:number;id:string;index:number;seed:Candidate['seed'];url:string;archive:NonNullable<Candidate['archive']>};
interface Props{client:ApiClient;progress:VoiceCastingProgress;active:boolean;selectionBlocked?:boolean|undefined;onSelect?:((candidateId:string)=>void)|undefined}
function AudioClip({preview,players,onFailure}:{preview:Preview;players:{current:Set<HTMLAudioElement>};onFailure:()=>void}){
  const element=useRef<HTMLAudioElement|null>(null);
  useEffect(()=>{const audio=element.current;if(!audio)return;audio.src=preview.url;players.current.add(audio);return()=>{players.current.delete(audio);audio.pause();audio.removeAttribute('src');audio.load();};},[preview.url,players]);
  return <audio ref={element} controls preload="none" src={preview.url} aria-label={`候选 ${preview.index+1} 原始试听`} onError={onFailure} onPlay={event=>{for(const audio of players.current)if(audio!==event.currentTarget)audio.pause();}}>当前浏览器无法播放这份原始 WAV。</audio>;
}
const reasons:Record<string,string>={SAMPLE_RATE_MISMATCH:'采样率不符',CHANNEL_COUNT_MISMATCH:'声道数不符',DURATION_LIMIT_EXCEEDED:'超过时长上限',SILENT_AUDIO:'全部样本为零'};
function message(problem:unknown){const code=problem instanceof ApiError?problem.code:'UNKNOWN';return ({NOT_FOUND:'原归档音频暂不可读，没有重新合成或补示例。',CONFLICT:'原归档摘要已不匹配，请明确重读进度。',BAD_RESPONSE:'实际字节、类型或原 SHA 不匹配，没有创建播放器。',INPUT_LIMIT:'完整音频超过原归档字节预算，没有截断。',HASH_FAILED:'实际音频 SHA 尚未确认，没有创建播放器。',CANCELLED:'音频读取已取消，原任务不受影响。',SOURCE_POLICY_MISSING:'当前服务尚未提供原音频读取。',FORBIDDEN:'当前身份无法读取这份原候选。',UNAUTHENTICATED:'连接已失效，请回到原身份后恢复。'} as Record<string,string>)[code]??'原音频读取未完成，候选没有被替换或重新合成。';}

/** Two manually loaded original blobs at most. No autoplay, provider URLs, transformations or selection effects. */
export function VoiceCastingAudioPane({client,progress,active,selectionBlocked=false,onSelect}:Props){
  const key=JSON.stringify([progress.reference,progress.digest]),binding=useRef({key,client,active,epoch:0});if(binding.current.key!==key||binding.current.client!==client||binding.current.active!==active)binding.current={key,client,active,epoch:binding.current.epoch+1};
  const epoch=binding.current.epoch,alive=useRef(false),operation=useRef<{epoch:number;controller:AbortController}|null>(null),items=useRef<Preview[]>([]),players=useRef(new Set<HTMLAudioElement>());
  const [previews,setPreviews]=useState<Preview[]>([]),[busy,setBusy]=useState<string|null>(null),[error,setError]=useState<{epoch:number;text:string}|null>(null);
  function dispose(){for(const audio of players.current){audio.pause();audio.removeAttribute('src');audio.load();}players.current.clear();for(const preview of items.current)URL.revokeObjectURL(preview.url);items.current=[];}
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;operation.current?.controller.abort();dispose();};},[]);
  useEffect(()=>{operation.current?.controller.abort();operation.current=null;dispose();setPreviews([]);setBusy(null);setError(null);},[epoch]);
  function currentEpoch(){return alive.current&&binding.current.epoch===epoch&&binding.current.client===client&&binding.current.active;}
  function remove(preview:Preview){if(!currentEpoch()||!items.current.includes(preview))return;URL.revokeObjectURL(preview.url);items.current=items.current.filter(value=>value!==preview);setPreviews([...items.current]);}
  function select(preview:Preview){if(!onSelect||selectionBlocked||operation.current||!currentEpoch()||preview.archive.specification!=='matched'||!items.current.includes(preview))return;onSelect(preview.id);}
  async function load(id:string){
    if(!currentEpoch()||operation.current||items.current.length>=2||items.current.some(value=>value.id===id))return;const candidate=progress.candidates.find(value=>value.id===id),archive=candidate?.archive;if(!candidate||!archive)return;
    const ticket={epoch,controller:new AbortController()};operation.current=ticket;setBusy(id);setError(null);const current=()=>currentEpoch()&&operation.current===ticket&&!ticket.controller.signal.aborted;
    try{const ref=progress.reference,blob=await client.readVoiceCastingAudio(ref.projectKey,progress,id,ref.tenantId,ref.subjectId,ticket.controller.signal);if(!current())return;const preview={epoch,id,index:candidate.index,seed:candidate.seed,archive,url:URL.createObjectURL(blob)};items.current=[...items.current,preview];setPreviews([...items.current]);}
    catch(problem){if(current())setError({epoch,text:message(problem)});}finally{if(operation.current===ticket){operation.current=null;if(alive.current)setBusy(null);}}
  }
  const visible=active?previews.filter(value=>value.epoch===epoch):[],working=busy!==null&&operation.current?.epoch===epoch;
  return <section className="anchor-casting-progress" aria-label="声音候选原音频试听"><header><span>VOICE / ORIGINAL AUDIO</span><h4>听原音频，再决定取舍</h4><p>手动读取至多两份原归档，完整字节与原 SHA 对应后才提供本地播放器。点击播放才试听，同时只播放一份。</p></header>
    <div className="appearance-timeline-actions">{progress.candidates.map(row=><button type="button" key={row.id} disabled={!active||working||!row.archive||visible.length>=2||visible.some(value=>value.id===row.id)} onClick={()=>{void load(row.id);}}>候选 {row.index+1}{working&&busy===row.id?' · 读取中':!row.archive?' · 尚无完成归档':''}</button>)}</div>
    {!visible.length&&<p>尚未读取试听字节，没有示例声音或占位候选。</p>}{visible.length>=2&&<p>已载入两份原音频，可先移出一份再读取其他候选。</p>}
    {visible.toSorted((a,b)=>a.index-b.index).map(preview=><article key={preview.url}><h5>候选 {preview.index+1} · {preview.seed===null?'配置未提供种子':`种子 ${preview.seed}`}</h5><p>实测 {preview.archive.audio.durationSeconds.toFixed(3)} 秒 · {preview.archive.audio.sampleRate} Hz · {preview.archive.audio.channels} 声道 · {preview.archive.specification==='matched'?'符合原音频规格':preview.archive.reasons.map(value=>reasons[value]??value).join('、')}</p><AudioClip preview={preview} players={players} onFailure={()=>{if(!currentEpoch()||!items.current.includes(preview))return;remove(preview);setError({epoch,text:'字节已读取，但当前浏览器无法播放这份原 WAV；原归档没有改变。'});}}/><button type="button" onClick={()=>remove(preview)}>移出本地试听</button>{onSelect&&<button type="button" disabled={selectionBlocked||working||preview.archive.specification!=='matched'} onClick={()=>select(preview)}>明确选择此原音频准备候选</button>}<details><summary>原候选与音频证据</summary><p><code>{preview.id}</code> · {preview.archive.bytes} 字节</p><p>SHA <code>{preview.archive.sha256}</code></p><p>原始帧数 {preview.archive.audio.sampleFrames}，时长为帧数／采样率；显示值作小数舍入。</p></details></article>)}
    {active&&error?.epoch===epoch&&<p role="alert" className="anchor-native-error">{error.text}</p>}<p className="anchor-native-note">试听不会修改正式声音、选择锁定或结算费用；语音内容、自然度和权利仍需人审。</p>
  </section>;
}
