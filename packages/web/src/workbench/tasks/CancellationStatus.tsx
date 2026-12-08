import type {GenerationCancellationView} from '@camery/ir/generation-cancellation';

const states={not_requested:'尚无取消请求',cancelled_before_send:'已确认未发送，取消在本地生效',requested:'取消请求已登记，远端未确认取消',completed_before_request:'原执行结果已先于取消请求确认'};
const late={none:'',awaiting_original:'继续等待原任务结果，不能据取消请求认定未执行。',outcome_unknown:'原执行结果仍未知，预算和并发凭据须依据原证据处理。',success_after_request:'取消请求后确认原任务成功。产物保留在原任务候选，既有采用项保持原样，需明确挑选和审阅。',failure_after_request:'取消请求后确认原执行失败或被拒绝；费用状态以原账本为准。'};
export function CancellationStatus({value}:{value:GenerationCancellationView}){return <aside className="generation-cancellation-status"><h5>{states[value.state]}</h5>{value.record&&<p>原取消键 {value.record.key} · 请求时间 {value.record.requestedAt}</p>}{late[value.lateResult]&&<p>{late[value.lateResult]}</p>}<p>当前连接不支持按单个远端任务撤回。取消请求、远端结果、归档和结算分别记录，不自动采用、退款或重复生成。</p></aside>;}
