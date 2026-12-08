import {useMemo,useRef,useState} from 'react';
import type {GenreId,OutlineOutput} from '@camery/script/outline/contracts';
import {indexOutlineAblationReading,type OutlineAblationBeat,type OutlineAblationEpisodeUse} from './outline-ablation-reading.js';
import './outline-ablation-evidence.css';
import {OutlineReadingPage as Page} from './OutlineReadingPage.js';

interface Props{output:OutlineOutput;variant:'candidate'|'reviewed'|'draft';genreNames:Readonly<Record<GenreId,string>>;interactive:boolean}
const variants={candidate:'原候选',reviewed:'已存人改结果',draft:'当前未保存编辑稿'} as const;
function BeatReading({row,uses,interactive}:{row:OutlineAblationBeat;uses:readonly OutlineAblationEpisodeUse[];interactive:boolean}){
  const [open,setOpen]=useState(false);
  return <details onToggle={event=>setOpen(event.currentTarget.open)}><summary>完整原节拍与实际分集引用 · {uses.length} 处</summary>{open&&<><p>原 beats 位置 #{row.index+1} · 节拍声明所属集号 {row.beat.episodeNumber} · 声明集内顺序 {row.beat.order}。</p><dl>{([['原目标',row.beat.goal],['原冲突',row.beat.conflict],['原转折',row.beat.turn],['原后果',row.beat.consequence]] as const).map(([label,text])=><div key={label}><dt>{label}</dt><dd>{text}</dd></div>)}</dl><p>原人物 ID：{JSON.stringify(row.beat.characterIds)}；来源性质 {row.beat.origin.kind}；原来源引用 ID：{JSON.stringify(row.beat.origin.sourceRefIds)}。</p>
    {uses.length===0?<p>当前 episodes 没有列出指向此 ID 的节拍／钩子／赌注／卡点引用；未按节拍自报集号补造引用。</p>:<Page items={uses} label="分集引用" interactive={interactive}>{use=><><p>原分集位置 #{use.episodeIndex+1} · 声明第 {use.episode.number} 集 · {use.episode.title||'（原标题为空）'} · {{beat:'分集节拍',opening:'开场钩子',stakes:'赌注',cliffhanger:'集末卡点'}[use.role]}</p><code>{use.path}</code></>}</Page>}
  </>}</details>;
}
function AffectedBeat({id,index,beats,uses,interactive}:{id:string;index:number;beats:readonly OutlineAblationBeat[];uses:readonly OutlineAblationEpisodeUse[];interactive:boolean}){
  const [ambiguous,setAmbiguous]=useState(false);
  return <><p>原影响引用 #{index+1} · <code>{id}</code></p>{beats.length===0?<p className="outline-ablation-note">当前正文没有该原 ID 对应的节拍，原引用保留；没有用相似目标替代。</p>:beats.length>1?<><p className="outline-ablation-note">当前 beats 有 {beats.length} 项使用同一原 ID，未猜定某一拍或据此归到某一集。</p><details onToggle={event=>setAmbiguous(event.currentTarget.open)}><summary>同 ID 的全部原节拍位置</summary>{ambiguous&&<Page items={beats} label="同 ID 节拍" interactive={interactive}>{row=><p>原 beats 位置 #{row.index+1} · 声明第 {row.beat.episodeNumber} 集／第 {row.beat.order} 拍 · {row.beat.goal}</p>}</Page>}</details></>:<BeatReading row={beats[0]!} uses={uses} interactive={interactive}/>}</>;
}
export function OutlineAblationEvidencePane(props:Props){
  const [open,setOpen]=useState(false),scope=useRef({output:props.output,variant:props.variant,key:0});
  if(scope.current.output!==props.output||scope.current.variant!==props.variant)scope.current={output:props.output,variant:props.variant,key:scope.current.key+1};
  return <details className="outline-ablation-evidence" onToggle={event=>setOpen(event.currentTarget.open)}><summary>题材抽离声明：沿原节拍看影响 · {variants[props.variant]}</summary>{open&&<Reading key={scope.current.key} {...props}/>}</details>;
}
function Reading({output,variant,genreNames,interactive}:Props){
  const index=useMemo(()=>indexOutlineAblationReading(output),[output]);
  return <section><header><p>OUTLINE / ABLATION NOTES</p><h3>辅助题材，参与了哪些原节拍。</h3></header><p>{variants[variant]} · 原主题材 {genreNames[output.recipe.mainGenre]}；原辅助题材 {output.recipe.auxiliaryGenres.map(id=>genreNames[id]).join('、')||'无声明'}。</p><div className="outline-ablation-prose">{output.recipe.collision}</div>
    <p>下列 removalEffect、mainlineSurvives 和理由都是这份正文里的抽离推演声明，未实际删除节拍或重新生成一版剧本。人工抽离判断、豁免及理由仍在原审阅表单中独立填写。</p>
    {output.recipe.ablations.length===0?<p>当前正文没有抽离声明，不据此认定辅助题材没有影响；可回配方编辑补充，原人工判断流程保持。</p>:output.recipe.ablations.map((record,recordIndex)=><section className="outline-ablation-record" key={recordIndex}><h4>原抽离声明 #{recordIndex+1} · {genreNames[record.genre]}</h4><dl><div><dt>原声明的抽离影响</dt><dd>{record.removalEffect}</dd></div><div><dt>正文的主线存续声明</dt><dd>{record.mainlineSurvives?'原稿声明主线仍成立':'原稿声明主线不再成立'}（独立抽离判断与豁免见原人审区）</dd></div><div><dt>原声明理由</dt><dd>{record.reason}</dd></div></dl><p>原 affectedBeatIds 共 {record.affectedBeatIds.length} 处，按原引用顺序保留重复项。原节拍自报的集号与分集实际引用分别展示，不混作一个归属证明。</p>
      {record.affectedBeatIds.length===0?<p>此条尚未列出影响节拍，未补造一个目标。</p>:<Page items={record.affectedBeatIds} label="影响节拍" interactive={interactive}>{(id,at)=><AffectedBeat id={id} index={at} beats={index.beats.get(id)??[]} uses={index.episodes.get(id)??[]} interactive={interactive}/>}</Page>}
    </section>)}
    <p>本面板只阅读当前完整正文及其直接引用。条目数量和分集引用不等于题材有效、主线成立或规则通过；阅读不会修改原稿、保存人审或采用。</p>
  </section>;
}
