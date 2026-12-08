# T1.10 / T1.14 原问题回答、信号回执与恢复基础

日期：2026-11-23。状态：源码开发，接续[原问题门阅读](trend-review-questions-phase1.md)。认证安全和外部验收后补；未运行测试、验证或 CI。

## 完整命令和原问题身份

新增 `@camery/ir/trend-review-answer`。回答命令保留完整原 start command、expectedRegistrationDigest、原 gateKey、expectedQuestionDigest、原选项中的 answer 和固定 signalId。signalId 按 tenant／project／subject／原 task／登记／门／问题摘要确定，不含所选答案、当前时间或新随机编号。同一原问题改答案或重试仍对应同一信号身份，已有不同答案须明确冲突。

应用先恢复本人真实 registry 和完整原命令保存回执，再读取原回答信号。历史信号存在时，沿实际 task input、workflow/version/maxAttempts、gate kind/status/output、canonical 原 Question、actor/value/createdAt 返回完整回执；先于新 answersEnabled、当前 gate 是否 waiting、当前 source、作者部署值或模型配置。原 start receipt 提取共用函数，字段与摘要保留。

新增保存沿既有 candidate:write，原回执确认沿 project:read，二者均保持原本人登记范围。新回答须用独立连接上的原 journal 核真实 host-plan／agent.bind／已完成 decision、实际 waiting gate、原问题摘要与原选项。不能凭浏览器带来的提示或选项代替数据库中的实际门。

## 一次信号与未知结果

写入复用 Durable.signal 的原任务行锁与事务：同 ID 同体重放返回，信号／门完成／原 task queued 同次提交，另一答案或不再等待明确冲突。应用只发送一次，随后只读原 signal；提交回应丢失但原信号已存在时可恢复同一回执，仍未确认时保留未知结果，不生成替代信号或任务。

回执带真实 createdAt、提交者、完整原问题和原 start receipt；摘要绑定完整回答命令。effect 表示原门已释放，taskCurrentState 与 budgetCurrentState 为 not_loaded，humanDecision 保持 pending。工作器随后可以继续原任务并使用原预算；这不构成当前运行完成、剧本批准、已收费终态或结算证明。API 不直接 runTask、调用模型、对账或结算。

原信号读取用单条 SQL 连接 signals／steps／tasks，通过完整 tenant／task／step 主键绑定同一读取快照；没有新表、迁移或授权。原私有任务、付费 external journal、预算 hold 和未知用量语义保持。

## 显式运行时与 API

同一 `CAMERY_TRENDS_REVIEW_START_` 前缀新增：

| 键 | 源码行为 |
|---|---|
| `ANSWERS_ENABLED` | 默认 `0`，独立控制新回答，不控制历史只读确认 |
| `ANSWER_DATABASE_URL_FILE` | 可选的独立原任务／信号连接，启用新回答时必须提供 |

明文 ANSWER_DATABASE_URL 拒绝，不回退到登记连接、原只读 journal reader 或管理员凭据。可以配置连接但保持 ANSWERS_ENABLED=0，用于旧回执恢复；该模式在 port 与应用均拒绝新 signal。API 自有可选 pool，失败与正常关闭均释放它及登记 pool；借用 reader 的所有权保持。

新增 answer-capabilities（GET project:read）、answers（POST candidate:write）和 answer-record（POST project:read）。写路由要求唯一 Idempotency-Key 严格等于 signalId。请求 64 KiB，完整回执 128 KiB；SDK 重算固定信号身份、回答命令、原 start command、回执、嵌套原回执和原 Question SHA。

## 浏览器命令与文件基础

新增 `trend-review-answer-pending.ts`，供后续固定根回答界面使用。冻结保留原 waiting 准备和明确所选答案，确定一次原 signalId；准备限 192 KiB，完整 payload／文件限实际 UTF-8 256 KiB。完整文件核命令／payload／原命令／原回执／Question／信号身份摘要，严格结构、fatal UTF-8 与 BOM 处理；导入始终 unknown，不触发请求。

后续已补[回答工作台与第 24 类窗口内 pending](trend-review-answer-workbench-phase1.md)：明确选择、固定后再提交、发送前保留 unknown、scope/client detach、文件恢复与原回执只读确认，再带回原任务进度。问题页仅明确带入准备，没有自动提交。

## 当前边界

上述为 API、SDK、恢复文件和界面接线源码。未执行配置读取、数据库连接、signal 或实际原任务；未运行测试、验证、类型检查、构建、CI、SQL、迁移、服务、浏览器或模型，未提交推送。原任务恢复的实际效果、人机流程及完整阶段 1 仍未完成。
