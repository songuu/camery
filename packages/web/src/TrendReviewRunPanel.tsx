import type {ReactNode} from 'react';
import type {TrendReviewDelivery} from '@camery/ir/trend-review-delivery';
import './trend-review-run-styles.css';

function integer(value:number):string{
  return Number.isSafeInteger(value)&&value>=0?BigInt(value).toString().replace(/\B(?=(\d{3})+(?!\d))/g,','):'无法安全表示';
}
/** Cost is an integer number of millionths. Keep every recorded digit without floating-point division. */
function micros(value:number,currency:string):string{
  if(!Number.isSafeInteger(value)||value<0)return `${currency} 无法安全表示`;
  const amount=BigInt(value),whole=(amount/1_000_000n).toString().replace(/\B(?=(\d{3})+(?!\d))/g,','),fraction=(amount%1_000_000n).toString().padStart(6,'0');
  return `${currency} ${whole}.${fraction}`;
}
function RunMetadata({rows}:{rows:ReadonlyArray<readonly [string,ReactNode]>}){
  return <dl className="review-run-metadata">{rows.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}

/** A terminal task file and its business receipt remain historical records, separate from this reader's display progress. */
export function TrendReviewRunPanel({delivery,mechanismIndex}:{delivery:TrendReviewDelivery;mechanismIndex:number}){
  const mechanisms=delivery.archive.report.results.map((value,index)=>({index,mechanism:value.segment.mechanism,matchCount:value.matches.length,sourceOccurrenceCount:value.sourcePositions.length}));
  return <TrendReviewRunDetails task={delivery.task} receipt={delivery.receipt} mechanisms={mechanisms} mechanismIndex={mechanismIndex} source="delivery_file"/>;
}

export interface TrendReviewRunMechanism{index:number;mechanism:string;matchCount:number;sourceOccurrenceCount:number}
/** Render actual task and receipt records without constructing an incomplete delivery or inventing a report. */
export function TrendReviewRunDetails({task,receipt,mechanisms,mechanismIndex,source='delivery_file'}:{task:TrendReviewDelivery['task'];receipt:TrendReviewDelivery['receipt'];mechanisms:readonly TrendReviewRunMechanism[];mechanismIndex:number;source?:'delivery_file'|'task_journal_snapshot'}){
  const {agent,observations}=receipt,{budget}=task,limits=budget.allocated;
  const selected=mechanisms.find(value=>value.index===mechanismIndex),matches=observations.matches.find(entry=>entry.mechanismIndex===mechanismIndex),positions=observations.sourcePositions.find(entry=>entry.mechanismIndex===mechanismIndex);
  const exceeded=[agent.steps>limits.maxSteps?'步骤':null,agent.charged.tokens>limits.maxTokens?'token':null,agent.charged.costMicros>limits.maxCostMicros?'费用微单位':null].filter((value):value is string=>value!==null);
  return <section className="trend-review-run" aria-label="趋势审阅运行交付快照">
    <header className="review-run-heading"><div><p>WORKFLOW DELIVERY / {receipt.role.toUpperCase()}</p><h2>{receipt.role==='development'?'开发顾问':'审片顾问'} · 运行交付</h2></div><span className="review-run-pending">人工决定待定<br/><code>humanDecision: {receipt.humanDecision}</code></span></header>
    <p className="review-run-snapshot">{source==='delivery_file'?'以下是交付文件中的运行快照。本页没有向后台确认任务或预算此刻的状态。':'以下来自后台终态任务、原始分配日志与该归档绑定的读取快照。预算当前状态未另读，不是此刻余额或已付金额。'}</p>
    <div className="review-run-outcomes"><article><span>TASK / 工作流</span><strong>{task.status}</strong><p>任务记录成功结束。成功结束不等于人工审阅通过。</p></article><article data-blocked={receipt.state==='blocked'}><span>RECEIPT / 业务结果</span><strong>{receipt.state==='advisory'?'advisory · 顾问意见':'blocked · 业务受阻'}</strong><p>{receipt.state==='advisory'?'已生成绑定该报告的顾问意见，保留人工决定。':'本次业务输出受阻；以原始原因码为准。'}</p>{receipt.reason&&<code>{receipt.reason}</code>}</article></div>
    <div className="review-run-agent-line"><span>Agent 实际状态 <strong>{agent.state}</strong></span><span>记录步骤 <strong>{integer(agent.steps)}</strong></span><span>未知用量 <strong>{agent.usageUnknown?'true · 有':'false · 无'}</strong></span>{agent.reason&&<span>Agent 原因 <code>{agent.reason}</code></span>}</div>
    <section className="review-run-budget"><h3>初始任务配额与运行计量</h3><p>币种 {budget.currency} · 初始分配状态 {budget.stateAtAllocation} · 交付 settlement: {receipt.settlement}</p><table><caption>初始 hold 配额和实际 charged 记录</caption><thead><tr><th scope="col">计量项</th><th scope="col">初始配额</th><th scope="col">运行记录</th></tr></thead><tbody>
      <tr><th scope="row">步骤</th><td>{integer(limits.maxSteps)}</td><td>{integer(agent.steps)}</td></tr>
      <tr><th scope="row">Token</th><td>{integer(limits.maxTokens)}</td><td>{integer(agent.charged.tokens)}</td></tr>
      <tr><th scope="row">费用</th><td>{micros(limits.maxCostMicros,budget.currency)}<small>{integer(limits.maxCostMicros)} costMicros</small></td><td>{micros(agent.charged.costMicros,budget.currency)}<small>{integer(agent.charged.costMicros)} costMicros</small></td></tr>
    </tbody></table><p className="review-run-fineprint">费用按整数微单位精确展示，1 货币单位 = 1,000,000 costMicros。held 记录当时的初始 hold；这份回执未执行自动结算。当前是否已另行结算未读取，须由宿主另行核对。</p>
      {agent.usageUnknown&&<p className="review-run-attention" role="status">原记录存在未确认用量。charged 是{source==='delivery_file'?'文件中的':'原运行回执中的'}记录值；当前对账结果未读取。</p>}
      {exceeded.length>0&&<p className="review-run-attention" role="status">记录用量超过初始配额：{exceeded.join('、')}。保留原始数值，当前对账结果需向宿主另行读取。</p>}
    </section>
    <section className="review-run-observations"><header><h3>Agent 实际接收范围</h3><span>独立于本次页面展示进度</span></header><p>机制 {mechanismIndex+1}{selected?` · ${selected.mechanism}`:''}</p>
      {matches&&positions?<table><caption>真实工具步骤返回后按 index 去重的接收数量</caption><thead><tr><th scope="col">证据类型</th><th scope="col">完整总数</th><th scope="col">工具返回 / shown</th><th scope="col">尚未返回 / unshown</th></tr></thead><tbody><tr><th scope="row">来源证据行</th><td>{integer(matches.total)}</td><td>{integer(matches.shown)}</td><td>{integer(matches.unshown)}</td></tr><tr><th scope="row">创作片段位置</th><td>{integer(positions.total)}</td><td>{integer(positions.shown)}</td><td>{integer(positions.unshown)}</td></tr></tbody></table>:<p>原记录没有这一机制的接收范围。</p>}
      <details className="review-run-indexes"><summary>接收过元数据的机制 {observations.mechanismIndexes.length}/{mechanisms.length}</summary>{observations.mechanismIndexes.length?<ol>{observations.mechanismIndexes.map(index=><li key={index} data-selected={index===mechanismIndex}><span>{String(index+1).padStart(2,'0')}</span><code>index {index}</code></li>)}</ol>:<p>运行记录没有接收过机制元数据。</p>}<small>索引来自实际工具返回的机制页或该机制证据页，最多 16 个；不代表完整证据已返回。</small></details>
      <p className="review-run-fineprint">模型接收不等于已读。完整证据已审阅声明固定为 <code>fullEvidenceReviewed: {String(observations.fullEvidenceReviewed)}</code>。</p>
    </section>
    {receipt.advice&&<section className="review-run-advice"><p>BOUND ADVISORY / 待人工判断</p><h3>顾问意见</h3><div>{receipt.advice.advice}</div><h4>适用限制</h4><div>{receipt.advice.limitations}</div></section>}
    {receipt.modelClaims&&<details className="review-run-claims"><summary>模型自报数量 · 与实际接收记录分开</summary><RunMetadata rows={[
      ['自报审阅机制数',integer(receipt.modelClaims.mechanismsReviewed)],['自报选择证据行',integer(receipt.modelClaims.selectedEvidenceRows)],
    ]}/><p>这两个数量来自模型输出，未用于计算实际工具接收范围，也不构成人工已读或通过。</p></details>}
    <details className="review-run-binding"><summary>展开任务、Agent pin 与交付绑定信息</summary><RunMetadata rows={[
      ['任务租户',task.tenantId],['任务 ID',task.taskId],['工作流',`${task.workflow} · v${task.version}`],['运行角色',receipt.role],['任务尝试 / fence',`${task.attempts} / ${task.fence}`],
      ['初始 allocation',budget.allocationId],['Agent ID',agent.pin.id],['Agent 版本',agent.pin.version],['Agent digest',<code>{agent.pin.digest}</code>],
      ['任务命令 digest',<code>{task.taskCommandDigest}</code>],['运行回执 digest',<code>{task.runReceiptDigest}</code>],['初始分配 digest',<code>{task.allocationDigest}</code>],
    ]}/><p>{source==='delivery_file'?'这些字段来自本地交付文件；本页不会发起后台确认、批准、采用或预算结算。':'这些字段来自原后台任务终态、初始分配日志与归档快照；预算当前状态未另读，本页不触发模型、批准、采用或结算。'}</p></details>
  </section>;
}
