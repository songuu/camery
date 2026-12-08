# video-canvas 借鉴能力实施增补

日期：2026-11-16。版本：1.0。状态：**方案已纳入，子任务待逐项前置证据激活；本轮不实施、不新增运行依赖。**

来源：[固定版本调研](../research/2026-11-16-video-canvas-review.md)。上位：[产品方案](../product/solution_v2.md)、[实施计划](implementation_plan_v2.md)。本文件是 VCA-001–011 的依赖、接口与验收语义所有者；任务回填原 T/LIN 条目的对应部分，不能据此把上位任务整体记为完成。

## 1. 采用范围与交付责任

本增补吸收导入预检、表格/画布联动、明确生成提交、候选/过期提示、草稿恢复、Agent 有界撤销和任务恢复交互。代码由 Camery 维护，复用 IR、版本、权限、durable、预算和模型模式能力。

| 能力 | 原任务 | 增补子任务 | 复用/不重复交付 |
|---|---|---|---|
| 导入预检、范围选择与阶段导航 | T1.1、T1.10 | VCA-001/003 | 复用当前 ingest 解析/游标、来源 API 和工作台，不重做上传 |
| 可信项目/身份映射与候选应用 | T0.10、T1.9、T2.8/T2.12 | VCA-002 | 与 LIN-006 的 P-APP 为同一共享交付；一个负责人、一次工时、一份证据 |
| 工作台查询、服务端草稿与布局 | T2.8、T2.12 | VCA-004 | 只存 UI 草稿/布局，不复制正式 IR、版本主表或任务账本 |
| 镜头表/分镜板及生成草稿 | T2.8、T2.12、T3.6 | VCA-005/006 | 视图共享 Shot.id；prepare/submit 复用 LIN-007/008/010 |
| 候选采用、来源变更影响 | T1.9、T2.1/2.2/2.5、T3.11 | VCA-007 | 复用版本域；锚点实体由 T2.1 交付，不在这里另建 |
| 保存/恢复/冲突与 Agent 差异/撤销 | T2.12、T2.13 | VCA-008/009 | 复用当前身份世代、已有 Agent/版本核心；新增工作台工具装配 |
| 生成观察与恢复操作 | T3.7；LIN-010/016 | VCA-010 | LIN-010 交付 API/事件，VCA-010 交付通用工作台消费；同一 UI 不重复排期 |
| 分切片联调与证据 | 各上位任务 | VCA-011 | 每个切片独立验收，不成为前述生产者任务的依赖 |

本轮不引入 video-canvas 服务、其 API/数据库、Go/River、Pi/SQLite、第三方画布库、idb、Three.js 或新的供应商运行时。现有 React/Query/Zustand/Zod 和浏览器原生能力足以实现本增补；表格/分镜板首版使用 React 与 SVG/DOM。3D 预演、营销模板、video-canvas 工作区 adapter 仅保留第 9 节的评估门。

## 2. Design Authority（shadow）

<!-- design-authority:start -->

设计 revision 1（2026-11-16）。本区块为 VCA 验收语句唯一语义所有者；任务、验证记录只引用 AC-VCA-*，不得另写一套同名成功条件。修改契约时显式升 revision，并检查受影响任务与消费者；本文不引入 Harness、外部验收 provider 或新的运行时 gate。

- **问题与价值：**用户能从导入走到编辑、生成、候选采用，在页面刷新、并发编辑、Agent 修改或外部故障后理解当前状态并安全继续。
- **选择：**扩展既有应用与 UI；使用一个 IR/版本事实源和一个生成执行所有者。参考项目的交互及测试场景转成自有契约，避免整体移植其后端和状态模型。
- **备选取舍：**整库 fork 会增加第二套任务/权限/计费；直接连参考平台会增加未经验证的外部依赖；浏览器持久化全部正文改变当前来源隐私边界。首版采用现有 PostgreSQL 的作者范围工作台草稿，浏览器正文仅内存，IndexedDB 仅可选布局元数据。
- **组件/消费者：**ingest 产出预检；受信 projects 应用连接 access 与 versioning；workbench 提供有界投影、草稿、差异；web 与 Agent 都消费相同对象/候选契约；integrations 继续唯一负责外部 prepare/submit/observe；正式采用仍经版本域。
- **状态与错误：**草稿保存、候选提交、人工采用、生成执行分开；冲突阻止覆盖，未发送与结果未知分开，归档与生成分开。权限变化和身份切换清除可见旧状态；无法确认的执行不进入自动重提。
- **Acceptance Criteria：**
  - **AC-VCA-01：**WHEN 对已导入来源执行预检或改变选定范围，THE SYSTEM SHALL 绑定真实 document/revision/digest、返回有界且可定位的问题和下一步条件，不修改原文、读取游标或正式 IR，不启动模型；过期来源与非法范围必须拒绝。
  - **AC-VCA-02：**WHEN 通过工作台或 Agent 读取对象、保存草稿、提交候选或采用，THE SYSTEM SHALL 逐次核实真实身份/项目权限及可信标识映射；跨项目、撤销身份、只读者写入与自报 actor 均被拒绝，采用必须绑定人类身份及当前锁/版本。
  - **AC-VCA-03：**WHEN 在镜头表/分镜板修改、排序或选择对象，THE SYSTEM SHALL 使用同一稳定对象身份和版本引用，维持 Shot/Segment/ShotTake 多对多关系、精确取用时间与锁约束；布局和显示镜号不改变业务身份，来源边不成为生成输入。
  - **AC-VCA-04：**WHEN 创建或编辑生成草稿、切换模型、缺失输入或能力不匹配，THE SYSTEM SHALL 只产生草稿/预检，明确显示需修正项；不得自动上传、入队、占用预算或提交外部执行，也不得静默改时长、删参考或切模式。
  - **AC-VCA-05：**WHEN 用户明确确认生成，THE SYSTEM SHALL 用冻结准备单和原幂等身份提交，重新核实项目权限、来源版本、模式/输入摘要、预算及所需批准；过期或变化时要求重新准备，响应丢失时恢复同次请求，不生成第二份任务。
  - **AC-VCA-06：**WHEN 浏览候选、选择采用或来源/引用版本变化，THE SYSTEM SHALL 区分待归档/失败/可审阅/已采用，只有合法就绪版本可进入采用；展示直接和共享引用的影响与过期原因，保留手工改稿，重编译只产生显式候选而不覆盖旧稿或在途请求。
  - **AC-VCA-07：**WHEN 保存、刷新恢复、切换身份/项目、多页面并发或存储不可用，THE SYSTEM SHALL 按作者与项目隔离草稿，以 CAS/同键摘要保证保存一致性，恢复前重新授权并比较基线；正文/凭据不进入浏览器持久缓存，冲突/离线未保存/配额错误可见，旧身份迟到结果不可显示。
  - **AC-VCA-08：**WHEN Agent 提议编辑或用户请求撤销，THE SYSTEM SHALL 展示可定位差异并只提交候选；撤销已采用内容形成有条件的补偿候选，保留用户后改和锁冲突，不回滚已发生的生成、费用、素材归档或外部同步。
  - **AC-VCA-09：**WHEN 任务事件乱序/重复/断流、远端结果未知、取消或归档失败，THE SYSTEM SHALL 以授权快照校准状态并显示执行、取消、费用和产物的独立维度；仅开放服务端允许的动作，未知先对账、归档独立续做、迟到结果进入原候选且不自动采用。
  - **AC-VCA-10：**WHEN 发布或回退一个工作台切片，THE SYSTEM SHALL 通过该切片的契约/权限/持久化与真实浏览器验收，保留旧来源接口兼容性、历史迁移和在途生成的可解释性；未具备实际证据的切片保持关闭，且不因本增补新增运行依赖。

<!-- design-authority:end -->

## 3. 前置能力门与事实基线

“已有源码”与“已验收上线”分开。启动时记录本次 commit、dirty 文件范围、实际路径、接口版本与证据；当前正在改动的来源工作台不按旧测试数字直接判 READY。

**最新就绪快照（2026-11-16 17:32）：**见[前置状态核对与下一步顺序](video-canvas-readiness-2026-11-16.md)。后续两轮整仓检查均通过；来源HTTP/UI、PG和容器HTTP已有验证，仍待真实浏览器闭环及输入/镜像绑定交接。17:18模式失败保留为历史，不再列为当前阻塞。001可先行不冲突部分，002/003排在001之后，其余按快照缺口推进；11项均未完成。下表定义能力与生产者，不是统一READY声明，AC及任务范围不因此次状态核对改变。

| 门 | 2026-11-16 已知事实/缺口 | 满足门的具体产物 | 生产者与负责人 | 消费者 |
|---|---|---|---|---|
| G-CORE | IR/versioning/durable/access/model-modes 核心已有验收；见阶段 0 进展 | 本次基线相关包检查、PG 版本域/CAS/权限证据可复现 | T0.3/5/6/7/9/10 模块维护者；VCA-001 登记 | 002/004 起的真实装配 |
| G-SOURCE | ingest 核心已验收；SourcePage 有 revision/digest、有限 excerpt/units；HTTP/UI 正在接入 | T1.1 的已鉴权读取、完整导入收据、主体隔离、当前镜像 UI 验收；source digest 与 UTF-16 locator 契约固定 | T1.1 当前负责人；003 补结构化预检 | 003 真实 UI；纯预检 fixture 不受此阻塞 |
| G-PROJECT | 库可 submit/adopt/reject；工作台正式应用 API 尚未交付；access 与 versioning 标识格式不同 | 第 4.2 节项目/actor 映射、授权读/候选/采用端口，真实 PG 及拒绝路径通过；素材读端口可先明确返回 notReady，不要求实际文件已归档 | **VCA-002 与 LIN-006 共享应用部分**，业务后端主责 | 004/006/007/009；不等待整个 T1.9 或 G-ASSET |
| G-WORKBENCH | 当前 web 是来源工作台，非完整分镜 shell | 项目/身份上下文、对象查询、表格/分镜板入口、错误/扩展点及最低编辑链 | **VCA-004/005**，工作台前后端主责；同时满足 LIN 的 P-UI 最小门 | 006/008/010 与 LIN-010/016；不要求候选/生成页全部完成 |
| G-ASSET | IR 有 ready/planned/missing 与版本引用；生产探测/归档链未整体验收 | 项目内 ready 素材版本、实测参数/摘要、授权读取、来源与候选关联端口 | LIN-005/009 或 T3.10 的同一素材负责人；002 暴露读端口 | 006/007 真实媒体；fixture 可先做 |
| G-MODE | 既有模式注册/编译与真实 Comfy 单图证据；更多输入/模式仍待验 | 固定 modePin/digest、能力/槽位/参数校验、允许使用的输入版本 | T0.7/T3.6、LIN-007 模式负责人 | 006；不等待全部供应商 |
| G-GENERATION | durable/预算核心已有；生产 prepare/submit/事件投影待接 | 本地接入契约的生成编排/API、操作对账、归档状态、能力化动作和事件快照 | LIN-004/007/008/009 与 **LIN-010 后端/API 子项**，生成后端主责 | 006 的提交联调、010；不依赖 VCA-010 UI 完成 |
| G-AGENT | Agent 核心及固定章节宿主已验收；工作台工具未装配 | 受信工具注册、候选写入权限/上下文、固定工作台角色调用与追踪 | **VCA-009** 消费 T0.9 核心并交付工具装配 | 009 真实交互；不等完整制片多角色系统 |

事实来源：[阶段 0](phase0-progress.md)、[阶段 1](phase1-progress.md)、[真实 Comfy](../validation/comfy-zimage-live-2026-11-16.md)。已有 Comfy 出图证据不能替代 LIN-007 输入、LIN-009 归档或 BeefTV 实机回流。缺少 BeefTV 环境不阻塞本增补的来源/编辑/候选切片。

不存在“等待完整 T2.12/T3.7 后再实现其子任务”的门。002 生产 G-PROJECT；004/005 生产 G-WORKBENCH；009 生产 G-AGENT。生成 API 与 UI 分开交付，以免 LIN-010→P-UI→VCA-006→LIN-010 循环。

## 4. 实现契约与文件边界

本节类型、路由和表是待实现约定。已有同等端口时绑定实际路径并保留这里的语义，不重复建包。公共 DTO 只承载 UI/应用投影，不把 UI 草稿塞入 StoryboardPackage，也不改变现有 IR schema 版本。

### 4.1 Before / after 与消费者

| 对象 | 当前 | 本增补 after | 生产者/消费者与一致性检查 |
|---|---|---|---|
| 来源预检 | SourcePage.warnings 为字符串；上传有大小/编码/摘要检查 | 新 SourcePreflightV1，旧 SourcePage 严格 schema 保持不变 | ingest 纯函数/服务端→来源 UI；同一 digest/range fixture，旧 DTO 回归 |
| 工作台对象 | IR/versioning 纯域与 PG；无工作台 HTTP | WorkbenchSnapshotV1/CandidateSummaryV1，分页绑定同一 snapshotRevision | projects/workbench→表格、分镜板、差异、Agent；同一对象 fixture 和分页一致性 |
| 未采用编辑 | 版本候选存在；缺 UI 草稿保存契约 | 作者范围 WorkbenchDraftV1，独立 draftRevision/baseRevisions | web→workbench PG→候选应用；同键同摘要回执、CAS/并发恢复 |
| 生成草稿 | 模式编译及 LIN prepare/submit 已有设计 | GenerationDraftV1 仅编辑态；确认后消费原准备单接口 | web/workbench→model-modes/integrations；草稿无副作用断言、冻结摘要对照 |
| 依赖与手改 | 部分 IR 引用已版本化，锚点完整实体待 T2.1 | DerivationBasisV1 + staleReasons/overrides 投影 | 版本/素材/模式→候选/预检/UI；修改引用版本后影响集合准确 |
| 运行状态 | LIN 领域状态/取消/费用/归档维度 | 安全 WorkbenchTaskViewV1，只投影和动作能力 | LIN-010→web/Agent；断流快照、乱序重放、动作拒绝保持一致 |

DTO 默认落在现有 `packages/ir/src/workbench.ts`，通过显式 `@camery/ir/workbench` 子路径导出；只依赖既有 IR/Zod 纯类型，不引入 Node、数据库、React 或服务端凭据。来源 DTO 仍放 `packages/ingest/src/contracts.ts`，采用独立 schema/导出。server 与 web 必须消费同一 schema，禁止复制接口声明。

### 4.2 身份、对象查询与候选应用

- API 前缀 `P=/api/v1/projects/:projectId`，tenant/actor 来自受信会话；project 参数只供授权选择，不能证明身份。沿 `RequireAccess` 与最新项目权限逐次检查。
- `projects/application.ts` 统一解析 `(authTenantId, authProjectId)` 到版本域要求的二元 ULID key，并把真实人类/Agent 映射为合法 Principal。源 documentId、显示镜号和认证 slug 不能直接当 IR ID；禁止散落 `slug→新 ULID` 临时转换。映射由受信项目注册维护并唯一持久化；无映射返回 `PROJECT_BINDING_MISSING`，不自动创建空项目。
- 共享应用端口为 `readSnapshot(scope, expectedRevision?)`、`readObjectHistory(objectRef)`、`previewChange(change)`、`submitCandidate(change, requestIdentity)`、`adoptCandidate(changeId, scope, expectedRevision)`、`rejectCandidate(changeId, reason)`、`readReadyAsset(ref)`。其中 preview 不落库；submit/adopt/reject 沿现有版本域 store，不能直接写 adopted JSON。
- `readReadyAsset` 在 002 只交付授权、版本验证及明确的 notReady/不可用拒绝分支；真实探测、文件和媒体句柄由 LIN-005/009 后续实现后绑定。G-PROJECT 的验收不依赖 G-ASSET；LIN-009 可以依赖002，不形成媒体与共享应用互等。
- `GET P/workbench` 输入 renditionId、scene/episode 范围、cursor；输出 contractVersion=1、snapshotRevision、nextCursor、bounded rows/relations、权限能力和锁信息。每页最多 200 对象，cursor 绑定范围/身份/快照；基线变化返回 `SNAPSHOT_STALE`，客户端重新取一致快照而不拼接不同版本。
- 行与分镜板以 `Shot.id` 关联；`display_no` 仅显示，排序用 order_key。Segment/ShotTake 沿既有多对多与 RevisionRef，精确 in/out 沿 timeline 契约；编辑 planned duration 不把有理数取用四舍五入为 0.1 秒。画面字段映射 visual_purpose/start_state/action/end_state；对白引用 DialogueLine，不在镜头行存第二份正文。
- 画布节点为 `{kind, objectRef}`，布局单独保存。边的语义固定为 provenance、generation_input、shot_take、continuity；只有通过模式校验的 generation_input 才构成输入。没有完整对象类型时不以 UI node 伪造 IR 实体。

浏览器路由只包装上述共享端口，不形成第二个版本系统。下表除 GET 和纯 preview 外均使用 Idempotency-Key；服务端先按作用域查同键回执，再做当前 CAS，避免已经成功的重放被旧 revision 误判失败。身份和权限仍逐请求核查，不因有回执绕过撤销。

| 路由 | 输入/回执 | 权限/并发 |
|---|---|---|
| `GET P/workbench/candidates`、`GET .../candidates/:id` | scope/cursor；列表最多50项；详情含 changeSetId/status/base/差异/影响/锁、snapshotRevision 与 writeVersion | project:read；列表cursor绑定作用域，详情不返回其他项目正文 |
| `POST P/workbench/changes/preview` | 严格 ChangeSet 与 expectedSnapshotRevision；返回差异/issues/conflicts，不写版本库 | candidate:write；用当前已授权快照核查 base |
| `POST P/workbench/candidates` | 固定 ChangeSet、expectedSnapshotRevision；candidateId/状态回执 | candidate:write；委托 submitCandidate，Idempotency-Key 与 changeSetId 均绑定摘要 |
| `POST .../candidates/:id/adopt` | scope、expectedSnapshotRevision、expectedWriteVersion；采用记录/新revision | candidate:review 与真实人类；当前权限/锁/base复核，Agent不可代填actor |
| `POST .../candidates/:id/reject` | expectedWriteVersion、reasonCode；拒绝回执 | candidate:review；CAS并保留历史 |
| `POST .../candidates/:id/compensation-preview` | expectedSnapshotRevision；返回可补偿项ID、逆操作摘要、冲突/不可逆原因、planDigest，不落草稿 | candidate:write；原变更须已采用，服务端从历史和当前值计算 |
| `POST .../candidates/:id/compensation-drafts` | expectedSnapshotRevision、planDigest、显式选择的可补偿项ID；返回新作者draftId、差异、冲突 | candidate:write；重算核对预览，变化则409要求重新预览；不能上传自报after值作为证据 |
| `GET/PUT/DELETE P/workbench/layouts/:layoutId` | rendition/scope与有限布局；PUT/DELETE含expectedLayoutRevision，返回新revision或删除回执 | project:read且仅本人布局；不授权业务字段修改，409保留本地布局供选择 |

补偿 draft 保存 `origin={kind:compensation,originalChangeId}` 和服务端逆向条件；后续 preview/submit-candidate 再读原变更与当前值重验条件。普通字段编辑不能伪造或修改补偿来源；无法安全补偿的部分只能另建明确人工修复候选。

### 4.3 来源预检与阶段导航

`POST P/sources/:documentId/preflight` 是有界只读计算：输入 expectedRevision/sourceDigest 与排序、不重叠的 ordinalRanges（最多 128 段）；服务端解析已存来源，不接受客户端自报原文替换。输出 SourcePreflightV1 含相同 sourceRef、selectedRanges、counts、issues、nextActions；预览至多 200 单元/20,000 字符，不能为导航回传全文。

Issue 为 `{code,severity:block|warn,locator:{kind:document|unit|range,ordinal?,start?,end?,offsetUnit:utf16},messageKey}`；无法精确定位的旧 warning 只能标 document，不编造行号。DOCX 的 locator 指提取正文并保留 originalDigest；不把 ZIP 字节位置当文本偏移。未识别内容保留为问题/候选，不静默丢弃。

`nextActions` 每项提供 actionId、enabled、reasonCodes、sourceRevision/digest 和选定范围。预检不推进读取游标、不触发 StoryBible 或模型；进入下一阶段只是携带冻结范围导航到对应模块。该模块（例如 T1.2）未具备授权应用入口时返回明确 unavailable，不能用空壳按钮冒充完成。

### 4.4 草稿保存、布局与恢复

**持久化边界：**当前 T1.1 原始来源/凭据仍只在浏览器内存。工作台结构化编辑和手改提示词可保存到已有 PostgreSQL 的作者范围草稿；不把整份小说、上传文件、媒体字节、凭据、签名 URL 或供应商密钥存到草稿。布局可经用户明确开启后使用原生 IndexedDB；默认关闭本地布局记忆。

`WorkbenchDraftV1={draftId,kind:content|generation,ownerScope,contextRef,draftRevision,baseSnapshotRevision,baseRevisions,bodyDigest,body,createdAt,updatedAt,archivedAt,supersedesDraftId?}`。ownerScope 由服务端填，archivedAt为可空时间；contextRef 固定 rendition 与项目/集/场范围，可附 focusObjectId，保存时核实其项目归属；body 是严格 schema 的差异/生成草稿，最大 500 操作、512 KiB；每次保存最多一个 draft，不接受任意 JSON path 或脚本。draftRevision 为十进制 bigint 字符串；IR 对象版本仍用原安全整数。服务端草稿不是候选，更不是正式采用。

路由：`GET/PUT/DELETE P/workbench/drafts/:id`；PUT 带 expectedDraftRevision 与 Idempotency-Key，创建只允许 expectedDraftRevision=null；相同键/摘要返回原回执，异摘要或旧 CAS 返回 409。`POST .../:id/preview` 比较冻结 base 与当前 head；`POST .../:id/submit-candidate` 重新校验 draftRevision/bodyDigest、权限、锁、base 和完整 IR，得到 candidateId。它不自动采用。候选提交用一次创建并保存的 changeSetId；响应丢失查回执，不重复新建候选。

**刷新后的发现入口：**`GET P/workbench/drafts?kind=&contextRef=&includeArchived=&cursor=`只列当前作者已授权项目的草稿摘要，不返回正文；每页50项，按不可变 createdAt/draftId 倒序，cursor绑定作者/项目/过滤条件和首次查询最高ID。摘要含draftId/context/schema/draftRevision/base/updatedAt/archivedAt及candidate/generation关联。普通列表默认不含归档；页面重载后的“恢复草稿/生成请求”列表必须includeArchived=true，按当前上下文查询并标识归档项，用户选择后再GET详情；不依赖浏览器记住draftId，也不默默打开别的作者草稿。新建/删除后刷新列表，用户可继续分页查看旧草稿。

**删除与执行历史：**有任何generation_link的草稿拒绝硬删除，返回409/DRAFT_HAS_EXECUTION_HISTORY。UI可明确选择归档：`POST P/workbench/drafts/:id/archive`携带expectedDraftRevision与Idempotency-Key，仅本人且candidate:write可操作，设置archivedAt并返回新revision；不删除正文/关联，不取消生成，不清除提交身份。归档草稿仍可读取及恢复已有link；新编辑须另建草稿。无link的草稿才允许DELETE，检查和删除在同事务中，generation_link到draft使用RESTRICT，回执不随草稿级联删除；并发prepare与删除只能有一方成功，不能留下不可发现的执行。

**回执发现入口：**`GET P/workbench/request-receipts?operation=:enum&key=:key`仅接受固定路由语义枚举，按当前主体/项目查原安全回执。已确认返回200及原revision/对象ID；尚无可确认回执返回202/unresolved，不将未查到解释为失败或未写入。客户端保留原 key/bodyDigest，后续仅对原幂等操作继续查询或重放；写入口在CAS前匹配回执。PUT/DELETE/submit-candidate均需candidate:write，GET/preview还需本人草稿与项目读权；preview不产生模型调用。不能拿另一个项目或作者的key读取结果。

草稿 PG 表（拟 `camery_workbench.drafts`）键含 auth tenant/project/author/draftId，保存固定版本域映射、base、body/digest、CAS、candidate 关联；`request_receipts` 键含相同作用域+路由语义+幂等键。`layouts` 仅存作者范围的 objectRef→有限坐标/缩放/折叠，最多 2,000 节点，与业务 ChangeSet 分开。事务内保存草稿与回执；不与外部调用持有长事务。installer 显式执行新增迁移，运行账户无 DDL；workbench repository只写自身草稿/布局schema，正式版本DML只经受信projects应用和既有versioning store执行，不承诺另一个尚未设计的数据库代理角色。无自动 TTL 删除用户草稿，用户显式丢弃按上述删除/归档规则处理，不删除来源/候选/素材。

客户端内容编辑 1 秒防抖、最长 5 秒提交一次，单 draft 串行保存；在途发生新编辑需下一次 CAS 保存，不用迟到回执覆盖本地更改。离线继续仅留内存并显示“未保存，刷新会丢失”；页面离开提醒是尽力措施，不承诺浏览器强关后恢复未发送正文。重载恢复仅恢复最后确认服务端版本，重新登录/授权后才能读取。

布局 IndexedDB key 含 origin、authTenantId、userId、projectId、schemaVersion；只含 object ID/布局，不含正文和授权。读取前必须确认当前登录和项目读权；登出、撤销或切换身份清空旧内存和旧主体布局，项目切换清可见状态并重新鉴权。BroadcastChannel 仅广播清退事件，不发送 token/内容；不支持时通过 storage 事件只广播随机世代标记。页面重新可见先复核身份，后台未收信页面不得凭缓存重新显示内容。配额/禁用/旧 schema 时降级内存布局并明确提示，不能阻塞服务端草稿保存。

恢复时 base 过期返回可定位三方差异；旧草稿保留，用户显式选择后生成新 draft/base 与新候选。不同标签页改同一 draft 的 409 不自动 last-write-wins。草稿 schema 高于客户端支持版本时保留服务端数据、禁止覆盖并要求更新；迁移为新副本，不静默改写旧稿。

### 4.5 生成、候选与衍生物

GenerationDraftV1 包含目标对象版本、期望模式 pin、参数、输入槽位引用、DerivationBasisV1、手改覆盖字段；不能包含任意 workflow 执行体或外部 URL。DerivationBasisV1 记录编译器/模式摘要、读取的 source/object/asset 版本与输入摘要；手改记录 editedFields 和产生时的 basis，不以“已手改”关闭 stale 检查。

创建节点、填参数、切模式仅校验草稿。能力不匹配列出建议；时长最近支持值、缺失参考图或新模式必须由用户明确接受后形成新草稿，不能悄悄适配。原稿/手稿都保留；按源重新编译只返回新候选供比较。首版未交付的 AnchorVersion 实体由 T2.1 提供，UI 只能读取实际可用引用并报告缺口。

生成链沿[本地接入契约](local-integration-contracts.md)第 5 节编排及第 6 节 API：用户打开确认页后调用已规划的 generations/prepare，得到不可变 preparationId/requestDigest/估算/有效期；prepare 不执行模型或占用预算。确认页展示来源版本、参考槽位、模型、时长/种子和估算。确认后调用原 submit，不能同时提交覆盖 prompt/seed 的自由参数。submit 重新核查摘要、过期、来源权限、ready 素材、mode/配置可用性、预算和需要的批准；不通过则返回明确业务原因并重新准备。

prepare 之前需要的参考上传仍走 LIN-005 的独立输入授权/校验/采用路径，必须是用户明确上传动作；草稿创建不得偷偷上传。所选素材仍在候选或未 ready 时不可作为正式生成输入。HTTP 重试沿原 preparationId/Idempotency-Key 恢复；不同 key 不能重复消费同一准备单，参数变化只能新准备。

**跨刷新关联（VCA-006 与 LIN-010 后端共享交付）：**`camery_workbench.generation_links` 只保存作者范围UI意图及LIN身份引用：linkId、draftId/draftRevision/bodyDigest、不可变准备输入、prepareKey、submitKey、preparationId/requestDigest、首次确认的submit参数/confirmedAt、generationId/operationId。它不保存远端状态、不分配预算、不驱动重试；执行事实仍来自 integrations，草稿摘要列表可发现这些 link。草稿后续修改不改旧 link，请求参数变化建立新link/准备单；未知的旧提交必须先恢复，不能借新link重复生成。

数据库唯一约束为 `(authTenant,authProject,author,draftId,draftRevision)`；创建link与分配prepareKey/submitKey在同一事务中，竞争请求返回已存在的同摘要link，异摘要拒绝。一个草稿修订只产生一个准备意图；过期重新准备或同参数再生成必须由用户显式创建新的草稿修订，先确认旧意图未提交、已明确结束或已按LIN规则处理，不以刷新、超时或新key产生新意图。

| 工作台路由 | 持久与恢复顺序 |
|---|---|
| `POST P/workbench/drafts/:id/generation-prepare` | 输入expectedDraftRevision/bodyDigest；先保存固定linkId、不可变输入和prepareKey/submitKey，再用prepareKey调用原LIN prepare；返回linkId与准备单。重复入口先恢复原link，不分配第二套身份 |
| `GET P/workbench/generation-links/:linkId` | 重新鉴权本人/项目后查询原LIN请求回执、preparation或generation，补全缺失关联并返回安全投影；尚无法确认时202/unresolved。GET不重发submit、不当作未执行 |
| `POST .../generation-links/:linkId/submit` | 输入expectedRequestDigest和所需approvalId；用户明确点击后，先固化本次确认参数再以持久submitKey调用原LIN submit；返回原generation/operation。再次调用只恢复同一请求，不允许用额外prompt/seed覆盖 |

三个路由均校验真实项目权限；POST要求task:run且用户确认语义有效，批准消费仍由LIN决定。服务端通过LIN-010新增的受信 `lookupRequestReceipt(scope, routeKind, key, digest)` 只读端口查现有request_receipts/preparations/generation_jobs，不建立另一套执行账本或无鉴权查询入口。prepare/submit成功后工作台关联落库失败时，读取原LIN回执补齐；确认不存在可用回执也不推断远端没执行，继续查询或由用户继续**同一幂等请求**。刷新只需草稿列表→linkId即可恢复；清空浏览器后不得生成新submitKey。需要更换批准/输入时，必须先确认原请求处于允许结束/重新准备的状态，再按LIN规则建立新意图。

候选详情从应用端口读取生成关联、素材验证状态、base revisions、差异、锁和影响对象。存在 asset 不等于可采用；检查 ready/合法取用/来源与当前权限。共享素材换版计算所有直接依赖，锚点/派生视图的完整依赖由 T2.1 维护，工作台只显示同一结果，不能再写第二套失效图。

采用仍调用版本域应用入口；局部选择先构造独立 ChangeSet 并完整校验，不绕过引用/锁约束直接改部分 JSON。来源变化标 staleReasons，保持旧候选、手改稿和已经冻结的生成请求；迟到产物归原尝试，不能因为页面当前选中对象相同就覆盖采用项。

### 4.6 Agent 差异、撤销与任务动作

工作台 Agent 只能通过受信工具 `readWorkbench/previewChange/submitCandidate/inspectCandidate` 和生成草稿建议操作；默认不具有 adopt 或直接 submitGeneration 权限。作用域、对象白名单、锁和副作用等级由现有 registry/host 校验。批量操作引用稳定 ID，不以显示镜号或坐标定位正式对象。

未提交本地编辑可在本地操作栈撤销；布局撤销只影响布局。已采用内容的撤销由 `previewCompensation(originalChangeId)` 构造补偿候选：仅对当前仍等于原变更后值且版本/锁允许的字段生成逆操作；有后改字段列为冲突，不能静默覆盖或忽略。用户显式选择可补偿部分后重新预览；采用再次核查当前 base。split/merge/remove 若不能证明引用闭合和逆操作有效，返回 `UNDO_REQUIRES_MANUAL_REPAIR`，不执行全图快照回滚。任务/费用/外部素材及同步不参与逆操作。

任务卡消费 LIN-010 的业务状态、cancelState、costState、artifactState、aggregateVersion/cursor 与 allowedActions。断流先 GET 授权快照再补事件；重复/旧版本事件不倒退状态，cursor 过期刷新，不把“无新事件”显示为失败。动作使用 expectedVersion 与服务端复核：reconcile 查询原执行、resume 只唤醒被允许闸门、retry 必须走新准备单；UI 不能自己造 permit、决定退款或声明未发送。归档失败只显示相应归档续做入口，不借“重试”再次生成。

### 4.7 错误与恢复契约

HTTP 错误统一 `{code,requestId,operation,targetRef?,reasonCodes?,retryDisposition}`，不得回传原文、凭据、原始供应商错误栈或本机路径。已有错误码通过显式映射复用；下列 code 为新工作台契约，集成 code 保持本地接入契约定义。

| 类别/code | HTTP/处理 | 允许的后续 |
|---|---|---|
| 身份失效/权限拒绝 | 401/403；清可见状态，停止保存/订阅 | 重新认证和重新授权后读取 |
| PROJECT_BINDING_MISSING | 409；不自动注册假项目 | 项目管理员修复受信映射 |
| SOURCE_STALE / SNAPSHOT_STALE / DRAFT_CONFLICT / CANDIDATE_CONFLICT | 409；保留当前编辑和问题定位 | 拉基线、显式合并、新草稿/候选 |
| FIELD_LOCKED / INPUT_NOT_READY / MODE_INCOMPATIBLE | 409/422 | 解锁授权或修正/采用输入后重新预览 |
| DRAFT_SCHEMA_UNSUPPORTED / INPUT_LIMIT | 422/413 | 更新客户端或缩小范围；不截断后声称保存 |
| DRAFT_HAS_EXECUTION_HISTORY | 409 | 查看原生成关联或明确归档；不硬删除、不重新生成 |
| IDEMPOTENCY_CONFLICT | 409 | 查看已存在操作；真实新意图新 ID，不绕过重发 |
| UNDO_REQUIRES_MANUAL_REPAIR | 409 | 显式人工修复候选 |
| 保存网络未知 | 无确认回执，保持 saving/unsaved | 查询相同草稿/幂等回执后恢复原请求 |
| 生成结果未知/取消未确认 | 沿集成状态，不包装成普通失败 | 查询原操作/人工对账，不原样重提 |

## 5. 依赖顺序与可执行任务

实现按切片推进，测试先于对应实现。未实际执行的步骤不填写完成。所有新文件路径为责任落点；同等文件已由前置任务交付时修改该文件并记录映射，不再建立平行实现。

```mermaid
flowchart LR
  A[VCA-001 契约] --> B[VCA-002 共享应用]
  A --> C[VCA-003 来源预检]
  B --> D[VCA-004 查询与草稿]
  D --> E[VCA-005 表格与分镜板]
  E --> F[VCA-006 生成确认]
  D --> G[VCA-007 候选与过期]
  E --> H[VCA-008 保存恢复]
  G --> I[VCA-009 Agent与撤销]
  H --> I
  F --> J[VCA-010 任务观察]
```

图外依赖见任务卡；VCA-011 对完成切片分别收证，不是图中生产者的前置。无自动并行标记：进入实现时只对已满足依赖、风险≤L2且文件集合不相交的任务标 [P]，共享 DTO、app 装配、迁移及锁文件必须串行。

| ID | 主交付/负责人 | 开发前置；真实装配门 | 风险/复杂度 | AC（数字对应 AC-VCA- 前缀） |
|---|---|---|---|---|
| VCA-001 | 版本化契约、fixture 与基线；架构/契约维护者 | 无；记录 G-CORE，不改依赖版本 | L1/中 | 01–10 |
| VCA-002 | 共享项目/候选应用；业务后端 | 001、G-CORE；与 LIN-006 共同交付 G-PROJECT | L4/大（身份映射/授权） | 02、06、08 |
| VCA-003 | 来源预检导航；ingest/来源 UI | 001；真实装配需 G-SOURCE，不依赖 004 | L2/中 | 01、02、10 |
| VCA-004 | 工作台投影、草稿/布局存储；工作台后端 | 001、002；生产 G-WORKBENCH 后端部分 | L3/大 | 02、03、07 |
| VCA-005 | 表格/分镜板同对象编辑；工作台前端 | 004；生产 G-WORKBENCH UI 最小部分 | L2/大 | 02、03、10 |
| VCA-006 | 生成草稿与确认；制作前后端 | 005、G-MODE；真实 prepare/submit 需 G-ASSET/G-GENERATION | L3/中 | 04、05、06 |
| VCA-007 | 候选比较、采用、过期；版本/选片前后端 | 004、002；真实媒体需 G-ASSET；完整锚点影响需 T2.1 | L3/大 | 02、06 |
| VCA-008 | 保存协调、恢复与布局记忆；工作台前端 | 004、005；不依赖生成链 | L2/中 | 07 |
| VCA-009 | Agent 差异和补偿候选；Agent/版本负责人 | 005、007、008、G-CORE 的 Agent 核心；自交付 G-AGENT | L4/大（工具权限子项；纯差异L2/补偿L3） | 02、08 |
| VCA-010 | 任务事件/恢复界面；制作前端 | 006、G-GENERATION；与 LIN-010 UI 共用责任 | L2/中 | 05、09 |
| VCA-011 | 切片联调/发布证据；各切片负责人 | 仅依赖本次选中切片及其门；不等全部 VCA 完成 | L3/中 | 10及所选切片 AC |

### VCA-001 契约与基线

- **文件：**`packages/ir/src/workbench.ts`、IR 的 package exports/测试；`packages/ingest/src/contracts.ts` 的新增独立预检 schema；`docs/validation/workbench-adoption/baseline.md`（实施新增）。只在需要导出时修改 manifest，不新增第三方依赖。
- **执行：**按第 4 节冻结 V1 DTO/错误、建立 consumer fixture；核对现有 IR 字段而非照搬调研的 Node/Segment 类型；确认相关旧 API/schema 兼容。
- **先失败测试/证据：**非法版本/额外字段/slug 冒充 IR ID、跨范围分页、来源边当输入、服务端/浏览器 DTO 不一致；保存 DTO fixture、包依赖闭包检查和契约版本记录。覆盖 AC-VCA-01–10 的结构部分，不能代替行为验收。

### VCA-002 共享项目/版本应用（与 LIN-006 合并交付）

- **文件：**`packages/server/src/projects/{application,controller,identity-map,migrate}.ts`（按 LIN-006 落点）、`projects/migrations/0001-identity-bindings.sql` 与对应测试；`packages/server/src/app.ts`/feature 接线；`packages/versioning/src/node/` 仅在端口确需扩展时最小修改。若共享前置已有映射迁移则复用其版本，不创建第二套绑定表。
- **执行：**接好第 4.2 节读/预览/候选/采用/拒绝/素材查询端口、身份映射及权限错误。不存在统一 project 表时使用实际映射表和受信校验，不制造悬空 FK。相同候选/幂等摘要恢复原回执；不同内容冲突。API 与安装者权限分开。
- **先失败测试/证据：**真实 PG 下跨 tenant/project 的二元 key、同名 slug、reader 写入、人类/Agent 冒认、权限撤销、并发采用和锁变化、同 ID 异内容；写入回执丢失后恢复。输出共享 P-APP/G-PROJECT 证据；AC-VCA-02/06/08。已由 LIN-006 实现者只补不足测试，不再估完整一份。

### VCA-003 来源预检与范围导航

- **文件：**`packages/ingest/src/preflight.ts` 及单测；`packages/server/src/source-preflight.ts`、来源路由接线及 HTTP 测试；扩展 `packages/web/src/{api,ImportWorkbench,view-types}.ts(x)`，新增来源预检组件与测试。
- **执行：**复用当前 prepareSourceFile/解析/来源读取；按 4.3 返回结构化问题与范围，保持旧 SourcePage；导航接收方由实际能力清单决定可用状态。
- **先失败测试/证据：**CRLF/代理对/DOCX locator、旧 warning 无位置、非连续范围、过期 digest/revision、重复查看不推进游标、未识别内容保留；HTTP 拒绝权限变化，UI 不出现未完成阶段的假可用动作。AC-VCA-01/02/10；证据 `preflight.md`。T1.1 原有格式/幂等核心测试只做必要回归。

### VCA-004 查询投影、服务端草稿与布局持久化

- **文件：**`packages/server/src/workbench/{application,projection,store,migrate,controller}.ts`、`migrations/0001-workbench.sql`、PG/HTTP 测试；`packages/server/src/app.ts` 的显式 feature 接线；必要的 installer/runtime-role 检查。
- **执行：**交付 4.2/4.4 的有界投影与作者草稿、布局和幂等回执；服务端只保存受 schema 限制的差异，正式候选交给 002。feature 默认关闭；迁移可独立于 UI 安装，启用写入必须满足 G-PROJECT。
- **先失败测试/证据：**跨页 head 变更、同 draft 并发CAS、同键异body、事务中断/重启重读、清空浏览器后按上下文发现草稿、作者隔离列表/分页、回执暂不可见后恢复原保存、超限/未知 schema、安装/运行角色混用；确认草稿repository不写正式版本。空库/升级库迁移与旧迁移 checksum 检查；AC-VCA-02/03/07，证据 `workbench-store.md`。

### VCA-005 同身份镜头表/分镜板

- **文件：**`packages/web/src/workbench/{Workbench,ShotTable,StoryboardBoard,selection,projection,editing}.ts(x)`、`App.tsx` 与 api 接线；必要 timeline/versioning 纯 helper 的既有位置。
- **执行：**同一查询投影渲染表格与分镜板，选中/编辑/排序统一指向对象引用；布局单独写入，正式字段进 draft；接线只需要 004 的基础端口，候选详情、生成页与 Agent 可以随后挂载。
- **先失败测试/证据：**改显示镜号不换 ID、镜头拆并后引用一致、共享素材段不复制生成状态、锁定对白拒改、来源边不成为输入、精确区间往返；真实浏览器完成项目切换/两视图编辑/草稿预览。AC-VCA-02/03/10；完成此项登记 P-UI/G-WORKBENCH 最小门，不等 006/007/010。

### VCA-006 生成草稿、能力检查和显式确认

- **文件：**`packages/web/src/workbench/generation/{draft,validation,PreparePanel,ConfirmPanel}.ts(x)`；`packages/server/src/workbench/{generation-draft,generation-links}.ts`、`workbench/migrations/0002-generation-links.sql`；复用 `packages/server/src/integrations/` 的原 prepare/submit与LIN-010回执查询；模式校验测试放既有 model-modes。迁移按实际已发布版本递增，不改0001历史。
- **执行：**先完成无副作用草稿与能力提示，再接 G-ASSET/G-GENERATION；严格区分编辑、明确上传、prepare、submit。手改/模式变化走新草稿和确认，不能修改已冻结准备单。
- **先失败测试/证据：**编辑/切模式调用计数证明 upload/submit/allocate/enqueue 均为 0；不支持时长/参考槽位不会静默变形；prepare 后来源/模式/权限/预算变化；并发prepare同修订仅一个link/身份，双击、不同key同准备单、link先持久后崩溃、LIN已接受但关联写入失败、submit响应丢失后清空浏览器并从草稿列表恢复，均只关联原任务且不生成新提交身份。AC-VCA-04/05/06；`generation-confirmation.md`。与 LIN-008/010 的同场景证据互引，不重复实现执行器。

### VCA-007 候选、采用与过期影响

- **文件：**`packages/server/src/workbench/{candidates,derivation}.ts`；`packages/web/src/workbench/candidates/{CandidateCompare,AdoptionPreview,StaleReasons}.tsx`；读取现有 versioning/素材/锚点端口。
- **执行：**展示尝试/素材/采用的不同状态，保留原稿、手稿与编译候选，计算依赖变化；实际采用委托 002。AssetReference 只 ID 的旧字段必须经服务端解析到实际版本证据，无法证明则标待确认，不虚构版本。
- **先失败测试/证据：**未ready或failed候选、共享素材两镜头影响、锚点版本变化、手改后源变化、旧结果迟到、局部采用造成悬空引用、预览后锁/权限变化；AC-VCA-02/06，`candidate-adoption.md`。在完整 T2.1 前只交付现有实际对象类型，不把 AnchorVersion 预留引用当完整锚点系统。

### VCA-008 保存协调、恢复与冲突

- **文件：**`packages/web/src/workbench/{save-coordinator,draft-recovery,layout-cache,session-boundary,ConflictPanel}.ts(x)`；复用 `session.ts` 世代机制，仅在增加工作台清退 hook 时修改。
- **执行：**单 draft 串行CAS；实现 4.4 的服务器草稿恢复、显式合并、opt-in 原生 IndexedDB 布局及跨页面清退。禁止将 token、SourcePage 正文、prompt 或ChangeSet body写入本地持久存储。
- **关联生命周期回归：**有生成关联的草稿拒绝硬删；归档后清空浏览器，恢复列表仍找到原link/提交；并发删除与prepare、归档后重复submit均不得生成第二份执行或丢失回执。
- **先失败测试/证据：**保存中继续编辑、响应丢失、409、离线刷新告知、两标签同稿、旧身份迟到、撤销读权、布局配额/禁用/旧schema、回前台复核身份；原生浏览器检查持久缓存内容。AC-VCA-07；`draft-recovery.md`，不以 fake IndexedDB 单测代替真实浏览器检查。

### VCA-009 Agent 差异与补偿候选

- **文件：**`packages/server/src/workbench/{agent-tools,compensation}.ts`；`packages/agents/src/` 既有 registry/host 的固定工具装配；`packages/web/src/workbench/agent/{ChangePreview,UndoPreview}.tsx`；versioning 补偿纯函数与测试按现有目录放置。
- **执行：**最小工作台角色使用白名单工具，定义工具输入输出/trace；Agent 从授权投影读取并提候选；用户采用继续走002。落实4.6的不同撤销语义，不依赖完整多角色生产编排上线。
- **先失败测试/证据：**来源提示注入、越权对象、锁字段、重放同一工具请求、Agent伪造人类、撤销后已有用户后改、split/merge引用不闭合、生成费用计数不随撤销改变；实际宿主调用受控工具一次并记录差异/采用链。AC-VCA-02/08；`agent-editing.md`。

### VCA-010 任务观察与恢复动作

- **文件：**`packages/web/src/workbench/tasks/{TaskCard,TaskDetails,RecoveryActions,event-reducer}.ts(x)`；复用/细化 LIN-010 安全投影，不另建事件账本；API 错误解析统一扩展 `api.ts`。
- **执行：**接4.6/4.7的独立状态维度、快照重同步和能力化动作；对账/预算等待/归档失败提供上下文，不用一个“重试”覆盖所有原因。
- **先失败测试/证据：**事件乱序重复、过期cursor、切项目迟到、submit_unknown、cancel requested却仍运行、归档失败续做、不支持取消、重复点击恢复、权限撤销、供应商敏感错误脱敏；检查状态不倒退、未知不触发第二次submit。AC-VCA-05/09；`task-recovery.md`，可共享 LIN-010/016 故障证据。

### VCA-011 分切片联调与交付记录

- **文件：**`docs/validation/workbench-adoption/` 各证据文件、必要现有 test/CI 脚本/fixtures；不为验收另建运行服务。浏览器采用项目已有自动化工具或可复现人工步骤，不把新增测试框架运行包作为暗含前置。
- **执行：**按第6节切片收集基线、调用次数、状态/差异、测试结果、浏览器记录和未决项；补齐对应原任务的部分证据，不能越级标完成。
- **先失败测试/证据：**功能关闭/旧接口兼容、升级与回退后草稿/在途执行可读、凭据/源码/节点依赖未新增；AC-VCA-10及所选切片引用。未真实出图或未实际浏览器测试的切片保持未验收。

## 6. 切片验收与验证矩阵

统一夹具：两个租户/项目、两个人类身份及一个受限 Agent；原创来源含 CRLF/代理对/未识别段；编辑夹具含两场六镜、一个被两镜共享的素材段、锁定对白、两种素材版本及缺失输入。身份 fixture 同时包含合法认证 slug 与不同版本域 ULID，覆盖错误映射不能偶然通过。

| 可独立交付切片 | 必要任务/门 | 最窄反馈→集成→真实交互 | 完成引用 |
|---|---|---|---|
| S1 来源预检 | 001/003，G-SOURCE | ingest locator/范围单测→认证HTTP→浏览器导入/问题/选择/不可用下一步 | AC-VCA-01、AC-VCA-02、AC-VCA-10；仍不代表 StoryBible 完成 |
| S2 对象编辑与恢复 | 001/002/004/005/008，G-CORE/G-PROJECT | DTO/投影/状态单测→PG并发/权限→两视图编辑/刷新/两标签冲突 | AC-VCA-02、AC-VCA-03、AC-VCA-07、AC-VCA-10；不依赖任何真实供应商 |
| S3 候选与 Agent | S2 + 007/009，所选对象的 G-ASSET/G-AGENT | 依赖影响/补偿单测→候选/采用/锁PG→手改过期/Agent提议/撤销冲突 | AC-VCA-02、AC-VCA-06、AC-VCA-08、AC-VCA-10 |
| S4 生成确认与恢复 | S2 + 006/007/010、candidateReview，G-MODE/G-ASSET/G-GENERATION；不依赖009 | 假供应商故障计数→真实预算/对账→已验 Comfy模式一次真实出图/归档/候选/人工采用 | AC-VCA-04、AC-VCA-05、AC-VCA-06、AC-VCA-09、AC-VCA-10；真实运行需当前任务明确授权 |

VCA-011 是逐切片证据工作，不要求四个切片同时上线。每次只跑改动范围的单测/类型/lint，再跑受影响 PG/HTTP/browser；依包现有覆盖率门槛，不降低现有 95% 要求，不以重复单测数量充当真实接口覆盖。共享契约或应用装配修改后做对应旧 ingest/server/IR/versioning 回归；无需每次重跑无关媒体或所有供应商。

故障试验必须分别计数 prepare、budget allocation、external submit、observe、archive、candidate submit、adopt；页面显示正确不足以证明没有重复副作用。S4 的真实生成验证与 LIN 证据可共用一次运行，记录各自 AC 覆盖，不再为凑任务数重新出图。

## 7. 迁移、开关与回退

- 新 UI/接口使用服务器 capability 开关：sourcePreflight、workbenchEditing、candidateReview、workbenchAgent、generationWorkbench；默认为关闭，每项只在其所需门与切片证据齐全后开启。开关只决定可用性，不代替 RBAC。
- 新增 DTO 子路径兼容旧 IR/来源 schema；新路由不要求旧客户端接收额外 SourcePage 字段。发布顺序为显式安装追加迁移/最小权限→关闭功能的 API→兼容客户端→测试项目逐切片开启。
- 草稿迁移只向前，未知高版本拒绝写入；回退应用时保留新增表和旧草稿副本，不改写已发布迁移。草稿写入回退关闭后可保留兼容只读端点供用户恢复，不删除用户编辑。
- 关闭生成工作台仅停止新发起，LIN worker/回执/对账继续服务在途任务。不能因回退 UI 自动退款、取消上游或删任务；凭据/批准过期仍按原外部执行契约处理。
- 关闭 Agent 工具停止新候选，保留历史候选/采用/补偿证据；回退前验证旧 API 与原来源工作台正常。任何更改第三方依赖或数据库所有者权限均不在本增补授权范围，需要单独设计审查。

## 8. 启动清单与排期规则

1. 选择 S1/S2/S3/S4 的一个可交付切片，锁定当前代码与任务负责人；读取阶段进展，保留其他 dirty 修改，不根据本计划日期猜测当前状态。
2. 在 baseline 记录 G-* 的版本、真实测试与生产者；未满足门只阻止相应真实装配/启用，契约与明确模拟实现可先做，但不能标门 READY。
3. 按任务卡先写能暴露边界的测试，绑定所有文件责任；共用项目应用、素材、模式、生成/API/UI各只交付一次。与 LIN-006/010 重叠项统一 PR/工时，不叠加完整任务估算。
4. 如实际前置实现路径变化，先更新绑定路径及契约差异；行为变化须升 Design Authority revision并检查受影响 AC/消费者，不能静默把冲突或未知执行降级为自动覆盖/重试。
5. 完成切片证据后回填上位 T/LIN 的对应部分，再逐项目开启。当前计划采用复杂度分档，不给未经实施评估的额外人日总数；既有任务已包含的实现按剩余缺口估算。

## 9. 后续评估门（不在 VCA 必选范围）

| 方向 | 前置/生产者 | 评估产物与进入条件 | 当前处理 |
|---|---|---|---|
| 3D短镜头预演 | T2.7 俯视站位图、T2.14首帧与T3.2预览已形成可用闭环；导演/媒体负责人 | 真实浏览器编码/取消、镜头参数与来源/输入映射、依赖/许可/资源成本验证；明确新增运行依赖的单独决策 | 保留后续增强，不把Three.js/VideoEncoder或3D编辑器加入当前门 |
| 营销行业模板 | 核心短剧流程可用且有明确用户场景；产品/方法负责人 | 商品事实/证明来源/约束与创意分离的自写方法包及质量验证，独立范围/排期 | 暂不新增业务模块 |
| video-canvas 工作区 adapter | 用户明确要求接入；集成负责人 | 固定版本 API/授权/资产/导出/幂等/revision/差异回流实机证据；沿 WorkspaceAdapter另立任务，仍不共享事实源 | 仅候选，不纳入部署和运行依赖 |

完成本计划的设计不等于上述评估通过。所有目前尚不存在的服务、DTO、迁移、UI 和测试均须按 VCA 任务实现并取证。
