# T1.14 每日趋势简报与字面反同质化

本轮在 T1.13 接收存储之上写入每日简报规则、租户时区调度、不可变日报与制片收件箱存储、采集器状态、近 30 天字面比对代码。按用户指示，未运行测试、验证、数据库迁移、工作流或 CI，未提交推送。代码描述不代表运行验收，T1.14 及阶段 1 保持未完成。

## 实现入口

- `@camery/ir/trends`：日报配置、来源、分组、覆盖情况与提示契约。
- `packages/server/src/trends/index.ts`：规则引擎、字面比对、数据库端口、显式安装和 Durable 工作流工厂。
- `PostgresTrendDigestStore`：启动/停用配置版本、发布/重放、读取日报、分页制片收件箱、标记已读，以及真实观测上的 `differentiate` 只读方法。
- `createTrendDigestWorkflow` 与 `startTrendDigestSchedule`：复用现有 Durable 持久队列，不增加另一个定时器服务或进程内定时状态。

当前没有新增公开 API、MCP 网络服务或默认启用配置。T1.15 已补“趋势接入”离线页面，手动打开回执/日报文件展示快照；在线读取与宿主导出仍待挂载。认证、安全专项和部署安装后补。后续已补 [原生正式来源](native-trend-consumption-phase1.md) 与 [真实候选预览](candidate-trend-consumption-phase1.md) 两类内部消费，不接受正文冒认；公开页面及 Agent 自动调用仍待接入。

## 日报时间与恢复

`date` 表示租户当地的内容日，默认在次日当地 08:00 生成，例如 Asia/Shanghai 的 `2026-11-22` 报告在当地 `2026-11-23 08:00` 到期。观察的接收和采集时间均必须早于内容日结束；迟到执行使用原截止时间，不能纳入次日新增数据。

日界线根据 IANA 时区转换定位，不直接给上次运行时间加 24 小时。夏令时重复的投递时刻选择第一次出现；不存在的时刻顺延至当天下一有效分钟。整个日期被时区变更跳过时跳过该内容日。

每个 `tenant + date + config.version` 对应确定的任务与日报 ID。配置内容固定并存哈希，同版本不同内容或不同起始日拒绝；修改时区、时间或采集覆盖须使用新版本。停用旧版本后，已存在日报仍可读，不再发布新日报；重新启动须使用新版本，不暗中复活旧链。

日报与制片收件箱记录在同一数据库事务追加，唯一键约束投递身份。COMMIT 回应丢失时，代码路径按原 ID 返回原日报；工作流 journal 只存小型指针，不把完整日报塞进 1 MiB 日志。下一日任务在当日任务成功前入队；入队回应未知时重放同任务。首次引导在配置写入后中断，可用原配置、原起始日再次调用启动函数补入队。

运行仍需宿主注册工作流并运行现有 Durable worker；后续新增[独立日报宿主源码](../../deploy/trend-digest.md)，固定原配置和起始日，使用既有精确 runTask，不领取其他业务队列，本轮没有启动它。沿用 Durable 的失败次数和续跑语义，达到失败上限的任务需明确处理，不能把代码重试能力当作真实恢复验收。共享队列的宿主必须注册它会领取的所有 workflow，或使用既有精确任务分发，不应让只识别单一 workflow 的 worker 领取其他业务任务。

## 排序与缺数

覆盖范围来自该配置登记的采集器及平台，查询容量和旧记录选择也先限制在该范围内。每个条目除近期完整历史外保留较早最新观测，用来区分“无历史”和“只有过期数据”。

- 只在同平台、同榜单、同周期、同统计范围内按名次排序；未排名组按采集时间展示，不把不同平台播放量相加。
- 同条目同组使用最新采集观测，采集时间保留亚毫秒顺序，延迟送达旧采集不能覆盖新采集。
- 仅同组同条目有相隔 7–8 天的可比排名基线时产生 `momentum`，保留真实基线/当前采集时间。缺历史或未排名时为 null，并提示不能判断增长。
- 默认来源日期超过 30 天即不进入当期列表，来源日期取 `publishedAt ?? collectedAt`。当天无新采集、无历史、全过期、未登记采集器分别明确提示，不推断蓝海。
- 单组默认展示 20 条、最多 100 条，超出产生 `GROUP_TRUNCATED`；覆盖计数仍包含未展示条目，fresh/stale 按不同条目计数。
- 每条保留 URL、采集/发布时间、接收时间、榜单周期及统计范围。未抓取来源或调用模型确认数字。

采集器最近推送来自批次接收时间，不能用采集时间替代。日报提供最近推送、最近采集、当天 accepted/duplicate/rejected 计数、拒收率和无推送提醒；默认从最近推送或登记启用时间起，连续 2 个 24 小时无推送即提醒。后续已补历史日报快照阅读及[独立采集器接收状态页](trend-health-phase1.md)：后者明确读取最近连续 24 小时、同一截止快照下的状态，不把旧日报当成当前健康，也不探测上游在线。

## 近 30 天字面比对

`analyzeTrendDifferentiation` 为纯规则函数，`store.differentiate` 从指定租户及配置覆盖的真实观测中取证。调用方必须指定版本片段及在片段里实际出现的机制文字；对近 30 天标题、摘要、短引用做完全相同文字匹配，输出片段位置、来源字段位置、URL、日期和采集器。位置均为 UTF-16 半开区间。

默认 3 个不同 TrendItem 达阈值，同条目多次采集不充数。达阈值时给出不能直接沿用的机制及修改触发条件、目标、约束、代价的建议；未达阈值返回证据不足，不宣称原创。结果明确是字面线索，尚无模型语义比对、完整原文检索或法务判断，仍需开发/审片提出候选、人工决定。

## 安装和宿主组合

安装函数必须显式调用，顺序为已有 Intake 迁移、`migrateTrendDigests(pool)`，并准备既有 Durable 表；本轮没有执行这些操作。不自动建凭据、授予角色或开放入口。

```ts
import {DurableWorker,PostgresDurableStore} from '@camery/durable';
import {TrendDigestConfigSchema} from '@camery/ir/trends';
import {PostgresTrendDigestStore,createTrendDigestWorkflow,startTrendDigestSchedule} from './trends/index.js';

const config = TrendDigestConfigSchema.parse(pinnedHostConfiguration);
const store = new PostgresTrendDigestStore(pool);
const durable = new PostgresDurableStore(pool);
const worker = new DurableWorker(durable);
worker.register(createTrendDigestWorkflow(store, durable));
// 这只是宿主组合示意，不是已经启动的定时器。
// 首次启动和重启补偿应复用同一 firstDate；宿主另行负责实际 worker 分发与关闭资源。
await startTrendDigestSchedule(store, durable, trustedTenantId, config, firstDate);
```

配置例子见 [示例](../examples/trend-intake/digest-config.json)，不包含凭据且未执行。配置数据另限 256 KiB，以保持整个 Durable 命令低于日志预算。每次分析最多 20,000 条配置内历史观测和 20,000 个批次，原始与规范化观测合计最多 32 MiB；超限受控失败，不悄悄截断分析。字面位置总数超过 100,000 时同样拒绝，调用方应缩小片段或明确机制。

T1.15 已补 [采集器接入包](../integrations/trend-intake/README.md) 与离线快照页面；在线宿主消费仍待接入，之后按用户安排补认证、安全、运行验证及人工验收。
