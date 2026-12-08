import {useState,type ReactNode} from 'react';
import type {ScreenplayDraft} from '@camery/script/screenplay/contracts';
import {readScreenplayLocalEvidence,mergeScreenplayEvidenceRanges,type ScreenplayEvidenceSource,type ScreenplayLocalEvidence} from './screenplay-local-evidence.js';
import './screenplay-evidence-binding.css';

interface Props{sources:readonly ScreenplayEvidenceSource[];evidence:ScreenplayDraft['continuity'][number]['evidence'];disabled:boolean;onOpen:(source:ScreenplayEvidenceSource)=>void}
function MarkedText({view}:{view:ScreenplayLocalEvidence}){
  if(!view.source)return null;
  const parts:ReactNode[]=[],text=view.source.text;let cursor=0;
  for(const range of mergeScreenplayEvidenceRanges(view.ranges)){parts.push(text.slice(cursor,range.start),<mark key={range.start}>{text.slice(range.start,range.end)}</mark>);cursor=range.end;}
  parts.push(text.slice(cursor));return <pre>{parts}</pre>;
}
export function ScreenplayEvidenceBindingPane({sources,evidence,disabled,onOpen}:Props){
  const [open,setOpen]=useState(false),view=readScreenplayLocalEvidence(sources,evidence);
  return <section className="screenplay-evidence-binding" aria-label="声明已绑定证据的当前原文"><header><h4>回看这条引用的当前原文</h4><span>仅当前本地草稿</span></header>
    {view.sourceStatus==='missing'&&<p className="screenplay-evidence-binding-note">当前整稿中没有原 ID {evidence.event.id||'（尚未填写）'} 对应的节拍或台词，原声明与片段仍保留。可在下方明确选择实际事件，不按相同原文替换。</p>}
    {view.sourceStatus==='ambiguous'&&<p className="screenplay-evidence-binding-note">当前整稿有多个事件使用原 ID {evidence.event.id}，没有猜选其中一个。请先在整稿中明确修正局部 ID。</p>}
    {view.source&&<><p>{view.source.label} · 当前实际类型 <code>{view.source.kind}</code> · 原 ID <code>{view.source.id}</code>。</p>{!view.kindMatches&&<p className="screenplay-evidence-binding-note">声明填写的类型是 {evidence.event.kind}，当前同 ID 事件的类型不同；读取原文不会自动改写此引用。</p>}
      {view.quoteStatus==='not_ready'?<p>原片段尚未符合证据输入要求，当前原文仍可完整阅读；请在下方手动选择实际片段。</p>:view.quoteStatus==='missing'?<p className="screenplay-evidence-binding-note">当前实际原文不再包含原引用片段。原片段没有清空，也没有被相近文字替换。</p>:<p>原片段在当前原文中共出现 {view.occurrences} 处{view.occurrences>1?'，包含重叠命中；没有自动指定某一次出现的位置。':'。'}这些位置仅用于本地阅读，不增补声明未记录的 offset 或原生事件版本。</p>}
      <details onToggle={event=>setOpen(event.currentTarget.open)}><summary>完整当前原文及片段位置</summary>{open&&<MarkedText view={view}/>}</details>{view.occurrences>100&&<p>最多为前 100 个匹配范围着色，重叠范围合并显示；完整原文保持，命中数没有截短。</p>}
      <button type="button" disabled={disabled} onClick={()=>{if(!disabled&&view.source)onOpen(view.source);}}>带入下方完整原文选择器（不修改声明）</button>
    </>}
    <p>这里只对照本稿的原 ID、类型和逐字片段。四账规则、实际前账及人工审阅继续由原流程处理；回看不保存、采用或自动修复。</p>
  </section>;
}
