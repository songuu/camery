# T2.2 试镜准备保存与原请求重放

2026-11-25，接续[纯准备内核](anchor-casting-preparation-phase2.md)。本批增加持久化、准备／读取 HTTP 及浏览器 SDK 源码；不代表已部署或运行通过，也未排队或生成媒体。

## 已写入的路径

- [应用服务](../../packages/server/src/anchors/casting-application.ts)：复用现有 session／项目映射和操作权限，业务租户与原生租户继续分开，准备及读取限定实际原 owner。
- [不可变记录编解码](../../packages/server/src/anchors/casting-record.ts)：完整原命令、公开准备、私有安装配置／参数、创建时间及整记录摘要；从冻结输入重建工作流和候选请求摘要，不解析当前注册表或读取当前 head。
- [Postgres 存储](../../packages/server/src/anchors/casting-store.ts)：保存实际准备记录及全部身份占位，独立 schema 为 `camery_anchor_casting`。
- [显式迁移函数](../../packages/server/src/anchors/casting-migrate.ts)和[初始 SQL](../../packages/server/src/anchors/migrations/0001-casting-preparations.sql)：仅供宿主安装流程显式调用；没有在 API／运行请求中执行迁移，也未改写既有迁移历史。
- [HTTP 模块](../../packages/server/src/anchors/casting-http.ts)、[可选应用注册](../../packages/server/src/app.ts)及[浏览器 SDK](../../packages/web/src/api.ts)：准备提交和原准备读取；未连接页面按钮或自动请求。

## 原请求先于当前来源

准备服务先捕获完整命令并解析当前实际 owner／原生映射，再按业务 tenant、projectKey、preparationId 查原记录。找到原记录时核对 owner、原生映射和完整命令摘要，直接返回原内容，不读取新 head、工作流配置或模式注册表。不同命令复用同一准备 ID 会冲突；重试不能修改种子、候选 ID、预算帽、备注或旧来源理由。

原记录不存在才读取实际原生状态和已安装配置，调用纯内核生成准备结果。保存时如果另一份同原请求已先保存，则返回先保存的实际内容，包括其原创建时间与配置。新来源／配置导致并行尝试失败时，服务还会再次查原记录；这次只恢复已存原结果，不自动换 ID 或新建另一轮试镜。提交确认不明时，SDK 调用方应保留原命令并读原记录，不能凭错误响应认定写入未发生。

## 保存事务

存储在同一业务项目的事务 advisory lock 内先查同一原记录。仅在确实不存在时锁定实际业务映射行和原生项目行，以 `FOR SHARE` 阻止新写在来源核对和本次保存之间穿过；核对原生包身份、快照号、写版本及整个 head 摘要，再核实际 user→原生作者映射。

完整准备记录与 preparation／candidate ID 占位在同一事务插入。身份表的项目内复合主键阻止不同准备之间复用候选或准备 ID，唯一约束及 CHECK 固定每个候选的索引和准备自身占位。任一冲突都回滚整个保存，不留下已保存但未占齐身份的半份准备单。保存不修改原生 head，也不预占预算、创建 durable task 或提交 Comfy 工作流。

原生写版本 CAS 只用于新保存；已存原请求恢复不要求当前 head 还停在旧基线。恢复的是历史准备事实，不证明当前来源仍适合新启动。后续明确启动需另行核当前适用性，并绑定原准备 digest，不能悄悄重新计算后直接执行。

记录读回时逐项绑定数据库列与实际完整记录，核公开／私有／命令／候选／工作流摘要，并用冻结 profile 和参数重建实际编译摘要。记录摘要不是签名，也不代替宿主权限、实际媒体字节或扣费证据。

## HTTP 与 SDK

可选配置注入后注册：

| 方法 | 路径 | 语义 |
| --- | --- | --- |
| POST | `/api/v1/projects/:projectId/anchors/casting/preparations` | 新保存或重放完整原准备；唯一 `Idempotency-Key` 必须等于命令 preparationId |
| GET | `/api/v1/projects/:projectId/anchors/casting/preparations/:preparationId` | 当前实际 owner 读取原已保存准备，不接收当前模式或来源替代值 |

POST 沿用 `candidate:write`，GET 沿用 `project:read`，并继续绑定实际原 owner。公开回执新增 `storageState=saved`、原 createdAt、整记录 digest 和公开 preparation；不返回私有 workflow、参数或本地路径。公开 preparation 仍为 `prepared_only / not_enqueued / not_reserved / not_generated`。

SDK `prepareAnchorCasting` 和 `readAnchorCastingPreparation` 绑定 tenant／user／business project／preparationId；提交回执还绑定完整命令摘要、原生双版本、目标、旧来源选择、模式、预算帽、尺寸及全部候选／种子／调用键，并重算公开 preparation 摘要。读取整记录摘要仅用于引用原记录，浏览器没有私有执行输入，不能据此声称已复核私有工作流。

命令上限仍为 512 KiB，公开准备 1 MiB，公开回执／完整 HTTP envelope 为 1 MiB + 8 KiB；私有执行输入 16 MiB，完整记录 20 MiB。SQL 的 JSONB 文本存储约束为 32 MiB，以容纳 JSONB 显示空格等表示差异；应用仍执行更严格的逻辑记录预算，不截断内容。

## 安装与尚未接线

宿主必须先安装现有版本／身份 schema，再以独立安装身份显式调用 `migrateAnchorCasting(pool)`。迁移串行锁定项目及本模块迁移命名空间，核必要表存在及自身版本 checksum。当前只提供源码安装函数，没有添加独立 CLI 或发布后的迁移 bundle，不会给运行时角色自提 DDL 权限。

`createApplication` 的可选 `anchorCasting` 配置需注入实际 identities、versions、preparations、profiles 及 modes。外层 tenantId 强制覆盖模块 tenant；未配置时不注册此模块。后续已补 [main 配置、模式目录和手动目录页面](anchor-casting-runtime-phase2.md)源码；仍没有安装 CLI／容器 overlay 或默认模式，实际启动待验收。

UI 准备编辑与原命令恢复已补[后续源码](anchor-casting-workbench-phase2.md)；继续补安装入口、预算预占／durable 入队、真实参考图传输、Comfy 远端结果对账和媒体归档、候选并排及正式锚点采用。认证、安全专项及用户指定其他签核仍后补。

本批只做源码开发及只读源码审阅；未执行测试、验证、类型检查、lint、构建、CI、SQL／迁移、服务、浏览器或模型请求，未提交推送。数据库和运行行为均未验收。
