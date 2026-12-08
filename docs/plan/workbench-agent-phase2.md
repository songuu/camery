# T2.13 / VCA-009 工作台助手受信工具与固定角色

日期：2026-11-30。当前完成工具生产者、固定角色、durable 工作流、任务发起／查询 HTTP 与客户端、原候选结果回执、可选宿主装配、三视图任务稿／原请求恢复／候选导航及已读评论的明确交接源码。尚未部署启用真实宿主，没有实际 Agent 调用或运行验收证据。

## 当前生产者

- `workbench/agent-application.ts` 复用实际 `ProjectApplication.storyboardWorkbench`、原生版本引擎、项目身份映射及原 candidate_intents／准备回执。它是已有 Agent 宿主可装配的 task-local 应用服务，不另建队列、任务账本或采用通道。
- 宿主固定 grant：业务租户／项目、原发起人、taskId、agentRunKey、完整集／视频双版本查询、projectionDigest 和最多 8 个确切 Shot.id／version。工具输入不收账号、actor、project、任意 ChangeSet、基线、applicationId 或执行配置。
- 每次工具调用都从宿主 resolver 读取实际会话，沿已有项目权限和 `agent_run` 身份映射。缺失实际映射或 resolver 时不退回用户作者或匿名身份；不创建认证流程、用户管理或新安全专项。模型不能借来源文本换身份或增加工具。
- `prepareShotRevisionChange` 增加仅供受信调用者传入的可选 authorKind，缺省仍为 user；本角色明确传 agent_run，原人工镜头准备正文保持原语义。实际版本引擎继续核完整图、来源、对象版本、锁、取用与引用，不直接改正式对象。

## 四个固定工具

| 工具 | 当前行为 |
|---|---|
| `camery.workbench.read` | 读取原完整正式投影，在宿主内部绑定全部来源，向模型仅返回所选镜头的完整可编辑字段、原 pin 和匹配锁；不声称返回全部原生对象或媒体 |
| `camery.workbench.preview-change` | 仅接封闭镜头字段 edits，按原投影／双版本及 agent_run 作者构造完整原生预览；返回字段对照、问题、警告和不含临时分配 ID 的 previewDigest，不存候选 |
| `camery.workbench.submit-candidate` | 明确携同一 edits 和 previewDigest 才存原意图，再用原版本事务与回执提交候选；不采用、拒绝、解锁、上传或生成 |
| `camery.workbench.inspect-candidate` | 只读回看本 grant 原候选。空对象可按固定意图地址恢复未知提交，不要求先拿到 candidateId；未找到只返回 unresolved，不推断未执行、不补写 |

- 每个 grant 固定一个 applicationId。business operation digest 不依赖临时工具步 key；不同步重放相同参数仍恢复同一原请求，并发分配收敛到原 store 的赢家。不同参数或 previewDigest 明确冲突，不能用另一个调用键产生第二候选。
- 已有意图先匹配任务、grant、agent_run 作者、原目标和命令摘要，再查原准备回执；回执缺失时仅明确 submit 可继续同一原请求，不重读新来源、分配替代 ID 或重定基线。inspect 始终只读，prepared／冲突／终态按实际原生详情显示。
- 原意图的可选 `source.workbenchAgent` 保存 taskId、agentRunKey、grantDigest、previewDigest 与固定工具操作摘要。存储 schema 限定 agent_run、v0.9、1–8 个 shot replace，不混入 authorDraft、试镜／造型／拆并或局部派生来源。原生 request.author 也必须对应实际 agent_run。旧记录没有新增默认字段；新增来源记录须由支持该字段的读端消费，本批没有启用写入入口或发布旧读端回滚。

## 模型上下文、宿主与追踪

- `agent-tools.ts` 在真实 ToolRegistry 注册四个固定工具，JSON Schema 使用已有 OutputContract 子集；制作档位枚举直接取 IR，业务输入仍用原 Zod schema。模型看到的是完整有界字段 JSON payload 和 targetIds，不放外部 URL、凭据或媒体字节。
- 完整工具 envelope 上界 64KiB；preview 在写意图前只允许 56KiB，为最终候选身份、原 actor、双版本和原生阻止原因留 8KiB。原生差异／重复问题和警告另按既有完整回执预算处理。任何不足明确 INPUT_LIMIT，不截断文本、字段、问题或改动批次。
- `agents/workbench-profile.ts` 定义固定 balanced 角色、确切四工具 pin／版本、封闭 writeKinds 和最多 12 个行为步骤。来源、评论及工具中的创作文本作为不可信数据；最终输出保留 humanDecision=pending，不把候选说成已采用。
- `installWorkbenchAgent` 接收宿主的实际 AgentRegistry／ToolRegistry，返回 agent pin、工具 pins、固定 objectIds 和单一 writer 绑定。宿主随后使用这同一注册表构造现有 `createModelDecisionDriver`／`AgentRuntime`，通过原 durable WorkflowContext 运行；原 taskBudget、projectAllocation、allocationId 和模型价格／预留继续由现有宿主负责，不能由评论或模型覆盖。
- 运行时原 bind／step journal、工具资源／输出资源约束、writer／预算及 span 继续承担回放与追踪。本批没有生成一份假 trace、执行真实工具或声称模型质量已验收。

## Durable 任务、预算与原结果连接补充（源码）

- `agent-workflow.ts` 提供固定 `camery.workbench.shot-editor` v1 工作流和原调度时间不变的 enqueue helper，复用原 durable store／worker；没有第二套队列或执行账本。原 instruction 有界且只作为不可信创作输入，grant／allocation／模型会话均由宿主提供，用户提示不承载身份或授权。
- 在分配模型预算前，通过既有 initiating session 与 agent_run 映射检查任务访问，并将原 instruction、完整宿主 plan、实际 agent pin、模型身份／配置摘要和预留写入原 journal。变更 grant、指令、预算或模型配置不能静默复用旧任务；不会在重试时重定来源基线。
- 实际 `installWorkbenchAgent` 的同一 AgentRegistry／ToolRegistry 直接传给 `createModelDecisionDriver` 与 `AgentRuntime`，通过原 `createBudgetedAgentWorkflow` 分配预算；固定 shot 范围、单一 writer、最多 12 步、项目 allocation 和原模型计量继续生效。模型／价格／预留无默认替身，注册工厂本身不调用模型；真实模型未知结果沿原 durable reconciliation，不建立替代调用或候选。
- 运行报告与原候选结果分开。收尾通过 host-only `inspectOriginalPointer`，按同一 grant 的固定 applicationId 查原意图并读取实际原生详情，核候选编号与作者、任务／grant／工具操作出处；正文和完整差异仍由现有候选详情读取，不塞进第二份大任务回执。未找到只记 unresolved，不证明未提交、不补写。
- 原任务回执保存模型原报告及其摘要绑定，同时独立记录实际观察到的候选地址、原作者／出处和读时状态／双版本。模型声称的 candidateId 标为未声称、吻合、未确认或不吻合，不作为候选存在或采用的证明；模型报告受阻时仍尝试读取原候选，保留可恢复地址。读时状态是历史观察，之后进入工作台须重新读取实际详情；正式决定仍归原人类候选流程。
- 下节补充可选任务 HTTP 与实际 worker 注册工厂，默认进程仍没有启用这套宿主配置；没有发起真实任务、运行模型或生成追踪证据。预算结算继续由原宿主在任务终态后处理，不能由模型报告自动结算。

## 原任务持久化、HTTP 与客户端补充（源码）

- 共享 `workbench-agent-task` 契约提供完整原发起命令、能力、本人任务地址、模型解释和真实候选读时结果。原命令固定 applicationId、原 availableAt、最多 8 个镜头 pin、完整 query／投影摘要和有界 instruction，不接受预算、会话、作者或模型配置。整份原命令须由调用方保留；未知响应后使用原 key／原时间查询或重放，不重新分配任务。
- `agent-task-application.ts` 将业务 tenant／project／原发起人／applicationId 哈希为唯一 durable taskId。已存在时先核完整原命令并恢复任务，换参数明确冲突；首次发起读取真实原生基线及已登记 agent_run 映射，然后把宿主 grant／预算连同原命令存入原 durable input。预算声明不会预留费用，未新增表、SQL 或独立 registration store。
- 持久化输入使用原工作流的 v2，旧 v1 外置 planFor 输入协议保持可读。worker 从原 task input 捕获、核对确切 task、subject、来源 query／digest／镜头，再调用原预算工作流；重启不用进程内 Map 重建 grant。首次 miss 后准备／基线／enqueue 任一步失败，都会先按同一 key 查并核对并发 winner，没有赢家才保留原异常。
- `createWorkbenchAgentHost` 实际注册 v2 到借用原 store 的 DurableWorker，返回 task application、worker 和 `httpOptions`。宿主显式提供原项目 ports、预登记 agent key resolver、声明预算 policy、原 ledger、模型会话／价格与 fresh subject resolver；构造不轮询、不创建身份、不迁移、不调用模型，默认进程不自行选择凭据或启动执行。
- `AccessOptions.workbenchAgentTasks` 可接上述 `httpOptions`；主 app 安装能力 GET、发起 POST 和原地址查询 POST `/api/v1/projects/:projectId/workbench/agent-tasks[/capabilities|/read]`。发起 HTTP 要求唯一 Idempotency-Key 与原 applicationId 一致，复用现有项目策略；未安装 options 时能力关闭。入口只入队或读取任务，不顺带启动 worker，也没有自动采用或重新执行未知效果的路由。
- 显式查询按本人／项目读取原 task，并独立重读同一原候选地址；即使任务 failed／reconciling，也不将提交结果假定为不存在。历史模型 report 的解释和声称比对与本次实际候选状态分开，候选正文／采用仍通过现有完整详情和人类流程。
- 客户端新增能力、发起和原地址查询方法；完整命令按 64KiB、任务回执按 128KiB 捕获，核 project／发起人、原命令 SHA、包含 tenant 的 task hash、原 grant 地址及实际 agent 出处。模型 summary 只作为解释文字保留，不替代原生差异或授权。
- 两面只读源码审阅覆盖领域／durable 以及 DTO／客户端／HTTP；并发 winner 恢复缺口修复后复读未发现确定问题。未运行测试、验证、类型检查、lint、构建、CI、脚本、API／worker、浏览器、SQL／迁移、模型／费用请求或 Git／提交推送；配置、编译和运行结果未知。

## 三视图内任务稿、原请求恢复与候选导航补充（源码）

- 常驻 `WorkbenchAgentTask` 在三视图下接入。当前正式镜头选择或剧本关联的 1–8 镜可明确生成本地任务稿；本地字段稿未处理时不混入 Agent 来源，不隐式截取超过上限的关联镜头。任务稿固定完整 query／原投影摘要／确切镜头 pin，之后切换镜头或场次不会改写这份稿。
- `@Agent` 输入区域保留最多 16000 字的未完成说明。先编辑本地稿，再明确固定 applicationId／availableAt／完整命令，最后另行发送；本地任务稿与固定原请求均有完整 local-v1 文件导入／导出。整文件 128KiB、固定命令 64KiB；控制字符转义后的大小也在固定前捕获，超限保留可编辑原稿，不截断说明。
- 导入只恢复本地意图，既不查询来源也不发起任务；同 scope 原稿占用时不覆盖，跨身份／项目的文件拒绝混入。页面只用内存，离开保护及明确导出／移除本地记录入口保留原请求；移除不会取消服务器任务、回滚候选或生成替代任务。
- 能力、首次发送、只读查询和明确继续同一请求均由用户操作。恢复或发送未知后先查同一原键；明确继续仅在本次查询 NOT_FOUND 后才携完全相同的命令发送，其余读取失败不触发补交。查询同时比较完整原命令 SHA，导入文件即使使用同一 applicationId，也不能把另一指令／时间／范围的服务器任务当成回执。
- mounted owner 沿 scope／client／generation／active／blocked 围栏保存原内容；离页停止的是页面请求，服务器任务不因此取消。迟回只归原不可变 command，单调操作序号阻止旧发送响应覆盖后续查询的新回执；不同 epoch 的旧阅读不直接显示。没有自动轮询、模型调用或后台重新发送。
- 任务状态、助手解释、历史编号声明及本次实际原候选读时状态分别呈现。只有实际 observed 候选可按已匹配任务回执的 native project 与原候选地址导航；prepared 原意图不冒充可决定候选。导航复用原完整差异／人工决定 owner，模型摘要及模型返回编号不用于生成候选地址。
- 三视图内固定镜头任务 composer 后续接入下节的已读评论明确交接；提及本身不会自动创建或发送任务，也未启用默认 worker／真实生产配置。页面外观沿原纸色／橄榄绿／赭色工作台，未运行页面或视觉验收。
- 两面只读源码审阅发现并修复迟回覆盖新回执、原查询未绑定完整本地命令两处接缝；复读未发现新的确定问题。未运行测试、验证、类型检查、lint、构建、CI、脚本、API／worker、浏览器、SQL／迁移、模型／费用请求或 Git／提交推送，编译与运行未知。

## 已读评论的明确 @Agent 交接补充（源码）

- 逐行讨论在实际已读的评论页，为含独立 `@Agent` 提及的评论提供明确交接按钮。交接固定该评论完整正文／作者／时间、原锚点及 thread revision；须对应同 project／thread／revision 的已读 comments 页内唯一成员，不将分页外未读记录当成模型上下文。评论回复／状态操作与任务发送保持独立。
- App 按现身份／项目／client／generation 将交接送到常驻分镜工作台。只打开三视图中的交接卡，不覆盖已有任务稿或原请求；用户需明确选择原台词关联的 1–8 镜，再用这条评论创建本地任务稿。没有自动选择替代镜头、自动读取来源、自动写评论或自动发起任务。
- 起草时将完整正式投影与原 line ID／version、beat／scene／episode／package／speaker／kind、UTF-16 引文及代理对边界、rendition 可见性、所选镜头 pin／scene／beat 逐项对应。评论来源 changed／deleted 或旧 line pin 不匹配时不重锚，用户需明确处理原来源；其他身份／项目的交接不会混入当前范围。
- 共享 `workbench-agent-comment` 将其定义为 `untrusted_context_copy`，它不是评论成员关系、当前正文、作者身份或权限的服务器证明。原发起命令新增无默认值的 optional comment，连同完整原命令写入原 durable input；stored workflow 实际将完整副本传入模型 untrustedSource。模型看到的角色、工具、grant、预算、作者与采用规则仍来自原宿主，评论不能扩大镜头范围。
- 带评论的本地稿／原请求使用 local-v2；无评论的 local-v1 读写保持原形状。v2 导入导出保留完整副本，编辑任务说明不改原评论；固定前仍核整份 command 64KiB 和整文件 128KiB。文件恢复不读取、重锚或证明服务器评论仍处于原状态。客户端／回执的完整原命令 SHA 也覆盖 comment，恢复时不能混入同键不同评论。
- 本节交付已读评论到固定镜头任务的明确交接源码，不提供评论出现即运行、历史评论自动移锚或任意跨对象 Agent 权限。默认 worker／真实生产配置与实际调用证据仍待后续。

## 候选作者与任务出处消费补充（源码）

- 共享 IR 独立 `workbench-agent-provenance` 契约承载原 taskId／agentRunKey／grantDigest／previewDigest／工具操作摘要。旧 workbench／shared summary 和 detail 增加无默认值的可选 authorKind／workbenchAgent；工作台来源须同时对应 managed、manual 存储类别、实际 agent_run 作者和同一 authorKey。原生 detail 使用 safeExtend 保留 summary 绑定，原服务器 producer 引用同一来源 schema，未重写旧记录。
- 实际原生详情从完整原意图取作者与出处；共享来源在打开详情时再用原 readBundle 的完整 record／actor 核对，目录 hints 不替代实际源证明。目录缺少旧 hint 时可由真实详情补充，已有 hint 与完整原意图矛盾则拒绝，不据目录元数据扩大读权、采用能力或对象范围。
- 两套目录按已选候选 ID 经原项目 intent-reader pool 读取不可变作者／任务标量，最多 200 个 ID，核业务 scope、native target、候选成员、唯一性和原作者。查询不取完整 request、场次正文或 prompt；共享目录的成员／总数／状态／双版本／游标仍来自原单 SQL，未修改独立 view-only catalog 角色或视图，也未添加 SQL／迁移／GRANT。后补的元数据只提供原不可变任务 hint，实际状态没有用后续查询换版。
- 缺少新可选 reader 的旧宿主仍保留原目录；legacy manual 只称“编辑候选”，不将缺失作者类别解释为人类。正式详情从实际原意图仍能给出 Agent 来源，原受信生产装配使用实际 ProjectApplication／PostgresProjectIntents 时提供该 reader。
- 版本页的目录、比较选项和详情统一用实际作者／任务来源命名，工作台 Agent 提议显示独立 ChangePreview 来源区：原任务、Agent 执行、原作者、基线、原候选状态与完整出处。改动正文继续沿既有同双版本／selector／SHA 的完整前后值读取，不渲染模型摘要为正式差异。
- 人工决定区明确区分 Agent 提议作者与用户的采用／拒绝决定，仍复用原冻结 requestId／双版本／完整范围及历史回执；本补充不发起任务、自动决定、撤销或外部执行。未增加另一套候选 API 或采用路径。
- 领域／来源证明、页面／类型、数据库／有界读取三面只读源码审阅未发现确定问题；既有 adopter/snapshots intent pool 的 SELECT 权限覆盖所需列，没有给 catalog 角色新增 base-table 读取。未执行任何运行检查、实际查询、类型检查、测试、CI 或 Git，实际部署、页面和运行结果未知。

## 关联镜头子集起草补充（2026-11-30）

三视图选择的节拍／台词可关联多于 8 镜，任务区新增每页 20 项的精确镜头子集选择。1–8 镜时沿用三视图当前明确选择；超过 8 镜不截取前八镜，必须勾选至多 8 镜，也可明确清空或使用当前全部选择。子集绑定原 scope、完整 projection 引用与有序 offered pins，来源或选择变化后不把旧子集套到新来源。显示镜号仅作标签，正文按确切 ID／version 读取。

起草时再次核当前 live source 与本次呈现是同一份、全部选中 pin 属于当前明确选择，再走原完整本地任务稿捕获。评论交接逐项核本次子集与原台词／场次／节拍，不因父集合超过 8 镜而不可选，也不把评论扩大成跨镜授权。任务稿或原请求已存在时，不改原固定范围；原 local-v1／v2、command、grant、预算与查询恢复协议不变，没有新增任务、worker 或执行请求。

领域／文件与 TypeScript／React 两面只读源码审阅未发现确定可操作问题；覆盖子集绑定、逐 pin 成员、评论来源、起草时 live source 和后续固定范围。未执行任何运行检查或实际任务调用，运行未知。

## 尚未接入

1. 原 initiating session／预登记 agent_run 映射、真实模型／预算配置的生产装配。已读 `@Agent` 评论明确交接、原任务发起／查询 HTTP、客户端及实际 worker 注册工厂已有源码，尚未挂进默认 worker 启动和真实部署。
2. 真实评论／任务到候选审阅页面的运行证据。三视图固定镜头任务稿、未知原命令保留／文件恢复、原查询和实际候选导航已有源码，尚未运行验收。
3. 条件补偿的真实提交／采用证据。UndoPreview 页面、稳定原请求交接／文件恢复、原历史／当前字段／锁规划、作者稿、专用候选准备／原回执和采用事务条件重读已有[条件补偿源码](workbench-compensation-phase2.md)；拆并等无逆向证明时明确人工修复，尚未实际提交／采用补偿候选或真正撤销内容。
4. 用户授权后的真实宿主／持久化／页面验收与追踪证据。T2.13 / VCA-009 尚未完成，认证及安全专项继续后补。

## 本批证据范围

领域／意图／原生作者和运行时／工具／类型两面只读源码审阅，修复实际方法名、制作档位工具契约和落库前最终回执余量后复读未发现确定问题。未运行测试、验证、类型检查、lint、构建、CI、脚本、API／worker、浏览器、SQL／迁移、模型／费用请求或 Git／提交推送。编译与运行结果未知。
