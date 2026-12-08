# T1.7 / T1.8 合规与质量历史报告阅读

新增“合规与质量审阅”工作台入口、只读报告契约和可选运行时，消费现有合规/质量仓库的真实历史重放结果。源码开发不代表运行验收：按用户当前指示，未运行测试、验证、浏览器、数据库、模型、依赖安装或 CI，未提交推送或启动服务。认证安全专项、规则法律生效、真实模型质量和外部人工验收继续后补。

追加的质量逐项人工理由读取见[人工保留明细](quality-human-details-phase1.md)。下文“quality 明细未加载”描述首批只有控制摘要的状态；新只读 port 可用时，报告头会明确提供实际周期汇总与 waivers 分区，未配置 port 时仍保持 not_loaded。

## 既有权威

- 合规：复用 `PostgresPrecheckStore.read/readBatch/readReview/isCurrent`；保留原稿/规则摘要、完整 manifest、字面命中、原始模型 DTO、归一化判定、模型回执和真实人类 dispositions。
- 质量：复用 `PostgresQualityStore.read/readBatch/isCurrent`；保留原两周期与 story / continuity / production 阶段、结构/配置问题、unknown roles、起名/俗套评分、实际原文 units/common/topics、原始模型 DTO、归一化判定、回执及控制记录。

只向页面提供 read ports；没有调用 start/saveBatch/review/waive/resolve/relay，不调度模型、不改变正文/锁/账本/规则或共享黑板。既有仓库继续验证真实历史、源证明、原收据、范围与摘要，不能用传入 JSON 代替这些读取。

项目读取沿用当前会话的 `project:read`。服务端固定 tenant/project/user，宿主回调只允许同作用域的 compliance/quality/outline/screenplay 读取动作；请求体没有 actor、tenant、回调或数据库。来源适配仍在原数据库连接及域仓库中执行，不绕开原来源读取。

## 公开只读协议

`@camery/ir/editorial-review` 是纯浏览器契约，不反向依赖 script/compliance。统一路径 `/api/v1/projects/:projectId/editorial`：

| 方法与路径 | 作用 |
| --- | --- |
| GET capabilities | 启用状态、支持的报告种类、readOnly |
| POST header | 以真实 kind/runId 读取原报告元信息、来源当前消费条件与覆盖记录 |
| POST page | 指定报告摘要、分区、真实周期/阶段/批次及游标的完整行页 |
| POST value | 超大原始行的摘要绑定 JSON UTF-8 字节页 |

当前需要实际 runId，不自动扫描数据库或创建示例报告。每个页面保存原查询；翻页/导出沿原 kind/runId/section/cycle/phase/batchIndex，不把新选择器拼进旧页。质量的全局分区、周期分区、阶段 manifest 与实际批次分区严格区分；合规没有 quality 周期/阶段地址，human_reviews 不带批次时查询字面规则的人审记录。

`reportDigest` 固定报告状态、来源及元信息，不宣称是全部未加载正文的摘要；`sliceDigest` 绑定本次分区的全部原始行及可用状态，后续游标另绑定用户/会话。源条件、控制状态、分区或行内容变化后受控拒绝旧游标，需明确重读。

## 完整性与有限展示

头信息区分 `sourceStatus: historical_integrity` 与每周期 currentness。current/changed 是原仓库对当前消费条件的判定；changed 可包括来源变更或旧周期已被替代，不把历史完整性升级为当前来源证明。

覆盖表保留 expectedBatches、recordedBatches、complete、issueCount；未知数量保持 null，不用 0 填充。质量 manifest 只列实际计划及单元，未读取的批次标为 not_loaded；只有原阶段完成 proof 才提供完成批次数。结果还没有保存时 availability=missing、total=0，不能解读为零问题或审核通过。

所有头信息固定 `requiresHumanReview=true`、`mediaQualityVerified=false`、`legalClearance=false`。字面规则仍是 unverified_configuration，质量经验规则仍是 unvalidated；模型 not_flagged/clear 只是该文本/类别上的意见，reviewed_candidate 也不是采用、法律许可或成片质量结论。

质量目前提供 controls 与原阶段/豁免摘要；`humanReviewDetail: not_loaded` 明确没有加载逐项豁免理由，不声称完整人审明细已交付。合规仅展示原仓库实际存在的人类处置，缺记录保持 missing；不生成确认或专家签核。

请求上限 32 KiB、响应上限 960 KiB，行页最多 50 条、工作台默认 20 条。服务端选择完整前缀，保留 total 和实际下一游标，不按固定页长推导全局位置。行不超过 16 KiB 时内联完整 JSON，否则返回 canonical JSON UTF-8 的 SHA-256 和完整字节数，经 value 分块读取；摘要卡片不是原始记录的替代。

浏览器只有明确导出操作才取完原行，核对 tenant/project/run、报告/分区摘要、地址、原 index、offset/total、base64url、SHA-256、UTF-8 与 JSON 后导出。最多 64 MiB，超限明确拒绝，不截前缀充当全文。原始 DTO、归一化判定与原 ModelReceipt 分开展示，文件值摘要不替代模型原 input/output digest。收到页面或文件不表示人已阅读或已处置。

## 可选运行时

`CAMERY_EDITORIAL_ENABLED=1` 才组合运行时，默认关闭；连接来自 `CAMERY_EDITORIAL_DATABASE_URL` 或 `_FILE`。该数据库须已安装并可读取原合规、质量及来源表；使用既有 Outline/Screenplay/Generation 读取器在同一数据库重放，没有自动安装、授权、启动 worker 或模型会话。

新增 server → compliance 的 workspace 依赖及对应 lock importer；未执行安装。main 负责 tenant 匹配、资源组合与关闭，未配置时页面显示待接入，不继续内容请求。

页面按 client/generation/project/tenant 隔离。修改 kind/runId 清空旧报告，修改分区/周期/阶段/批次取消旧读并清页，隐藏时停止新读取。没有 localStorage、自动抓全报告、自动重试付费调用或人审写入。完整 T1.7/T1.8 与阶段 1 仍未由本轮源码证明完成。
