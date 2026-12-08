# T2.13 / VCA-009 条件补偿预览

日期：2026-11-30。当前交付纯规划器、只读预览、固定来源补偿作者稿、专用候选准备／原回执恢复／采用守卫、来源详情及 UndoPreview 页面交接源码；没有运行验收证据。

## 原历史与字段条件

- `versioning/compensation.ts` 只处理本项目实际已采用的原变更。通过唯一 AdoptionRecord 的 to_revision 读取归属同 originalChangeId 的不可变对象修订，再通过确切 parent_version 读取 before；核原对象 ID／version、原请求 read pin 及原 replace 正文与实际 adopted after 一致，不以客户端 after、旧候选预览或整图快照替代。
- 当前有自动逆向证明的范围是 v0.9 原生镜头封闭字段 replace，最多 128 镜。displayNo、visualPurpose、action、plannedSeconds、continuityBreak、productionTier、orderKey 按真实路径逐字段对照；不存在的可选字段与显式 null 分开记录。仅版本计数变化不生成字段回滚，版本号始终向前。
- 补偿采用 NativeShot 的原生字段约束，可以还原早于当前表单限制的合法旧正文，例如 300 字显示镜号、旧长文本或空白值。共享 `native-shot-fields` 只应用这 7 个字段；普通手工编辑和 Agent 编辑入口仍先解析原严格 ShotRevisionFieldsSchema，没有通过补偿放宽新编辑接口。
- 当前仍等于原 after、对象／快照版本可递增且锁允许的字段列为 compensable；当前字段后改、对象已移除、版本早于原 adopted after、版本上限和匹配字段／整体／version 锁全部显式列为冲突。其他字段后改不会被整对象逆向覆盖；例如只补偿规划镜长时保留当前实测镜长。
- split／merge／remove、其他操作／字段、跨 schema、重复目标或缺失原历史，不猜测引用闭合或逆向值。返回 original operation ID 对应的 `UNDO_REQUIRES_MANUAL_REPAIR` 及原因；整批不满足封闭字段证明时不生成部分逆向。没有全图快照回滚，也不读取或逆转任务、费用、素材归档、外部同步。

## 服务端与客户端

- `workbench/compensation.ts` 复用原项目人类身份映射与版本读取，以当前 exact snapshot／writeVersion 计算完整计划和 SHA。调用方只传原候选地址、期望项目／双版本，选择重预览时仅传原 planDigest 和明确 itemIds；没有上传 after 或逆操作正文的入口。
- 选定项必须全都属于本次计划且可补偿。服务端从 before 值还原封闭字段，按当前对象版本分组，在当前完整对象上应用这些字段；其余当前正文保留。再通过原 versioning 纯 submit/evaluate 检查整个原生图和锁，返回所选 edits、候选／冲突／拒绝状态及完整问题、警告。
- compensable 只表示该字段的原值、当前值、版本与锁前提成立，所选组合仍需重新预览整个原生图；如恢复 orderKey 与用户后续顺序冲突，原纯求值会返回拒绝，不会自动重排其他镜头。完整逆向请求或回执超限时明确失败，不能靠截断历史值继续。
- 所选预览的 change／operation ID 仅在本次内存中用于原生求值，不进入计划摘要、数据库或另一份执行账本。服务端没有调用版本提交事务、写 draft、存 intent、采用、解锁、重排其他镜头或提交生成任务。
- 主 app 安装 `POST /api/v1/projects/:projectId/workbench/candidates/:candidateId/compensation-preview`，复用既有 candidate:write／project:read 策略和受信映射。完整命令 64KiB、原生逆向预览请求 512KiB、完整预览响应 960KiB，超限明确失败，不截取字段或问题。
- 客户端 `previewWorkbenchCompensation` 固定原候选、native project 和当前双版本，核完整 plan SHA；选定项与实际返回 edits 的字段／before／当前 pin 必须完全对应。模型输出、目录 hint 或用户自报 after 不参与逆向证明。

## 固定来源作者稿补充（源码）

- 复用原 `camery_workbench.drafts` JSONB、作者锁、revision CAS、`draft_put` 及原请求回执，不新增表、迁移或执行账本。内容稿新增无默认值的可选 origin，固定 `kind=compensation`、originalChangeId、原 planDigest 和完整选择项；正文为服务端从历史推导的原生字段逆向编辑，form 固定 null。
- `POST .../workbench/candidates/:candidateId/compensation-drafts` 只接受稳定 draftId／requestKey、确切原候选、原计划摘要／itemIds、明确当前集／视频 query 和完整投影摘要。唯一 Idempotency-Key 必须等于 requestKey。请求不接受 origin、after、inverse 或整份用户快照；服务端先恢复本人／项目同键原回执，参数变化冲突，不因旧基线变更重新分配草稿身份。
- 首次创建重读完整实际投影、原采用历史、当前条件及完整逆向图预览；所选项须属于明确读取的同集／视频。进入原 store.put 后，在同一 owned client 上调用版本 `readInTransaction`（FOR SHARE），再计算并逐项核对完整 context／base／readSet／origin／body，确认后同事务写原稿与回执。来源或所选逆向不再有效则要求重新预览，已经成功的回执仍可恢复。
- 首次 miss 后任一来源准备或写入异常，先按原 owner／key 查并核对并发 winner，存在即恢复；没有原回执才报告原失败。新增 `compensation-change` 复用原纯 Native ChangeSet 构造，不写正式内容，临时图预览 ID 不落稿或计划摘要。
- 普通内容稿继续使用原严格字段 schema；仅带服务端补偿 origin 的稿支持合法旧原生字段值。普通 PUT 拒绝自报补偿来源，store 将 origin 纳入不可变 baseline，普通 copy 不得丢掉原补偿来源；专用提交／采用守卫接入前，普通 draft preview／submit 明确拒绝这类稿，不将它当成普通 shot_fields 通道绕过。
- 原发现目录只追加 kind／originalChangeId 小 hint，不放大 origin.itemIds 到目录，不改 kind、筛选、高水位或游标。工作台可读取、导出、归档或删除固定原稿，普通比较、复制、整稿请求及恢复编辑入口不接补偿稿，避免隐藏地清除来源条件。新字段需要支持该字段的读端，未发布旧读端回滚或改写旧记录。
- 客户端创建核完整 owner、draftId、原 query／双版本／投影、原 planDigest 与选择集合，再重建实际带 origin 的 draft_put 命令，核标准请求摘要和完整正文 SHA。未知创建可沿原 key 和原命令恢复，不调用模型或生成执行。
- 领域／HTTP与客户端／数据库三面只读源码审阅未发现确定问题。没有执行安装、请求、SQL、正式写入或其他运行检查；作者稿写入及回执恢复的实际结果仍未知。

## 补偿候选准备与采用条件补充（源码）

- 原 `submitWorkbenchDraftCandidate` 仅在实际读取到的作者稿含补偿 origin 时转入专用 prepareCompensationDraftOwned；调用方仍只交原 draftId／revision／bodyDigest／applicationId 和双版本，没有自报来源模式或逆向值。原 candidate intent／link 已存在时优先恢复原结果，已未知的原请求不换 changeId 或重新定基线。
- 新准备必须重读当前原生双版本、原 adopted 历史和完整计划，核原 planDigest，并将重新推导的全部 edits 与已保存的逆向正文逐项对应，再走原 manualPolicy、完整原生图求值及回执预算。实际请求、原稿与补偿来源同原 intent／draft link 注册；注册事务额外核原稿 origin 与候选来源完全一致。
- 候选 `source.compensation` 与原 authorDraft 同时保留。schema 只允许人工作者、v0.9 封闭 shot replace，拒绝 Agent 作者、任意局部 derivation、试镜／造型／拆并／其他混合来源。原项目及共享详情从完整原 intent 补来源并核已有 hint，不以目录标量代替来源证明；补偿候选为完整不可分 bundle，不能通过部分选择抛弃条件。
- `compensation-conditions` 按当前完整原历史重算选定字段，复用原请求 ID 作纯结构对照：所有 base pins、操作及完整 after 对象必须与当前对象上应用真实逆向字段完全一致。保留原 planDigest 作为原基线收据，不把它当成后续全球 writeVersion 的授权；仅其他对象的变更可按原版本引擎规则继续，所选对象的用户后改／版本变化／锁变化会拒绝原候选。
- 真正采用通过既有 adoptGuarded。新增可选 `readForUpdateInTransaction` 在原 owned client 直接取得同 native project FOR UPDATE，随后重读原候选请求及当前条件，锁持续到原正式版本／采用回执提交；不使用共享锁后升级，不打开第二事务，也不取得草稿作者 advisory 锁。原 store 后续重入同一项目行锁，沿既有 CAS 和完整原生求值处理。
- 已 adopted 的原结果及并发采用重放继续使用原不可逆采用／回执路径，不对已经提交的历史结果发起新的补偿条件决定。旧宿主无新可选事务 port 时只阻断补偿准备／采用能力，既有普通稿、Agent 提议和其他候选入口不增加依赖。
- 版本详情新增实际补偿来源区，显示原 change、本补偿候选、固定项数及完整出处；正文仍来自现有原生差异读取，人类采用／拒绝仍由原决定 owner 执行。目录旧记录和缺少 hint 的记录保持中性命名，详情读到真实来源后才标为条件补偿候选。
- 三面只读源码审阅未发现确定问题，包含实际项目锁序、不可逆回执重放、来源 schema／详情与派生边界。未执行任何事务、并发场景、请求、页面、类型检查或测试，实际运行未知。

## UndoPreview 与原请求恢复补充（源码）

- 版本页实际已采用候选可明确进入条件补偿；作者稿发现区可将实际读取的固定补偿稿交给同一常驻 owner，也可读取既有候选链接。交接只携带原地址或已读稿，不自动读取、保存、提交或采用，已有本地补偿记录不会被新交接覆盖。
- 页面分别保留原 before、原 adopted after、当前值、字段冲突与锁，完整计划按项分页。选择组合需明确重新预览，导入的历史预览不是服务器当前证明；冻结创建命令须有本次实际选定预览及匹配的完整工作台投影。固定 draftId／requestKey 后不自动换键或来源。
- 创建与候选准备各自先读原回执／原意图，未知记录保留完整命令，只读恢复不补写；明确继续才发送原命令。创建 ACK、原回执和重读稿件共享来源匹配，核原 query／基线／planDigest／itemIds 和标准 draft_put 摘要；候选回执绑定完整补偿来源及原稿修订／正文摘要。导入的候选命令首次发送前另读本人实际服务器稿，归档或原来源不匹配明确阻断。
- 本地 local-v1 完整文件区分选定计划、固定创建命令、服务器稿地址与固定候选命令，整份 3MiB 有界。服务器稿地址文件不包含完整服务器正文，也不充当正式证明；导入不发接口。跨账号／项目／client 的实际证据隔离，离页迟回只能回到原记录，序号防止旧 ACK 覆盖较新结果；关闭窗口提示导出，移除本地记录不删除服务器稿或撤销候选。
- 实际候选地址进入原差异与人工决定 owner，页面不调用采用／拒绝接口。领域／文件及 UI／生命周期两面只读源码审阅未发现确定问题，实际保存、恢复、页面表现和人工采用仍未知。

## 后续

1. UndoPreview、专用作者稿及原请求恢复的实际宿主与页面运行证据；源码已接通，未实际保存或提交。
2. 端到端人类审阅／采用与用户后改、锁变化、未知回执、并发决策的运行证据；当前仍未实际采用补偿候选。
3. 拆并／外部效果计数等运行证据。认证、安全专项与真实宿主配置继续后补。

当前仅源码开发与两面只读源码审阅，修复历史合法值与当前编辑表单限制不一致的接缝后复读未发现新增确定问题。未运行测试、验证、类型检查、lint、构建、CI、脚本、API／worker、浏览器、SQL／迁移、模型／费用请求或 Git／提交推送；编译与运行结果未知。
