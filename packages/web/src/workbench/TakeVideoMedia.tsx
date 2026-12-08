import {useEffect,useMemo,useRef,useState,type VideoHTMLAttributes} from 'react';
import type {StoryboardWorkbench} from '@camery/ir/storyboard-workbench';
import {takeVideoCommand,takeVideoMatchesProjection,TAKE_VIDEO_MEDIA_BYTES,type TakeVideoReceipt,type TakeVideoCommand} from '@camery/ir/take-video-media';
import {shotAssemblyTime,type ShotAssemblyTime} from '@camery/ir/shot-assembly';
import {compare} from '@camery/timeline';
import type {WorkbenchDraftOwnerSchema} from '@camery/ir/workbench-author-types';
import type {z} from 'zod';
import {ApiError,type ApiClient,type Identity} from '../api.js';

export type TakeVideoObservation={url:string;receipt:TakeVideoReceipt;metadata:{duration:number;width:number;height:number}|null;problem:string|null};
type Observation=TakeVideoObservation;
interface Props{client:ApiClient|null;identity:Identity|null;reader:z.infer<typeof WorkbenchDraftOwnerSchema>|null;picture:StoryboardWorkbench;point:ShotAssemblyTime;generation:number;active:boolean;blocked:boolean;onPlaying:(playing:boolean)=>void;onPlayStart:()=>void;onObservations:(entries:Readonly<Record<string,TakeVideoObservation>>)=>void}
const EMPTY:Readonly<Record<string,TakeVideoObservation>>=Object.freeze({});
const commandKey=(c:TakeVideoCommand)=>JSON.stringify(c);
function message(error:unknown){return ({SOURCE_POLICY_MISSING:'当前服务尚未配置本项目原视频读取器或目录。',CONFLICT:'正式采用、精确素材来源或快照已经变化；未替换旧文件。',STORAGE_FAILED:'固定版本的原视频文件不可读或摘要不符，未用最新版代替。',INPUT_LIMIT:'原视频最多2份、合计64MiB；或完整原声明超过读取凭据预算。',BAD_RESPONSE:'原取用、精确素材与实际文件读取凭据不一致。'} as Record<string,string>)[error instanceof ApiError?error.code:'']??'原视频尚未读取完成；原取用与声明保留。';}

/** Independent adopted-take audition only. Browser metadata is kept separately from original declared measured fields. */
export function TakeVideoMedia(props:Props){
  const {client,identity,reader,picture,point,generation,active,blocked}=props,key=JSON.stringify([reader,picture.digest,generation,active]);
  const epochRef=useRef({key,client,identity,value:0});if(epochRef.current.key!==key||epochRef.current.client!==client||epochRef.current.identity!==identity)epochRef.current={key,client,identity,value:epochRef.current.value+1};const epoch=epochRef.current.value;
  const live=useRef({props,epoch});live.current={props,epoch};const mounted=useRef(false),operation=useRef<{epoch:number;abort:AbortController}|null>(null),cache=useRef<Record<string,Observation>>({}),players=useRef(new Map<string,HTMLVideoElement>()),refs=useRef(new Map<string,(element:HTMLVideoElement|null)=>void>());
  const animations=useRef(new Map<string,number>());
  const [held,setHeld]=useState<{epoch:number;entries:Record<string,Observation>}>({epoch,entries:{}}),[busy,setBusy]=useState(false),[error,setError]=useState(''),[page,setPage]=useState(0);
  function notifyPlayback(){live.current.props.onPlaying([...players.current.values()].some(player=>!player.paused&&!player.ended));}
  function stopClock(id:string){const handle=animations.current.get(id);if(handle!==undefined)cancelAnimationFrame(handle);animations.current.delete(id);}
  function pauseAll(){for(const [id,player] of players.current){stopClock(id);player.pause();}notifyPlayback();}
  function watchOut(id:string,player:HTMLVideoElement,out:number){stopClock(id);const value=epoch;const tick=()=>{if(!mounted.current||live.current.epoch!==value||!live.current.props.active||live.current.props.blocked||player.paused){player.pause();stopClock(id);return;}if(player.currentTime>=out){player.pause();player.currentTime=out;stopClock(id);return;}animations.current.set(id,requestAnimationFrame(tick));};animations.current.set(id,requestAnimationFrame(tick));}
  function dispose(){pauseAll();for(const player of players.current.values()){player.removeAttribute('src');player.load();}for(const row of Object.values(cache.current))URL.revokeObjectURL(row.url);cache.current={};players.current.clear();refs.current.clear();}
  function playerRef(id:string){let ref=refs.current.get(id);if(!ref){ref=element=>{if(element){const url=cache.current[id]?.url;if(url&&element.getAttribute('src')!==url)element.src=url;players.current.set(id,element);}else{stopClock(id);const old=players.current.get(id);if(old){old.pause();old.removeAttribute('src');old.load();}players.current.delete(id);notifyPlayback();}};refs.current.set(id,ref);}return ref;}
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;operation.current?.abort.abort();operation.current=null;dispose();};},[]);
  useEffect(()=>{operation.current?.abort.abort();operation.current=null;dispose();setHeld({epoch,entries:{}});setBusy(false);setError('');setPage(0);},[epoch]);useEffect(()=>{if(blocked){operation.current?.abort.abort();operation.current=null;pauseAll();setBusy(false);}},[blocked]);
  const entries=held.epoch===epoch&&active?held.entries:EMPTY,disabled=!active||blocked||busy||!reader;
  useEffect(()=>{props.onObservations(entries);},[entries,props.onObservations]);
  const focus=useMemo(()=>{const p=shotAssemblyTime(point);return picture.rhythm.spans.find(row=>compare(shotAssemblyTime(row.start),p)<=0&&compare(p,shotAssemblyTime(row.end))<0);},[picture,point]);
  const takes=useMemo(()=>picture.takes.filter(row=>row.shot_id===focus?.shot.id),[picture,focus]),at=Math.min(page,Math.max(0,Math.ceil(takes.length/40)-1));
  const commands=useMemo(()=>takes.slice(at*40,(at+1)*40).map(take=>({take,command:takeVideoCommand(picture,take.id)})),[takes,at,picture]);
  function current(ticket:NonNullable<typeof operation.current>){return mounted.current&&operation.current===ticket&&!ticket.abort.signal.aborted&&live.current.epoch===ticket.epoch&&live.current.props.active&&!live.current.props.blocked;}
  async function read(command:TakeVideoCommand){const now=live.current.props;if(!now.active||now.blocked||!now.client||!now.identity||!now.reader||operation.current)return;const ticket={epoch:live.current.epoch,abort:new AbortController()};operation.current=ticket;setBusy(true);setError('');pauseAll();
    try{const id=commandKey(command);if(cache.current[id])return;const used=Object.values(cache.current).reduce((sum,row)=>sum+row.receipt.bytes,0);if(Object.keys(cache.current).length>=2||used>=TAKE_VIDEO_MEDIA_BYTES)throw new ApiError('INPUT_LIMIT');const value=await now.client.readTakeVideo(now.reader.projectId,command,now.identity,TAKE_VIDEO_MEDIA_BYTES-used,ticket.abort.signal);if(!takeVideoMatchesProjection(value.receipt,now.picture))throw new ApiError('BAD_RESPONSE');if(current(ticket)){cache.current={...cache.current,[id]:{url:URL.createObjectURL(value.blob),receipt:value.receipt,metadata:null,problem:null}};setHeld({epoch:ticket.epoch,entries:cache.current});}
    }catch(problem){if(current(ticket))setError(message(problem));}finally{if(operation.current===ticket){operation.current=null;if(mounted.current)setBusy(false);}}
  }
  function update(id:string,change:Partial<Observation>){if(!mounted.current||live.current.epoch!==epoch||!cache.current[id])return;cache.current={...cache.current,[id]:{...cache.current[id]!,...change}};setHeld({epoch,entries:cache.current});}
  function checkMetadata(id:string,video:HTMLVideoElement){const item=cache.current[id];if(!item)return;const take=item.receipt.take;if(!Number.isFinite(video.duration)||video.duration<=0||video.videoWidth<=0||video.videoHeight<=0||video.videoWidth*video.videoHeight>16777216||take.source_out>video.duration){video.pause();update(id,{problem:'浏览器视频时长、画面尺寸或取用out点不满足预览；原字节读取凭据保留。'});return;}
    const rate=take.playback_rate.numerator/take.playback_rate.denominator;if(!Number.isFinite(rate)||rate<.0625||rate>16){update(id,{problem:'原速率超出本浏览器预览支持范围1/16–16；未改速率。'});return;}try{video.playbackRate=rate;video.currentTime=take.source_in;update(id,{metadata:{duration:video.duration,width:video.videoWidth,height:video.videoHeight},problem:null});}catch{update(id,{problem:'浏览器未接受原取用速率或in点。'});}
  }
  function release(id:string){if(disabled)return;const row=cache.current[id];if(!row)return;stopClock(id);const player=players.current.get(id);if(player){player.pause();player.removeAttribute('src');player.load();players.current.delete(id);}refs.current.delete(id);URL.revokeObjectURL(row.url);const next={...cache.current};delete next[id];cache.current=next;setHeld({epoch,entries:next});notifyPlayback();}
  function videoEvents(id:string,row:Observation):VideoHTMLAttributes<HTMLVideoElement>{const t=row.receipt.take;return {
    onLoadedMetadata:event=>checkMetadata(id,event.currentTarget),
    onPlay:event=>{const v=event.currentTarget;if(disabled||row.problem||!row.metadata||live.current.epoch!==epoch||!live.current.props.active||live.current.props.blocked){v.pause();return;}for(const [other,video] of players.current)if(other!==id){stopClock(other);video.pause();}props.onPlayStart();if(v.currentTime<t.source_in||v.currentTime>=t.source_out)v.currentTime=t.source_in;watchOut(id,v,t.source_out);notifyPlayback();},
    onPause:()=>{stopClock(id);notifyPlayback();},onEnded:()=>{stopClock(id);notifyPlayback();},
    onTimeUpdate:event=>{const v=event.currentTarget;if(v.currentTime>=t.source_out){v.pause();v.currentTime=t.source_out;}},
    onSeeking:event=>{const v=event.currentTarget;if(row.metadata&&(v.currentTime<t.source_in||v.currentTime>t.source_out))v.currentTime=Math.max(t.source_in,Math.min(t.source_out,v.currentTime));},
    onVolumeChange:event=>{if(t.audio_policy!=='keep'&&!event.currentTarget.muted)event.currentTarget.muted=true;},
    onRateChange:event=>{const v=event.currentTarget,rate=t.playback_rate.numerator/t.playback_rate.denominator;if(row.metadata&&v.playbackRate!==rate){v.pause();try{v.playbackRate=rate;}catch{update(id,{problem:'浏览器更改了固定取用速率；预览已暂停。'});}}},
    onError:event=>{event.currentTarget.pause();stopClock(id);notifyPlayback();update(id,{problem:'浏览器无法解码该固定原文件；不自动换源。'});}
  };}
  return <section className="take-video-media" aria-label="采用取用原视频读取与独立预览"><h4>采用取用的原视频</h4><p>按精确段／素材版本读取已采用取用，支持MP4／WebM，最多2份、合计64MiB。只观察完整文件字节及浏览器元数据，不伪造服务端视频探测或跨镜头成片。</p><p>画面声明位置：{focus?'镜头 '+focus.shot.id:'目标终点或没有镜头'}，本镜完整取用 {takes.length} 条。计划／候选／拒绝及来源未齐的取用保留声明，不自动选用。</p><ul>{commands.map(({take,command})=><li key={take.id}>{take.id} v{take.version} · {take.status} <button type="button" disabled={disabled||!client||!identity||!command||!!entries[command?commandKey(command):'']} onClick={()=>{if(command)void read(command);}}>{command?'读取固定版本原视频':'暂无可读取的正式实际来源'}</button></li>)}</ul><nav aria-label="本镜头取用分页"><button type="button" disabled={disabled||at===0} onClick={()=>setPage(at-1)}>上一页取用</button><button type="button" disabled={disabled||(at+1)*40>=takes.length} onClick={()=>setPage(at+1)}>下一页取用</button></nav>
    {Object.entries(entries).map(([id,row])=>{const t=row.receipt.take;return <article key={id}>
      <p>原镜头 {t.shot_id}／取用 {t.id} · 固定素材 {row.receipt.asset.id} v{row.receipt.asset.version}（{row.receipt.sourceOrigin==='retained'?'保留的历史正文':'本快照正文'}）</p>
      <video ref={playerRef(id)} src={row.url} preload="metadata" playsInline controls={!disabled&&!row.problem&&!!row.metadata} muted={t.audio_policy!=='keep'} {...videoEvents(id,row)}/>
      <p>原 in/out {t.source_in}–{t.source_out}s · 速率 {t.playback_rate.numerator}/{t.playback_rate.denominator} · 声音策略 {t.audio_policy}（detach／mute均不从这条独立视频播放声音）</p><p>这是浏览器独立取用预览，in/out停止不承诺帧准确剪辑；没有生成裁切文件。</p>
      {row.metadata&&<p>本次浏览器元数据：{row.metadata.width}×{row.metadata.height}／{row.metadata.duration.toFixed(3)}s；声明素材时长 {row.receipt.asset.measured_seconds}s，未回写正式字段。</p>}{row.problem&&<p role="alert">{row.problem}</p>}<p>原文件SHA {row.receipt.command.sha256} · {row.receipt.bytes} bytes</p>
      <button type="button" disabled={disabled} onClick={()=>{const a=document.createElement('a');a.href=row.url;a.download=row.receipt.command.asset.id+(row.receipt.command.mime==='video/mp4'?'.mp4':'.webm');a.click();}}>下载固定原视频</button><button type="button" disabled={disabled} onClick={()=>release(id)}>释放此原视频</button><details><summary>完整原文件读取凭据（未服务端探测）</summary><pre>{JSON.stringify(row.receipt,null,2)}</pre></details>
    </article>;})}{busy&&<p role="status">正在读取固定版本的原视频…</p>}{error&&<p role="alert">{error}</p>}
  </section>;
}
