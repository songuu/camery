import {useEffect,useId,useRef,useState,type ReactNode} from 'react';
import type {FoundationOutput,EpisodeOutput} from '@camery/script/contracts';
import type {DevelopmentCapabilities,DevelopmentBriefView,DevelopmentBriefWrite,DevelopmentBriefList,DevelopmentRunList,DevelopmentRunView,DevelopmentStatus,DevelopmentFoundationConfirm,DevelopmentEpisodesConfirm,DevelopmentRedoOptions} from '@camery/script/http';
import {DevelopmentBriefWriteSchema} from '@camery/script/http';
import {developmentDraft,developmentDecision,inspectFoundationDraft,inspectEpisodeDraft,developmentRedoReason} from './development-review-state.js';
import './development-styles.css';
import {developmentStageDraftKey,type DevelopmentStageDraft,type DevelopmentReviewMode} from './development-stage-draft.js';
import {DevelopmentEpisodeMovePane} from './DevelopmentEpisodeMovePane.js';
import {reorderDevelopmentEpisodes} from './development-episode-order.js';
import {DevelopmentFieldComparePane} from './DevelopmentFieldComparePane.js';
import {DevelopmentDraftFilePane,type DevelopmentDraftRestoreBaseline} from './DevelopmentDraftFilePane.js';
import {developmentDraftFileMatch,type DevelopmentDraftFile,type DevelopmentDraftFileOwner} from './development-draft-file.js';
import {useDraftHistory} from './draft-history.js';
import './development-review-history.css';
type Stage='foundation'|'episodes';
interface DevelopmentEditDraft{foundation:FoundationOutput|null;episodes:EpisodeOutput|null;reason:string}
export type BriefFields=Pick<DevelopmentBriefWrite,'idea'|'episodeCount'|'targetSeconds'>;
type Confirm=DevelopmentFoundationConfirm|DevelopmentEpisodesConfirm;
export interface DevelopmentWorkbenchProps {
  active?:boolean|undefined;draftOwner?:DevelopmentDraftFileOwner|undefined;
  capabilities:DevelopmentCapabilities|null;briefs:DevelopmentBriefList|null;runs:DevelopmentRunList|null;savedBrief:DevelopmentBriefView|null;composeVersion:number;
  detail:DevelopmentRunView|null;status:DevelopmentStatus|null;canEdit:boolean;canReview:boolean;busy:string|null;error:string|null;message:string|null;adoption?:ReactNode;
  redoOptions:DevelopmentRedoOptions|null;pendingRedoStages:readonly Stage[];
  onSave:(fields:BriefFields)=>void;onStart:()=>void;onNew:()=>void;onOpenBrief:(id:string)=>void;onOpenRun:(id:string)=>void;onMoreBriefs:()=>void;onMoreRuns:()=>void;onRefresh:()=>void;
  onConfirm:(stage:Stage,decision:Confirm)=>void;onReject:(stage:Stage,reason:string)=>void;
  onRedo:(stage:Stage)=>void;
}
const stateNames:Record<DevelopmentStatus['state'],string>={queued:'已排队',running:'正在开发',waiting:'等待继续',reconciling:'等待结果对账',blocked:'执行已暂停',failed:'执行失败',cancelled:'已取消',awaiting_review:'等待你的审阅',reviewed:'审阅已保存',rejected:'已拒绝',stale:'创意已更新'};
function stateTone(state:DevelopmentStatus['state']):'danger'|'warn'|'ok'|'info'{
  if(['failed','blocked','cancelled','rejected'].includes(state))return 'danger';
  if(['awaiting_review','reconciling','stale'].includes(state))return 'warn';
  if(state==='reviewed')return 'ok';
  return 'info';
}
/** Strip decorative Markdown markers from a line so headings and sidebar previews stay clean and readable. */
function cleanMarkdownLine(raw:string):string{
  return raw
    .replace(/^\s*(?:#{1,6}\s+|>\s*|[-*+]\s+)/, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s*[-*_]{3,}\s*$/, '')
    .trim();
}
/** Extract a concise story title and readable summary from potentially long multi-paragraph brief text. */
export function summarizeBriefIdea(idea:string):{title:string;excerpt:string;isLong:boolean;charCount:number}{
  const trimmed=idea.trim();
  if(!trimmed)return {title:'查看已保存创意',excerpt:'',isLong:false,charCount:0};
  const lines=trimmed.split(/\r?\n/).map(cleanMarkdownLine).filter(Boolean);
  const first=lines[0]??cleanMarkdownLine(trimmed);
  const title=first.length>64?`${first.slice(0,64).trimEnd()}…`:first;
  const rest=lines.slice(1).join(' ');
  const rawExcerpt=rest|| (first.length>64?first.slice(64).trim():'');
  const excerpt=rawExcerpt.length>160?`${rawExcerpt.slice(0,160).trimEnd()}…`:rawExcerpt;
  return {title:title||'查看已保存创意',excerpt,isLong:trimmed.length>140||lines.length>2,charCount:trimmed.length};
}
function Field({label,value,onChange,max=1000,rows=3,disabled=false,showCount=false,placeholder}:{label:string;value:string;onChange:(value:string)=>void;max?:number;rows?:number;disabled?:boolean;showCount?:boolean;placeholder?:string}){
  const fieldId=useId();const labelId=`${fieldId}-label`;
  const nearLimit=showCount&&value.length>=Math.floor(max*0.9);
  // An initial textarea text node must not become part of its label when a saved draft remounts.
  return <label className="development-field" htmlFor={fieldId}><span id={labelId}>{label}</span><textarea id={fieldId} aria-labelledby={labelId} value={value} maxLength={max} rows={rows} placeholder={placeholder} onChange={event=>onChange(event.target.value)} disabled={disabled}/>{showCount&&<em className={`development-char-count${nearLimit?' near-limit':''}`}>{value.length.toLocaleString('zh-CN')} / {max.toLocaleString('zh-CN')} 字</em>}</label>;
}
interface DevelopmentPageFocus{sequence:number;index:number}
function pageSlots(current:number,total:number):readonly (number|'ellipsis')[]{
  if(total<=7)return Array.from({length:total},(_,i)=>i);
  const keep=new Set<number>([0,total-1,current-1,current,current+1].filter(n=>n>=0&&n<total));
  const sorted=[...keep].sort((a,b)=>a-b);
  const out:(number|'ellipsis')[]=[];
  for(const n of sorted){
    const prev=out.at(-1);
    if(typeof prev==='number'&&n-prev>1)out.push('ellipsis');
    out.push(n);
  }
  return out;
}
function PaginationBar({page,total,itemCount,itemUnit,label,onChange}:{page:number;total:number;itemCount:number;itemUnit:string;label:string;onChange:(next:number)=>void}){
  const slots=pageSlots(page,total);
  return <nav className="development-pagination" aria-label={`${label}分页`}>
    <span className="development-pagination-summary">第 {page+1} / {total} 页 · 共 {itemCount} {itemUnit}</span>
    <div className="development-pagination-controls">
      <button type="button" disabled={page===0} onClick={()=>onChange(page-1)}>上一页</button>
      <div className="development-page-numbers">{slots.map((slot,idx)=>slot==='ellipsis'
        ?<span key={`e-${idx}`} className="development-page-ellipsis" aria-hidden="true">…</span>
        :<button key={slot} type="button" className={slot===page?'is-current':undefined} aria-current={slot===page?'page':undefined} onClick={()=>onChange(slot)}>{slot+1}</button>)}</div>
      <button type="button" disabled={page===total-1} onClick={()=>onChange(page+1)}>下一页</button>
    </div>
  </nav>;
}
function Page<T>({items,children,label,focus=null,pageSize=5,itemUnit='项'}:{items:readonly T[];children:(item:T,index:number)=>ReactNode;label:string;focus?:DevelopmentPageFocus|null;pageSize?:number;itemUnit?:string}){
  const [requested,setPage]=useState<{page:number;focus:DevelopmentPageFocus|null}>({page:0,focus:null}),total=Math.max(1,Math.ceil(items.length/pageSize)),desired=focus!==null&&focus!==requested.focus?Math.floor(focus.index/pageSize):requested.page,page=Math.min(desired,total-1);
  useEffect(()=>{if(focus!==null)setPage({page:Math.floor(focus.index/pageSize),focus});},[focus,pageSize]);
  const go=(next:number)=>setPage({page:Math.max(0,Math.min(total-1,next)),focus});
  return <>
    {total>1&&<PaginationBar page={page} total={total} itemCount={items.length} itemUnit={itemUnit} label={label} onChange={go}/>}
    <div className="development-items">{items.slice(page*pageSize,page*pageSize+pageSize).map((item,index)=>children(item,page*pageSize+index))}</div>
    {total>1&&<PaginationBar page={page} total={total} itemCount={items.length} itemUnit={itemUnit} label={label} onChange={go}/>}
  </>;
}
function References({label,selected,options,onChange,disabled}:{label:string;selected:readonly string[];options:readonly {id:string;name:string}[];onChange:(ids:string[])=>void;disabled:boolean}){
  const [query,setQuery]=useState('');
  const [showAllSelected,setShowAllSelected]=useState(false);
  const missing=selected.filter(id=>!options.some(option=>option.id===id));
  const selectedOptions=options.filter(option=>selected.includes(option.id));
  const toggle=(id:string,checked:boolean)=>onChange(checked?[...selected,id]:selected.filter(value=>value!==id));
  const compact=options.length>8;
  const trimmed=query.trim().toLowerCase();
  const visibleOptions=trimmed?options.filter(option=>option.name.toLowerCase().includes(trimmed)):options;
  const displayedSelected=compact&&!showAllSelected&&selectedOptions.length>6?selectedOptions.slice(0,6):selectedOptions;
  const hiddenSelectedCount=selectedOptions.length-displayedSelected.length;
  return <fieldset className="development-references" disabled={disabled}>
    <legend>{label}（已选 {selected.length} / {options.length}）</legend>
    {compact?<>
      <div className="development-ref-selected">
        {displayedSelected.length>0
          ?displayedSelected.map(option=><span key={option.id} className="development-ref-tag"><span>{option.name}</span>{!disabled&&<button type="button" aria-label={`移除 ${option.name}`} onClick={()=>toggle(option.id,false)}>×</button>}</span>)
          :<small className="development-ref-empty">尚未关联任何条目，可展开下方列表选择。</small>}
        {hiddenSelectedCount>0&&<button type="button" className="development-ref-more" disabled={false} onClick={()=>setShowAllSelected(true)}>+ 其余 {hiddenSelectedCount} 项（展开）</button>}
        {showAllSelected&&selectedOptions.length>6&&<button type="button" className="development-ref-more" disabled={false} onClick={()=>setShowAllSelected(false)}>收起部分已选项</button>}
      </div>
      <details className="development-ref-drawer">
        <summary>展开管理全部 {options.length} 项（已选 {selected.length} 项）</summary>
        <div className="development-ref-drawer-body">
          <input className="development-ref-search" type="search" value={query} disabled={disabled} placeholder={`筛选${label}关键词…`} onChange={event=>setQuery(event.target.value)}/>
          <div className="development-ref-grid">
            {visibleOptions.map(option=>{const checked=selected.includes(option.id);return <label key={option.id} className={checked?'checked':undefined}><input type="checkbox" checked={checked} onChange={event=>toggle(option.id,event.target.checked)}/><span>{option.name}</span></label>;})}
            {!visibleOptions.length&&<small>没有匹配「{query}」的条目</small>}
          </div>
        </div>
      </details>
    </>:<div className="development-ref-grid">
      {options.map(option=>{const checked=selected.includes(option.id);return <label key={option.id} className={checked?'checked':undefined}><input type="checkbox" checked={checked} onChange={event=>toggle(option.id,event.target.checked)}/><span>{option.name}</span></label>;})}
      {!options.length&&<small>暂无可选条目</small>}
    </div>}
    {missing.map(id=><span className="development-missing" key={id}>已失效：{id} <button type="button" onClick={()=>onChange(selected.filter(value=>value!==id))}>移除引用</button></span>)}
  </fieldset>;
}
function FoundationDigestCard({output}:{output:FoundationOutput}){
  const roleLabel={protagonist:'主角',antagonist:'对抗者',supporting:'配角'} as const;
  return <section className="development-foundation-digest" aria-label="已审阅设定概览">
    <div className="development-foundation-digest-head">
      <div>
        <strong>{output.title||'未命名故事'}</strong>
        <span>{output.world.era}</span>
      </div>
      <div className="development-foundation-stats">
        <span>{output.characters.length} 位人物</span>
        <span>{output.relationships.length} 条关系</span>
        <span>{output.world.rules.length} 条规则</span>
        <span>{output.openQuestions.length} 个待解问题</span>
      </div>
    </div>
    <p className="development-foundation-premise"><strong>核心命题：</strong>{output.mainline.premise}</p>
    <p className="development-foundation-premise"><strong>中心冲突：</strong>{output.mainline.centralConflict}</p>
    <div className="development-foundation-chars">
      {output.characters.map((c,idx)=><span key={c.id} className="development-char-badge">{idx+1}. {c.name||'未命名'} <em>{roleLabel[c.function]}</em></span>)}
    </div>
  </section>;
}
const fresh=(prefix:string)=>`${prefix}-${crypto.randomUUID()}`;
const changed=<T,>(items:readonly T[],index:number,value:T)=>items.map((item,i)=>i===index?value:item);
function Section({title,children,action,id}:{title:string;children:ReactNode;action?:ReactNode;id?:string}){return <section className="development-section" id={id}><div className="development-section-heading"><h3>{title}</h3>{action}</div>{children}</section>;}
export function FoundationEditor({output,onChange,disabled}:{output:FoundationOutput;onChange:(next:FoundationOutput)=>void;disabled:boolean}){
  const characters=output.characters.map((c,index)=>({id:c.id,name:`人物 ${index+1} · ${c.name||'未命名人物'}（${{protagonist:'主角',antagonist:'对抗者',supporting:'配角'}[c.function]}）`}));const rules=output.world.rules.map((rule,index)=>({id:rule.id,name:`规则 ${index+1} · ${rule.text.slice(0,24)}`}));
  const add=(label:string,action:()=>void,full:boolean)=><button type="button" disabled={disabled||full} onClick={action}>{label}</button>;
  return <div className="development-output"><Field label="故事标题" value={output.title} max={120} rows={1} disabled={disabled} onChange={title=>onChange({...output,title})}/>
    <Section title="世界观"><Field label="时代" value={output.world.era} max={200} rows={1} disabled={disabled} onChange={era=>onChange({...output,world:{...output.world,era}})}/><Field label="世界与环境" value={output.world.setting} disabled={disabled} onChange={setting=>onChange({...output,world:{...output.world,setting}})}/></Section>
    <Section title="世界规则" action={add('添加规则',()=>onChange({...output,world:{...output.world,rules:[...output.world.rules,{id:fresh('rule'),text:''}]}}),output.world.rules.length>=32)}>
      <Page items={output.world.rules} label="世界规则">{(rule,index)=><article key={rule.id} className="development-row"><small>规则 {index+1} · {rule.id}</small><Field label={`规则 ${index+1} 内容`} value={rule.text} disabled={disabled} onChange={text=>onChange({...output,world:{...output.world,rules:changed(output.world.rules,index,{...rule,text})}})}/><button type="button" disabled={disabled} onClick={()=>onChange({...output,world:{...output.world,rules:output.world.rules.filter((_,i)=>i!==index)}})}>删除规则</button></article>}</Page>
    </Section>
    <Section title="人物与弧光" action={add('添加人物',()=>onChange({...output,characters:[...output.characters,{id:fresh('character'),name:'',function:'supporting',desire:'',obstacle:'',arc:''}]}),output.characters.length>=32)}>
      <Page items={output.characters} label="人物">{(character,index)=>{const update=(patch:Partial<typeof character>)=>onChange({...output,characters:changed(output.characters,index,{...character,...patch})});return <article key={character.id} className="development-row"><small>人物 {index+1} · {character.id}</small><div className="development-grid"><Field label={`人物 ${index+1} 姓名`} value={character.name} max={120} rows={1} disabled={disabled} onChange={name=>update({name})}/><label className="development-field"><div className="development-field-head"><span>人物功能</span></div><select disabled={disabled} value={character.function} onChange={event=>update({function:event.target.value as typeof character.function})}><option value="protagonist">主角</option><option value="antagonist">对抗者</option><option value="supporting">配角</option></select></label></div><Field label="人物欲望" value={character.desire} max={500} disabled={disabled} onChange={desire=>update({desire})}/><Field label="人物阻力" value={character.obstacle} max={500} disabled={disabled} onChange={obstacle=>update({obstacle})}/><Field label="人物弧光" value={character.arc} disabled={disabled} onChange={arc=>update({arc})}/><button type="button" disabled={disabled||output.characters.length===1} onClick={()=>onChange({...output,characters:output.characters.filter((_,i)=>i!==index)})}>删除人物</button></article>;}}</Page>
    </Section>
    <Section title="人物关系" action={add('添加关系',()=>onChange({...output,relationships:[...output.relationships,{id:fresh('relationship'),from:characters[0]?.id??'',to:characters[1]?.id??'',text:''}]}),output.relationships.length>=64)}>
      <Page items={output.relationships} label="人物关系">{(relationship,index)=>{const update=(patch:Partial<typeof relationship>)=>onChange({...output,relationships:changed(output.relationships,index,{...relationship,...patch})});return <article key={relationship.id} className="development-row"><small>关系 {index+1} · {relationship.id}</small><div className="development-grid">{(['from','to'] as const).map(side=><label key={side} className="development-field"><div className="development-field-head"><span>{side==='from'?'关系起点':'关系终点'}</span></div><select value={relationship[side]} disabled={disabled} onChange={event=>update({[side]:event.target.value})}>{!characters.some(c=>c.id===relationship[side])&&<option value={relationship[side]}>请选择仍存在的人物</option>}{characters.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>)}</div><Field label="关系描述" value={relationship.text} max={500} disabled={disabled} onChange={text=>update({text})}/><button type="button" disabled={disabled} onClick={()=>onChange({...output,relationships:output.relationships.filter((_,i)=>i!==index)})}>删除关系</button></article>;}}</Page>
    </Section>
    <Section title="故事主线">{([{field:'premise',label:'核心命题',max:1000},{field:'centralConflict',label:'中心冲突',max:1000},{field:'stakes',label:'代价与赌注',max:1000},{field:'progression',label:'主线推进',max:2000},{field:'resolution',label:'主线结局',max:1000}] as const).map(({field,label,max})=><Field key={field} label={label} max={max} value={output.mainline[field]} disabled={disabled} onChange={value=>onChange({...output,mainline:{...output.mainline,[field]:value}})}/>)}
      <References label="驱动主线的人物" selected={output.mainline.characterIds} options={characters} disabled={disabled} onChange={characterIds=>onChange({...output,mainline:{...output.mainline,characterIds}})}/><References label="主线涉及的规则" selected={output.mainline.ruleIds} options={rules} disabled={disabled} onChange={ruleIds=>onChange({...output,mainline:{...output.mainline,ruleIds}})}/>
    </Section>
    <Section title="待解问题" action={add('添加问题',()=>onChange({...output,openQuestions:[...output.openQuestions,{id:fresh('question'),text:''}]}),output.openQuestions.length>=16)}><Page items={output.openQuestions} label="待解问题">{(question,index)=><article key={question.id} className="development-row"><Field label={`待解问题 ${index+1}`} value={question.text} max={500} disabled={disabled} onChange={text=>onChange({...output,openQuestions:changed(output.openQuestions,index,{...question,text})})}/><button type="button" disabled={disabled} onClick={()=>onChange({...output,openQuestions:output.openQuestions.filter((_,i)=>i!==index)})}>删除问题</button></article>}</Page></Section>
  </div>;
}
export function EpisodesEditor({output,foundation,onChange,disabled}:{output:EpisodeOutput;foundation:FoundationOutput;onChange:(next:EpisodeOutput)=>void;disabled:boolean}){
  const [viewMode,setViewMode]=useState<'single'|'batch'>('single');
  const [activeIndex,setActiveIndex]=useState(0);
  const [lastMove,setLastMove]=useState<{before:EpisodeOutput;after:EpisodeOutput;from:number}|null>(null),[location,setLocation]=useState<{output:EpisodeOutput;page:DevelopmentPageFocus}|null>(null);
  const owner=useRef({output,disabled,onChange});owner.current={output,disabled,onChange};
  const sequence=useRef(0),scrolled=useRef<number|null>(null),targetNode=useRef<HTMLElement|null>(null),focused=location?.output===output?location.page:null;
  const pageSize=viewMode==='single'?1:5;
  const totalPages=Math.max(1,Math.ceil(output.episodes.length/pageSize));
  const clampedActive=Math.min(activeIndex,Math.max(0,output.episodes.length-1));
  const currentPage=Math.min(Math.floor(clampedActive/pageSize),totalPages-1);
  useEffect(()=>{
    // A later edit or whole-draft history step must not resurrect a prior move's undo button or location.
    setLastMove(before=>before&&before.after!==output?null:before);setLocation(before=>before&&before.output!==output?null:before);
  },[output]);
  useEffect(()=>{if(focused)setActiveIndex(focused.index);},[focused]);
  useEffect(()=>{if(disabled||!focused||scrolled.current===focused.sequence||!targetNode.current)return;scrolled.current=focused.sequence;targetNode.current.focus({preventScroll:true});targetNode.current.scrollIntoView({block:'center',behavior:'auto'});},[focused,disabled]);
  const moveEpisode=(from:number,to:number,expected:EpisodeOutput):boolean=>{
    const actual=owner.current;if(actual.disabled||actual.output!==output||actual.output!==expected||actual.onChange!==onChange)return false;
    const plan=reorderDevelopmentEpisodes(output,from,to);if(!plan)return false;
    onChange(plan.output);setLastMove({before:output,after:plan.output,from});setActiveIndex(to);setLocation({output:plan.output,page:{sequence:++sequence.current,index:to}});return true;
  };
  const undoMove=()=>{
    const actual=owner.current;if(actual.disabled||!lastMove||actual.output!==lastMove.after||actual.output!==output||actual.onChange!==onChange)return;
    onChange(lastMove.before);setActiveIndex(lastMove.from);setLocation({output:lastMove.before,page:{sequence:++sequence.current,index:lastMove.from}});setLastMove(null);
  };
  const goPage=(nextPage:number)=>{
    const bounded=Math.max(0,Math.min(totalPages-1,nextPage));
    setActiveIndex(bounded*pageSize);
  };
  const sliceStart=currentPage*pageSize;
  const sliceEnd=Math.min(output.episodes.length,sliceStart+pageSize);
  const characters=foundation.characters.map((c,index)=>({id:c.id,name:`人物 ${index+1} · ${c.name}（${{protagonist:'主角',antagonist:'对抗者',supporting:'配角'}[c.function]}）`}));const rules=foundation.world.rules.map((r,index)=>({id:r.id,name:`规则 ${index+1} · ${r.text.slice(0,24)}`}));
  const addEpisode=()=>{
    const nextIndex=output.episodes.length;
    onChange({episodes:[...output.episodes,{number:nextIndex+1,title:'',summary:'',goal:'',conflict:'',turn:'',ending:'',characterIds:[],ruleIds:[]}]});
    setActiveIndex(nextIndex);
  };
  return <Section title="分集地图" action={<div className="development-episode-toolbar"><div className="development-view-switch" role="group" aria-label="分集视图模式"><button type="button" aria-pressed={viewMode==='single'} onClick={()=>setViewMode('single')}>逐集精修</button><button type="button" aria-pressed={viewMode==='batch'} onClick={()=>setViewMode('batch')}>5 集连看</button></div><button type="button" disabled={disabled||output.episodes.length>=100} onClick={addEpisode}>添加一集</button></div>}>
    {lastMove?.after===output&&<p className="development-episode-order-notice" role="status">分集顺序和集号已在本地调整，尚未保存审阅决定。<button type="button" disabled={disabled} onClick={undoMove}>撤回本次顺序调整</button></p>}
    <div className="development-episode-strip" role="navigation" aria-label="全集快速切换">
      {output.episodes.map((ep,idx)=>{
        const inView=idx>=sliceStart&&idx<sliceEnd;
        const isCurrent=viewMode==='single'?idx===clampedActive:inView;
        return <button key={`${ep.number}-${idx}`} type="button" className={`development-episode-pill${isCurrent?' is-current':inView?' is-in-page':''}`} aria-current={idx===clampedActive?'true':undefined} onClick={()=>setActiveIndex(idx)}>
          <span className="development-episode-pill-num">第 {ep.number} 集</span>
          <span className="development-episode-pill-title">{ep.title.trim()||'未命名分集'}</span>
        </button>;
      })}
    </div>
    {totalPages>1&&<PaginationBar page={currentPage} total={totalPages} itemCount={output.episodes.length} itemUnit="集" label="分集" onChange={goPage}/>}
    <div className="development-items">{output.episodes.slice(sliceStart,sliceEnd).map((episode,offset)=>{const index=sliceStart+offset;const update=(patch:Partial<typeof episode>)=>onChange({episodes:changed(output.episodes,index,{...episode,...patch})});return <article key={index} className="development-row" ref={focused?.index===index?targetNode:undefined} tabIndex={focused?.index===index?-1:undefined} data-development-episode-moved={focused?.index===index?true:undefined} aria-current={focused?.index===index?'location':undefined}><div className="development-episode-heading"><h4>第 {episode.number} 集{episode.title?` · ${episode.title}`:''}</h4><label className="development-field"><div className="development-field-head"><span>集号</span></div><input type="number" min={1} max={100} value={episode.number} disabled={disabled} onChange={event=>update({number:Number(event.target.value)})}/></label></div>{([{field:'title',label:'分集标题',max:120,rows:1},{field:'summary',label:'分集梗概',max:1200,rows:4},{field:'goal',label:'本集目标',max:500,rows:2},{field:'conflict',label:'本集冲突',max:500,rows:2},{field:'turn',label:'转折',max:500,rows:2},{field:'ending',label:'收尾与悬念',max:500,rows:2}] as const).map(({field,label,max,rows})=><Field key={field} label={label} max={max} rows={rows} value={episode[field]} disabled={disabled} onChange={value=>update({[field]:value})}/>)}<References label="本集人物" selected={episode.characterIds} options={characters} disabled={disabled} onChange={characterIds=>update({characterIds})}/><References label="本集规则" selected={episode.ruleIds} options={rules} disabled={disabled} onChange={ruleIds=>update({ruleIds})}/><DevelopmentEpisodeMovePane output={output} index={index} disabled={disabled} onMove={moveEpisode}/><button type="button" disabled={disabled||output.episodes.length===1} onClick={()=>{const next=output.episodes.filter((_,i)=>i!==index);onChange({episodes:next});setActiveIndex(Math.min(clampedActive,Math.max(0,next.length-1)));}}>删除本集</button></article>;})}</div>
    {totalPages>1&&<PaginationBar page={currentPage} total={totalPages} itemCount={output.episodes.length} itemUnit="集" label="分集" onChange={goPage}/>}
  </Section>;
}
function BriefComposer({saved,capabilities,canEdit,busy,collapsed,openSignal,onSave,onStart}:{saved:DevelopmentBriefView|null;capabilities:DevelopmentCapabilities|null;canEdit:boolean;busy:boolean;collapsed:boolean;openSignal:string;onSave:(fields:BriefFields)=>void;onStart:()=>void}){
  const [idea,setIdea]=useState(saved?.brief.idea??'');const [episodeCount,setEpisodeCount]=useState(saved?.brief.episodeCount??10);const [targetSeconds,setSeconds]=useState(saved?.brief.targetSeconds??120);
  const [drawerOpen,setDrawerOpen]=useState(!collapsed);
  const lastSignal=useRef(openSignal);
  useEffect(()=>{
    if(lastSignal.current!==openSignal){lastSignal.current=openSignal;setDrawerOpen(true);}
  },[openSignal]);
  useEffect(()=>{if(!collapsed)setDrawerOpen(true);else setDrawerOpen(false);},[collapsed]);
  const valid=DevelopmentBriefWriteSchema.safeParse({briefId:'draft',expectedRevision:0,idea,episodeCount,targetSeconds}).success;
  const unchanged=!!saved&&saved.brief.idea===idea&&saved.brief.episodeCount===episodeCount&&saved.brief.targetSeconds===targetSeconds;
  const summary=summarizeBriefIdea(idea);
  const content=<div className="development-composer-body">
    <div className="development-kicker">01 / 创意起点 {saved&&<span>已保存 · 修订 {saved.brief.revision}</span>}</div>
    <h2>给故事一个开始。</h2>
    <p className="development-lead">先保存创意，再启动两阶段开发。每个关键节点，都由你决定。</p>
    <form onSubmit={event=>{event.preventDefault();if(valid&&!busy&&canEdit)onSave({idea,episodeCount,targetSeconds});}}>
      <Field label="一句话创意" value={idea} max={2000} rows={10} showCount placeholder="输入故事核心设定、主角关系、核心爽点或大纲方向（最多 2,000 字）" disabled={!canEdit||busy} onChange={setIdea}/>
      <div className="development-grid">
        <label className="development-field"><div className="development-field-head"><span>规划集数</span></div><input type="number" min={1} max={100} value={episodeCount} disabled={!canEdit||busy} onChange={event=>setEpisodeCount(Number(event.target.value))}/></label>
        <label className="development-field"><div className="development-field-head"><span>每集规划时长（秒）</span></div><input type="number" min={1} max={3600} value={targetSeconds} disabled={!canEdit||busy} onChange={event=>setSeconds(Number(event.target.value))}/></label>
      </div>
      <div className="development-actions">
        <button className="button subtle" type="submit" disabled={!valid||busy||!canEdit||unchanged}>{saved?'保存创意新修订':'保存创意'}</button>
        <button className="button primary" type="button" disabled={!unchanged||busy||!canEdit||!capabilities?.canStart} onClick={onStart}>{saved?'开始新的两阶段开发':'先保存，再开始'}</button>
      </div>
    </form>
    {!unchanged&&saved&&<p className="development-hint">创意有未保存修改，请先保存后再开始开发。</p>}
    {!capabilities?.canStart&&<p className="development-hint">尚未配置文本模型。你仍可保存创意，并恢复查看已有内容。</p>}
    {!canEdit&&<p className="development-hint">当前项目权限允许查看，保存与开始开发需创作权限。</p>}
    {capabilities?.modelLabel&&<p className="development-model-pill">当前文本模型：{capabilities.modelLabel}</p>}
    {capabilities?.budget&&<small className="development-budget">每次两阶段开发的规划上限：{capabilities.budget.tokens.toLocaleString('zh-CN')} tokens · {(capabilities.budget.costMicros/1e6).toLocaleString('zh-CN',{maximumFractionDigits:6})} {capabilities.budget.currency}</small>}
  </div>;
  if(collapsed){
    return <details className="development-composer development-composer-collapsible" open={drawerOpen} onToggle={event=>setDrawerOpen(event.currentTarget.open)}><summary className="development-composer-summary"><div><span className="development-kicker-inline">01 / 创意编辑器</span><strong>{saved?`${summary.title}（修订 ${saved.brief.revision} · ${episodeCount} 集 × ${targetSeconds} 秒）`:'展开编辑新创意或发起新一轮开发'}</strong></div><span className="development-expand-cue">{drawerOpen?'收起编辑':'展开编辑'}</span></summary>{content}</details>;
  }
  return <section className="development-composer">{content}</section>;
}
function StageReview({stage,detail,canReview,busy,onConfirm,onReject,drafts,owner,active}:{stage:Stage;detail:DevelopmentRunView;canReview:boolean;busy:boolean;onConfirm:DevelopmentWorkbenchProps['onConfirm'];onReject:DevelopmentWorkbenchProps['onReject'];drafts:Map<string,DevelopmentStageDraft>;owner:DevelopmentDraftFileOwner|undefined;active:boolean}){
  const record=detail[stage],candidate=record.candidate,review=record.review,draftKey=developmentStageDraftKey(detail,stage);
  const remember=!!candidate&&!review&&!(stage==='foundation'&&detail.origin?.foundation),cached=remember?drafts.get(draftKey):undefined;
  const [restored]=useState(()=>cached?.stage===stage),[mode,setMode]=useState<DevelopmentReviewMode>(()=>cached?.stage===stage?cached.mode:'review');
  const {draft:editDraft,setDraft:setEditDraft,undo:undoDraft,redo:redoDraft,pastCount,futureCount}=useDraftHistory<DevelopmentEditDraft>(()=>({
    foundation:stage==='foundation'&&candidate?developmentDraft(cached?.stage==='foundation'?cached.output:detail.foundation.review?.status==='reviewed'?detail.foundation.review.output:detail.foundation.candidate!.output):null,
    episodes:stage==='episodes'&&candidate?developmentDraft(cached?.stage==='episodes'?cached.output:detail.episodes.review?.status==='reviewed'?detail.episodes.review.output:detail.episodes.candidate!.output):null,
    reason:cached?.stage===stage?cached.reason:'',
  }));
  const {foundation,episodes,reason}=editDraft;
  const setFoundation=(foundation:FoundationOutput)=>setEditDraft(before=>({...before,foundation})),setEpisodes=(episodes:EpisodeOutput)=>setEditDraft(before=>({...before,episodes})),setReason=(reason:string)=>setEditDraft(before=>({...before,reason}));
  const latest=useRef<DevelopmentStageDraft|null>(null);
  latest.current=stage==='foundation'&&foundation?{stage,output:foundation,reason,mode}:stage==='episodes'&&episodes?{stage,output:episodes,reason,mode}:null;
  const fileOwner=useRef({stage,detail,foundation,episodes,reason,mode,canReview,busy,active});fileOwner.current={stage,detail,foundation,episodes,reason,mode,canReview,busy,active};
  const historyOwner=useRef({stage,detail,draft:editDraft,canReview,busy,active});historyOwner.current={stage,detail,draft:editDraft,canReview,busy,active};
  // Only this keyed project/session owns the map. Incomplete local inputs are retained verbatim.
  useEffect(()=>()=>{if(remember&&latest.current)drafts.set(draftKey,latest.current);},[draftKey,drafts,remember]);
  const upstream=detail.foundation.review?.status==='reviewed'?detail.foundation.review.output:detail.foundation.candidate?.output;
  const stageAnchor=stage==='foundation'?'dev-stage-foundation':'dev-stage-episodes';
  if(!candidate)return <section id={stageAnchor} className="development-stage-empty"><span>{stage==='foundation'?'02':'03'}</span><h3>{stage==='foundation'?'设定与主线':'分集地图'}</h3><p>{stage==='foundation'?'启动开发后，世界观、人物与主线将在这里等待审阅。':'确认设定后，系统才会继续生成分集。'}</p></section>;
  const inherited=stage==='foundation'&&!!detail.origin?.foundation;
  const editable=canReview&&!inherited&&!review&&!detail.sourceChanged&&!busy&&detail.state!=='reconciling';
  const travelHistory=(direction:'undo'|'redo')=>{
    const actual=historyOwner.current;
    if(!editable||!actual.active||actual.busy||!actual.canReview||actual.stage!==stage||actual.detail!==detail||actual.draft!==editDraft||(direction==='undo'?pastCount===0:futureCount===0))return;
    if(direction==='undo')undoDraft(editDraft);else redoDraft(editDraft);setMode('review');
  };
  const draft=stage==='foundation'?foundation:episodes;
  const inspection=stage==='foundation'?inspectFoundationDraft(draft):upstream?inspectEpisodeDraft(draft,detail.brief,upstream):{valid:false,issues:['缺少已审阅设定。'],bytes:0,limit:65536};
  const decision=draft&&upstream?developmentDecision(stage,candidate.digest,draft,detail.brief,upstream):null;
  const restoreFile=(file:DevelopmentDraftFile,expected:DevelopmentDraftRestoreBaseline):boolean=>{
    const actual=fileOwner.current,output=actual.stage==='foundation'?actual.foundation:actual.episodes;
    if(!owner||!actual.active||actual.busy||!actual.canReview||actual.detail!==detail||actual.stage!==stage||actual.detail.sourceChanged||actual.detail.state==='reconciling'||output!==expected.output||actual.reason!==expected.reason||actual.mode!==expected.mode||developmentDraftFileMatch(file,owner,actual.detail,actual.stage)!=='same_stage')return false;
    const restored=structuredClone(file.snapshot);if(restored.stage!==stage)return false;
    if(restored.stage==='foundation')setEditDraft({foundation:restored.output,episodes:null,reason:restored.reason});else setEditDraft({foundation:null,episodes:restored.output,reason:restored.reason});setMode(restored.mode);return true;
  };
  const sealTone=review?.status==='reviewed'?'ok':review?.status==='rejected'?'danger':'warn';
  const shownFoundation=stage==='foundation'&&foundation?(mode==='original'?detail.foundation.candidate!.output:foundation):null;
  const collapseLockedFoundation=stage==='foundation'&&(review?.status==='reviewed'||inherited)&&!!detail.episodes.candidate;
  return <section id={stageAnchor} className="development-stage"><div className="development-stage-heading"><div><p className="development-kicker">{stage==='foundation'?'02 / 设定与主线':'03 / 分集地图'}</p><h2>{stage==='foundation'?'让世界与人物站稳。':'让每一集向前走。'}</h2></div><span className={`development-seal tone-${sealTone}`}>{review?.status==='reviewed'?'已审阅':review?.status==='rejected'?'已拒绝':'待审阅'}</span></div>
    <div className="development-tabs" aria-label="查看阶段内容"><button type="button" aria-pressed={mode==='review'} onClick={()=>setMode('review')}>{review?.status==='reviewed'?'已保存的审阅':'编辑审阅'}</button><button type="button" aria-pressed={mode==='original'} onClick={()=>setMode('original')}>原始候选</button></div>
    {!review&&!inherited&&<section className="development-review-history" aria-label={`${stage==='foundation'?'设定':'分集'}完整草稿撤回与重做`}><div><button type="button" disabled={!editable||!active||pastCount===0} onClick={()=>travelHistory('undo')}>撤回上一步阶段修改</button><button type="button" disabled={!editable||!active||futureCount===0} onClick={()=>travelHistory('redo')}>重做上一步阶段修改</button><span role="status">可撤回 {pastCount} 步 · 可重做 {futureCount} 步</span></div><p>此原阶段保留最近 20 步完整正文、引用和拒绝理由。继续编辑清除旧重做分支；载入草稿文件算一步，候选查看方式单独保留。切记录或上游变化后历史重新开始。</p></section>}
    {restored&&!review&&<p className="development-inherited" role="status">已恢复本会话中这一原运行、原阶段的未保存草稿与拒绝理由，尚未保存为人审记录。{mode==='original'?'当前查看原候选，可切回编辑审阅继续修改。':''}</p>}
    {review&&<p className="development-audit">{review.status==='reviewed'?'审阅':'拒绝'}记录：{review.actorId} · {new Date(review.at).toLocaleString('zh-CN')}{review.status==='rejected'&&` · ${review.reason}`}</p>}
    {inherited&&<p className="development-inherited">沿用生成来源 {detail.origin!.foundation!.runId} 的已审阅设定。原始候选和上方审阅记录保持不变，此处不产生新的批准。</p>}
    {owner&&!review&&!inherited&&latest.current&&<DevelopmentDraftFilePane owner={owner} detail={detail} snapshot={latest.current} active={active} blocked={busy} editable={editable} onRestore={restoreFile}/>}
    <DevelopmentFieldComparePane detail={detail} stage={stage} draft={draft} busy={busy}/>
    {shownFoundation&&(review?.status==='reviewed'||inherited)&&<FoundationDigestCard output={shownFoundation}/>}
    {shownFoundation&&(collapseLockedFoundation
      ?<details className="development-locked-form"><summary>展开查看完整设定字段（只读 · 共 {shownFoundation.world.rules.length} 条规则 / {shownFoundation.characters.length} 位人物）</summary><FoundationEditor output={shownFoundation} onChange={setFoundation} disabled={mode==='original'||!editable}/></details>
      :<FoundationEditor output={shownFoundation} onChange={setFoundation} disabled={mode==='original'||!editable}/>)}
    {stage==='episodes'&&episodes&&upstream&&<EpisodesEditor output={mode==='original'?detail.episodes.candidate!.output:episodes} foundation={upstream} onChange={setEpisodes} disabled={mode==='original'||!editable}/>}
    {!review&&!inherited&&<div className="development-review-footer"><small>{inspection.bytes.toLocaleString('zh-CN')} / {inspection.limit.toLocaleString('zh-CN')} 字节 · 修改会保留为独立审阅记录</small>{inspection.issues.length>0&&<ul className="development-issues">{inspection.issues.map(issue=><li key={issue}>{issue}</li>)}</ul>}<button className="button primary" type="button" disabled={!editable||!decision} onClick={()=>{if(decision)onConfirm(stage,decision);}}>{stage==='foundation'?'确认设定并生成分集':'确认分集审阅'}</button>{stage==='foundation'&&<p className="development-hint">确认后将使用本次开发已授权的预算，继续生成分集。</p>}<Field label="拒绝原因" value={reason} max={1000} rows={2} disabled={!canReview||busy} onChange={setReason}/><button type="button" disabled={!canReview||busy||!reason.trim()||reason.includes('\0')||!reason.isWellFormed()} onClick={()=>onReject(stage,reason)}>拒绝此阶段候选</button></div>}
  </section>;
}
function RedoPanel({detail,options,pending,canRun,busy,onRedo}:{detail:DevelopmentRunView;options:DevelopmentRedoOptions|null;pending:readonly Stage[];canRun:boolean;busy:boolean;onRedo:(stage:Stage)=>void}){
  const matching=options?.runId===detail.runId&&options.runDigest===detail.runDigest&&options.briefDigest===detail.brief.digest?options:null;
  return <section id="dev-stage-redo" className="development-redo" aria-label="逐阶段重做"><div className="development-section-heading"><h3>从这一版继续探索</h3><span>新分支 · 保留原记录</span></div>
    <p className="development-hint">仅重做分集会沿用已审阅设定，不会重新生成或再次申请设定预算。重做后的分集仍需你审阅。</p>
    {matching?.modelLabel&&<p className="development-model-pill">新生成使用：{matching.modelLabel}</p>}{!matching&&<p className="development-hint">正在读取重做条件；已有记录仍可查看。</p>}
    <div className="development-redo-grid">{(['foundation','episodes'] as const).map(stage=>{const option=matching?.[stage];const retry=pending.includes(stage);const otherPending=pending.length>0&&!retry;
      const enabled=canRun&&!busy&&!otherPending&&(retry||!!option?.canRedo&&!!option.budget);const reason=option?developmentRedoReason(option.reason):null;
      return <article className="development-redo-card" key={stage}><h4>{stage==='foundation'?'重新开发设定与分集':'保留设定，只生成新分集'}</h4><p>{stage==='foundation'?'本次重新生成设定，再由你确认后继续分集。':'本次只重做分集，沿用原设定与原审阅记录。'}</p>
        {option?.budget&&<p className="development-budget">新申请{stage==='foundation'?'两份':'一份'}阶段预算，上限 {option.budget.tokens.toLocaleString('zh-CN')} tokens · {(option.budget.costMicros/1e6).toLocaleString('zh-CN',{maximumFractionDigits:6})} {option.budget.currency}</p>}
        {reason&&<p className="development-hint">{reason}</p>}{retry&&<p className="development-warning">上次重做请求尚未确认。重试会沿用原分支身份；也可刷新开发记录查看已保存的新分支。</p>}
        <button type="button" disabled={!enabled} onClick={()=>onRedo(stage)}>{retry?stage==='foundation'?'重试确认设定重做':'重试确认分集重做':stage==='foundation'?'重做设定与分集':'仅重做分集'}</button></article>;
    })}</div>{!canRun&&<p className="development-hint">重做会创建新的生成任务，需要项目创作权限。</p>}</section>;
}
export function DevelopmentWorkbench(props:DevelopmentWorkbenchProps){
  const stageDrafts=useRef(new Map<string,DevelopmentStageDraft>());
  const {capabilities,briefs,runs,savedBrief,detail,status,busy}=props;const current=status??detail;
  const runIdea=detail?summarizeBriefIdea(detail.brief.idea):null;
  const runTitle=detail?.foundation.review?.status==='reviewed'&&detail.foundation.review.output.title.trim()
    ?detail.foundation.review.output.title.trim()
    :detail?.foundation.candidate?.output.title.trim()
      ?detail.foundation.candidate.output.title.trim()
      :runIdea?.title??'';
  const runState=current?.state??detail?.state??null;
  const foundationLabel=detail?.foundation.review?.status==='reviewed'?'已审阅':detail?.foundation.review?.status==='rejected'?'已拒绝':detail?.foundation.candidate?'待审阅':'未生成';
  const episodesLabel=detail?.episodes.review?.status==='reviewed'?'已审阅':detail?.episodes.review?.status==='rejected'?'已拒绝':detail?.episodes.candidate?`待审阅 · ${detail.episodes.candidate.output.episodes.length} 集`:'未生成';
  return <section className="development-workbench" aria-label="原创开发"><header className="development-header"><div><p className="development-kicker">CAMERY / ORIGINAL DEVELOPMENT</p><h1>原创开发</h1><p>从一个念头，到可继续写作的故事。</p></div><div className="development-actions"><button type="button" onClick={props.onRefresh} disabled={!!busy}>刷新记录</button><button type="button" onClick={props.onNew} disabled={!!busy}>新创意</button></div></header>
    {busy&&<p className="development-notice" role="status">{busy}</p>}{props.error&&<p className="development-notice development-error" role="alert">{props.error}</p>}{props.message&&<p className="development-notice" role="status">{props.message}</p>}
    <div className="development-layout"><aside className="development-library">
      <Section title="已保存创意"><p className="development-hint">尚未生成的创意，也会保留在这里。</p>
        {briefs?.items.map(brief=>{const item=summarizeBriefIdea(brief.ideaPreview);const activeBrief=!detail&&savedBrief?.brief.briefId===brief.briefId;return <button className="development-library-item" type="button" key={brief.briefId} aria-pressed={activeBrief} onClick={()=>props.onOpenBrief(brief.briefId)} disabled={!!busy}><strong>{item.title}</strong>{item.excerpt&&<span className="development-library-excerpt">{item.excerpt}</span>}<small>{brief.briefId} · 修订 {brief.revision} · {brief.actorId}</small></button>;})}
        {!briefs?.items.length&&<p className="development-hint">保存第一份创意，之后可从这里恢复。</p>}
        {briefs?.nextCursor&&<button type="button" onClick={props.onMoreBriefs} disabled={!!busy}>更多创意</button>}
      </Section>
      <Section title="开发记录">
        {runs?.items.map(run=>{const isCurrent=detail?.runId===run.runId;const liveState=isCurrent&&runState?runState:null;const badgeText=liveState?stateNames[liveState]:run.sourceChanged?'已过期':run.episodesReviewStatus==='reviewed'?'分集已审阅':run.episodesReviewStatus==='rejected'?'分集已拒绝':run.foundationReviewStatus==='reviewed'?'设定已审阅':run.foundationReviewStatus==='rejected'?'设定已拒绝':'开发中 / 待审阅';const badgeTone=liveState?stateTone(liveState):run.sourceChanged||run.episodesReviewStatus==='rejected'||run.foundationReviewStatus==='rejected'?'warn':run.episodesReviewStatus==='reviewed'||run.foundationReviewStatus==='reviewed'?'ok':'info';return <button className="development-library-item" type="button" key={run.runId} aria-pressed={isCurrent} onClick={()=>props.onOpenRun(run.runId)} disabled={!!busy}><div className="development-run-card-top"><span className={`development-chip tone-${badgeTone}`}>{badgeText}</span><span className="development-run-card-rev">修订 {run.briefRevision}</span></div><strong>{run.runId}</strong><small>创意修订 {run.briefRevision} · {badgeText}</small></button>;})}
        {!runs?.items.length&&<p className="development-hint">开始开发后，运行进度和审阅记录会保留在这里。</p>}
        {runs?.nextCursor&&<button type="button" onClick={props.onMoreRuns} disabled={!!busy}>更多开发记录</button>}
      </Section>
    </aside>
      <div className="development-manuscript">
        <BriefComposer key={`${props.composeVersion}:${savedBrief?.brief.briefId??'new'}:${savedBrief?.brief.revision??0}`} saved={savedBrief} capabilities={capabilities} canEdit={props.canEdit} busy={!!busy} collapsed={!!detail} openSignal={`${props.composeVersion}:${savedBrief?.brief.briefId??''}:${savedBrief?.brief.revision??0}`} onSave={props.onSave} onStart={props.onStart}/>
        {detail&&runIdea&&<><section className="development-run-heading">
          <div className="development-run-banner">
            <div className="development-run-title-block">
              <p className="development-kicker">当前开发 / {detail.runId}</p>
              <h2>{runTitle}</h2>
            </div>
            {runState&&<span className={`development-status-badge tone-${stateTone(runState)}`}>{stateNames[runState]}</span>}
          </div>
          <div className="development-run-meta">
            <span>创意修订 {detail.brief.revision}</span>
            <span>{detail.brief.episodeCount} 集 × {detail.brief.targetSeconds} 秒</span>
            <strong>{runState&&stateNames[runState]}</strong>
            <button type="button" className="development-meta-action" disabled={!!busy} onClick={()=>props.onOpenBrief(detail.brief.briefId)}>载入此创意的最新修订</button>
          </div>
          {runIdea.isLong
            ?<details className="development-idea-card"><summary><span className="development-idea-label">创意原文（{runIdea.charCount.toLocaleString('zh-CN')} 字）</span><span className="development-idea-preview">{runIdea.excerpt||runIdea.title}</span><span className="development-expand-cue">展开全文</span></summary><div className="development-idea-body">{detail.brief.idea}</div></details>
            :<div className="development-idea-inline">{detail.brief.idea}</div>}
          <nav className="development-jump-nav" aria-label="开发阶段导航">
            <a href="#dev-stage-foundation"><span>02 设定与主线</span><em>{foundationLabel}</em></a>
            <a href="#dev-stage-episodes"><span>03 分集地图</span><em>{episodesLabel}</em></a>
            <a href="#dev-stage-redo"><span>分支重做</span><em>新分支</em></a>
          </nav>
          {detail.origin&&<aside className="development-lineage"><p>来源分支：<button type="button" disabled={!!busy} onClick={()=>props.onOpenRun(detail.origin!.sourceRunId)}>{detail.origin.sourceRunId}</button> · 发起者 {detail.origin.actorId}</p><p>{detail.origin.stage==='episodes'?'本次只重做分集，设定沿用已审阅来源。':'本次重新开发设定与分集。'}本分支需新生成：{detail.origin.affectedStages.map(stage=>stage==='foundation'?'设定':'分集').join('、')}。</p><p>旧分支仍保留为历史记录，不会被覆盖；正式采用后的影响由正式版本决定。</p></aside>}
          {current?.sourceChanged&&<p className="development-warning">创意已更新。这份历史结果仍可查看，但不能首次确认；请载入最新创意，开始新的开发。</p>}
          {current?.state==='reconciling'&&<p className="development-warning">模型结果尚不明确，请由管理员核对原调用。系统不会自动重发，避免重复付费。</p>}
          {current&&['blocked','failed','cancelled'].includes(current.state)&&<p className="development-warning">此运行已停止。已有结果保留；重做前会重新检查原调用状态与预算，未知结果必须先对账。你可直接点击下方「重做设定与分集」开启新分支。</p>}
        </section>
        <StageReview key={developmentStageDraftKey(detail,'foundation')} stage="foundation" detail={{...detail,sourceChanged:current?.sourceChanged??detail.sourceChanged,state:current?.state??detail.state}} drafts={stageDrafts.current} owner={props.draftOwner} active={props.active!==false} canReview={props.canReview} busy={!!busy} onConfirm={props.onConfirm} onReject={props.onReject}/>
        <StageReview key={developmentStageDraftKey(detail,'episodes')} stage="episodes" detail={{...detail,sourceChanged:current?.sourceChanged??detail.sourceChanged,state:current?.state??detail.state}} drafts={stageDrafts.current} owner={props.draftOwner} active={props.active!==false} canReview={props.canReview} busy={!!busy} onConfirm={props.onConfirm} onReject={props.onReject}/>
        <RedoPanel detail={detail} options={props.redoOptions} pending={props.pendingRedoStages} canRun={props.canEdit} busy={!!busy} onRedo={props.onRedo}/></>}
        {props.adoption}
      </div></div><footer className="development-footnote">已保存内容留在项目中；未保存的设定、分集与拒绝理由在本会话切换记录时保留。刷新、退出或切换项目后不保留本地草稿。阶段审阅与正式剧本的采用分别决定。</footer></section>;
}
