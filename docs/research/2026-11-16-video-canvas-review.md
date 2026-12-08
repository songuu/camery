# video-canvas（连镜）调研与 Camery 对照

日期：2026-11-16。状态：**研究完成；用户随后授权的能力已融入[产品方案](../product/solution_v2.md)、[主实施计划](../plan/implementation_plan_v2.md)和[VCA 可执行计划](../plan/video-canvas-adoption-plan.md)，未启动功能开发或新增运行依赖。**

本文保留固定版本的研究事实与当时建议；实施范围、草稿隐私策略、前置/任务和验收以 VCA 计划为准。例如 VCA 只将布局元数据用于可选浏览器持久化，正文编辑草稿使用既有 PostgreSQL，不直接照搬上游本地内容缓存。

审阅仓库：[zaylora/video-canvas](https://github.com/zaylora/video-canvas)。固定提交：`4f0761c2b9adeb666a6121378150f6eb66570333`，仓库版本 `0.6.13`。对照基线：[实施计划 v2.1](../plan/implementation_plan_v2.md)、[阶段 1 进展](../plan/phase1-progress.md)、[ComfyUI/BeefTV 接入方案](../plan/local-comfyui-beeftv-integration.md)及其契约、任务清单。

证据标签：**事实**为固定提交源码或上游运行记录；**判断**为对 Camery 的建议；**待验**为部署、真实模型、互操作和用户使用效果。本次未部署 video-canvas、未执行其测试、未调用收费模型。

## 1. 结论

**建议将 video-canvas 列为优先研究的产品与交互参照，吸收工作台能力；暂不增加必选运行依赖。** 它已有短剧/营销工作室、无限画布、Agent 操作、3D 镜头预演、生成任务与积分管理的实质实现，值得认真参考。

对当前方案最有价值的是：导入预检与分步创作、分镜表与画布联动、生成候选选择、衍生内容过期提示、可恢复的草稿保存，以及保留用户后续编辑的 Agent 撤销。这些能直接细化 Camery 既有任务的交互和验收条件。

其实现也有清晰边界：插件出网规则禁止访问本机/私网；部分未知提交落为失败退款而等待人工核对；上游受理后任务 ID 落库失败仍存在重复提交窗口；视频合成采用固定帧率顺序拼接。这些不能覆盖 Camery 已确定的本地执行、持久对账、精确时间线和版本采用要求，详见第 5 节。

| 选择 | 建议 | 原因 |
|---|---|---|
| 吸收交互、状态表达与测试场景 | **优先采用** | 能增强当前产品闭环，现有任务已有归属 |
| 复用少量独立代码 | 条件采用 | 先核对依赖、许可、数据模型与测试；React 相同不等于组件可直接移植 |
| 整体 fork 为 Camery 底座 | 暂不采用 | 将同时带入 Go/River、Pi/SQLite、另一套权限、计费与画布事实源；迁移代价尚未评估 |
| 接成可选外部制作工作区 | 保留选项 | 先验证导入/导出、资产、revision 与身份契约，沿用候选回流原则 |
| 用它替代 ComfyUI 或直接替换 BeefTV | 证据不足 | 角色不同；缺少本机执行与目标工作区互操作实测 |

## 2. 项目状态与工程证据

- **事实：**该提交的 [VERSION](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/VERSION) 是 `0.6.13`；[同版本 Release](https://github.com/zaylora/video-canvas/releases/tag/v0.6.13) 于 2026-11-16 发布。不要用后续 master 的内容替换本次审阅证据。
- **事实：**匹配该 SHA 的 [CI](https://github.com/zaylora/video-canvas/actions/runs/43808523261) 和 [Docker 发布](https://github.com/zaylora/video-canvas/actions/runs/43808528993) 均成功。CI 的 Backend、Agent、Web 三个 job 均成功；[配置](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/.github/workflows/ci.yml#L22)为后端准备 PostgreSQL/Redis，并执行 `go test -race`，Agent/Web 执行各自类型检查、测试和构建。
- **事实：**测试覆盖了画布保存冲突与故障、Agent 进程被杀后的恢复等具体场景。但 [Agent 恢复测试](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/agent/test/engine-recovery.test.ts#L133)使用 fake Go 平台，不能推出真实模型费用链路也经过端到端验证。
- **判断：**已有较完整的工程骨架和产品实现，可作为深度参考。CI 成功不等于所有云供应商、浏览器编码、规模化部署或成片质量已验证；本次不评定生产可靠性等级。
- **许可事实：**根目录为 [MIT License](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/LICENSE)，版权标注 `Copyright (c) 2026 Smooth`。复制实质代码时按该文本保留版权与许可声明；依赖、模型、示例素材和品牌标识另行核对，不能从根许可推断全部来源可随意复用。

## 3. 实际架构

```mermaid
flowchart LR
  W[React 工作台 / React Flow / Three.js] --> B[Go / Gin 业务平台]
  B --> D[PostgreSQL / River 任务]
  B --> R[Redis]
  B --> S[文件与对象存储]
  B <--> A[TypeScript Agent / Pi Durable / SQLite]
  B <--> P[goja 协议 runner / 无网络]
  B --> V[云供应商 HTTP]
```

上图展示主要生成链路；Agent 的可选联网工具还有独立 MCP 路径，不应把图理解为所有联网行为的完整安全模型。

| 部分 | 已实现职责 | 采用时的判断 |
|---|---|---|
| Web | React、React Flow、Zustand；Three.js/React Three Fiber；Mediabunny 媒体处理 | 适合研究交互与局部工具，仍须适配 Camery DTO/版本域 |
| Go 平台 | 登录授权、画布、短剧/营销流程、资产、供应商访问、积分账 | 属于另一套完整业务后端，不是可直接嵌入的薄 SDK |
| PostgreSQL + River | 任务事实、事务入队、调度/恢复 | 与 Camery PostgreSQL durable 职责重叠；借鉴方法，避免并存双重编排 |
| Agent 服务 | 会话、审批、运行与事件；Pi Durable 与应用表共用 SQLite 文件 | 恢复交互值得参考，不因此再引入一套 Agent 状态库 |
| 插件 runner | 执行 JS 请求/响应转换；宿主掌握网络请求 | 分离纯协议逻辑与执行权限的设计值得保留 |

依据：[Web 依赖](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/web/package.json)、[Go 依赖](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/backend/go.mod)、[Agent 运行时](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/agent/src/durable.ts#L1)。

部署也不是单个前端页面：[Compose](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/docker-compose.yml)默认包含 PostgreSQL、Redis、backend、plugin-runner、web、agent。runner 通过 Unix socket 通信并禁用网络；可选 updater 挂载 Docker socket。若日后独立试用，应使用隔离数据卷和固定版本，并单独决定是否开启 updater，不能让试用环境接管 Camery 的数据库或部署。

## 4. 值得吸收的产品能力

### 4.1 短剧创作的连续工作流

**事实：**短剧模块有来源预检、单元目录和类型识别；步骤包含分析、计划、剧本、拆解、资产提示词、分镜与合成。具备对应 API 和页面逻辑，不仅存在设计稿。依据：[流程类型](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/web/src/api/drama/type.d.ts#L13)、[预检 API](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/web/src/api/drama/index.ts#L340)。

**建议：**在 Camery T1.1–T1.10 内吸收“预检结果→处理问题→选择范围→逐步进入创作”的导航。每一步要看得见输入、候选、阻塞原因与已完成工作；继续保留 Camery 的来源定位、StoryBible、剧本锁定与局部采用。

### 4.2 分镜表与画布联动（v0.6.13 新增）

**事实：**镜头行拥有稳定 ID 和画面、景别、运镜、动作、对白、时长字段，通过 imageNodeId/videoNodeId 引用画布节点，读取节点生成状态。按行创建视频会准备或复用节点及参数，用户随后到节点确认并点击生成；不会因创建节点立即付费执行。依据：[分镜类型](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/web/src/types/storyboard.ts#L17)、[视频节点准备](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/web/src/hooks/use-storyboard-shot-generation.ts#L166)。

分镜表到视频的连线表示来源；真正的图像参考由图片到视频的输入连线表达，并根据模型支持的 i2v/omni 能力适配。Agent 已能对表格执行新增、修改、插入、删除和移动；其提示词明确没有按行生成工具。依据：[参数适配](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/web/src/utils/storyboard/video.ts#L87)、[Agent 操作实现](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/backend/internal/agent/canvasgraph/storyboard.go#L28)、[Agent 提示词](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/backend/internal/agent/prompts/system.md#L40)。

**建议：**将“表格/画布共享镜头身份、结果引用不重复存状态、编辑与执行分开”纳入 T2.12。Camery 的来源关系、生成输入和时间模型继续显式区分，不照搬其一位小数秒时长或以镜号作为稳定对象身份。

### 4.3 候选、版本与过期提示

**事实：**短剧片段保留多次生成的 `takes` 和 `chosenTaskId`；UI 限定采用本片段成功结果。转写稿保存 `sourceHash/edited`，成片有 `finalStale`，生成前重新检查资产引用。依据：[片段与转写数据](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/web/src/api/drama/type.d.ts#L461)、[采用动作](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/web/src/pages/drama/studio/use-studio.ts#L694)、[生成前检查](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/web/src/pages/drama/studio/use-studio.ts#L453)。

**建议：**优先借鉴候选对照、当前采用标记、源内容变化后的过期提示，以及保留手工改稿。Camery 仍绑定具体 AnchorVersion/MediaAsset 和执行记录；替换共享资产时展示受影响镜头，不将“选中某 URL”视为完整版本采用。

**边界：**其画布媒体版本拆成独立节点时，不携带提示词、连线、任务或来源线；该行为不适合作为 Camery 生产履历的默认复制规则。依据：[版本拆节点](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/web/src/utils/canvas/versions.ts#L42)。

### 4.4 草稿恢复与 Agent 操作反馈

**事实：**画布有 IndexedDB 草稿、带基准 revision 的云端保存、409 冲突暂停；Agent 工具有读取、修改、布局、申请删除/生成、媒体查看与短剧编辑。撤销会保留用户后改字段，不取消已批准生成，也不清除任务 ID。依据：[保存逻辑](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/web/src/hooks/use-canvas-persistence.ts#L14)、[工具注册](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/backend/internal/service/agent/tool_registry.go#L49)、[撤销实现](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/backend/internal/service/agent/canvas.go#L222)。

**建议：**T2.12/T2.13 明确展示保存中、本地待同步、冲突和恢复状态；Agent 修改可预览、可定位、可撤销。区分布局编辑、业务 ChangeSet、外部任务取消与费用结算，这四件事不能由一个“撤销”按钮暗中联动。

**边界：**其人机合并针对同字段冲突采用当前用户值优先，并在后续保存覆盖服务端；这是特定产品策略，不适合直接套到 Camery↔外部工作区同步。后者继续使用基线/Camery/外部三方差异、显式冲突和候选采用。依据：[画布合并规则](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/web/src/utils/canvas/graph-changes.ts#L1)。

### 4.5 3D 镜头预演

**事实：**已实现 Three.js 离屏逐帧渲染、浏览器 H.264 MP4 编码、PNG 首帧导出，并能回到画布建立素材节点和来源连线。场景时长约束为 1–15 秒、0.5 秒步进，导出固定 24fps；需要浏览器的 VideoEncoder 支持。依据：[渲染引擎](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/web/src/utils/director/export-engine.ts#L1)、[导出实现](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/web/src/utils/director/export.ts#L73)、[场景类型](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/web/src/types/director.ts#L114)。

**建议：**将“站位/机位预演→参考首帧/视频→生成输入”列为 T2.7/T2.14/T3.2 的后续增强。先完成计划中的俯视站位图；3D 不成为当前导入或首版制作闭环的前置。浏览器真实编码兼容性仍需独立测试；[现有导出测试](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/web/src/tests/utils/director/export.test.ts#L69)使用注入的假引擎。

### 4.6 营销工作室

**事实：**已有包含商品外观锚点、卖点、证明方式、来源、禁用说法、人群和 CTA 的事实卡，以及参考视频拆解、脚本、单条/批量出片服务。依据：[事实卡结构](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/web/src/api/marketing/type.d.ts#L138)、[出片服务](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/backend/internal/service/marketing_render.go#L24)。

**建议：**作为未来题材/行业模板研究，借鉴事实与创意分离、引用来源和约束提示。当前主线仍是小说/剧本创作，不因已有营销页面就增加新的业务模块；界面的禁用词检查也不能替代具体发布规则的核验。

## 5. 必须保留的架构边界

### 5.1 本地 ComfyUI 仍需要既有接入设计

**事实：**固定版本的 21 个内置 JS 协议插件中未见 ComfyUI 专用插件。插件负责构造请求和解析响应，真正 HTTP 由 Go 宿主发出；宿主拦截 loopback/private/link-local 地址，契约明确无内网例外。因此填入 `127.0.0.1:8188` 或局域网地址不能完成本机 Comfy 接入。依据：[插件契约](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/backend/docs/plugin-contract.md#L120)、[实际地址检查](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/backend/internal/provider/netguard/netguard.go#L124)、[内置插件目录](https://github.com/zaylora/video-canvas/tree/4f0761c2b9adeb666a6121378150f6eb66570333/backend/plugins)。

其内部 [Agent bridge](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/backend/internal/router/bridge.go#L10)连接 Agent 服务与 Go 平台，不提供 Camery 计划中的用户电脑设备配对、项目授权与执行许可。保留现有本地 bridge 设计，不通过放开插件内网访问来代替这条授权边界。

### 5.2 请求去重、外部副作用和预算对账需要分别处理

**值得借鉴：**任务创建、积分冻结和 River 入队在同一事务内；进行中的任务使用冻结的模型/渠道/插件快照。客户端支持 Idempotency-Key，重复 key 返回原任务。依据：[创建与快照](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/backend/internal/service/generation_task_create.go#L24)。

**仍有差异：**该快速去重路径未见“相同 key、不同请求内容摘要”的冲突检查。更关键的是，上游已接受生成、ProviderTaskID 尚未成功保存时，源码承认任务可能再次提交；进程内重试保存后仍失败，留下日志供人工核对。依据：[提交与落库故障窗](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/backend/internal/provider/worker/worker_submit.go#L97)。

不能概括为“完全没有未知结果处理”：图片 `image_json` 路径会根据请求是否完整发出保护部分断线/超时，通用提交 deadline 也会标为 `submit_unknown`。但 worker 随后把此类任务落为 failed、退积分并告警人工核对，不是持续保留 reconciling 和待结算预算。依据：[请求分类](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/backend/internal/provider/plugin/executor.go#L567)、[unknown 后续处理](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/backend/internal/provider/worker/worker_errors.go#L65)。

**建议：**Camery 继续采用 stable operation ID + 输入摘要、未发送/未知结果区分、持久对账与迟到结果归档。用户界面退款和供应商实际收费是两个事实，不据前者释放后者的待确认责任。这与现有 LIN-008/009 的要求一致。

### 5.3 取消规则应读源码，不能只照 README

当前用户取消在排队未提交阶段退积分；进入生成后扣全额冻结；finalizing 拒绝取消。管理员强制取消另有退款语义，上游取消属于尽力调用。依据：[实际取消与积分处理](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/backend/internal/service/generation_task_store.go#L344)。

这套规则可研究，但不能把其 README 中概括的“取消退款”直接写进 Camery 契约。Camery 的取消请求、上游确认、结果可用性与最终费用继续分开记录和展示。

### 5.4 视频合成与 Camery 时间线的目标不同

已实现的合成把选定片段统一为首段分辨率、固定 30fps、H.264/AAC 后顺序拼接，无音轨时补静音。依据：[合成实现](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/backend/internal/pkg/videoframe/compose.go#L20)。

它适合快速预览与简单成片。Camery 的有理数时间、镜头/素材多对多、多音轨与 NLE 交接仍按 IR/timeline 实现；不能把拼接成功作为剪映、PR、Resolve 格式验收通过的依据。

## 6. 与 ComfyUI、BeefTV 的关系

| 系统 | 在 Camery 方案中的角色 | 本轮结论 |
|---|---|---|
| Camery | 来源、IR、权限、版本、预算、持久执行与正式采用 | 保持唯一业务权威来源 |
| ComfyUI | 本地模型/工作流执行 | 继续直接连接器与本地 bridge 路线 |
| BeefTV | 计划接入的可编辑外部制作工作区 | 按现有 LIN 任务补独立运行时、上传/绑定和回流证据 |
| video-canvas | 已有自托管创作平台；本轮作为产品/交互参照 | 可选工作区候选，尚不成为部署或生成前置 |

video-canvas 的开源代码提高了可审查、可修改程度，但尚不能证明它比 BeefTV 更适合实际制作，也不能证明两者可以互换。BeefTV 的接口发现是此前时点的记录，本次未重连其桌面工作区。

若以后确实需要接入，先复用 `integrations` 的工作区抽象，新增独立 adapter；不要复用 BeefTV 的具体协议字段，也不把双方数据库共享起来。已有 [canvas/import/export/assets/generation 应用路由](https://github.com/zaylora/video-canvas/blob/4f0761c2b9adeb666a6121378150f6eb66570333/backend/internal/router/router.go#L115)提供研究起点，但未证明存在稳定的外部集成契约。

建议最小路径：**Camery 冻结版本 → 显式推送素材/分镜 → video-canvas 编辑 → 显式拉回 → 差异候选 → 人工采用**。初期只交换工作区与素材，不委托生成；如以后加入生成，每次任务仅有一个执行所有者，不能两边重复发起。

## 7. 如何进入既有计划

以下为研究时的挂接建议；现已由 [VCA-001–011](../plan/video-canvas-adoption-plan.md)细化为前置、任务与唯一 AC，具体执行以该计划为准，不修改当前 T1.1 的完成证据。

| 建议 | 既有任务 | 可直接写入的验收条件 | 优先级 |
|---|---|---|---|
| 导入预检与逐步推进 | T1.1、T1.10 | 展示可识别范围、问题定位和待确认内容；导入失败可恢复，已完成批次不重复；进入下一步所需条件可见 | 高，随当前工作台设计评估 |
| 分镜表与画布联动 | T2.8、T2.12 | 同一分镜身份在表格/画布中一致；排序、编辑产生同一 ChangeSet；创建生成节点与实际提交分开 | 高，阶段 2 设计时吸收 |
| 候选选择、引用与过期提示 | T2.1/2.2/2.5、T1.9、T3.11 | 明确当前采用项；失败结果不可采用；引用版本变更显示影响；手工改稿不被后台自动覆盖 | 高 |
| 草稿恢复与有边界的撤销 | T2.12、T2.13 | 断网/409/迟到请求有明确状态；撤销保留用户后改；不暗中取消外部任务或改变费用 | 高 |
| 协议转换、冻结快照与观察界面 | T0.7、T3.6、T3.7；LIN-004/007/008/009/010 | 插件无预算/正式版本写权；mode/digest 固定；未知结果不盲目重提；归档失败可续做 | 中，按当前接口吸收 |
| 3D 短镜头预演 | T2.7、T2.14、T3.2 | 先验俯视图；再验证浏览器编码、镜头参数、首帧/视频来源与生成输入映射 | 后续增强 |
| 营销行业模板 | 后续产品范围评估 | 先证明用户需求与来源/约束模型可复用，再讨论方法包和界面 | 暂缓 |
| video-canvas 外部工作区 adapter | 参考 LIN-013–016 的模式，另建接口证据项 | 双向身份映射、基线、导入导出、冲突/权限、重复请求与候选采用实机通过 | 有明确接入需求后再立项 |

### 当前证据更新，避免重复做已完成工作

- 2026-11-16 Camery 已在 ComfyUI 0.44.2、RTX 5070 Ti 上完成 Z-Image-Turbo 单次真实出图、下载/完整 PNG 解码和 29 条 HTTP 交换的独立离线回放，见[真实验收记录](../validation/comfy-zimage-live-2026-11-16.md)。不能再以 11 月 11 日“缺真实节点”的快照作为当前结论。
- 当前冻结锁文件镜像和 API/worker Compose 已有[11 月 16 日证据](../validation/phase0-image-2026-11-16.md)；阶段 0 提交的远端 CI 也已通过，见[阶段 0 进展](../plan/phase0-progress.md)。
- T1.1 导入核心已验收，认证 HTTP/UI 正在接入，见[阶段 1 进展](../plan/phase1-progress.md)。完整工作台、生产素材归档、更多 Comfy 模式及 BeefTV 回流仍须各自验收。
- 上述进展不自动使 LIN-002/007/009/016 整体完成。后续用户授权的规划融合已更新[前置能力表](../plan/local-integration-backlog.md#2-前置能力检查表)中的历史快照与交付归属；启动接入切片时仍须核对本次实际版本和配置。

## 8. 如进入试用，怎样判定值得进一步投入

以下为下一阶段试验设计，尚未执行；不以安装成功替代工作流验证。

1. **隔离部署与导出：**锁定版本和镜像摘要，使用独立数据库/数据卷；导入一份获授权的短剧样本，核对画布导出、媒体引用和再次导入的完整性。
2. **编辑闭环：**同一分镜完成表格/画布编辑、两次候选比较、明确采用、源文本修改后的过期提示；记录哪些字段或来源在来回转换后丢失。
3. **故障与费用：**用受控假供应商分别注入“未发出”“已受理但断线”“受理后本地落库失败”“归档失败”“取消后迟到成功”，观察任务、账本、重试和人工修复入口。
4. **人机并发：**两个页面与 Agent 同改字段；检查 409、自动合并、撤销和恢复是否符合 Camery 候选采用原则，而不只检查最后页面是否能保存。
5. **3D 实机：**在目标浏览器验证 H.264 支持、首帧/视频一致性、显存/内存、取消和导出回画布，再决定是否值得移植。
6. **adapter 可行性：**确认部署身份、授权范围、API 版本、请求幂等/摘要、revision 冲突、媒体下载与导出 schema；任一关键字段缺失都要明确适配或上游改造成本。

优先完成第 1–2 项，判断真实交互价值；只有决定接入或复用执行能力时才承担后续专项。当前没有足够证据给出节省多少人日或可直接替换比例，不将此类猜测计入既有计划估算。

## 9. 本轮交付与未决项

本轮交付：固定版本源码核查、匹配 SHA 的 CI/发布状态核对、产品/架构边界分析、与现有任务的挂接建议，以及后续试验的退出条件。

仍待验证：本机完整启动、真实供应商生成质量与费用、浏览器 3D 编码、多人使用体验、外部工作区 API 稳定性、Camery/BeefTV 的真实互操作。未发现原生 Comfy 插件仅指本次固定版本检查范围，不外推未来版本或第三方扩展。

规划融合结果：优先能力进入 VCA 计划并挂回原 T/LIN；3D、营销与独立 video-canvas 工作区仍保留后续评估门。开发者从 VCA 的启动与证据规则进入，不以本文的研究建议代替实施契约。
