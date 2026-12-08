# T1.10 · 完整筛选范围预算汇总

2026-11-24 接续 v2.1 阶段 1。本轮仅源码开发；依用户要求不运行测试、验证或 CI，认证及安全专项后补。

## 全部匹配记录

在原预算目录的状态、实际 Agent pin.id、物理 Durable taskId 筛选旁，增加明确读取完整筛选范围汇总的操作。汇总和目录可以分别读取，但绑定同一 budgetDigest；手改筛选清旧页与旧汇总，原行下钻仍只带入实际 ID，须明确读取。换项目、身份、预算头或离开视图沿用原对象绑定、取消和请求代次处理。

汇总展示匹配 allocation 的总数、held 数、settled 数，以及 steps／tokens／costMicros 的 held 原预留、settled 宿主已确认 actual、used 额度计占。数值为规范十进制整数字符串，通过 BigInt 相加及精确格式化，不累计当前页，也不按当前已收到行数推算完整成本。Agent ID 范围仍可能覆盖该 ID 的多个实际版本。

只要 held 数非零，实际总额保持未知；settled 只是已确认部分，不用原预留补实际值。没有 held 时，只说明此原范围的宿主确认已覆盖全部匹配记录；支付、provider 账单和实际模型用量仍未加载。有效零匹配与未读取分别展示。全项目 limits／remaining／debt 保留在原预算头，不为子范围分摊。

## 只读调用链

新增严格 CrewBudgetRangeQuery／CrewBudgetRange 契约和 POST `/projects/:projectId/crew/budget/range`，复用原 project:read 授权与 budgetDigest 冲突处理。请求没有 cursor／limit；响应明确 coverage 为 all_matching_allocations，带原筛选、币种及范围来源，规范整数约束同时保留计数和 used 的组成关系。

原 BudgetReadStore 内部增加 aggregateOnly 模式。筛选 count 查询扩为同一 tenant／project／state／agent／task 条件下的 count 与 SUM，在只读 REPEATABLE READ 事务中，与全项目事件快照一起读取；范围汇总提前返回，不 JOIN 物理任务，也不读取分页行。原目录继续使用同一筛选参数、原排序、游标及 taskFingerprint／settlement digest 行读取。原头、目录公共响应和旧游标绑定不增加字段。

范围必须由实际 store.range 提供；未实现完整聚合的适配器返回明确不可用，不从 items 伪造全量。应用核原范围筛选与全量 total，公共契约核计数和加和；应用与页面共用原快照上界约束，无任务／Agent 子筛选时还核对应状态的完整汇总。SDK 绑定实际租户、项目、subject、摘要及全部筛选。范围汇总与已读目录 total 不一致时失效原头，不拼接不同范围或事件窗口。

没有新增写入、结算、确认、迁移、索引、角色变更、轮询或 pending 类别。原人工决策与未知结果恢复流程保持。

## 执行状态

未运行测试、验证、类型检查、构建、CI、浏览器、服务、数据库、SQL／EXPLAIN 或模型；未实际读取或汇总账本，未提交或推送。运行表现、编辑器验收、法务签核与设计伙伴确认后补，不据此判断阶段 1 已验收。
