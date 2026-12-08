# T1.14 趋势 Agent 工具与报告归档

本轮编写开发/审片 Agent 可组合的趋势工具、报告持久化、分页契约及有界 Agent 配置。未运行测试、验证、工具注册、模型调用、数据库安装或 CI，未提交推送；不能据此声称 Agent 工作流已经跑通。

## 工具与原来源

`createTrendReviewTools` 返回两项既有 `HostTool` 类型工具：

| 工具 | 行为 |
| --- | --- |
| camery.trends.analyze | 调用真实正式稿或候选稿应用，归档完整规则报告，返回小型报告指针和总数 |
| camery.trends.read-report | 分页读取机制摘要、来源命中或原生字段位置，保留真实总数和续读位置 |

工具声明 read、零 token/cost 用量，不调用模型、不修改正式正文、锁、候选状态或采用记录。报告缓存属于读取产物，新增表只保存这类不可变分析。Agent 决策本身的模型预算仍由原运行时和宿主提供，不因工具免费而变成免费模型调用。

正式稿继续通过 `NativeTrendApplication`；候选继续通过原 owner-resolved preview 的 `CandidateTrendApplication`。工具输入只有选择、版本和机制，没有自报正文/preview/proof。候选不会变成已采用稿；报告的 source state 是捕获时快照，不是以后每次阅读时的当前性证明。

每次工具调用要求宿主提供解析当前会话的函数，沿用既有项目读取权限及 Agent task/object 绑定；没有匿名默认身份。工具固定 tenant/project/task/nativeProject，归档另绑定实际 subject。认证专项、新角色管理和公开入口仍后补。

## 归档与未知结果

`PostgresTrendReviewArchive` 通过 tenant/project/task/subject/原调用键唯一定位报告，记录请求摘要、报告摘要、范围及时间绑定。工具先查历史，再分析；同键不同命令冲突，同键原命令返回首份报告。回应丢失后按原工具调用恢复，不用新键制造第二份“同一次”报告。

分析在数据库事务之外运行。保存时用短事务和唯一键争取首份结果，并发相同调用可以重复免费计算，但只有一份报告成为原回执，其他调用读取它；不跨源读取持有归档连接，避免归档事务占满连接池后又等待来源连接。

`migrateTrendReviews(pool)` 为显式安装函数，依赖已有 `camery_trends` schema，本轮未调用。该迁移不改变已编写的 Intake / Digest 迁移校验和，不授予运行角色。

## 完整规则统计与有限证据阅读

规则引擎仍分析完整有界证据并保存全部结果，不把采样结果当全量扫描。归档契约 `@camery/ir/trend-review` 绑定源字段/版本、同一 30 天窗口、机制实际文字、不同条目计数和 UTF-16 绝对位置。

直接的 `projectTrendReviewPage` 默认一页最多 256 KiB、保留完整行；Agent 工具读页最多 28 KiB，整个工具输出另限 32 KiB。机制、趋势命中和源位置分别分页，非当前部分的数组为空。`nextOffset` 是规范十进制字符串，可原样作为工具的 `offset`；首屏省略。它为 null 只表示当前部分结束，不表示已经阅读其他机制或其他部分。

实际 AgentRuntime 的下一次决策请求上限是 128 KiB，所有已观察工具结果会累积。因此不能要求一个 Agent 循环读完大型归档。新增 `createTrendReviewAgentDefinition` 提供开发/审片两种固定只读 profile，`runTrendReviewAgent` 执行前核对该 profile 并计算真实初始请求大小：

- maxSteps 固定为 8 个 decision/tool span；最后可进行的决策之前最多积累 3 份工具输出。
- 输入另限 16 KiB，并要求实际初始请求加 `3 × 32 KiB + 8 KiB` 余量不超过 128 KiB；过大则明确拒绝，不提高公共 Runtime 限制。
- 建议一次生成报告、读取两页样本后给出建议；模型的 token/cost 上限和币种由宿主提供，工具币种须一致。
- 最终结构要求 `fullEvidenceReviewed=false`、`humanDecision=pending`，披露阅读样本数量、未读范围、缺数及来源时点，不能声称全证据审阅或自动采用。

大型报告的完整人工阅读仍通过归档分页；更多 Agent 阅读应拆成独立有界任务，明确交接证据和未读范围。归档默认不自动跨 task/subject 共享；另任务需重新生成自己的报告或由宿主显式交接资料，不能只换任务 ID 冒用原归档。

## 宿主组合示意

```ts
import {ToolRegistry,AgentRegistry} from '@camery/agents';
import {
  createTrendReviewTools,createTrendReviewAgentDefinition,runTrendReviewAgent,
  PostgresTrendReviewArchive,
} from './trends/index.js';

const tools = new ToolRegistry();
const hostTools = createTrendReviewTools({
  scope: pinnedTaskScope, // tenantId/projectId/taskId/nativeProjectId
  native: nativeTrendApplication,
  candidate: candidateTrendApplication,
  archive: new PostgresTrendReviewArchive(pool),
  resolveSubject: existingSessionResolver,
  currency: budget.currency,
});
const pins = hostTools.map(tool => tools.register(tool));
const agents = new AgentRegistry();
const definition = createTrendReviewAgentDefinition({
  role: 'screening', tools: pins,
  maxTokens: budget.maxTokens, maxCostMicros: budget.maxCostMicros,
  currency: budget.currency,
});
const pin = agents.register(definition);
// 宿主使用以上agents/tools及匹配balanced驱动创建runtime。
// 运行通过有界包装器，不直接绕过它调用runtime.run。
const result = await runTrendReviewAgent({agents,tools,runtime},pin,input,binding,workflowContext);
```

示例未执行。工具需要在原 Agent 定义中明确 pin，并给 task 实际原生 objectId；候选分析还需 candidateId 资源。后续已增加 [持久审阅工作流组合](trend-review-workflow-phase1.md) 和 [完整报告离线阅读页面](trend-review-ui-phase1.md)。现有 Producer/worker 的固定工具与内容基线未自动替换，真实注册启动、宿主配置与验收继续后补；在线列表与文件交付仍待接入。

相关：[正式源](native-trend-consumption-phase1.md)、[候选源](candidate-trend-consumption-phase1.md)、[简报与规则](trends-phase1.md)。
