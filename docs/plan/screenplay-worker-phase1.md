# T1.6 编剧生成常驻宿主与部署入口

承接[编剧生成内核](screenplay-phase1.md)、[已有运行记录阅读](screenplay-generation-reader-phase1.md)及[候选交付](screenplay-generation-delivery-phase1.md)，补实际 generation run 的发现、原任务调度和 scoped worker。本批只开发及阅读源码；依用户要求不运行测试、验证、类型检查、lint、构建、脚本、数据库、迁移、浏览器、模型、网络或 CI，不提交推送。

## 真实 run 发现与原任务尾

`PostgresScreenplayCatalog` 查询已有 `camery_screenplay.generation_runs` 的实际 tenant/project/run_id/digest；v1 原表没有 created_at 列，因而采用原 runId 的 C 排序游标，20 条分页及额外一条判尾。游标绑定固定项目／租户。目录只有发现元信息，不代替完整来源或模型证明；没有新表、迁移、run／候选／模型调用 ID。

`createScreenplayHost` 每轮限定访问数量、禁止并发 round，并保存页内剩余位置跨轮续读。一次扫描末尾后从头开始；扫描期间插入且排在已读游标之前的 run 会在下一轮完整扫描发现，不声称快照目录或立即可见。

每个 run 再调用原 store.read 和 captureScreenplayGenerationProgress，完整恢复真实来源、输出和 delivery，匹配目录 runDigest。只有原 run.authorId 与显式配置的 authorId 相同才进入原 enqueueScreenplayTask。固定作者委托来自部署配置，不从目录元信息或模型输出创建作者权限；其它作者的 run 不调度。

目录不按 currentness、delivery 或候选状态过滤。原 dispatch 先处理既有 queued／running／waiting／reconciling 等任务，再判断新任务的新鲜性；host 仅对 queued／running／waiting 调用 runTask。来源过期、已经交付或等待确认的历史运行仍可拥有未完成的已付任务尾。reconciling、failed、cancelled 不被 host 重新排队或换新 taskId，未知调用仍需原 Durable 对账。

停止信号在读取和入队前观察，入队 wrapper 再检查；正在运行的 runTask 由宿主等待返回后再释放数据库连接。没有将停止回执解释为 provider 取消已确认。

## 原 workflow 与模型边界

独立 `screenplay-worker` bundle 实例化原 generation store、真实 Outline source reader、DurableStore、BudgetLedger 和 createScreenplayWorkflow，沿原固定 reference-only task、一次预算、一次 Agent decision、原模型回执、generated 保存和 preparation／delivery 原事务继续。

`createScreenplayModelRuntime` 捕获受信任的配置；preset 和 session 比对完整 execution，包括 connection/model/mode、价格、reservation 与 limits。固定 live_model profile 仅表示这一 adapter 的声明，不能替代实际连通或费用证据。ModelSession 单次调用、规范输入最多 2 MiB、输出 512 KiB；传输 framing 额外有界，不放宽 Methods 2 MiB 原输入限制。构造 runtime、session 或 pool 都不主动向 provider 请求。

未配置文本模型时，新的非缓存调用由原 workflow 按 not_sent 失败；已保存／缓存结果仍走原恢复路径。只读记录、显式交付接口和本宿主不彼此冒充真人审稿、正式采用或四账交接。

## 配置与产物

新增 `CAMERY_SCREENPLAY_*` 命名空间，复用原有受限普通文件、大小／完整 profile 和密钥读取规则：

| 变量 | 用途 |
| --- | --- |
| ENABLED | 默认关闭；显式 1 才读取启用配置 |
| PROJECT_ID | 固定业务项目；tenant 仍由 CAMERY_TENANT_ID 提供 |
| AUTHOR_ID | 必须显式提供原 run 作者的业务身份；不从 native ID、姓名或目录猜测 |
| DATABASE_URL_FILE | 已安装来源／generation／Outline／native 表的运行连接文件 |
| TASK_DATABASE_URL_FILE | 已安装 Durable／预算表的独立运行连接文件 |
| TEXT_CONFIG_FILE / TEXT_TOKEN_FILE | 现有完整文本 profile 与独立 token 文件；不由 HTTP／模型提供 |
| WORKER_ID | 默认 screenplay-worker |
| POLL_MS / RUNS_PER_ROUND | 复用既有配置范围，限制轮询与每轮工作量 |

构建脚本加入 `screenplay-worker.mjs`；server package 提供 `start:screenplay-worker` 指向该产物。本批没有执行这些命令，也没有安装服务或修改部署中的环境。

## 后续边界

常驻宿主仅发现已由原内核保存的真实 run，本批没有新增 HTTP／页面启动命令、自动创建 run 或以默认五模块／语速补齐生产配置。下一步继续显式冻结模型 preset、真实来源与 run 的启动入口及其恢复，不把部署入口冒称用户侧生成流程已全部完成。

后续[生成显式启动](screenplay-launch-phase1.md)补独立默认关闭的 API／页面入口，保存实际来源与部署 execution 后再沿原 dispatch；本宿主仍不替用户新建 run。

认证安全及新运行角色的最小权限闭包／实际负探针依用户安排后补。现有角色核验器、旧迁移和保护未删除或改宽；新 worker 源码要求外部预先配置实际权限，不自动迁移或授权。实际连接、PG 并发／故障恢复、provider／预算联调、构建产物、浏览器、编辑器、法务与设计伙伴验收均未执行，完整 T1.6 与阶段 1 保持未完成。
