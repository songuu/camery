import type {TrendHealthFreshness} from '@camery/ir/trend-health';

const descriptions={no_collectors:'本配置未登记采集器，不能据此判断没有热点或市场机会。',no_history:'本次配置覆盖内未找到观察历史，趋势证据不足。',fresh_sources:'存在日期在有效期内的来源；这只说明记录日期，不代表增长、原创或上游在线。',all_expired:'当前可用条目均已过期，不能用这些旧来源支持当前热点判断。',future_sources:'当前条目的来源日期尚未到本次截止，未纳入有效来源。',mixed_ineligible:'只有过期或尚未到来源日期的条目，当前缺少有效来源。'} as const;
/** Collection, receipt and source dates answer different questions; none substitutes for another. */
export function TrendFreshnessSummary({value}:{value:TrendHealthFreshness}){
  return <section className="trend-freshness" aria-label="来源缺数与日期有效性"><h3>最近有新内容，还是旧数据刚刚送到？</h3><p className={value.state==='fresh_sources'?'trend-freshness-caption':'trend-health-warning'}>{descriptions[value.state]}</p>
    <h4>最近 24 小时的观测记录</h4><dl><div><dt>记录为新采集</dt><dd>{value.newObservations}</dd></div><div><dt>新接收观测</dt><dd>{value.receivedObservations}</dd></div><div><dt>其中晚到旧采集</dt><dd>{value.delayedReceivedObservations}</dd></div></dl>
    {value.observationsConsidered>0&&value.newObservations===0&&<p className="trend-health-warning">最近 24 小时没有采集时间落在窗口内的新观察。晚到推送和历史观察不算新采集，不能据此认定市场没有新内容。</p>}{value.delayedReceivedObservations>0&&<p>新接收中有 {value.delayedReceivedObservations} 条记录的采集时间早于本窗口，已单独计为晚到旧采集。</p>}
    <h4>不同条目的来源日期</h4><dl><div><dt>有效来源条目</dt><dd>{value.freshItems}</dd></div><div><dt>过期条目</dt><dd>{value.expiredItems}</dd></div><div><dt>未来日期条目</dt><dd>{value.futureItems}</dd></div></dl>
    {value.freshItems>0&&value.expiredItems>0&&<p>另有 {value.expiredItems} 个条目已过期，未计入有效来源。</p>}{value.freshItems>0&&value.futureItems>0&&<p>另有 {value.futureItems} 个条目的来源日期尚未到本次截止，未计入有效来源。</p>}
    <details><summary>来源日期、窗口与去重口径</summary><p>来源日期优先使用发布时间，缺少时使用采集时间。有效期为 {value.staleAfterDays} × 24 小时，起点 {value.staleBefore}，截止 {value.asOf}；截止时刻本身不纳入本次有效来源。</p><p>先在同平台、榜单、周期和范围内选择同条目的最新采集；跨组同一条目只计一次。任一组有有效来源即计为有效，否则有未来日期的计为未来，其余计为过期。共 {value.itemsConsidered} 个不同条目，本次有界历史纳入 {value.observationsConsidered} 条观测；观测数不等于条目数，也不等于含重复／拒收的推送计数。</p></details>
  </section>;
}
