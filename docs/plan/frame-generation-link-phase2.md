# T2.14 / VCA-006 生成准备原关联生产者源码

日期：2026-11-30。复用既有 `camery_workbench.generation_links` 和作者稿存储，新增完整原关联登记、旧修订发现、原请求恢复与页面交接。没有调用外部 prepare／submit、上传、预算或任务队列，也没有实际数据库运行证据。

## 固定内容与边界

- `workbench-generation-link` 契约将原作者稿 ID／bigint 修订／正文 SHA、稳定 linkId、不同 prepareKey／submitKey、完整只读编译 query 和结果 SHA 固定为一个命令。登记记录另存可信 owner／native target、完整实际编译结果、命令摘要与创建时间，不保存另一份远端任务状态。
- 命令 144KiB、完整记录／响应 2.25MiB，首次写入前预留 8KiB 外层预算。内层 query／compiled 仍沿既有完整界限，不截文本、图片引用或模式版本。状态明确为 `frozen_frame_generation_intent_only`、外部准备／提交尚未请求，不是可执行许可、生成准备单或远端结果。
- 同作者／项目／稿件修订只有一份原关联；linkId、prepareKey、submitKey 各自唯一。参数变化先保存新稿修订并明确建立新关联；未知旧请求保留原身份，不以新键替代。登记后原稿继续受既有 generation FK 的删除限制，可归档而不删除原关联。

## 同事务登记与原记录恢复

`PostgresWorkbenchGenerationLinks` 使用与保存／归档／删除相同的作者 advisory 事务锁。先按全部原身份与稿件修订查询原赢家：完整命令一致即恢复原记录，不因后来改稿、归档或原生来源变更而重编译旧成功。身份或同修订已属于不同命令时明确冲突。

只有新登记才取得作者稿行锁，读取实际未归档 generation 稿，核确切修订与正文摘要。Project 宿主通过同一个 PoolClient 锁住实际原生项目，重读双版本、完整画面上下文、集／视频／完整 readSet、原 selectors 和全部 saved raw 参数；再调用既有受信模式编译器，核原部署、完整 query 与整个结果摘要。完整记录在原事务 INSERT，编译不触发外部媒体、模型或费用操作。

复用现有迁移 0005，没有改旧 SQL、checksum、表或追加迁移。该 SQL 的“未来 producer”注释属于旧迁移原字节，保留不改；本文件记录本轮新增生产者。实际角色、数据库安装和运行验收仍有下述缺口。

## 接口、SDK 与历次修订发现

- `POST workbench/generation-links` 沿原 `candidate:write` 和真实业务映射登记，唯一 Idempotency-Key 必须等于原 prepareKey。主 app 对这个精确路由使用 144KiB bodyLimit，不受默认 16KiB 限制。
- `POST workbench/generation-links/read` 按原稿件／原修订读取完整原关联，没有补登记、重编译或执行；查询限 1KiB。
- `POST workbench/generation-links/list` 仅读取某稿件各修订的有界身份／摘要元数据，每页最多 50 条／128KiB。目录在同作者锁下固定最高修订，高水位及末修订 opaque cursor 绑定原 owner／target／draftId，按修订逆序；当前稿后来修改不会隐藏旧原关联。
- 目录不复制可能很长的模式版本正文，仅投影有界 mode ID／digest；完整 mode pin 留在原 query／compiled 中，选择目录项后再明确读全文。不存在“成功登记但合法长版本无法列目录”的小预算截断。
- SDK 在首个 await 前复制并核 owner；返回核完整作用域、原命令、修订与 SHA，目录核唯一成员、逆序及分页。摘要、query 和完整 compiled SHA 用原 canonical JSON 规则重算，文件和回执不是独立正式来源／授权证明。

## 页面与跨刷新恢复

当前完整参数 token 已由服务器确认保存，且原编译仍对应当前条件时，才能明确固定关联原请求。`confirmedForToken` 仅读原 owner 的实际保存记录，不把在途或另一个 token 当作成功；本地固定和明确登记分开。

常驻 `useFrameGenerationLink` 独立保留原命令。每次先读原修订关联，只有明确继续且尚无原关联时才原样登记；文件导入／只读恢复不补写。读请求离页可释放，已经发出的登记 POST 保留原 entry 和原 epoch，迟回不混入新身份；原连接结果须在当前连接只读恢复后确认。清本地记录不撤销服务器登记。

独立 `camery.frame-generation-link/local-v1` 文件保留原 scope／target／完整命令，完整预算为命令＋8KiB；只恢复本地意图。服务器稿发现区提供原修订快速读取和历次修订目录，旧目录项按原 revision／bodyDigest／linkId／compiledDigest 核全文，不借当前参数解释旧稿。当前原请求占位时暂停该参数稿自动保存；移出本地记录后恢复原保存策略，服务器原关联保留。

## 源码审阅与未完成事项

领域／宿主／SDK、页面／生命周期和数据库／锁三面仅做静态源码审阅。已修复主 app 登记限额、SDK 异步身份捕获，以及目录完整模式版本造成的单项／整页预算不闭合；修复复读未发现新增确定问题。

**已知部署权限缺口未闭合：**默认 Project runtime 使用 adopter pool；现有 `grantProjectAdoptionRole` 未包含 `camery_workbench` schema／表权限，`verifyProjectAdoptionRole` 的允许名单也未包含工作台表。仅补数据库 GRANT 会与现有 verifier 冲突。用户要求认证／安全专项后补，本轮没有修改或运行这些角色函数；不能声称默认部署已可读写新关联。这是静态源码发现，不是实际数据库探测结果。

后续批次已补充独立 preparation／generation 提交意图账本、事务 outbox、原回执与项目／SDK 接口源码，见[生成账本记录](generation-ledger-phase2.md)。默认运行时、实际连接／输入 resolver、授权读取／上传、预算、发送状态机、对账与归档仍须接续；本关联继续只在 prepare 之前固定输入与身份。不得用登记时的 `not_requested` 字段冒充外部执行的最新状态，也不得直接绕过账本调用 ComfyUI。

未运行测试、验证、类型检查、lint、构建、CI、CLI、脚本、服务、SQL／迁移、浏览器、HTTP、媒体／模型或 Git。真实交互、持久化、并发和部署结果未知，运行验收及认证／安全专项后补。
