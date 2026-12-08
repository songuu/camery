# T1.14 真实趋势审阅运行回执阅读

在真实规则归档页增加运行回执读取及完整交付下载，继续保留原离线文件工具。此记录描述源码开发；按用户要求未执行测试、验证、类型检查、构建、数据库、浏览器、模型请求、依赖安装或 CI，未提交推送、未启动服务。认证安全专项、编辑器验收、法务签核和设计伙伴确认继续后补。

## 真实任务与归档

入口固定页面实际选中的 taskId、reportId 和 reportDigest，tenant/project/subject 使用当前会话。应用先通过原 `archive.read` 读取本人任务的原报告，再读取 Durable task 与 steps；核对实际 workflow/version/request 和已完成的 `trend.host-plan` 中原 command、project、subject、native project。不会暴露原 host-plan、driver、任务错误或租约等内部字段，也不枚举其他人的任务。

真实 task 尚非 succeeded 时，只返回实际状态、attempts/fence 和原请求；receipt、完整交付引用与费用均不伪造。failed/cancelled 也属于没有可绑定本报告的成功终态交付，不称为仍在运行。

报告 ID 还必须对应原工作流 `trend.analysis` 的幂等键，避免把同 host task 范围下另一次临时分析误当成本运行报告。

真实 succeeded 时复用原 `exportTrendReviewRun`：读取终态 output、真实 `budget.allocate` 日志及原归档，保留原任务、请求、receipt、allocation 摘要和完整 `TrendReviewDelivery` 包装。返回结果必须绑定页面指定的同一个原报告及摘要，不以另一个成功运行替代。

## 费用与证据数量

运行终态 succeeded 与业务 advisory/blocked 分开。金额使用整数微单位，页面以 BigInt 格式化，不通过浮点舍入成另一金额；currency 沿用原 allocation。receipt 的 charged 表示日志所记费用，usageUnknown 仍明确保留，不把部分已知费用称为完整最终费用。

预算上限、stateAtAllocation/settlement 的 held 是当时日志快照。`budgetCurrentState:not_loaded`，没有查询当前余额、扣款、退款或结算结果。

Agent 工具实际返回的机制索引、matches/sourcePositions shown/unshown 来自原 receipt，模型自报数量另列，不用模型自述填补实际读取。`fullEvidenceReviewed:false`、humanDecision pending 不因打开页面或成功导出而改变；完整归档阅读也不是人已读证明。

## 页面与完整字节

回执由用户明确读取，不轮询、不入队、不重试任务，也不发起模型。切换报告、用户或摘要时清除旧回执并取消旧请求；同报告切换机制只改变展示选择。真实 task/receipt 与归档机制摘要直接展示，不伪造部分 `TrendReviewDelivery` 对象。

完整交付值保留 67,239,936 字节预算，与原交付导出一致。reportDigest 描述原规则报告，deliveryDigest 描述完整规范 JSON 字节，两者分开。游标绑定 owner/session/task/report/两类摘要；分块连续读取，下载保留完整字节、SHA-256、UTF-8、对象 JSON 与长度边界。

## 可选只读运行时

沿用 `CAMERY_TRENDS_READER_ENABLED=0` 默认关闭。原趋势归档连接保持 `CAMERY_TRENDS_READER_DATABASE_URL` 或 `_FILE`；Durable 日志使用独立可选 `CAMERY_TRENDS_READER_JOURNAL_DATABASE_URL` 或 `_FILE`。未提供日志配置时归档仍可用，运行回执能力关闭，不假定两个数据库相同。

两个池分别释放；日志 port 只消费 get/steps，没有 enqueue/claim/retry/cancel/settle、迁移或新 SQL。当前数据库配置、实际任务和页面交互均尚未运行验收，不判完整 T1.14 或阶段 1 完成。
