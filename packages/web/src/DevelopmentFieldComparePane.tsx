import {useState} from 'react';
import type {DevelopmentRunView} from '@camery/script/http';
import {developmentStageDraftKey,type DevelopmentReviewStage} from './development-stage-draft.js';
import {compareDevelopmentFields,type DevelopmentComparisonOutput,type DevelopmentFieldPair} from './development-field-comparison.js';
import type {CandidateFieldSide} from './shared-candidate-field-diff.js';
import './development-field-compare.css';

interface Props{detail:DevelopmentRunView;stage:DevelopmentReviewStage;draft:DevelopmentComparisonOutput|null;busy:boolean}
function FieldValue({side}:{side:CandidateFieldSide}){return side.present?<pre>{JSON.stringify(side.value,null,2)}</pre>:<p>这一侧原稿不存在该路径。</p>;}
function Raw({value,label}:{value:DevelopmentComparisonOutput;label:string}){const [open,setOpen]=useState(false);return <details onToggle={event=>setOpen(event.currentTarget.open)}><summary>{label}</summary>{open&&<pre>{JSON.stringify(value,null,2)}</pre>}</details>;}

export function DevelopmentFieldComparePane({detail,stage,draft,busy}:Props){
  const record=detail[stage],candidate=record.candidate,review=record.review,before=candidate?.output??null;
  const after=review?.status==='reviewed'?review.output:review===null?draft:null;
  const variant=review?.status==='reviewed'?'reviewed':'draft',key=developmentStageDraftKey(detail,stage),stageLabel=stage==='foundation'?'设定与主线':'分集地图',rightLabel=variant==='reviewed'?'实际已存人改结果':'当前本地编辑草稿（未保存）';
  const [stored,setStored]=useState<{key:string;stage:DevelopmentReviewStage;before:DevelopmentComparisonOutput;after:DevelopmentComparisonOutput;variant:typeof variant;value:DevelopmentFieldPair}|null>(null),[page,setPage]=useState(0);
  const result=stored?.key===key&&stored.stage===stage&&stored.before===before&&stored.after===after&&stored.variant===variant?stored.value:null;
  const available=!busy&&candidate!==null&&before!==null&&after!==null,changes=result?.status==='loaded'&&result.fields.status==='complete'?result.fields.changes:null;
  const pages=Math.max(1,Math.ceil((changes?.length??0)/10)),position=Math.min(page,pages-1),start=position*10;
  return <section className="development-field-compare" aria-label={`${stageLabel}原候选与编辑结果对照`}><header><div><p>DEVELOPMENT / FIELD COMPARISON</p><h3>{stageLabel}，逐字段看改动。</h3></div><button type="button" disabled={!available} onClick={()=>{if(!available||!before||!after)return;setStored({key,stage,before,after,variant,value:compareDevelopmentFields(stage,before,after)});setPage(0);}}>比较原候选与{variant==='reviewed'?'已存人改结果':'当前草稿'}</button></header>
    <p>左侧固定为本运行这一阶段的原候选，右侧为{rightLabel}；不受上方原始候选／编辑审阅切换影响。数组按原位置对照，不推断移动、合并或身份匹配。</p><p>比较包含完整正文与引用数组，审阅者、时间及拒绝理由单列保留，不计入正文差异。未完成输入沿原值捕获；对照不保存审阅决定，也不改变上游设定、原预算或采用状态。</p>
    {review?.status==='rejected'&&<p>该阶段只有拒绝决定，没有已存人改正文，不将未保存稿显示为 reviewed。</p>}{stage==='foundation'&&detail.origin?.foundation&&<p>这是原分支沿用的设定与审阅。当前对照不产生一份新的设定批准。</p>}
    {stored&&!result&&<p role="status">原阶段或编辑稿已经变化，旧对照已隐藏，请明确重新比较。</p>}
    {result?.status==='unavailable'&&<p className="development-field-warning">{result.reason==='limit'?`至少一侧超过${stage==='foundation'?'设定 32':'分集 64'} KiB 捕获预算，未显示截断比较。`:'至少一侧含无法捕获的原值（例如未完成的非有限数字），未用 null 或空值替代。'}原编辑输入保留。</p>}
    {result?.status==='loaded'&&<><dl><div><dt>原 runId / stage</dt><dd>{detail.runId} / {stage}</dd></div><div><dt>原 runDigest</dt><dd>{detail.runDigest}</dd></div><div><dt>原 candidate digest</dt><dd>{candidate!.digest}</dd></div><div><dt>右侧身份</dt><dd>{rightLabel}</dd></div>{review?.status==='reviewed'&&<><div><dt>原审阅人 / 时间</dt><dd>{review.actorId} / {review.at}</dd></div><div><dt>原 review digest</dt><dd>{review.digest}</dd></div></>}</dl>
      {result.fields.status==='unavailable'&&<p className="development-field-warning">字段遍历达到本地预算或无法形成完整结果，未展示部分差异；双方完整捕获值仍可在下方展开。沿用原比较器最多 20,000 个节点、1,000 处差异。</p>}
      {changes&&<><p role="status">完整正文共有 {changes.length} 处字段差异，每组 10 条。字段相同不代表通过审阅或已经采用。</p>{changes.length>0&&<><ol start={start+1}>{changes.slice(start,start+10).map(change=><li key={change.path}><header><code>{change.path||'""（阶段正文根）'}</code><strong>{{add:'新增',remove:'删除',replace:'改写'}[change.kind]}</strong></header><div className="development-field-values"><section><h4>原候选</h4><FieldValue side={change.before}/></section><section><h4>{rightLabel}</h4><FieldValue side={change.after}/></section></div></li>)}</ol><nav aria-label={`${stageLabel}字段差异分页`}><button type="button" disabled={busy||position===0} onClick={()=>setPage(position-1)}>上一组字段</button><span>{start+1}–{Math.min(start+10,changes.length)} / {changes.length}</span><button type="button" disabled={busy||position+1>=pages} onClick={()=>setPage(position+1)}>下一组字段</button></nav></>}</>}
      <Raw value={result.before} label={`本次捕获的完整原候选${stageLabel} JSON`}/><Raw value={result.after} label={`本次捕获的完整${rightLabel} JSON`}/>
    </>}
  </section>;
}
