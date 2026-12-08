# T1.14 趋势审阅固定任务宿主与真实模型接线

日期：2026-11-23。状态：源码开发；接续[持久审阅工作流](trend-review-workflow-phase1.md)。未执行任务、模型或验收。认证安全专项及外部验收后补，按用户要求未运行测试、验证或 CI。

## 固定任务与恢复

`trends/review-host.ts` 提供 createTrendReviewHost。可信 manifest 完整上限 2 MiB、1–100 个原任务，固定 tenant／project／subject；每项保留 taskId、原 command、原 availableAt、maxAttempts 和真实宿主 plan。plan 内的项目、作者、允许对象集合及两层预算须与该项一致；不含令牌、模型凭据、候选正文或伪审阅回执。

首次访问每项时复用 enqueueTrendReviewTask，以原 availableAt 和任务编号触发已有 enqueue 冲突规则。提交或回应未知后仍按相同参数恢复，不重算时间或生成新任务。registered 统计本轮已确认登记的项，包含恢复已有任务，不表示新创建数量。后续只 get 原任务；已确认的任务消失报错，不偷偷重建。

只精确 runTask，不调用共享队列 runOne。任务与完整命令、workflow／version／maxAttempts 绑定；failed、cancelled 和 reconciling 保留原编号等待明确处理，既有租约／重试延迟仍由 Durable 决定。cursor 有界轮转，单项失败不阻其他清单项，任务冲突作为 CONFIG_CONFLICT 呈现，不当成可重建的缺失记录。

成功只消费真实 Task.succeeded 与原业务回执，继续核 scope／owner／角色和原对象版本／候选／来源种类。业务 blocked 可以是正常成功终态，不触发新任务、再审或新收费调用。观察回调只给身份、实际状态和有界原因，不交出报告正文；回调失败独立计数，不改变业务恢复。

## 实际注册表与模型

原 workflow 的 driverFor(task,plan) 现在接第三参 `{agents,tools,agent}`，在实际两个只读工具和 Agent pin 注册后调用。旧二参回调可继续忽略新增参数，原 Agent 定义、工具 pin、host-plan journal 字段及任务协议保持；注册表对象不写入 journal。此参数使真实 createModelDecisionDriver 可以使用工作流本次的实际 profile 和工具，避免另建不匹配的注册表。

`trends/review-runtime.ts` 的 createTrendReviewRuntime 组合既有 DurableWorker、预算 ledger、真实 native／candidate 应用、archive、fresh resolveSubject 与 modelFor。每角色注册原工作流；modelFor 仅在原任务实际尝试时读取模型配置，新组合仅接受 live_model session，固定 balanced 层，不提供匿名身份、演示 Driver、合成结果或自动供应商回退。

实际决策继续使用 createModelDecisionDriver 的完整请求摘要和 ModelReceipt，原 AgentRuntime 的 external journal／未知结果对账不变。命令、plan、Agent pin 与 Driver 描述仍先写入原 trend.host-plan；预算 hold 在任何模型 decision 之前 journal 化。配置变化不静默重用付费结果，业务回执仍 humanDecision:pending、settlement:held，不自动结算或采用。

## 组合与交付

该运行时是内部依赖组合，无网络请求或启动副作用。下面只展示调用关系，未执行；所有端口及 trustedManifest 由已有部署提供：

```ts
const host = createTrendReviewRuntime({
  manifest: trustedManifest,
  workerId: originalWorkerId,
  durable: existingDurableStore,
  ledger: existingBudgetLedger,
  archive: existingTrendArchive,
  native: existingNativeTrendApplication,
  candidate: existingCandidateTrendApplication,
  resolveSubject: resolveExistingSession,
  modelFor: loadOriginalLiveModelPreset,
});
await host.run(shutdownSignal);
```

每轮默认最多访问 20 项，轮次间隔默认 1000 ms，均有界可配。runtime 的 runTimeoutMs 为 1000–600000、默认 300000；工作流 maxSteps 为 32，Agent 原 8 span 与 128 KiB 上下文边界保持。停止信号阻止新项，等待已经开始的原 runTask 及模型／journal 尾部收回后返回；不取消、重置或对账任务。

`host.readDelivery(taskId)` 仅接受清单内原任务，复用真实 terminal task、已完成 budget.allocate journal 和不可变报告 archive 的 exportTrendReviewRun。完整交付不从模型自报或 manifest 生成；未完成、错绑或缺证明会失败。该方法不写文件、不发送消息，落盘和人工打开仍由调用者明确处理。

所有连接池、Session 和来源端口均由调用者所有；应等待 run 返回再关闭，不由此组合擅自释放。后续已补[manifest 文件／环境配置与独立进程源码](../../deploy/trend-review.md)、[持久登记／动态目录](trend-review-registry-phase1.md)和[公开创建内核](trend-review-start-phase1.md)，复用现有来源与会话；API 部署与创建页面仍继续后续。不增加登录流程、自动迁移、授权或自动启动。

## 证据边界

本轮为源码实现。未运行测试、验证、类型检查、lint、构建、脚本、Git、SQL、数据库、迁移、浏览器、服务、模型或 CI，未入队真实任务、提交推送或交付真实报告。真实供应商、已有会话、恢复／计费和阶段 1 整体结果仍待执行验收。
