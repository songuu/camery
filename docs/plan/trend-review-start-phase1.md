# T1.14 趋势审阅准备、意图创建与原命令恢复

日期：2026-11-23。状态：源码开发，接续[持久任务登记](trend-review-registry-phase1.md)。认证安全专项和外部验收后补；按用户要求未运行测试、验证或 CI。

## 真实准备

新增 `@camery/ir/trend-review-start`：角色／完整分析请求、64 KiB 请求边界、公开 preset、来源准备、原命令及保存回执。公共 taskId 为有界 ASCII 标识，原样作为 Idempotency-Key；模型名称继续支持合法 Unicode，旧内部任务名不变。

准备仅沿已有 NativeTrendApplication.text 或 CandidateTrendApplication.text 读取实际字段／owner-resolved preview，核原快照／写版本、对象版本、候选 origin、真实选区和机制出现位置。未显式给范围且正文未完整读完时拒绝，不把 10000 单元首段当全文；不接受请求正文冒充来源。

返回实际 source 元信息、完整选区与来源 JSON SHA、固定配置版本的真实 configHash，以及受信 preset 的模型描述／taskBudget／allocationBudget。PostgresTrendDigestStore.readConfiguration 在只读事务读取真实 config 并重算摘要；不分析观测、不生成报告、不调用模型或预留预算。evidenceStatus 始终 not_loaded，人工审阅没有因此发生。

preset 摘要绑定角色、两层预算及实际 live_model balanced 描述，标签不参与模型 pin。maxDecisionCalls 为原 8 span 下的 4 次决策上界，不是已经执行或保证用尽的次数。真实用量与预算 hold 继续由原工作流负责。

## 保存与原体恢复

公开命令固定 taskId、availableAt、原分析请求、expectedPreparationDigest 与 expectedPresetDigest。新 start 重读实际准备，核完整摘要后，只保存不可变 registry entry；allocationId 按 scope＋原 taskId 确定，不分配替代任务，不 enqueue 或调用模型。

entry 可选 launch 保存完整原公开命令和准备；原无 launch 的字段集和摘要保持。公开 entry 同时核 tenant／project／subject、原 command／时间／角色、native project、对象集合、两预算、固定 8 次 Durable 尝试及确定 allocationId，不能添加自报 logicalTaskId。旧内部登记不能被重试补写成公开创建证明。

start／record 从实际 owner 登记恢复原回执，完整 command SHA 须相同。原记录优先于新 author、开关、来源与 preset；record 仅需原 project:read，新增保存沿原 task:run。读取旧回执不重新读取当前源或模型，不把恢复 ACK 当成当前任务已完成。

回执只说明 stored_trend_review_intent，dispatch:not_requested 表示本 API 没有直接请求派发，review:not_loaded、humanDecision:pending。独立 worker 可按既有目录继续调度；这里不承诺其当前状态、收费终态或人工决定。

## 工作者消费

实际 live Driver 的 connection／model／mode／reservation／pricing 及原两预算必须重新匹配保存的 preset SHA。新公开任务的 trend.host-plan 额外固定 preparationDigest；旧无 launch 的 journal 输入保持原字段集。

原分析完成并归档后，在任何模型 decision 前，对真实原报告重新核选区、完整 source 元信息与配置 SHA。即使对象版本或正式 head 未变，实际预览／正文变化仍会冲突。已归档原分析可按原 journal 恢复；不换新来源或重发未知付费调用，预算 hold／对账与人工门不变。

准备和 registry 保存是分别读取／写入，不宣称跨库锁定或永久当前。实际执行仍沿原来源版本检查和上述原报告比对。worker 文件和动态 seed 拒绝自报 launch；只有实际已保存登记的公开 entry 沿目录恢复，不能用 seed 文件冒认 API 已读取的准备。

## 应用、HTTP 与 SDK

AccessOptions 增加可选 trendReviewStart，默认未配置；TrendReviewStartModule 注册十六个既有会话策略下的端点：

| 方法与后缀 | `/api/v1/projects/:projectId/trend-review-start` 下的行为 |
|---|---|
| GET capabilities | 当前接线、可启动角色与受信 preset |
| POST sources | 读取实际来源字段目录，每页最多 20 项 |
| POST source-text | 读取实际字段有界选区，含完整选区及 head 摘要 |
| POST configurations | 只读已保存趋势配置元信息目录，每页最多 20 项 |
| POST preparation | 实际来源与预算准备 |
| POST intents | 明确保存原意图，Idempotency-Key 必须唯一且等于 taskId |
| POST record | 只读确认同一原命令的保存回执 |
| POST progress | 先核本人完整原命令，再读实际任务与已完成分析的真实归档地址 |
| POST catalog | 本人已保存登记元信息目录，20 项分页，不读取任务当前状态 |
| POST selection | 核所选登记摘要后只读公开创建的原 command／preparation／回执 |
| POST questions | 沿完整原命令只读实际决策绑定的问题门、原选项和已存答案，每页一问 |
| GET answer-capabilities | 原回答连接与可新增回答能力，与当前可新建状态分开 |
| POST answers | 候选写权限下明确提交原问题答案，唯一 Idempotency-Key 等于固定 signalId |
| POST answer-record | 只读确认同一完整回答命令的实际原信号回执 |
| GET question-inbox-capabilities | 本人公开登记及原问题日志阅读能力 |
| POST question-inbox | 最多访问 20 个本人登记，返回首个实际等待原问题与续页位置 |

十三个 POST 的 Fastify bodyLimit、Controller capture 和 SDK 均使用共享 64 KiB 常量。SDK 核 tenant／project／subject、完整原命令、query／source 地址、preset／preparation／receipt 全量 SHA；来源目录、选区、selection、单问页及回答回执完整响应另有 128 KiB 上限，progress 和本人登记目录完整响应限 64 KiB，问题收件页限 256 KiB。没有浏览器 Node crypto 依赖，摘要不替代原会话或 owner 权限。

应用端口依赖真实 registry、来源 reader、配置 reader 与受信 presetFor，不提供匿名主体、演示来源、模型或直接预算写入口。后续已补[环境读取和 main runtime 源码](../../deploy/trend-review-start.md)及[创建页面与完整原命令恢复](trend-review-start-workbench-phase1.md)；接线源码不表示实际 API 已启用。

## 证据边界

纯源码审阅后修正 64 KiB 路由容量、未使用导入和 Unicode 公共 ID 不能进入 Headers 的三处问题；该结论不是类型检查、浏览器或运行证据。

未运行测试、验证、类型检查、lint、构建、脚本、Git、SQL、数据库、迁移、浏览器、服务、模型或 CI；未保存真实意图、提交推送或启用新入口。真实来源／公开创建／原回执恢复与完整阶段 1 仍待执行验收。
