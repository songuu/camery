import type {TrendReviewProgress} from '@camery/ir/trend-review-progress';

const statusNames={queued:'排队中',running:'运行中',waiting:'等待中',reconciling:'等待对账',succeeded:'任务成功结束',failed:'失败',cancelled:'已取消'} as const;
/** Display only records actually returned by the owned original-command reader. */
export function TrendReviewProgressPanel({value,disabled,onArchive}:{value:TrendReviewProgress;disabled:boolean;onArchive:(value:TrendReviewProgress)=>void}){
  return <section className="trend-review-start-progress" aria-label="原审阅任务实际进度"><h4>原任务进度</h4>
    <p>登记、任务日志和归档分别读取，显示本次快照。当前预算状态与人工决定未另读。</p>
    {value.taskState==='not_configured'?<p>任务日志阅读尚未接入。原意图已保存，当前运行、报告与费用未知。</p>:value.taskState==='not_found_at_read'||!value.task?<p>本次在配置的任务日志中未找到原 taskId。这不能证明它从未执行，也不能据此换任务编号。</p>:<>
      <dl><div><dt>任务状态</dt><dd>{statusNames[value.task.status]} <code>{value.task.status}</code></dd></div><div><dt>尝试／fence</dt><dd>{value.task.attempts} ／ {value.task.fence}</dd></div><div><dt>日志中的可运行时间</dt><dd>{value.task.availableAt??'无排期值'}</dd></div><div><dt>原执行计划</dt><dd>{value.planState==='recorded'?'日志已有完成记录':'日志尚无完成记录'}</dd></div></dl>
      {value.task.status==='succeeded'&&<p>任务成功结束不等于人工审阅通过；顾问结果、初始配额和实际计量需在原运行回执中另读。</p>}
      {value.reportState==='not_recorded'?<p>原分析步骤尚无完成记录，本次未读取报告归档；不能据此认定没有发生执行或用量。</p>:value.reportState==='reader_unavailable'?<p>原分析已有完成指针，归档读取尚未接入。本次不提供未经读取的报告地址。</p>:value.report&&<div><p>已读取同一原命令的真实报告地址：<code>{value.report.reportId}</code></p><p>原归档时间：{value.report.createdAt}。完整证据、顾问意见与费用回执尚未在本页加载。</p><button type="button" disabled={disabled} onClick={()=>onArchive(value)}>带入报告归档地址，随后明确读取</button></div>}
    </>}
  </section>;
}
