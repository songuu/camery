# T1.5 / T1.6 已采用大纲后的多集制片推进

日期：2026-11-23。状态：源码开发；按用户要求未运行测试、验证或 CI，未安装迁移、启动 worker、创建真实批次或调用模型。

## 本轮范围

增加一个默认关闭的内部制片协调器：从已正式采用的大纲出发，按固定集序创建原生编剧生成运行，等每集真实人工审稿、剧本采用与四账采用完成，再开始下一集。已有编剧 worker 仍独占实际入队、预算分配、付费调用、未知结果对账和交付尾部。

这是阶段 1 的一段接线，不是“原作到十集”的完整制片流程。后续[上游协调内核](adaptation-production-phase1.md)及其[独立宿主](adaptation-production-host-phase1.md)已补整篇来源到 StoryBible／五件套的固定批次与发现开发，正式采用后的批次自动交接仍待接入；质量与合规流水线汇总、制片任务树与页面、并发排产、编辑器、法务和设计伙伴验收仍未补。本轮不新增认证或安全专项，也不移除现有领域授权、引用版本或人审闸门。

## 不可变整批意图

后续[上游批次关联](production-lineage-phase1.md)新增带真实关联的 v3，原 v1／v2、未关联旧摘要及固定每集身份保留，首集 launch pin 覆盖 v2／v3。关联经来源 API 读取实际证明后保存；旧 seed 只新登记 v1／v2，已存 v3 仍独立发现和恢复。

`ScreenplayProductionIntentSchema` 定义完整输入，上限 64 KiB；原版本 1 保留，后续[版本 2 创建接线](screenplay-production-start-phase1.md)补首次来源 pin 和原命令恢复：

- 业务 `tenantId / projectId / productionId / authorId`；真实 native `target` 和 `packageId`。
- 固定大纲 `outline.plan` 原 id／version 与 `outline.sourceDigest`。
- `episodes` 为从第 1 集开始的连续前缀，1–100 集；每项固定真实分集 id／version／number 和 `episodePlan` id／version，拒绝重复分集或分集计划。
- 原 `ScreenplayRulesSchema`、生成 notes 和完整规范化 execution，包括模型、价格、预留与限制。沿用原生成命令和方法的额外边界。

`PostgresScreenplayProductionStore` 只追加整批意图，不写“已通过”状态。真实项目身份映射确认后，首次生成前先固定完整记录；同业务 scope／productionId 的不同完整摘要报冲突，重启修改文件不会悄悄追加新集或改模型。没有运行时建表、授权或自动修复缺行。

每集 runId／candidateId 仅由业务 scope、productionId、episodeId 稳定计算，不含新 head、配置摘要、轮询次数或时间。新 productionId 是新的明确生产意图，操作方应避免把它当成重试按钮。

## 推进链

1. 每轮先恢复原编剧任务，再调用制片协调器。协调器先读固定 runId；仅原仓库精确 `NOT_FOUND / screenplay generation storage / run` 允许创建，其他读取错误直接保留，不能当作不存在。
2. 新运行从该集最新真实 `describeSource` 获取 snapshotRevision、packageDigest、contextDigest，检查整批固定集序、原大纲／分集计划、规则和精确前账，再沿原 `GenerationStore.start` 创建。每轮最多新建一集，不在协调器中调用模型或重复入队。
3. 旧运行先绑定原作者、候选、目标、notes、execution、固定大纲与原前账。它不依赖新的模型配置或当前性来替换身份；原 worker 继续扫描所有原运行，保留旧付费结果和恢复尾部。
4. 真实 delivery 仅表示交付。沿其实际 candidateKey 读原 preparation 与人工 review；采用推进 head 后的 `current:false` 不抹除历史人审。
5. 沿 `sourceBinding` 找到实际 native changeId，不能拿 candidateId 代替。沿原 `handoff` 读取真实剧本采用／锁定正文／当前写作依赖／四账证明；没有证明、仍有连续性问题或四账待采用就等待，不自动补审、豁免、提交或采用。
6. 下一集的真实 `previous.digest` 必须等于上一集 handoff 的 adopted digest，再由原 `start(expectedContextDigest)` 在原锁序内检查实际来源。并发变化报冲突，下一轮仍使用同一身份。
7. 最后一集也要 handoff_ready，整批才返回 `scripts_and_ledgers_ready`。该结果是 `snapshot_at_read`，质量／合规均明确 `not_loaded`；不冒充完整阶段 1、持续有效证明、任务费用全部结清或法务签核。

等待状态分别为 generation_created、awaiting_generation、awaiting_review、awaiting_native_adoption、awaiting_handoff、awaiting_ledger_adoption。逐集结果带真实 run／preparation／review／scriptReceipt／adopted ledger 摘要；未达到的项为 null。

## 部署与恢复边界

新增 `CAMERY_SCREENPLAY_PRODUCER_ENABLED`（默认 `0`）与 `CAMERY_SCREENPLAY_PRODUCER_INTENT_FILE`。后续批次发现接线使显式 `1` 可不提供文件，只发现真实已保存批次；提供文件时作为可选 seed 读取普通 UTF-8 JSON，实际读取上限 64 KiB（含增长），拒绝非普通文件和损坏 UTF-8。文件不包含模型凭据，也不提供权限回调；seed 冲突与目录推进隔离，见后续记录。

这两个配置随原 `screenplay-worker-main.ts` 使用；原 screenplay scope／author 配置仍必须显式存在。意图 scope／author 必须与部署相同；启动不自动创建 native 身份或替操作方选择大纲、模型和规则。配置关闭、配置错误或整批冲突不会换身份重发，原编剧任务恢复继续。

`migrateScreenplayProductions(pool)` 是独立显式安装入口，依赖已有项目映射、编剧生成与 native binding 表；新 SQL 文件和校验和账本不修改原迁移。运行角色需要新表 SELECT／INSERT，保留既有 worker 的权限边界；本轮没有执行迁移、授予权限或部署。关闭制片开关停止新集推进，原任务不会被自动取消。

协调器错误只暂停该轮制片推进；原 worker 先处理自己的任务。退出会等待本轮结束后释放连接，停止信号阻止继续开始下一集；已经提交的意图或 run 仍靠原身份恢复，不伪装回滚。轮询只在状态或等待集变化时记录摘要观察，错误不输出驱动原文或文件内容。

## 开发记录

业务、TypeScript 和数据库源码审阅未发现可明确确认的 P1／P2；这不是运行通过的证据。本轮只读取／修改源码和本记录，进行源码审阅。未运行测试、类型检查、lint、构建、验证脚本、Git、SQL、数据库、迁移、浏览器、服务、模型或 CI；未提交推送。运行正确性与实际数据库／worker 接续仍待用户允许后补。
