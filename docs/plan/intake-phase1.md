# T1.13 趋势观测统一接收

2026-11-24 最新接续：[MCP stdio 宿主源码](intake-mcp-stdio-phase1.md)及[JSON／CSV 文件交付入口](intake-file-host-phase1.md)已补，各自显式配置、默认关闭，仍未构建或启动。下方早期 transport 待办保留为开发历史，运行验收及专用认证安全后补。

2026-11-24 装配接续：[HTTP 可选模块与 MCP 宿主注册](intake-host-phase1.md)已补 tenant-bound 共同宿主、主应用条件路由、受控回执与工具移除句柄；实际 resolver／专用凭据／MCP transport 及部署启用仍后补。下文保留早期适配开发记录，不以源码装配认定网络服务已启用；未运行测试、验证或 CI。

本轮写入 `camery.trend-signal/v1` 接收协议、统一应用、PostgreSQL 追加式存储，以及 HTTP、MCP、JSON/CSV 文件适配代码。遵照用户指示，未运行测试、类型检查、构建、数据库安装或 CI；本记录描述实现范围，不代表运行验收。认证、安全专项和公开挂载后补，T1.13 及阶段 1 尚未完整验收。

## 共同入口

- IR 契约：`@camery/ir/trend-intake`。
- 组合入口：`packages/server/src/intake/index.ts`，不增加包或安装依赖。
- HTTP 描述：`POST /api/v1/intake/signals`，MCP 工具名：`camery.submit_trend_signals`。
- JSON 文件携带完整 envelope；CSV 文件另传 `{collectorId,idempotencyKey,dryRun?}` 元数据。
- 四种适配均调用同一 `TrendIntakeApplication.submit(context, envelope)`；宿主必须提供上下文解析函数，`tenantId` 和平台范围来自宿主，不从批次正文取得。

当前只提供适配函数和路由/工具描述，未向现有服务注册公开入口，未创建采集器凭据、速率限制或授权配置。后续宿主接入须复用该应用，避免各入口分别实现幂等或去重。

```ts
import {TrendIntakeApplication,PostgresIntakeRepository,createTrendIntakeAdapters} from './intake/index.js';

// pool 与 resolveCollectorContext 由宿主注入，模块没有默认采集器身份。
const application = new TrendIntakeApplication(new PostgresIntakeRepository(pool));
const adapters = createTrendIntakeAdapters(application, resolveCollectorContext);
// 宿主后续完成认证后，再挂载 adapters.http / adapters.mcp 等入口。
```

## 批次与字段

每批 1–500 条，总 JSON 数据边界或文件上限 8 MiB。JSON/CSV 只接受 UTF-8，可有 BOM。结构错误或错误引号导致整文件拒绝；有明确行边界的字段错误保留该行位置，逐条返回原因。

观测至少包含平台、来源 URL、采集时间、标题、摘要。摘要最多 500 个 Unicode 码点，短引用最多 100 个；不接收原文正文。来源 URL 和截图只存引用，不发请求。时间要求带时区；规范化记录保留小于毫秒的来源精度，数据库时间索引用毫秒截断值，后续精确展示以记录字段为准。

指标数值使用最多 128 字符、小数最多 12 位的十进制字符串，避免浮点精度损失，并限制单条记录的存储体积；每项必须有 `name/value/unit/window`，`kind` 区分来源报数与采集器估计。排名必须同时提供正整数名次、榜单、周期和统计范围。缺失排名或指标不填零。

CSV 列名固定，必需列为 `platform,url,collected_at,title,summary`，其余列可省略：

```text
platform,external_id,url,collected_at,published_at,title,summary,quote,rank_position,rank_list,rank_period,rank_scope,metrics,tags,screenshot_urls
```

`metrics/tags/screenshot_urls` 单元格为 JSON；CSV 的双引号按双写转义。例子见 [JSON](../examples/trend-intake/batch.json) 和 [CSV](../examples/trend-intake/batch.csv)，内容均为虚构来源，默认 dryRun，仅供后续接入参考，未执行。

## 幂等、去重与不可变历史

批次键作用域为租户及采集器。同键同请求返回首次回执，保留首次时间和逐条结果；同键不同请求返回 `IDEMPOTENCY_CONFLICT`。哈希采用规范化字段，数组顺序保留，标签及指标顺序统一；`dryRun` 与幂等键本身不进入请求哈希。

TrendItem 在租户内按平台加外部标识，或规范化来源 URL 精确归并。URL 删除 fragment 与已列出的 utm 跟踪字段，保留其他查询条件，不做模糊标题合并。两个别名已经指向不同条目时逐条拒收，等待人工处理，不自动合并历史。

TrendSignal 是不可变观测。同采集器的相同规范化观测返回 duplicate；采集时间、排名、指标或内容改变会留下新观测。不同采集器可分别保留观测。原始已接收行与规范化记录分别保存，不覆盖旧观测或跨租户去重。

结果逐条返回 `accepted/duplicate/rejected`、对象 ID 或字段原因，并提供完整计数。accepted 表示接收观测，不代表来源数字已经核实，也不代表趋势已经进入创作选题。

`dryRun` 代码路径使用只读事务和批内模拟映射，不写条目、观测或回执，不消费新的幂等键。若已有正式回执，仍按原批次重放并标记 `replayed`；未持久化的模拟结果不承诺未来正式提交时状态不变。

## 存储与接续

`migrateTrendIntake(pool)` 是显式安装函数，调用方另行提供安装连接；适配入口不自动安装或授权。本轮没有调用安装函数。迁移分 `camery_intake` 批次/迁移记录与 `camery_trends` 条目、精确别名、观测；批次和观测在同一事务追加，以延迟外键衔接。正式提交使用租户事务锁串行化别名归并，dryRun 使用只读重复读快照。

后续已写入 [T1.14 简报核心](trends-phase1.md) 和 [T1.15 接入包](../integrations/trend-intake/README.md)，包含规则排序、字面差异化、缺数/无推送提示与离线页面。上述实现尚未运行真实采集器、请求外部 URL 或写入数据库，在线宿主挂载及认证仍后补。
