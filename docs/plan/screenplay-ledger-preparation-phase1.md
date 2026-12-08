# T1.5 / T1.6 已采用剧本的四账候选准备

2026-11-24 声明阅读接续：[本集连续性声明明细](continuity-draft-details-phase1.md)从原完整派生声明展开七类操作、实际证据和原顺序，不将声明当作已生效账本。仅源码开发，未运行测试、验证或 CI。

2026-11-24 阅读接续：[四账明细与证据](continuity-ledger-details-phase1.md)从原完整 ledger 展示四分区分页、原状态、引用与版本；候选投影不转化为采用证明。仅源码开发，未运行测试、验证或 CI。

承接[已审稿转原生候选](screenplay-native-preparation-phase1.md)和既有真实 script／ledger 交接证明，增加从已采用锁定剧本读取完整四账投影、保存原账本候选与找回原准备记录的入口。本轮仅开发及阅读源码，按用户要求不运行测试、验证、类型检查、lint、构建、数据库、浏览器、模型、依赖安装或 CI，不提交推送。

## 原剧本证明与完整四账来源

版本页只从实际已采用的 screenplay 详情，或同一真实候选的 adoption 回执及其分集范围提供来源选择。显式读取时重新取得实际 Workbench 双版本，对照 native project，再调用原 `PostgresScreenplayAdoptionSource.handoff`；原生变更、锁定正文、对象版本、审稿与采用证明仍由原读取内核重放。

原 `screenplayContinuityDraft` 投影从 handoff 提取并共用：review digest 必须匹配原 mapping，所有本地 continuity 事件只映射到该 mapping 中真实 native event refs；缺失引用或超出原 512 KiB draft 预算受控拒绝，不猜测新证据。

四账来源另经原 `PostgresContinuityStore.describeSource` 取得真实 native context 与前账。前集解析使用 `resolveContinuityNativePredecessor`，不接受客户端自报 previous ledger。对当前 context、原 draft 与完整前账重新调用原候选函数，只有完整 candidate digest 与 handoff 原结果一致才发来源头，跨读取窗口变化要求明确重读。

来源头保留实际 script proof digest／修订、native snapshot/package/context、完整 draft 摘要、四账数量、原问题数及真实 ledger_pending／handoff_ready。handoff_ready 必须有原 adopted ledger proof；不把状态计数或候选准备称作新的采用或真人交接。

## 完整值与原记录

`draft`、`ledger`、`previous`、`context`、`issues` 分区独立显式读取。previous 包装为 `{previous: 原证明或 null}`，issues 包装为完整原数组；事实、人物知情、人物状态与伏笔不截断、不改写或补造。规范 JSON UTF-8 SHA-256、完整字节数、连续 offset、source report／section／value 摘要及当前 scope／user／session 固定游标。每值最多 64 MiB，每块最多 256 KiB，响应最多 960 KiB；原领域更小的 draft、ledger、candidate 与 preparation 预算照旧。

保存后可按同一原命令只读取得真实原 preparation 回执，再明确读取／导出完整 preparation JSON。完整 JSON 的引用摘要覆盖含 digest 字段的整个原记录，与原 preparationDigest 的“不含自身 digest 的 body”口径不同；两者各自保留，不强制相等。

## 准备命令与未知结果恢复

客户端只冻结一次原 candidateId、scriptCandidateId、实际 native project／episode、snapshot/package 摘要以及原 script/draft 摘要，不提交正文 draft、前账或原生对象身份分配。服务端读取原历史剧本采用证明，复用同一投影重建完整 draft，再调用原 `PostgresContinuityStore.prepare`。historical proof 不冒称当前正文；首次准备的实际来源与快照要求仍由原 continuity 事务负责。

保存入口不在原 prepare 的 prior-command 恢复前额外执行 fresh handoff 预检，原 scope／author／target／package／draft 与 commandDigest 逐项核对。原 source／predecessor 锁、候选身份、事务与回执保持；没有新表、迁移、SQL、授权角色或模型调用。

结果未知时保留同一完整命令与 candidateId。只读 `record` 可按原 scope／命令核对已存记录；只有当前原用户与完整可见绑定一致时，页面才确认找回此次结果。不存在、读取失败或其他记录不反推未提交，也不清掉未知意图。保存后的来源 currentness 与原 reviewStatus 分别显示，已有 review 不代表 native adoption。

App 镜像保留原 tenant/user/project；会话／项目切换或 401/403 后可导出，只在原身份与项目下显式恢复。恢复不自动提交、不要求新来源覆盖原命令；移除只清本地记录，不撤销可能已保存的四账候选。未导出的窗口内存内容在关闭窗口后可能丢失。

## 运行边界与后续

新增 `CAMERY_EDITORIAL_SCREENPLAY_LEDGER_PREPARE_ENABLED=0` 默认关闭。复用已有 editorial 数据库连接及原 store，部署账户仍必须已具备所需的原读取／追加能力；代码不安装 schema、不提权或跳过数据库边界。实际连接／权限与容量没有本轮运行证据。来源与原记录阅读不依赖写入开关，保存沿 `candidate:write` 和内部 `continuity:prepare`。

接口前缀为 `.../editorial/screenplay-ledger`：GET capabilities；POST source/value/candidates/record/record-value。全部 POST 只接收至多 32 KiB 的紧凑选择器或原命令；record 与两个 value 路由仅阅读。

本轮保存的是待人审账本候选，可随后进入[四账人审入口](screenplay-ledger-human-review-phase1.md)；专用 native 候选／正式采用和新交接证明仍需继续接线，不宣称下一集已消费该候选。认证安全专项、编辑器验收、法务签核与设计伙伴确认继续后补，不判完整 T1.5、T1.6、阶段 1 或整体目标完成。
