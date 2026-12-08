import {useEffect,useMemo,useState} from 'react';
import type {WorkbenchCandidateDetail} from '@camery/ir/workbench';
import {shotStructureTargets} from '@camery/ir/shot-structure';
import {jsonEqual} from '@camery/ir/storyboard-native-match';
import type {ShotStructurePending} from './shot-structure-pending.js';

type Difference=WorkbenchCandidateDetail['differences'][number];
const names:Record<string,string>={shots:'镜头',shot_takes:'素材取用',panels:'帧槽位',audio_cues:'音频锚点'};
const statusNames:Record<WorkbenchCandidateDetail['status'],string>={prepared:'原意图待完成',candidate:'候选待人工采用',adopted:'原候选已采用',rejected:'原候选已拒绝',conflicted:'原候选冲突',unchanged:'原请求未产生变更'};
const reasons:Record<string,string>={SOURCE_STALE:'完整原来源已变化',SOURCE_UNAVAILABLE:'完整原来源暂不可用',READ_DEPENDENCY_CHANGED:'被读取的正式对象版本已变化',PREPARATION_INCOMPLETE:'原生准备尚未完成',REVIEW_PERMISSION_REQUIRED:'当前不能执行人工审阅决策'};
const PAGE_SIZE=20;
function changedFields(row:Difference){if(!row.before||!row.after)return [];return [...new Set([...Object.keys(row.before),...Object.keys(row.after)])].filter(key=>!jsonEqual(row.before![key],row.after![key]));}
function role(row:Difference,targets:ReadonlySet<string>){if(row.collection==='shots')return row.kind==='add'?'新镜正文':row.kind==='remove'&&targets.has(row.id)?'原镜头退役':'额外镜头改写';return names[row.collection]??row.collection;}
function version(body:Difference['before']){const value=body?.['version'];return typeof value==='number'?`v${value}`:'无';}

/** Only the adapter's fully matched actual ACK reaches this view; local planning is never presented as native migration. */
export function ShotStructureReview({entry,value}:{entry:ShotStructurePending;value:WorkbenchCandidateDetail}){
  const [collection,setCollection]=useState('all'),[page,setPage]=useState(0),[issuePage,setIssuePage]=useState(0);
  useEffect(()=>{setPage(0);setIssuePage(0);},[value]);
  const targets=useMemo(()=>new Set(shotStructureTargets(entry.command).map(row=>row.id)),[entry]);
  const counts=useMemo(()=>Object.entries(names).map(([id,label])=>({id,label,count:value.differences.filter(row=>row.collection===id).length})),[value]);
  const rows=useMemo(()=>value.differences.filter(row=>collection==='all'||row.collection===collection),[value,collection]),pages=Math.max(1,Math.ceil(rows.length/PAGE_SIZE)),shownPage=Math.min(page,pages-1);
  const visible=useMemo(()=>rows.slice(shownPage*PAGE_SIZE,(shownPage+1)*PAGE_SIZE).map(row=>({row,fields:changedFields(row),before:row.before===null?null:JSON.stringify(row.before,null,2),after:row.after===null?null:JSON.stringify(row.after,null,2)})),[rows,shownPage]);
  const issues=useMemo(()=>[...value.issues.map(row=>({kind:'问题',row})),...value.warnings.map(row=>({kind:'警告',row}))],[value]),issuePages=Math.max(1,Math.ceil(issues.length/PAGE_SIZE)),shownIssuePage=Math.min(issuePage,issuePages-1);
  const receipt=useMemo(()=>JSON.stringify(value,null,2),[value]),operation=entry.command.operation;
  return <section className="shot-structure-review" aria-label="实际镜头拆并差异"><h4>实际拆并回执 · {statusNames[value.status]}</h4><p>原准备基线 {entry.command.expectedSnapshotRevision}/{entry.command.expectedWriteVersion} · 本回执读取的正式快照／写版本 {value.snapshotRevision}/{value.writeVersion}。这些差异对应原候选，不代表页面正在读取最新正式正文。</p>
    <p>{operation.kind==='split'?'拆分':'连续合并'}原镜 {shotStructureTargets(entry.command).map(row=>`${row.id} / v${row.version}`).join('、')}。{operation.kind==='merge'&&<>明确字段模板 {operation.template.id} / v{operation.template.version}。</>}</p>
    {value.status==='candidate'&&<p role="status">{value.canAdopt?'本次回执允许进入人工采用；请继续打开正式差异页作决定。':'本次回执不允许采用；请阅读阻止原因，原请求仍保留。'}</p>}
    {value.blockingReasons.length>0&&<ul>{value.blockingReasons.map(reason=><li key={reason}>{reasons[reason]??reason}</li>)}</ul>}
    {value.shotStructure&&<p>宿主随原意图固定的子取用身份：{value.shotStructure.generatedIds.length} 项。每个实际新取用可在下方完整差异中读取；原分配证据保留在完整回执中。</p>}
    {!value.differences.length?<p>本回执尚无完整迁移差异；没有把本地新镜规划视为迁移结果。</p>:<><p>完整差异共 {value.differences.length} 项：{counts.map(row=>`${row.label} ${row.count}`).join('，')}。这里只对列表分页，每项前后正文完整保留。</p><label>差异类型<select value={collection} onChange={event=>{setCollection(event.target.value);setPage(0);}}><option value="all">全部实际差异</option>{counts.map(row=><option key={row.id} value={row.id}>{row.label} · {row.count}</option>)}</select></label>
      <ol start={shownPage*PAGE_SIZE+1}>{visible.map(({row,fields,before,after})=><li key={`${row.collection}:${row.id}`}><article><h5>{role(row,targets)} · {row.id}</h5><p>{row.kind==='add'?'新增':row.kind==='remove'?'移除':'修订'} · 原版本 {version(row.before)} → 候选版本 {version(row.after)}</p>{fields.length>0&&<p>变化字段：{fields.join(' / ')}</p>}<div className="shot-structure-review__bodies"><details><summary>完整变更前正文</summary>{before===null?<p>原候选基线中没有此对象。</p>:<pre>{before}</pre>}</details><details><summary>完整变更后正文</summary>{after===null?<p>此对象在本次候选中移除。</p>:<pre>{after}</pre>}</details></div></article></li>)}</ol>{!visible.length&&<p>本回执没有这类差异。</p>}<nav aria-label="拆并差异分页"><button type="button" disabled={shownPage===0} onClick={()=>setPage(shownPage-1)}>上一页差异</button><span>{shownPage+1}/{pages}</span><button type="button" disabled={shownPage+1>=pages} onClick={()=>setPage(shownPage+1)}>下一页差异</button></nav></>}
    {issues.length>0&&<section><h5>实际问题与警告 · {issues.length} 项</h5><ol start={shownIssuePage*PAGE_SIZE+1}>{issues.slice(shownIssuePage*PAGE_SIZE,(shownIssuePage+1)*PAGE_SIZE).map(({kind,row},index)=><li key={`${shownIssuePage}:${index}`}><p>{kind} · {row.code}</p><p className="director-plan-text">{row.where}</p><p className="director-plan-text">{row.message}</p></li>)}</ol><nav aria-label="拆并问题分页"><button type="button" disabled={shownIssuePage===0} onClick={()=>setIssuePage(shownIssuePage-1)}>上一页问题</button><span>{shownIssuePage+1}/{issuePages}</span><button type="button" disabled={shownIssuePage+1>=issuePages} onClick={()=>setIssuePage(shownIssuePage+1)}>下一页问题</button></nav></section>}
    <p>旧锚点取用仍保留原 target pin；新镜引用与帧槽位迁移不证明新素材可用。拆并不会自动生成媒体或采用候选。</p><details><summary>完整实际回执与固定分配证据</summary><pre>{receipt}</pre></details>
  </section>;
}
