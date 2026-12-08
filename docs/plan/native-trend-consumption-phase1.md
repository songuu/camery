# T1.14 原生立项与剧本来源消费

本轮为已有趋势字面比对接入实际正式项目字段。按用户指示未运行测试、验证、数据库操作或 CI，未提交推送；本记录描述源码实现，不代表真实工作流已验收。

## 来源与边界

`NativeTrendApplication` 使用已登记的项目身份映射与现有 `ProjectReadStore.head`。调用方只提交原生对象选择、期望版本、明确范围和机制文字，不提交用来冒充项目内容的正文。宿主上下文中的项目和用户标识须由后续运输层解析；没有新增公开 HTTP/MCP 路由、认证或凭据配置。

| 阶段 | 实际来源 | 字段 |
| --- | --- | --- |
| proposal | development_plans | brief.idea 与 mainline 的 premise、central_conflict、stakes、progression、resolution |
| proposal | adaptation_plans | adaptation 的 logline、promise、central_conflict，recipe.collision 与六个季引擎文字字段 |
| screenplay | scenes | script_text |
| screenplay | beats | summary |
| screenplay | lines | text，保留四声音 kind |

计划字段与正式场景/台词分别标记，不把剧情概要当已定稿对白。旧 v0.5 项目没有开发计划集合时，proposal 列表为空，不伪造立项文本。screenplay 的分集归属通过真实 line → beat → scene → episode 关系解析；可按集筛选。本应用只读取正式 head；后续已通过独立 [候选趋势应用](candidate-trend-consumption-phase1.md) 接入原来源 reader，没有把候选冒充正式稿，也没有自动替代开发/审片 Agent 的语义审阅。

## 使用流程

1. `list(context, query)` 返回可选的固定字段、真实对象版本、文字长度和有限预览。清单按 collection/objectId/field 稳定排序，分页游标绑定用户、项目、快照与筛选；版本变化后不能继续用旧清单。
2. `text(context, query)` 读取该对象精确版本的片段，给出完整 `textLength`、本片段范围和 `nextOffset`。单次最多 10,000 个 UTF-16 单元，不切开代理对。预览和分段不冒充全文。
3. `analyze(context, command)` 从原生来源再次读取正文；一批 1–16 个不同机制必须实际出现在所选片段。超过单段上限的全文须明确给 range，不能静默只分析前一段。

三个方法均核对 snapshot/write 期望和对象版本，字段只从固定白名单分支取值，不接受任意属性路径。每条报告保留 native_head 来源类型、package/project、snapshot/write、对象 ID/版本、字段、片段范围和真实分集/声音类别。

## 证据与当前性

`PostgresTrendDigestStore.differentiateBatch` 在一个只读重复读事务内读取固定配置版本及真实趋势观测，所有机制共享该次证据快照；原单机制方法仍可使用，并复用同一实现。查询先限制在配置登记的采集器及平台，采用固定近 30 天截止窗口。

结果保留配置哈希、实际证据摘要、覆盖观察数与登记采集器/平台，不能把它解释为全市场覆盖率。同条目多次采集不增加不同作品阈值。单机制位置上限 100,000，整批结果最多 64 MiB；超限受控拒绝，不返回冒充完整结果的部分分析。

源原文位置同时保留两种坐标：底层 `segmentPositions` 相对所选片段，新增 `sourcePositions` 是加上片段起点后的原生字段 UTF-16 半开区间；趋势侧的来源字段位置保持不变。

分析完成后再读取当前原生 head，对所选字段标记：

- `current`：当次读取时对象版本、文字片段、完整长度、分集与声音类别仍一致；无关对象改动不会自动令该字段过期。
- `changed`：对象或相关来源已变化，报告仍绑定原版本，不迁移位置。
- `deleted`：所选对象当前已不存在。
- `unavailable`：无法确认最新来源；保留原版本报告，不声称仍然当前。

正式项目读取与趋势存储不是一个跨库事务；报告明确保存各自的版本与截止时间，并给出分析结束后的来源状态。该状态也不是永久锁定或未来当前性证明。

`humanDecision` 始终为 pending。达到不同条目阈值只产生字面重复线索、不能直接沿用的机制和差异建议；不自动拒绝立项、不更改剧本、不宣称原创，也不产生法律签核。

## 宿主组合示意

```ts
import {NativeTrendApplication,PostgresTrendDigestStore} from './trends/index.js';

const trends = new NativeTrendApplication({
  tenantId: pinnedTenantId,
  identities: projectHost.identities,
  reads: projectHost.reads,
  trends: new PostgresTrendDigestStore(trendPool),
});

// context 是宿主解析的 projectId/subjectId，query 的版本来自真实项目读取。
const sources = await trends.list(context, query);
// selectionCommand 只包含 sources 中的 selector 与所需范围；不接受正文冒认来源。
const fragment = await trends.text(context, selectionCommand);
// 明确要比较的机制后，由应用重新读取原生文字并批量取真实趋势证据。
const report = await trends.analyze(context, analyzeCommand);
```

示例未执行。候选来源已有独立内部消费代码，公开页面及 Agent 调用接续开发；认证、安全专项及运行验证按用户安排后补。[规则与调度](trends-phase1.md)、[采集接入包](../integrations/trend-intake/README.md)保持原范围。
