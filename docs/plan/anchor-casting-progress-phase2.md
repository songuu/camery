# T2.2 实际 journal 进度与手动读取页面

2026-11-25，接续[专用 worker](anchor-casting-worker-phase2.md)。新增浏览器安全进度协议、只读 PostgreSQL 投影、HTTP／SDK 及试镜页面读取区；没有运行 API、浏览器或 worker。

## 同一原任务的观察

[anchor-casting-progress.ts](../../packages/ir/src/anchor-casting-progress.ts)定义最多 128 KiB 的完整观察：确切原 reference、数据库读取时间、task 状态／fence／尝试次数、connection、参考图与各原候选阶段、已完成 submit／terminal 摘要及 journal 归档摘要。候选仍用原 ID／index／seed，引用顺序完整受界，超限不截断。图像 MIME／尺寸 schema 与执行端口共用，无 Node／模型模块进入 IR。

[PostgresCastingProgressStore](../../packages/server/src/anchors/casting-progress.ts)先读不可变原 prep／launch，再对 exact tenant/task 取 FOR SHARE。既有 Durable journal 写入先取同一 task 的 FOR UPDATE，因此该 owned transaction 中读取 task、完整 journal 和数据库时间时排除 journal 并发写；不声称多个独立请求或预算／媒体也共享该快照。

最多读 129 行以检测超过 128 的 journal，逐项核版本化步骤键、kind、idempotency、原物理 binding、permit、submitted prompt、terminal、release 证据及原 archive 摘要。task 成功输出还须匹配原完整候选与实际归档规格。缺记录只显示当次 `not_recorded`，不等同于调用从未发生；unknown 保留 unknown，不推算完成百分比或编造失败原因。

归档摘要明确 `evidence=journal_archive`、`availability=not_loaded`。这次读取不下载或探测实际媒体字节；当前 budget 和 adoption 也均为 not_loaded。原任务成功、远端成功、归档回执和正式锚点采用不会互相替代。没有读取当前新来源／模式来解释旧候选。

## HTTP 与 SDK

新增 `GET /api/v1/projects/:projectId/anchors/casting/preparations/:preparationId/progress`，拒绝额外 query。复用既有 project:read 和实际业务／native／作者映射；原 owner 和准备键必须一致，响应再次核归属与摘要。不改变认证机制、访问规则或新启动开关。

API runtime 用已有专用 pool 装配进度 reader，不生成任务、预占额度、迁移或探测模型。读取已存进度不依赖当前新启动开关或当前 catalog 是否还含原模式。

[SDK](../../packages/web/src/api.ts)的 `readAnchorCastingProgress` 要求完整原 launch 与准备回执，先捕获两者，再核 launch 摘要、原 record／public digest、owner／native 项目，最后核响应完整 reference、task、候选 ID／index／seed、参考槽顺序及进度摘要。不能用另一份准备替换原进度。

## 页面行为

[AnchorCastingProgressPane](../../packages/web/src/AnchorCastingProgressPane.tsx)只在已绑定原连接、已取得实际准备回执的工作区中显示。手动按顺序 GET 原 launch／progress，没有 POST、自动轮询、健康探测或示例图片。

所有结果绑定 client、业务 scope、原 record／public digest 和活动 epoch。连接／身份／项目／活动变化时在 render 即隐藏旧结果，再中止原读请求；ticket 拦截迟回。读到 launch 但进度读取失败时，仍明确只取得历史启动，不把初始 queued／held 当作当前执行事实。

候选并列卡显示原种子、阶段记录和真实归档元数据；没有图片字节就不渲染预览。历史预算预占、当前费用未读、归档回执与当前图片未读分别表达。准备回执旧文案相应改为只证明保存，避免已有任务之后仍显示“尚未入队／生成”的过期断言。

用户可显式导出实际已核 launch.reference 给专用 worker；导出不启动任务、不包含凭据或工作流。没有在本批实际操作文件导出。

后续已补[原启动保留／重放与页面按钮](anchor-casting-launch-workbench-phase2.md)和[实际原图读取／两图并排](anchor-casting-images-phase2.md)，进度区新增完整 expectedCommand 绑定，拒绝混入另一原启动。继续补正式锚点采用及后续阶段 2 功能；尚无选图采用行为。

本批仅源码开发与只读源码审阅；未运行测试、验证、类型检查、lint、构建、CI、SQL、服务、浏览器、worker、媒体处理、实际文件导出或网络请求，未提交推送。真实页面／接口和运行行为未知，认证／安全专项与指定签核继续后补。
