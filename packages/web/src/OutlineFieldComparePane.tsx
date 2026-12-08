import {useState} from 'react';
import type {OutlineOutput} from '@camery/script/outline/contracts';
import type {OutlineRunView} from '@camery/script/outline/http';
import {compareOutlineFields,outlineFieldLocation,type OutlineFieldPair} from './outline-field-comparison.js';
import type {CandidateFieldSide} from './shared-candidate-field-diff.js';
import './outline-field-compare.css';

type Variant='draft'|'reviewed';
interface Props{view:OutlineRunView;draft:OutlineOutput;active:boolean;busy:boolean;onLocate:(path:string,output:OutlineOutput,variant:Variant)=>void}
function FieldValue({value}:{value:CandidateFieldSide}){return value.present?<pre>{JSON.stringify(value.value,null,2)}</pre>:<p>该侧原稿不存在这个路径。</p>;}
function Raw({value,label}:{value:OutlineOutput;label:string}){const [open,setOpen]=useState(false);return <details onToggle={event=>setOpen(event.currentTarget.open)}><summary>{label}</summary>{open&&<pre>{JSON.stringify(value,null,2)}</pre>}</details>;}
export function OutlineFieldComparePane({view,draft,active,busy,onLocate}:Props){
  const review=view.review,before=view.candidate?.output??null,after=review?.status==='reviewed'?review.output:review===null?draft:null,variant:Variant=review?.status==='reviewed'?'reviewed':'draft',rightLabel=variant==='reviewed'?'实际已存人改结果':'当前本地编辑草稿（未保存）';
  const recordKey=JSON.stringify([view.runId,view.runDigest,view.candidateDigest,view.candidate?.digest??null,review?.status??null,review?.digest??null]);
  const [stored,setStored]=useState<{key:string;before:OutlineOutput;after:OutlineOutput;variant:Variant;value:OutlineFieldPair}|null>(null),[page,setPage]=useState(0);
  const bound=!!view.candidate&&view.candidateDigest===view.candidate.digest&&(review===null||review.candidateDigest===view.candidate.digest),available=active&&!busy&&bound&&before!==null&&after!==null;
  const result=stored?.key===recordKey&&stored.before===before&&stored.after===after&&stored.variant===variant?stored.value:null,changes=result?.status==='loaded'&&result.fields.status==='complete'?result.fields.changes:null,pages=Math.max(1,Math.ceil((changes?.length??0)/10)),position=Math.min(page,pages-1),start=position*10;
  return <section className="outline-field-compare" aria-label="五件套原候选与编辑结果对照"><header><div><p>OUTLINE / FIELD COMPARISON</p><h3>五件套，具体改了哪些地方。</h3></div><button type="button" disabled={!available} onClick={()=>{if(!available||!before||!after)return;setStored({key:recordKey,before,after,variant,value:compareOutlineFields(before,after)});setPage(0);}}>明确比较原候选与{variant==='reviewed'?'已存人改结果':'当前编辑草稿'}</button></header>
    <p>左侧为本 run 的原候选，右侧为{rightLabel}。比较完整五件套正文，包含配方、人物、节拍、分集、资产计划等；抽离判断理由和豁免决定不计入正文差异。</p><p>数组按原位置比较，不猜测移动或合并；本地字段对照不代替结构规则、人审、原生候选或局部采用。当前草稿中的未完成输入也按原值保留。</p>
    {!bound&&<p className="outline-field-warning">原候选与原人审摘要绑定不一致，未比较其他记录。</p>}{review?.status==='rejected'&&<p>该原记录为拒绝决定，没有已存人改正文，不制造一个 reviewed 版本。</p>}{stored&&!result&&<p role="status">原记录或编辑稿已变化，旧字段结果已隐藏，请明确重新比较。</p>}
    {result?.status==='unavailable'&&<p className="outline-field-warning">{result.reason==='limit'?'至少一侧超过原五件套 512 KiB 捕获预算，未展示截断比较。':'两侧原值无法形成可靠的本地比较。'}</p>}
    {result?.status==='loaded'&&<><dl><div><dt>实际 runId</dt><dd>{view.runId}</dd></div><div><dt>原候选 digest</dt><dd>{view.candidate!.digest}</dd></div><div><dt>右侧身份</dt><dd>{rightLabel}</dd></div>{review?.status==='reviewed'&&<><div><dt>实际审阅人 / 原时间</dt><dd>{review.actorId} / {review.at}</dd></div><div><dt>原人审 digest</dt><dd>{review.digest}</dd></div></>}</dl>
      {result.fields.status==='unavailable'&&<p className="outline-field-warning">{result.fields.reason==='limit'?'字段比较达到本地 20,000 个节点或 1,000 处差异预算，未展示不完整列表。':'未能生成可靠的完整字段列表，没有用部分列表代替。'}双方捕获的完整原值仍可在下方展开。</p>}
      {changes&&<><p role="status">完整正文共有 {changes.length} 处字段差异，每组 10 条；不表示结构通过或已采用。</p>{changes.length===0?<p>两侧正文字段相同；仍分别保留原候选与右侧身份，不推断人审状态。</p>:<><ol start={start+1}>{changes.slice(start,start+10).map(change=>{const location=change.after.present&&after?outlineFieldLocation(after,change.path):null;return <li key={change.path}><header><code>{change.path||'""（五件套根）'}</code><strong>{{add:'新增',remove:'删除',replace:'改写'}[change.kind]}</strong></header><div className="outline-field-values"><section><h4>原候选</h4><FieldValue value={change.before}/></section><section><h4>{rightLabel}</h4><FieldValue value={change.after}/></section></div>{location&&<button type="button" disabled={!available} onClick={()=>{if(available&&after)onLocate(change.path,after,variant);}}>在右侧定位：{location.label}</button>}</li>;})}</ol><nav aria-label="五件套字段差异分页"><button type="button" disabled={!available||position===0} onClick={()=>setPage(position-1)}>上一组字段</button><span>{start+1}–{Math.min(start+10,changes.length)} / {changes.length}</span><button type="button" disabled={!available||position+1>=pages} onClick={()=>setPage(position+1)}>下一组字段</button></nav></>}</>}
      <Raw value={result.before} label="本次对照的完整原候选五件套 JSON"/><Raw value={result.after} label={`本次对照的完整${rightLabel} JSON`}/>
    </>}
  </section>;
}
