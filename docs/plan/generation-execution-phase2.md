# T2.14／LIN-008 发送状态、原回执恢复与进度读取源码

日期：2026-11-30。承接 [生成准备与提交账本](generation-ledger-phase2.md)，补充同一 `camery_integrations` 账本内的执行进度、不可变事件、可注册 durable 工作流和原提交回执恢复函数。没有启用实际 worker、调用 ComfyUI 或安装数据库。

## 发送前后分别落库

原 `external_operations` 保留不可变初始身份，新增 `operation_progress` 保存当前进度，`operation_events` 保存同一操作的原提交／查询回执；二者均在 integrations schema 内，不向 workbench link 复制执行状态。追加迁移 0002，未改 0001 原 SQL；显式迁移函数按连续版本及原 checksum 同事务安装，仍没有默认启动 DDL、角色 GRANT 或 built installer。

| 进度 | 含义与恢复 |
| --- | --- |
| `sending` | durable external step 已打开，SQL 发送标记先于 provider 请求提交 |
| `not_sent`／`rejected` | 确定未发送或明确拒绝，保存原原因，不当作远端执行失败 |
| `submitted` | 已有确切原远端 ID，后续仅观察这个任务 |
| `unknown` | 提交或查询结果未知；有原 ID 可查询，无 ID 保留待对账 |
| `remote_succeeded`／`remote_failed` | 观察到原远端终态，未声明媒体归档或正式采用 |

每次状态写入在同事务更新当前 revision、完整 record SHA 和不可变事件回执。事件键相同且内容不同明确冲突，事件原样恢复不把较新的当前状态回写成旧 revision。观察只从已有远端身份的 submitted／unknown 前推，终态不回退。revision 使用 PostgreSQL bigint 字符串。

## 原任务租约与早领取

durable `WorkflowContext` 新增原 claim 的只读 lease 快照，生产 worker 固定 tenant/task/owner/fence；字段保留可选以兼容旧自定义 context，新 generation 工作流明确要求存在。执行存储只使用这个捕获值，不读取并借用新 worker 的身份。

同一操作 mutation 先锁 job，再锁原 durable task，取得行锁后重新读取数据库时钟并核 owner／fence／running／完整 input／workflow／版本／maxAttempts。写入结束前再次核租约，过期即回滚；不把等待行锁前的时钟判断当作拿锁后的有效证据。SQL 事务内没有 provider 请求。

durable enqueue 与 relay ACK 之间，worker 可能已领取任务。此时允许 job 的 boundTaskId 暂为空，但必须在上述实际任务证据成立后同事务绑定原 plannedTaskId、更新完整 record／SHA 并写 sending，之后才能调用 provider。relay 后续 ACK 接受相同绑定；job→task 锁序与 ACK 的 job→task FK 顺序一致，避免仅因早领取耗尽 `maxAttempts=1`，也不分配替代任务。

## 工作流与断电恢复

`createGenerationWorkflow` 只返回待注册 handler，不创建或启动 worker。原 generation job、preparation、operation、请求摘要、连接 pin 及任务输入均须完整对应。首次 replayable configuration step 固定超时、轮询间隔和次数，后续宿主默认值变化不会改变原 timer 与 step 数量。

`generation.submit` 是 external step：先持久化 sending，再解析实际原连接，经必需的来源／输入／预算／并发宿主端口和数据库 lease gate 后，调用一次既有 Comfy adapter。提交结果先写 SQL 原事件，effect 才返回给 durable 完成该 step。连接在调用前不可用明确记 not_sent；结果未知且无 ID 会在原 external step 中报 unknown，任务进入原 durable 对账流程。

遇到已有 sending 标记时，先读原提交事件；有回执恢复原内容，没有回执只能保存 `RECOVERY_MISSING_RECEIPT`，不会自动再次 POST。原事件已写但 durable step ACK 丢失时，内部 `recoverRecordedGenerationSubmission` 核原任务、configuration checkpoint、external step 的位置／kind／fingerprint／idempotencyKey／完整 input，然后只把实际原回执作为 completed resolution 交还 durable。函数没有 retry resolution、provider 调用或新任务路径；没有可证明回执且无原 ID 时仍拒绝恢复。它是受信宿主函数，未开放公共写接口，也未在本轮调用。

已知原 ID 后，观察使用 replayable step；同事件已有回执时原样恢复，不再请求。sleep 的绝对时间由上一次已保存事件时间计算，重放不随当前墙钟改写 timer。每个原任务最多观察 120 次；到达配置上限返回明确 `observation_limit_reached`，只结束本次有界观察，不代表远端完成、取消或媒体归档，持续监测及后续执行仍需宿主接续。

## 只读进度接口

新增 `POST /api/v1/projects/:projectId/generations/progress/read`，命令仅原 generationId／1KiB，响应最多 32KiB，沿既有 Project authority／作者作用域读取。外层固定 job／operation／preparation／requestDigest／原 task，内层可为空；空表示尚无进度记录，不伪造发送或完成状态。

SDK 在首次 await 前捕获原 owner 和命令，核外层 scope／generationId 与内层每个原身份字段。接口仅读 SQL，不重编译、不绑定任务、不提交、不轮询 provider，也不提供认证绕过或恢复写入口。默认 runtime 仍需明确注入 execution reader、实际连接 resolver、预算／输入 gate、同库 store 及注册 handler；本轮没有默认接通真实出图。

## 静态审阅与未完成事项

领域／durable 恢复、数据库／锁与迁移、TypeScript／HTTP／SDK 三面只读源码审阅已完成。修复行锁等待跨过租约期限的窗口，以及 enqueue 后、ACK 前早领取任务的竞态；工作流配置另外保存原 checkpoint，避免恢复时安装默认值变化。没有用源码审阅代替运行证据。

后续已补显式连接注册、原生／文件输入读取、输入暂存／确认及服务装配源码，见[输入与连接记录](generation-inputs-phase2.md)。实际安装配置、预算／并发端口实现、默认启动接线、未知且无回执的人工证据对账、持续观察、下载／归档、候选挑选仍待开发。既有 workbench adopter GRANT／verifier 缺口及认证／安全专项继续后补。

未运行测试、验证命令、类型检查、lint、构建、评测、CI、CLI、脚本、SQL／迁移、服务、浏览器、HTTP、媒体／模型或 Git，未提交推送；实际编译、数据库、并发恢复和出图结果未知。
