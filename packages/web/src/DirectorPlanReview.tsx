import {useMemo,useState} from 'react';
import type {DirectorPlan} from '@camery/ir/director-plan';
import type {WorkbenchCandidateDetail} from '@camery/ir/workbench';
import type {SharedCandidateDifference} from '@camery/ir/shared-candidates';
import {captureDirectorReview,directorStatementFields,type DirectorReviewInput} from './director-plan-review.js';
import type {DirectorNativePending} from './director-plan-pending.js';
import type {CandidateObjectPair} from './shared-candidate-field-read.js';
import './director-plan-review.css';

const PAGE_SIZE=20;
const statuses:Record<WorkbenchCandidateDetail['status'],string>={prepared:'原意图待完成',candidate:'候选待人工采用',adopted:'原候选已采用',rejected:'原候选已拒绝',conflicted:'原候选冲突',unchanged:'原请求未产生变更'};
function StatementValue({plan,field}:{plan:DirectorPlan|null;field:typeof directorStatementFields[number]['key']}){
  if(!plan)return <p>该侧没有此对象。</p>;
  const value=plan.statement[field];
  return Array.isArray(value)?value.length?<ol>{value.map((motif,index)=><li key={index}>{motif}</li>)}</ol>:<p>未指定</p>:<p>{value===null?'未指定':value===''?'无':value}</p>;
}
function Basis({plan}:{plan:DirectorPlan|null}){
  if(!plan)return <p>该侧没有来源。</p>;
  const basis=plan.basedOn;
  return <dl><dt>来源快照</dt><dd>{basis.snapshotRevision}</dd><dt>场次</dt><dd>{basis.scene.id} / v{basis.scene.version}</dd><dt>父集</dt><dd>{basis.episode.id} / v{basis.episode.version}</dd><dt>原生项目</dt><dd>{basis.projectId}</dd><dt>原生包</dt><dd>{basis.packageId}</dd><dt>完整读集</dt><dd>{basis.readSet.length} 项</dd></dl>;
}

/** Deferred source bodies are never replaced with an inline fragment or the local draft. */
export function SharedDirectorPlanReview({row,busy,objects,onRead}:{row:SharedCandidateDifference;busy:boolean;objects?:CandidateObjectPair|undefined;onRead?:(()=>void)|undefined}){
  if(row.collection!=='director_plans')return null;
  const deferred=row.before?.encoding==='base64url-json-utf8'||row.after?.encoding==='base64url-json-utf8';
  if(deferred&&!objects)return <section className="director-plan-review"><h4>导演阐述对照</h4><p>双方存在的完整原值尚未读入；读取后再展示六项阐述和来源变化。</p><button type="button" disabled={busy||!onRead} onClick={onRead}>明确读取完整导演阐述对照</button></section>;
  const before=objects?(objects.before.present?objects.before.value:null):row.before?.encoding==='inline'?row.before.value:null;
  const after=objects?(objects.after.present?objects.after.value:null):row.after?.encoding==='inline'?row.after.value:null;
  return <DirectorPlanReview input={{id:row.id,kind:row.kind,before,after}}/>;
}

/** Both native ACKs and shared evidence use the same six-field presentation, without changing atomic adoption. */
export function DirectorPlanReview({input}:{input:DirectorReviewInput}){
  const review=useMemo(()=>captureDirectorReview(input),[input.id,input.kind,input.before,input.after]);
  const [paging,setPaging]=useState<{review:typeof review;page:number}>({review:null,page:0});
  if(!review)return <p className="director-review-warning" role="status">完整原值无法组成同一导演对象的对照；请阅读完整 JSON，未用部分正文代替。</p>;
  const page=paging.review===review?paging.page:0,changes=review.sourceChanges,shown=changes.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE);
  return <section className="director-plan-review" aria-label="导演阐述完整对照">
    <header><span>DIRECTOR / STATEMENT REVIEW</span><h4>这一场的意图，改了什么</h4><p>对象 {input.id} · 左侧 {review.before?`v${review.before.version}`:'无'} → 右侧 {review.after?`v${review.after.version}`:'无'}</p></header>
    <p>{review.changedFields.length?`${review.changedFields.length} 项阐述内容变化`:'六项阐述内容相同'}；{review.basisChanged?'来源基线有变化':'来源基线相同'}。以下对照对应本次读取的原值，不代表最新正式状态。</p>
    {directorStatementFields.map(field=><article key={field.key} data-changed={review.changedFields.includes(field.key)}><h5>{field.label} <small>{review.changedFields.includes(field.key)?'有变化':'相同'}</small></h5><div className="director-review-pair"><section><h6>左侧 / before</h6><StatementValue plan={review.before} field={field.key}/></section><section><h6>右侧 / after</h6><StatementValue plan={review.after} field={field.key}/></section></div></article>)}
    <details><summary>来源基线与成员变化 · {changes.length} 项</summary><div className="director-review-pair"><section><h5>左侧来源</h5><Basis plan={review.before}/></section><section><h5>右侧来源</h5><Basis plan={review.after}/></section></div>
      <p>这里比较两侧固定的来源 pin；没有读取当前正式来源，也不据此认定来源仍有效。</p>
      {changes.length?<><ol start={page*PAGE_SIZE+1}>{shown.map(row=><li key={row.id}><code>{row.id}</code> · 左侧 {row.before===null?'未包含':`v${row.before}`} → 右侧 {row.after===null?'未包含':`v${row.after}`}</li>)}</ol><nav aria-label="导演来源变化分页"><button type="button" disabled={page===0} onClick={()=>setPaging({review,page:page-1})}>上一页来源</button><span>{page+1}/{Math.ceil(changes.length/PAGE_SIZE)}</span><button type="button" disabled={(page+1)*PAGE_SIZE>=changes.length} onClick={()=>setPaging({review,page:page+1})}>下一页来源</button></nav></>:<p>两侧来源读集的成员与版本相同。</p>}
    </details>
  </section>;
}

export function DirectorCandidateReview({entry,value,onReadFormal,onReadAdoptedVersion,readDisabled=false}:{entry:DirectorNativePending;value:WorkbenchCandidateDetail;onReadFormal?:()=>void;onReadAdoptedVersion?:()=>void;readDisabled?:boolean}){
  const issues=useMemo(()=>[...value.issues.map(row=>({kind:'问题',row})),...value.warnings.map(row=>({kind:'警告',row}))],[value]);
  const [paging,setPaging]=useState<{value:WorkbenchCandidateDetail|null;page:number}>({value:null,page:0}),page=paging.value===value?paging.page:0;
  return <section className="director-candidate-review" aria-label="实际导演候选回执"><h4>实际导演候选 · {statuses[value.status]}</h4>
    <p>{entry.context.scene.title} · 原准备基线 {entry.command.expectedSnapshotRevision}/{entry.command.expectedWriteVersion} · 本回执读取的快照／写版本 {value.snapshotRevision}/{value.writeVersion}</p>
    {value.status==='candidate'&&<p role="status">{value.canAdopt?'本次回执允许进入人工采用；请打开正式审阅页明确决定。':'本次回执不允许采用；请阅读阻止原因，原请求保留。'}</p>}
    {value.status==='adopted'&&<p>原候选已记录为 adopted。最新正式阐述和历史需在导演工作区明确读取；本地原稿保留。</p>}
    {value.status==='adopted'&&onReadFormal&&<button type="button" disabled={readDisabled} onClick={onReadFormal}>明确读取此场正式阐述并对照原采用版本</button>}
    {value.status==='adopted'&&onReadAdoptedVersion&&<button type="button" disabled={readDisabled} onClick={onReadAdoptedVersion}>明确读取原采用版本的正式历史记录</button>}
    {value.blockingReasons.length>0&&<><h5>实际阻止原因</h5><ul>{value.blockingReasons.map(reason=><li key={reason}>{reason}</li>)}</ul></>}
    {value.differences.length?value.differences.map(row=><DirectorPlanReview key={row.id} input={row}/>):<p>本回执没有完整导演差异，没有把冻结本地稿显示为正式候选。</p>}
    <p>实际问题 {value.issues.length} 项／警告 {value.warnings.length} 项。准备回执和候选终态分别保留在完整原回执中。</p>
    {issues.length>0&&<><ol start={page*PAGE_SIZE+1}>{issues.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE).map(({kind,row},index)=><li key={page*PAGE_SIZE+index}><p>{kind} · {row.code} · {row.where}</p><p>{row.message}</p></li>)}</ol><nav aria-label="导演候选问题分页"><button type="button" disabled={page===0} onClick={()=>setPaging({value,page:page-1})}>上一页问题</button><span>{page+1}/{Math.ceil(issues.length/PAGE_SIZE)}</span><button type="button" disabled={(page+1)*PAGE_SIZE>=issues.length} onClick={()=>setPaging({value,page:page+1})}>下一页问题</button></nav></>}
    <details><summary>完整实际候选与原准备回执</summary><pre>{JSON.stringify(value,null,2)}</pre></details>
  </section>;
}
