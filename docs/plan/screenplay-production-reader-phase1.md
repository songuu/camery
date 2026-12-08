# T1.6 / T1.10 多集制片进度阅读

日期：2026-11-23。状态：源码开发。按用户要求未运行测试、验证或 CI，未访问数据库、执行迁移或启动服务。

## 接续范围

在[多集制片协调器](screenplay-production-phase1.md)上增加只读目录、进度入口和剧组页面。读取已有整批意图与每集真实记录，显示当前推进到哪里、等待哪个业务环节；页面不会启动批次、创建下一集、重新入队、回答 Question、审稿或采用。

原协调器逐集判定抽成同一 `productionProjection`：写分支保留原冻结意图／最新实际来源／每轮最多创建一集；`observeScreenplayProduction` 只接项目映射、generation.read、script.read 与 sourceBinding／handoff 端口，不绑定 put、start、describeSource 或模型配置。读取不能调用写入分支，也不要求当前模型配置可用。

## 目录与进度

- 新目录沿原 tenant／project／当前 subject 作者过滤，以数据库原 production_id 排序做 keyset，最多 20 条完整元信息；第 21 条只判断还有后页，不承诺 C／浏览器排序。前 20 条沿同一个 stored helper 核完整不可变意图及列／摘要绑定，损坏行不按空目录处理。
- 游标沿现有只读游标封装，绑定项目、subject、session 和目录类型。目录是 discovery_metadata，允许新增批次；回到第一页可发现之前位置以外的新项，不把跨页目录当冻结完整集合。
- 选中项使用 productionId 与完整 expectedIntentDigest 读取已存原意图，确认实际作者和业务 scope，再沿原逐集证明读取进度。部署编剧作者轮换不隐藏原作者的历史记录；目录只列自己的批次，实体读取仍核真实 intent.authorId。
- 首个原 run 精确不存在时返回 awaiting_start，runDigest 及后续证明为 null，不创建运行。读到未交付／待人审／待采用／待四账等等待点即停止；后续固定计划仅列在 plannedEpisodes，不推断其任务不存在。
- 真实前缀沿原运行身份、大纲／分集计划／规则／精确前账，继续核 delivery、原人工审稿、实际 native changeId、锁定正文与 handoff／adopted ledger。最后一集也需 handoff_ready，才投影 scripts_and_ledgers_ready；质量和合规明确 not_loaded。
- 公共 IR 契约约束连续集序、已读取前缀、各状态证明非空矩阵、就绪数与终态；完整响应上限 256 KiB，带完整 recordDigest。浏览器沿原 canonical UTF-8 SHA 检查完整响应和项目／用户／所选批次摘要，不把目录项当进度证明。

这些是逐个领域读取时所见，并非跨所有事务的同一原子数据库快照。读取期间进度和依赖仍可能变化；后续业务操作继续走各自原生当前性和人工闸门。结果不证明当前 worker 存活、费用结清、完整阶段 1 通过或法务签核。

## 默认关闭的接线

原 `screenplay-launch` 模块新增：

- `GET production-capabilities`。
- `POST production-catalog`（只读查询）。
- `POST production-record`（只读查询）。

三者复用原 project:read 边界，不新增认证体系。能力读取对有项目读权限但未接入制片阅读的其他项目返回 disabled；实体目录／记录继续固定部署项目。它们不使用 Idempotency-Key，不触发生成或业务写入。

新增 `CAMERY_SCREENPLAY_PRODUCER_READ_ENABLED`，默认 `0`，随原 screenplay launch 部署使用，与 worker 的 producer 开关、原 start 开关分别控制。读取可以在停止新生成、未配置模型或当前部署作者已变更时保留。构造阅读 runtime 只复用原连接池／仓库；没有自动建表、迁移、权限授予或真实模型调用。原意图表仍需后续显式安装，本轮没有安装。

## 剧组页面

新增 `ScreenplayProductionPane`，沿既有纸色／橄榄色剧组界面，在真实预算账本后展示：

- 明确读取“我的制片批次”，20 条游标分页；明确选择批次才读进度，无进度轮询或自动启动。
- 本次就绪集数、等待状态与 20 集本地分页；交付／人审／剧本采用／四账采用逐列展示。
- 非空证明显示“已确认记录”；null 显示“本次未确认”，因为完整 handoff 未取得不能推出采用尚未保存。未读取的后集各列均显示“未读取”。
- 原身份／版本／证明摘要按需展开，完整本次 JSON 显式导出；不按可见 20 集裁掉完整记录。

隐藏、停止或 scope／client／generation 变化沿 AbortController 与读取世代取消；成功和错误回包都检查当前绑定。根节点另沿现有 prepareBinding 拒绝旧身份的 401／403 影响新身份。面板不获取业务写锁、不新增 pending 类别，不改原 20 类待处理命令的保留与恢复。

## 源码审阅与后补

本轮源码审阅发现并修正：当前部署作者错误阻挡历史作者读取、其他项目自动能力读取误报 403、空证明字段误示“待记录”。业务、TypeScript 与目录 SQL 源码审阅已收敛，未见剩余明确 P1／P2；这不等于执行通过或界面已渲染验收。

未运行测试、验证、类型检查、lint、构建、检查脚本、Git、SQL、数据库、迁移、浏览器、模型或 CI，未提交推送、未启动服务。认证安全专项、实际部署和外部验收继续后补；阶段 1 保持开发中。
