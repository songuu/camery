import {useEffect,useMemo,useRef,useState} from 'react';
import type {StoryboardWorkbench} from '@camery/ir/storyboard-workbench';
import {shotAssemblyTime,type ShotAssemblyTime} from '@camery/ir/shot-assembly';
import {compare,toSeconds} from '@camery/timeline';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import type {WorkbenchDraftOwnerSchema} from '@camery/ir/workbench-author-types';
import type {z} from 'zod';
import {ApiError,type ApiClient,type Identity} from '../api.js';
import {createEpisodeSoundRecord,readEpisodeSoundRecord,exportEpisodeSoundRecord,episodeSoundPictureMatches,type EpisodeSoundRecord} from './episode-sound-data.js';
import {EpisodeSoundContinuation} from './EpisodeSoundContinuation.js';
import {EpisodeSoundProduction} from './EpisodeSoundProduction.js';
import type {AdoptedFrameImages} from './AdoptedFrameMedia.js';
import './episode-sound.css';

interface Props{client:ApiClient|null;identity:Identity|null;reader:z.infer<typeof WorkbenchDraftOwnerSchema>|null;picture:StoryboardWorkbench;frames:AdoptedFrameImages;point:ShotAssemblyTime;generation:number;active:boolean;blocked:boolean}
const PAGE=40;
const voices={on_screen:'当面对白',inner_monologue:'内心独白',off_screen:'画外音',narration:'旁白'};
const roles={dialogue:'对白',narration:'旁白',music:'音乐',ambience:'环境',sfx:'音效'};
const timings={excluded_rendition:'本视频版本排除',untimed:'尚无 cue，未定时',unresolved:'cue 锚点尚未解析',cue_interval_issues:'cue 区间有诊断项',cue_intervals_only:'仅 cue 整句区间'};
const states={resolved:'区间已推算',unresolved:'区间未解析',has_issues:'区间有诊断项'};
const continuations={none:'无跨集续接声明',outside_scope_reference_not_read:'引用范围外 cue；前集来源尚未读取，不能确认存在或连续',invalid_in_scope_reference:'续接错误地指向本范围对象，不能作为早集 cue'};
function time(value:ShotAssemblyTime){try{return toSeconds(shotAssemblyTime(value)).toFixed(3)+'s';}catch{return value.numerator+'/'+value.denominator+'s';}}
function message(error:unknown){const code=error instanceof ApiError?error.code:'';return ({CONFLICT:'服务器来源已变化；请先处理工作台基线，再明确读取同源声音声明。',FORBIDDEN:'当前读取者没有读取权限；原本地记录保留。',INPUT_LIMIT:'完整声音来源或报告超过预算；没有截断成部分集。',BAD_RESPONSE:'声音来源、摘要或派生报告不一致；原记录保留。',INVALID_REQUEST:'本地声音文件格式或读取者范围不匹配。'} as Record<string,string>)[code]??'本次声音声明读取未完成；原记录保留。';}

/** Explicit declaration reads only. A local artifact never grants media access or adopts sound. */
export function EpisodeSound(props:Props){
  const {client,identity,reader,picture,frames,point,generation,active,blocked}=props,key=JSON.stringify([reader,picture.digest,generation,active]);
  const live=useRef(props);live.current=props;
  const mounted=useRef(false),operation=useRef<{key:string;client:ApiClient|null;identity:Identity|null;abort:AbortController}|null>(null);
  const [held,setHeld]=useState<{key:string;record:EpisodeSoundRecord;origin:'server'|'file'}|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[page,setPage]=useState(0),[linePage,setLinePage]=useState(0),[trackId,setTrackId]=useState('');
  const [selectedCue,setSelectedCue]=useState<{digest:string;id:string}|null>(null);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;operation.current?.abort.abort();operation.current=null;};},[]);
  useEffect(()=>{operation.current?.abort.abort();operation.current=null;setBusy(false);setHeld(null);setError('');setPage(0);setLinePage(0);setTrackId('');},[key,client,identity]);
  useEffect(()=>{if(blocked){operation.current?.abort.abort();operation.current=null;setBusy(false);}},[blocked]);
  function current(token:NonNullable<typeof operation.current>){const now=live.current;return mounted.current&&operation.current===token&&!token.abort.signal.aborted&&now.active&&!now.blocked&&now.client===token.client&&now.identity===token.identity&&JSON.stringify([now.reader,now.picture.digest,now.generation,now.active])===token.key;}
  async function obtain(file?:File){
    const now=live.current;if(!now.active||now.blocked||!now.reader||operation.current||!file&&(!now.client||!now.identity))return;
    const token={key,client:now.client,identity:now.identity,abort:new AbortController()};operation.current=token;setBusy(true);setError('');
    try{
      const q={...now.picture.rhythm.query,expectedPackageDigest:now.picture.rhythm.source.packageDigest};
      const record=file?await readEpisodeSoundRecord(file):await createEpisodeSoundRecord(await now.client!.readEpisodeSound(now.reader.projectId,q,now.identity!,token.abort.signal));
      if(!jsonEqual(record.source.ownerScope,now.reader)||!file&&!episodeSoundPictureMatches(record.source,now.picture))throw new ApiError('BAD_RESPONSE');
      if(current(token)){setHeld({key:token.key,record,origin:file?'file':'server'});setPage(0);setLinePage(0);setTrackId('');}
    }catch(problem){if(current(token))setError(message(problem));}finally{if(operation.current===token){operation.current=null;if(mounted.current)setBusy(false);}}
  }
  const shown=held?.key===key?held:null,record=shown?.record,s=record?.source,r=record?.report,disabled=!active||blocked||busy||!reader;
  const linked=useMemo(()=>!!record&&episodeSoundPictureMatches(record.source,picture)&&(record.report.total===null||jsonEqual(record.report.total,picture.rhythm.total)),[record,picture]);
  const lines=useMemo(()=>new Map(s?.lines.map(row=>[row.id,row])??[]),[s]),speakers=useMemo(()=>new Map(s?.speakers.map(row=>[row.id,row.name])??[]),[s]),cueBodies=useMemo(()=>new Map(s?.cues.map(row=>[row.id,row])??[]),[s]);
  const cues=r?.cues.filter(row=>!trackId||row.track.id===trackId)??[],at=Math.min(page,Math.max(0,Math.ceil(cues.length/PAGE)-1)),lineAt=Math.min(linePage,Math.max(0,Math.ceil((r?.subtitles.length??0)/PAGE)-1));
  const activeCues=useMemo(()=>{if(!r||!linked)return [];const p=shotAssemblyTime(point);return r.cues.filter(c=>c.intervalState==='resolved'&&c.interval&&compare(shotAssemblyTime(c.interval.start),p)<=0&&compare(p,shotAssemblyTime(c.interval.end))<0);},[r,linked,point]);
  return <section className="episode-sound" aria-label="整集声音与分类字幕声明"><header><span>SOUND / SUBTITLE DECLARATIONS</span><h3>声音与四类台词放回整集坐标</h3><p>明确读取同一正式包的完整音轨、cue、台词和引用声明。只推算已有锚点，不生成配音、不播放音频，也不按字数补造字幕时间。</p></header>
    <div className="episode-sound-controls"><button type="button" disabled={disabled||!client||!identity} onClick={()=>{void obtain();}}>读取与此装配同源的完整声音声明</button><label>读取历史声音记录<input type="file" accept=".json,application/json" disabled={disabled} onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void obtain(file);}}/></label></div>
    {record&&s&&r&&shown&&<><p>{s.episode.title} / {s.rendition.label} · 原快照／写版本 {s.source.snapshotRevision}/{s.source.writeVersion} · {shown.origin==='server'?'服务器明确读取':'历史文件，仅本地阅读'} · {r.timing==='planned'?'计划口径':'声明实测优先、缺少时回用计划'}</p><p>{linked?'与所持画面装配的公共声明完全匹配，使用同一整集时间坐标。':'与所持画面装配不同源；独立保留原声音记录，不叠加当前位置。'} 读取后不保证仍为服务器最新包。媒体字节、声音连续性和逐字同步尚未读取。</p>
      <div className="episode-sound-metrics"><p>完整音轨 <strong>{s.tracks.length}</strong></p><p>完整 cue <strong>{r.cues.length}</strong></p><p>完整台词 <strong>{r.subtitles.length}</strong></p><p>未定时台词 <strong>{r.subtitles.filter(row=>row.timing==='untimed').length}</strong></p><p>未解析 cue <strong>{r.cues.filter(row=>!row.interval).length}</strong></p><p>时间诊断 <strong>{r.issues.length}</strong></p></div>
      <p>本份声音时间线目标 {r.total?time(r.total):'尚未解析'}；实际音频时长和可见说话者未核实。分类来自锁定／未锁定台词原声明，不自动将反应镜头判为当面说话。</p>
      {linked&&<details open><summary>画面声明位置 {time(point)} · 可解析且无自身诊断的活动 cue {activeCues.length} 条</summary>{activeCues.length===0?<p>这个位置没有可叠加的已解析 cue；不代表实际静音。</p>:<ul>{activeCues.map(c=>{const line=c.line?lines.get(c.line.id):null;return <li key={c.cue.id}>{roles[c.kind]} · {c.cue.id}{line?' · '+voices[line.kind]+' · '+(speakers.get(line.speaker_id)??line.speaker_id)+'：'+line.text:''}</li>;})}</ul>}</details>}
      <details><summary>完整音轨与重叠策略（{s.tracks.length}）</summary><ul>{s.tracks.map(track=><li key={track.id}>{roles[track.role]} · {track.id} v{track.version} · {track.allow_overlap?'声明允许重叠':'声明禁止重叠'}</li>)}</ul></details>
      <label>cue 清单轨道<select value={trackId} disabled={disabled} onChange={event=>{setTrackId(event.currentTarget.value);setPage(0);}}><option value="">所有轨道</option>{s.tracks.map(track=><option value={track.id} key={track.id}>{roles[track.role]} / {track.id}</option>)}</select></label>
      <div className="episode-sound-table"><table><caption>cue 声明 · {cues.length?at*PAGE+1:0}–{Math.min((at+1)*PAGE,cues.length)} / {cues.length}；分页不改变完整报告</caption><thead><tr><th>cue／轨道</th><th>整集区间</th><th>来源与连续声明</th><th>原锚点与混音</th></tr></thead><tbody>{cues.slice(at*PAGE,(at+1)*PAGE).map(c=><tr key={c.cue.id}><td>{roles[c.kind]}<p>{c.cue.id} v{c.cue.version}</p><p>轨道 {c.track.id}</p></td><td>{c.interval?time(c.interval.start)+' – '+time(c.interval.end):'未解析'}<p>{states[c.intervalState]}</p>{c.interval&&<p>原时长 {time(c.interval.duration)}</p>}</td><td>实际引用／ready 音频声明 {c.actualReadyAudioReferences}<p>计划引用 {c.plannedReferences} / 非就绪音频 {c.unavailableAudioReferences}</p>{!cueBodies.get(c.cue.id)?.asset_ref_ids.length&&<p>没有声音素材引用</p>}<p>{continuations[c.continuation]}</p><button type="button" disabled={disabled} onClick={()=>setSelectedCue({digest:s.digest,id:c.cue.id})}>查看此 cue 的续接来源</button></td><td><details><summary>原声明（未读取媒体）</summary><pre>{JSON.stringify(cueBodies.get(c.cue.id),null,2)}</pre></details></td></tr>)}</tbody></table></div>
      <nav aria-label="声音 cue 分页"><button type="button" disabled={disabled||at===0} onClick={()=>setPage(at-1)}>上一页 cue</button><button type="button" disabled={disabled||(at+1)*PAGE>=cues.length} onClick={()=>setPage(at+1)}>下一页 cue</button></nav>
      {selectedCue?.digest===s.digest&&<EpisodeSoundContinuation client={client} identity={identity} reader={reader} source={s} cueId={selectedCue.id} generation={generation} active={active} blocked={disabled}/>}
      <div className="episode-sound-table"><table><caption>四类台词 · {r.subtitles.length?lineAt*PAGE+1:0}–{Math.min((lineAt+1)*PAGE,r.subtitles.length)} / {r.subtitles.length}</caption><thead><tr><th>声音语义／说话者</th><th>原台词</th><th>字幕时间依据</th></tr></thead><tbody>{r.subtitles.slice(lineAt*PAGE,(lineAt+1)*PAGE).map(row=>{const line=lines.get(row.line.id)!;return <tr key={row.line.id}><td>{voices[row.kind]}<p>{speakers.get(line.speaker_id)??line.speaker_id}</p><p>{line.locked?'原台词已锁定':'原台词未锁定'}</p></td><td>{line.text}<p>{line.id} v{line.version}</p><p>表达：{line.delivery}</p></td><td>{timings[row.timing]}<p>{row.cues.map(c=>c.id).join('、')||'没有关联 cue'}</p></td></tr>;})}</tbody></table></div>
      <nav aria-label="分类台词分页"><button type="button" disabled={disabled||lineAt===0} onClick={()=>setLinePage(lineAt-1)}>上一页台词</button><button type="button" disabled={disabled||(lineAt+1)*PAGE>=r.subtitles.length} onClick={()=>setLinePage(lineAt+1)}>下一页台词</button></nav>
      <p>整句 cue 区间不等于逐字字幕对齐。音乐／环境／音效与台词各保留原轨道；重叠策略、混音参数及前集续接均为声明。</p><details open={r.issues.length>0}><summary>完整时间诊断（{r.issues.length}）</summary><ul>{r.issues.map((issue,index)=><li key={index}>{issue.code} · {issue.where} · {issue.message}</li>)}</ul></details>
      <button type="button" disabled={disabled} onClick={()=>{try{exportEpisodeSoundRecord(record);}catch(problem){setError(message(problem));}}}>导出完整声音来源与分类记录</button><button type="button" disabled={disabled} onClick={()=>setHeld(null)}>移出本地声音记录</button><details><summary>完整声音派生报告</summary><pre>{JSON.stringify(r,null,2)}</pre></details>
      <EpisodeSoundProduction client={client} identity={identity} reader={reader} source={s} picture={picture} frames={frames} point={point} generation={generation} active={active} blocked={disabled}/>
    </>}{busy&&<p role="status">正在读取完整声音声明并计算整集时间…</p>}{error&&<p role="alert">{error}</p>}
  </section>;
}
