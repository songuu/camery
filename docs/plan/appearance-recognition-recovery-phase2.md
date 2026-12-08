# T2.3 已知付费识别日志尾部恢复

后续人审保存见[原识别观察人工审阅与集段变体计划](appearance-recognition-review-phase2.md)。以下保留本批恢复开发时的边界。

2026-11-25，接续[独立 worker 与原任务入口](appearance-recognition-worker-phase2.md)。本批新增原 paid decision 已记录、persist／finish 尚未结束时的显式恢复源码。没有运行 CLI、访问数据库或恢复真实任务。

## 恢复范围

现有 maxAttempts=1 不自动重发未知付费调用。新增 resume 只处理实际原 task 已 failed、原 paid external decision 已 completed 的日志尾部；不恢复 cancelled、succeeded、仍 running 的任务，不把 reconciling／unknown 改成可重试。

若进程退出后 task 尚为 running，仍沿既有 exact runTask 的租约失效处理形成真实状态，再明确观察／恢复。resume 不直接跳过活租约、伪造 failed 或从新 task 代替原请求。

## 原任务与完整额度

[内部 proof](../../packages/server/src/anchors/appearance-recognition-tail.ts)绑定完整 reference、原 taskId／expectedFence、从原 completed output 重建的 generatedDigest，以及原 decision key／fingerprint／完整 output fingerprint。fence 为重新排队和下一次领取预留两步安全整数空间。

[reader](../../packages/server/src/anchors/appearance-recognition-read.ts)复用现有 task-locked frame、完整 journal 与共享策略编译器，要求：

- 原 allocation 和 agent.bind 都 completed，原 input／policy／位置／idempotencyKey／fingerprint 一致。
- 实际 allocation 仍 held，且包含 state／confirmation 在内的完整值等于原 allocation；历史 journal 中的 held 输出不能代替当前实际额度。
- agent.0.decision 是实际 completed external result，真实 ModelReceipt／原模型、方法、输入输出／usage 与原 metering 一致，没有 running／unknown external step。
- usage 的已知数值或与 AgentRuntime 相同的未知 fallback 未超出原单次 reservation；报价超限返回人工处理，不借恢复绕过原预算。
- 纯粹从原响应重建完整 candidate 并重新匹配原 quote／coverage；不合规模型提案返回 RECORDED_PROPOSAL_INVALID，不自动 repair 或重发。
- persist 仅允许尚未打开、failed 或 completed 的原 replayable step，完整 input 必须对应该原 candidate。completed persist 必须有实际保存结果；实际保存结果也必须有原 persist 步，不能在恢复中补造日志。

已有实际 result 与原响应重建 candidate 必须完整一致，不能因当前 native source 推进而替换原文或抛弃已付费历史结果。预查只在内存重建，不保存 candidate 或完成缺失步骤；原模型配置和实际账本仍以原记录为准。

## 同一事务重核

`readKnownTail` 用只读 task SHARE 预查。`assertResumeInTransaction` 只使用 caller 已拥有的 client，在 DurableStore 的原 task UPDATE 锁内重新读取 actual frame／完整 journal，并匹配全部 proof；不 checkout、不另开事务，不探测或调用模型。

既有 `PostgresDurableStore.resumeRecordedTask` 再匹配原 workflow／version／input digest／failed fence、实际 completed external proof 和无未知 external。成功时只将同一 task 排为 queued、重置 failure_count 并增加 fence，写原 recorded_replay 事件；不清除 completed journal，不换任务键、run、来源或 allocation。

本批源码审阅曾指出已 settled allocation 可能被重新排队，已在公共 knownTail 判定中要求 actual held 与完整原 allocation 相等。预读和 UPDATE锁内 guard 共用该规则：若 settlement 先完成则拒绝恢复；若恢复先持 task UPDATE，原 task-first settlement 无法插入检查与排队之间。历史 progress／result 继续允许观察 settled，没有改为只展示 held。

## 显式命令与完整重放

[worker](../../packages/server/src/anchors/appearance-recognition-worker.ts)的可选 recovery 端口在构造时绑定方法身份。runtime 仍在任何 DB 操作前捕获完整 ref 并匹配受信 originals；关闭仍先拒新再 drain。

[CLI](../../packages/server/src/appearance-recognition-worker-main.ts)新增 `resume <absolute-original-reference.json>`。成功区分 queued_for_original_replay／original_replay_recorded；命令只重新排队，不立即运行。之后由单独明确的 run 遍历原 allocation／bind／decision 的 cached prefix，再保存或重放同一 persist，最终走原 finish。所有 completed 步仍须被遍历，不能 early return 一个已保存结果来绕过 Durable 的完整日志要求。

缓存 decision 不进入新 runner／sessionFor，因此没有新模型请求，不要求最新 native CAS 等于旧来源，也不从当前模型目录替换原 execution。未知调用、非完整 prefix、已结算额度、报价超限、无 completed paid decision 或不合规提案分别保留原状态并返回人工处理／不适用。没有通用 retry、自动 reconcile、队列扫描、预算释放／结算或原生采用。

## 后续与运行状态

人工审阅提交、正式造型候选与按集段变体继续开发；本批不是已完成阶段 2 的声明。恢复目前围绕实际 completed live paid decision，synthetic 或未知 provider 响应不会被制造为付费证明。

本批仅源码开发及一般／TypeScript／数据库源码审阅。未运行测试、验证、类型检查、lint、构建、CI、SQL／迁移、CLI、服务、worker、浏览器、实际配置／模型／预算／文件或网络操作，未提交推送。真实锁、断线、租约、恢复、识别与计费行为未知；认证／安全专项和指定外部验收继续后补。
