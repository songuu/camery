# T1.5 已采用剧本四账候选的人审

2026-11-24 历史决定阅读接续：[已存四账人审与完整理由](continuity-stored-review-phase1.md)展示原审阅／拒绝、实际作者时间、完整理由及对应原问题，保持合法历史人改输出和原 ACK 语义，不替换草稿或新做决定。仅源码开发，未运行测试、验证或 CI。

2026-11-24 问题定位接续：[四账审阅问题的原记录定位](continuity-issue-location-phase1.md)沿实际问题路径／事件身份定位原声明或原投影伏笔，必要时先完整读取；保留原理由、目录接收进度和冻结命令。仅源码开发，未运行测试、验证或 CI。

2026-11-24 原稿阅读接续：[本集连续性声明明细](continuity-draft-details-phase1.md)便于逐项阅读原声明、知情依据、角色状态及伏笔动作，保留原问题、理由与冻结命令。仅源码开发，未运行测试、验证或 CI。

2026-11-24 阅读接续：[四账明细与证据](continuity-ledger-details-phase1.md)在原准备上下文的完整账本值下提供分页与搜索，保留原理由和冻结命令，不编辑账本或代替人审。仅源码开发，未运行测试、验证或 CI。

承接[四账候选准备](screenplay-ledger-preparation-phase1.md)，增加明确读取原候选、逐项警告理由、沿原账本审阅事务保存和原回执恢复。本轮仅开发及阅读源码，按用户要求不运行测试、验证、类型检查、lint、构建、数据库、浏览器、模型或 CI，不提交推送。

## 原候选与当前审阅窗口

从准备回执带入真实完整 prepare command，或由另一位有权审阅者明确粘贴该原命令后读取。原准备作者与当前审阅者分别保留；读 context 不要求二者相同，写入仍需要当前 `candidate:review` 与原 `continuity:review`。

服务端沿原历史剧本采用证明和候选读取，重放原完整 preparation/candidate/draft/previous；审阅窗口固定原候选与准备摘要、来源 currentness、已有 review、原问题集合与当前审阅能力。窗口的 contextDigest 描述这些审阅条件，区别于原 native context 摘要。来源／人审状态或能力变化使窗口失效，后续问题页或原值不得拼接到旧窗口。

窗口提供原 draft、完整四账、全部问题和已有 review 的完整引用。各原值明确读取并按规范 JSON UTF-8 SHA-256、完整字节数、连续 offset、section、owner 以及原 scope／user／session 核对后展示／导出，最大 64 MiB；原领域 draft、ledger、candidate 与 review 更小的限制照旧。

## 问题与保留理由

原问题按实际顺序分页，每页至多 50 个完整行，保存完整 code、path、severity、eventId 与 message，不以摘要定位。页的 index 必须连续，末页与总数一致；零问题也须明确读取空目录。接收数量不代表真人已经阅读。

同一完整 `code + path` 的 warning 使用一个理由，原重复问题行仍完整保留。warningCount 是原警告行数，requiredWaiverCount 是去重后的原位置数，两者不必相等。必须完整取得目录后，理由恰好覆盖全部原 warning 位置，非空且不超过原 1000 UTF-16 单元限制；error 不可用理由放行，超过原 2048 个唯一 waiver 的候选不提供保存能力。

本入口只审阅已采用剧本投影出的原连续性事件稿，不让审阅理由暗改该稿。原 script handoff 会核对采用账本与剧本连续性投影的一致性，因此若需修改事件，应回到剧本修订流程；不能在四账批准时悄悄改变来源语义。

## 原 confirm 事务与不可变审阅

冻结原 source command、preparationDigest、candidateDigest 与完整理由数组，二次明确确认才 POST。理由数组保持首次原位置顺序；重试不重新排序、分配身份或替换来源。

服务端重新读取原 preparation，把原 `p.candidate.draft` 与用户的原 waivers 交给既有 `PostgresContinuityStore.confirm`。不新增事务、表、迁移、SQL、模型或授权角色；原候选完整性、不可保留 error、精确 warning 覆盖、来源／前账要求、锁及不可变审阅均由原内核继续负责。

保存前不要求一个新 context、完整问题目录回执或 fresh handoff，避免阻塞原 confirm 在检查来源新鲜性前恢复旧 ACK 的能力。窗口与客户端完整目录用于组织人工操作，不构成服务端采用权限。

服务端核原 preparation/candidate、实际 reviewer、原 draft 与原顺序 waivers。回执保留原 review/output 摘要、真实 actor／at、完整原 review 引用、当前来源状态及完整 wire command 的 decisionDigest。decisionDigest 绑定 wire 原命令；原 native request 还绑定其实际 draft 与 actor，二者口径分别保留。完整原 review 引用摘要覆盖含自身 digest 字段的 JSON，也不同于原 reviewDigest。

## 未知结果与只读恢复

发送前同步保留整个冻结命令到 App 原 tenant/user/project 镜像。任何发送后错误均保留未知状态，只重放同一完整原命令；来源或会话变化不静默解除未知。原用户恢复后可只读查原 review，仅在实际 reviewer 与原命令、完整 waivers 顺序等全部匹配时确认；不存在、其他人审记录或读取失败都不反推首次未保存。

writer 关闭后仍可按 read 权限查原记录。跨身份／项目保留导出和显式恢复入口，不自动提交。移除本地意图不撤销可能已保存的审阅；关闭窗口前未导出的内存记录可能丢失。

## 配置与剩余工作

新增 `CAMERY_EDITORIAL_SCREENPLAY_LEDGER_REVIEW_ENABLED=0` 默认关闭。复用已配置的 editorial store；准备、审阅两个开关独立。capabilities/context/issues/value 请求为 32 KiB；reviews/record 原命令限 8 MiB，record-value 允许额外 32 KiB 元信息以承载最大原命令及游标；所有响应仍为 960 KiB。原 confirm 的决策／完整记录预算没有扩大。

API 前缀 `.../editorial/screenplay-ledger-review`：GET capabilities；POST context/issues/value/reviews/record/record-value。除 reviews 外均为读取，record 及 record-value 不要求 writer 开关。

本轮保存人审记录，不创建四账 native 采用，不签发下集可消费证明或确认真人交接。[四账 native 内部宿主](continuity-native-host-phase1.md)另行承接原生候选／正式采用，公开运行时和页面接线仍待继续；认证安全、编辑器、法务与设计伙伴验收后补，完整 T1.5／阶段 1 仍未完成。源码阅读发现的 confirm/review 接口名错配已修为原 confirm，运行行为仍无本轮证据。
