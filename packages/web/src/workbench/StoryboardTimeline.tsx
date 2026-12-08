import {useMemo,useState} from 'react';
import {rational,toSeconds} from '@camery/timeline';
import type {RhythmSpan} from '@camery/ir/rhythm-strip';
import type {StoryboardWorkbench} from '@camery/ir/storyboard-workbench';
import {rhythmExactTime,rhythmPixelAt,rhythmPixelLength,rhythmViewport,type RhythmViewport} from '../rhythm-strip-navigation.js';
import {storyboardPin,type StoryboardViewRow} from './projection.js';
import {StoryboardFrameImages,type AdoptedFrameImages} from './AdoptedFrameMedia.js';

interface Props{projection:StoryboardWorkbench;rows:StoryboardViewRow[];slice:StoryboardViewRow[];selected:ReadonlySet<string>;total:RhythmSpan['end'];sceneId?:string|undefined;frames?:AdoptedFrameImages;onShot:(row:StoryboardViewRow)=>void}
type Zoom='episode'|'range'|'page';
const seconds=(value:number)=>value.toLocaleString('zh-CN',{maximumFractionDigits:3})+' 秒';
export function StoryboardTimeline({projection,rows,slice,selected,total,sceneId,frames={},onShot}:Props){
  const [view,setView]=useState<{projection:StoryboardWorkbench|null;scene:string|undefined;zoom:Zoom}>({projection:null,scene:undefined,zoom:'episode'}),zoom=view.projection===projection&&view.scene===sceneId?view.zoom:'episode';
  const visible=zoom==='page'?slice:rows;
  const full=useMemo<RhythmViewport>(()=>{const end=rhythmExactTime(total);return {start:rational(0n),end,duration:end};},[total]);
  const viewport=zoom==='episode'?full:rhythmViewport(visible.map(row=>row.span));
  function change(next:Zoom){setView({projection,scene:sceneId,zoom:next});}
  return <figure className="storyboard-shell__timeline"><figcaption>{sceneId?'所选场次镜头／整集绝对时间':'完整镜头序列'} · 整集累计 {seconds(toSeconds(full.end))}。宽度只表示声明剪辑时长，素材段余量不计入镜长；缺镜场次与未落实媒体仍保留为缺口。</figcaption>
    <div className="storyboard-shell__actions"><button type="button" aria-pressed={zoom==='episode'} onClick={()=>change('episode')}>整集时间刻度</button><button type="button" aria-pressed={zoom==='range'} onClick={()=>change('range')}>聚焦当前字段范围</button><button type="button" aria-pressed={zoom==='page'} onClick={()=>change('page')}>聚焦当前页镜头</button></div>
    <p>本图 {visible.length} / 当前字段范围 {rows.length} 镜；图形范围不改变剧本选择、字段稿范围或完整投影。</p>
    <svg viewBox="0 0 1000 130" role="group" aria-label="同对象镜头时间线">{viewport&&viewport.duration.numerator>0n&&visible.map(row=>{const x=rhythmPixelAt(viewport,rhythmExactTime(row.span.start))!,width=rhythmPixelLength(viewport,rhythmExactTime(row.span.duration));return <g key={storyboardPin(row.ref)} role="button" tabIndex={0} aria-label={`${row.shot.display_no??'镜头 '+(row.span.order+1)}，${row.shot.visual_purpose}，${seconds(row.span.durationSecond)}`} onClick={()=>onShot(row)} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();onShot(row);}}}><title>{row.scene.title+' · '+row.shot.visual_purpose+' · '+storyboardPin(row.ref)}</title><rect x={x} y="25" width={width} height="60" fill={selected.has(row.ref.id)?'#355f50':row.span.basis==='measured'?'#73917a':'#b89760'} stroke="#faf5e9" strokeWidth="1"/></g>;})}{viewport&&<><text x="0" y="112">{seconds(toSeconds(viewport.start))}</text><text x="1000" y="112" textAnchor="end">{seconds(toSeconds(viewport.end))}</text></>}</svg>
    <div className="storyboard-timeline-frames" aria-label="当前时间范围已读取的正式关键帧">{visible.filter(row=>row.panels.some(panel=>!!frames[panel.id])).map(row=><article key={row.ref.id}><button type="button" aria-pressed={selected.has(row.ref.id)} onClick={()=>onShot(row)}>{row.shot.display_no??row.ref.id}<StoryboardFrameImages panels={row.panels} images={frames}/></button></article>)}</div>
    {!visible.length&&<p>当前图形范围没有镜头，不将空场次视为已完成的零秒成片。</p>}
    <p>绿色选中镜头与剧本联动。先按原有理数端点计算位置和宽度，再转为近似像素；局部图仍显示原集绝对位置，不截取素材或重建镜头时间。</p>
  </figure>;
}
