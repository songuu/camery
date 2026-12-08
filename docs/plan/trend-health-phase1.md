# T1.14 采集器接收状态与滚动告警阅读

日期：2026-11-23。状态：源码开发，接续[每日趋势规则](trends-phase1.md)与已有热点数据阅读。认证安全、编辑器和外部验收后补；按用户要求未运行测试、验证或 CI。

## 独立于历史日报的状态快照

原 TrendDataPane 的 collectors/notices 继续表示日报生成时的历史快照，不随今天的推送变化。新增 TrendHealthPane 选择真实已保存配置后，明确读取服务器当前时间之前的接收状态；不重新发布或改写日报。

窗口固定为截至 asOf 的连续 24 小时，不冒充租户当地自然日。最后推送来自真实 batch.received_at，最后采集来自配置平台覆盖内实际 observation.collectedAt；两者不可互代。无推送阈值仍取最后接收或登记 enabledAt 中较晚者，按配置 inactiveAfterDays 的连续 24 小时计算。尚未触发阈值不表示上游在线，页面没有连接采集服务探活。

共享 projectTrendCollectorStatus 提取原日报采集器规则，日报保留原日界线、默认“当天”文案、采集器顺序和提示追加顺序；状态页使用“最近 24 小时”的窗口文案。实际 accepted/duplicate/rejected 计数、含重复的拒收率和原告警分别显示；没有窗口内计数时比率为 null，不冒充成功。配置没有采集器、覆盖内没有观察历史时明确提示证据不足，不能据此推断蓝海或市场没有内容。

## 真实只读来源与分页

PostgresTrendDigestStore.readCollectorHealth 在原 REPEATABLE READ 只读事务内读取实际配置／SHA／enabled、完整有界观测和批次摘要。沿原 tenant／collector／platform 条件及观测 SHA 校核；较早观测为健康阅读按 collector／item／platform／list／period／scope 各留 latest，并保留接收窗口内全部记录，避免漏掉旧榜单组或很旧但晚到的观察。日报及既有反同质化调用保留原默认选择方式。

复用原 20000 条历史／批次和 32 MiB 观测容量边界，超限明确失败。完整健康元信息另限 4 MiB；这些限制约束返回数据量，不承诺数据库历史扫描成本已有运行测量。容量超限和坏存储结构分开报告，不返回截断状态或“正常”。本轮不新增数据库表、迁移、凭据或授权。

新增 `@camery/ir/trend-health`：完整快照、请求和最多 20 采集器的状态页。首读时间由服务器固定，后续页携同一 asOf、expectedSnapshotDigest 和绑定 scope／session／配置的游标；每页重新读取同一截止并核完整快照摘要。数据或计划开关改变时冲突，须明确从第一页刷新，不把不同快照拼在一起。跨页并不是跨请求持有事务。

契约约束连续 24 小时、完整计数／比率、告警与阈值时间、采集器身份、分页偏移和总数。SDK 核原 tenant／project／subject、所选 configHash、固定时间／快照摘要和完整响应 SHA。配置目录完整响应最多 64 KiB、状态页最多 512 KiB，已有 HTTP 请求边界 32 KiB。

## API、运行时与界面

新增 `/api/v1/projects/:projectId/trend-data/health` 下三个既有 project:read 端点：GET capabilities、POST configurations、POST snapshot。它们读取同租户共享接收背景，不属于项目私有采集数据。旧 reader 没有 health 接线时能力明确关闭；现有 API reader runtime 复用同一 digest pool，冻结绑定 listConfigurations／readCollectorHealth 两个读口，没有新定时器或连接池。

热点页按原 scope 加载独立状态面板，显式读取配置、选择版本、读取状态和分页。完整 owner／client／generation 改变时重建会话；epoch、abort、实际配置及页指针隔离迟到回包，错误清旧状态。页面显示本页与全部采集器数量；没有自动轮询、抓取 URL、采集调用、令牌管理、模型运行或告警消息外发。

scheduleEnabled 仅说明已保存日报配置的开关，schedulerStatus 为 not_loaded；上游状态为 not_checked。该读取不确认工作器正在运行，也不确认真实权限配置、对接和告警已在本机生效。

后续已补[当前来源缺数、过期与晚到提示](trend-freshness-phase1.md)：三种时间分别计算，同一条目跨可比组去重，有效／过期／未来原因分开；同快照分页及完整摘要一并覆盖。它不改写原日报或归档，也不把日期有效性当成市场结论。

## 当前边界

本次为源码与进展更新。未运行测试、验证、类型检查、构建、CI、SQL、数据库、迁移、服务、浏览器、渲染或模型，未读取真实健康状态、提交或推送。T1.14 及完整阶段 1 仍待运行与外部验收。
