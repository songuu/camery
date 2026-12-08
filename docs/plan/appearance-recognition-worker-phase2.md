# T2.3 独立识别 worker 与显式原任务入口

后续显式尾部恢复见[已知付费日志恢复](appearance-recognition-recovery-phase2.md)。以下保留本批 worker 初次接线时的边界。

2026-11-25，接续[原请求恢复与结果页面](appearance-recognition-workbench-phase2.md)。本批新增 worker 配置、物理模型会话装配、单连接池 runtime、显式 status／run CLI 源码及原任务引用导出。没有读取实际配置／凭据、启动进程或调用模型。

## 显式配置

[worker loader](../../packages/server/src/anchors/appearance-recognition-worker-config.ts)默认关闭。只有 `CAMERY_APPEARANCE_RECOGNITION_WORKER_ENABLED=1`，才读取显式绝对路径的 `CAMERY_APPEARANCE_RECOGNITION_WORKER_CONFIG_FILE` 与 `CAMERY_APPEARANCE_RECOGNITION_WORKER_DATABASE_URL_FILE`。禁用分支不读文件，拒绝遗留模块字段和直接 JSON／数据库 URL 环境变量。

部署 JSON schema 为 `camery.appearance-recognition-worker/v1`：

- tenantId 与环境业务租户一致，workerId 使用现有 Agent Name 协议。
- originals 最多 128 个完整原 reference，绑定 business/native、subject／author、runId／runDigest；同 tenant／project／runId 不可重复。不从项目或租户自动发现其他任务。
- textModels 最多 32 组明确 profileFile／tokenFile，均为绝对路径。允许空列表以保留原任务读取及无需新调用的日志重放能力，不补默认模型或 synthetic 假响应。

Manifest 最多 1 MiB，以有界 regular UTF-8 严格 JSON 读取，拒绝重复 key；数据库 secret 与各 token 沿用既有 8 KiB 文件读取器。解析和直接 runtime 构造均使用已有严格 PostgreSQL authority 规则。没有安装 DDL／权限或探测角色。

示例只有关闭环境与空 originals／textModels，见[环境示例](../../deploy/.env.appearance-recognition-worker.example)和[manifest 示例](../../deploy/appearance-recognition-worker.example.json)。示例不是实际配置，不会允许任意任务或模型调用。

## 原物理模型与执行配置

[模型 runtime](../../packages/server/src/anchors/appearance-recognition-model-runtime.ts)复用既有 Bible text profile 文件格式和物理 modeDigest 算法。`bible-config.ts` 仅导出该 schema，并把原同一摘要表达式抽到公共函数；原读取行为保持。摘要仍包含 baseUrl／connectionId／modelIdentity／structuredOutput／timeout 与私网、HTTP 配置，不含 token 或报价。

Worker 对解析后的物理配置重新计算 modeDigest，再用现有 executionForEpisodes 生成 balanced／live_model execution。匹配原 run 时要求完整 execution 相等，包括 currency、reservation、pricing 和 limits，不能只因模型名称相同就替换原配置；重复 execution 被拒绝。原 profile 的 label／description 属于原任务内容，不参与更换模型会话。

ModelSession 只在既有 workflow 的新 decision gate 内获取，绑定已安装原 task／project 与 execution；每个新 session 最多一次调用，原输入最多 2 MiB、结构化输出最多 512 KiB，wire framing 单独有界。构造 transport/client 不发送请求或探测连接。原候选、日志重放沿用已有原策略；未知外部调用不自动重发，不用当前配置改写历史 journal。

当前受信宿主委托来自启动时明确配置的完整 originals 集合，传给既有 canExecute 回调；它不从模型 JSON 或普通 source 文件推导执行权，也不新增用户认证流程。更广的认证／安全专项继续后补。

## 一个原任务的一次命令

[worker runtime](../../packages/server/src/anchors/appearance-recognition-worker-runtime.ts)拥有单个 pg.Pool，复用给 DurableStore、原 BudgetLedger、execution 和进度 reader，构造不发查询。运行方法在首次 await 前捕获完整引用、检查固定 tenant 和 originals 集合；既有 worker 再读实际原 task，匹配 workflow／version／maxAttempts=1／完整 input 后，只走 runTask，不走 runOne 或整队列 claim。

- status：只读取同一 task 锁下的实际 journal／原来源／账本／已保存结果观察，沿用原 progress 协议。
- run：只派发该已安装原引用，结果区分 task_returned／not_claimed，返回实际 task 状态；不以命令返回冒充识别成功、结果已保存或费用已结算。

所有已接收操作纳入 pending。close 先拒绝新操作，再 drain 原操作并关闭 pool；重复 close 共用 Promise。CLI 在 SIGINT／SIGTERM 后停止新派发，等待已接收的原操作；finally 释放资源和监听器。没有新的定时轮询、替代 run、预算重分配／结算、原生采用或迁移。

[命令入口](../../packages/server/src/appearance-recognition-worker-main.ts)只接受 status／run 加一个绝对原 reference JSON 文件路径。import 惰性，不因导入模块开始读取配置或工作。source／built package scripts 与 build entry 已声明，未执行。日志只输出固定错误码上下文，不输出数据库 URL、配置正文或 token。

页面仅在已读取且匹配实际 launch ACK 后提供“导出实际原任务引用”，文件是原回执完整 reference，最多 8 KiB，不从 taskId 重建 runDigest，也不把本地 pending 文件当成 ACK。worker 的受信 manifest 必须另行明确安装相同完整 reference；导出本身不执行任务。

## 未完成与运行状态

显式已知日志尾部恢复仍待接入，特别是 paid decision 已完成但 persist／finish 前进程退出的情况。此时保留原 task／journal，不声称 maxAttempts=1 已提供自动恢复。人工审阅提交、正式造型候选和集段变体继续开发。

本批仅源码开发与一般／TypeScript／数据库源码审阅。未运行测试、验证、类型检查、lint、构建、CI、SQL／迁移、CLI、服务、worker、浏览器、实际配置／凭据／模型／预算／文件导入导出或网络操作，未提交推送。真实连接、识别质量、锁、关闭行为与计费效果未知；阶段 2 尚未完成。
