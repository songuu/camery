import {useMemo,useRef,useState} from 'react';
import type {OutlineOutput} from '@camery/script/outline/contracts';
import {OutlineReadingPage as Page} from './OutlineReadingPage.js';
import {indexOutlineSeasonReading,outlineSeasonEpisodeNumber,type OutlineSeasonIndex,type OutlineSeasonUnit,type OutlineSeasonEpisode,type OutlineSeasonBeat} from './outline-season-reading.js';
import './outline-season-engine.css';

interface Props{output:OutlineOutput;variant:'candidate'|'reviewed'|'draft';interactive:boolean}
const variants={candidate:'原候选',reviewed:'已存人改结果',draft:'当前未保存编辑稿'} as const;
function EpisodeReference({number,rows,interactive}:{number:number;rows:readonly OutlineSeasonEpisode[];interactive:boolean}){
  return <><p>原分集引用：{String(number)}</p>{!outlineSeasonEpisodeNumber(number)?<p className="outline-season-note">原值不是 1–100 内的整数集号，保原值，没有换算或连接一个目标。</p>:rows.length===0?<p className="outline-season-note">当前 episodes 没有这个声明集号，未按数组位置替代。</p>:rows.length>1?<><p className="outline-season-note">有 {rows.length} 个原分集声明了同一集号，没有猜其中一个。</p><Page items={rows} label="同集号位置" interactive={interactive}>{row=><p>原 episodes 位置 #{row.index+1} · {row.episode.title||'（原标题为空）'}</p>}</Page></>:<><p>实际原 episodes 位置 #{rows[0]!.index+1} · {rows[0]!.episode.title||'（原标题为空）'}</p><div className="outline-season-prose">{rows[0]!.episode.synopsis}</div></>}</>;
}
function BeatReference({id,rows,interactive}:{id:string;rows:readonly OutlineSeasonBeat[];interactive:boolean}){
  return <><p>原节拍引用：<code>{id||'（原 ID 为空）'}</code></p>{rows.length===0?<p className="outline-season-note">当前 beats 没有该原 ID，未按相似内容替代。</p>:rows.length>1?<><p className="outline-season-note">有 {rows.length} 个原节拍使用该 ID，未猜一个目标。</p><Page items={rows} label="同 ID 节拍位置" interactive={interactive}>{row=><p>原 beats 位置 #{row.index+1} · 声明第 {row.beat.episodeNumber} 集／第 {row.beat.order} 拍 · {row.beat.goal}</p>}</Page></>:<><p>实际原 beats 位置 #{rows[0]!.index+1} · 节拍自报第 {rows[0]!.beat.episodeNumber} 集／第 {rows[0]!.beat.order} 拍。</p><dl>{([['目标',rows[0]!.beat.goal],['冲突',rows[0]!.beat.conflict],['转折',rows[0]!.beat.turn],['后果',rows[0]!.beat.consequence]] as const).map(([label,text])=><div key={label}><dt>原{label}</dt><dd>{text}</dd></div>)}</dl></>}</>;
}
function UnitReading({row,index,interactive}:{row:OutlineSeasonUnit;index:OutlineSeasonIndex;interactive:boolean}){
  const [episodes,setEpisodes]=useState(false),[beats,setBeats]=useState(false),unit=row.unit,uses=index.engineUses.get(unit.id)??[],duplicates=index.units.get(unit.id)?.length??0;
  return <section className="outline-season-unit"><h4>原 PlotUnit 位置 #{row.index+1} · <code>{unit.id||'（原 ID 为空）'}</code></h4><p>季引擎对这个 ID 的原引用位置：{uses.length?uses.map(at=>`#${at+1}`).join('、'):'当前未声明引用'}。</p>{duplicates>1&&<p className="outline-season-note">该 ID 在原单元数组有 {duplicates} 项，按 ID 的引擎引用不能唯一归到本项。</p>}
    <dl>{([['压力',unit.pressure],['升级',unit.escalation],['反转',unit.reversal],['释放',unit.release],['下一危机',unit.nextCrisis]] as const).map(([label,text])=><div key={label}><dt>原{label}</dt><dd>{text}</dd></div>)}</dl>
    <details onToggle={event=>setEpisodes(event.currentTarget.open)}><summary>原分集引用 · {unit.episodeNumbers.length} 处</summary>{episodes&&(unit.episodeNumbers.length===0?<p>当前单元尚未列出分集引用。</p>:<Page items={unit.episodeNumbers} label="单元分集引用" interactive={interactive}>{(number,at)=><><code>/plotUnits/{row.index}/episodeNumbers/{at}</code><EpisodeReference number={number} rows={outlineSeasonEpisodeNumber(number)?index.episodes.get(number)??[]:[]} interactive={interactive}/></>}</Page>)}</details>
    <details onToggle={event=>setBeats(event.currentTarget.open)}><summary>原节拍引用 · {unit.beatIds.length} 处</summary>{beats&&(unit.beatIds.length===0?<p>当前单元尚未列出节拍引用。</p>:<Page items={unit.beatIds} label="单元节拍引用" interactive={interactive}>{(id,at)=><><code>/plotUnits/{row.index}/beatIds/{at}</code><BeatReference id={id} rows={id===''?[]:index.beats.get(id)??[]} interactive={interactive}/></>}</Page>)}</details>
  </section>;
}
function EngineReference({id,position,index,interactive}:{id:string;position:number;index:OutlineSeasonIndex;interactive:boolean}){
  const rows=id===''?[]:index.units.get(id)??[];
  return <><p>原季引擎引用 #{position+1} · <code>{id||'（原 ID 为空）'}</code></p><code>/seasonEngine/plotUnitIds/{position}</code>{rows.length===0?<p className="outline-season-note">当前 PlotUnit 数组没有这个原 ID，未补上其它版本或相似单元。</p>:rows.length>1?<><p className="outline-season-note">这个 ID 对应 {rows.length} 个原单元位置。可在“全部原单元”按实际位置阅读，不猜引擎所指。</p><p>原位置：{rows.map(row=>`#${row.index+1}`).join('、')}</p></>:<UnitReading row={rows[0]!} index={index} interactive={interactive}/>}</>;
}
export function OutlineSeasonEnginePane(props:Props){
  const [open,setOpen]=useState(false),scope=useRef({output:props.output,variant:props.variant,key:0});
  if(scope.current.output!==props.output||scope.current.variant!==props.variant)scope.current={output:props.output,variant:props.variant,key:scope.current.key+1};
  return <details className="outline-season-engine" onToggle={event=>setOpen(event.currentTarget.open)}><summary>季引擎与 PlotUnit：沿原引用读这一季 · {variants[props.variant]}</summary>{open&&<Reading key={scope.current.key} {...props}/>}</details>;
}
function Reading({output,variant,interactive}:Props){
  const [mode,setMode]=useState<'engine'|'all'>('engine'),index=useMemo(()=>indexOutlineSeasonReading(output),[output]),engine=output.seasonEngine,all=output.plotUnits.map((unit,position)=>({index:position,unit}));
  return <section><header><p>OUTLINE / SEASON ENGINE</p><h3>从全季的问题，到每次转折。</h3></header><p>{variants[variant]} · 以下是当前正文的季引擎与单元规划，没有按位置补齐叙事关系或时间区间。</p><dl>{([['全季核心问题',engine.centralQuestion],['主角目标',engine.protagonistGoal],['对抗力量',engine.opposition],['可重复压力',engine.repeatablePressure],['升级方式',engine.escalation],['终局状态',engine.endState]] as const).map(([label,text])=><div key={label}><dt>原{label}</dt><dd>{text}</dd></div>)}</dl><p>原角色引用 ID：{JSON.stringify(engine.characterIds)}</p>
    <div className="outline-season-modes"><button type="button" disabled={!interactive} aria-pressed={mode==='engine'} onClick={()=>setMode('engine')}>沿引擎原引用顺序 · {engine.plotUnitIds.length} 处</button><button type="button" disabled={!interactive} aria-pressed={mode==='all'} onClick={()=>setMode('all')}>全部原单元位置 · {all.length} 项</button></div>
    {mode==='engine'?(engine.plotUnitIds.length===0?<p>当前季引擎尚未列出单元引用，可切换“全部原单元”阅读，不自动采用数组顺序。</p>:<Page key="engine" items={engine.plotUnitIds} label="引擎单元引用" interactive={interactive}>{(id,at)=><EngineReference id={id} position={at} index={index} interactive={interactive}/>}</Page>):(all.length===0?<p>当前正文没有 PlotUnit 条目。</p>:<Page key="all" items={all} label="全部原单元" interactive={interactive}>{row=><UnitReading row={row} index={index} interactive={interactive}/>}</Page>)}
    <p>所有原引用保留顺序和重复位置。单元分集号逐个精确对应，不将首尾集号之间的其它集算入；节拍自报集号也不补作单元分集引用。原规则、人审与正式采用仍按原流程处理。</p>
  </section>;
}
