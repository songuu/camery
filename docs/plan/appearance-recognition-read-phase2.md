# T2.3 原识别进度与带证据结果读取

2026-11-25，接续[原执行与结果保存](appearance-recognition-execution-phase2.md)。新增实际任务进度、已保存观察／逐场覆盖／原文证据的有界读取协议、PostgreSQL reader、Project HTTP 和 SDK。没有请求真实服务或打开页面；runtime 配置、人审页面与变体准备继续开发。

## 实际一致观察

[执行存储](../../packages/server/src/anchors/appearance-recognition-execution.ts)新增内部 observeInTransaction，复用 caller 的同一 client，不 checkout、不 begin/commit；完整内部 frame 不向 HTTP 序列化。原 task SHARE 锁下读取实际 run、原 enqueue fingerprint、预算 allocation、已存结果及其真实 completed decision，原 load 行为沿用该路径。

[reader](../../packages/server/src/anchors/appearance-recognition-read.ts)在该锁内读取全部四步 journal，并用共享策略编译器比对 budget.allocate、agent.bind、agent.0.decision、appearance.persist-result 的原 input、kind、顺序／位置、idempotencyKey 和 fingerprint。查询 LIMIT 5 是检测超过四步的拒绝边界，不是悄悄截断日志。

completed allocation 对应原 launch 的 held 历史快照，当前 allocation 可已 settled；completed decision 核原 model scope／input／output／usage；completed persist 必须对应实际保存的结果。成功 awaiting_review 要完整四步与实际结果、原 task output 一致；blocked 不伪造 persist 或结果。普通 failed／reconciling 状态仍保留实际步骤观察。

进度区分 response_recorded 与 stored_proposal_and_completed_journal：模型响应被记录不代表逐字证据已匹配或结果已保存。live error 不允许 not_applicable；synthetic replay 的宿主预检可能合法记录 not_sent 等 error outcome，保持 AgentRuntime 的实际含义。

任务状态、fence／attempts、预算 held／settled／预占上限与账本确认 actual 取自同一锁内实际行。未知 model usage 保持 null，不估填价格；读到 settled 只证明 actual ledger row，不冒充 provider 实测或法务签核。observedAt 来自事务内数据库时钟，progress digest 对应完整本次正文，不输出伪百分比。

## 原结果与原文分页

[公开协议](../../packages/ir/src/appearance-recognition-read.ts)的 query 最多 16 KiB，response envelope 最多 512 KiB；固定完整 original reference，结果页还固定 expectedGeneratedDigest。source 元数据是原历史包／快照／写版本／人物／分集与 source/context 摘要；当前 native source、reviewState、nativeAdoption 均明确 not_loaded。

结果只读取实际 recognition_results 行及匹配 completed journal，不从本地回执或已有 raw model response 补写缺失结果。结果缺失返回 NOT_FOUND，摘要变更返回 CONFLICT，不换 ID、来源或原正文。

- observations：完整待审观察，包括 before／after、facets、summary 与逐字 quote／span；最多 50 行，并按预算缩小完整页，不截断某条观察。
- coverage：完整原选场顺序与实际 scene pin／label／sequence，每项观察仍仅属于原场；不把模型“未识别明确变化”解释为事实不存在变化。
- evidence：指定原 observationId 和 evidenceIndex，返回实际原 block 的 collection／id／version／field、场信息、speaker／lineKind、完整 quote／span，以及原 block 正文的 UTF-16 分页。页末不切代理对，下一页保持准确 start/end/total，不归一化空白或补写原文。

cursor 绑定完整 ref、generatedDigest、section／证据选择，以及原 source/context 摘要；limit 可改变但不能把位置用到另一个结果或原文块。metadata 与每行保持完整；单条仍超预算会报错，不用省略字段制造完整结果。

## Project 与 SDK 接线

ProjectApplicationOptions 新增可选 appearanceRecognitionRead 端口，缺失返回 SOURCE_POLICY_MISSING，不构造假数据。两个只读 body 接口为 `POST /api/v1/projects/:projectId/anchors/appearance-recognition/progress` 与 `.../result`，沿用 project:read，另以当前实际 business/native／user／author 映射核完整原 owner ref；不检查新启动开关，也不要求最新 native CAS 等于旧来源。

SDK readAppearanceRecognitionProgress／readAppearanceRecognitionResult 捕获完整 query，绑定 owner／ref／native target。进度核原 task 派生 ID 和完整正文摘要；结果核原 decision callId、generated/output digest、section、页长／唯一性／顺序和 evidence 选择。每次请求仍走实际服务边界，本地摘要不产生授权或已受理证明。

两个接口均不生成新身份、不写 source/run/result、不预占／结算、不调用模型／媒体，也不完成缺失提交。没有新 SQL migration 或部署授权变更。

## 尚未运行的部分

本批仅源码开发与只读代码／数据库源码审阅。未运行测试、验证、类型检查、lint、构建、CI、SQL、迁移、CLI、服务、worker、浏览器、实际模型／预算／配置／凭据／媒体／文件或网络操作，未提交推送。真实锁／分页、接口、模型与计费行为未知。runtime／CLI、原启动 pending 与进度／人审页面、显式已知尾部恢复及变体准备仍继续开发；认证／安全专项和指定外部签核继续后补，阶段 2 尚未完成。
