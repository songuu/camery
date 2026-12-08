# T2.12 / VCA-004/008 作者草稿契约与存储核心

日期：2026-11-26。底层、Project 宿主、HTTP／SDK 与作者发现列表均已接源码；没有实际数据库、HTTP、页面保存或运行验收证据。

## 生成准备原关联生产者补充（2026-11-30）

既有 migration 0005 的 generation_links 表已接作者稿原修订／完整编译输入登记、Project 事务来源重读、原记录恢复、历次修订元数据目录与页面交接源码，见[准备原关联记录](frame-generation-link-phase2.md)。保存／归档／删除共用作者锁，旧登记不随新稿修改，FK 删除边界保留；不调用外部 prepare／submit、不保存第二份执行状态。迁移原字节保持，未运行 SQL。默认 adopter 的 workbench 授权与允许名单仍缺，按用户要求后补，实际部署和持久化未知。下列历史条目保留当时边界，不把存储注释当成当前 producer 状态。

## 显式安装 CLI 与分发补充（源码）

- `workbench/installer-cli.ts` 提供独立 `migrate` 动作，无参数／帮助不读配置、不连接数据库，模块导入不执行安装。source／built 脚本分别接 `workbench:install`／`workbench:install:built`；API 启动和默认容器命令不调用它。
- 配置只从 `CAMERY_WORKBENCH_INSTALLER_DATABASE_URL_FILE` 读取受界普通 UTF-8 secret，复用原 secret 读取和 PostgreSQL URL schema；主配置仅提取共享 URL schema，既有消费语义不变。安装器不回退普通 API／reader／adopter 配置，不输出凭据或原数据库错误，不做角色变更、项目初始化或生成调度。
- 同一 `migration-files.json` 驱动源码迁移与构建 SQL 复制，保持 0001..0005 原字节和 checksum。完整资源读入后才进原单连接事务／schema advisory lock，继续核已应用连续 checksum 前缀并追加 suffix。缺文件或换行不符在 DDL 前拒绝；没有新增或改写 SQL。
- 构建增加 `workbench-installer.mjs` 和相邻 `migrations/`，容器复制同一布局到 `/app`；新增 workbench SQL 的 `eol=lf`，保持不同平台检出的 checksum 一致。结果仅在迁移函数和连接池关闭成功后输出，未知提交可用同一发布版本重跑原迁移账本。部署说明见[显式安装说明](../../deploy/workbench-drafts.md)。
- CLI／配置、构建分发、数据库三面只读源码审阅未发现确定问题。没有执行 CLI（含 `--help`）、SQL／迁移、构建、测试、验证、类型检查、lint、CI、脚本、页面、请求或 Git／提交推送；实际安装及运行未知，认证与安全专项后补。

## 场次范围字段稿恢复与三视图联动补充（源码）

- 字段稿服务器恢复已接受原 project／episode／scene contextRef，保留原 draftId／revision、完整未完成表单、原 focus、集／视频 pin 和原生双版本。恢复仍先重读实际完整来源、SHA 与读集，再 attach 原保存 owner，自动保存默认暂停；已有本地稿、保存绑定或原请求不覆盖。
- 新增 `camery.storyboard-shot-draft/local-v2` 和 `camery.shot-revision-pending/local-v2`，显式保留 contextRef。既有 v1 文件继续按原整集语义读取／导出，不补造场次；未知未来本地稿版本明确拒绝，不降级解释。完整本地文件仍为 12MiB，内层完整投影、原镜头 before／after 预算和两层来源 SHA 保留。
- `field-range.ts` 统一限制字段 edits／未完成表单／镜头、节拍、台词选择及编辑入口，均核确切对象 pin 和场次；台词还须属于所选节拍。过滤只影响展示与意图，原投影、摘要和正式候选协议不切片、不改写，不将此范围当作认证边界。
- 三视图、剧本联动及镜头页码消费同一显式范围；场次时间线仍使用整集绝对位置和整集总长，另外以精确有理数求所选范围镜长。分镜板切场次结束旧拖动会话；个人布局仍保留整集节点，不删除其他场次坐标。
- 明确改范围须先处理字段修改／表单、保存绑定或未知请求，随后清选择和页码。重读来源保持原 scene ID／focus；缺失时保留原范围并报 RANGE_CHANGED，不自动跟随替代场次。显式整集读取可以更新其集／视频 pin。
- 保存源 token 包含范围引用；原保存 owner 额外匹配 contextRef，旧绑定只消费原范围捕获缓存，PUT 迟回仍仅确认原 token。字段副本在固定新正文后用同一带范围本地契约消费；作者稿整稿候选文件识别字段 pending v1／v2。
- 领域／UI 两面只读源码审阅结束，已修复 Stage 范围及视图 sceneId／layout 的显式 undefined 类型接缝；未运行测试、验证、类型检查、lint、构建、CI、脚本、页面、请求、SQL／迁移或 Git／提交推送。认证和安全专项后补，运行未知。下列历史开发记录保留当时的阶段边界，以本节和“后续交付”为当前范围。

## 已写入源码

### 布局冲突恢复摘要（源码，2026-12-04）

- `workbench-layout.ts` 新增 `camery.workbench-layout-recovery/local-v1` 严格摘要契约，只保存作者／项目／集视频范围、当前本地状态、服务器布局修订与来源双版本、节点数、已确认正文摘要、原请求键和下一步动作；不携带镜头正文、媒体、URL、凭据或保存证明。
- `layout-data.ts` 提供 128KiB 有界的 capture／export／read；`WorkbenchLayout` 增加“导出布局恢复摘要”入口，供未确认请求、服务器布局读取和范围错位时离线交接。摘要只描述状态，不会补交、改键、应用或丢弃布局。
- 本轮仅补 IR、前端导出和文档，未执行页面、请求、数据库／迁移、测试、验证、类型检查、lint、构建、CI 或 Git 操作；实际运行与人工验收仍未知。

- `packages/ir/src/storyboard-edit-form.ts` 抽取既有字段编辑／拆并的未完成表单 schema。web 原模块继续按原名称 re-export；原本地 v1 文件字段、顺序、预算和显式编译行为保持。正式候选协议不变。
- `workbench-draft.ts` 提供严格 content／generation 草稿 DTO：content 接镜头字段 patches／未应用表单或拆并未完成表单；generation 另接关键帧 raw 参数和确切来源 selectors。均不接任意 JSON path、脚本、完整来源投影、生成任务或正式 IR 包。生成稿服务器保存契约／CAS／发现及页面保存／同基线恢复已接源码，运行验收后补，见[关键帧生成稿记录](frame-generation-draft-phase2.md)。
- contextRef 固定项目／集／场范围、集／视频确切 pin 和可空 focus；base 固定原生项目／包、快照／写版本、完整投影摘要和时长依据。baseRevisions 对确切 ID＋version 去重，允许同素材或素材段多个历史版本；字段目标／表单源 pin 须存在，新镜身份不能碰原读集／项目／包。
- body 512KiB、完整 put 1MiB、存储 record 1.5MiB；原本地完整稿仍使用独立 12MiB 协议。服务端正文受界，不通过复制完整投影突破持久化边界。预算失败有专用 schema marker，捕获为 `INPUT_LIMIT`。
- ownerScope 与 native target 只由可信宿主传入存储核心，不来自客户端正文。草稿修订使用正十进制 bigint 字符串（上限 PostgreSQL bigint MAX）；原生对象版本沿用现有安全整数。

## CAS 与原回执

- `PostgresWorkbenchDraftStore` 提供 read／put／lookup 源码。键含 tenant、业务 project、author、draftId，并绑定实际 native tenant／project；读取完整 record／回执时重新核 schema、摘要和标量列。
- 每作者／项目的事务锁串行化保存与请求键竞争。事务内先读固定 `draft_put` 原回执，同键同摘要返回原保存版本，即使当前草稿已后续修改；同键异摘要明确冲突。不能拿旧键借出新正文或新修订。
- 创建只接受 expectedDraftRevision=null；更新必须准确匹配原 revision，使用 SQL CAS 并以 BigInt 递增。旧 CAS 失败不写入；达到上限不溢出。原 context／base／readSet／正文类型／supersedes 关系不能在同一身份静默改变，换来源须显式新稿。
- 原记录存在且已归档时拒绝新编辑；supersedes 只可指向同作者／项目已有稿，不能自指。本批没有硬删除、归档或生成关联写入口。
- 新写入前必须调用可信 `assertSource(next,previous,client)`。Project 宿主已接实际原生来源证明：新稿在实际双版本上重建完整工作台投影并核 SHA／完整 readSet；旧稿保留已证的不可变基线，只按确切 pin 读取其原时点的 owned 镜头历史，核类型、范围及合并同场次，不合成旧原生包。回执重放先于该新写入检查，避免旧请求被新 head 阻断。
- 原生读取新增受信 `PostgresVersionStore.readInTransaction`，复用草稿事务连接并先持有 project 共享锁，再沿原 load／restore 读取完整 owned 历史。避免同一连接池嵌套借用耗尽；现有 native 写入先取 project 排他锁，读取期间历史保持一致。此端口不写正式 IR。
- 完整新草稿及带原保存版本的回执在同一事务中提交。事务连接异常、回滚失败或 release 异常显式报告；结果未知时保持原键查回执，不通过新键重试。

## 迁移与明确安装边界

- 新增 `workbench/migrations/0001-author-drafts.sql`：独立 `camery_workbench.drafts` 与 `request_receipts`，复合主键、正 bigint 修订、摘要／时间约束及作者发现排序索引。回执不以外键随草稿删除，供将来显式删除后继续恢复原请求。
- `migrateWorkbenchDrafts` 是独立显式 installer 函数，沿既有事务及 checksum 记录方式；API 没有 import 或调用它。显式 CLI 与构建资源复制已在后续补充中接入，不会随启动创建表。
- 本轮仅编辑迁移源码，没有执行 SQL／迁移、连接数据库或变更权限。

## 作者发现、HTTP 与 SDK 补充

- 新增独立 `0002-draft-discovery.sql`，保持 0001 checksum 不改；identity sequence 仅用于发现边界，显式 installer 按已应用 checksum 连续前缀追加新迁移，未知或变更版本拒绝。
- 作者摘要列表以同作者／项目锁固定首次已提交的 discovery sequence 上界；游标绑定实际 owner／native target 和内容／集／视频／归档过滤。后续仍按不可变 createdAt／draftId 倒序，但同时间或回拨时新建的稿也不会插进旧分页。每页最多 50，摘要 SQL 不取正文；完整详情另读并核摘要。
- Project 当前身份／项目边界承载 PUT／GET／list／receipt，owner 和 native target 均由真实主体映射填入；默认 runtime 已装配 store 构造，不自动迁移、分配角色或写数据库。
- `PUT workbench/drafts/:draftId` 接 expectedDraftRevision 与单个原 Idempotency-Key；`GET workbench/drafts/:draftId` 读完整原稿；`GET workbench/drafts` 可明确 includeArchived=true 作刷新后发现；`GET workbench/request-receipts?operation=draft_put&key=...` 仅查原回执，confirmed 返回 200，尚无可确认回执返回 202/unresolved，不补写或推断未保存。
- HTTP 的完整 put 为 1MiB／65,536 数组，record／receipt 信封预留 64KiB；SDK 对完整正文 SHA、owner、原 draftId／key、全命令、expected revision 加一及 requestDigest 做对应。旧回执保留其原保存修订，不借当前新稿替换。归档 query 显式解析 true／false，客户端列表核过滤、唯一身份、排序及页上限。
- 三面只读源码审阅结束；嵌套借用同池连接问题已修复并复读。没有执行 HTTP 请求、数据库／迁移或其他运行检查。

## 后续交付

镜头字段稿和拆并稿的页面串行保存、原请求恢复、发现、场次范围编辑恢复、个人布局及明确副本已补源码；实际运行与人工验收仍待后补。

1. 场次字段稿恢复、独立布局保存与消费的源码已接入；继续运行／人工验收。
2. 字段／拆并稿明确新副本及整稿候选关联／提交的源码已接入；继续运行／人工验收，不自动采用。
3. 归档／删除入口、同事务回执与 generation FK 边界源码已接入；继续真实生成关联注册／LIN 准备和恢复，不引入自动 TTL 删除。
4. 显式安装 CLI／分发资源源码已接入；继续实际安装、部署与运行／人工验收。

基础契约、浏览器抽取和数据库／事务三面只读源码审阅结束；已修复历史多版本 pin 误拒绝与 schema 预算错误码问题。未运行测试、验证、类型检查、lint、构建、CI、脚本、服务、浏览器、SQL／迁移、真实请求或 Git／提交推送。认证和安全专项后补；T2.12／VCA-004/008 未完成，运行未知。

## 镜头字段稿页面保存与发现恢复（源码）

- `draft-content.ts` 从当前完整正式投影提取 base／确切 readSet 与严格编辑正文，不把完整投影、选择、视图或分页写入 content body；`StoryboardWorkbench` 的 body token 只由 projection／edits／未完成 form 决定。
- `WorkbenchDraftSave.tsx` 为独立常驻单稿 owner。首次由用户明确开启保存和后续自动保存；停笔 1 秒提交、持续编辑最长 5 秒，只有上一保存已确认且 CAS 可用时才准备下一请求。在途编辑保留新 token，旧 ACK 只确认其冻结 token，不替换本地字段。
- 每次先冻结完整 scope／draftId／requestKey／command，再发送 PUT；未确认结果保留原键，只读查询或明确同键继续。不因超时、断连或身份切换分配替代键。SDK 返回先核实际 owner／原命令／请求摘要，迟到 PUT ACK 只附原 pending；切 scope 时不显示原正文或在新身份下补发。
- 首次建稿固定新身份，后续沿原确认 revision 保存；同正文不制造无意义新修订。暂停／移出本地绑定不会删除服务器记录，已有正文或范围不在同一 source key 时不作为当前内容已保存。
- 离线时内容留内存并显示未保存，网络错误保留未知原请求；正文预算失败保留完整本地稿。关闭提示是浏览器尽力保护，绑定稿以 token 是否确认判断，包含“清空已保存稿”的未确认动作。lastSource 继续持有原绑定的待保存捕获闭包，阅读范围变动不会把别处正文写进旧稿；跨身份不发送。
- 新增独立 `camery.workbench-save-pending/local-v1` 完整原保存请求文件，命令 1MiB 加 8KiB 包装预算。导入只恢复本地保存意图，需实际查原回执，不当成已保存。完整本地镜头稿仍使用原 12MiB 文件，两者分别导出。
- 字段编辑在 PUT 期间继续；父范围读取／丢弃／候选切换在保存请求占位时拒绝覆盖。父读取以 suspended 暂停新保存，明确恢复时仍可 attach 已匹配的服务器记录，不形成自身 blocked 回路。
- `WorkbenchDraftDiscovery.tsx` 每次明确查本人摘要并 includeArchived=true；范围固定当前项目及可用集／视频身份，完整正文另读。摘要修订和实际详情修订分别显示，身份／client／epoch／范围变化拒绝迟回，不记忆浏览器 draftId 才能发现。
- 编辑恢复须没有本地原稿／保存绑定／原请求，重读实际 head 双版本及完整真实投影，匹配 package／SHA／全 readSet，再 capture 本地完整稿并沿原 draftId/revision attach；自动保存保持暂停，用户明确开启。旧基线记录、归档、拆并及场次范围记录仍可完整阅读／导出，当前不借新来源强行恢复为字段稿。
- 三面只读源码审阅已结束，修复未使用的共享 helper 与清空稿离开提示边界；没有执行任何测试、验证、类型检查、构建、CI、页面、请求或数据库操作。尚无实际保存或刷新恢复证据。

## 拆并稿保存、类型分派与整稿丢弃补充（源码）

- `ShotStructureWorkspace` 复用同一单稿保存 owner，kind 固定为 shot_structure；raw draft 对象是内容 token。新镜 ID、未完成秒数字符串、空范围／模板和原分界选择按原样保存，读取只解析完整原 form，不重新分配 ID。
- generic 保存 owner 的 capture／原请求文件导入／服务器 attach 增加正文 kind 门禁，字段／拆并文件不混绑，页面分别标明两种稿件的保存状态。保存期间仍可编辑拆并表单；完整未确认请求只占换源／整稿丢弃／正式候选固定入口。
- 发现页按实际 body.kind 将明确恢复交给对应 owner；拆并还支持其原场次范围。字段的场次局部编辑恢复仍只读／导出，未转换为不受范围约束的稿件。
- `restore-draft-source.ts` 为两类恢复共用原双版本／实际完整投影、package／SHA／全 readSet 证明；场次范围另核原目标 pin 的实际 scene。过期基线只保留服务器正文阅读／导出，不借当前来源解释旧 raw。
- 结构恢复先 capture 完整本地原稿，再把原 draftId／revision 与该 raw token attach 到保存 owner；保持自动保存暂停，须用户明确开启。存在原稿／原保存绑定／未知请求时，实时 ref 拒绝覆盖。
- 新增 release：只有没有在途或未知保存请求时才可同步清本地 binding／lastSource／待保存时钟。字段和拆并“整份本地稿／阅读范围丢弃”先 release，避免明确丢弃后旧缓存继续发 PUT；已保存服务器稿和正式内容不删除。仅清空字段仍是当前绑定中的编辑动作，与整稿退出区分。
- 本批领域／UI 两面只读源码审阅未发现明确问题；未运行测试、验证、类型检查、lint、构建或 CI，未执行数据库／迁移、页面、真实请求、Git／提交推送。实际保存、恢复与三视图行为仍未知。

## 旧基线服务器稿只读三方比较（源码）

- 新增 `POST workbench/drafts/:draftId/preview`，沿既有 project:read 与实际作者／项目范围读取原稿和真实 native head；绑定草稿 revision／body SHA、当前 snapshot／write 双版本和分页 section。只读，不分配稿件、候选或操作 ID，不执行换源／采用。
- 旧体来自同项目 owned revisions 中不晚于原 snapshot 的确切 id/version；当前体来自实际正式 head。字段稿仅对已经应用的严格 edits 产生无版本递增的 local 展示体；未完成 raw form 原样留在完整原稿中，不编译成有效修改。完整原体、local 和正式体可展开阅读，七个可写字段给出两侧相同、仅稿件侧、仅正式侧、冲突或退役状态。
- 拆分显示原目标；合并在原基线版本镜头序列中定位连续 2..16 镜及模板，完整范围包含中间镜；未完成／无效选择明确标注。任何原读集 pin 缺完整历史体时，无法证明是否缺少已退役中间镜，范围标记 unavailable，只保留可证明的明确目标，不宣称完整；读集页仍可定位缺历史的 pin。不推演新体、子 take 或引用迁移。已退役目标以 null 当前体呈现，不映射到替代镜头。
- 独立读集页区分“确切历史 pin”与“原基线当时的当前版本”，按后者对比现 head，避免把原来就消费的历史素材版本误报为新变化。页中仅显示集合／版本／可读提示，不回传素材文件或源文本体。
- 镜头／读集分页最多 20 条，固定同一草稿修订、head 双版本及查询的 opaque cursor；完整响应 983040B，动态减少完整对象数，单条超限则明确失败，不截断正文。作者／client／epoch／所选稿变化取消迟回；正式源或稿件变化保留上次比较，须明确重读后刷新。
- 两面只读源码审阅已结束，修复 SDK 可知目标全集／总数与连续分页门禁，以及欠历史时误判合并范围完整的问题；修复复读未发现新增确定问题。明确新副本／supersedes、逐项冲突解决、布局、候选关联和运行验收继续。没有运行测试、验证、类型检查、lint、构建、CI、页面、服务、SQL／迁移或真实请求，未提交推送；运行效果未知。

## 字段稿明确副本与逐项冲突选择（源码）

- `draft-field-copy.ts` 沿同一集／视频稳定身份重读当前真实 head、确切历史当前 pin 和完整工作台；读取全部原稿镜头比较页，固定原稿 revision／SHA 与当前 snapshot／write 双版本，拒绝重复、缺页、游标循环或不匹配的正式体。完整准备来源最多 32MiB，超限不截断。场次已退役、集／视频已退役或非 video 时保留原稿，不猜测替代范围。
- 每个原已应用字段分辨仅稿件侧、仅正式侧、相同或冲突。前两类分别默认带入稿值／保留正式值，用户可逐字段改选；两侧冲突没有默认值。新 patch 只含与当前真实正式体不同的闭合字段，重新引用同一镜头的当前 pin，保留当前引用／measured 等未编辑声明。无法带入当前范围的镜头须逐镜明确舍弃，不映射新镜。固定正文复用真实编辑器 captureShotDraft，核完整顺序／时长／本地整稿及每镜完整 before/after 的 256KiB 预算；不成立则保留选择，不构造半份或保存后无法恢复的正文。
- 未完成 form 不作为有效 edit：须单独选择原样带入整表单并绑定同一镜当前 pin，或不带入；目标不可用时只能明确不带入。原 form 与原服务器记录保留。焦点 ID 仍在当前读集则保留，否则新副本焦点为空；项目／集／场身份不自动替换。
- 新稿增加可选不可变 `copySource={draftId,draftRevision,bodyDigest}`，与 `supersedesDraftId` 对应。首次带 supersedes 的新建 PUT 必须提供确切来源；同一作者事务内先查原幂等回执，锁定/CAS 新稿并读取实际原记录，匹配原修订／正文 SHA／类型，再走真实新基线来源证明并保存新记录与回执。不改旧记录／不归档旧稿，不另开数据库连接或新操作账本。旧有无 copySource 的已存记录仍可阅读及沿原元数据更新；不需要 SQL 迁移。
- `WorkbenchDraftCopy.tsx` 是作者发现页内独立常驻 owner。改变所选详情不卸载副本选择；换身份／client／epoch／离页只取消读取，原范围会话仍保留并隐藏，迟回不覆盖。已有副本、保存绑定或未知请求时不打开另一会话；选择未固定或副本未确认时有离页提示。编辑选择、固定正文、明确保存、新稿阅读／恢复是独立动作，不覆盖现有主编辑区。
- 固定新正文后才提供既有串行 PUT 保存 owner 的内容 token，首次保存稳定分配新 draftId／请求键；结果未知使用原请求，不自动重建副本或改键。SDK 原回执匹配与后续 savedDraftContent 都保留 copySource，更新新稿不能改写来源元数据。旧来源在首次落库前已变化则拒绝；收到真实成功回执后，后续旧稿变化不使原回执失效。
- 领域／UI／数据库三面只读源码审阅结束，补齐编辑器恢复预算接缝后复读未发现新增确定问题。此批仅字段副本；拆并副本、场次字段编辑恢复、布局、候选关联继续。未运行测试、验证、类型检查、lint、构建或 CI，未执行脚本、页面、请求、数据库／迁移、Git／提交推送；运行未知。

## 拆并稿明确副本、当前范围与新镜身份（源码）

- `draft-copy-source.ts` 抽出字段／拆并共享的真实 head、同一集／视频当前 history pin、完整投影与全部旧基线比较页读取。保持双版本／原稿修订／SHA 固定，防重复页／漏页／游标循环；字段及 split 核明确全集，merge 核全部明确 pin 和最多 17 个范围／模板镜头，历史不足状态仍为 unavailable，不宣称完整。字段保存前仍复用原 captureShotDraft 及预算，不降低恢复约束。
- `StructureDraftCopyChoices.tsx` 显示原未完成 form、全部可证明的原镜／本次正式镜头与原范围状态。拆分须明确选择当前目标，合并须明确选择当前起点、场内终点和模板，也可对后两项明确保留 null 未完成。原目标退役不自动映射后继；人工选另一个稳定 ID 明确显示为重新定位。不自动清空原文字／时长／分界字符串，也不因重选起点偷偷清空既有终点／模板选择，越场仍须用户处理。
- 副本按原行位置保留全部 parts／into 未完成字符串，仅换明确源 pin 与用户决定的新镜 ID。原新镜 ID 可明确保留，也可一次点击另分配一组；另分配后仅清 proof，重读占用不再分配 ID。必须有同组、同原稿修订和同当前双版本的只读历史占用证明；存在占用则拒绝固定正文，不能复活已退役身份。
- preview 增加最多 16 个可选 structureIds 与按原顺序返回的 structureIdentities，读取实际完整 native state 的既有 historicalIds，包含本项目当前／退役版本身份与嵌套身份；补齐导入后只有 shot_lineage、没有原 owned revision 正文的镜头 ID，避免把谱系中的旧身份当作可用。查询只读，不分配身份或生成调用。cursor 同时固定这组 ID，SDK 核 query／response ID 序列，字段稿不能带结构查询。提示仅是本次 native history membership，不包含 ChangeSet／op 身份资格或外部任务预留；正式候选仍重读完整图和并发状态。
- 新建任意拆并服务器稿时，同原作者事务内实际 native FOR SHARE 来源读取之后，再查新镜 IDs 是否已在 native history；覆盖本次可见投影外和已退役身份。原 PUT 回执恢复仍先行，已有 raw 稿更新保留其最初新镜 ID，不因后续采用改写元数据。未新增 SQL／迁移或第二个存储账本。
- 原单副本 owner 扩展字段／拆并类型，选中详情变化仍不卸载会话；同一槽位已有原稿／保存绑定／未知请求时不再打开另一稿。结构选择变化使明确输入确认失效，历史 ID 读取在占位下锁住选择，迟回只附原会话；先复用 captureStructureDraft 核完整可恢复稿预算，再固定正文并交现有串行保存 owner。保存前再次在服务器核原 supersedes／copySource 修订及新基线；不覆盖主编辑区、不生成候选／自动采用。
- 领域／UI／事务历史三面只读源码审阅及谱系 ID 增量复读结束，未发现确定问题。这一步保存的是未完成拆并副本，不编译或伪装为有效引用迁移；当前范围／模板／时长尚未完成仍按 raw schema 保留，后续真实编辑区编译、准备和完整差异审阅另行操作。场次字段编辑恢复、布局、候选关联和运行验收继续。未运行测试、验证、类型检查、lint、构建或 CI，未执行脚本、页面、服务、请求、SQL／迁移或 Git／提交推送，运行未知。

## 独立个人布局存储、回执与分镜板消费（源码）

- `workbench-layout.ts` 为严格独立 DTO：当前作者／项目下一个集／视频上下文一个布局，正文只含 board/table/timeline、有限 viewport 位移／0.25..2.5 缩放，以及最多 2000 个唯一 shots 稳定 ID 引用／有限坐标／collapsed。无镜头正文、媒体、源文本、URL 或凭据；不产生 ChangeSet／正式版本变化。body 512KiB、command 540672B、record 589824B、完整 HTTP 655360B，布局修订使用 PostgreSQL bigint 十进制字符串。
- `layout-store.ts` 复用同作者事务锁，原 layout_put 回执先于当前布局 CAS 与 native 来源检查；精确旧 revision 更新或 null 首次创建，同键异摘要拒绝。每次 record／receipt 全量 SHA、业务 owner／native target／context、标量 revision／时间与 body digest 均核对；布局与回执同事务提交。JSONB 与 ledger 使用独立 layouts／layout_receipts，布局后改不会失效或删除原回执。
- `GET/PUT workbench/layout` 使用既有项目读／candidate:write 权限与实际作者映射，GET 按明确集／视频身份发现，不依赖浏览器记住布局 ID。PUT 在原数据库连接的 native project FOR SHARE 来源上核实际 snapshot／write 双版本、集／video 归属及每个当前镜头成员，只 SELECT 原生状态。已退役或移出范围节点保留旧记录阅读，写入前须用户明确移除，不自动映射或裁剪。
- 中心 `GET workbench/request-receipts` 增加固定 layout_put 语义，保留原 draft_put；未确认仍为 202/unresolved，不解释为未保存。SDK 核当前 owner／native project／context／完整 body SHA，保存与恢复回执再绑定原键／命令、CAS+1、原来源双版本及完整 requestDigest。运行接线只构造 repository，不执行 DDL。
- `0003-author-layouts.sql` 仅追加两张布局表；显式 installer 的连续 checksum 前缀追加第三项，未改前两项。没有执行迁移、SQL 或安装器；实际数据库尚无本批安装／并发证据。
- `WorkbenchLayout.tsx` 为常驻单布局 owner，默认仅内存，用户明确开始／保存／读取／应用。读取服务器布局不覆盖本地坐标；未保存布局须先导出／明确丢弃，或明确保留本地坐标并采用所读服务器 CAS 修订后另存。布局文件与完整原请求文件分别支持 scope/context/native project 绑定导入导出，文件不当已保存证据。未启用 IndexedDB／localStorage 正文或本地布局记忆，认证与缓存专项后补。
- PUT 在途可继续移动／缩放／折叠；迟 ACK 只确认其冻结 token，不替换新坐标或切身份后的可见状态。结果未知保留原 key／command，可只读查回执或明确同键继续；用户明确退出本地请求不会撤销服务器保存。换作者／项目／集视频隐藏原槽位并取消读／文件迟回，已发送 PUT 只附原 pending。离开提示覆盖未保存坐标／未知原请求，默认没有自动保存或自动换键。
- `StoryboardLayoutBoard.tsx` 真正消费稳定 ID 坐标、viewport、collapsed；当前分页仍为 30 镜，字段稿与正式顺序不变。支持鼠标／触摸拖动、方向键 10 点／Shift 50 点移动、折叠、缩放及位移重置；不加载媒体。拖动单 pointer 独占，只匹配 pointer 可结束，禁用、分页移除目标、viewport 变化或卸载释放捕获。旧布局里消失的镜头另列完整坐标，须明确清理后再保存。
- 协议／host／SDK、数据库／迁移与 UI 三面只读源码审阅结束，修复多 pointer 拖动竞争后复读未发现新增确定问题。候选关联／提交、删除／归档与生成历史保护、场次字段编辑恢复、显式安装 CLI／分发资源及运行验收继续。没有运行测试、验证、类型检查、lint、构建、CI、脚本、页面、服务、SQL／迁移或请求，未提交推送；运行效果未知。

## 已保存作者稿整稿候选、原子关联与恢复（源码）

- `workbench-author-types.ts` 抽出原 key／SHA／bigint revision／owner／target 纯 schema，原 `workbench-draft` re-export 保持兼容。候选公开详情新增闭合 authorDraft 元数据（原 draftId／revision／bodyDigest／bodyKind），不公开未完成私稿正文。DTO 依赖不形成 draft↔workbench 的初始化循环。
- 新 `POST workbench/drafts/:id/submit-candidate` 接受固定 applicationId、原 draft 修订／SHA 及 native 双版本；Idempotency-Key 必须同 applicationId。先恢复既有原意图，再读本人实际服务器稿；旧稿后改、归档或删除不会让已登记原请求生成替代候选。首次提交要求非归档、确切原稿和基线。字段 form 未处理或 edits 为空时拒绝整稿提交；不忽略 raw 后只交部分字段。
- 拆并完整提交复用 IR `compileRawShotStructure`，web 原 compileShotStructureForm 也委托同编译器：读取确切原目标、连续 2..16 镜与模板、严格时长／分界、完整规划与预算，未完成 raw 仍只在保存阶段保留。服务端沿既有 fields／structure native 生成、全图／历史／锁与完整差异预算入口，拆并子取用分配进入原不可变 evidence，不建立另一版本系统。
- `PostgresProjectIntents.putCandidate` 对 authorDraft 源必须带受信注册 callback；原事务内写 candidate intent 后，在同连接拿原作者锁、读确切原 draft revision／SHA／base／类型，再写 draft_candidate_links，任一失败同时回滚。callback 不另借连接；提交 native ChangeSet 仍在 intent COMMIT 释放连接后走既有 submitWithReceipt。首次 native 准备失败仍有已登记原身份可恢复，不换 changeSetId／子取用身份。
- authorDraft 分支 businessDigest 固定 scope／application／actor／target／commandDigest／base／原稿来源，排除并发准备时尚未持久化的临时 native ID，让同原请求返回单一已登记赢家；完整 intent／request／allocation evidence 仍由原 record SHA 与 schema 核对。无 authorDraft 的旧记录沿旧 business 摘要算法。缺失已登记 intent 时明确 STORAGE_FAILED，不把关联当新提交而重建身份。
- `0004-draft-candidates.sql` 仅追加独立关联账本，原稿删改后原关联元数据仍保留，不级联删除回执／候选；按 author/application 主键及 author/candidate 唯一键登记。`GET drafts/:id/candidates` 只读本人全部修订的关联，最多 50 项，作者锁内固定 discovery_sequence 高水位及 keyset cursor；不是实际 native 状态快照。
- 中心 request-receipts 增加固定 draft_submit，未登记为 202/unresolved；已登记返回原 link 和实际候选详情，prepared 明确表示 native 准备尚未完成。具名 `submit-candidate/read` 只读原意图，不补交；原回执查询与后续明确继续不要求原稿仍是最新修订。关联查询、candidateId／scope／原 commandDigest、实际 actor／authorDraft 元数据由 SDK 逐项绑定并重算摘要。
- 新常驻 `WorkbenchDraftSubmission` 在发现页从明确读取的服务器修订固定完整请求；不包含其他编辑区尚未保存的内容。14MiB 文件保留实际完整 projection／head／actor／原 record／minimal submit command，导入核外层投影、内部 rhythm 和 body 三份 SHA，native query／base 双版本及场次目标 pin 一致；复用原字段／拆并全文 before/after matcher 和 native pending 预算，不用摘要冒充实际差异。
- `WorkbenchDraftCandidates` 分开读取关联元数据与实际候选；可按原已登记键明确继续 prepared 原意图，再导航既有正式差异审阅与人工采用。换选中稿件不覆盖常驻原请求；身份／client／epoch／离页晚读受控，迟 POST ACK 由原 native owner 承接。候选不自动采用；已绑定整稿来源的候选不允许派生成仍声称同来源的部分选取。
- 三面只读源码审阅修复 shared compiler 抽取后的未使用 helper，补齐原文件 query／base／场次一致性，复读未发现新增确定问题。删除／归档与生成历史保护、场次字段编辑恢复、安装 CLI／分发资源与运行验收继续。未运行测试、验证、类型检查、lint、构建、CI、脚本、页面、服务、请求或 SQL／迁移，未提交推送；运行未知。

## 明确归档、硬删除、历史回执与删除身份（源码）

- 新 `workbench-draft-lifecycle.ts` 严格 command 只接受 expectedDraftRevision／bodyDigest；`POST drafts/:id/archive` 与 `DELETE drafts/:id` 固定不同操作语义，各自使用原 Idempotency-Key。仍按实际当前作者／项目和 candidate:write 操作，中心 receipt 查询需 project:read。不接收正文替换、不创建 native ChangeSet、不取消生成、费用、素材或候选。
- `draft-lifecycle.ts` 在同作者事务锁下先恢复原操作回执，再锁当前稿 FOR UPDATE、核确切 revision／正文 SHA。归档仅增加 bigint revision 并写 updatedAt／archivedAt，完整正文、来源、copySource 与关联保留；相同键重放原归档，不制造额外修订。达到 bigint 上限拒绝归档；已有归档的新键不重复增版。
- 删除允许无生成关联的活动或归档稿，先查 generation_links，再同事务写删除标记、按当前 revision／SHA 删除当前稿记录、保存删除回执。删除回执只声明被删原修订和正文摘要，不伪造新正文版本。任一步失败整体回滚。原 PUT 回执、候选关联和原操作回执无级联删除，历史确认不表示该稿当前仍存在。
- `draft_tombstones` 保留作者范围的删除身份／native 映射／回执元数据。新建 PUT 在原同键回执恢复之后、首次创建之前检查该标记；旧成功 PUT 可恢复原历史回执，新键不能把已删 ID 再建为修订 1，避免与旧候选来源／归档和删除回执混成同一身份。
- `0005-draft-lifecycle.sql` 仅追加 lifecycle receipts、tombstones 和 generation_links 存储边界，旧迁移 checksum 不改。generation_links 的作者／稿件／修订唯一键及准备／提交键唯一约束固定未来意图身份，命名 FK `generation_links_draft` ON DELETE RESTRICT 与父 FOR UPDATE 兜住删除／关联插入竞争；已有关联时返回 DRAFT_HAS_EXECUTION_HISTORY，可明确归档，不删除关联。
- **生成关联仍未接线：**服务器工作台已支持 generation raw 稿契约／存储分派，但尚无可调用的 workbench generation／LIN producer；本地稿和只读提示编译不写此关联。没有新增生成注册或执行 API，没有实际链接／prepare／submit 证据。上述表和 FK 是存储边界；未来真实 producer 必须在外部 prepare 前，同事务核实际作者稿修订／SHA／未归档、冻结严格完整准备输入及固定 prepareKey／submitKey，随后沿 LIN 原回执恢复。不能把目前空表或约束源码当成真实生成历史保护验收。
- SDK 核操作、原键、实际 owner／native target／draftId、原修订和 body SHA，再重算 requestDigest。归档回执必须与完整原稿一致，仅允许 revision+1／归档时间变化；删除确认绑定被删确切版本。完整原操作文件包含原服务器稿与固定 command，致命 UTF-8／完整正文摘要／scope 一致性导入；文件不证明操作已发生。
- 新常驻 `WorkbenchDraftLifecycle` 先固定本地归档或删除请求，再由用户明确执行。执行前只读查原回执，未确认不推断没执行；初次未发送、结果未知、明确拒绝与原操作确认分别显示。原键／command 不因断连、选中稿变化或重试替换；PUT/DELETE ACK 只附原槽位，读回执完成异步 SHA 后再次核当前 epoch。切身份隐藏原记录，回原范围再读；导出原文件、明确移出本地请求不撤销服务器操作。
- Discovery 仅在所选详情仍匹配原 revision／SHA 时更新归档或移除已删详情；取消同稿的在途旧详情读取，保留别稿阅读。摘要刷新按当前 epoch 排队、等本组件读操作结束后重新查 includeArchived 首页，保留当前详情，不让旧 ACK 清掉另一份稿。现有主编辑区、本地原稿、候选和原请求保持独立。
- 三面只读源码审阅修复大读集归档回执的 8192 数组接缝：局部 `boundedWorkbenchRead` 按工作台 65536 数组边界与原字节预算解析两个生命周期及三个完整作者候选回执端口，旧大纲全局边界不改；修复复读未发现新增确定问题。未运行测试、验证、类型检查、lint、构建、CI、脚本、页面、服务、请求或 SQL／迁移，未提交推送。真实生成注册、场次字段编辑恢复、显式安装 CLI／分发和运行验收继续，运行未知。
