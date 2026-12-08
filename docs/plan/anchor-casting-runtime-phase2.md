# T2.2 宿主配置、模式目录与目录页面

2026-11-25，接续[准备保存与原请求恢复](anchor-casting-storage-phase2.md)。本批将宿主安装配置接入 `main.ts`，增加项目目录 HTTP／SDK 及手动目录阅读面板。仍没有实际生成或运行验收。

## 启动配置

[配置读取](../../packages/server/src/anchors/casting-config.ts)捕获声明的环境数据后才读文件；关闭时不读取文件、凭据或模式。启用需要已经配置的同租户 Project runtime、安装部署文件及独立试镜准备存储 URL 文件，URL 指向与原生项目相同的数据库。

| 环境变量 | 语义 |
| --- | --- |
| `CAMERY_ANCHOR_CASTING_ENABLED` | 省略／0 关闭，1 启用宿主；不接受其他值 |
| `CAMERY_ANCHOR_CASTING_CONFIG_FILE` | 启用时必填，运行进程内的绝对路径，指向安装部署 JSON |
| `CAMERY_ANCHOR_CASTING_DATABASE_URL_FILE` | 启用时必填，运行进程内的绝对路径，指向独立数据库凭据文件 |
| `CAMERY_ANCHOR_CASTING_PREPARATIONS_ENABLED` | 启用时省略／0 只保留目录和原记录恢复；1 允许保存新准备单 |
| `CAMERY_ANCHOR_CASTING_LAUNCHES_ENABLED` | 后续新增，省略／0 关闭新启动，1 开放原子预算／入队；原启动历史仍可读取／重放 |

关闭时须移除本模块其余变量，避免遗留文件／开关造成错误启用预期。拒绝直接 `CAMERY_ANCHOR_CASTING_DATABASE_URL` 或 `CAMERY_ANCHOR_CASTING_CONFIG`。环境示例只在 [API 示例](../../deploy/.env.api.example)增加默认关闭项和注释，没有创建或读取实际用户配置／凭据。

部署文件必须是实际常规 UTF-8 文件，总量不超过 16 MiB；读取过程包括增长检测、fatal UTF-8、重复 JSON 键／非有限数拒绝及既有 JSON 深度／字段预算。文件路径、命令正文和目录接口不会替对方提供权限。

## 部署文件内容

[部署 schema 与目录工厂](../../packages/server/src/anchors/casting-catalog.ts)接受以下安装者数据：

- `schema=camery.anchor-casting-deployment/v1` 与实际业务 tenantId。
- `modes`：最多 64 个完整既有 `ModeDefinition` 发布，ID／版本不重复，继续包含原能力、成本、质量及证据声明。真实 mode pin 必须来自同一注册内容的摘要，不能填占位摘要或猜测模型能力。
- `profiles`：最多 128 个唯一配置，每项包含 label、description、明确的业务 `projectKeys` 及完整原 `AnchorCastingProfileSchema`。每项最多 256 个唯一项目键，同一项目最多 32 个配置；不提供通配项目或默认配置。

安装配置必须绑定可解析的 image + comfyui 模式和相同 connector profile；anchor 配方至少保留 identity／appearance／anchorLighting。必需参考槽与映射精确对应，四个动态参数、固定参数和参考参数不重叠并完整覆盖 API 工作流映射。画风图配置还须支持画风文字段。工作流由纯模板构造器检查声明形状，不填虚构输入、不发送请求。

模式 register 仅在安装工厂私有注册表执行，对外只提供固定 pin 的 resolve／compile。各项目只得到明确绑定的配置。目录成本和候选准备复用[同一微单位估算器](../../packages/server/src/anchors/casting-cost.ts)，未改变原准备的费用口径。

模式和配置数组可为空，支持保留原记录恢复的部署；空目录不补示例模式、默认价格、图片或连接。旧原记录重放仍只读已保存完整输入，不依赖当前模式／工作流是否还安装；新建开关在原记录查找之后才生效。

## 公开目录

新增 `GET /api/v1/projects/:projectId/anchors/casting/catalog`，复用现有 project:read 和宿主原生映射。返回实际 owner／业务项目／原生项目归属、部署摘要、当前新建开关及完整项目配置清单。

每项手工投影 label／description、模式 pin、配置／工作流摘要、根图与画风图是否必需、槽位名称、视图／样式文字／备注配方支持、尺寸／比例／参考／并发／提示长度声明及其来源／版本／证据，另含单候选费用估算。工作流正文、固定参数、本地路径、数据库 URL 和凭据不会进入目录。

未知能力、未声明列表、分词器缺失、参考数量／槽不兼容、未知价格及实际参考图传输尚未发生分别保留说明；不把“已安装”解释为执行可用。所有连接状态固定为 `not_probed`，整个目录 `source=installed_configuration / generationState=not_requested`。

单公开配置上限 64 KiB，完整目录和 HTTP envelope 上限 1 MiB；按项目先处理完整清单再校核总预算，超限拒绝，不分页截断后声称完整。多项目绑定共享已冻结声明，避免将同一配置重复复制为驻留大对象。目录每次仍绑定请求实际 owner 并重算全体摘要。

## 进程生命周期与页面

[runtime](../../packages/server/src/anchors/casting-runtime.ts)复用 ProjectHost 的 identities／versions，单独创建准备存储 pool，并安装固定目录／模式端口。[main](../../packages/server/src/main.ts)现在实际读取本模块配置、绑定同 tenant ProjectHost、把 options 交给已有可选 HTTP 模块，并在正常关闭及启动失败时释放准备存储资源。连接池最多 4 个连接，连接等待 5 秒，空闲 30 秒，查询／statement timeout 15 秒。

本模块不运行 DDL、角色探测、Comfy 健康请求或 worker。后续已补[原子启动／预算及 002 迁移](anchor-casting-launch-phase2.md)及[专用 workflow／工厂](anchor-casting-execution-phase2.md)源码；真实宿主适配器和启动进程仍待接线。现有其他模块的生命周期规则保留。源迁移函数仍需安装者单独调用；没有新增安装 CLI、迁移 bundle、Compose overlay 或实际文件挂载，不能仅凭 `.env.api.example` 声称容器已部署此模块。

[SDK](../../packages/web/src/api.ts)新增 `readAnchorCastingCatalog`，绑定 owner／business project 并重算完整目录 digest。[目录面板](../../packages/web/src/AnchorCastingCatalogPane.tsx)挂在原生锚点工作区，手动点击才读取；展开配置可见尺寸、图像要求、提示限制、声明来源及费用。归属／client／active／blocked 变动通过 epoch 隔离迟回，父组件按原 scope epoch 挂载，原待确认写命令管理没有改动。

目录首批只阅读声明；后续已接[配置明确选用、准备编辑和原命令恢复](anchor-casting-workbench-phase2.md)源码。空目录、未配置服务和未知费用明确显示，没有假候选图。预算／队列、真实图像传输与 Comfy 执行／归档、并排选图及正式锚点采用仍待推进。

本批只做源码开发和只读源码审阅；未执行测试、验证、类型检查、lint、构建、CI、SQL／迁移、服务、浏览器或模型请求，未提交推送。没有读取真实部署文件、数据库秘密或用户下载模型目录；实际启动、连接及出图效果未知。认证、安全专项及其他指定签核继续后补。
