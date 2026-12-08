# T1.5 四账原生宿主的部署、HTTP 与页面接线

2026-11-24 证据定位接续：[四账证据的历史原文](continuity-evidence-history-phase1.md)可从原账本证据明确读取原对象这一版本的完整正文，保留原账、原人审及采用流程。仅源码开发，未运行测试、验证或 CI。

2026-11-24 原快照阅读接续：[四账明细与证据](continuity-ledger-details-phase1.md)从已完整读取的实际候选 snapshot 展开原四账，绑定原 sourceRevision 及快照身份；不替代原采用证明或下集约束读取。仅源码开发，未运行测试、验证或 CI。

承接[原生四账内部宿主](continuity-native-host-phase1.md)，增加默认关闭部署配置、十个 API 入口、完整候选／证明读取，以及明确准备、采用／拒绝和未知结果恢复的页面。本轮仅开发及阅读源码；按用户要求未运行测试、验证、类型检查、lint、构建、数据库、迁移、浏览器、模型、依赖安装或 CI，未提交推送。

## 显式部署配置

新增 `CAMERY_CONTINUITY_NATIVE_ENABLED=0`，依赖已配置的 Project 与 Editorial 运行时及同 tenant 的真实身份／剧本来源端口。`CAMERY_CONTINUITY_NATIVE_DATABASE_URL_FILE` 只作部署秘密文件，拒绝直接 `..._DATABASE_URL`，不接受 HTTP 提供连接地址。总开关关闭时不创建此运行时，也不读取其秘密文件。

沿既有数据库配置解析要求与 Project reader、Project adopter、Editorial 来源为同一主机／端口／数据库，native 使用独立 LOGIN。新的 native pool 使用 pg_catalog search_path；候选／决定 journal 与原 VersionStore 仍在同 client 写入回执，完整前账继续使用真实 resolver。

`CAMERY_CONTINUITY_NATIVE_PREPARATIONS_ENABLED=0` 与 `CAMERY_CONTINUITY_NATIVE_DECISIONS_ENABLED=0` 分别控制两个写入口。配置不安装表、运行迁移、授予或提升权限，不改变已有运行时 verifier／角色规则。该独立连接需要部署方预先安装原 schema／新 journal 并配置对应原生与日志权限；认证安全专项、角色与实际连接验收仍后补。capabilities 的 enabled 仅指已接入宿主，不代表数据库或权限已验收。

## API 与原命令确认

前缀 `.../projects/:projectId/continuity-native`：GET capabilities；POST preparations/preparation-record/candidate/decisions/decision-record/receipts/proof/proof-value/candidate-value。POST 请求最多 32 KiB，响应最多 960 KiB。所有入口仍沿原项目／用户权限；准备与决定用 `candidate:review`，读取用 `project:read`。

两个写请求要求唯一的 `Idempotency-Key` 精确等于原 applicationId 或 requestId。prepare 只交原 source、preparation/candidate/review 摘要与双版本，原生对象 ID 由宿主分配；decide 固定原候选、完整分集决定、拒绝理由与双版本。源稿、前账或 native 授权不能由客户端自报。

preparation-record 与 decision-record 只读原 journal，核当前业务用户、原 target／scope 与完整原命令，再取实际原回执。纯读不要求两个写入开关；总运行时仍须存在。不存在、未匹配或读取失败不反推尚未保存，不能静默清除未知命令。

Candidate 返回实际 tenant、业务 authorKey 与原生 authorId，二者不混用；SDK 不把业务用户 ID 与 native principal ULID 相比。原准备来源、applicationId、actual native candidateId、scope、episode 和原 baseRevision 逐项保留，提交后的当前 writeVersion 不冒充请求 CAS 回显。

决定响应单独保留原请求业务 actorKey 和完整 wire commandDigest，原 adoption/rejection 中的 native actor／时间仍是实际审计。重试取得已采用历史时，也不把原执行人改写为当前请求人。

## 完整候选、消息与实际证明

候选头给出完整原生 request、完整 typed continuity snapshot 的独立引用。candidate-value 固定 candidate／bindingDigest／section／原值摘要与当前用户、会话，明确读取完整值后才展示／导出，不从一个快照 ID 或计数补造账本。

原准备与决定的 issues/warnings 使用原 requestId、真实总数和完整消息分页，零消息也可明确读空页。页面取得完整请求、快照及准备消息后，再明确冻结 adopt/reject；已接收不代表真人已审。

proof 读取原 native adoption、typed ledger、来源 binding、review 与原审计链；响应标记 historical_native_proof、currentness:not_checked、humanHandoffConfirmed:false。proof-value 提供完整 `{previous, receipt}` 原值，最大 64 MiB，每块最大 256 KiB；规范 JSON UTF-8 字节、连续 offset、SHA、owner、candidate、scope／user／session 均保留。完整记录引用摘要与原 proofDigest／receiptDigest 分别使用各自原口径，不强制相等。

历史证明不是当前依赖仍新鲜或真人交接确认。下一集真正读取约束时仍由原 resolver 重放来源；不会因页面取得 status:adopted、计数或文件就开始下一集。

后续[下集约束与导航](continuity-next-episode-phase1.md)提供两个额外只读入口，取得原 resolver 实际选用的当前前账后，再显式带入真实分集；基础十个入口不承担这一就绪结论。

## 页面与待确认命令

页面从真实四账人审回执显式带入原 source 与三个摘要，也可明确粘贴同一来源对象；读取实际 Workbench 后只冻结一次 applicationId 和原双版本。source snapshot 必须与所选正式 native project 一致，不能自行 rebasing。也可明确读取实际 native candidateId 查看完整候选和原动作记录。

采用／拒绝依各自 canAdopt/canReject 与写入能力控制，拒绝理由沿原 500 单元限制。写入先冻结后确认，返回实际 blocked/current/historical 状态，不自动采用或确认真人交接。

第 13 类 App 镜像用 prepare/decision union 保留整个原命令及原 tenant/user/project。发送后错误保持未知，只用同一原命令重试；只读确认精确匹配原用户和命令才清除。身份／项目切换不丢失，显式原身份恢复不自动 POST；可以导出，删除本地记录不撤销可能已保存的候选或决定。未导出的内存记录仍可能在关闭窗口时丢失。

原四账准备、人审与 native 操作互斥，恢复首帧即保留 pending 锁。能力读取不占业务锁，来源／完整值／消息读取继续隔离旧选择和晚响应。既有第 11／12 类记录、普通版本决定与通用候选分类保留。

本记录仅描述源码接线；实际部署、并发、数据库角色、完整事务、交互及编辑器／法务／设计伙伴验收均无本轮运行证据，不判完整 T1.5 或阶段 1 完成。
