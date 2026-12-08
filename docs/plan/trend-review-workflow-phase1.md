# T1.14 持久趋势审阅工作流

本轮为已有趋势应用、Agent 工具和预算层增加可注册的 Durable 工作流组合。按用户指示，没有运行测试、验证、入队、工作流、模型、数据库安装或 CI，未提交推送。这里只描述源码路径，不能作为真实恢复或计费验收证据。

## 工作流与可信计划

`createTrendReviewWorkflow` 按角色返回 `camery.trends.review.development` 或 `camery.trends.review.screening`、版本 1。宿主向已有 DurableWorker 注册，部署和启动仍需后续配置；没有新增自动启动进程或替换原 Producer/worker 基线。

任务协议 `camery.trend-review-task/v1` 包含业务项目、角色和原分析命令。任务正文不是权限、预算或原生项目来源：`planFor(task)` 由宿主另行提供 project/nativeProject/subject、允许对象集合、allocationId 及任务/项目分配预算。命令项目/角色必须匹配计划，实际分析对象及候选 ID 必须在计划内。

每次恢复先使用既有会话解析及项目读取边界，不创建新账号、令牌或授权配置。Driver 由宿主提供：币种须匹配，模型绑定须属于当前租户及 balanced 层；live_model 必须提供原 ModelBinding 和 requestDigest，不能靠自报用量代替实际模型收据。后续新增 driverFor 的第三参实际注册表／Agent pin 及[固定任务宿主与真实模型组合](trend-review-host-phase1.md)，原 journal 字段保持。认证和安全专项仍按用户安排后补。

原命令、计划、Agent pin、driver 描述写入 `trend.host-plan` 的 journal 输入，恢复时变更这些内容会由既有 journal 阻止继续，不静默换源、换模型或改预算重跑。

## 执行顺序

1. 使用已有 `createBudgetedAgentWorkflow` 分配并 journal 预算 hold，保留原 allocation 身份。
2. 在模型之前，用任务原命令确定性生成完整规则分析并归档。没有模型参与这一步，工具也不能替换原 query。
3. 预分析与 Agent 再次调用 analyze 始终使用同一个 `trend.analysis` 调用键，返回同一份报告；read-report 只允许该报告，不另造“第二份本次报告”。
4. 向 Agent 提供实际归档指针，以及围绕真实机制位置的最多 2,000 UTF-16 单元原生片段。片段明确携带全字段长度、选区与绝对偏移，不冒充全文。
5. 通过已有有界 profile 运行 Agent。模型决策继续由原 AgentRuntime 的 external step、原调用 ID 和 ModelReceipt 处理；unknown 需要原机制明确对账，不自动重发。
6. 从真实 Durable steps 与 Agent spans 读取工具页，构建 journal 化的最终运行回执。

工作流仍受 [128 KiB Agent 上下文预算](trend-agent-tools-phase1.md) 约束，没有提升共享 Runtime 上限。输入只含小型指针与真实有界片段，大报告始终留在归档。

## 实际观察与模型自报

`trend.run-receipt` 只接受已完成的真实 read 工具 step：核对 tool pin、span 的 input/output digest、原 query、报告 ID，以及根据不可变归档重新投影的原页值。工具错误不贡献展示计数；重复页按实际索引 Set 去重。

回执为 `camery.trend-review-run/v1`，保留：

- 原报告/配置/证据摘要、真实源对象版本及捕获时来源状态。
- 实际 Agent pin、candidate/blocked 状态、原因、步骤、已计费 token/cost 与 usageUnknown。
- 每个机制的完整匹配/位置总数、实际展示与未展示数量；`fullEvidenceReviewed` 固定 false。
- 模型文字建议及独立的 `modelClaims`；模型说“看了多少”不会变成真实展示计数。

Agent 已 blocked 时保留原原因。输出 reportId 与实际归档不符时，业务回执为 blocked / REPORT_BINDING_MISMATCH，不传播未绑定建议；没有接收到任何机制摘要时为 blocked / NO_REVIEW_EVIDENCE。advisory 也只代表可供讨论的建议，`humanDecision` 始终 pending。

最终业务 blocked 可以是 Durable 任务的正常终态，不应由宿主当作进程故障反复拉起。工作流不采用、拒绝或改写剧本，不解决 Issue，也不自动结算预算；回执保留 held，实际终态结算继续用原宿主明确操作。

## 入队与组合

`enqueueTrendReviewTask` 复用既有 durable.enqueue，宿主必须保留原 tenant/task/availableAt 和任务内容。重试入队不能重新生成时间或 ID；同任务的不同请求仍由原 enqueue 冲突机制拒绝。

```ts
import {DurableWorker,PostgresDurableStore} from '@camery/durable';
import {PostgresBudgetLedger} from '@camery/agents/node';
import {
  createTrendReviewWorkflow,enqueueTrendReviewTask,PostgresTrendReviewArchive,
} from './trends/index.js';

const durable = new PostgresDurableStore(pool);
const workflow = createTrendReviewWorkflow({
  tenantId: pinnedTenantId, role: 'screening',
  ledger: new PostgresBudgetLedger(pool), journal: durable,
  archive: new PostgresTrendReviewArchive(pool),
  native: nativeTrendApplication, candidate: candidateTrendApplication,
  planFor: loadTrustedTaskPlan,
  driverFor: existingBalancedDriverFactory,
  resolveSubject: existingSessionResolver,
});
const worker = new DurableWorker(durable);
worker.register(workflow);
const queued = await enqueueTrendReviewTask(durable, {
  tenantId: pinnedTenantId, taskId: retainedTaskId,
  command: retainedTaskCommand, availableAt: retainedAvailableAt,
});
// 这是宿主组合示意，未执行。共享队列使用已有精确分发，避免领取未注册的别类workflow。
const task = await worker.runTask({tenantId:pinnedTenantId,taskId:queued.taskId},workerId);
```

示例所需 session resolver、可信计划、真实模型 Driver、预算定义及已安装表由宿主明确配置。当前没有启动实际 worker、调用模型、自动迁移或执行新角色/安全流程。

后续已有 [运行回执交付及阅读面板](trend-review-delivery-phase1.md) 代码、[固定清单宿主／真实模型运行时组合](trend-review-host-phase1.md)、[独立进程和部署配置源码](../../deploy/trend-review.md)与[持久登记目录](trend-review-registry-phase1.md)。在线新任务创建和实际文件交付仍待接入；认证、安全专项、运行验证及外部人工验收按用户安排后补。阶段 1 未完成。
