import type {GenerationTaskSnapshot} from '@camery/ir/generation-tasks';
import {CancellationStatus} from './CancellationStatus.js';
import {ResourceEvidence} from './ResourceEvidence.js';

const executionNames={sending:'已登记发送阶段，远端结果待确认',not_sent:'确认未发送',rejected:'远端拒绝',submitted:'原远端任务已接收',unknown:'远端结果未知，保留原任务',remote_succeeded:'原远端任务成功',remote_failed:'原远端任务失败'};
const workerNames={queued:'等待执行',running:'正在执行',waiting:'等待原任务继续',reconciling:'原任务处于对账状态',succeeded:'执行工作流结束',failed:'执行工作流失败',cancelled:'执行任务已取消'};
function amount(micros:string){const value=BigInt(micros),fraction=(value%1000000n).toString().padStart(6,'0').replace(/0+$/,'');return (value/1000000n).toString()+(fraction?'.'+fraction:'');}
export function TaskDetails({value,online,disabled,forwarded,onRead,onCandidates,onExport}:{value:GenerationTaskSnapshot;online:boolean;disabled:boolean;forwarded:boolean;onRead:()=>void;onCandidates:()=>void;onExport:()=>void}){
  const {job,preparation,worker,progress,archive,budget}=value;
  return <article className="generation-task-details"><header><span>ORIGINAL TASK / 同一次生成</span><h4>{job.generationId}</h4><p>{online?'服务端只读快照':'文件中的历史观察，尚未在线重读'} · 观察时间 <time dateTime={value.observedAt}>{value.observedAt}</time></p></header>
    <p>原稿 {preparation.command.draftId} / 修订 {preparation.command.draftRevision} · 模式 {preparation.command.connection.mode.id} · 原种子 {preparation.command.seed}</p>
    <div className="generation-task-dimensions">
      <section><h5>执行</h5><p>{progress?executionNames[progress.state]:'尚无远端执行进度记录'}</p><p>{worker?workerNames[worker.state]:'尚无 durable 执行记录'}</p>{worker&&<p>已记录领取次数 {worker.attempts} · fence {worker.fence}</p>}{progress&&<p>进度修订 {progress.revision} · 更新 {progress.updatedAt} · 远端 ID {progress.remoteId??'尚未确认'}</p>}{progress?.state==='unknown'&&<p>结果未知须保留原 operation。本观察区只重读原快照，不重新提交。</p>}</section>
      <section><h5>产物归档</h5><p>{archive.complete?'原批次已完整归档':archive.errorCode?'归档未完成，已有原图保留':archive.manifestDigest?'原批次尚未归档完整':'原输出清单尚未固定'}</p><p>已归档 {archive.archived} / {archive.expected??'待确认'} · 规格匹配 {archive.matched}</p>{archive.retryAfter&&<p>服务端下次归档尝试时间 {archive.retryAfter}；本次读取不会触发归档。</p>}<p>远端成功与归档完整分别记录。正式采用仍经过候选审阅。</p></section>
      <section><h5>费用账本</h5>{budget.state==='not_recorded'?<p>原任务没有已登记的预算预占回执；不能据此认定免费或已退款。</p>:<><p>{budget.state==='held'?'原预算仍预占':'原预算已有结算记录'}</p><p>原预占 {budget.currency} {amount(budget.reservedMicros)}</p>{budget.state==='settled'?<p>已结算实际金额 {budget.currency} {amount(budget.actualMicros)}</p>:<p>实际金额尚未结算，不能用预占额代替账单。</p>}<p>原分配 {budget.allocationId}</p></>}</section>
      <section><h5>取消与恢复</h5>{value.cancellation&&<CancellationStatus value={value.cancellation}/>}<p>{value.actions.cancel?'可在下方明确固定原任务取消请求。':'当前快照未开放新的取消请求。'}{value.actions.reconcile?'原证据允许对账或原观察续做。':'当前快照未开放原任务对账。'}{value.actions.resumeArchive?'可在下方明确请求原批次归档续做。':'当前快照未开放归档续做。'}</p>{value.recovery?.reason==='original_receipt_required'&&<p>缺少可消费的原提交回执，结果仍需保留未知；不能据此重新提交模型。</p>}{value.recovery?.reason==='host_unavailable'&&<p>恢复宿主尚未就绪或已停止接收动作；仍可读取原记录。</p>}{value.recovery?.archiveLeaseActive&&<p>原归档租约仍有效，不抢占当前处理。</p>}<p>请在下方恢复区固定原条件并明确接续。动作确认不等于远端完成、归档完成或费用结算；移出本地观察与编辑撤销不取消任务或退款。</p></section>
    </div>
    {value.resourceEvidence&&<div className="generation-task-dimensions"><ResourceEvidence value={value.resourceEvidence}/></div>}
    <nav aria-label="原任务观察动作"><button type="button" disabled={disabled||!value.actions.readSnapshot} onClick={onRead}>只读重同步此原任务</button><button type="button" disabled={disabled||!online||!value.actions.readCandidates} onClick={onCandidates}>{forwarded?'此任务已设为下方候选读取目标':'将此任务设为下方候选读取目标'}</button><button type="button" disabled={disabled} onClick={onExport}>导出完整只读观察记录</button></nav>
    {!online&&<p>文件仅供阅读；须在原身份下重读服务端快照后，才能将其设为候选读取目标。</p>}
    <details><summary>原键、任务身份与完整快照</summary><p>原准备键 {preparation.prepareKey} · 原提交键 {value.submitKey} · 原 operation {job.operationId}</p><pre>{JSON.stringify(value,null,2)}</pre></details>
  </article>;
}
