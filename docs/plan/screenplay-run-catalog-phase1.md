# T1.6 已有编剧 run 目录与显式选择

接续[生成启动](screenplay-launch-phase1.md)和[任务阅读](screenplay-task-reader-phase1.md)，增加原作者范围的运行发现入口，减少刷新后只能手填 runId 的断点。本批只开发及阅读源码；按用户要求不执行测试、验证、类型检查、lint、构建、数据库、迁移、浏览器、模型或 CI，不提交推送。

复用原 PostgresScreenplayCatalog 的实际 generation_runs 查询，增加可选 authorId 过滤。宿主传入当前真实会话用户，HTTP 不接受替代作者。内部游标包含作者范围；公共游标另绑定 tenant/project/user/session，旧内部无作者目录继续供固定 scope worker 扫描，原游标构造不变。

每页 20 项，以真实 runId 的 C 顺序游标读取，额外一项判尾；不把 runId 排序解释为创建时间。空页和目录项都是本次发现元信息，不是 run 完整性、当前来源、任务状态、稿件完成或人审证明。扫描期间新插入且位于已读游标之前的 run 可通过明确重读第一页发现，不承诺快照目录。

POST `.../editorial/screenplay-launch/run-catalog` 沿原 project:read，仅返回本人实际 runId 与 runDigest。请求最多 32 KiB，响应最多 960 KiB；optional catalog 端口保持旧注入相容，沿原默认关闭 launch runtime 复用 source pool，没有新表或迁移。

页面明确请求目录、分页和选择。选择只带入实际 runId 与摘要、清旧只读窗口；不自动读取正文、任务、生成、交付或采用。之后原生成记录读取再比对目录捕获的 run 摘要，手改 runId 或外部导航清除旧选择摘要。普通读取复用原业务锁与 scope/epoch/abort 隔离，原 15 类 pending 和固定写入面板保留。

认证安全、实际 SQL 执行计划／容量／并发、浏览器与模型联调、编辑器、法务和设计伙伴验收后补；完整 T1.6 和阶段 1 不判完成。
