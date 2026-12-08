import {useMemo,useState} from 'react';
import type {StoryboardWorkbench} from '@camery/ir/storyboard-workbench';
import {storyboardPin,type StoryboardViewRow} from './projection.js';
import type {StoryboardSelection} from './selection.js';
import {linkedStoryboardTargets,STORYBOARD_VIEW_PAGE_SIZE} from './view-navigation.js';

interface Props{projection:StoryboardWorkbench;rows:StoryboardViewRow[];selection:StoryboardSelection;selected:ReadonlySet<string>;page:number;canSelect:boolean;onPage:(page:number)=>void;onShot:(row:StoryboardViewRow)=>void}
const LIST_SIZE=20;
/** Page navigation preserves the original beat/line selection; only the separate explicit shot action replaces it. */
export function StoryboardLinkedShots({projection,rows,selection,selected,page,canSelect,onPage,onShot}:Props){
  const targets=useMemo(()=>linkedStoryboardTargets(rows,selected),[rows,selected]),selectionKey=JSON.stringify(selection);
  const [stored,setPage]=useState<{projection:StoryboardWorkbench|null;rows:StoryboardViewRow[]|null;selection:string;page:number}>({projection:null,rows:null,selection:'',page:0});
  const last=Math.max(0,Math.ceil(targets.length/LIST_SIZE)-1),at=stored.projection===projection&&stored.rows===rows&&stored.selection===selectionKey?Math.min(stored.page,last):0;
  const source=selection.line?projection.lines.find(row=>storyboardPin(row)===storyboardPin(selection.line!)):selection.beat?projection.beats.find(row=>storyboardPin(row)===storyboardPin(selection.beat!)):null;
  const currentPage=Math.min(page,Math.max(0,Math.ceil(rows.length/STORYBOARD_VIEW_PAGE_SIZE)-1)),pages=useMemo(()=>[...new Set(targets.map(target=>target.page))],[targets]),earlier=pages.filter(value=>value<currentPage).at(-1),later=pages.find(value=>value>currentPage);
  function listPage(value:number){setPage({projection,rows,selection:selectionKey,page:value});}
  if(!selection.beat&&!selection.line)return null;
  return <section className="storyboard-shell__linked-shots" aria-label="剧本选择关联镜头"><h4>{selection.line?'所选台词':'所选节拍'}关联哪些镜头</h4>
    {source&&<p className="storyboard-shell__source-text">{storyboardPin(source)} · {'text'in source?source.text:source.summary}</p>}
    <p>当前字段范围内关联 {targets.length} 镜，分布在 {pages.length} 个视图页。定位页保留原节拍／台词选择，分镜板、镜头表和时间线继续共用这份关联。</p>
    {selection.line&&source&&'only_rendition_ids'in source&&source.only_rendition_ids!==null&&!source.only_rendition_ids.includes(projection.rhythm.source.rendition.id)&&<p>这句台词未声明用于当前视频表现版本，因此没有关联镜头。</p>}
    <div className="storyboard-shell__actions"><button type="button" disabled={earlier===undefined} onClick={()=>{if(earlier!==undefined)onPage(earlier);}}>上一处关联页</button><span>视图当前第 {currentPage+1} 页 · 本页关联 {targets.filter(target=>target.page===currentPage).length} 镜</span><button type="button" disabled={later===undefined} onClick={()=>{if(later!==undefined)onPage(later);}}>下一处关联页</button></div>
    <ol start={at*LIST_SIZE+1}>{targets.slice(at*LIST_SIZE,(at+1)*LIST_SIZE).map(({row,page:targetPage})=><li key={storyboardPin(row.ref)}><strong>{row.shot.display_no??'镜头 '+(row.span.order+1)} · {row.shot.visual_purpose}</strong><small>{row.scene.title} · {storyboardPin(row.ref)} · 视图第 {targetPage+1} 页{row.draft?' · 本地修改，未采用':''}</small><div className="storyboard-shell__actions"><button type="button" aria-pressed={targetPage===currentPage} onClick={()=>onPage(targetPage)}>定位此关联页（保留剧本选择）</button><button type="button" disabled={!canSelect} onClick={()=>onShot(row)}>改为选择此镜并查看详情</button></div></li>)}</ol>
    {!targets.length&&<p>当前字段范围没有关联镜头，没有自动扩大范围或挑选其他镜头。</p>}
    {last>0&&<nav aria-label="关联镜头清单分页"><button type="button" disabled={at===0} onClick={()=>listPage(at-1)}>上一页关联清单</button><span>{at+1}/{last+1}</span><button type="button" disabled={at===last} onClick={()=>listPage(at+1)}>下一页关联清单</button></nav>}
    <p>这里只读取当前完整投影及本地镜头呈现顺序；分页和选择不改写镜头、台词、布局坐标或服务器草稿正文。</p>
  </section>;
}
