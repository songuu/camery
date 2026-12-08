import type {TrendReviewCatalogItem,TrendReviewCatalogPage} from '@camery/ir/trend-review-catalog';

/** Catalog entries describe saved intent metadata, not current task or source states. */
export function TrendReviewCatalogPanel({value,disabled,onSelect}:{value:TrendReviewCatalogPage;disabled:boolean;onSelect:(item:TrendReviewCatalogItem)=>void}){
  return <section className="trend-review-start-catalog" aria-label="本人已保存审阅任务"><header><p>SAVED RESEARCH / ORIGINAL INTENTS</p><h3>从原任务继续阅读。</h3></header><p>本页 {value.items.length} 项，来自当前身份与项目的真实登记。排期是原定时间，当前运行、来源与费用状态需另读。</p>
    {value.items.length===0?<p>本页没有已保存登记。</p>:<ul>{value.items.map(item=><li key={item.taskId}><article><h4>{item.presetLabel??'原内部审阅任务'}</h4><p>{item.role==='development'?'开发审阅':'审片审阅'} · {item.sourceMode==='native'?'正式稿':'候选稿'} · {item.selector.stage==='proposal'?'立项计划':'剧本内容'} · {item.mechanismCount} 项机制</p><p>原定执行时间：{item.availableAt}</p><p>趋势配置：{item.configVersion}</p>{item.kind==='public_intent'?<button type="button" disabled={disabled} onClick={()=>onSelect(item)}>只读打开完整原命令</button>:<p>该任务没有公开创建的准备记录，仍沿原归档地址或交付文件阅读。</p>}<details><summary>原任务与字段身份</summary><p>{item.taskId} · {item.selector.collection}／{item.selector.field} · 对象版本 {item.selector.objectVersion}</p><p>登记摘要 <code>{item.registrationDigest}</code></p></details></article></li>)}</ul>}
  </section>;
}
