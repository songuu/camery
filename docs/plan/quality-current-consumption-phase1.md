# T1.8 / T1.10 当前质量消费证明阅读

2026-11-23：源码开发记录。遵照用户要求，未运行测试、验证、类型检查、lint、构建、SQL／数据库、迁移、浏览器、模型或 CI；未提交推送、未启动服务或实际读取数据库。认证安全和编辑器、法务、设计伙伴确认后补，不判完整阶段 1 或真实质量闭环验收通过。

## 读取边界

接续[精确消息投递工作台](quality-exact-relay-workbench-phase1.md)，把原 PostgresQualityStore.consumeCurrent 接入既有 editorial 应用和页面。历史报告的 sourceStatus:historical_integrity 保持；只有用户明确操作才另行请求当前消费证明，不以报告头的状态、投递 ACK 数量或人类归并回执替代原生完整证明。

复用已有 quality 实例和数据库池，无新表、迁移、SQL、写开关、角色或认证流程。可选 consumeCurrent 端口缺失时 capabilities.canReadQualityConsumption:false，旧能力响应缺字段按 false 解析。既有 project:read 和原 quality:read 范围继续适用。

新增 POST `/api/v1/projects/:projectId/editorial/quality-consumption`。请求携真实 runId、expectedRunDigest、expectedReportDigest。应用先读取同一原报告窗口，要求 reviewed_candidate，再调用原 native 方法；绑定完整 proof 的原 key、run／state／最后周期／source、三阶段摘要、理由集合摘要及原 digest。调用结束后重读同一报告窗口，拒绝读中来源、状态或理由集合变化，不用只核 stateDigest 代替理由集绑定。

原 consumeCurrent 仍先核当前来源、释放来源事务后读原逻辑 anchor 和全部原共享 Issue／历史 Question，再核完整覆盖并回到来源／run 锁下重查。此轮不改变原方法、事务、锁、共享重放或预算逻辑。不存在原 anchor 或完整共享记录时沿原方法失败；读取路径不自动创建 anchor、修复消息、重投、回答或重跑模型。即使报告零问题，也不能用空计数替代原方法要求的共享证据。

## 公共证明与页面

新增严格的 query／原生 proof／公共 response 契约，32 KiB 独立限额，不截断、不把完整值当小引用。公共响应附当前 subject、报告窗口与原来源信息，同时保留原生 proof 的原字段及 digest。浏览器另行绑定 scope／查询窗口并重算完整 proof SHA，页面再与所选报告的最后来源核对。

页面不自动读取，也不创建第 20 类写 pending。scope／客户端／报告窗口变化重挂纯读取 session；active／blocked／能力变化取消旧读取并清除旧 proof，父人审命令与锁保持。读取本身不取得父页写锁；如父页发生人类处置或重新读取，旧响应不能成为新窗口证明。冲突会清失效报告，具体错误留在父页，不因子页卸载而消失。

完整证明可展开并导出 JSON 只读副本。sharedItems 是实际覆盖的原共享消息总数，包含 Issue 与历史 Question，不等于当前未处理问题数量。sourceStatus:current_at_read、sharedStatus:complete_records_at_read、validity:snapshot_at_read 明确只说明本次读取窗口；后续正式操作仍须沿原生条件重新读取，导出副本不是长期授权凭证。

nativeAdoption:not_loaded、mediaQualityVerified:false、legalClearance:false 保留。文本 reviewed_candidate 不表示已采用剧本、真人交接、成片质量或法务通过；未取得证明也不推断付费任务或投递从未发生。所有运行和验收证据仍待后补。
