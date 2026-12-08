import {useEffect,useMemo,useRef,useState} from 'react';
import type {StoryboardWorkbench} from '@camery/ir/storyboard-workbench';
import {prepareEpisodeSound,type EpisodeSoundSource} from '@camery/ir/episode-sound';
import {cueAudioCommand} from '@camery/ir/cue-audio-media';
import {prepareEpisodeSubtitles} from '@camery/ir/episode-subtitles';
import {shotAssemblyTime,type ShotAssemblyTime} from '@camery/ir/shot-assembly';
import type {WorkbenchDraftOwnerSchema} from '@camery/ir/workbench-author-types';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import {compare,seconds,toSeconds} from '@camery/timeline';
import type {z} from 'zod';
import type {ApiClient,Identity} from '../api.js';
import type {AdoptedFrameImages} from './AdoptedFrameMedia.js';
import {episodeSoundPictureMatches} from './episode-sound-data.js';
import {useCueAudioMedia} from './CueAudioMedia.js';
import {decodeCueAudio,scheduleCueAudio,renderEpisodeAudioDraft,type PreparedCueAudio} from './episode-audition-audio.js';
import {EpisodeSubtitles} from './EpisodeSubtitles.js';
import {EpisodeReviewHandoff} from './EpisodeReviewHandoff.js';
import {TakeVideoMedia,type TakeVideoObservation} from './TakeVideoMedia.js';
import {EpisodeVideoLayer} from './EpisodeVideoLayer.js';

interface Props{client:ApiClient|null;identity:Identity|null;reader:z.infer<typeof WorkbenchDraftOwnerSchema>|null;source:EpisodeSoundSource;picture:StoryboardWorkbench;frames:AdoptedFrameImages;point:ShotAssemblyTime;generation:number;active:boolean;blocked:boolean}
const voices={on_screen:'当面对白',inner_monologue:'内心独白',off_screen:'画外音',narration:'旁白'};

/** Browser-only storyboard audition from already loaded originals. Never fetches a URL, requests a model or claims rendered-video coverage. */
export function EpisodeSoundProduction(props:Props){
  const {source,picture,frames,point,active,blocked}=props;
  const [playing,setPlaying]=useState(false),[preparing,setPreparing]=useState(false),[position,setPosition]=useState(0),[error,setError]=useState('');
  const [rendering,setRendering]=useState(false),[mix,setMix]=useState<{key:string;blob:Blob;receipt:unknown}|null>(null),renderToken=useRef<{operation:object;abort:AbortController}|null>(null);
  const [takePlaying,setTakePlaying]=useState(false);
  const [videoEntries,setVideoEntries]=useState<Readonly<Record<string,TakeVideoObservation>>>({});
  const audio=useCueAudioMedia({...props,blocked:blocked||playing||preparing||rendering||takePlaying});
  const [planError,report,subtitles]=useMemo(()=>{try{return ['',prepareEpisodeSound(source),prepareEpisodeSubtitles(source)] as const;}catch{return ['完整声音声明超出播放计划预算或无法推算。',null,null] as const;}},[source]);
  const linked=useMemo(()=>episodeSoundPictureMatches(source,picture)&&report?.total!==null&&!!report?.total&&jsonEqual(report.total,picture.rhythm.total),[source,picture,report]);
  const total=useMemo(()=>{try{const n=toSeconds(shotAssemblyTime(picture.rhythm.total));return n>0&&n<=86400?n:0;}catch{return 0;}},[picture]);
  const epochKey=JSON.stringify([source.digest,picture.digest,props.reader,props.generation,active]),live=useRef({epochKey,active,blocked,client:props.client,identity:props.identity});live.current={epochKey,active,blocked,client:props.client,identity:props.identity};
  const context=useRef<AudioContext|null>(null),token=useRef<object|null>(null),animation=useRef<number|null>(null),mounted=useRef(false);
  function stop(){token.current=null;if(animation.current!==null){cancelAnimationFrame(animation.current);animation.current=null;}const ctx=context.current;context.current=null;if(ctx)void ctx.close().catch(()=>{});if(mounted.current){setPlaying(false);setPreparing(false);}}
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;stop();renderToken.current?.abort.abort();renderToken.current=null;};},[]);
  useEffect(()=>{stop();renderToken.current?.abort.abort();renderToken.current=null;setRendering(false);setMix(null);setPosition(0);setError('');},[epochKey,props.client,props.identity]);
  useEffect(()=>{if(blocked||!active){stop();renderToken.current?.abort.abort();renderToken.current=null;setRendering(false);}},[blocked,active]);
  useEffect(()=>{if(audio.busy)stop();},[audio.busy]);
  const prepared=useMemo(()=>{
    const good:PreparedCueAudio[]=[],omitted:{cueId:string;reason:string}[]=[];
    for(const row of report?.cues??[]){const cue=source.cues.find(c=>c.id===row.cue.id)!;let reason='';const ids=[...new Set(cue.asset_ref_ids)];
      if(!row.interval||row.intervalState!=='resolved')reason='区间未解析或带诊断';else if(ids.length!==1)reason='需要且仅支持一份明确声音素材';
      const command=ids.length===1?cueAudioCommand(source,cue.id,ids[0]!):null,observation=command?Object.values(audio.entries).find(item=>jsonEqual(item.receipt.command,command)):null;
      // Native measured fields are numeric seconds; compare the decoder's same numeric-seconds representation, retaining exact sample frames in its receipt.
      if(!reason&&!observation)reason='原 WAV 尚未明确读取';if(!reason&&observation&&row.interval&&compare(shotAssemblyTime(row.interval.duration),seconds(observation.receipt.audio.durationSeconds))!==0)reason='cue 声明时长与实际原文件不同，未裁切或拉伸';
      const gain=Math.pow(10,cue.mix.gain_db/20);if(!reason&&(!Number.isFinite(gain)||gain>3.402823466e38))reason='混音增益超出浏览器支持范围';
      if(reason){omitted.push({cueId:cue.id,reason});continue;}try{good.push({cueId:cue.id,start:toSeconds(shotAssemblyTime(row.interval!.start)),duration:toSeconds(shotAssemblyTime(row.interval!.duration)),observation:observation!,gain,fadeIn:cue.mix.fade_in_seconds,fadeOut:cue.mix.fade_out_seconds});}catch{omitted.push({cueId:cue.id,reason:'时间超出浏览器数值范围'});}
    }
    return {good,omitted};
  },[source,report,audio.entries]);
  async function play(){if(!active||blocked||audio.busy||!linked||!total||playing||preparing||rendering||takePlaying)return;audio.pause();stop();const operation={},key=epochKey,client=props.client,identity=props.identity;token.current=operation;setPreparing(true);setError('');
    const current=()=>mounted.current&&token.current===operation&&live.current.epochKey===key&&live.current.client===client&&live.current.identity===identity&&live.current.active&&!live.current.blocked;
    try{const ctx=new AudioContext();context.current=ctx;await ctx.resume();if(!current())return;const decoded=await decodeCueAudio(ctx,prepared.good,current);
      const origin=position>=total?0:position,base=ctx.currentTime+.08;
      scheduleCueAudio(ctx,prepared.good,decoded,origin,base);
      if(!current())return;setPreparing(false);setPlaying(true);const tick=()=>{if(!current())return;if(ctx.state!=='running'){stop();setError('浏览器暂停了音频时钟，预览已停止。');return;}const now=Math.min(total,origin+Math.max(0,ctx.currentTime-base));setPosition(now);if(now>=total){stop();return;}animation.current=requestAnimationFrame(tick);};animation.current=requestAnimationFrame(tick);
    }catch{if(current()){stop();setError('浏览器无法解码或播放当前原 WAV；已读文件和原声明保留。');}}
  }
  async function renderMix(){if(!active||blocked||audio.busy||playing||preparing||rendering||takePlaying||!linked||!total||!prepared.good.length||renderToken.current)return;audio.pause();const ticket={operation:{},abort:new AbortController()},key=epochKey,client=props.client,identity=props.identity;renderToken.current=ticket;setRendering(true);setError('');
    const current=()=>mounted.current&&renderToken.current===ticket&&!ticket.abort.signal.aborted&&live.current.epochKey===key&&live.current.client===client&&live.current.identity===identity&&live.current.active&&!live.current.blocked;
    try{const result=await renderEpisodeAudioDraft(prepared.good,total,ticket.abort.signal),receipt={schema:'camery.episode-audio-draft/local-v1',ruleVersion:'browser-independent-cue-mix-v1',pictureDigest:picture.digest,soundDigest:source.digest,owner:props.reader,query:source.query,media:result.media,included:prepared.good.map(row=>({cueId:row.cueId,original:row.observation.receipt})),omitted:prepared.omitted,meaning:'loaded_originals_draft_mix_not_delivery_master'};if(current())setMix({key,blob:result.blob,receipt});
    }catch(problem){if(current())setError(problem instanceof Error&&'code' in problem&&problem.code==='INPUT_LIMIT'?'离线混音超出解码预算或8,388,608个48kHz输出帧（约174秒）；未截断整集。':problem instanceof Error&&'code' in problem&&problem.code==='CONFLICT'?'另一个离线渲染仍在结束，请稍后再明确渲染。':'草稿混音未完成或结果已取消；原声音与声明保留。');}finally{if(renderToken.current===ticket){renderToken.current=null;if(mounted.current)setRendering(false);}}
  }
  function downloadMix(receiptOnly:boolean){if(!mix||mix.key!==epochKey||!active||blocked||rendering)return;const blob=receiptOnly?new Blob([JSON.stringify(mix.receipt)],{type:'application/json;charset=utf-8'}):mix.blob,url=URL.createObjectURL(blob);try{const a=document.createElement('a');a.href=url;a.download='episode-audio-draft-'+source.episode.id+(receiptOnly?'.json':'.wav');a.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}
  const p=seconds(position),span=picture.rhythm.spans.find(row=>compare(shotAssemblyTime(row.start),p)<=0&&compare(p,shotAssemblyTime(row.end))<0),panels=span?picture.panels.filter(panel=>panel.shot_id===span.shot.id):[];
  const image=panels.map(panel=>{const cached=frames[panel.id],c=cached?.receipt.command,s=picture.rhythm.source;if(!cached||!c||c.expectedProjectId!==s.projectId||c.expectedSnapshotRevision!==s.snapshotRevision||c.expectedWriteVersion!==s.writeVersion||c.expectedPackageDigest!==s.packageDigest||!jsonEqual(c.shot,span?.shot)||c.panel.id!==panel.id||c.panel.version!==panel.version||c.assetReference.id!==panel.adopted_asset_ref_id)return null;return {cached,panel};}).find(Boolean);
  const visibleText=linked?subtitles?.entries.filter(row=>position*1000>=row.startMs&&position*1000<row.endMs)??[]:[];
  return <><fieldset disabled={playing||preparing||rendering} className="sound-production-files">{audio.pane}<EpisodeSubtitles source={source} reader={props.reader} active={active} blocked={blocked||audio.busy||playing||preparing||rendering} generation={props.generation}/></fieldset><section className="episode-audition" aria-label="缓存关键帧与原声音动态分镜"><h4>用已读原素材播放动态分镜</h4><p>使用本包已读关键帧与原 WAV；图片保持为静帧，不代表 ShotTake 视频已经加载或粗剪成片。声音按各 cue 独立铺轨，不把续接声明当成无缝。</p>{!linked&&<p>画面与声音不同源，不能混合播放。</p>}{!total&&<p>浏览器预览仅支持正向且不超过24小时的目标范围。</p>}<p>可铺原声音 {prepared.good.length} 条／本次未铺 {prepared.omitted.length} 条。尚未读取或时长不同的声音保持空缺，不自动下载、拉伸、裁剪或替换。</p>
      <div className="episode-audition-screen"><EpisodeVideoLayer reader={props.reader} picture={picture} entries={videoEntries} position={position} playing={playing} active={active} blocked={blocked||preparing||rendering||takePlaying||!linked} fallback={image?<img src={image.cached.url} alt={'原正式关键帧 '+image.panel.id}/>:<p>{span?'此镜头没有已读的同源采用关键帧':'当前没有镜头区间'}；不补造画面。</p>}/><div className="episode-audition-captions">{visibleText.map(row=><p key={row.cue.id} data-kind={row.kind}>{voices[row.kind]}：{row.text}</p>)}</div></div><p>{position.toFixed(3)} / {total.toFixed(3)}s · {span?'镜头 '+span.shot.id:'目标终点或空范围'}</p><input aria-label="动态分镜预览位置" type="range" min={0} max={Math.round(total*1000)} step={1} value={Math.round(position*1000)} disabled={!active||blocked||preparing||rendering||!total} onChange={event=>{stop();setPosition(Number(event.currentTarget.value)/1000);}}/>
      <button type="button" disabled={!active||blocked||audio.busy||takePlaying||!linked||!total||playing||preparing||rendering||!!planError} onClick={()=>{void play();}}>播放已读素材动态分镜</button><button type="button" disabled={!playing&&!preparing} onClick={stop}>暂停预览</button><button type="button" disabled={!active||blocked||playing||preparing||rendering||!linked} onClick={()=>{try{setPosition(Math.max(0,Math.min(total,toSeconds(shotAssemblyTime(point)))));}catch{setError('原声明位置超出预览数值范围。');}}}>定位到画面声明位置</button>
      <p>离线草稿混音输出48kHz／双声道 PCM16 WAV；最多8,388,608个输出帧（约174秒），末尾向上到输出采样帧。未铺入声音清单及削波样本数保留，不作为交付母带。</p><button type="button" disabled={!active||blocked||audio.busy||takePlaying||!linked||!total||!prepared.good.length||playing||preparing||rendering||!!planError} onClick={()=>{void renderMix();}}>从已读原声音生成草稿混音</button>{rendering&&<button type="button" onClick={()=>{renderToken.current?.abort.abort();}}>取消本次草稿结果</button>}{mix?.key===epochKey&&<><button type="button" disabled={!active||blocked||rendering} onClick={()=>downloadMix(false)}>下载本次草稿 WAV</button><button type="button" disabled={!active||blocked||rendering} onClick={()=>downloadMix(true)}>下载本次来源／遗漏／削波记录</button><details><summary>本次草稿混音完整记录</summary><pre>{JSON.stringify(mix.receipt,null,2)}</pre></details></>}
      <details open={prepared.omitted.length>0}><summary>完整未铺声音清单（{prepared.omitted.length}）</summary><ul>{prepared.omitted.map(row=><li key={row.cueId}>{row.cueId} · {row.reason}</li>)}</ul></details>{preparing&&<p role="status">正在解码已读取原 WAV…</p>}{rendering&&<p role="status">正在离线渲染已读声音；取消后会丢弃结果，浏览器内部渲染结束前不启动另一份。</p>}{(error||planError)&&<p role="alert">{error||planError}</p>}
    </section><TakeVideoMedia client={props.client} identity={props.identity} reader={props.reader} picture={picture} point={point} generation={props.generation} active={active} blocked={blocked||audio.busy||playing||preparing||rendering} onPlaying={setTakePlaying} onPlayStart={audio.pause} onObservations={setVideoEntries}/><EpisodeReviewHandoff reader={props.reader} picture={picture} sound={source} active={active} blocked={blocked||audio.busy||playing||preparing||rendering||takePlaying} generation={props.generation} linked={linked}/></>;
}
