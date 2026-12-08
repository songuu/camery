# T1.5 四账原生准备与正式采用内部宿主

承接[四账人审](screenplay-ledger-human-review-phase1.md)，补齐独立的 native ledger 宿主、命令日志、事务回执和实际采用证明读取。本轮只开发及阅读源码，按用户要求未运行测试、验证、类型检查、lint、构建、数据库、迁移、浏览器、模型、依赖安装或 CI，未提交推送。源码不代表实际安装或可用运行时。

## 原来源与原生映射

`PostgresContinuityAdoptionSource` 复用原 `ScreenplayLedgerApplication.stored`，按真实普通项目／用户、历史已采用剧本证明、原 ledger preparation/candidate/review 重放来源。只有真正 reviewed 的账本且 review draft 与原剧本派生稿一致时才提供 native 来源，不能由人审理由暗改事件语义。

source 明确读取原 source revision 的 native snapshot，核 native target／project、package ID、采用状态与完整 package 摘要。首次准备还要求原 ledger 当前性、正式 head 完全一致，以及实际 snapshot/writeVersion 双版本；原 `prepareContinuityNativeMapping` 负责完整 typed ledger、基线引用及前集约束。

ChangeSet、snapshot 和 operation ID 只由宿主 newId 分配。原 episode 已有账本快照时复用该 snapshot ID，原 mapper 递增版本；不能用 journal 的唯一快照 ID 约束阻断正常更新。journal 中的 change/operation ID 仍保持独立身份约束。

历史 materialize 只用持久化的原 ID 和原 source snapshot 重编原 request；其用于编译的 current 标记不授予新写入权。首次原生提交及实际采用仍通过原 continuity `readForAdoption`、submission receipt 与 adoption guard，在原 VersionStore client 上重验真实来源和前账。

## 独立命令与回执日志

新增四表：`continuity_candidate_intents`、`continuity_candidate_receipts`、`continuity_decision_intents`、`continuity_decision_receipts`，独立于 screenplay 与普通 manual journal。它们只保存宿主身份／来源／命令和实际事务回执，不另造正式正文、typed ledger 或采用证明。

candidate businessDigest 保留 scope、actor、target、原来源、完整命令摘要和双版本，排除本次尝试新分配的三个 native ID；同一个 applicationId 并发只返回已经落库的身份集合。decision 固定原 actor、action、scope、reason、双版本与首次 at，重试不替换原决定时间或 requestId。

源码核对严格记录 schema、真实存储列、body/business 摘要和数据库 createdAt。关系约束连接真实 project/principal 映射、原 continuity preparation/review 摘要以及同 sourceKey 的 native binding，JSON 检查使用 `IS TRUE`，不以 NULL 通过约束。小 journal 逻辑上限 64 KiB，数据库格式保留头寸；完整动作回执仍限 64 MiB，问题／警告各最多 131072 条，分页不截断总数。

`preparationReceiptWriter` 与 `decisionReceiptWriter` 只作为原 VersionStore 回调，不自行开启或提交事务。组合顺序为 domain 回调先保存／核对原 binding 或 adopted proof，再在同一 client 保存 journal ACK，实际 target、request、actor、scope、reason、expectation、audit 与原 source binding 全部保留。journal 的摘要不是原生采用证明。

## 宿主操作与恢复

`ContinuityAdoptionApplication` 提供内部 prepare、candidate、decide、receiptMessages 与 proof。真实 mapped user/principal 和已有 `candidate:review` 才能发起 native 准备或决定；用户模型或命令不能提供原生授权回调、DB client 或自由对象映射。

prepare 先恢复同一 applicationId 的原 journal，再检查首次来源新鲜性；已有原 preparation ACK 不受新 head 的首次前置要求阻塞。已绑定源另起 applicationId 不会另造一份原生候选。journal 尚存但实际 ACK 缺失时保持错误／待确认，不拼凑成功结果。

decide 保留原 requestId 和原 at，采用调用 `adoptGuarded` 及原 continuity hooks；拒绝调用原 `rejectWithReceipt`。角色授权遵循原域，不另要求 adopter 必须等于 preparation 或 review 作者。采用后的返回还核实际原 native adoption receipt、原 ledger proof walk 与真实人类审计，不能只凭 status 或计数称下集可消费。

候选详情展示原 source candidate／script、整个分集、真实状态、snapshot ID/version、原 binding/request 摘要、当前双版本、独立 canAdopt/canReject 与真实准备 ACK。prepare 只生成原生候选；明确采用、账本 proof 与真人交接仍是不同结果。

## 安装与接线状态

新增显式 `migrateContinuityProjectIntents` 与独立 v1 SQL；安装器核对既有三份 project、continuity 基础及 native proof 的原迁移 checksum，使用新的 `camery_projects.continuity_migrations` 账本，不改旧迁移字节。没有运行迁移、安装前置 schema、授予角色或提升已有连接权限。

本批内部宿主没有挂载 HTTP、启动运行时、读取凭据、自动安装，或新增 native 页面按钮；后续源码接线见[四账原生工作台](continuity-native-workbench-phase1.md)。原源角色与数据库权限仍需按现有部署边界配置。现有通用候选分类没有被扩大成可自由采用四账的 manual 来源，只给回执分页增加内部 continuity 标签。

源码阅读发现的 snapshot ID 唯一约束已修为可复用；数据库、code 与 TypeScript 结论均仅限源码范围。实际事务、并发、迁移、容量、编辑器、认证安全、法务和设计伙伴验收没有本轮运行证据，不判完整 T1.5 或阶段 1 完成。
