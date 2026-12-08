# T1.6 / T1.7 / T1.8 · 制片逐集原生采用审阅接续

2026-11-24 接续 v2.1 阶段 1。本轮仅源码开发；依用户要求不运行测试、验证或 CI，认证与安全专项后补。

## 从已读采用回执进入审阅

原多集制片页已有“读取已审稿并带入质量／合规来源”，消费的是同一原编剧记录。本轮为实际已读到 changeId 与 scriptReceiptDigest 的集增加两个明确入口：读取采用证明后，前往已有质量报告或预审报告。

按钮先调用既有 qualityNativeSource／complianceNativeSource，只读重放当前原生采用及 handoff；不会把批次观察或 changeId 直接当作已取得证明，也不以编剧候选 ID 替代原生变更 ID。尚未读取／尚未采用／尚无回执的集不提供这条入口，原写作稿来源操作保持。

## 批次与真实来源逐项关联

新生产接续 helper 接收完整原 ScreenplayProductionRecord 与实际 API 结果，核同一业务租户／项目／读取人、nativeProject／package／episode、原 change／receipt、编剧 candidate／preparation／review 摘要。完整原结果使用既有 native reference capture 处理并保留，供后续查找绑定，不重建或缩减原证明。

原生目标身份与业务身份各沿既有协议核对应字段，不假设它们使用同一 ID。adoptedRevision 取实际重放结果，不从批次计数推算。四账可能在分别读取间从 pending 进入 ready，不要求新 handoff 状态字面等于旧制片观察；既有来源宿主负责实际当前性。

## 既有审阅页继续负责读取

App 使用原 navigateNativeQualitySource／navigateNativeComplianceSource 带入原生来源，审阅页复用既有 EditorialSourceRunsPane 比较原稿选择和历史 target／change／receipt。用户仍须明确查找、选择并读取原报告；质量当前消费证明继续由原专用入口另读。

本轮没有把合规历史记录宣称法律签核，也没有新增或伪造合规当前消费证明。制片 record 的 qualityReview／complianceReview 仍为 not_loaded，链路计数、四账就绪与阶段完成判断不变。

异步读取沿原 begin/current、实际所选 Item／loadedRecord、可见状态、scope/client／generation 生命周期；切批次或身份后的迟到结果不能导航。读取失败保留原批次，不改读另一候选或悄悄降为普通来源。

## 本轮边界

只增加页面接线和完整原来源绑定，无新 API、数据库、依赖、模型调用或 pending 家族；没有创建审阅运行、任务、采用或人审决定。

仅源码开发及源码阅读审阅，运行行为尚未验证。未运行测试、验证、类型检查、构建、CI、浏览器、服务、数据库或模型，未提交或推送。阶段 1 完整验收、认证安全及外部确认仍后补。
