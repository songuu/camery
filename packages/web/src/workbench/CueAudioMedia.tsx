import {useEffect,useMemo,useRef,useState} from 'react';
import {cueAudioCommand,CUE_AUDIO_MEDIA_BYTES,type CueAudioCommand,type CueAudioReceipt} from '@camery/ir/cue-audio-media';
import type {EpisodeSoundSource} from '@camery/ir/episode-sound';
import type {WorkbenchDraftOwnerSchema} from '@camery/ir/workbench-author-types';
import type {z} from 'zod';
import {ApiError,type ApiClient,type Identity} from '../api.js';

export type CueAudioObservation={url:string;receipt:CueAudioReceipt;blob:Blob};
interface Props{client:ApiClient|null;identity:Identity|null;reader:z.infer<typeof WorkbenchDraftOwnerSchema>|null;source:EpisodeSoundSource;generation:number;active:boolean;blocked:boolean}
const commandKey=(command:CueAudioCommand)=>JSON.stringify(command);
function message(problem:unknown){return ({CONFLICT:'正式 cue 或素材版本已变化；原已读文件保留，请先明确处理来源。',SOURCE_POLICY_MISSING:'当前服务尚未配置这个项目的原音频目录。',STORAGE_FAILED:'原文件不可读、摘要不符或不属于支持的完整 PCM16 WAV。',INPUT_LIMIT:'试听最多4份、合计64MiB；请先释放旧文件。',BAD_RESPONSE:'声音原文件与读取凭据不一致，未创建试听地址。',FORBIDDEN:'当前读取者无权读取这个原音频。'} as Record<string,string>)[problem instanceof ApiError?problem.code:'']??'原音频尚未读取完成；已有声明保留。';}

/** Every browser URL is backed by a fresh explicit original-file read; artifacts never contain or recreate these URLs. */
export function useCueAudioMedia(props:Props){
  const {client,identity,reader,source,generation,active,blocked}=props,key=JSON.stringify([reader,source.digest,generation,active]);
  const epochRef=useRef({key,client,identity,value:0});if(epochRef.current.key!==key||epochRef.current.client!==client||epochRef.current.identity!==identity)epochRef.current={key,client,identity,value:epochRef.current.value+1};const epoch=epochRef.current.value;
  const live=useRef({props,epoch});live.current={props,epoch};const mounted=useRef(false),operation=useRef<{epoch:number;abort:AbortController}|null>(null),cache=useRef<Record<string,CueAudioObservation>>({}),players=useRef(new Map<string,HTMLAudioElement>());
  const playerRefs=useRef(new Map<string,(element:HTMLAudioElement|null)=>void>());
  const [held,setHeld]=useState<{epoch:number;entries:Record<string,CueAudioObservation>}>({epoch,entries:{}}),[busy,setBusy]=useState(false),[error,setError]=useState('');
  function pauseAll(){for(const player of players.current.values())player.pause();}
  function dispose(){pauseAll();for(const player of players.current.values()){player.removeAttribute('src');player.load();}for(const item of Object.values(cache.current))URL.revokeObjectURL(item.url);cache.current={};players.current.clear();playerRefs.current.clear();}
  // Stable callbacks avoid detaching a player on every clock render; null also stops detached audio before an effect can run.
  function playerRef(id:string){let callback=playerRefs.current.get(id);if(!callback){callback=element=>{if(element){const url=cache.current[id]?.url;if(url&&element.getAttribute('src')!==url)element.src=url;players.current.set(id,element);}else{const old=players.current.get(id);if(old){old.pause();old.removeAttribute('src');old.load();}players.current.delete(id);}};playerRefs.current.set(id,callback);}return callback;}
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;operation.current?.abort.abort();operation.current=null;dispose();};},[]);
  useEffect(()=>{operation.current?.abort.abort();operation.current=null;dispose();setHeld({epoch,entries:{}});setBusy(false);setError('');},[epoch]);
  useEffect(()=>{if(blocked){operation.current?.abort.abort();operation.current=null;pauseAll();setBusy(false);}},[blocked]);
  const commands=useMemo(()=>{const result:{cueId:string;referenceId:string;command:CueAudioCommand|null}[]=[];for(const cue of source.cues)for(const id of new Set(cue.asset_ref_ids))result.push({cueId:cue.id,referenceId:id,command:cueAudioCommand(source,cue.id,id)});return result;},[source]);
  const entries=held.epoch===epoch&&active?held.entries:{},disabled=!active||blocked||busy||!reader;
  function current(token:NonNullable<typeof operation.current>){return mounted.current&&operation.current===token&&!token.abort.signal.aborted&&live.current.epoch===token.epoch&&live.current.props.active&&!live.current.props.blocked;}
  async function read(command:CueAudioCommand){const now=live.current.props;if(!now.active||now.blocked||!now.client||!now.identity||!now.reader||operation.current)return;const token={epoch:live.current.epoch,abort:new AbortController()};operation.current=token;setBusy(true);setError('');pauseAll();
    try{const id=commandKey(command);if(cache.current[id])return;const used=Object.values(cache.current).reduce((n,row)=>n+row.receipt.audio.bytes,0);if(Object.keys(cache.current).length>=4||used>=CUE_AUDIO_MEDIA_BYTES)throw new ApiError('INPUT_LIMIT');
      const value=await now.client.readCueAudio(now.reader.projectId,command,now.identity,CUE_AUDIO_MEDIA_BYTES-used,token.abort.signal);if(current(token)){const entry={url:URL.createObjectURL(value.blob),receipt:value.receipt,blob:value.blob};cache.current={...cache.current,[id]:entry};setHeld({epoch:token.epoch,entries:cache.current});}
    }catch(problem){if(current(token))setError(message(problem));}finally{if(operation.current===token){operation.current=null;if(mounted.current)setBusy(false);}}
  }
  function release(id:string){if(disabled)return;const value=cache.current[id];if(!value)return;const player=players.current.get(id);if(player){player.pause();player.removeAttribute('src');player.load();players.current.delete(id);}playerRefs.current.delete(id);URL.revokeObjectURL(value.url);const next={...cache.current};delete next[id];cache.current=next;setHeld({epoch,entries:next});}
  function download(value:CueAudioObservation){if(disabled)return;const link=document.createElement('a');link.href=value.url;link.download=value.receipt.command.asset.id+'.wav';link.click();}
  const pane=<section className="cue-audio-media" aria-label="原声音素材读取与试听"><h4>明确读取原声音，独立试听</h4><p>当前支持完整 PCM16 WAV（8–192kHz、1–2声道），最多4份、合计64MiB。试听完整原文件，不自动按 cue 裁切、变速、混音或铺轨。</p><p>本集素材引用 {commands.length} 项，其中 {commands.filter(row=>row.command).length} 项可提出 WAV 读取请求；计划、缺失、非音频及其他格式保持声明，不转码或猜测文件。</p>
    <details><summary>选择原 cue 素材读取</summary><ul>{commands.map(row=>{const id=row.command?commandKey(row.command):'';return <li key={row.cueId+'/'+row.referenceId}>{row.cueId} / 引用 {row.referenceId} {row.command?<button type="button" disabled={disabled||!client||!identity||!!entries[id]} onClick={()=>{void read(row.command!);}}>{entries[id]?'原文件已读取':'读取这份原 WAV'}</button>:<span>本项暂无支持的实际 WAV 声明</span>}</li>;})}</ul></details>
    {Object.entries(entries).map(([id,item])=><article key={id}><p>cue {item.receipt.command.cue.id} · 素材 {item.receipt.command.asset.id} v{item.receipt.command.asset.version}</p><audio ref={playerRef(id)} src={item.url} controls={!disabled} preload="metadata" onPlay={event=>{if(disabled||live.current.epoch!==epoch){event.currentTarget.pause();return;}for(const [other,player] of players.current)if(other!==id)player.pause();}} onError={()=>{if(live.current.epoch===epoch)setError('浏览器无法播放这份已读取 WAV；原字节读取凭据保留，不自动换源。');}}/><p>实际样本 {item.receipt.audio.sampleFrames} / {item.receipt.audio.sampleRate}Hz · {item.receipt.audio.channels}声道 · {item.receipt.audio.durationSeconds.toFixed(3)}s · 峰值 {item.receipt.audio.peakMagnitude}{item.receipt.audio.peakMagnitude===0?'（样本全零）':''}</p><p>SHA {item.receipt.audio.sha256} · {item.receipt.audio.bytes.toLocaleString()} bytes</p><button type="button" disabled={disabled} onClick={()=>download(item)}>下载原 WAV</button><button type="button" disabled={disabled} onClick={()=>release(id)}>释放此试听</button><details><summary>完整原文件读取凭据</summary><pre>{JSON.stringify(item.receipt,null,2)}</pre></details></article>)}
    <button type="button" disabled={disabled||Object.keys(entries).length===0} onClick={()=>{dispose();setHeld({epoch,entries:{}});}}>释放全部声音试听</button>{busy&&<p role="status">正在读取原文件并解析完整 PCM 样本…</p>}{error&&<p role="alert">{error}</p>}
  </section>;
  return {entries,pane,busy,pause:pauseAll};
}
