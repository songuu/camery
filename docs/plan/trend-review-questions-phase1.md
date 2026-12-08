# T1.10 / T1.14 趋势原任务提问与等待门阅读

日期：2026-11-23。状态：源码开发，接续[原任务与报告进度阅读](trend-review-progress-phase1.md)。认证安全和外部验收后补；按用户要求不运行测试、验证或 CI。

## 沿原任务读取真实问题

AgentRuntime 可在已付费决策返回 question 后，把原问题写入同一 Durable gate，等待明确答案。已有趋势进度页只显示 waiting 等任务状态，没有展示这些实际问题。新增 `POST /api/v1/projects/:projectId/trend-review-start/questions`，输入完整原公开命令，先从真实本人 registry 恢复保存回执，再读原 task／host-plan／steps；不枚举别人的任务或按模型自报地址读取。

共享 loadRegisteredTrendReviewJournal 提取原进度读取中的同一任务、完整命令、原 maxAttempts、plan 和 preparationDigest 约束；原进度的归档与终态回执逻辑继续复用。问题阅读不需要当前 source、AgentRegistry、文本 profile 或模型仍可用于新建，也不为原任务重建编号或模型调用。

projectTrendReviewQuestions 只接受原 8 span 预算内的 1／3／5／7 question 门。每个门须有先前已完成的 external decision，完整 agent.bind policy、原 host Agent／driver pin、任务与对象范围相符；原提示与选项须逐项一致。重新构造原 createQuestion 核完整 body／questionDigest，原 gate input 不接受额外字段或伪造身份。

gate.status=completed 时只显示真实 output 中同一 questionDigest、原选项内的 answer。原 gate input 中 Question.status 仍是创建时的 open，两者分开；没有读取回答者、通知投递状态或预算当前状态，也不把有答案解释为人工批准、任务完成或已结算。

## 有界分页与页面衔接

公开 IR 新增 `trend-review-questions`。最多 4 个原问题组成完整 512 KiB 内快照；每页 1 个完整问题，响应最多 128 KiB，请求沿原 64 KiB 边界。分页游标绑定原 owner/session、完整命令、登记摘要和问题快照 SHA；问题增加或门状态改变时须从第一页重读，不把不同快照拼接。

SDK 核原 scope／command／receipt、完整响应 SHA 以及每个原 Question body SHA。日志未接线、本次未找到原任务与已读日志中零个 question 门分开；零问题不表示任务以后不会提问。任务 metadata 与步骤分别读取，契约仍为 separate_reads。

趋势工作台在确认原命令后明确读取问题，支持完整提示、原选项、实际门答案与逐页阅读。savedPayload／receipt／page 原指针和 scope/client/epoch 防迟到回包；receipt 清空时同步清问题页，未知结果 pending 不被覆盖。没有自动轮询、自动选择或替用户答题。

## 回答与协作边界

问题阅读保持只读，不发送 signal、不恢复任务、不写协作表或通知 outbox。既有 CollaborationQuestionInbox 要求实际 logical task 与物理任务 assignment；当前趋势原任务没有该映射，不能为接收问题而改写旧 taskId、给旧 journal 添加新 policy，或伪造已进入 Crew 收件箱。

后续已补[原回答 API、信号回执与文件恢复基础](trend-review-answer-phase1.md)及[明确回答工作台](trend-review-answer-workbench-phase1.md)，支持选择、固定后再提交、未知结果保留与只读确认。仍保留原模型外部 journal、预算 hold／对账及人工决定，不用另起任务代替当前等待。Crew 收件箱合并也须保留真实来源区分。

[剧组页本人趋势问题入口](trend-question-inbox-phase1.md)已补独立来源发现，可沿实际本人公开登记读取等待门并进入同一回答工作台；原协作表与任务编号保持，没有冒充既有 logical task。

## 当前边界

上述为源码开发，未读取真实问题或回答。未运行测试、验证、类型检查、构建、CI、SQL、数据库、迁移、服务、浏览器或模型，未提交或推送。回答提交、恢复执行、完整人机流程及阶段 1 尚未完成。
