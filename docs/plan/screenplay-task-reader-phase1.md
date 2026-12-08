# T1.6 原编剧任务与预算证据阅读

接续[生成启动](screenplay-launch-phase1.md)，新增所选真实 run 的任务／日志／预算阅读。本批只开发与阅读源码；按用户要求不执行测试、验证、类型检查、lint、构建、脚本、数据库、迁移、浏览器、模型、网络或 CI，不提交推送。

## 真实来源与两个数据库边界

应用先沿原 generation.read／captureScreenplayGenerationProgress 核实际 run、原作者与所选 runDigest，之后才读取任务数据库。只允许当前原作者读取，不从 HTTP 接受 taskId 或替代作者；固定 taskId 由原 screenplayGenerationTaskId 计算。

Task、steps、events 和该任务的实际预算分配／事件在同一个 REPEATABLE READ READ ONLY 事务中读取。原表只读，没有 claim、锁定任务、信号、重试、取消、对账、预算分配或结算写入。全文查询前按行数及原行 JSON 字节统计限制完整窗口，超限拒绝，不截断日志。

task input 必须绑定原项目／run／runDigest、workflow／版本、原入队身份。预算继续使用原 project／allocation codec、taskFingerprint 和 settlementDigest，并与原运行预算及 budget.allocate journal 关联。

来源与任务库不冒称跨库原子快照。读完任务窗口后再次读取原 generation 历史完整记录；若任务 output 声称 awaiting_review，核实际 generated／delivery／preparation 后才显示该业务结果。任务 succeeded 与业务 blocked 分开，二者均不替代真人审稿、原生采用或四账交接。

## 状态与完整记录

头部保留本次 observedAt、实际状态、attempts／fence、步骤计数、外部 running／unknown、事件计数和实际预算。task:null 只说明本次未找到相应任务，不推断从未调度。预算未找到、尚无分配、已有记录分开；held 是预留，settled 的 confirmation 是宿主确认，liveUsage:unknown 和 paymentStatus:not_loaded 保留。

完整原 JSON 包含任务 input／output／error、全部步骤及原事件、预算定义／分配和其原事件，并以完整字节摘要引用。observedAt 只在头部，不进入原值摘要，避免稳定终态仅因查询时点变化而失效。任务租约、事件、结算或实际生成交付变化则改变完整窗口；旧窗口拒绝继续拼接，需要明确重读。

每值最多 64 MiB、分块最多 256 KiB、响应最多 960 KiB。前端核连续 offset、完整长度、base64url、SHA-256 与严格 UTF-8 后展开和导出原 JSON；金额按整数／BigInt 展示，不用浮点计算微单位。原记录引用不是当前源新鲜性或真人阅读证明。

## 接线与保留

新增 `GET .../editorial/screenplay-launch/task-capabilities`、`POST .../task`、`POST .../task-value`，沿原 project:read 加实际原作者与 run 摘要；请求最多 32 KiB。能力只表示端口配置，不代表数据库或实际任务可用。

复用 launch runtime 的原任务 pool，可选 taskEvidence 端口保持旧注入相容，不加新表／迁移或自动授予。页面固定挂在已有生成记录下，由用户明确读取；不自动轮询、执行、恢复或结算任务。普通读与原写流程互斥，能力读不占共享业务锁；原 15 类 pending 及固定写面板保留，不新增待确认命令族。

认证安全、实际隔离性／并发／容量／执行计划、故障恢复、浏览器、编辑器、法务和设计伙伴验收继续后补。完整 T1.6 与阶段 1 未判完成。
