# T2.14 已选生成结果入库与正式候选源码

日期：2026-11-30。承接[原结果归档与作者挑选](generation-media-phase2.md)，补上明确发布项目文件、生成完整正式候选、恢复原候选和转入既有人工审阅／采用流程。本轮仅开发源码，没有发布实际文件、创建实际候选或执行采用。

后续已补正式采用图的只读原图 API、三视图预览及原素材凭据流转，见[正式图片与素材凭据记录](adopted-frame-media-phase2.md)。

## 从作者挑选到正式关键帧

私有 choice 仍只是作者挑选，不因保存 choice 就产生正式素材。新的 `GenerationPublicationCommand` 固定原 selection key／digest、generation／candidate／archive 身份，新的 Asset／素材引用身份、正式快照／写版本和关键帧目标。目标可以新建首帧、尾帧或带位置比例的中间帧，也可以修订原镜头中确切版本的已有 panel。

只读 context 在同一事务读取实际 native 基线、当前作者 choice、完整归档与原 preparation，返回该镜头最多 128 个完整 panel 目标及双版本。清单／回复超过 256KiB 时拒绝，不截取目标。读取不创建文件、提交候选或采用。

准备正式候选时要求：原 choice 仍为当前明确选择、原批次完整、原图规格匹配、完整实际归档 bytes／SHA 可用，且正式包仍与生成来源的完整 package SHA 相符。允许其他候选改变写版本后明确读取新的当前写版本；不把旧生成来源偷偷重置到另一个已采用快照。

## 实际项目文件

复用现有本地素材发布器的物理文件流程，抽出 `publishImage`／`assertPublishedImage`，原 casting 路径、回执字段与配置摘要配方保留。生成图独立使用 `camery-generation/<SHA 前两位>/<SHA>.<png|jpg|webp>`，客户端不能提交路径或目录。

发布只在明确准备正式候选时执行，使用原 SQL 实际图片与已安装项目根。完整写入独占临时文件并 sync 后，以同卷 hard link 发布；已有目标不会覆盖，已有内容也必须按实际 SHA／长度回读。返回实际文件凭据及根配置摘要。构造 runtime 不读写文件，不执行 provider I/O。

发布文件与 native 候选提交跨文件系统／数据库边界，不伪称单一原子事务或断电保证。候选提交失败可以留下已发布、按内容寻址的文件；原请求恢复复用同一文件，不自动删除文件、重新生成或换候选身份。

## 完整 native 候选与明确采用

纯编译器一次生成三项操作：新增 ready generated Asset、新增 actual keyframe 素材引用、新建或完整修订 panel 并设置其选用引用。已有 panel 的其他字段、旧候选引用及原图保留。编译读取原完整来源 pin 和已有 panel 引用，历史身份、图关系、锁与双版本继续由既有 native 候选流程消费。

私有 CandidateIntent 保存完整原命令、choice、实际文件凭据及完整基线 SHA。原 applicationId／命令摘要先恢复；首次 miss 后的基线读取、来源准备、求值与 intent 提交均支持并发 winner 恢复。只读查询不会补完未提交的 native 候选；明确按原键提交才接续 finishCandidate。

普通工作台与共享候选审阅入口都把三项视为不可拆选整包。共享 runtime 复用最终 generation publication port；没有另造采用实现。审阅者仍明确采用或拒绝，未自动采用、未自动授权。

采用 guard 在原 versioning 事务中锁住当前作者 choice，读取原归档实际 bytes、原 preparation 和当前 native 包，重新编译并比较完整三项请求，再只读确认原项目文件及配置。其间改选会等待当前选择锁；任何原选择、来源或文件变化均阻止新采用。已完成采用的原回执继续沿既有恢复路径读取。

## API、SDK 与页面

| 项目内 POST 路径 | 行为 |
| --- | --- |
| `generations/publications/context` | 原 selection key／SHA，4KiB 请求／256KiB 完整目标回复；只读 |
| `generations/publications/read` | 完整原 command，16KiB 请求／960KiB 候选回复；只读恢复 |
| `generations/publications` | 完整原 command 与原 Idempotency-Key，同预算；明确发布文件并提交候选 |

SDK 在等待前捕获原命令和作用域，context 比较完整摘要、原选择及同镜头目标，正式候选比较原作者、applicationId、双版本、精确三项及不可拆选状态。页面沿用纸色／橄榄色工作区，先读实际目标，再固定完整原请求；支持 `camery.generation-publication/local-v1` 文件导出／恢复。导入只恢复意图，不自动 POST。

明确提交先读原候选，未找到或仅有 `prepared` 原意图时，才在用户明确提交后按原键接续；只读恢复不补写。仅有原意图不会冒充 native 候选已提交，页面保留明确继续按钮，实际候选确认后才开放审阅入口。取消的读取／文件迟回不能替换新请求；已经发出的 POST 保留原请求等待结果，跨身份／连接的晚 ACK 不充当新范围确认。本地移出请求不会删除项目文件或服务器候选。

## 开发边界

进行了领域／文件数据库／TypeScript 与页面的只读源码审阅，修复同键并发完成后基线冲突未恢复原候选的问题。没有执行测试、验证命令、类型检查、lint、build、CI、SQL／迁移、角色配置、服务、浏览器、HTTP、模型、实际下载／文件发布或 Git，未提交推送；编译、交互、入库、并发及正式采用结果均未知。

沿用 migration 0005 与原 CandidateIntent 存储，没有新 DDL 或自动清理文件。默认启用仍依赖实际部署、项目素材根及数据库访问权限；共享采用连接读取 integrations 原账本的部署权限与既有 workbench 角色问题继续后补。本批未执行角色 verifier／GRANT，也未绕过原业务授权或 native 采用条件。认证／安全专项、编辑器／运行验收、法务和设计伙伴确认继续后补。
