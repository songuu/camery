# T2.3 原识别执行与结果保存

2026-11-25，接续[原请求与原子启动](appearance-recognition-launch-phase2.md)。补原任务工作流、精确派发工厂、实际执行来源／预算／日志读取和完成结果保存的源码。没有启动 worker、领取任务、调用模型或写入数据库；部署装配、进度／结果 API、人工审阅和变体准备继续开发。

## 同一执行策略与原调用身份

[策略编译器](../../packages/server/src/anchors/appearance-recognition-policy.ts)复用已登记的 appearance-recognizer Agent 和固定 appearance.recognize 方法，生成 AgentRuntime 与数据库日志读取端共同使用的 policy、binding、原 decision input 和 modelRequest。

task／Durable journal 输入只带原 reference，完整原文留在不可变 run；driver 内部将精确原 reference 解析为既定 model input。原调用 ID 为该 task 的 agent.0.decision 幂等键，requestDigest 仍指向实际 structured request，没有把正文塞进通用 Agent 的 128 KiB context 或 1 MiB Durable 输入。

执行复用 createBudgetedAgentWorkflow、AgentRuntime、createMethodDecisionDriver、MethodRunner 和 ModelSession。budget.allocate 重放的是原同 agent／share 的 allocation；没有为同一原 run 创建第二份预占。共享 metering 函数增加纯导出供保存端复用，不重新实现或修改计费规则。

## 新调用之前

[执行存储](../../packages/server/src/anchors/appearance-recognition-execution.ts)先从实际数据库读取完整原 run、原 task 和实际预算 allocation。task 行 SHARE 后核 workflow/version/maxAttempts/input/enqueue fingerprint，actual allocation 的不可变身份／预算／agent 必须对应原 launch。历史加载可保留 settled 状态，不能将它解释为允许新的付费调用。

只有新 decision 才会调用当前受信 canExecute 委托和 assertReady。assertReady 要求 live running 原任务、当前 held 原额度、实际 running decision 的 step position／idempotencyKey／完整 input／fingerprint，以及精确原 method request。随后在同一短事务读取当前 native project／package／双版本／principal，从实际原包重建完整 source，并再次比对原 sourceDigest。

事务末尾重查实际 lease，再释放全部数据库锁。session 必须与原 tenant／connection／mode／modelIdentity／evidence 完全一致；实际 MethodRunner 调用前再次确认当前 host 委托和 source/held gate。没有在模型 I/O 期间持有 native／task／budget 锁。来源与权限只能按这些边界观察，不宣称数据库与外部 provider 存在跨资源原子性。

## 真实完成与历史结果

[Node 识别内核](../../packages/script/src/appearance/node/generation.ts)新增已记录完成的候选重建和完整包捕获，不因此发起新模型调用。所有待审结果仍核完整原 source、固定 method、原 input/output digest、原 ModelReceipt 和逐字 evidence／完整 coverage；服务端另绑定原 call/connection/mode/model/evidence。

工作流只在 AgentRuntime 实际完成的唯一 decision span 后重建识别候选，经过 replayable appearance.persist-result 保存。新写保存端先在 await 前捕获完整输入，再取原 task UPDATE 锁：要求实际 completed decision 原 input／fingerprint、真实 finish output、相同 ModelReceipt 和共享 metered usage，以及实际 running 的 persist step、原 reference、position、idempotencyKey 和 fingerprint。末尾再次检查 lease，INSERT 后实际读回匹配。

同一原 run 的已有结果先按完整原体重放；不同正文拒绝。保存端不读取最新 native 源来否定已经完成的历史付费结果，不生成替代稿。来源推进不会改写原结果；最终只返回 awaiting_review，当前来源／预算仍明确 not_loaded，原生与媒体效果仍 not_requested。后续审阅必须另行读取当前依赖和实际权限。

读取已保存结果也要求对应实际 completed decision 仍匹配，不能从本地结果文件或缺失日志制造完成证明。结构／字面证据不合格、报价超限或 blocked 情况不产生“已审通过”结果；已有 completed decision journal 仍保留原响应和调用证据，不自动修复或重出。

## 精确 worker 与未知窗口

[worker 工厂](../../packages/server/src/anchors/appearance-recognition-worker.ts)固定 business tenant，在任何 get／claim 前拒绝外租户引用；先核实际原 task 的 workflow/version/maxAttempts/input，再仅调用 runTask。构造只登记 handler，不联网、不领取、不迁移。默认 30 秒 lease、15 分钟 run deadline、最多 8 个 journal 步骤；本协议实际顺序为 allocation、bind、decision、persist。

不提供 runOne、自动 reconciliation／resume、未知调用重试或替代任务。actual external decision unknown 仍由 Durable 进入原 reconciling 路径。maxAttempts=1 下，已完成 decision 但尚未完成保存／finish 时进程中断可能留下 failed 原 task；原 journal／结果继续保留，但本批未提供显式已知尾部恢复入口，不会把此窗口宣传为已自动恢复。

## 结果表与安装

[追加 migration 002](../../packages/server/src/anchors/appearance-migrations/0002-recognition-results.sql)为原 run 添加精确 origin 唯一约束，结果通过 tenant／project／run／runDigest／taskId 五列外键绑定它。结果为不可变完整提案，一 run 一行，不增加造型事实或 native adopted 标记。逻辑包上限 2 MiB，JSONB 物理表达另预留 8 MiB。

显式安装器保持 001 源不变，按连续 checksum 前缀只补缺失尾部，DDL 和版本登记同事务；没有实际调用或修改已部署权限。

## 当前证据边界

仅源码开发与只读代码／数据库源码审阅。未运行测试、验证、类型检查、lint、构建、CI、SQL／迁移、CLI、服务、worker、浏览器、模型、真实配置／凭据／预算／媒体／文件或网络操作，未提交推送。实际 policy／journal 匹配、并发／lease、预算、断线、provider 和结果行为均未运行验收。后续已补[进度／结果只读接口与 SDK](appearance-recognition-read-phase2.md)，runtime／CLI、原启动 pending 页面、人审／变体仍未完成；认证／安全专项及指定外部签核继续后补，阶段 2 尚未完成。
