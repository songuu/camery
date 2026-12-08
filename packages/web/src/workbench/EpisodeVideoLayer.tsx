import {useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import type {StoryboardWorkbench} from '@camery/ir/storyboard-workbench';
import {isPlannedShotTake} from '@camery/ir/shot-take';
import {takeVideoMatchesProjection} from '@camery/ir/take-video-media';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {shotAssemblyTime} from '@camery/ir/shot-assembly';
import {add,subtract,compare,rational,seconds,toSeconds} from '@camery/timeline';
import type {TakeVideoObservation} from './TakeVideoMedia.js';

interface Props{reader:{tenantId:string;projectId:string;authorId:string}|null;picture:StoryboardWorkbench;entries:Readonly<Record<string,TakeVideoObservation>>;position:number;playing:boolean;active:boolean;blocked:boolean;fallback:ReactNode}

/** Adopted-only visual layer. Ambiguous declarations stay gaps; the clock never chooses a candidate or acquires a file. */
export function EpisodeVideoLayer({reader,picture,entries,position,playing,active,blocked,fallback}:Props){
  const byShot=useMemo(()=>{const groups=new Map<string,typeof picture.takes>();for(const take of picture.takes){if(take.status!=='adopted')continue;const rows=groups.get(take.shot_id)??[];rows.push(take);groups.set(take.shot_id,rows);}return groups;},[picture]);
  const observations=useMemo(()=>new Map(Object.values(entries).filter(row=>row.metadata&&!row.problem&&jsonEqual(row.receipt.ownerScope,reader)&&takeVideoMatchesProjection(row.receipt,picture)).map(row=>[row.receipt.take.id,row])),[entries,picture,reader]);
  const selection=useMemo(()=>{try{const p=seconds(position),shot=picture.rhythm.spans.find(row=>compare(shotAssemblyTime(row.start),p)<=0&&compare(p,shotAssemblyTime(row.end))<0);if(!shot)return {reason:'目标终点或没有镜头区间',value:null};const local=subtract(p,shotAssemblyTime(shot.start));
    const found=(byShot.get(shot.shot.id)??[]).filter(take=>{const offset=seconds(take.timeline_offset);if(compare(local,offset)<0)return false;const duration=isPlannedShotTake(take)?seconds(take.planned_duration):rational(subtract(seconds(take.source_out),seconds(take.source_in)).numerator*BigInt(take.playback_rate.denominator),subtract(seconds(take.source_out),seconds(take.source_in)).denominator*BigInt(take.playback_rate.numerator));return compare(duration,rational(0n))>0&&compare(local,add(offset,duration))<0;});
    if(found.length!==1)return {reason:found.length?'本位置有多条采用取用声明，未自动决定叠放顺序':'本位置没有采用取用区间',value:null};const take=found[0]!;if(isPlannedShotTake(take))return {reason:'本位置只有计划取用，未生成画面',value:null};const observation=observations.get(take.id);if(!observation)return {reason:'此采用取用尚无可用的已读原视频',value:null};
    const delta=subtract(local,seconds(take.timeline_offset)),source=toSeconds(add(seconds(take.source_in),rational(delta.numerator*BigInt(take.playback_rate.numerator),delta.denominator*BigInt(take.playback_rate.denominator))));return {reason:'',value:{take,observation,source,rate:take.playback_rate.numerator/take.playback_rate.denominator}};
  }catch{return {reason:'本区间超出浏览器预览时间范围',value:null};}},[picture,byShot,observations,position]);
  const value=selection.value,id=value?.observation.receipt.digest??'',video=useRef<HTMLVideoElement|null>(null),pending=useRef<object|null>(null),live=useRef({id,active,blocked,playing});live.current={id,active,blocked,playing};
  const [loaded,setLoaded]=useState(''),[frameReady,setFrameReady]=useState(''),[failed,setFailed]=useState('');
  useEffect(()=>{setLoaded('');setFrameReady('');setFailed('');pending.current=null;const element=video.current,url=value?.observation.url;if(!element||!url)return;if(element.getAttribute('src')!==url)element.src=url;return()=>{element.pause();element.removeAttribute('src');element.load();};},[id,value?.observation.url]);
  useEffect(()=>{const element=video.current;if(!element||!value||failed===id)return;if(!active||blocked){element.pause();return;}try{element.muted=true;if(element.readyState<1)return;const target=Math.max(value.take.source_in,Math.min(value.take.source_out,value.source));element.playbackRate=value.rate;
      if(Math.abs(element.currentTime-target)>.05||!playing&&Math.abs(element.currentTime-target)>.001){setFrameReady('');element.currentTime=target;}
      if(!playing){element.pause();return;}if(element.paused&&!pending.current){const ticket={};pending.current=ticket;void element.play().then(()=>{const now=live.current;if(video.current!==element||now.id!==id||!now.active||now.blocked||!now.playing)element.pause();}).catch(problem=>{const now=live.current;if(problem instanceof Error&&problem.name==='AbortError')return;if(pending.current===ticket&&video.current===element&&now.id===id&&now.active&&!now.blocked&&now.playing)setFailed(id);}).finally(()=>{if(pending.current===ticket)pending.current=null;});}
    }catch{element.pause();setFailed(id);}},[selection,active,blocked,playing,failed,id,loaded]);
  function arrived(element:HTMLVideoElement){if(value&&element.readyState>=2&&Math.abs(element.currentTime-value.source)<=.05)setFrameReady(id);}
  const visible=!!value&&loaded===id&&frameReady===id&&failed!==id;
  return <div className="episode-video-layer">{value&&<video key={id} ref={video} src={value.observation.url} muted playsInline preload="metadata" aria-label={'原采用取用 '+value.take.id} data-visible={visible} onVolumeChange={event=>{if(!event.currentTarget.muted)event.currentTarget.muted=true;}} onTimeUpdate={event=>{if(event.currentTarget.currentTime>=value.take.source_out)event.currentTarget.pause();}} onLoadedMetadata={event=>{const v=event.currentTarget;if(!Number.isFinite(v.duration)||v.duration<value.take.source_out||v.videoWidth<=0||v.videoHeight<=0||v.videoWidth*v.videoHeight>16777216){v.pause();setFailed(id);}else setLoaded(id);}} onLoadedData={event=>arrived(event.currentTarget)} onSeeked={event=>arrived(event.currentTarget)} onError={event=>{event.currentTarget.pause();setFailed(id);}}/>}{!visible&&fallback}<p className="episode-video-layer-note">{visible?'已读采用取用 '+value!.take.id+' · 原速率 '+value!.take.playback_rate.numerator+'/'+value!.take.playback_rate.denominator+'；视频画面层静音，声音仅消费已读cue':failed===id&&value?'此原视频未能按整集时钟播放；保留缺口与已读原图':selection.reason||'正在读取已缓存视频的浏览器帧'}</p></div>;
}
