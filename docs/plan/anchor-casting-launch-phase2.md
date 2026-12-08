# T2.2 明确启动、共享预算与 durable 入队

2026-11-25，接续[准备编辑与原体恢复](anchor-casting-workbench-phase2.md)。本批增加启动协议、原子持久化、应用／HTTP／SDK 及默认关闭的启动开关源码；未实际入队、预占、调用或出图。

## 明确的原启动

[IR 协议](../../packages/ir/src/anchor-casting-launch.ts)定义 launchId、preparationId、expectedRecordDigest 和 expectedPreparationDigest。启动引用已保存准备的完整记录及公开准备摘要，不接收重新编译的工作流、价格、种子、候选或客户端自报权限。

每份准备只对应一个原启动，不能通过换 launchId 重复生成。同一原完整命令重放先返回已存历史回执，不读当前 head 或模式配置，也不再次预占。换命令／换准备摘要会冲突。稳定 taskId 按业务 tenant／projectKey／preparationId 派生，allocationId 另固定原记录摘要；两者不由客户端传入。

[应用服务](../../packages/server/src/anchors/casting-application.ts)先核当前实际身份及业务→原生映射。新启动复用既有 task:run；读取原启动使用 project:read 并限定原 owner。新启动开关位于原记录查找之后；关闭新启动不会禁用原历史读取或原命令重放。并行原请求若先保存，失败路径再次查实际原记录恢复 ACK，不换 ID 重试。

## 与共享预算复用的事务

[Durable 存储](../../packages/durable/src/store.ts)新增 `enqueueInTransaction`，[预算账本](../../packages/agents/src/node/budgets.ts)新增 `allocateInTransaction`，均供可信宿主持有的 PoolClient 使用，不打开第二连接、不自行 BEGIN／COMMIT／ROLLBACK。原 enqueue／allocate 仍调用同一实现；enqueue 在首次 await 前脱离可变输入，预算锁序继续为 task → project → allocation。

[启动存储](../../packages/server/src/anchors/casting-launch-store.ts)在调用方拥有的同一事务内：

1. 锁业务项目原命令命名空间，先查原启动。
2. 从实际准备表读完整原记录并核双摘要，不接受调用方替换整个准备。
3. 仅新启动核已知费用／能力和用户预算帽，再复用[来源事务 helper](../../packages/server/src/anchors/casting-store.ts)锁真实业务映射、原生项目及作者，核实际原快照、写版本及整个 head 摘要。
4. 入队原 durable task，要求该新 task 尚为初始 queued、未有执行尝试；输入只有受界的原准备引用，不塞入超过 durable 输入预算的私有工作流。
5. 用同一个 client 向既有共享项目预算账本 allocate；不自动创建项目预算，不另建并行图像费用账本。
6. 保存包含真实初始 allocation 和原任务指纹的完整 launch 记录，再读回核对；外层只在全体完成后提交。任一来源、唯一键、任务或预算冲突整体回滚，worker 看不到半份未提交任务。

`maxAttempts=1` 是原自动尝试上限，不赋予 HTTP 重放再次提交图像请求的权限。后续 external step 的未知调用仍须对账，不能换种子或 repair-generate。

## 预算口径

只有准备中已声明且非 unverified 的确切 image／request 费用才可新启动；总额须等于单价×候选数、同币种、在用户原预算帽内，且其他未解决能力 blocker 不得存在。`REFERENCE_TRANSFER_REQUIRED` 可留给 worker 的实际传输步骤，但不能当已传图。

价格先用 BigInt 核算，超过既有共享账本 `Number.MAX_SAFE_INTEGER` 表达范围时明确拒绝，不舍入或改成零。共享账本再按项目已用／held 总额执行预算限额；无项目定义、币种冲突或额度不足都不能留下 task 或半份 allocation。

[预算 owner](../../packages/server/src/anchors/casting-launch-record.ts)实际注册 deterministic host executor 定义及 pin，用作共享预算原分配归属。它不是 LLM 模型、人审签核或已执行 Agent 报告。预占 maxSteps 为本轮图像候选请求数，maxTokens=0 表示本工作流不调用 LLM，maxCostMicros 为声明的本轮图像估算；未计入或编造实际账单。此额度不允许后续 worker 自行追加 LLM 调用或其他计价活动。

本批不 settle、不退款、不将未知调用计零价。实际费用、超额债务及可释放金额须在后续真实调用证据及终态已知后走原确认结算流程；已有账本会阻止 external running／unknown 的不明结算。

## 不可变回执与接口

| 方法 | 路径 | 含义 |
| --- | --- | --- |
| POST | `/api/v1/projects/:projectId/anchors/casting/preparations/:preparationId/launch` | 明确原启动；唯一 Idempotency-Key 必须等于 launchId，路径准备 ID 与命令一致 |
| GET | 同上 | 按原准备 ID 读取原启动，不重建或推进任务 |

回执为 `queueAcceptance=committed` 的历史启动事实，保存初始 task queued、budget held、`executionStateAtLaunch=not_started`、`mediaStateAtLaunch=not_generated`。`task.currentStatus` 和 `budget.currentState` 均为 `not_loaded`，不会在重放时把历史初态伪装为当前运行状态。

[记录编解码](../../packages/server/src/anchors/casting-launch-record.ts)核原 command／receipt／整记录摘要、完整业务和原生归属、任务／allocation 派生身份、原 executor pin／budget 和原 enqueue_at 对应任务指纹。共享预算未来变为 settled 时不会改写这份初始快照。

[SDK](../../packages/web/src/api.ts)新增 `launchAnchorCasting` 和 `readAnchorCastingLaunch`，绑定 owner／project／准备／完整命令，重算回执及命令摘要和 task／allocation 身份。公开启动 envelope 上限 64 KiB，私有 launch 记录上限 128 KiB，SQL JSONB 文本上限 256 KiB；没有生成结果、媒体成功或当前任务状态证明。

## 安装与部署开关

新增 [002 SQL](../../packages/server/src/anchors/migrations/0002-casting-launches.sql)，对准备唯一、launchId 唯一、task 唯一，并引用实际准备／durable task／共享预算 allocation。原 001 文件未改；[显式迁移函数](../../packages/server/src/anchors/casting-migrate.ts)校核完整连续版本与 checksum，补缺失尾部，在 002 执行前要求 durable tasks／steps／events 和既有共享预算表已经安装。没有运行迁移或在 runtime 自动补 schema。

新增 `CAMERY_ANCHOR_CASTING_LAUNCHES_ENABLED`，启用模块时省略／0 关闭新启动，1 开放；与准备单新建开关独立，模块关闭时本变量也应移除。runtime 复用准备存储 pool 及原 ProjectHost，目录新增可选 launchesEnabled，旧目录省略不插默认值。API 环境示例只增加注释项，没有更改实际部署。

## 后续及当前限度

仍需接 UI 启动原命令／恢复、专用 worker 和进度阅读、真实 Comfy 连接／参考图传输、提交与未知结果对账、下载／媒体探测／SHA／归档、并排选图及正式锚点采用。当前只固定逻辑连接标识、模式与完整准备；物理 transport 的配置归属和调用边界仍须由后续 worker 绑定，不声称已经连上 ComfyUI。安装 CLI／bundle／Compose 和受限部署角色也仍待补。

新启动开关默认关闭；后续已补[workflow、exact worker 工厂与已知原 ID 恢复](anchor-casting-execution-phase2.md)，工厂创建时注册 handler，但尚无真实宿主适配器及专用启动进程。不能仅凭入队接口声称可出图，也不应把目录中的开关当作 worker 健康检查。

本批仅源码开发及只读源码审阅，已修正审阅发现的残留补丁字符；未执行测试、验证、类型检查、lint、构建、CI、SQL／迁移、服务、worker、浏览器或模型请求，未提交推送。所有事务、预算和运行行为仍未验收。认证、安全专项及其他指定签核继续后补。
