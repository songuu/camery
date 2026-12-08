# T2.2 专用 worker 组合与显式命令入口

2026-11-25，接续[执行内核](anchor-casting-execution-phase2.md)及[参考图上传](anchor-casting-references-phase2.md)。新增完整具体适配器组合、专用配置读取、exact-task CLI 和构建／脚本登记；没有构建或启动进程，也未执行任何命令验收。

## 组合与资源归属

[casting-worker-runtime.ts](../../packages/server/src/anchors/casting-worker-runtime.ts)以一个 owned PostgreSQL pool 组合 Durable journal、实际执行来源、共享许可、物理连接、原文件读取、参考图上传、ffprobe 和媒体归档。pool 上限 4，连接建立上限 5 秒、单 query／statement 上限 15 秒；准备、native、预算、task、许可与媒体必须在同一实际数据库中。

工厂捕获完整安装配置后才创建各具体适配器；创建过程不查询数据库、不读素材、不 spawn ffprobe、不请求模型或健康接口。没有 placeholder 成功端口、自动 DDL、预算默认值或新任务分配。实际文件读取发生在显式配置加载或原任务需要参考图时，模型调用只发生于显式 run 的原 workflow。

每个已接受的方法体先冻结原 reference／命令，再登记在途 Promise。close 首先拒绝新命令，等待全部已接受工作结束，最后 pool.end；重复 close 复用同一 Promise。关闭不会自动释放 unknown 槽位或结算额度。CLI 的 SIGINT／SIGTERM 在分派前阻止启动，已分派后等待原任务自己的受界执行，不在付费持久化尾部主动切断 pool。

## 配置入口

[casting-worker-config.ts](../../packages/server/src/anchors/casting-worker-config.ts)接受如下环境数据，先捕获再 await：

| 变量 | 含义 |
| --- | --- |
| `CAMERY_TENANT_ID` | 已配置的业务租户 |
| `CAMERY_ANCHOR_CASTING_WORKER_ENABLED` | 省略／0 关闭，1 允许显式 worker 命令 |
| `CAMERY_ANCHOR_CASTING_WORKER_CONFIG_FILE` | 完整 worker 安装 JSON 的绝对路径 |
| `CAMERY_ANCHOR_CASTING_WORKER_DATABASE_URL_FILE` | 专用 worker 数据库密钥文件的绝对路径 |

关闭时不读取配置、密钥或原 reference 文件，须移除本模块其余变量。拒绝直接 `...WORKER_CONFIG`／`...WORKER_DATABASE_URL`。示例 [deploy/.env.anchor-casting-worker.example](../../deploy/.env.anchor-casting-worker.example)仅声明关闭项与注释，没有实际连接或秘密。

worker JSON 为 `camery.anchor-casting-worker/v1`，非空常规 UTF-8 文件、最多 20 MiB，使用既有 strict JSON／结构预算并检测读取期间的体积增长。字段均明确提供，不猜默认端点、模式、单价或素材目录：

| 字段 | 具体内容 |
| --- | --- |
| `tenantId`／`workerId` | 固定业务租户及受信宿主执行者；不是人审／认证通过证明 |
| `deployment` | 既有完整模式／profile 安装结构，保留原发布全文 |
| `connections` | [连接声明](anchor-casting-connections-phase2.md)，含显式 HTTP／上传限额 |
| `referenceFiles` | [业务项目到 native 项目与素材目录的明确映射](anchor-casting-references-phase2.md) |
| `imageProbe` | [ffprobe 绝对路径、时限与像素上限](anchor-casting-media-phase2.md) |
| `limits` | monitor／archive／reference 的既有受界 workflow 时限及轮询间隔 |
| `permitPollMs` | 50–60000 毫秒的容量等待间隔 |

各嵌套模块租户必须一致。每个安装 profile 的业务项目都须显式允许在对应连接上；有参考参数时还须配置上传限额及项目素材根。native 根映射在真正取原图时继续与实际原 reference 核对。路径存在、ffprobe 版本、数据库角色、ComfyUI 能力和连通性均不在配置加载时探测。

## 每次一个原 task

[anchor-casting-worker-main.ts](../../packages/server/src/anchor-casting-worker-main.ts)导入惰性，仅直接执行入口才处理命令。无参数／help 不读取环境文件或创建 pool。原 reference JSON 必须是原 launch receipt.reference 的完整内容，不是新建命令；unused 文件另含原 candidateId 与实际 expectedFence。

| 命令 | 行为 |
| --- | --- |
| `status <reference.json>` | 只读确切原 task，核 tenant、workflow／version、maxAttempts、完整 input，返回实际 status／fence／attempts／读取时间；媒体与预算明确 not_loaded |
| `run <reference.json>` | 仅 runOriginal，不通过 runOne 领取其他任务；保留既有原 ID、种子、预算与 journal |
| `monitor <reference.json>` | 显式原已知 prompt 的一次监测对账，不重提交流程 |
| `archive <reference.json>` | 仅按已存真实媒体恢复原 unknown archive，不下载或重新生成 |
| `resume <reference.json>` | 仅将具备已完成付费证明的 failed 原任务排回原 journal；该命令本身不随后自动 run |
| `unused <command.json>` | 核完整原 input 后进入既有 closed／原 fence／全 task 无 external 的清理事务；不伪造 provider 或费用证明 |
| `materialize <command.json>` | 后续新增，按原 reference／candidateId／archiveDigest／拟用 assetId 将真实归档发布到明确项目素材根并读回；不创建或采用 native 对象，见[素材文件记录](anchor-casting-materialization-phase2.md) |

文件参数均须为绝对路径。workerId 来自安装配置，命令不能替换 actor。每次输出只给该命令的小结果，不输出私有配置、整个 task input、媒体正文或 driver 错误。run 的 task_returned／not_claimed 是领取和任务状态观察，不是媒体、额度或正式锚点验收；status 的 fence 也只代表该次读取，之后清理仍须事务内精确匹配。

[package scripts](../../packages/server/package.json)新增 `start:anchor-casting-worker:source` 和 `start:anchor-casting-worker`；[build.mjs](../../packages/server/scripts/build.mjs)登记未来的 `dist/anchor-casting-worker.mjs` 入口。源脚本或后续构建入口后接上表动作与原文件路径即可；本批未运行 source／built 脚本，未生成 bundle。没有在 API main 中启动后台 worker，没有容器 overlay 或自动轮询。

## 仍待推进

正式部署须由独立安装权限先完成既有 Durable／预算／native／casting 001–004 迁移；worker 命令不提升角色、不授予 DDL，也不提供自动迁移路径。真实配置、角色、ffprobe 工具和旧任务对应安装快照仍须由部署提供。

接下来继续 UI 原启动与进度／候选并排、实际媒体取用与正式锚点采用、真实费用确认，以及后续阶段 2 功能。认证／安全专项、编辑器／法务和设计伙伴确认保持后补。

本批仅源码开发与只读源码审阅；未运行测试、验证、类型检查、lint、构建、CI、SQL／迁移、CLI、服务、worker、ffprobe、媒体操作或网络请求，未读取真实配置／秘密／模型，未提交推送。真实执行和恢复仍未验收。
