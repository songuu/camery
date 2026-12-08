# T1.14 审阅运行结果交付

本轮增加真实运行终态的只读交付载荷，并让“趋势审阅”页展示 Agent 建议、业务阻塞及真实接收计数。按用户指示，未运行测试、验证、工作流、模型、数据库或 CI，未提交推送；不代表运行交付已验收。

## 服务端只读导出

`exportTrendReviewRun({journal,archive},trustedScope)` 从既有 DurableStore 读取实际 task 和 steps，不接受调用方提供的 receipt 或任务状态。

只有本版本趋势工作流的 task.status=succeeded 且具有完整运行回执时才构造交付。queued/running/waiting/reconciling/failed/cancelled 均不拼造完成文件，而返回 RUN_NOT_COMPLETE。Durable 执行结束和业务成功分开：正常返回的业务 blocked 仍可交付，用于解释阻塞及预算记录，不表示人工通过。

导出进一步绑定：

- task 的 tenant/task/workflow/角色与原任务协议。
- 原请求项目、来源类型、selector/版本/范围、配置、全部机制及阈值。
- 回执与归档的 tenant/project/task/subject、reportId、报告/配置/证据摘要及完整证据总数。
- 同任务 completed 的 budget.allocate journal 输出与实际 Agent pin。

预算币种、额度及 allocationId 来自原分配 journal，不从文件请求体或模型文字取值。`stateAtAllocation=held` 只描述原分配记录，receipt.settlement=held 表示本工作流未自动结算；都不是此刻项目余额或已付款证明。实际记账超过原配额、usageUnknown 或后续人工对账仍应由原预算宿主处理。

交付协议 `camery.trend-review-delivery/v1` 包含原任务、真实运行回执和原报告导出包；附规范化任务命令、运行回执及原 allocation 的摘要。原报告不会因包装交付而换 ID、改当前性或成为已采用稿。函数只构造载荷，不自行写文件、启动流程或开放公开入口。

```ts
import {exportTrendReviewRun} from './trends/index.js';

const delivery = await exportTrendReviewRun({journal:durable,archive}, trustedScope);
// 宿主在既有权限边界内把JSON作为文件交付；本例未执行。
// 大报告采用紧凑JSON序列化，避免美化缩进把文件膨胀到字节上限之外。
const fileText = JSON.stringify(delivery);
```

## 页面展示

“趋势审阅”保留原始报告、旧归档导出包支持，并新增读取交付文件。新文件使用 archive 中的同一报告和租户上下文，本地备注身份仍绑定原归档，不会因外层增加回执就另造报告。

运行面板分开展示：

- 文件记录的执行终态、业务 advisory/blocked 和原原因；不将 succeeded 显示成“人审通过”。
- 开发/审片角色、实际 Agent pin、步骤、记账 token/cost、usageUnknown 和初始配额。费用按整数微单位准确格式化，未将其声明为已付款。
- 实际日志接收的机制及逐机制匹配/位置 total/shown/unshown；与本页用户自己的展示 Set 分开。
- 模型自报数量独立展示，不替代真实计数。模型文字建议只显示原回执有值的内容，blocked 不补造建议。

所有内容都是文件快照，没有后台轮询或服务器重新确认。页面不提供采用、批准、结算或修改预算按钮，fullEvidenceReviewed=false / humanDecision=pending 保持原义。

文件上限调整为 64 MiB 加 128 KiB，为任务、回执及预算元信息留空间；原规则报告本身的容量上限不变。超限不能裁掉证据后仍称完整交付。

## 接续

真实 worker 启动、宿主文件下载/在线列表、人审交接及认证安全专项仍待配置和接入。本轮没有实际读取线上任务、调用模型或写入预算。阶段 1 保持未完成。

相关：[持久工作流](trend-review-workflow-phase1.md)、[完整报告阅读](trend-review-ui-phase1.md)、[Agent 工具](trend-agent-tools-phase1.md)。
