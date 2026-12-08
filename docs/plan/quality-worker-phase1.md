# T1.8 固定项目质量三轮审稿宿主

2026-11-23：源码开发记录。未执行测试、验证、类型检查、lint、构建、SQL／数据库、迁移、浏览器、模型或 CI，未提交推送、未启动 worker。认证安全、编辑器验收、法务及设计伙伴确认后补，不判完整 T1.8 或阶段 1 完成。

## 本轮执行基础

新增独立默认关闭的 quality-worker 配置、模型装配、常驻扫描宿主及 bundle／启动入口源码。宿主只消费原 camery_quality.runs 已存在运行，核真实 runDigest 与显式部署的原作者；按原 batch identity 调用 enqueueQualityBatch 与 createQualityWorkflow，沿原 Durable／BudgetLedger 恢复。

原 dispatch 先确认旧任务／已存结果，再决定新派发的当前来源及阶段条件。宿主扫描旧周期和已有阶段的原任务尾部，不预先按当前来源、最新阶段、完成人审与否过滤。只对 queued／running／waiting 调用 runTask；reconciling／failed／cancelled 保留原身份，留待明确协调，不能换任务冒充重试。

## 有界续扫与阶段完成

目录复用原 PostgresEditorialRunCatalog 的 quality 分支，真实 runId 稳定分页，不捏造创建时间。每次完整目录扫描采用一个 scanPass；每个已有周期、每个前置证明已具备的角色选择 `scanPass % batchCount`，最多六个地址。下一遍目录才推进 pass，8192 遍循环覆盖所有原协议允许的批次索引；每个角色按自身批次数取余，小批次不会等待大运行扫完全部批次。无跨运行无限 Map，保留至多一页身份和当前运行六个地址。

每轮分别限制新访问运行数和 batch dispatch 数，达到上限保留当前地址及目录位置，后续继续。没有 plan 的结构阻塞运行不捏造 batch 0，后续角色只在原前序 stage proof 已有时进入。

Stage coverage 只聚合原批次表的 count／min／max，不读取大正文。主键唯一的完整索引覆盖齐备时，仅调用原 completeStage；实际全部结果、摘要、来源、顺序、作者和事务锁仍由原仓库重放后才产生 stage proof。CONFLICT／INCOMPLETE 保持等待，不解释为通过。production 结束仍由原状态停在等待人审归并；宿主不 resolveCycle、豁免、修订第二周期、重启第三周期、relay、采用或创建新 run。

## 运行时配置源码

- `CAMERY_QUALITY_ENABLED` 默认关闭；启用时显式设置既有 tenant、QUALITY_PROJECT_ID、QUALITY_AUTHOR_ID、QUALITY_DATABASE_URL_FILE 和 QUALITY_TASK_DATABASE_URL_FILE。原作者不从目录元信息或任意客户端参数推断。
- 可设置 QUALITY_TEXT_CONFIG_FILE／QUALITY_TEXT_TOKEN_FILE，使用原有受限普通文件读取。STORY／CONTINUITY／PRODUCTION 可分别用 `CAMERY_QUALITY_<ROLE>_TEXT_CONFIG_FILE`／`..._TEXT_TOKEN_FILE` 覆盖；未覆盖角色继承 shared reviewer 配置，全部缺省时仍允许原缓存恢复路径。
- 一个独立审稿 profile 可供三角色使用，也支持三个不同 profile。session 按原完整 execution 匹配，包括价格、预留和总限额；相同 execution 指向矛盾私有连接配置时拒绝，不猜测供应商。当前未提供的 profile 不替换原执行配置。
- Story reviewer 与 producing model 的独立性仍由原 QualityRun/source gate 判定；使用独立 QUALITY 命名空间不等于自动满足该业务条件，也不把编剧 writer profile 直接当审稿配置。
- ModelSession 仍一次调用、2 MiB input／512 KiB output；构造 transport 不调用供应商。缺配置或模型不匹配不称作已执行；未知原任务保持显式协调边界。
- QUALITY_WORKER_ID、QUALITY_POLL_MS、QUALITY_RUNS_PER_ROUND 延用原配置边界；新增 `CAMERY_QUALITY_BATCHES_PER_ROUND` 默认 20、范围 1–50。启动脚本源码为 start:quality-worker，对应 dist/quality-worker.mjs；本轮没有执行它。

固定 host 只给原 scope 的 quality:read／quality:run／outline:read／screenplay:read，不授予人审或修订动作。未自动安装 schema、改变角色或权限、接入公共新 run 启动／修订页面。停止时拒绝新 enqueue／stage 完成，等待正在执行的原 runTask 后再关闭两库 pool，保留付费写回和结算尾部。

## 原接口保持

从 captureQualityBatchProgress 抽出 captureQualityProgress，按各完整来源／preparation 独立边界捕获，支持 blocked 的 null plan；旧 batch 入口继续使用它并核原模型回执。不把完整材料塞进 8 KiB Durable reference，不改变原任务／模型调用／预算身份。

公共明确启动、第二周期新来源修订以及真实部署、进程恢复、数据库／模型等执行证据仍需后续推进；本记录仅说明源码边界，不证明三轮实际已完成或已验收。
