import {useMemo,useState} from 'react';
import {directorStatementFields} from './director-plan-review.js';
import {directorDraftSourceChanges,type DirectorSourceReview} from './director-source-review.js';
import './director-plan-review.css';

function Text({value}:{value:string|string[]|null|undefined}){
  if(value===undefined)return <p>该侧没有正式阐述。</p>;
  if(value===null)return <p>未指定</p>;
  return Array.isArray(value)?value.length?<ol>{value.map((item,index)=><li key={index}>{item===''?'（空白未完成）':item}</li>)}</ol>:<p>未指定</p>:<p>{value===''?'（空白）':value}</p>;
}
interface Props{value:DirectorSourceReview;disabled:boolean;onAccept:()=>void;onCancel:()=>void;onExport:()=>void}
export function DirectorSourceReviewPane({value,disabled,onAccept,onCancel,onExport}:Props){
  const {original,next}=value,changes=useMemo(()=>directorDraftSourceChanges(value),[value]);
  const [paging,setPaging]=useState({value,page:0}),page=paging.value===value?paging.page:0,pageSize=20;
  return <section className="director-plan-review director-source-review" aria-label="导演原稿来源续写确认">
    <header><span>DIRECTOR / SOURCE CONTINUATION</span><h4>原稿保留，先读这一场的新变化</h4><p>{original.context.scene.title} · 场次 {original.context.scene.id}</p></header>
    <p>原稿 {original.id} · 原快照／写版本 {original.context.source.snapshotRevision}/{original.context.source.writeVersion} → 所选 {next.context.source.snapshotRevision}/{next.context.source.writeVersion}。本页固定读取或导入时的版本，不代表此刻仍是最新正式来源。</p>
    <p>原修订对象 {original.originalPlan?`${original.originalPlan.id} / v${original.originalPlan.version}`:'无（原创建稿）'} → 所选正式对象 {next.originalPlan?`${next.originalPlan.id} / v${next.originalPlan.version}`:`无；确认后使用新本地身份 ${next.id}`}。</p>
    {original.originalPlan?.id!==next.originalPlan?.id&&<p role="status">正式对象身份已有变化。确认将以所选正式对象为修订基线；没有正式对象时另起新的本地身份，保留原字段。</p>}
    {directorStatementFields.map(field=><article key={field.key}><h5>{field.label}</h5><div className="director-source-fields"><section><h6>原稿的正式基线</h6><Text value={original.originalPlan?.statement[field.key]}/></section><section><h6>所选读取中的正式正文</h6><Text value={next.originalPlan?.statement[field.key]}/></section><section><h6>确认后保留的原稿字段</h6><Text value={original.fields[field.key==='visualMotifs'?'motifs':field.key]}/></section></div></article>)}
    <details><summary>完整来源成员／版本变化 · {changes.length} 项</summary><p>这里只比较确切 pin；完整正文在下方保留，不进行自动合并或替换台词。</p>{changes.length?<><ol start={page*pageSize+1}>{changes.slice(page*pageSize,(page+1)*pageSize).map(row=><li key={row.id}>{row.id} · 原 {row.before===null?'未包含':`v${row.before}`} → 所选 {row.after===null?'不在本场来源':`v${row.after}`}</li>)}</ol><nav aria-label="导演续写来源变化分页"><button type="button" disabled={page===0} onClick={()=>setPaging({value,page:page-1})}>上一页来源</button><span>{page+1}/{Math.ceil(changes.length/pageSize)}</span><button type="button" disabled={(page+1)*pageSize>=changes.length} onClick={()=>setPaging({value,page:page+1})}>下一页来源</button></nav></>:<p>本次两侧来源成员与版本相同。</p>}</details>
    <details><summary>原稿、原冻结预览、所选完整场次和正式对象</summary><pre>{JSON.stringify(value,null,2)}</pre></details>
    <p>确认将保留全部原字段和母题内部换行，清除旧冻结预览。请继续人工修改、重新冻结、固定新命令、准备候选并人工采用；这里没有提交、采用、撤销或改写已有候选。</p>
    <button type="button" disabled={disabled} onClick={onAccept}>保留原字段，确认按所选来源继续本地修订</button>
    <button type="button" disabled={disabled} onClick={onCancel}>取消来源续写，回到完整原稿</button>
    <button type="button" disabled={disabled} onClick={onExport}>导出完整原稿和待确认来源</button>
  </section>;
}
