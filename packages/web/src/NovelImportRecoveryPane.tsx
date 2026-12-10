import {useEffect,useRef,useState} from 'react';
import {NOVEL_IMPORT_PLAN_BYTES,NovelImportPlanError,novelImportPlanMessage,novelImportOwnerMatches,readNovelImportPlan,exportNovelImportPlan,type NovelImportPlan,type NovelImportOwner} from './novel-import-plan.js';
import './novel-import-recovery.css';

interface Props{owner:NovelImportOwner;plan:NovelImportPlan|null;file:File|null;active:boolean;blocked:boolean;canImport:boolean;onResume:(plan:NovelImportPlan,file:File)=>void}
function PlanCard({value,label,props,onError}:{value:NovelImportPlan;label:string;props:Props;onError:(message:string)=>void}){
  const matches=novelImportOwnerMatches(value,props.owner);
  return <article><h4>{label}</h4><dl><div><dt>原文件</dt><dd>{value.file.title}</dd></div><div><dt>固定目标</dt><dd><code>{value.documentId}</code></dd></div><div><dt>方式 / 原开始修订</dt><dd>{value.mode==='new_source'?'原新建来源':'原追加已有小说'} / {value.initialRevision}</dd></div><div><dt>原租户 / 项目 / 用户</dt><dd>{value.owner.tenantId} / {value.owner.projectKey} / {value.owner.subjectId}</dd></div><div><dt>原文件字节 / 字符 / 批次</dt><dd>{value.file.bytes} / {value.file.characters} UTF-16 / {value.file.batches}</dd></div></dl>{!matches&&<p role="status">计划属于其他工作区，仍可导出留存；当前不能恢复写入。</p>}<p>这份计划没有服务端保存进度，不表示所有批次已完成。原目标不随当前阅读文档或“追加到当前小说”选项改变。</p><div className="novel-import-recovery-actions"><button type="button" className="button subtle" onClick={()=>{try{exportNovelImportPlan(value);}catch(problem){onError(problem instanceof NovelImportPlanError?novelImportPlanMessage(problem):'完整恢复计划导出未完成，请重试。');}}}>导出完整原恢复计划</button><button type="button" className="button subtle" disabled={!props.active||props.blocked||!props.canImport||!props.file||!matches} onClick={()=>{if(props.active&&!props.blocked&&props.canImport&&props.file&&novelImportOwnerMatches(value,props.owner))props.onResume(value,props.file);}}>按这份计划接续所选原文件</button></div><details><summary>完整原计划与文件摘要</summary><pre>{JSON.stringify(value,null,2)}</pre></details></article>;
}
export function NovelImportRecoveryPane(props:Props){
  const [imported,setImported]=useState<NovelImportPlan|null>(null),[reading,setReading]=useState(false),[error,setError]=useState(''),[manualOpen,setManualOpen]=useState(false);
  const alive=useRef(true),latest=useRef(props),epoch=useRef(0),loading=useRef(false);latest.current=props;
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;epoch.current++;};},[]);
  useEffect(()=>{if(!props.active||props.blocked){epoch.current++;loading.current=false;setReading(false);}},[props.active,props.blocked]);
  async function readFile(file:File){
    const captured=latest.current;if(!captured.active||captured.blocked||loading.current)return;const job=++epoch.current;loading.current=true;setReading(true);setError('');setImported(null);
    const current=()=>alive.current&&epoch.current===job&&latest.current.active&&!latest.current.blocked&&latest.current.owner.tenantId===captured.owner.tenantId&&latest.current.owner.projectKey===captured.owner.projectKey&&latest.current.owner.subjectId===captured.owner.subjectId;
    try{if(file.size>NOVEL_IMPORT_PLAN_BYTES)throw new NovelImportPlanError('PLAN_LIMIT');const bytes=new Uint8Array(await file.arrayBuffer());if(!current())return;const plan=readNovelImportPlan(bytes);if(current())setImported(plan);}catch(problem){if(current())setError(problem instanceof NovelImportPlanError?novelImportPlanMessage(problem):'未读到完整恢复计划，当前来源保持。');}finally{if(alive.current&&epoch.current===job){loading.current=false;setReading(false);}}
  }
  const controls={...props,blocked:props.blocked||reading};
  const hasActivePlan=Boolean(props.plan||imported||error||reading);
  const isOpen=manualOpen||hasActivePlan;
  return <section className="novel-import-recovery" aria-label="小说原导入计划恢复">
    <button type="button" className="novel-import-recovery-toggle" aria-expanded={isOpen} onClick={()=>setManualOpen(open=>!open)}>
      <span><small>RESUME ORIGINAL TARGET</small><strong>导入中断恢复</strong></span>
      <span className="novel-import-recovery-chevron" aria-hidden="true">{hasActivePlan?'有计划':isOpen?'收起':'展开'}</span>
    </button>
    {isOpen&&<div className="novel-import-recovery-body"><header><p>IMPORT / RESUME ORIGINAL TARGET</p><h3>中断后，仍沿原目标继续。</h3></header><p>恢复计划不含小说正文或访问凭证。请在上方选择“小说原文”和原文件，再明确使用这份计划；文件名称可以变，原字节与分批方式必须一致。</p><label className={`novel-import-file-btn${!props.active||props.blocked||reading?' is-disabled':''}`}><span>选择本地恢复计划（JSON）</span><input type="file" accept=".json,application/json" disabled={!props.active||props.blocked||reading} onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)void readFile(file);}}/></label>{reading&&<p role="status">正在读取恢复计划…</p>}{error&&<p role="alert">{error}</p>}{props.plan&&<PlanCard value={props.plan} label="本窗口最近的原导入计划" props={controls} onError={setError}/>} {imported&&<><PlanCard value={imported} label="已读文件中的恢复计划（尚未发送）" props={controls} onError={setError}/><button type="button" className="button subtle" disabled={!props.active||props.blocked||reading} onClick={()=>{setImported(null);setError('');}}>关闭文件计划预览</button></>}{!props.file&&<p>尚未选择可接续的小说文件。读取计划不会自动读取小说、选择目标或发送批次。</p>}<p className="novel-import-recovery-boundary">恢复沿原 batchId 和原文件内容从第一批重放确认，不换目标或跳过未知批次；发生版本冲突时仍需明确处理。计划只在本窗口保留，关闭前可导出。</p></div>}
  </section>;
}
