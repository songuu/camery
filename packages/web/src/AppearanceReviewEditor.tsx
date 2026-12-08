import {useState} from 'react';
import type {AppearanceRecognitionReviewCommand} from '@camery/ir/appearance-recognition-review';
import type {AppearanceReviewSource} from './appearance-review-pending.js';
import {newAnchorId} from './anchor-library-file.js';

type Decision=AppearanceRecognitionReviewCommand['decisions'][number];
export interface AppearanceReviewDraft{
  source:AppearanceReviewSource;
  decisions:Array<{observationId:string;state:Decision['state']|'';reason:string}>;
  coverageState:AppearanceRecognitionReviewCommand['coverageReview']['state']|'';coverageReason:string;
  variants:AppearanceRecognitionReviewCommand['variants'];
}
interface Props{value:AppearanceReviewDraft;disabled:boolean;onChange:(value:AppearanceReviewDraft)=>void;onFreeze:()=>void;onClear:()=>void}
const states={accept:'接受并编入变体',reject:'拒绝此观察',needs_work:'需要进一步处理'};
const kinds={initial_description:'初始描述',change:'变化',explicit_continuation:'明确延续',ambiguous:'含义不明'};
const coverageLabels={observations_proposed:'提出观察，待确认',no_explicit_change_found:'模型未识别明确变化',uncertain:'模型不确定'};

/** Controlled human draft; no default decision, inferred range or save action is hidden in field edits. */
export function AppearanceReviewEditor({value,disabled,onChange,onFreeze,onClear}:Props){
  const [selected,setSelected]=useState<{id:string;index:number}|null>(null),source=value.source.recognition.source,context=source.context,output=value.source.output;
  function decision(id:string,patch:Partial<Omit<AppearanceReviewDraft['decisions'][number],'observationId'>>){
    const variants=patch.state!==undefined&&patch.state!=='accept'?value.variants.map(row=>({...row,observationIds:row.observationIds.filter(item=>item!==id)})):value.variants;
    onChange({...value,variants,decisions:value.decisions.map(row=>row.observationId===id?{...row,...patch}:row)});
  }
  function variant(id:string,patch:Partial<Omit<AppearanceReviewDraft['variants'][number],'id'>>){onChange({...value,variants:value.variants.map(row=>row.id===id?{...row,...patch}:row)});}
  function assign(id:string,variantId:string){onChange({...value,variants:value.variants.map(row=>({...row,observationIds:[...row.observationIds.filter(item=>item!==id),...(row.id===variantId?[id]:[])]}))});}
  const observation=selected&&output.observations.find(row=>row.id===selected.id),quote=observation&&selected?observation.evidence[selected.index]:null,block=quote&&context.blocks.find(row=>row.id===quote.blockId);
  return <section className="appearance-review-editor" aria-label="逐条人工审阅与变体范围"><h3>{context.character.label} · {context.episode.label} 的人工审阅草稿</h3><p>原结果 {output.observations.length} 条观察、{output.coverage.length} 场覆盖。每条须明确决定和理由；接受的观察须编入一个人指定的变体。字段修改只留在本窗口。</p>
    <p>原识别快照 {source.command.expectedSnapshotRevision} / 写版本 {source.command.expectedWriteVersion}；当前正式来源是否已推进尚未读取。</p>
    <fieldset disabled={disabled}><legend>1. 人指定的造型变体与连续范围</legend><p>先填写名称、描述和首尾场，再将接受的观察编入对应变体。不同变体的场景范围不能重叠。</p>
      {value.variants.map((row,index)=><article key={row.id}><h4>变体 {index+1}</h4><label>名称<input maxLength={256} value={row.label} onChange={event=>variant(row.id,{label:event.currentTarget.value})}/></label><label>人工确定的完整造型描述<textarea maxLength={4000} rows={4} value={row.description} onChange={event=>variant(row.id,{description:event.currentTarget.value})}/></label><label>首场<select value={row.firstSceneId} onChange={event=>variant(row.id,{firstSceneId:event.currentTarget.value})}><option value="">明确选择首场</option>{context.scenes.map(scene=><option key={scene.id} value={scene.id}>{scene.sequence}. {scene.label}</option>)}</select></label><label>尾场<select value={row.lastSceneId} onChange={event=>variant(row.id,{lastSceneId:event.currentTarget.value})}><option value="">明确选择尾场</option>{context.scenes.map(scene=><option key={scene.id} value={scene.id}>{scene.sequence}. {scene.label}</option>)}</select></label><p>已编入观察 {row.observationIds.length} 条。</p><button type="button" onClick={()=>onChange({...value,variants:value.variants.filter(item=>item.id!==row.id)})}>移除此未冻结变体及分组</button></article>)}
      <button type="button" disabled={value.variants.length>=32} onClick={()=>onChange({...value,variants:[...value.variants,{id:newAnchorId(),label:'',description:'',firstSceneId:'',lastSceneId:'',observationIds:[]}]})}>新增一个由人明确填写的变体</button>
    </fieldset>
    <fieldset disabled={disabled}><legend>2. 每条原观察的决定</legend>{output.observations.map(row=>{const current=value.decisions.find(item=>item.observationId===row.id)!,group=value.variants.find(item=>item.observationIds.includes(row.id));return <article key={row.id}><h4>{context.scenes.find(scene=>scene.id===row.sceneId)?.label} · {kinds[row.kind]}</h4><p>{row.summary}</p><dl><dt>变化前</dt><dd>{row.before??'模型未明确提供'}</dd><dt>变化后</dt><dd>{row.after??'模型未明确提供'}</dd></dl><ol>{row.evidence.map((evidence,index)=><li key={index}><blockquote>{evidence.quote}</blockquote><button type="button" onClick={()=>setSelected({id:row.id,index})}>查看这条证据的完整原文块</button></li>)}</ol><label>人工决定<select value={current.state} onChange={event=>decision(row.id,{state:event.currentTarget.value as Decision['state']|''})}><option value="">尚未决定</option>{Object.entries(states).map(([state,label])=><option key={state} value={state}>{label}</option>)}</select></label><label>决定理由<textarea maxLength={500} rows={2} value={current.reason} onChange={event=>decision(row.id,{reason:event.currentTarget.value})}/></label>{current.state==='accept'&&<label>编入哪个变体<select value={group?.id??''} onChange={event=>assign(row.id,event.currentTarget.value)}><option value="">明确选择一个变体</option>{value.variants.map((variant,index)=><option key={variant.id} value={variant.id}>{index+1}. {variant.label||'尚未命名'}</option>)}</select></label>}</article>;})}{output.observations.length===0&&<p>原模型未提出观察，仍需审阅完整场景覆盖；不据此默认原文没有变化。</p>}</fieldset>
    {quote&&block&&<section aria-label="人审所选证据完整原文"><h4>{context.scenes.find(scene=>scene.id===block.sceneId)?.label} · 完整原文块</h4><blockquote>{quote.quote}</blockquote><p>原字段 {block.source.field} · v{block.source.version} · 引用位置 {quote.start}–{quote.end}。</p><pre>{block.text}</pre><button type="button" onClick={()=>setSelected(null)}>收起原文块</button></section>}
    <fieldset disabled={disabled}><legend>3. 完整范围的覆盖决定</legend><details><summary>逐场查看模型覆盖 · 共 {output.coverage.length} 场</summary><ol>{output.coverage.map(row=><li key={row.sceneId}>{context.scenes.find(scene=>scene.id===row.sceneId)?.label} · {coverageLabels[row.status]} · 观察 {row.observationIds.length} 条。</li>)}</ol></details><label>覆盖决定<select value={value.coverageState} onChange={event=>onChange({...value,coverageState:event.currentTarget.value as AppearanceReviewDraft['coverageState']})}><option value="">尚未决定</option><option value="confirmed">明确确认本范围的覆盖</option><option value="needs_work">覆盖需要进一步处理</option></select></label><label>覆盖决定理由<textarea maxLength={500} rows={3} value={value.coverageReason} onChange={event=>onChange({...value,coverageReason:event.currentTarget.value})}/></label></fieldset>
    <div className="appearance-timeline-actions"><button type="button" disabled={disabled} onClick={onFreeze}>冻结完整原审阅，暂不提交</button><button type="button" disabled={disabled} onClick={onClear}>明确移出本窗口人审草稿</button></div><p>有“需要处理”的决定时，保存的是待继续处理的人审计划。这里不创建正式造型、生成图片或采用变更。</p>
  </section>;
}
