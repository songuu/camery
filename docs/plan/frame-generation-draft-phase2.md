# T2.14 / VCA-006 关键帧本地生成稿与能力提示

日期：2026-11-26。完成无副作用编辑、显式只读提示编译及作者稿页面保存／发现／恢复源码；没有实际页面、数据库保存、连接、媒体或生成验收证据。认证和安全专项后补。

## 当前交付

- 从原生目录中明确读取的完整 `ShotFrameContext` 开始本地生成稿。来源包含原镜头、已采用导演阐述、站位／机位、场景参考绑定、明确图片引用及分层文字，保留原生项目和 snapshot／write 双版本；不是从候选或当前页面相似对象补造来源。
- `workbench/generation/draft.ts` 的严格 `camery.frame-generation-draft/local-v1` 文件保存原账号／项目、head、完整画面上下文、所持模式目录和未完成表单。完整文件 3MiB，context 仍用原完整预算，目录单独受界；文件读取核 UTF-8、原来源 SHA 和完整 wire 成员关系。没有 workflow、连接 URL、prepare／submit key、link、任务或费用状态字段。
- 编辑模式 pin、画幅、宽高原字符串、场景图片槽位和补充说明。全部初始为空，不自动选目录第一模式或推荐值；切模式和明确重读目录保留原参数／手改。原 pin 不在新目录时显示原身份，不替换为近似模式。文件中的能力快照不证明当前部署，未来准备前仍须读取实际安装模式。
- 画幅、尺寸、图片上限和槽位提示只消费所持模式版本的声明，`unverified`／缺值标为未知，不冒充连接或质量证明。建议按声明值分页，必须明确点击才带入；不静默缩放、换画幅、清输入或丢图片。场景图片只取原镜头明确绑定，画风／道具来源不变成图片输入。
- `useFrameGenerationWorkspace` 在锚点目录之外常驻：关闭画面上下文、切目录或选中别的镜头不覆盖原稿；切身份／项目隐藏原正文并保留，回原范围可继续。异步文件／摘要／目录读取受 scope／client／generation／operation 围栏，离页或失效迟回不写入当前稿。已有原稿须明确处理后另起稿。
- 编辑与建议采用只改内存表单；明确开启服务器保存后，原表单按下节的串行 owner 保存。目录／提示编译／服务器稿发现与恢复分别明确操作，不自动读取媒体、上传、分配执行身份、预留费用或入队。完整本地稿仍可单独导入／导出，不新增浏览器持久缓存。

## 正式来源提示编译补充

- 新增严格 `ShotFramePromptQuery/Result` 契约和 `POST .../direction/shot-frame-prompt/read`。输入只有原生双版本、确切镜头／画风／道具 pin、原 contextDigest、模式 pin／部署摘要、画幅／尺寸／图片槽及追加说明；不接 caller head、context 正文、workflow、连接或执行参数。完整 query 128KiB、结果 2MiB，结果另留信封余量。
- Project 在既有只读边界解析实际项目，重读正式 adopted head、同双版本完整画面上下文并核原摘要；能力宿主只开放实际安装且绑定此项目的模式，匹配原部署摘要后调用纯编译器。旧 context 端口复用同一来源方法，原行为保留；新增编译能力为内部可选端口，未装配时明确不可用，不转用其他模式。
- 编译器保留原完整分层文字、镜头方法／动作／摄影、导演信息和机位／人工站位。手改说明作为 `instructions` 追加且标出 editedFields，不覆盖原导演信息；非空来源层未被 recipe 消费则失败。场景图片零／一图与明确槽位匹配，保留原 view／asset 版本和 SHA，不读取图片字节。
- 结果固定 `adopted-shot-frame-prompt-v2`、原完整 source readSet、模式／部署／context 摘要、完整 query／requestDigest、文本／引用／提示及整份结果 digest。SDK 核 query、项目／双版本／引用与两个 SHA，页面再绑定原完整 context。结果始终 `compiled_prompt_only`／`not_requested`／`not_reserved`，不冒充准备单或可执行媒体授权。
- 常驻 owner 明确编译前固定原稿，失效迟回不替换当前结果；失败保留上次结果，改参数／目录后标为原条件结果。原编译结果可连同原稿单独导出／恢复 `camery.frame-compiled-prompt/local-v1`；原本地稿文件格式不变，恢复结果不重新编译、不准备生成。
- 两面只读源码审阅修复带 refinement 的 query 应使用 `safeExtend` 和成功后仍称未编译的文案；另将原模式 scope 的错误类改为对应既有 `AccessError`，不增加新授权逻辑。未执行接口、类型检查或其他运行检查，运行未知。

## 后续边界

### 编译结果完整恢复与参数对照（2026-11-30）

- 沿既有 compiled local-v1 的完整 `{schema,draft,result}` 信封新增读取入口，整体预算继续为本地稿 3MiB＋结果 2MiB＋8KiB 包装；原 head／context／目录分项界不改。读取先核 UTF-8 与完整成员，再分别重算 context、原 query 与完整 result 三个 SHA，并按原 query／context／有序明确图片输入核结果。文件摘要只提供本地一致性，不证明当前安装模式、服务器正式来源、权限或执行准备。
- 空闲工作区可同时恢复原参数稿和编译结果，服务器保存保持未启用；已有参数稿时，只有 scope、完整 head／context 和 copySource 全部一致才可挂接原结果，当前 raw form、目录、saveBasis 与保存 token 保持。已有编译结果须先明确导出或移出，不被文件导入覆盖。文件 IO／摘要读取的前后受原 operation／draftRef／copyRef／client／epoch 与 active／blocked 围栏约束；不读接口、不自动换源或创建任务。
- 结果明确标注只读回执或文件恢复来源，原模式 pin／部署 SHA、画幅、宽高原字符串、场景槽位和手改说明与当前参数逐项并排对照。完整编译文本与图片 SHA 原样保留，另可阅读固定导演／机位／根锚点对象和原来源分层文字；不把文字层或来源连线自动当作图片输入。明确移出编译结果只清本地结果，参数与服务器绑定保留；关闭时提醒保留独立结果文件。
- raw 参数编辑先核完整 3MiB 文件预算再替换内容，超限保留上一份可导出原稿；私有缓存只登记递归冻结捕获，按准确 form JSON 字节差额更新，不逐键复制完整 context／目录。既有 local-v1／local-v2 与 copySource 语义保持。

- 本批领域／文件与 TypeScript／React 两面只读源码审阅未发现确定可操作问题，覆盖原格式、完整预算／三处 SHA、scope／head／context／copySource、文件迟回归属、原稿及保存 token 保留、对照类型与关闭提醒。未运行文件恢复、接口、页面或模型，实际效果未知。

### 服务器生成稿契约与存储分派补充（2026-11-26）

- `FrameGenerationFormSchema` 提升到 IR 供本地与服务器共用，原本地 v1 字段／限制保持。新增严格 `kind=generation / body.kind=frame_generation`，只含确切镜头／文字根 selectors 与未完成参数／手改；没有完整 context、workflow、媒体字节、编译正文、执行键或连接凭据。
- 公共 `WorkbenchDraft/Put` 按外层 kind 严格分派 content／generation，旧 content 无新增默认字段；正文 512KiB、命令 1MiB、记录 1.5MiB、bigint CAS 和固定来源契约继续复用。generation 的 base.projectionDigest 表示原完整 frame context 摘要；timing 固定 planned，不改写镜长。mode／尺寸原字符串可未完成，保存不做编译或模式选择。
- 仍使用原 drafts／request_receipts 表、作者锁、CAS、原回执先行、归档／删除与 tombstone，不追加 SQL 或迁移。kind、bodyKind、来源 selectors、context／base／readSet 及 copySource 不可变，更新只改变原 form；相同原保存键先恢复原成功，不因来源后来变化换键。
- 新稿在原事务同连接读取实际 native head／完整画面 context，再核集、真实视频 rendition pin、原 context SHA 与完整 readSet 加视频 pin。旧稿可在正式来源后来变化后保存原 raw，继续证明原 native 项目／包及 baseline 时的确切 owned 镜头，不能用当前正文重解释旧来源。
- 作者发现 query 新增 generation kind，缺省仍只列 content；SQL 与 cursor 绑定 kind，SDK 核响应类型。内容稿比较／副本／原生候选入口明确拒绝 generation，不把它误编译为镜头拆并或正式 ChangeSet。
- `generation/saved-draft.ts` 提供读取实际视频 pin 后构造保存正文、以及同基线完整恢复 helper。恢复先核原 owner／record／正文 SHA，再重读同双版本 context／视频、完整比对 source digest／pins／正文；原模式与 raw 恢复，目录留空待明确读取。基线过期拒绝编辑恢复，原服务器正文仍可读取；没有自动换源。
- 原 PUT／GET／list 与回执的服务器契约和 SDK/helper 已在后续接入下节的页面保存／发现／恢复；通用保存 owner 具有 generation 类型标签与 context／source 防串稿。源码不构成刷新后 UI 恢复的实际验收。
- IR／内容分派、DB／来源事务、SDK／类型三面只读源码审阅修复 union 后遗留的 `.shape.draftId` 访问，现以独立 ID schema 保留原 StableId 约束。未执行测试、验证、类型检查、lint、构建、CI、接口、SQL／迁移或 Git，运行未知。

### 页面串行保存、发现与同基线恢复补充

- `FrameGenerationWorkspace` 在用户明确读取原来源／视频 pin 后启用保存入口，此时不写入；再明确使用原 `useWorkbenchDraftSave(kind=frame_generation)` 保存并开启停笔 1 秒／最长 5 秒的串行 CAS。source.capture 只带不可变来源与当前 raw form，完整 context／能力目录／编译正文不进入服务器 body。
- 内容 token 使用 raw form 对象。读取目录保留原 form 引用，目录刷新不制造未发送的参数修改；保存期间仍可编辑，PUT 迟回只确认原 token。未知原请求及其 key／完整正文复用既有导出、只读回执查询和明确同键继续，不因为刷新创建新保存身份。
- 本地来源读取／编译期间暂停自动保存，capture 同步围栏兜住计时器与只读操作的交错。新稿、文件导入、恢复、丢弃在未知／在途保存或原 binding 存在时分别受 ref 围栏限制；整稿明确丢弃先同步 release 保存 owner，清缓存与原正文捕获闭包，已保存服务器稿不删除。
- `WorkbenchDraftDiscovery` 增加固定 kind，缺省 content 行为保留；generation 独立查询当前作者／项目、包含归档，逐页读摘要后明确读全文。详情再次核 kind；内容比较／拆并副本／原生候选按钮只供 content，generation 提供完整阅读导出、同基线恢复及原生命周期归档／删除。
- 恢复重读同双版本 context／实际视频并核原完整摘要／readSet，沿所选原 draftId／revision attach，raw form 和原模式 pin 保留，目录／编译结果不自动填入；自动保存保持暂停。已有本地稿、binding 或未知请求不覆盖。基线过期保留服务器全文和本地稿并明确提示，不悄悄把旧 raw 放到当前来源。
- 离开提示以当前 raw token 是否已确认判断；服务器只保证最后确认的参数与来源 pin。未发送输入和编译结果仍分别明确导出。此流程不创建 generation link、准备单、模型任务或预算，不调用 ComfyUI。
- 保存／恢复 owner 与发现／类型两面只读源码审阅未发现确定问题；没有执行测试、验证、类型检查、lint、构建、CI、页面、HTTP、SQL／迁移、真实生成或 Git／提交推送，运行未知。

### 过期／归档稿的明确来源副本补充（源码）

- generation 详情可明确固定已读取的原 ID／revision／bodyDigest，归档稿也可另建副本；旧记录和旧来源不被修改。已有本地稿、保存绑定、未知原请求或副本准备不覆盖。等待选源时仅对同作者／项目开放原生目录 handoff，用户明确读取完整画面上下文后，再读实际同双版本 head／视频 pin；异步结果绑定原 copy ref、scope、epoch 和 client。
- 待确认原记录与新来源独立保留。页面展示旧 raw／mode pin、完整旧来源 pin、新完整 context／视频 pin、镜头身份与双版本变化、确切 pin 移入／移出。旧服务器稿不含旧 context 全文，此处不假称已读旧正文或完成语义比较；跨镜头选择明确提示。清除来源选择保留原修订，不能直接用另一来源覆盖已选内容。
- 明确确认后才完整带入原 form（含未完成输入、模式 pin、尺寸、槽位和手改），创建本地 v2 与保存正文基底；不适配参数、不继承编译结果、不自动保存。local-v1 严格原格式保留；local-v2 必带原稿确切 `copySource`，完整本地导出、原基线来源读取、保存命令和服务器稿恢复均保留 `supersedesDraftId/copySource`。新保存 ID／key 仍由原串行保存 owner 在明确开启时分配。
- `camery.frame-generation-copy/local-v1` 以 6MiB 完整保存原 record 与待确认选择；导入只读文件和摘要，不发接口。原 record 继续受 1.5MiB 边界、owner／正文 SHA 约束；所选 local-v1 必为空 form／空目录，核完整 context 摘要，再从声明视频 pin 重构并比对原命令结构。这只是本地意图一致性，不构造视频正文或证明当前正式来源。确认后的 local-v2 继续遵守 3MiB 边界。
- 副本期间暂停原保存入口，离开提示保留待确认准备；导入恢复后仍需明确确认。首次服务器保存仍用既有事务重读真实 native 来源，并要求原稿当时仍对应固定 revision／SHA；过期、变更或删除明确失败，不换来源、不换原稿修订或保存键。
- 数据／文件出处、UI／异步生命周期两面只读源码审阅未发现确定问题；未运行测试、验证、类型检查、lint、构建、CI、脚本、页面、HTTP、SQL／迁移、真实生成或 Git／提交推送，运行未知。没有新增 SQL、认证、安全专项或执行链路。

当前仓库有 `model-modes` 连接器、实际模式目录、完整镜头上下文和已接只读 HTTP 的 `compileAdoptedShotFramePrompt`。后续已补齐工作台准备原关联的实际存储生产者、HTTP／SDK、原请求恢复与历次修订发现源码，见[准备原关联记录](frame-generation-link-phase2.md)；仍没有可调用的 LIN `generations.prepare`／`submit` 应用服务，不把原关联当成外部准备单或另建执行队列。默认数据库角色允许名单仍有明确缺口，按用户要求留待权限专项，不宣称已部署可用。

后续须在真实 G-ASSET／G-GENERATION 生产者上实现准备和原回执查询，再接：

1. 只读编译已在可信宿主重读完整正式来源和实际模式并固定全文／摘要；后续把该来源契约接到真实 prepare，prepare 时仍须重新处理来源／模式／媒体条件。能力提示不等于完整编译，编译结果也不证明执行权限或媒体可用。
2. 服务器 generation 正文／CAS／发现、页面串行保存／同基线恢复及过期来源明确副本已接源码；运行验收仍待授权后补，不把完整本地 context 塞进服务器 body。
3. 外部 prepare 前同事务固定原稿 revision／SHA、完整输入、linkId 和 prepareKey／submitKey 的 producer／原记录恢复已接上述源码；尚无实际登记运行证据。后续沿同一 LIN 原请求接外部 prepare／submit 和原回执，不生成替代身份。
4. 准备单与显式提交分别操作；当前图像引用尚未形成已验证、已授权的实际模型输入。刷新或未知请求不得生成替代提交身份。

## 证据与限制

领域与 UI／生命周期两面只读源码审阅未发现确定问题。未执行测试、验证、类型检查、lint、构建、CI、脚本、服务、页面、浏览器、HTTP、SQL／迁移、真实 Comfy／模型／媒体请求或 Git／提交推送。运行未知，T2.14／VCA-006 未完成。
