# T2.14 默认启动、项目预算与共享并发控制源码

日期：2026-11-30。按本轮要求，把[输入／连接装配](generation-inputs-phase2.md)接入默认 API 入口，并实现实际共享预算预占、持久化并发槽和终态资源恢复。认证及安全专项继续后补；本轮没有启动服务、执行迁移、运行测试／验证／CI 或调用模型。

## 默认入口与配置

`main.ts` 读取 generation 部署配置，构造独立配置的同库 runtime，合并到最终 Project options；API listen 成功后调用 start。关闭信号或启动失败先 stopAccepting，停止领取新任务，再关闭 app、等待本次已接受的 dispatch 完成并关闭自有 pool。模块导入与 runtime 构造不执行 DDL、provider I/O 或 worker dispatch。

| 环境项 | 行为 |
| --- | --- |
| `CAMERY_GENERATION_ENABLED` | 默认 `0`；设为 `1` 才加载以下文件并接入生成服务 |
| `CAMERY_GENERATION_CONFIG_FILE` | 完整、绝对路径的 UTF-8 JSON 部署文件 |
| `CAMERY_GENERATION_DATABASE_URL_FILE` | 独立声明的数据库凭据文件；必须与 Project 指向同一实际数据库 |
| `CAMERY_TENANT_ID` | 与 Project／连接／素材根声明的业务 tenant 一致 |

关闭 generation 时不读 generation 配置、工作流文件或凭据。配置在首个 await 前捕获，数据库地址、tenant 和文件名不会在异步加载中被换用。没有内联凭据覆盖或自动借用 adopter 连接。

部署 JSON 的 schema 为 `camery.generation-runtime/v1`，具体类型见 `GenerationDeploymentSchema`，包括：

- `connections`：既有完整 connection 配置；新增 `maximumConcurrentJobs`，默认保守值 1，并纳入原 pin 的配置摘要。
- `modes` 与 `workflowFiles`：完整实际模式定义及 connectionId／绝对工作流路径；逐个读取最多 4MiB 的原字节，沿既有 SHA 与模板绑定。
- `referenceFiles` 与 `imageProbe`：现有项目素材根和实际探针安装配置，不生成示例图片。
- `budget`：原项目币种与单次最高预占微单位；不创建零费用／无限预算的默认项目。
- `workflow`、`limits`、`preparationTtlMs`：原任务描述及有界执行配置。
- `worker`：enabled（默认 true）、id、pollMs、leaseMs、runTimeoutMs。整体超时必须长于提交／观察的单步超时。设为 false 时保留 API 接入，停止自动领取。

源码已接默认入口，不等于本机已经安装这些部署文件。本轮没有读取用户模型目录、填写猜测工作流或替用户启用环境变量。

## 保留旧模式与实际来源

generation 的模式注册表与原已安装视觉模式合并，按完整 pin 去重；list／resolve／compileFrame 共用组合部署摘要，不把原锚点／视频模式从 Project 目录移除。超过原 32 个模式预算明确拒绝，不截断目录。

新 runtime 将工作台各存储显式绑定到 generation 配置的同库 pool，Project 原 identity／version 服务继续保留。执行前读取实际业务到 native 的映射、作者稿确切修订／正文／归档状态、完整 native package SHA／双版本，以及原模式部署摘要；不构造虚假的登录 session／角色。发送路径仍核实际 input bytes 与原 durable lease／fence，再进行单次 provider 调用。

没有修改现有认证规则、角色安装函数或 adopter verifier。实际角色与表权限仍需后续安装安排，不能以源码装配声称权限已就绪。

## 提交事务中的真实预算预占

首次 submit 的 admit 在原 PoolClient／原事务中执行：

1. 从确切已安装 mode 的已声明价格证据估算一次请求，使用整数微单位；缺证据、未知价格、币种不符、超过单次上限均拒绝。
2. 以原 plannedTaskId 调用既有 durable `enqueueInTransaction`；实际任务必须未执行，完整小输入与原 workflow 一致。
3. 复用现有 `camery_agents` 项目预算账本分配真实 held allocation。总账锁住项目预算后计算其全部 held／settled 用量；余额不足整个 submit 回滚。
4. 将预算身份／币种／预占额／priceDigest 纳入原 job，并与 job／operation／outbox／原回执同事务提交。

原 route/key 回执在 admit 之前恢复，不重复 enqueue、换任务、计费或分配。直接入队与 outbox 同样使用原任务，relay 后续只确认这个身份。旧无 budget 字段的 job 仍可读，但默认调度只处理已有真实共享 allocation 的预算任务，不偷偷为旧未知请求补资执行。

预算 owner 是注册的 deterministic `frame-generation-runner`，预算为一次生成 step、零 LLM token；它不是 LLM 调用或人审采用。现有项目预算必须预先明确配置，runtime 不自动建预算项目，也不把缺额度解释为无限。

## 与图像／语音共用的物理并发槽

新增 migration 0004 的 `camery_integrations.provider_permits`，复用 `camery_anchor_casting.provider_connections` 的物理命名空间。physicalDigest 与图像／语音 casting 使用同一 tenant／instanceId 算法；部署须为同一物理实例配置同一 namespace。不是 HTTP 请求计数，也不包含用户在其他工具中手工提交的未登记任务。

图像、语音和 frame generation 在同一个 provider_connections 行锁下合计 held 槽数，取当前声明与已持有槽上限的最小值。slot 不随 worker 失联、lease 到期或 task 超时自动释放。Generation acquire／assert 顺序为 job → actual task → budget project → allocation → common provider，核原任务指纹、agent、币种、额度、实际 held 状态和原连接 binding。

容量不足时，工作流保存原 replayable capacity 结果和数据库时间的 timer，释放 worker 后等到可重试时再领取；不会先写 sending、占线程轮询或直接重发。最多等待 120 次，达到上限只结束本次等待，不执行 provider；确定未发送的预占可在任务终态后归零。首次配置仍有原 checkpoint，恢复不因宿主默认值变化改 timer／步数；原提交回执恢复同时核此前 capacity 步骤序列。

## 终态释放与费用结算分开

| 实际证据 | 并发槽 | 项目预算 |
| --- | --- | --- |
| 尚未发送，task 已终态且无任何 external／sending 记录 | 释放已有原槽 | 自动以确定零使用结算 |
| 原 submit 已 completed，SQL 原回执和 journal 均为 not_sent／rejected | 释放原槽 | 自动零结算 |
| 真实 remote_succeeded／remote_failed | 释放原槽 | 保留预占，等实际账单确认 |
| sending／unknown 或远端仍进行中 | 保留 | 保留，不伪造退款或实际费用 |

正常工作流在已知终态保存后，以 replayable release 幂等释放。另有 `releaseRecordedTerminal` 处理终态已经落库、worker 却在释放前失联／重试耗尽的路径：锁原 job／task，核完整 progress SHA、不可变原事件、durable 原 step 的 input／fingerprint／idempotencyKey，以及原 operation／permit 绑定后再释放。允许实际 SQL 事件已保存但 journal ACK 丢失，不要求已关闭任务重新取得活 lease；不据进程消失推断远端完成，也不顺便结算费用。

自动零结算使用既有 shared-budget `settleConfirmedInTransaction`，与原槽释放同事务；仍核 task 真正终态、完整原 allocation／task fingerprint 及无未知 external。实际账单由受信宿主入口提供 `actorId／receiptId／reference／currency／costMicros`，币种必须等于原项目币种，不做隐式汇率转换；复用原 ledger 的唯一回执、幂等、终态与未知效果约束。真实账单超出报价时保留债务，不丢弃已支出费用。

没有把估价或远端成功当成实际账单；本轮没有开放未认证的公共结算写接口。原共享预算读取可看到这些 held／settled allocation，job 中预算字段仅表示提交当时已预占，不冒充实时余额或支付状态。

## 原任务调度与恢复

默认 dispatcher 每轮有界处理 outbox、已知远端终态资源清理、已保存原回执的 durable 对账、一个实际可领取原任务，以及确定未发送的零结算。只筛选配置 tenant／项目／workflow 的 generation job，并用 runTask 精确领取，不回退领取其他工作流。各阶段独立捕获错误，保留原资源，不因某条 relay／恢复异常阻断其他阶段。

没有自动补新 preparation／seed／generationId，没有对 unknown 进行 retry resolution 或再调用 prompt。尚无原回执的未知、达到有界观察上限的远端进行中任务，仍保留原资源供后续证据对账／持续观察接续。后续已补独立原结果下载／归档 lane、候选清单与作者挑选页面，见[媒体与挑选记录](generation-media-phase2.md)；正式素材物化／采用和运行验收仍待接续。

## 安装边界、源码审阅与未运行事项

显式 generation 迁移现在连续至 0004，旧 SQL checksum 不变。运行前需要现有 durable、workbench generation links、agents budget 以及 casting 的 shared provider namespace 已安装。没有 API 启动 DDL、自动 GRANT、自动预算项目创建或 CI 步骤；本轮也未修改角色 verifier。既有 workbench grant／verifier 缺口继续后补，新 generation pool 所需真实权限尚无运行证据；旧 image／voice 使用联合容量时还需读取 generation permits。

领域／默认调度、TypeScript／装配和数据库／财务三面仅做只读源码审阅。发现并修复“远端终态已落库、任务关闭后无法释放槽”的恢复缺口，已补证据驱动的 post-terminal 清理，原未知与预算继续保留。

未运行测试、验证命令、类型检查、lint、构建、评测、CI、CLI、脚本、SQL／迁移、服务、浏览器、HTTP、媒体／模型或 Git，未提交推送。实际编译、配置加载、数据库持久化、并发、结算及 ComfyUI 出图均未知；认证、安全专项和运行验收后补。
