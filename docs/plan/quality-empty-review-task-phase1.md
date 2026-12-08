# T1.8 / T1.10 零消息质量审阅逻辑任务准备

2026-11-23：源码开发记录。依用户要求，未运行测试、验证、类型检查、lint、构建、脚本、SQL／数据库、迁移、浏览器或 CI；未提交推送、未启动服务、未实际创建任务。认证安全和外部验收后补，不判完整 T1.8 或阶段 1 验收通过。

## 空结果的实际缺口

原 consumeCurrent 要求真实 shared logical task 存在，并核 pin／run input／scope、全部共享 Issue／Question、来源 ACK／覆盖及当前来源。原 relayPending 即使没有消息也会调用 ensureBlackboard，但新的公共精确投递命令要求至少一条真实消息，页面无法为全空运行触达这条接续路径。

本轮保留 consumeCurrent 的所有原条件和返回契约，也不放宽精确消息批次为零条。单独提供“准备原逻辑审阅任务”，不制造空 Issue／Question，不把数量零当作实际任务存在，也不让只读消费悄悄写共享任务。

## 原生准备与实际回执

新增 readReviewTask／ensureReviewTask 及对应严格 command／proof。冻结命令包含 expectedRunDigest 与 expectedStateDigest，key 仍由受信 scope/run 提供；原作者与 quality:run／quality:read 逐次沿原 host 授权。

新建前要求：原 run／状态摘要匹配、原状态 reviewed_candidate；重放后的全部免费发现、两周期三阶段 Issue 与所有历史 Question 的预期总数为零；实际 outbox 任意行查询也为空。预期有消息而 outbox 缺失不能借此创建空结果任务，有真实消息则继续原精确投递路径。异常额外 outbox 不自动删除或修复。

先释放来源事务，再复用原 ensureBlackboard 创建同一个固定 ID／pin／run input／object scope 的逻辑任务树，然后从实际 blackboard.loadTask 核对原任务。仅实际 AGENT_PROJECT_NOT_FOUND／AGENT_TASK_NOT_FOUND 转为待确认；损坏、外来 pin／input／scope 或其他存储错误不当作缺任务。不会注册新模型 workflow、入队 Durable 模型任务、分配预算、写 Issue／Question、回答或改变正式正文。

已有实际任务先返回证明，独立于新写开关和旧状态的新鲜度；这里只证明同一 run 的原固定任务实际存在，未宣称是哪一次请求或哪个时点首次创建。expectedStateDigest 是新建意图的前置条件，不是任务证明的历史 control：proof 明确保留 sourceStatus:actual_review_task、stateBinding:creation_precondition_only、taskContinuation／humanReview:not_loaded。

来源前置检查和共享写入分属事务，不持来源锁嵌套共享项目锁，也不声称跨库原子快照。并发状态或消息后续变化不由该回执认定为空／通过；原当前消费会再核最新来源、真实共享覆盖和实际任务。任务存在回执不是 reviewed_candidate 当前消费、人类答复或采用证明。

## 公共接线与窗口恢复

沿既有 quality relay 部署与默认关闭的 CAMERY_QUALITY_RELAY_ENABLED，不增加表、迁移、角色或授权。新增 review-task-record（project:read）和 review-tasks（candidate:write）两个 POST，位于原 editorial/quality-launch。写入 Idempotency-Key 为完整冻结命令 SHA；业务层和原生层都先尝试实际回执，只允许明确 INCOMPLETE 继续判新建条件。

原 relay-context 附可选 stateDigest 与默认 false 的 canEnsureReviewTask，旧能力响应可继续读取。新能力独立核实际作者／candidate:write／原开关／已归并状态及 readRelayOutbox、readReviewTask、ensureReviewTask 三个必要端口，不错误依赖本流程不用的精确消息投递写口或 canRelay。页面先明确读取原运行条件，再明确读取 pendingOnly:false 的全部 outbox 首页；只有该页确实为空且没有后页，才可冻结原命令。服务端仍独立核完整原生预期与实际行，页面空目录不能自行放行。

新增固定根 QualityReviewTaskWorkspace，第 20 类 pending 与原 19 类独立保留。发送前即标 unknown；scope／客户端变化 clone detach，A→B→A 不自动恢复或让晚错误清会话；所有错误保留完整原体。原身份／项目下可明确恢复、只读确认、仅以原体重试、导出或明确移除；移除不撤销可能已存任务。只读恢复不依赖新运行条件或新开关。

真实 taskId 可明确带入原 Crew 精确任务定位，继续读取实际 treeId，不回答问题。之后须另行明确读取当前质量消费证明。运行、并发、缺行、授权撤销、窗口切换与真实任务／消费的证据待后补；源码审阅不代替这些验收。
