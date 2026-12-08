# T1.7 合规预审人工处置工作台

为已有合规预审结果增加逐项人工处置，并复用原目标级不可变事务。此记录描述源码开发；按用户要求未运行测试、验证、类型检查、数据库、浏览器、模型、依赖安装或 CI，未提交推送、未启动服务。认证安全专项、编辑器验收、法务签核和设计伙伴确认继续后补。

## 真实目标与完整问题集

用户从真实 compliance 报告明确选择 literal 规则结果或一个已记录模型批次。`POST .../editorial/compliance-context` 沿用 `project:read`，读取原仓库实际结果摘要、完整 findings 数量、原分区 sliceDigest、来源当前性及已有不可变人审记录。

literal 的 resultDigest 是原 `run.literal` 的规范摘要，model 是原 `batch.result.digest`。模型结果缺失时返回冲突，不能把缺批当作零问题。已有记录展示实际作者、时间、数量、摘要和完整值引用，不能以新理由覆盖。

界面用原报告分页读取该目标的实际 findings，保持 report/slice/total 绑定、连续行索引和唯一 findingId。分页读取的是目录和真实返回字段，不表示人已阅读或处置。大问题保留原完整值引用，可显式读取并导出完整 JSON；摘要不冒充全文。

## 逐项处置与整体确认

每一实际 finding 必须恰有一个 `confirm`、`dismiss` 或 `needs_expert`，以及非空、完整 Unicode、无 NUL、最多 1000 UTF-16 单元的理由。findingId 沿用原 Text(512)，不缩成普通 Id(128)。没有默认处置或自动整批确认。

只有已读取完整目标目录、实际 ID 集合无缺项无重复且每项已明确填写时才能冻结。一次保存覆盖整个原 target，不能把当前页当成全目标。零 finding 仍要明确确认空集合，不推断法律通过。

冻结完整原命令后再次明确保存。命令固定 runId、target、resultDigest 和完整 dispositions，不生成新操作身份。目录翻页不丢失已有草稿；读取、冻结、保存与其他质量理由/周期面板互斥。未冻结草稿仅在当前面板内存中，切换目标或身份前需要完成处理。

## 原事务、历史回执和未知结果

`POST .../editorial/compliance-reviews` 沿用 `candidate:review`，内部仅映射原 `compliance:review`。调用原 `PostgresPrecheckStore.review`，沿用真实完整 findings 对照、顺序归一化、不可变记录、当前来源及原锁序。来源检查之前先恢复完全相同作者与处置集的旧记录，不由当前报告读取提前挡住原回执恢复。

服务端从实际返回记录核对 tenant/project/run、target/result、作者、完整数量与规范 decisionDigest。该摘要来自按 findingId 排序后的完整 `{target,resultDigest,dispositions}`，只用于绑定返回的真实记录，不由客户端摘要授权写入。原 native findings 顺序与提交顺序不同也不会错当另一处置集。

回执保留真实 actorId、at、原记录 digest 和完整值引用，标记 `historical_integrity`。结果未知时保留冻结原体，只精确重试；未知后的明确拒绝不证明首次没有保存。会话或项目切换后外壳内存镜像可导出，不跨身份自动重发；关闭前需手动导出，移除本地记录不撤销可能已保存的记录。

成功后父报告要求明确重读。合规 reportDigest 仍绑定原运行/批次/完成/当前性元信息，不宣称它覆盖全部人审正文；人审分区的实际 sliceDigest 与原记录摘要继续绑定具体内容。

## 预算与默认配置

新写路由单独支持最多 32 MiB 命令、65536 项；其他 editorial 请求仍为 32 KiB。原仓库仍有完整记录 32 MiB 预算，元信息也计入，超出时受控拒绝，不做截断或部分保存。响应沿用 960 KiB 预算，超过内联阈值的完整记录仅返回摘要及长度引用，随后可在原 human_reviews 分区完整读取。

浏览器大命令边界显式支持 65536 项，不借用默认 16 KiB 输入/8192 项边界。新增 `@camery/methods` workspace 依赖与锁文件 importer，只声明源码依赖，未安装或确认本机链接状态。大量 findings 的内存、分页重复历史读取成本和交互体验尚无运行证据。

新增独立 `CAMERY_EDITORIAL_COMPLIANCE_WRITING_ENABLED=0`，默认关闭；宿主显式开启、原 writer 存在且当前身份有 review 权限后才允许新的保存。没有新增表、迁移、角色或法律规则版本。

人工处置仍为 advisory 记录，`legalClearance:false`、`mediaQualityVerified:false`、`advancesStage:false`。不调用模型、改稿、解除锁、采用候选、推进质量周期或代替法务签核。完整 T1.7、阶段 1 和整体目标仍未判定完成。
