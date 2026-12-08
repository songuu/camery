# T1.7 固定项目合规预审批次宿主

2026-11-23：源码开发记录。未执行测试、验证、类型检查、lint、构建、SQL／数据库、迁移、浏览器、模型或 CI，未提交推送、未启动 worker。认证安全、编辑器验收、法务及设计伙伴确认后补，不判 T1.7、召回率目标或阶段 1 真实验收通过。

## 本轮执行基础

新增默认关闭、固定项目及显式原作者的 compliance-worker 配置、模型运行时、常驻宿主与 bundle／启动脚本源码。只发现原 camery_compliance.runs 的已存运行，不创建扫描 run、采集规则、激活或签核政策；每个 run 继续使用原不可变 policy、来源、批次 manifest 与执行配置。

宿主从原 EditorialRunCatalog 的 compliance 分支取得真实 runId／digest，原 read/captureScanProgress 再绑定完整 run 与配置作者。每个完整目录 pass 对每个运行处理一个 `scanPass % manifest.length` 原批次；pass 在 8192 范围循环，最多保留一页身份，每轮最多处理既有 runsPerRound 个运行。大运行不会要求先扫完整 manifest 才访问后续运行，也不按伪造创建时间排序。

## 原任务与完成记录

- 沿原 enqueuePrecheckBatch 派发，不在它之前增加全局 currentness、未完成或人审状态过滤。已完成／来源已变化的 run 仍可能有原付费、写回和结算尾部，按原 task/call/allocation 继续。
- 只对 queued／running／waiting 执行原 runTask；reconciling／failed／cancelled 保留原身份供明确协调，不换任务重发，不把已存 completion 当成预算尾部已经结束。
- 执行返回后重新读取原进度，真实 batch 引用覆盖完整 manifest 时才尝试原 store.complete。原完整结果、digest／counts、source fresh、作者和事务锁仍由原仓库处理；引用数量不是完成证明。
- 原 complete 的 CONFLICT／INCOMPLETE 保留为等待，缺批或未知模型结果不填“通过”。保存的 completion 仍是 complete_advisory_precheck，requiresHumanReview:true、authority:unverified_configuration，不是人审或法律放行。
- 不调用 review／人类处置，不生成签核、采用、relay、修改稿件或触发其他阶段。

captureScanProgress 按原完整 run（40 MiB）、batch 引用（1 MiB）、completion（1 MiB）分别捕获，不把聚合材料压进 8 KiB Durable reference。helper 校核作用域、原 run 摘要、manifest 索引、completion 作者／摘要和批次引用一致性；数据库行和每个完整模型结果的证据仍由原 read／complete 承担，不用协议捕获替代数据库证明。原 batch 捕获与 workflow 的语义未改。

## 运行时边界

`CAMERY_COMPLIANCE_ENABLED` 默认关闭；启用时显式配置既有 tenant、COMPLIANCE_PROJECT_ID、COMPLIANCE_AUTHOR_ID、COMPLIANCE_DATABASE_URL_FILE 和 COMPLIANCE_TASK_DATABASE_URL_FILE。模型使用独立 COMPLIANCE_TEXT_CONFIG_FILE／COMPLIANCE_TEXT_TOKEN_FILE，复用既有受限普通文件读取，不从 HTTP 或目录条目推断模型和作者。

COMPLIANCE_WORKER_ID 默认 compliance-worker，POLL_MS／RUNS_PER_ROUND 沿既有配置范围。模型 session 精确匹配原完整 execution，包括 provider identity、价格、预留和总限额；一次调用、2 MiB input／512 KiB output。没有当前模型配置时仍装配原 workflow，让已存决策／结果走其缓存恢复路径；不凭空提供替代配置，不冒称未送达调用已执行。

原 worker host 仅授权固定 scope 的 compliance:read／compliance:scan，不授予人工审阅。来源 host 保留同 actor／scope，将原 source 读取动作映射到已授权 compliance:read。源库 pool 用原大纲／剧本／预审仓库，任务库 pool 用原 Durable 和 PostgresBudgetLedger；没有新 SQL、表、迁移、角色、授权或运行身份扫描。

停止时拒绝新 enqueue 与 completion，等待正在执行的原 runTask 后再关闭两库 pool，保留付费持久化和结算尾部。源码新增 start:compliance-worker 与 dist/compliance-worker.mjs 入口，本轮未执行构建或启动。

公共新扫描创建／规则配置入口、真实部署、进程恢复、分类器及召回率和法务签核等仍需后续推进。本记录只说明源码边界与阅读记录，不提供运行通过或法律适用结论。
