# VCA 前置状态核对与下一步顺序

核对时点：**2026-11-16 17:32:50（Asia/Shanghai）**。依据：[VCA 实施计划](video-canvas-adoption-plan.md)、当前代码、阶段记录及本机已有验证日志。HEAD：`09b1771e2ee40a0838a9a3825771b7efc88ee8a8`。工作区有 T1.1 来源 HTTP/UI、部署和测试的在途修改；HEAD 不代表这些未提交输入的完整身份。本快照不追认截止后仍在运行的检查。

本轮只读核对并更新计划文档，没有启动开发、测试、构建、生成、容器、安装或迁移。下文“通过”均指已存在的证据；未找到证据不等于断定工作从未执行，也不能据此填为通过。

## 1. 当前结论

- **VCA-001 具备先行条件**：可以先做不冲突的契约、fixture 与基线部分。来源 DTO 等在途文件须等 T1.1 检查点交接；本次不实际开始。
- **VCA-002、003 是 001 后的首批任务**：002 走共享项目/候选应用支线，003 走来源预检支线。003 的纯计算与真实 UI 装配分别判断。
- **VCA-004–010 均还有明确的内部前置未交付**；VCA-011 可以安排验收准备，但没有任何 S1–S4 切片已满足正式验收条件。
- **11 项均未完成**。已有方案文本不是 VCA-001 的 DTO/fixture/基线交付；已有来源页面不是制作工作台，已有预算/版本库不是生成/采用应用接口。
- **后续两轮整仓检查均通过**，来源 PG、容器 API/worker 也已有通过记录。17:18 的 model-modes 失败保留为历史，不再列为当前阻塞；真实浏览器闭环及测试输入/镜像绑定的交接仍待闭合。

状态含义：**可先行**仅指任务指定部分现在具备开始条件；**待内部前置**指依赖的 VCA/LIN 交付尚缺；**待证据闭合**指实现或历史测试已存在，但当前消费范围尚未确认；这些都不等于功能已启用。

## 2. 本轮新增发现与证据范围

### 2.1 来源应用已有实现，进展表尚未完全反映

[来源 HTTP](../../packages/server/src/ingest.ts)、[来源工作台](../../packages/web/src/ImportWorkbench.tsx)、[来源 DTO](../../packages/ingest/src/contracts.ts)和运行角色检查已存在；[server README](../../packages/server/README.md)、[web README](../../packages/web/README.md)已说明接线。`phase1-progress.md` 的首批核心记录不能再被解释为“完全没有 HTTP/UI 代码”。

截止时点已找到来源 PG/独立 LOGIN、容器 API（来源开启/关闭、导入/读取/断点、重启恢复）和 worker 的通过记录。`phase1-progress.md` 仍停在16:08，落后于这些日志；不能继续将 PG/容器 HTTP 联调列为“未验证”。

仍未找到实际浏览器闭环记录。容器测试的小日志也没有打印镜像 tag/digest 与完整执行输入，不能仅凭相近时间断言它们绑定17:17构建的精确镜像。由 T1.1 负责人补齐证据索引、输入身份和文件交接；已有结果先补链接，仅对确实未覆盖或输入变化的部分补验。

### 2.2 后续两轮整仓通过，保留历史失败及证据边界

| 运行 | 本轮读到的结果 | 不能外推的范围 |
|---|---|---|
| 17:09 `camery-phase1-source-ui-check-20261116.log` | ingest 247、web 72 项通过；server 当时因构建测试清理目录 EBUSY 失败 | 不能算整仓通过，也不能代替后续输入的验收 |
| 17:18 `camery-phase1-source-ui-check-final-20261116.log` | 11 包类型检查成功，其中10项缓存、server实际执行；coverage完成 timeline118、durable67、access26、versioning165、agents324、server74、methods192 | IR/ingest/web 本轮只有启动记录，没有完成汇总；后续 methods/agents eval 阶段未到达 |
| 同一次17:18检查 | model-modes **222通过、1失败**；`websocket.test.ts` 的 socket释放用例报 `CONCURRENCY_LIMIT`，根检查退出1 | 失败原因未调查，不认定为偶发；也不据此宣布版本/权限等已通过模块失效 |
| 17:17 `camery-phase1-source-ui-image-final-20261116.log` | 新来源镜像构建成功，含前端静态资源和API/worker bundle | 构建成功不能替代来源开启/关闭容器验收、浏览器验收或匹配输入的远端CI |
| 17:29 `check-final2`、17:30 `check-final3` | **两轮各自完整通过**：11包类型检查（各5项缓存）；11包coverage实际重跑、每轮1873项测试通过；methods 6项与agents 10项eval匹配基线 | 不是把分散运行拼成全绿；不能替代真实浏览器或尚未实现的VCA/LIN验收 |
| 17:30 `ingest-pg-final` | 13文件、259项通过，包含独立运行角色集成测试 | 证明当前来源PG/角色测试已执行；测试输入身份仍需交接记录固定 |
| 17:31 `server-pg-final` | 17文件、85项通过 | 不外推为未来projects/workbench/generation应用已验收 |
| 17:28 `private-api-final`、17:29 `private-worker-final` | API 2项、worker 1项通过；API覆盖来源开/关、最小权限LOGIN、TXT/DOCX导入/读取/断点、重启恢复、静态HTML/JS和401/403 | 容器HTTP联调已验证；静态资源检查不能替代真实浏览器；精确镜像与命令绑定待落盘 |

表中简写的完整文件名见下表。17:18 socket释放失败已有后续两轮完整通过证据，不再是当前阻塞；原因未调查，不定性为偶发。17:32新增但当时仍为空的 `ingest-pg-final2` 不计入本快照。

日志位于本机 `%TEMP%`，未复制正文到仓库。用于重读时辨认具体证据的 SHA-256：

| 日志文件 | SHA-256 |
|---|---|
| `camery-phase1-source-ui-check-20261116.log` | `4eba98d568a6aca5af7714db9e93141a19b492d4b9a3eb2e6ae566d238e3ddbc` |
| `camery-phase1-source-ui-check-final-20261116.log` | `153680e84497d1a1b98cf6c1748c59f25c540f058038580f07cca9a2e83b689e` |
| `camery-phase1-source-ui-image-final-20261116.log` | `c3e970facbb266cc7a2ad36791efa3216830a7f9c2349d5fe13dc2fa0dc317c2` |
| `camery-phase1-source-ui-check-final2-20261116.log` | `7ad3b43e79ccfb4c216ebcddff7b54e82bca4e9760b8d297bd60d3bc58245b64` |
| `camery-phase1-source-ui-check-final3-20261116.log` | `78ca1499d1be0b0f73e7860bd1d11ba877dbc0c478815e42ff868766fe27cd45` |
| `camery-phase1-source-ui-ingest-pg-final-20261116.log` | `dcdfa8dcfff91c28e3717aad67d480d68100d6be5b5f402086e24ba75e4333ff` |
| `camery-phase1-source-ui-server-pg-final-20261116.log` | `79b260820c86cd27bdb46ff3685de0f2227afbc4b3f331ea415d1af12298ff69` |
| `camery-phase1-source-ui-private-api-final-20261116.log` | `f8f37942304f05b26d4d014c13977b27273ae70832bc1ec211209520ce50d2e1` |
| `camery-phase1-source-ui-private-worker-final-20261116.log` | `3c2408c99a30286e34a261c1bff43966646b0a46e09ece1d4e4494e637d39c35` |

新镜像标签为 `camery-api:phase1-sources-20261116`；构建日志 manifest 为 `sha256:a67282d85d9b409bb037bb7b371f2303f9f2a4cf9e67025521399280e3ebb5cf`，config 为 `sha256:2230027876e1fc7d56d09d4c64a60855aa9b59781b97fcd85188d15d8210304e`。没有把它与上午阶段0镜像混用，也未在本轮启动该镜像。

### 2.3 核心与 Comfy 证据可复用，但仍有产品接线缺口

- IR、timeline、versioning、durable、access、agents、model-modes 核心源码当前与阶段0提交一致；锁文件、应用与工具环境有在途变更，因此仍需按实际消费范围绑定当前验证证据。
- [阶段0库与宿主验收](phase0-progress.md)、[版本PG接口](../../packages/versioning/POSTGRES.md)证明核心基础；它们没有交付项目/候选 HTTP、工作台工具或生产生成宿主。
- [Comfy 单图验收](../validation/comfy-zimage-live-2026-11-16.md)的 manifest 本轮只读核对：11个产物文件与9份关键源码摘要均一致。该历史单图证据仍可用；不证明当前服务在线，也不包含生产归档/正式采用。WebSocket回归以本节后续两轮检查为证据，不由单图结果代替。
- 该次 Comfy 记录明确没有发布新的全局 ModelMode。UI 可消费的真实模式注册、pin/digest、参考输入槽位与适配仍需 LIN-007 交付，不能将一个 workflow 样例当成生产模式已发布。

## 3. 八个前置能力门

| 门 | 当前状态 | 已具备 | 剩余交付/证据及负责人 |
|---|---|---|---|
| G-CORE | **基础可复用，后续两轮整仓通过** | 核心库、历史PG/故障验收；当前11包coverage与eval已有两轮完整通过记录 | VCA-001登记本次包/输入/测试范围，当前负责人固定dirty输入身份。002只消费IR/版本/权限相关基线，不等待全部供应商；各切片按实际消费范围判断 |
| G-SOURCE | **代码、PG、容器HTTP已验证，浏览器/交接待闭合** | 导入核心、来源HTTP/UI、分页/摘要/UTF-16定位；镜像构建、PG/独立LOGIN、容器开/关/恢复均有记录 | T1.1负责人补真实浏览器闭环、精确镜像/输入绑定和文件交接。001后003可先做纯预检；preflight接口与范围UI是003自身工作，不反向列为前置 |
| G-PROJECT | **未交付** | access/版本store可复用 | VCA-002/LIN-006共享应用部分交付可信项目/actor映射、读对象/候选/采用/拒绝与权限/CAS。`server/src/projects`尚不存在；不等待G-ASSET |
| G-WORKBENCH | **未交付** | React来源shell与身份/项目机制 | VCA-004/005交付查询/草稿/布局后端及同对象表格/分镜板；`server/src/workbench`、`web/src/workbench`尚不存在。它是LIN P-UI生产者，不等待生成UI |
| G-ASSET | **生产应用未交付** | IR素材状态/版本引用；单次实测有下载解码 | LIN-005/009或T3.10同一素材负责人交付授权存储、staging/流传输、探测/哈希/原子发布、ready读取和候选链。单次文件验收不能替代服务 |
| G-MODE | **核心验证通过，生产模式未发布** | 注册/编译/能力校验/Comfy连接器与有效单图证据；后续两轮各223项模式测试通过 | LIN-007发布实际模式pin/digest和能力投影、输入上传/槽位与结果声明。首个图像模式即可，不等全部图像/视频供应商；原17:18失败不再作为当前前置 |
| G-GENERATION | **未交付** | durable、预算、固定章节worker核心 | LIN-004/006/007/008/009和010后端交付生成账本、授权/预算编排、prepare/submit、对账、归档、快照/事件与回执查询。章节worker不是生成宿主 |
| G-AGENT | **核心已有，工作台装配未交付** | registry、工具权限框架、dispatch host与章节回放 | VCA-009消费核心，自交付工作台受信工具、候选上下文、补偿预览/撤销与追踪；不等待完整制片多角色系统 |

“未交付”依据当前应用装配及文件/符号检查：[app.ts](../../packages/server/src/app.ts)只有AccessModule与可选IngestModule；当前未发现 `packages/storage`、`packages/integrations`、`packages/local-bridge`、`packages/production` 或 `services/media-py`。若其他负责人随后交付同等职责模块，按实际接口复用，不以路径名称不同为由再建一套。

## 4. 十一项任务的就绪清单

编号沿用原计划；此表只报告就绪状态，不改变 AC 或默认启用条件。

| 任务 | 当前能否开始 | 开始前还缺什么 | 本任务尚需交付/真实验收另需什么 |
|---|---|---|---|
| **VCA-001 契约/基线** | **可先行：非冲突部分** | 无技术性上游任务；涉及ingest契约/manifest时等T1.1交接 | 实际`ir/src/workbench.ts`、子路径export、SourcePreflightV1、fixture/消费者校验、baseline均未交付。绑定最新通过记录并保留历史失败，不将文档规格计为完成 |
| **VCA-002 共享应用** | **下一批，当前等001** | 001冻结契约；绑定IR/versioning/access相关基线；接线文件交接 | 可信双ID映射、真实授权与候选应用、PG/CAS/L4权限证据。素材端口可先notReady，不能等待G-ASSET |
| **VCA-003 来源预检** | **下一批，当前等001** | 001来源契约与在途文件交接；纯计算基础已具备 | 结构化issues、范围/nextActions、只读preflight与UI由本任务交付；真实装配/启用另需G-SOURCE证据闭合 |
| **VCA-004 查询/草稿** | **待内部前置** | 001/002，G-PROJECT | 工作台投影、作者草稿/布局/回执、迁移与PG/HTTP测试；不等待任何供应商 |
| **VCA-005 表格/分镜板** | **待内部前置** | 004查询、草稿和最小应用接口 | 同ID选择/编辑、引用/锁、最小路由扩展点；完成后生产G-WORKBENCH/P-UI，不等006/007/010 |
| **VCA-006 生成草稿/确认** | **待工作台与模式条件** | 005、G-MODE；不能把单图样例当真实模式已注册 | 可先实现无副作用草稿/能力提示；真实prepare/submit、持久link恢复另需G-ASSET/G-GENERATION与LIN-010受信回执接口 |
| **VCA-007 候选/过期** | **待内部前置** | 002/004 | 可先做实际已有对象的候选/差异；真实素材采用另需G-ASSET，完整锚点失效另需T2.1。候选UI/手改/过期自身不作为开工前置 |
| **VCA-008 保存/恢复** | **待内部前置** | 004/005 | 保存协调、作者草稿发现、并发冲突、布局记忆与跨页清退；不依赖生成链，涉及generation_link的回归随006补齐 |
| **VCA-009 Agent/撤销** | **待内部前置** | 005/007/008及相关Agent核心证据 | 自交付G-AGENT：工作台工具/角色装配、补偿与界面、L4工具权限检查；不等完整制片系统 |
| **VCA-010 观察/恢复动作** | **待生成前置** | 006、G-GENERATION及LIN-010后端/API子项 | 状态/取消/费用/产物分维度、游标与快照、授权动作；不把LIN-010完整UI验收作为前置 |
| **VCA-011 切片验收** | **只能安排证据准备** | 尚无S1/S2/S3/S4可正式验收 | 每个切片具备任务和门后独立收证；不是所有任务共同等待的总门，也不等待BeefTV全接通 |

当前确实不存在的 VCA 交付还包括 `docs/validation/workbench-adoption`、`@camery/ir/workbench` export、工作台工具和补偿入口。[IR exports](../../packages/ir/package.json)、[版本store](../../packages/versioning/src/node/store.ts)、[固定章节worker](../../packages/server/src/chapter-worker.ts)区分了已有基础和待实施工作。

## 5. 下一步执行顺序

以下为排队顺序，不是本轮执行命令。轮次表示建议优先级；硬依赖仍以任务契约为准，不用排队顺序新增等待条件。

### 第0轮：收齐当前检查点，同时允许001不冲突部分先行

| 动作 | 主责 | 完成信号 | 解锁范围 |
|---|---|---|---|
| 最新通过记录与输入身份落盘 | 当前T1.1检查负责人，相关核心维护者确认消费范围 | 记录final2/final3及PG/容器证据、dirty文件/命令/镜像绑定；保留17:18历史失败，已有通过范围不重复重跑 | 固定整仓验证状态；各切片仍按实际消费范围判断，不新增S1/S2统一硬依赖 |
| T1.1浏览器验收与文件交接 | 现有来源负责人 | 补齐真实浏览器闭环；已通过的PG/低权限/容器HTTP先补证据链接，仅补未覆盖项；列明可接手文件 | G-SOURCE与VCA-003真实装配；释放共享文件 |
| VCA-001非冲突契约/fixture/基线 | 契约负责人 | 同一V1 DTO与消费者fixture，绑定当前验证范围；来源契约在交接后合并并验证兼容 | VCA-002/003；不需等整个阶段0完成 |

### 第1轮：001完成后分两条应用支线

1. **来源支线：VCA-003 → VCA-011/S1。** 已有解析器和来源UI直接扩展；G-SOURCE不足时先做纯预检，完整真实流程取证后再启用。
2. **工作台基础：VCA-002 → VCA-004 → VCA-005 → VCA-008 → VCA-011/S2。** 先接授权版本应用，再做投影/草稿与两视图，最后完成恢复/冲突。该支线不等待真实Comfy或BeefTV。

两支只是逻辑独立，不自动标 `[P]`：002的权限工作为L4；003/002/004可能共改`app.ts`、schema与manifest，须串行交接或在明确不重叠文件内推进。

### 第2轮：候选与 Agent

VCA-007 的硬前置只有002/004及其消费范围，可以在004后开始，不必等整个S2。建议先完成S2交互基础，再接 **007 → 009 → VCA-011/S3**；009仍须005/007/008。

先选择已真实支持的对象范围；真实素材采用待G-ASSET，完整锚点失效待T2.1。文本/分镜候选或受控fixture通过不能代表全部媒体/锚点范围已验收。媒体缺口不应阻止与其无关的版本/补偿纯域工作。

### 第3轮：生成支线按LIN能力推进，接回006/010

1. **LIN-001契约/测试骨架 → LIN-002现有证据登记与差异核对。** 复用单图产物和manifest，不为证明已做过的事情再次生成。
2. **LIN-004接入账本、LIN-005素材服务、LIN-007模式/适配。** 按各自依赖领取；共享项目应用由VCA-002/LIN-006共享部分只交付一次。模式支线复用已通过的核心回归，补真实模式发布与输入适配。
3. **LIN-006连接管理部分**接好004；随后 **LIN-008生成编排**。
4. **LIN-009归档候选**接005/006/008；**LIN-010后端/API/事件/回执查询**在006/008后可先做，产物就绪相关证据等009，不等待完整UI。
5. 005与G-MODE满足后可开始 **VCA-006无副作用草稿**；G-ASSET/G-GENERATION满足后接提交链与 **VCA-010**。
6. **VCA-011/S4**需要S2 + **006/007/010** + candidateReview + G-MODE/G-ASSET/G-GENERATION。不必等待009、BeefTV、Local Bridge或所有视频模式。

生成支线与编辑支线可分别排队，不为它们建立第二套任务、预算、存储或测试环境。复用LIN既有责任和工时；任务并行性只在实际文件与风险条件满足时确认。

## 6. 不应列为当前统一阻塞的事项

- 整个阶段0完成、编辑器导入、法务签核、设计伙伴到位：继续按原任务约束相应发布/试点/交付，不阻塞纯契约、授权应用或来源预检开发。
- BeefTV独立接入与3D/营销/video-canvas运行平台：不是VCA来源/编辑切片的前置；当前不新增运行依赖。
- 全部模型供应商可用、完整制片多角色系统、整个T2.12或T3.7完成：使用指定模式/端口/宿主切片，不等待上位大任务。
- VCA-001、002、004、009自身要交付的DTO、应用、工作台和工具：它们是生产者，不能反写成它们必须事先等到的外部能力。

## 7. 后续刷新与证据规则

本快照只覆盖以上时点；工作区仍在变化。下一次状态刷新优先核对：检查日志是否新增/覆盖、T1.1应用验收是否落盘、VCA DTO与projects/workbench是否真实出现、LIN生成应用是否装配。只改受影响的状态，不重写本增补AC。

当前报告同时保留17:18失败及后续两轮通过，原因未定性；以后复验继续新增对应证据和时间，不改写旧日志。本轮没有修复代码，也没有重跑测试。`phase1-progress.md`由正在实施的负责人维护，本轮不覆盖其在途记录。
