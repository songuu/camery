# T2.3 API 运行装配与识别配置目录

后续页面开发见[原请求恢复、启动与结果页面](appearance-recognition-workbench-phase2.md)。以下记录保留本批装配时的边界。

2026-11-25，接续[实际任务与结果读取](appearance-recognition-read-phase2.md)。本批新增 API 启动配置、拥有连接池的宿主装配、只读配置目录及原文页面的手动目录入口。只开发源码，没有启用模块、读取实际配置或运行服务。

## API 宿主

[配置读取器](../../packages/server/src/anchors/appearance-recognition-config.ts)默认关闭，只有明确设置 `CAMERY_APPEARANCE_RECOGNITION_ENABLED=1` 才读取显式绝对路径的部署 JSON 与数据库 secret 文件。禁用时不读文件；遗留的其他本模块配置会报错。拒绝直接 JSON／数据库 URL 环境变量，不补默认模型、连接或 profile。

- `CAMERY_APPEARANCE_RECOGNITION_CONFIG_FILE`：部署声明，schema 为 `camery.appearance-recognition-api/v1`，固定 tenantId，最多 32 个唯一 profile。
- `CAMERY_APPEARANCE_RECOGNITION_DATABASE_URL_FILE`：数据库连接文件；需要与已启用 Project adopter 指向同一 host／port／database。
- `CAMERY_APPEARANCE_RECOGNITION_STARTS_ENABLED`：默认 `0`，只限制新的启动；原回执、进度与结果读取不受新启动开关影响。

配置文件最多 1 MiB，以完整严格 JSON 读取。数据库 authority 复用仓库原 Outline adopter 的参数白名单解析，抽到[公共 helper](../../packages/server/src/postgres-authority.ts)，两端均排除可覆盖实际连接目标的 query／重复参数再比较。没有变更原 Outline 的连接角色策略，也没有探测或安装数据库权限。

[runtime](../../packages/server/src/anchors/appearance-recognition-runtime.ts)在创建 pool 前捕获完整配置、固定 method pin、编译各 profile 的单次 Agent 预占及完整目录。一个 owned pg.Pool 复用给原 start/find 和 progress/result；构造不查询数据库、不运行 DDL／迁移、不创建 worker 或模型 session。API 宿主仍只接收明确启动请求，不执行识别。

四个端口绑定 owned 方法身份，并保持输入在首次 await 前捕获。close 先拒绝新操作，再等已接收操作完成，最后关闭 pool；重复 close 共用同一 Promise。[main](../../packages/server/src/main.ts)在既有 casting projectOptions 上合并识别端口，保留 casting 原守卫；应用关闭后有序排空识别宿主。

## 安装声明目录

[协议](../../packages/ir/src/appearance-recognition-catalog.ts)与 `GET /api/v1/projects/:projectId/anchors/appearance-recognition/catalog` 只返回已安装的配置声明，带实际 business/native project、user／author、完整正文 digest。HTTP 和 SDK 保留完整 1 MiB 边界。`canStart` 只说明当前安装开关、非空配置和既有 candidate:write 能力；不保证原 source、实际预算或模型连接可用。

每个条目包括 profileId／profileDigest、名称／说明、固定 method、声明的 model identity／connection／mode digest、live 或 synthetic 标识、一次预占的 token／费用上限及可空报价。状态固定为 installed_declaration_only、not_probed、actualCost not_loaded，不以配置存在冒充模型连通或实际费用。

Profile 新增可选 label／description；不为旧存储 profile 补默认字段，旧省略字段继续保持原摘要。新声明的名称／说明若变化也会改变 profileDigest；已保存任务始终消费自身的原 profile，不被当前目录替换。

## 页面入口与后续

[配置目录页面](../../packages/web/src/AppearanceRecognitionCatalogPane.tsx)出现在已读取的完整原文来源后，用户明确点击才读目录。卡片展示模型声明、合成回放区别、单次预占上限、可空报价与未知实际费用；没有启动动作。读取结果绑定 source.digest、client、活动范围及 native project，切换来源或离开后隐藏旧结果并取消只读请求。

下一步接未按 scope 重挂的原启动 pending owner、完整原请求保存／恢复、明确启动动作与进度／待审结果页面。Worker 运行配置／CLI、显式已知尾部恢复、人工审阅和集段变体仍待开发；本批不把 API 端口接线称为完整真实出图闭环。

本批仅源码开发及一般／TypeScript／数据库源码审阅。未运行测试、验证、类型检查、lint、构建、CI、SQL、迁移、CLI、服务、worker、浏览器、实际配置／凭据／模型／预算／媒体或网络操作，未提交推送。运行行为未知，阶段 2 尚未完成；认证／安全专项与指定外部验收继续后补。
