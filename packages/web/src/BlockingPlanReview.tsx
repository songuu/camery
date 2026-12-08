import {Fragment,useMemo,useState} from 'react';
import type {BlockingPlan} from '@camery/ir/blocking-plan';
import type {WorkbenchCandidateDetail} from '@camery/ir/workbench';
import type {SharedCandidateDifference} from '@camery/ir/shared-candidates';
import {captureBlockingReview,type BlockingReview,type BlockingReviewInput,type BlockingEntityReview} from './blocking-plan-review.js';
import type {BlockingNativePending} from './blocking-plan-pending.js';
import type {CandidateObjectPair} from './shared-candidate-field-read.js';
import './blocking-plan-review.css';

const PAGE_SIZE=20;
const changes={add:'新增',remove:'移除',changed:'有变化',same:'相同'};
const statuses:Record<WorkbenchCandidateDetail['status'],string>={prepared:'原意图待完成',candidate:'候选待人工采用',adopted:'原候选已采用',rejected:'原候选已拒绝',conflicted:'原候选冲突',unchanged:'原请求未产生变更'};
function Point({value}:{value:{x:number;y:number}}){return <span>横向 {value.x} 米，纵向 {value.y} 米</span>;}
function Geometry({plan}:{plan:BlockingPlan|null}){
  if(!plan)return <p>该侧没有布局对象。</p>;
  return <dl><dt>声明宽度／纵深</dt><dd>{plan.layout.floor.widthM} × {plan.layout.floor.depthM} 米</dd><dt>轴线起点</dt><dd><Point value={plan.layout.axis.from}/></dd><dt>轴线终点</dt><dd><Point value={plan.layout.axis.to}/></dd></dl>;
}
function Basis({plan}:{plan:BlockingPlan|null}){
  if(!plan)return <p>该侧没有来源。</p>;
  const basis=plan.basedOn;
  return <dl><dt>来源快照</dt><dd>{basis.snapshotRevision}</dd><dt>原生项目／包</dt><dd>{basis.projectId} / {basis.packageId}</dd>{([
    ['场次',basis.scene],['父集',basis.episode],['导演阐述',basis.director],['场景根',basis.sceneRoot],['地点',basis.location],
  ] as const).map(([label,pin])=><Fragment key={label}><dt>{label}</dt><dd>{pin.id} / v{pin.version}</dd></Fragment>)}<dt>完整读集</dt><dd>{basis.readSet.length} 项</dd><dt>原上下文摘要</dt><dd><code>{basis.contextDigest}</code></dd></dl>;
}
function EntityValue({row,side}:{row:BlockingEntityReview;side:'before'|'after'}){
  if(row.kind==='performer'){
    const value=row[side];return value?<><p>角色 {value.character.id} / v{value.character.version}</p><p><Point value={value.position}/></p><p>朝向 {value.headingDegrees}°</p></>:<p>该侧没有此站位。</p>;
  }
  const value=row[side];return value?<><p className="blocking-review-text">{value.label}</p><p>位置：<Point value={value.position}/></p><p>注视点：<Point value={value.lookAt}/></p><p>{value.coverage==='wide'?'明确使用全景':'按朝向匹配正反打'}</p></>:<p>该侧没有此机位。</p>;
}
function Diagram({review,side}:{review:BlockingReview;side:'before'|'after'}){
  const plan=review[side];if(!plan)return <p>该侧没有布局对象。</p>;
  const d=review.diagram,x=(value:number)=>d.x+value*d.scale,y=(value:number)=>d.y+value*d.scale;
  const label=(kind:BlockingEntityReview['kind'],id:string)=>review.entities.find(row=>row.kind===kind&&row.id===id)?.label??id;
  return <svg className="blocking-review-diagram" viewBox="0 0 600 400" role="img" aria-label={`${side==='before'?'左侧':'右侧'}完整布局 v${plan.version}；图上编号对应下方明细`}>
    <rect className="blocking-review-floor" x={d.x} y={d.y} width={plan.layout.floor.widthM*d.scale} height={plan.layout.floor.depthM*d.scale}/>
    <line className="blocking-review-axis" x1={x(plan.layout.axis.from.x)} y1={y(plan.layout.axis.from.y)} x2={x(plan.layout.axis.to.x)} y2={y(plan.layout.axis.to.y)}/>
    <text x={x(plan.layout.axis.from.x)+6} y={y(plan.layout.axis.from.y)-8}>起</text><text x={x(plan.layout.axis.to.x)+6} y={y(plan.layout.axis.to.y)-8}>终</text>
    {plan.layout.performers.map(row=>{const px=x(row.position.x),py=y(row.position.y),angle=row.headingDegrees*Math.PI/180;return <g key={row.character.id}>
      <line className="blocking-review-facing" x1={px} y1={py} x2={px+Math.sin(angle)*22} y2={py-Math.cos(angle)*22}/><circle className="blocking-review-performer" cx={px} cy={py} r="8"/><text x={px>560?px-11:px+11} y={py-11} textAnchor={px>560?'end':'start'}>{label('performer',row.character.id)}</text>
    </g>;})}
    {plan.layout.cameras.map(row=><g key={row.id}><line className="blocking-review-ray" x1={x(row.position.x)} y1={y(row.position.y)} x2={x(row.lookAt.x)} y2={y(row.lookAt.y)}/><circle className="blocking-review-camera" cx={x(row.position.x)} cy={y(row.position.y)} r="8"/><circle className="blocking-review-aim" cx={x(row.lookAt.x)} cy={y(row.lookAt.y)} r="4"/><text x={x(row.position.x)+(x(row.position.x)>560?-11:11)} y={y(row.position.y)-11} textAnchor={x(row.position.x)>560?'end':'start'}>{label('camera',row.id)}</text></g>)}
  </svg>;
}

/** Large bodies keep the original explicit full-value read and its digest/selector binding. */
export function SharedBlockingPlanReview({row,busy,objects,onRead}:{row:SharedCandidateDifference;busy:boolean;objects?:CandidateObjectPair|undefined;onRead?:(()=>void)|undefined}){
  if(row.collection!=='blocking_plans')return null;
  const deferred=row.before?.encoding==='base64url-json-utf8'||row.after?.encoding==='base64url-json-utf8';
  if(deferred&&!objects)return <section className="blocking-plan-review"><h4>站位／机位布局对照</h4><p>双方存在的完整布局原值尚未读入，读取后再展示俯视图与变化明细。</p><button type="button" disabled={busy||!onRead} onClick={onRead}>明确读取完整站位与机位对照</button></section>;
  const before=objects?(objects.before.present?objects.before.value:null):row.before?.encoding==='inline'?row.before.value:null;
  const after=objects?(objects.after.present?objects.after.value:null):row.after?.encoding==='inline'?row.after.value:null;
  return <BlockingPlanReview input={{id:row.id,kind:row.kind,before,after}}/>;
}

export function BlockingPlanReview({input}:{input:BlockingReviewInput}){
  const review=useMemo(()=>captureBlockingReview(input),[input.id,input.kind,input.before,input.after]);
  const [paging,setPaging]=useState<{review:BlockingReview|null;entities:number;sources:number}>({review:null,entities:0,sources:0});
  if(!review)return <p className="blocking-review-warning" role="status">完整原值无法组成同一布局对象的对照；请阅读完整 JSON，没有以局部正文补成布局。</p>;
  const page=paging.review===review?paging.entities:0,sourcePage=paging.review===review?paging.sources:0,changed=review.entities.filter(row=>row.change!=='same').length;
  return <section className="blocking-plan-review" aria-label="站位与机位完整布局对照">
    <header><span>BLOCKING / CAMERA REVIEW</span><h4>人物与视线，如何变化</h4><p>对象 {input.id} · 左侧 {review.before?`v${review.before.version}`:'无'} → 右侧 {review.after?`v${review.after.version}`:'无'}</p></header>
    <p>场地尺寸{review.floorChanged?'有变化':'相同'}，轴线{review.axisChanged?'有变化':'相同'}，人物／机位 {changed} 项变化，来源基线{review.basisChanged?'有变化':'相同'}。</p>
    <p>左右图使用相同米制比例，P 为人物、C 为机位，实线指向机位注视点，人物短线表示朝向。坐标是人工声明，不代表现场测量、实际取景范围或越轴验收。</p>
    <div className="blocking-review-pair">{(['before','after'] as const).map(side=><section key={side}><h5>{side==='before'?'左侧 / before':'右侧 / after'}</h5><Diagram review={review} side={side}/><Geometry plan={review[side]}/></section>)}</div>
    <h5>完整人物与机位明细 · {review.entities.length} 项</h5><p>编号仅对应本次完整对照中的对象身份；新增／移除和同名机位均按原 ID 区分。朝向 0° 向上，顺时针增加。</p>
    <div className="blocking-review-table"><table><caption>人物与机位的完整前后值</caption><thead><tr><th scope="col">对象与变化</th><th scope="col">左侧 / before</th><th scope="col">右侧 / after</th></tr></thead><tbody>{review.entities.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE).map(row=><tr key={`${row.kind}:${row.id}`} data-changed={row.change!=='same'}><th scope="row">{row.label} · {row.kind==='performer'?'人物':'机位'}<p><code>{row.id}</code></p><p>{changes[row.change]}{row.fields.length?` · ${row.fields.join('／')}`:''}</p></th><td><EntityValue row={row} side="before"/></td><td><EntityValue row={row} side="after"/></td></tr>)}</tbody></table></div>
    {review.entities.length>PAGE_SIZE&&<nav aria-label="布局人物与机位分页"><button type="button" disabled={page===0} onClick={()=>setPaging({review,entities:page-1,sources:sourcePage})}>上一页对象</button><span>{page+1}/{Math.ceil(review.entities.length/PAGE_SIZE)}</span><button type="button" disabled={(page+1)*PAGE_SIZE>=review.entities.length} onClick={()=>setPaging({review,entities:page+1,sources:sourcePage})}>下一页对象</button></nav>}
    <details><summary>固定来源与读集变化 · {review.sourceChanges.length} 项</summary><div className="blocking-review-pair"><section><h5>左侧来源</h5><Basis plan={review.before}/></section><section><h5>右侧来源</h5><Basis plan={review.after}/></section></div><p>这里比较两个原版本的固定来源，没有读取当前正式状态；相同 pin 不表示来源现在仍有效。</p>
      {review.sourceChanges.length?<><ol start={sourcePage*PAGE_SIZE+1}>{review.sourceChanges.slice(sourcePage*PAGE_SIZE,(sourcePage+1)*PAGE_SIZE).map(row=><li key={row.id}><code>{row.id}</code> · 左侧 {row.before===null?'未包含':`v${row.before}`} → 右侧 {row.after===null?'未包含':`v${row.after}`}</li>)}</ol><nav aria-label="布局来源变化分页"><button type="button" disabled={sourcePage===0} onClick={()=>setPaging({review,entities:page,sources:sourcePage-1})}>上一页来源</button><span>{sourcePage+1}/{Math.ceil(review.sourceChanges.length/PAGE_SIZE)}</span><button type="button" disabled={(sourcePage+1)*PAGE_SIZE>=review.sourceChanges.length} onClick={()=>setPaging({review,entities:page,sources:sourcePage+1})}>下一页来源</button></nav></>:<p>两侧来源读集的成员与版本相同。</p>}
    </details>
  </section>;
}

/** A single complete stored version, without presenting its entities as newly added changes. */
export function BlockingPlanSnapshot({plan}:{plan:BlockingPlan}){
  const review=useMemo(()=>captureBlockingReview({id:plan.id,kind:'add',before:null,after:plan}),[plan]);
  const [paging,setPaging]=useState<{review:BlockingReview|null;page:number}>({review:null,page:0});
  if(!review)return <p className="blocking-review-warning">完整布局无法呈现，请阅读原历史 JSON。</p>;
  const page=paging.review===review?paging.page:0;
  return <section className="blocking-plan-review" aria-label="完整正式布局正文"><h4>布局 v{plan.version} · 人物与机位</h4><p>米制坐标是人工声明；P 为人物、C 为机位，人物短线为朝向，机位实线指向注视点，朝向 0° 向上并顺时针增加。</p><Diagram review={review} side="after"/><Geometry plan={review.after}/>
    <div className="blocking-review-table"><table><caption>完整布局对象 · {review.entities.length} 项</caption><thead><tr><th scope="col">对象</th><th scope="col">原完整值</th></tr></thead><tbody>{review.entities.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE).map(row=><tr key={`${row.kind}:${row.id}`}><th scope="row">{row.label} · {row.kind==='performer'?'人物':'机位'}<p><code>{row.id}</code></p></th><td><EntityValue row={row} side="after"/></td></tr>)}</tbody></table></div>
    {review.entities.length>PAGE_SIZE&&<nav aria-label="正式布局对象分页"><button type="button" disabled={page===0} onClick={()=>setPaging({review,page:page-1})}>上一页对象</button><span>{page+1}/{Math.ceil(review.entities.length/PAGE_SIZE)}</span><button type="button" disabled={(page+1)*PAGE_SIZE>=review.entities.length} onClick={()=>setPaging({review,page:page+1})}>下一页对象</button></nav>}
    <details><summary>原固定来源</summary><Basis plan={review.after}/><p>完整读集保留在原历史 JSON 中，此处没有读取新来源。</p></details>
  </section>;
}

export function BlockingCandidateReview({entry,value,onReadFormal,onReadAdoptedVersion,readDisabled=false}:{entry:BlockingNativePending;value:WorkbenchCandidateDetail;onReadFormal?:()=>void;onReadAdoptedVersion?:()=>void;readDisabled?:boolean}){
  const issues=useMemo(()=>[...value.issues.map(row=>({kind:'问题',row})),...value.warnings.map(row=>({kind:'警告',row}))],[value]);
  const [paging,setPaging]=useState<{value:WorkbenchCandidateDetail|null;page:number}>({value:null,page:0}),page=paging.value===value?paging.page:0;
  return <section className="blocking-candidate-review" aria-label="实际站位与机位候选回执"><h4>实际布局候选 · {statuses[value.status]}</h4><p>{entry.context.screenplay.scene.title} · 原准备基线 {entry.command.expectedSnapshotRevision}/{entry.command.expectedWriteVersion} · 本回执读取快照／写版本 {value.snapshotRevision}/{value.writeVersion}</p>
    {value.status==='candidate'&&<p role="status">{value.canAdopt?'本次回执允许进入人工采用；请打开正式审阅页明确决定。':'本次回执不允许采用，请阅读实际阻止原因；原请求保留。'}</p>}
    {value.status==='adopted'&&<p>原候选已记录为 adopted；下方是该原回执的完整对照，不代表最新活动布局或来源。</p>}
    {value.status==='adopted'&&onReadFormal&&<button type="button" disabled={readDisabled} onClick={onReadFormal}>明确读取本场正式布局并对照原采用版本</button>}
    {value.status==='adopted'&&onReadAdoptedVersion&&<button type="button" disabled={readDisabled} onClick={onReadAdoptedVersion}>明确读取原采用布局的正式历史记录</button>}
    {value.blockingReasons.length>0&&<><h5>实际阻止原因</h5><ul>{value.blockingReasons.map(reason=><li key={reason}>{reason}</li>)}</ul></>}
    {value.differences.length?value.differences.map(row=><BlockingPlanReview key={row.id} input={row}/>):<p>本回执没有完整布局差异，没有把本地冻结稿显示为实际候选。</p>}
    <p>实际问题 {value.issues.length} 项／警告 {value.warnings.length} 项。</p>
    {issues.length>0&&<><ol start={page*PAGE_SIZE+1}>{issues.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE).map(({kind,row},index)=><li key={page*PAGE_SIZE+index}><p>{kind} · {row.code} · {row.where}</p><p className="blocking-review-text">{row.message}</p></li>)}</ol><nav aria-label="布局候选问题分页"><button type="button" disabled={page===0} onClick={()=>setPaging({value,page:page-1})}>上一页问题</button><span>{page+1}/{Math.ceil(issues.length/PAGE_SIZE)}</span><button type="button" disabled={(page+1)*PAGE_SIZE>=issues.length} onClick={()=>setPaging({value,page:page+1})}>下一页问题</button></nav></>}
    <details><summary>完整实际候选与原准备回执</summary><pre>{JSON.stringify(value,null,2)}</pre></details>
  </section>;
}
