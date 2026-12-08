# T2.14／VCA-006 生成准备、提交意图与 outbox 源码

日期：2026-11-30。承接原作者稿 generation link，新增 LIN-008 的共享准备／提交账本基础及 Comfy 适配边界。当前实现位于既有 `packages/server/src/integrations`，浏览器安全契约位于 IR；复用原 durable 与 model-modes，没有另建队列或第二份工作台执行状态。**这不是 T2.14 或 LIN-008 的完整交付，也没有实际出图证据。**

## 固定准备与原回执

准备命令固定原 linkId、作者稿 ID／bigint 修订、link 命令 SHA、整个编译结果 SHA、完整连接 pin 和种子。连接 pin 包括原 connectionId、配置修订、连接身份、工作流原文件、环境摘要及完整 mode pin。完整 preparation 保存实际注册来源、编译工作流及最多一张实际 staged 输入回执；输入核 slot、确切资产版本、SHA 与完整原 references，既不自动上传，也不把文件名当资产证明。

prepare 和 submit 都在同项目 advisory 事务下先查原 scope／route／key 回执。相同命令恢复原 preparation／job；同键异体明确冲突。恢复不因后来改稿、归档、过期或配置变化重新分配身份、种子、任务或重编译。首次 prepare 才通过同一 PoolClient 取得作者锁、作者稿行锁和实际原生项目行锁，核未归档的确切原修订／正文与完整来源，再调用受信模式编译器核整个原结果。

输入 resolver 必须由宿主明确注入，使用当前事务只读取得已安装连接／profile 和实际传输回执。首次 submit 在回调前后核有效期，重新取得来源与完整 frozen workflow／输入，整个内容一致才登记新提交意图。有效期已过的原 preparation 不被续写或替换；需要新意图时先保存新稿修订，再明确固定新 link／prepareKey／submitKey，保留旧回执可读。

## 单账本与可恢复投递

独立 `camery_integrations` schema 包含 preparations、generation_jobs、external_operations、request_receipts 和 outbox。新 submit 把原 generationId／operationId／plannedTaskId、初始 operation、待投递消息与原 submit 回执放在同一事务。每个 preparation 最多一份 job；operation／task 身份唯一，实际 boundTaskId 外键指向原 durable task。

relay 每次只处理一条，使用数据库时钟租约与 bigint fence 领取，事务外按原 taskId、workflow 版本、完整小输入和原计划时间调用既有 durable enqueue。确认时重核 owner／fence／租约，锁 job 并同事务保存实际 task 绑定与 delivered。enqueue 成功而确认失败时仍用原身份恢复，不产生替代任务。工作流版本预先限制到 durable 支持的 2147483647。

job 的含义是 `generation_submission_intent_only`；任务投递后仅更新实际 task 绑定，不冒充远端受理或出图完成。external operation 保留 prepared 初态和内部完整读取；后续批次在同账本追加发送进度／事件、可注册 durable handler、原回执恢复与只读进度接口，见[发送与恢复记录](generation-execution-phase2.md)。默认 worker、实际连接／输入与预算、完整证据对账及媒体归档仍待接续。

## 项目接口与 SDK

新增项目内五个 POST 源码入口，继续使用既有 Project authority 和作者作用域，不改认证策略：

| 路径（项目内） | 行为与预算 |
| --- | --- |
| `generations/prepare` | 原 Idempotency-Key 准备，完整命令 192KiB；公开准备回执 208KiB |
| `generations/submit` | 原 submitKey／preparationId／requestDigest，命令 1KiB，job 16KiB |
| `generations/preparations/read` | 1KiB 只读原准备身份／摘要／有效期 |
| `generations/jobs/read` | 1KiB 只读原任务意图与实际 durable 绑定 |
| `generations/request-receipts/read` | 4KiB 查原 route／key，可附 expectedDigest；回复最多 16KiB |

完整准备记录的内部预算为 8MiB，写入前保留外层余量；公开回执不包含服务端工作流和 provider 输入文件名。主 app 的精确路由 bodyLimit 与 HTTP／SDK 一致。SDK 在首次 await 前复制原 owner、键和完整命令，核回执 scope、命令 SHA、完整原参数和目标 ID；读操作不补写或自动重试。页面的真实 prepare／submit 交互尚未接入，既有原 link 页仍只固定来源意图。

## Comfy 边界与安装缺口

适配层复用既有 `ComfyWorkflowTemplate`／`ComfyUiConnector`。构造时固定原连接、工作流完整原字节 SHA 和显式字段映射；纯 prepare 只代入完整 prompt、尺寸、种子及实际 staged 输入名。submit 要求显式执行 gate 后才进行一次提交；observe 经独立 gate 后调用一次 poll（连接器内部可能分别读 history 和 queue）。没有内部提交重试。

确定未发送、明确拒绝和结果未知分别返回；Comfy 节点错误但已有 promptId 时保留该 ID。原稳定 client_id 仅标识 operation，不能据此假定 Comfy 会去重。后续必须先把发送／未知状态与 durable fence、预算及对账接入账本，再启用真实 worker；当前 gate 是必需宿主端口，不是已实现的预算或执行证明。

迁移仅提供显式源码函数，校原 SQL checksum 后同事务安装，要求 durable 已安装。没有 API 启动 DDL、GRANT、默认 pool 借用、建库动作或自动 worker；本轮也未增加 built installer 入口／SQL 分发。默认 Project runtime 未注入 generation store／实际连接与输入 resolver，因此不能声称默认部署可准备、提交或执行。受信接线说明见 [integrations README](../../packages/server/src/integrations/README.md)。

既有 adopter 对 `camery_workbench` 的 GRANT／verifier 名单缺口继续按用户要求后补；本轮未改角色配置。连接注册表、输入授权读取与上传、预算预占、真实执行状态机、远端结果归档和候选挑选仍是后续工作。

## 静态审阅与未运行事项

领域／Comfy、TypeScript／HTTP／SDK 和数据库／outbox 三面只读源码审阅已完成。审阅发现并修复 workflow version 上限与 durable 不一致的问题；来源回调后再次核过期，准备读取重算完整命令与请求摘要。未以静态阅读代替编译或运行结果。

遵照用户要求，没有运行测试、验证命令、类型检查、lint、构建、评测、CI、CLI、脚本、服务、SQL／迁移、浏览器、HTTP、媒体／模型或 Git；没有提交推送。实际交互、数据库持久化、并发、投递和出图均未知，运行验收、认证／安全专项继续后补。
