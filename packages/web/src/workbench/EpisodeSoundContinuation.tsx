import {useEffect,useMemo,useRef,useState} from 'react';
import type {EpisodeSoundSource} from '@camery/ir/episode-sound';
import {soundContinuationMatchesEpisode} from '@camery/ir/episode-sound-continuation';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import type {WorkbenchDraftOwnerSchema} from '@camery/ir/workbench-author-types';
import type {z} from 'zod';
import {ApiError,type ApiClient,type Identity} from '../api.js';
import {createSoundContinuationRecord,readSoundContinuationRecord,exportSoundContinuationRecord,type SoundContinuationRecord} from './episode-sound-continuation-data.js';

interface Props{client:ApiClient|null;identity:Identity|null;reader:z.infer<typeof WorkbenchDraftOwnerSchema>|null;source:EpisodeSoundSource;cueId:string;generation:number;active:boolean;blocked:boolean}
const issues={missing_cue:'引用的 cue 缺失',cycle:'续接链循环',wrong_kind:'cue 类型不同',wrong_rendition:'视频版本不同',episode_unavailable:'所属集声明缺失',not_earlier_episode:'没有指向更早的集',track_unavailable:'音轨缺失',track_kind_mismatch:'音轨角色不匹配',track_rendition_mismatch:'音轨版本不匹配'};
const stops={root:'已到无前序引用的链首',missing_cue:'停止于缺失 cue',cycle:'停止于循环引用'};
const comparison={same_actual_audio_declarations:'同一组实际音频素材声明',different_actual_audio_declarations:'实际音频素材声明不同',incomplete_audio_declarations:'有计划、缺失或非就绪来源，不能完整比较'};
function message(error:unknown){return ({CONFLICT:'正式来源已经变化；先明确处理工作台基线，再读取续接来源。',NOT_FOUND:'当前 cue 已不在服务器正式来源内。',FORBIDDEN:'当前读取者没有读取权限；原记录保留。',INPUT_LIMIT:'完整续接链超过128条 cue 或来源／报告预算；未返回截断链。',BAD_RESPONSE:'续接来源、原 cue 或确定性派生记录不匹配；原记录保留。',INVALID_REQUEST:'续接文件或读取者范围不匹配。'} as Record<string,string>)[error instanceof ApiError?error.code:'']??'本次续接来源读取未完成；原记录保留。';}

/** Selected ancestry is independent from the episode artifact and never changes its original unverified continuation status. */
export function EpisodeSoundContinuation(props:Props){
  const {client,identity,reader,source,cueId,generation,active,blocked}=props,key=JSON.stringify([reader,source.digest,cueId,generation,active]);
  const epochRef=useRef({key,client,identity,value:0});if(epochRef.current.key!==key||epochRef.current.client!==client||epochRef.current.identity!==identity)epochRef.current={key,client,identity,value:epochRef.current.value+1};const epoch=epochRef.current.value;
  const live=useRef({props,epoch});live.current={props,epoch};
  const mounted=useRef(false),operation=useRef<{epoch:number;abort:AbortController}|null>(null);
  const [held,setHeld]=useState<{epoch:number;record:SoundContinuationRecord;origin:'server'|'file'}|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[page,setPage]=useState(0);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;operation.current?.abort.abort();operation.current=null;};},[]);
  useEffect(()=>{operation.current?.abort.abort();operation.current=null;setHeld(null);setBusy(false);setError('');setPage(0);},[epoch]);
  useEffect(()=>{if(blocked){operation.current?.abort.abort();operation.current=null;setBusy(false);}},[blocked]);
  const cue=source.cues.find(row=>row.id===cueId),disabled=!active||blocked||busy||!reader;
  function current(token:NonNullable<typeof operation.current>){return mounted.current&&operation.current===token&&!token.abort.signal.aborted&&live.current.epoch===token.epoch&&live.current.props.active&&!live.current.props.blocked;}
  async function obtain(file?:File){const now=live.current.props,selected=now.source.cues.find(row=>row.id===now.cueId);if(!now.active||now.blocked||!now.reader||!selected||operation.current||!file&&(!now.client||!now.identity))return;
    const token={epoch:live.current.epoch,abort:new AbortController()};operation.current=token;setBusy(true);setError('');
    try{const query={...now.source.query,cue:{id:selected.id,version:selected.version}},record=file?await readSoundContinuationRecord(file):await createSoundContinuationRecord(await now.client!.readSoundContinuation(now.reader.projectId,query,now.identity!,token.abort.signal));
      if(!jsonEqual(record.source.ownerScope,now.reader)||!file&&(!soundContinuationMatchesEpisode(record.source,now.source)||!jsonEqual(record.source.query,query)))throw new ApiError('BAD_RESPONSE');
      if(current(token)){setHeld({epoch:token.epoch,record,origin:file?'file':'server'});setPage(0);}
    }catch(problem){if(current(token))setError(message(problem));}finally{if(operation.current===token){operation.current=null;if(mounted.current)setBusy(false);}}
  }
  const shown=held?.epoch===epoch?held:null,record=shown?.record,s=record?.source,r=record?.report;
  const linked=useMemo(()=>!!s&&s.query.cue.id===cueId&&soundContinuationMatchesEpisode(s,source),[s,source,cueId]);
  const episodes=useMemo(()=>new Map(s?.episodes.map(row=>[row.id,row.value])??[]),[s]),cues=useMemo(()=>new Map(s?.cues.map(row=>[row.id,row])??[]),[s]),edges=useMemo(()=>new Map(r?.edges.map(row=>[row.from.id,row])??[]),[r]);
  const at=Math.min(page,Math.max(0,Math.ceil((r?.nodes.length??0)/20)-1));
  if(!cue)return null;
  return <section className="sound-continuation" aria-label="所选声音cue续接来源"><h4>声音续接来源 · {cue.id} v{cue.version}</h4><p>按本包原引用逐级查看前序 cue。各集保持自己的锚点；相同素材声明或混音参数均不证明可播放或无缝。</p>
    <div className="episode-sound-controls"><button type="button" disabled={disabled||!client||!identity} onClick={()=>{void obtain();}}>读取当前 cue 的完整续接来源</button><label>读取历史续接记录<input type="file" accept=".json,application/json" disabled={disabled} onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void obtain(file);}}/></label></div>
    {record&&s&&r&&shown&&<><p>{shown.origin==='server'?'服务器明确读取':'历史文件，仅本地阅读'} · 快照／写版本 {s.source.snapshotRevision}/{s.source.writeVersion} · {linked?'与当前所选原 cue 完全同源':'与当前所选原 cue 不同源，独立阅读'}。本次读取后的服务器最新状态未知。</p><p>完整链 {r.nodes.length} 条 cue，续接边 {r.edges.length} 条 · {stops[r.stop.kind]}{r.stop.requested?'：'+r.stop.requested:''}。本记录不解析跨集绝对时间、不读取媒体字节。</p>
      <div className="episode-sound-table"><table><caption>从所选 cue 向前追溯 · {at*20+1}–{Math.min((at+1)*20,r.nodes.length)} / {r.nodes.length}</caption><thead><tr><th>原集／cue／轨道</th><th>来源声明</th><th>前序引用与差异</th><th>原声明</th></tr></thead><tbody>{r.nodes.slice(at*20,(at+1)*20).map(node=>{const c=cues.get(node.cue.id)!,episode=episodes.get(c.episode_id),edge=edges.get(c.id);return <tr key={c.id}><td>{episode?.title??'所属集缺失'}<p>{c.episode_id}{episode?' v'+episode.version:''}</p><p>{c.kind} · {c.id} v{c.version}</p><p>音轨 {c.track_id}{node.track?' v'+node.track.version:'（缺失）'}</p>{node.issues.map(code=><p key={code}>{issues[code]}</p>)}</td><td>实际／ready 音频引用 {node.actualReadyAudioReferences}<p>计划 {node.plannedReferences} / 非就绪或缺失音频 {node.unavailableAudioReferences}</p><p>缺失引用正文 {node.missingReferences}</p>{c.asset_ref_ids.length===0&&<p>未声明声音素材引用</p>}</td><td>{edge?<><p>请求 {edge.requested}</p><p>{edge.previous?'原 cue v'+edge.previous.version:'没有读取到 cue 正文'}</p>{edge.issues.map(code=><p key={code}>{issues[code]}</p>)}<p>{comparison[edge.assetComparison]}</p><p>共享实际音频素材 {edge.sharedActualAudioAssets.length} 项；混音 {edge.mixChanged===null?'未知':edge.mixChanged?'发生变化':'参数相同'}</p>{edge.sharedActualAudioAssets.length>0&&<details><summary>共享原素材版本</summary><ul>{edge.sharedActualAudioAssets.map(asset=><li key={asset.id}>{asset.id} v{asset.version}</li>)}</ul></details>}</>:<p>此 cue 没有前序引用</p>}</td><td><details><summary>原 cue 与完整引用正文</summary><pre>{JSON.stringify({cue:c,track:s.tracks.find(row=>row.id===c.track_id),references:c.asset_ref_ids.map(id=>{const reference=s.references.find(row=>row.id===id);return {id,reference:reference?.value??null,asset:reference?.value?s.assets.find(row=>row.id===reference.value!.asset_id)?.value??null:null};})},null,2)}</pre></details></td></tr>;})}</tbody></table></div>
      <nav aria-label="声音续接链分页"><button type="button" disabled={disabled||at===0} onClick={()=>setPage(at-1)}>上一页续接</button><button type="button" disabled={disabled||(at+1)*20>=r.nodes.length} onClick={()=>setPage(at+1)}>下一页续接</button></nav><button type="button" disabled={disabled} onClick={()=>{try{exportSoundContinuationRecord(record);}catch(problem){setError(message(problem));}}}>导出完整续接来源与差异记录</button><button type="button" disabled={disabled} onClick={()=>setHeld(null)}>移出本地续接记录</button><details><summary>完整续接派生报告</summary><pre>{JSON.stringify(r,null,2)}</pre></details>
    </>}{busy&&<p role="status">正在读取本包完整前序链…</p>}{error&&<p role="alert">{error}</p>}
  </section>;
}
