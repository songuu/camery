import {useMemo,useState,type ReactNode} from 'react';
import {isPlannedShotTake} from '@camery/ir/shot-take';
import type {ModelShootabilityIssue,ModelShootabilityReport,ModeCapabilitySnapshot} from '@camery/ir/model-shootability';
import {sourcePin} from './storyboard-editor-data.js';

export const capabilityNames:Record<keyof ModeCapabilitySnapshot['capabilities'],string>={durationSeconds:'时长范围',maxReferenceImages:'参考图上限',firstFrame:'首帧',lastFrame:'尾帧',nativeAudio:'原生声音',lipsync:'口型',aspectRatios:'画幅',resolutions:'尺寸',inputSlots:'输入槽',promptLimits:'提示词限制',maxConcurrency:'并发上限'};
const severityNames={block:'阻断',unknown:'未知',warn:'提醒'},objectNames={shots:'镜头',segments:'素材段',assets:'素材声明'},takeNames={candidate:'备选',adopted:'选用',rejected:'弃用'},roleNames={reference:'参考图',first_frame:'首帧',last_frame:'尾帧'};
const PAGE_SIZE=20;
const objectKey=(value:ModelShootabilityIssue['object'])=>JSON.stringify([value.collection,value.id,value.version]);
type Capability=NonNullable<ModelShootabilityIssue['capability']>;
type Filters={severity:'all'|ModelShootabilityIssue['severity'];capability:'all'|'none'|Capability;object:string};
const emptyFilters=():Filters=>({severity:'all',capability:'all',object:''});

function SourceScope({report}:{report:ModelShootabilityReport}){
  const [view,setView]=useState<{report:ModelShootabilityReport|null;shot:string;takes:number;lines:number;inputs:number}>({report:null,shot:'',takes:0,lines:0,inputs:0});
  const current=view.report===report?view:{report,shot:'',takes:0,lines:0,inputs:0},source=report.source;
  const selected=source.shots.find(row=>sourcePin(row)===current.shot),takes=selected?source.takes.filter(row=>row.shot_id===selected.id):[],lines=selected?source.lines.filter(row=>selected.beat_refs.includes(row.beat_id)&&(row.only_rendition_ids===null||row.only_rendition_ids.includes(selected.rendition_id))):[];
  const takeLast=Math.max(0,Math.ceil(takes.length/PAGE_SIZE)-1),lineLast=Math.max(0,Math.ceil(lines.length/PAGE_SIZE)-1),inputLast=Math.max(0,Math.ceil(source.inputAssets.length/PAGE_SIZE)-1),takePage=Math.min(current.takes,takeLast),linePage=Math.min(current.lines,lineLast),inputPage=Math.min(current.inputs,inputLast);
  function pager(kind:'takes'|'lines'|'inputs',page:number,last:number,label:string){return last>0?<nav aria-label={label}><button type="button" disabled={page===0} onClick={()=>setView({...current,[kind]:page-1})}>上一页</button><span>{page+1}/{last+1}</span><button type="button" disabled={page===last} onClick={()=>setView({...current,[kind]:page+1})}>下一页</button></nav>:null;}
  return <details className="model-assessment__scope"><summary>这份报告实际消费了哪些来源</summary>
    <p>固定快照／写版本 {source.snapshotRevision}/{source.writeVersion} · {source.shots.length} 个镜头、{source.takes.length} 项非弃用取用、{source.lines.length} 项台词声明、{source.inputAssets.length} 项有序输入。这里只展示报告来源范围，不是全项目风险清单。</p>
    <p>素材段关联：{({exact_take:'原镜头有此精确素材段版本的取用',unbound:'原镜头尚无此精确素材段版本的取用',no_segment:'本次未指定素材段'})[source.association]}。</p>
    {source.segment&&<p className="model-assessment__quote">素材段 {sourcePin(source.segment)} · {source.segment.purpose} · 总规划长度 {source.segment.planned_duration} 秒（包含头／尾余量 {source.segment.handles.head}／{source.segment.handles.tail} 秒）。不把最终镜头时长替代为一次生成长度。</p>}
    <label>查看报告内的镜头与其关联声明<select value={current.shot} onChange={event=>{const shot=event.target.value;if(!shot||source.shots.some(row=>sourcePin(row)===shot))setView({...current,shot,takes:0,lines:0});}}><option value="">明确选择镜头</option>{source.shots.map(row=><option key={row.id} value={sourcePin(row)}>{sourcePin(row)}{row.id===report.query.shot.id?' · 原评估镜头':' · 共享素材段镜头'} · {row.visual_purpose}</option>)}</select></label>
    {selected&&<section><h5>{sourcePin(selected)} · {selected.visual_purpose}</h5><p className="model-assessment__quote">{selected.action}</p><p>镜头规划长度 {selected.duration.planned} 秒 · 实测 {selected.duration.measured??'未声明'} · 运镜 {selected.camera.movement} · 制作档 {selected.production_tier??'未声明'}</p>
      <h5>本镜对报告素材段的取用 · {takes.length}</h5><ol start={takePage*PAGE_SIZE+1}>{takes.slice(takePage*PAGE_SIZE,(takePage+1)*PAGE_SIZE).map(row=><li key={row.id}>{takeNames[row.status]} · {sourcePin(row)} · 段 {sourcePin(row.segment_revision_id)}{isPlannedShotTake(row)?<p>无媒体规划 · 成片规划长度 {row.planned_duration} 秒</p>:<p>媒体 {sourcePin(row.media_asset_id)} · 源区间 {row.source_in} → {row.source_out} 秒</p>}<p>镜内落点 {row.timeline_offset} 秒 · 显式速度 {row.playback_rate.numerator}/{row.playback_rate.denominator} · {row.audio_policy}</p></li>)}</ol>{!takes.length&&<p>报告中未列出本镜对该段的取用。</p>}{pager('takes',takePage,takeLast,'报告内镜头取用分页')}
      <h5>本镜节拍对应、适用本表现版本的台词声明 · {lines.length}</h5><ol start={linePage*PAGE_SIZE+1}>{lines.slice(linePage*PAGE_SIZE,(linePage+1)*PAGE_SIZE).map(row=><li key={row.id}><p>{sourcePin(row)} · {row.kind} · 节拍 {row.beat_id}</p><pre>{JSON.stringify(row,null,2)}</pre></li>)}</ol>{!lines.length&&<p>报告中未列出适用本镜节拍与表现版本的台词声明。</p>}{pager('lines',linePage,lineLast,'报告内台词声明分页')}
      <details><summary>此镜完整原声明</summary><pre>{JSON.stringify(selected,null,2)}</pre></details>
    </section>}
    <h5>原顺序的明确图片输入 · {source.inputAssets.length}</h5><ol start={inputPage*PAGE_SIZE+1}>{source.inputAssets.slice(inputPage*PAGE_SIZE,(inputPage+1)*PAGE_SIZE).map((asset,offset)=>{const index=inputPage*PAGE_SIZE+offset,input=report.query.inputs[index]!;return <li key={index}><p>{roleNames[input.role]} · 槽位 {input.slot} · {sourcePin(asset)}</p><p>{asset.mediaType} / {asset.status} · {asset.currentVersion===null?'身份已退出当前目录':asset.currentVersion===asset.version?'当前声明版本':'保留旧版，当前声明为 v'+asset.currentVersion} · SHA {asset.sha256??'未声明'}</p></li>;})}</ol>{!source.inputAssets.length&&<p>本次没有明确图片输入，锚点连线与素材段接续来源没有被自动加入。</p>}{pager('inputs',inputPage,inputLast,'报告明确输入分页')}
    <p>所有内容均来自这份固定报告；图片和媒体未加载，不证明连接、文件或生成效果可用。弃用取用不进入这份来源，完整读集与全部台词仍保留在完整报告中。</p>
  </details>;
}

interface Props{report:ModelShootabilityReport;stale:boolean;canRevise:boolean;onRevision:(issue:ModelShootabilityIssue)=>void;modeEvidence:ReactNode}
export function ModelAssessmentReport({report,stale,canRevise,onRevision,modeEvidence}:Props){
  const [view,setView]=useState<{report:ModelShootabilityReport|null;filters:Filters;page:number;focused:string|null}>({report:null,filters:emptyFilters(),page:0,focused:null});
  // Bind browsing state to the complete immutable report, so a replacement cannot inherit old focus or pages.
  const current=view.report===report?view:{report,filters:emptyFilters(),page:0,focused:null},filters=current.filters;
  const full=useMemo(()=>JSON.stringify(report,null,2),[report]);
  const objects=useMemo(()=>[...new Map(report.issues.map(row=>[objectKey(row.object),row.object])).entries()],[report]);
  const capabilities=useMemo(()=>[...new Set(report.issues.map(row=>row.capability).filter((value):value is Capability=>value!==null))],[report]);
  const filtered=report.issues.filter(row=>(filters.severity==='all'||row.severity===filters.severity)&&(filters.capability==='all'||(filters.capability==='none'?row.capability===null:row.capability===filters.capability))&&(!filters.object||objectKey(row.object)===filters.object));
  const last=Math.max(0,Math.ceil(filtered.length/PAGE_SIZE)-1),at=Math.min(current.page,last),issue=report.issues.find(row=>row.id===current.focused);
  const source=issue?.object.collection==='shots'?report.source.shots.find(row=>sourcePin(row)===sourcePin(issue.object)):issue?.object.collection==='segments'?report.source.segment:issue?report.source.inputAssets.find(row=>sourcePin(row)===sourcePin(issue.object)):null;
  function filter(next:Filters){setView({report,filters:next,page:0,focused:null});}
  return <section className="model-assessment__report"><h4>{stale?'上一次条件的报告':'这份固定条件的报告'} · {({blocked:'有明确阻断',needs_review:'需要人工判断',no_known_blocker:'未发现已知阻断'})[report.verdict]}</h4>
    {stale&&<p role="status">参数或模式目录已改变。下列问题仍属于原报告，不代表当前表单已评估。</p>}
    <p>原镜头 {sourcePin(report.query.shot)} · 原快照／写版本 {report.source.snapshotRevision}/{report.source.writeVersion} · 模式 {report.mode.pin.id} / {report.mode.pin.version} · {report.query.layer==='video'?'视频':'关键帧'}</p>
    <p>未加载媒体、未评估生成质量；本报告只消费声明与规划，不代表出图或成片可用。</p>
    <details><summary>原评估条件与模式证据</summary><pre>{JSON.stringify(report.query,null,2)}</pre>{modeEvidence}</details><SourceScope report={report}/>
    <fieldset><legend>筛选这份报告的问题</legend><div className="model-assessment__grid"><label>严重程度<select value={filters.severity} onChange={event=>{const severity=event.target.value;if(severity==='all'||severity==='block'||severity==='unknown'||severity==='warn')filter({...filters,severity});}}><option value="all">全部严重程度</option>{Object.entries(severityNames).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label><label>能力项<select value={filters.capability} onChange={event=>{const value=event.target.value,capability=value==='all'||value==='none'?value:capabilities.find(row=>row===value);if(capability)filter({...filters,capability});}}><option value="all">全部能力与规划问题</option><option value="none">未绑定能力项的规划／文本问题</option>{capabilities.map(key=><option key={key} value={key}>{capabilityNames[key]}</option>)}</select></label><label>确切原对象<select value={filters.object} onChange={event=>{const object=event.target.value;if(!object||objects.some(([key])=>key===object))filter({...filters,object});}}><option value="">全部原对象</option>{objects.map(([key,row])=><option key={key} value={key}>{objectNames[row.collection]} · {sourcePin(row)}</option>)}</select></label></div><button type="button" onClick={()=>filter(emptyFilters())}>显示报告全部问题</button></fieldset>
    <p>整份报告：阻断 {report.issues.filter(row=>row.severity==='block').length}、未知 {report.issues.filter(row=>row.severity==='unknown').length}、提醒 {report.issues.filter(row=>row.severity==='warn').length}；当前筛选显示 {filtered.length} / {report.issues.length} 项。筛选不改变报告结论或完整导出。</p>
    {report.issues.length===0&&<p>没有命中当前规则的已知问题，仍需人工审阅和实际生成评估。</p>}{report.issues.length>0&&!filtered.length&&<p>当前筛选没有问题，其他问题仍保留在这份报告中。</p>}
    <ol start={at*PAGE_SIZE+1}>{filtered.slice(at*PAGE_SIZE,(at+1)*PAGE_SIZE).map(row=><li key={row.id}><strong>{severityNames[row.severity]} · {row.problem}</strong><p>观众影响：{row.audienceImpact}</p><p>建议：{row.suggestion}</p><small>{objectNames[row.object.collection]} · {sourcePin(row.object)} · {row.path}{row.capability?' · '+capabilityNames[row.capability]:''}</small>{row.quote&&<blockquote>{row.quote.text}</blockquote>}<div className="model-assessment__actions"><button type="button" onClick={()=>setView({...current,focused:row.id})}>定位本报告原始来源</button>{row.object.collection==='segments'&&<button type="button" disabled={!canRevise} onClick={()=>onRevision(row)}>交给正式素材段编辑</button>}</div></li>)}</ol>
    {last>0&&<nav aria-label="评估问题分页"><button type="button" disabled={at===0} onClick={()=>setView({...current,page:at-1})}>上一页问题</button><span>{at+1}/{last+1} · 当前筛选 {filtered.length} 项</span><button type="button" disabled={at===last} onClick={()=>setView({...current,page:at+1})}>下一页问题</button></nav>}
    {issue&&source&&<aside><h5>报告原始来源 · {sourcePin(issue.object)}</h5>{issue.quote&&'action' in source&&<p className="model-assessment__quote">{source.action.slice(0,issue.quote.start)}<mark>{source.action.slice(issue.quote.start,issue.quote.end)}</mark>{source.action.slice(issue.quote.end)}</p>}<pre>{JSON.stringify(source,null,2)}</pre><button type="button" onClick={()=>setView({...current,focused:null})}>收起来源定位</button><p>镜头动作或素材问题先定位到原文；素材段修订在现有编辑器中明确准备候选。</p></aside>}
    <details><summary>完整原报告、全部问题与来源声明</summary><pre>{full}</pre></details>
  </section>;
}
