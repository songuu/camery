import {useId,useRef,useState} from 'react';
import type {OutlineOutput} from '@camery/script/outline/contracts';
import {outlineOpeningNames,outlineCliffhangerNames} from './outline-hook-presentation.js';
import './outline-emotion-curve.css';

interface Props{output:OutlineOutput;variant:'candidate'|'reviewed'|'draft';lowEmotionBelow:number;interactive:boolean}
const labels={candidate:'原候选',reviewed:'已存人改结果',draft:'当前未保存编辑稿'} as const;
const LEFT=38,TOP=18,WIDTH=660,HEIGHT=180;
function valid(value:number){return Number.isFinite(value)&&value>=0&&value<=10;}
function y(value:number){return TOP+(10-value)/10*HEIGHT;}
/** Invalid local inputs break the line rather than being rounded, clamped or plotted as zero. */
function geometry(episodes:OutlineOutput['episodes']){
  const points=episodes.map((episode,index)=>({index,x:LEFT+(episodes.length<2?WIDTH/2:index/(episodes.length-1)*WIDTH),y:valid(episode.emotionIntensity)?y(episode.emotionIntensity):null}));
  const paths:string[]=[],part:string[]=[];
  for(const point of points){if(point.y===null){if(part.length)paths.push(part.join(' '));part.length=0;}else part.push(`${part.length===0?'M':'L'}${point.x},${point.y}`);}
  if(part.length)paths.push(part.join(' '));return {points,paths};
}
export function OutlineEmotionCurvePane(props:Props){
  const scope=useRef({output:props.output,variant:props.variant,key:0});
  if(scope.current.output!==props.output||scope.current.variant!==props.variant)scope.current={output:props.output,variant:props.variant,key:scope.current.key+1};
  return <CurveSession key={scope.current.key} {...props}/>;
}
function CurveSession({output,variant,lowEmotionBelow,interactive}:Props){
  const [selected,setSelected]=useState<number|null>(null),[page,setPage]=useState(0),[raw,setRaw]=useState(false),title=useId(),description=useId();
  const latest=useRef({output,interactive});latest.current={output,interactive};
  const {points,paths}=geometry(output.episodes),invalid=points.filter(point=>point.y===null),pages=Math.max(1,Math.ceil(output.episodes.length/20)),position=Math.min(page,pages-1),start=position*20,episode=selected===null?null:output.episodes[selected]??null,step=Math.max(1,Math.ceil(points.length/10));
  function choose(index:number){if(!latest.current.interactive||latest.current.output!==output||!output.episodes[index])return;setSelected(index);setPage(Math.floor(index/20));}
  return <section className="outline-emotion-curve" aria-label="五件套分集情绪曲线"><header><div><p>OUTLINE / SEASON EMOTION</p><h3>这一季，情绪如何起伏。</h3></div><span>{labels[variant]}</span></header>
    <p>按本份正文的原分集数组顺序绘制，纵轴为原情绪强度 0–10。它是创作规划值，未测量观众反应；钩子、卡点和付费点同样沿原声明。</p>
    <div className="outline-emotion-chart"><svg viewBox="0 0 728 240" role="group" aria-labelledby={title} aria-describedby={description}><title id={title}>{`${labels[variant]}的分集情绪规划`}</title><desc id={description}>横轴是原数组位置，不按声明集号排序。圆点支持点击或按回车／空格查看原分集，金色外环表示原付费卡点计划；下方表格提供相同阅读入口。</desc>
      {[0,2,4,6,8,10].map(value=><g key={value}><line className="outline-emotion-grid" x1={LEFT} x2={LEFT+WIDTH} y1={y(value)} y2={y(value)}/><text className="outline-emotion-axis" x={LEFT-10} y={y(value)+4} textAnchor="end">{value}</text></g>)}
      {valid(lowEmotionBelow)&&<line className="outline-emotion-threshold" x1={LEFT} x2={LEFT+WIDTH} y1={y(lowEmotionBelow)} y2={y(lowEmotionBelow)}/>}<line className="outline-emotion-axis-line" x1={LEFT} x2={LEFT+WIDTH} y1={TOP+HEIGHT} y2={TOP+HEIGHT}/>
      {paths.map((path,index)=><path key={index} className="outline-emotion-path" d={path}/>)}
      {points.map(point=>{const item=output.episodes[point.index]!;return <g key={point.index}>{(point.index%step===0||point.index===points.length-1)&&<text className="outline-emotion-axis" x={point.x} y={TOP+HEIGHT+23} textAnchor="middle">#{point.index+1}</text>}{point.y!==null&&<>{item.paidBreakpoint&&<circle className="outline-emotion-paid" cx={point.x} cy={point.y} r={8}/> }<circle role="button" tabIndex={interactive?0:-1} aria-disabled={!interactive} aria-pressed={selected===point.index} aria-label={`查看原位置 ${point.index+1}，声明第 ${item.number} 集，情绪 ${item.emotionIntensity}${item.paidBreakpoint?'，付费卡点计划':''}`} className={`outline-emotion-point${selected===point.index?' is-selected':''}`} cx={point.x} cy={point.y} r={selected===point.index?5:3.5} onClick={()=>choose(point.index)} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();choose(point.index);}}}><title>{`${item.title} · 原强度 ${item.emotionIntensity}`}</title></circle></>}</g>;})}
    </svg></div>
    <div className="outline-emotion-legend"><span>横轴 # 为原数组位置</span><span>金色外环 · 原付费卡点计划</span><span>虚线 · 原简报低情绪参考值 {String(lowEmotionBelow)}</span></div>
    {invalid.length>0&&<p className="outline-emotion-warning">原位置 {invalid.map(point=>`#${point.index+1}`).join('、')} 的强度不是 0–10 内的有限数值，图中留空并断开曲线；表格保留原值，没有改成 0。</p>}{output.episodes.length===0&&<p>当前正文没有分集条目，未绘制替代曲线。</p>}
    <p>参考线只显示原简报参数，规则问题、抽离判断和豁免仍在原审阅区处理；看图或选择分集不会改稿、重算报告或保存人审。</p>
    {episode&&selected!==null&&<section className="outline-emotion-selected"><header><h4>原位置 #{selected+1} · 声明第 {episode.number} 集 · {episode.title||'（原标题为空）'}</h4><button type="button" disabled={!interactive} onClick={()=>{setSelected(null);setRaw(false);}}>关闭分集阅读</button></header><dl><div><dt>原情绪强度 / 付费卡点计划</dt><dd>{String(episode.emotionIntensity)} / {episode.paidBreakpoint?'是':'否'}</dd></div><div><dt>原分集梗概</dt><dd>{episode.synopsis}</dd></div><div><dt>原开场钩子 · {outlineOpeningNames[episode.openingHook.type]??episode.openingHook.type}</dt><dd>{episode.openingHook.text}</dd><dd>节拍 {episode.openingHook.beatId} · 预计 {episode.openingHook.estimatedSecond} 秒（非实测）</dd></div><div><dt>原赌注</dt><dd>{episode.stakes.text}</dd><dd>节拍 {episode.stakes.beatId} · 预计 {episode.stakes.estimatedSecond} 秒（非实测）</dd></div><div><dt>原集末卡点 · {outlineCliffhangerNames[episode.cliffhanger.type]??episode.cliffhanger.type}</dt><dd>{episode.cliffhanger.text}</dd><dd>节拍 {episode.cliffhanger.beatId}</dd></div></dl><details onToggle={event=>setRaw(event.currentTarget.open)}><summary>完整分集字段快照（非有限数值会标注）</summary>{raw&&<pre>{JSON.stringify(episode,(_key:string,value:unknown)=>typeof value==='number'&&!Number.isFinite(value)?`[非 JSON 数值：${String(value)}]`:value,2)}</pre>}</details></section>}
    <div className="outline-emotion-table"><table><caption>原情绪与卡点声明 · 每页 20 集</caption><thead><tr><th scope="col">原位置</th><th scope="col">声明集号／标题</th><th scope="col">原强度</th><th scope="col">原卡点类型</th><th scope="col">付费点计划</th><th scope="col">原分集</th></tr></thead><tbody>{output.episodes.slice(start,start+20).map((item,offset)=>{const index=start+offset;return <tr key={index} className={selected===index?'is-selected':undefined}><td>#{index+1}</td><td>{item.number} · {item.title||'（原标题为空）'}</td><td>{String(item.emotionIntensity)}{!valid(item.emotionIntensity)&&'（图中未绘制）'}</td><td>{outlineCliffhangerNames[item.cliffhanger.type]??item.cliffhanger.type}</td><td>{item.paidBreakpoint?'是':'否'}</td><td><button type="button" disabled={!interactive} aria-pressed={selected===index} onClick={()=>choose(index)}>查看声明</button></td></tr>;})}</tbody></table></div>
    <nav aria-label="情绪曲线原分集表分页"><button type="button" disabled={!interactive||position===0} onClick={()=>setPage(position-1)}>上一页分集</button><span>{position+1} / {pages}</span><button type="button" disabled={!interactive||position+1>=pages} onClick={()=>setPage(position+1)}>下一页分集</button></nav>
  </section>;
}
