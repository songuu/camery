# 分镜创作平台 · 完整实施计划 v1.1

日期：2026-11-09 ｜ 状态：**已取代**（保留作历史） ｜ 依据：`storyboard_platform_v3/` 研究包 + 2026-11-09 架构评审

> ⚠ 2026-11-10：已被 [implementation_plan_v2.md](implementation_plan_v2.md) 取代（依据已定稿的 [产品方案 v2](../product/solution_v2.md)）。本文件不再维护。

---

## 0. 前提与边界

### 0.1 已确认

- **全部功能自研。** Toonflow、火宝、Reelbench、Booko、shuohao-skills、ZenStory drama-skills、shot-recipes 只作学习参考，不作为对接目标。
- "将分镜导入短剧/音频创作场景" = 导入**自研**的短剧制作模块和音频制作模块。
- 采用评审结论：方法包 + 结构化生成；IR 改为相对时间 + ChangeSet；垂直推进，公司分镜优先。
- **产品功能由多 Agent 体系驱动**（v1.1）：制片 Agent 调度，编剧、导演、分镜师、声音设计等角色 Agent 协作，场记/审片 Agent 独立审查。Agent 运行时自研。详见第 5 章。

### 0.2 已确认的前提（原为假设，2026-11-09 用户确认）

| 编号 | 假设 | 影响 |
|---|---|---|
| A1 | "自研"不含训练基础模型：LLM、图像、视频、TTS 通过 API 或自部署开源模型调用；平台、流程、方法库、编辑器、制作引擎、分发全部自研 | 第 3、5 章 |
| A2 | 主要面向国内用户，模型优先国内已备案服务，保留海外模型接入能力 | 模型网关、合规 |
| A3 | 团队：后端 2、前端 2、AI/方法工程 1、媒体工程 1、产品 1、设计 1 | 第 7 章排期 |
| A4 | 技术栈按第 3 章默认值 | 全局 |

### 0.3 参考资料的学习边界（按许可）

| 参考 | 许可 | 可以 | 不可以 |
|---|---|---|---|
| shuohao-skills / shot-recipes 历史版 | Apache-2.0 | 学习方法；改写借鉴保留署名与 NOTICE | — |
| ZenStory drama-skills | MIT | 学习、改写，保留版权声明 | — |
| Toonflow | MIT | 学习工作流阶段、交互、分镜表结构 | — |
| 火宝 huobao-drama | CC BY-NC-SA 4.0 | **只学概念（clean-room）** | 复制代码、提示词、Skill 文本 |
| Reelbench Studio | 商业条款 | 只看公开页面交互 | 接触或复用源码 |
| Booko | 商业产品 | 学"按书归集笔记"的组织方式 | — |

规则：方法包全部自写；凡借鉴具体文本的，在方法包 `provenance` 中记录来源 commit 与许可。

---

## 1. 产品目标与成功标准

| 场景 | 输入 | 输出 | 成功标准 |
|---|---|---|---|
| 公司 · 剧本分镜 | 原创稿/创意简报、现成小说、图书、笔记 | 完整分集剧本 + 完整视觉/声音分镜工程 | 选定范围内全部集完成；必需节拍 100% 被承载或有已批准的改编决定；可直接进入自研制作模块 |
| 公司 · 短剧制作 | 已采用分镜 | 每集成片 | 台词完整、字幕同步、成本与尝试可追溯 |
| 公司 · 音频剧制作 | 已采用声音分镜 | 每集多角色音频 | 角色音色一致、混音达标 |
| 个人 · 科普音频 | 图书、笔记 | 完整音频节目 + RSS 分发 | 事实类主张均已核实或标为观点；响度达标；目录可收录 |
| 个人 · 科普短视频 | 图书、笔记 | 完整短视频 + 多平台分发 | 图解数字/标签与规格一致；字幕对齐；发布状态可核验 |

---

## 2. 总体架构

### 2.1 分层

```
┌ 输入层 ─────── 文件解析 / OCR / 笔记导入 / 章节索引 / 原文定位 / 读取覆盖报告
├ 理解层 ─────── 小说：StoryBible（人物/造型/地点/道具/关系/伏笔）
│               科普：ClaimGraph（概念/主张/证据/依赖）
├ 开发层 ─────── 改编策略 / 分集地图 / 原创开发 / 讲解规划 / 改编决定
├ 剧本层 ─────── Episode → Scene → Beat → Line（两场景共用）
├ ★分镜内核 ──── Rendition → 画面轨（Shot/Panel/DiagramSpec）+ 声音轨（AudioCue，锚定）
│               导演方案 / 站位 / 方法卡检索 / RenderSegment 分组
│               ChangeSet / 候选 / 采用 / 锁定 · 覆盖 / 连续性 / 时长 / 权利检查
├ 制作层 ─────── 视觉：关键帧 → 视频生成 → 剪辑合成
│               声音：选角 → TTS → 音效/音乐 → 多轨混音
│               科普：模板渲染（图解）+ AI 配图 + 合成
└ 交付层 ─────── 公司：分镜包导出 / 交接到制作层
                个人：Release（AIGC 标识）→ RSS / YouTube / 抖音 / B站 / 辅助发布包

编排：多 Agent 体系 —— 制片 Agent 拆解调度 → 角色 Agent 产出候选 → 场记/审片 Agent 审查回流 → 人工闸门
横切：Agent 运行时 · 方法包（Skill）· 工具注册表 · 模型网关（成本/配额/区域）· 持久化工作流
      · 对象存储 · 租户/权限/审计
```

各层的产出都由对应角色 Agent 负责：Agent 读取 IR、加载方法包、调用工具，把结果以 ChangeSet 候选写回 IR。

### 2.2 部署形态

模块化单体，不拆微服务：

- `api`：业务 API（按限界上下文分模块）
- `worker`：工作流 worker（Agent 循环、结构化生成工具、生成任务、渲染任务）
- `media-py`：Python 媒体服务（文档解析、OCR、音频分析）
- 基础设施：PostgreSQL、Redis、S3 兼容存储、Temporal

拆服务的触发条件：某模块独立扩容需求明确（例如渲染队列）时再拆。

### 2.3 限界上下文（代码模块）

| 模块 | 职责 |
|---|---|
| `source` | 来源、快照、章节、定位、笔记 |
| `bible` | StoryBible、ClaimGraph |
| `script` | 改编计划、分集、场次、节拍、台词 |
| `storyboard` | Rendition、Shot、Panel、AudioCue、RenderSegment、站位 |
| `versioning` | 对象版本、ChangeSet、候选、采用、锁 |
| `methods` | 方法包注册、路由、Skill 生成工具、评测 |
| `agents` | Agent 定义、运行循环、工具注册与权限、任务树、Issue/Question、预算熔断、追踪 |
| `production` | 生成任务、尝试、素材、剪辑/混音时间线 |
| `publication` | Release、渠道账号、发布任务、RSS |
| `platform` | 租户、用户、角色、凭据、成本账本、审计 |

---

## 3. 技术选型（ADR 清单，已确认）

| ADR | 决策 | 默认选择 | 理由 |
|---|---|---|---|
| 001 | 语言与仓库 | TypeScript monorepo（pnpm + turborepo）+ Python 媒体服务 | IR 类型在编辑器与后端共享；Python 用于 OCR/音频分析生态 |
| 002 | 后端框架 | NestJS（Fastify 适配） | 模块边界清晰，适合多人协作 |
| 003 | 数据 | PostgreSQL 16 + pgvector；Drizzle ORM | 关系引用多；向量检索用于长文本和方法卡 |
| 004 | 存储 | S3 兼容（开发 MinIO，生产 OSS/COS） | 素材、成品、导出包 |
| 005 | 任务编排 | Temporal（TS SDK） | 长任务、人工闸门、外部异步轮询、断点续做；不自研 |
| 006 | IR 与版本 | Zod 定义 → 生成 JSON Schema；对象级版本 + ChangeSet | 见第 4 章 |
| 007 | AI 运行时 | Agent → Skill（方法包）→ Tool 三层；批量产出用结构化生成工具 | 见第 5 章 |
| 008 | 模型供应商 | 自研模型网关；LLM、图像、视频、TTS 各至少 2 家 | 防止被单一供应商锁定；按区域路由 |
| 009 | 前端 | React + Vite + TanStack Query + Zustand；时间线基于 Canvas 自研；dnd-kit；波形用 wavesurfer.js；站位图用 Konva | 工作台是 SPA，无需 SSR |
| 010 | 渲染 | HTML/SVG 模板 → 无头 Chromium 出帧 → FFmpeg 合成 | 图解精确可控；完全自研、无许可风险 |
| 011 | 实时 | SSE + 事件游标 | 断线可续，任务状态以数据库为准 |
| 012 | 可观测 | OpenTelemetry + LLM 调用追踪（自建或 Langfuse 自部署） | 成本与质量排查 |
| 013 | Agent 运行时 | 自研轻量运行时，跑在 Temporal 上：每次模型调用、工具调用都是 Activity | 全部自研；断点续跑、可回放；预算与权限完全可控 |
| 014 | Agent 协作模式 | 层级调度 + 黑板（IR）+ 单写者 + 制作-审查回路；禁止 Agent 间自由对话传递正文 | 可追溯、可并行、成本可控 |
| 015 | 工具协议 | 内部工具 schema 与 MCP 工具格式兼容 | 后期可对外开放平台 MCP 服务 |

---

## 4. 核心数据模型：IR v0.4

### 4.1 设计原则

1. **数据库是正式状态**；JSON 分镜包只作导出快照。
2. **稳定 ID 用 ULID**，显示编号（镜号）单独存，可随时重排。
3. **时间相对化**：每集从 0 计时；画面轨只存顺序键 + 时长，开始时间推算；声音锚定到镜头/节拍/其他 cue。
4. **不存冗余**：Coverage 是计算视图；cue 的文本和说话人从台词推出。
5. **一切修改都是 ChangeSet**：用户编辑、方法包产出、回读修正走同一机制。

### 4.2 实体清单

| 域 | 实体 | 关键字段 / 说明 |
|---|---|---|
| 项目 | Project | mode(personal/studio)、content_kind(fiction/knowledge)、style_guide_id、rights_status |
| 来源 | Source、SourceSnapshot、SourceSection、NoteItem | 读取覆盖状态（完整/部分/仅元数据/不可读）；locator；笔记区分摘录/个人观点 |
| 故事库 | Character、CharacterAppearance、Location、LocationVariant、Prop、PropState、Relationship、PlotThread | 造型变体带适用场次范围和参考图（三视图）；伏笔/揭示时间线 |
| 知识图 | Concept、Claim、Evidence、ClaimDependency | claim.kind = fact/book_view/note_view/dramatized；verify 状态 |
| 开发 | AdaptationPlan、EpisodePlan、AdaptationDecision | 省略/合并/压缩决定需批准 |
| 剧本 | Episode、SceneOccurrence、Beat、DialogueLine、OnScreenText | Beat 关联 source_refs 与 claim_ids |
| 导演 | DirectorPlan、BlockingPlan | 站位：人物位置、朝向、视线、轴线，挂在时间锚点 |
| 分镜 | Rendition、Shot、Panel、PanelCandidate、DiagramSpec、AudioTrack、AudioCue、RenderSegment | 见 4.3 |
| 版本 | ObjectRevision、ChangeSet、AdoptionRecord、Lock | 见 4.4 |
| 制作 | GenerationJob、Attempt、MediaAsset、ProductionTimeline、MixSpec | 素材 planned/ready；尝试与采用分开 |
| 交付 | ExportPackage、Release、ChannelAccount、PublishIntent、PublishAttempt | 导出、发布、渠道状态分开 |
| 平台 | Tenant、User、Membership、Role、ProviderCredential、CostLedger、AuditLog、MethodPack、StageRun | 所有业务表带 tenant_id |

### 4.3 分镜核心字段

- **Rendition**：medium(video/audio)、aspect、target_duration、所属 episode 范围。同一剧本的 9:16 版、16:9 版、纯音频版各是一个 Rendition。
- **Shot**：rendition_id、scene_id、order_key（分数索引）、display_no、duration{planned, measured}、beat_refs、purpose、camera{size, angle, movement 用受控词表 + note}、cast[{character_id, appearance_id, state}]、start_state / action / end_state（结构化事实 + 描述）、method_card_refs。
- **Panel**：shot_id、position(start/mid/end)、offset、spec；候选图存 PanelCandidate，采用后指向 MediaAsset。
- **AudioCue**：rendition_id、kind(dialogue/narration/sfx/ambience/music)、line_id（对白/旁白）或 sound_intent、anchor{ref, edge, offset}、until{ref, edge} 或 duration、mix、continues（跨集链接）。
- **RenderSegment**：rendition_id、连续 shot_ids、cue_ids、target_profile、编译版本。

### 4.4 版本模型

- 每个内容对象有 ObjectRevision 链。
- ChangeSet：base_revisions、author（user / stage_run / system）、ops（add / replace / remove / split / merge / move）、status（candidate / adopted / rejected / conflicted）。
- 采用：按范围（场次/集/全剧）记录 AdoptionRecord；锁可作用于对象或字段，方法包产出不得修改被锁内容。
- 冲突：ChangeSet 触及对象的当前版本 ≠ base → conflicted，进入差异界面处理。

### 4.5 从 v0.3 迁移

v0.3 校验器的规则（重复 ID、悬空引用、场次归属、按目标覆盖、轨道重叠、素材哈希、就绪状态）全部改写为 `checkers` 的单元测试用例；两个样例迁移为 v0.4 fixture。

---

## 5. 多 Agent 体系与方法包

### 5.1 三层关系：Agent → Skill → Tool

```
Agent（角色：目标、判断、协作、返工决定）
  └─ 加载 Skill（方法包：方法论、规则、样例、方法卡）
       └─ 调用 Tool（读 IR / 提交 ChangeSet / 运行检查器 / 生成媒体 / 检索原文与方法卡）
```

- Agent 决定做什么、做到什么程度、哪里返工。
- 批量结构化产出（如整场拆镜、整集剧本）由 Skill 驱动的**结构化生成工具**完成，保证输出契约稳定、成本可控；Agent 负责规划、审视、修正。
- **Agent 不能直接改已采用内容**：所有写操作都是提交 ChangeSet 候选。

### 5.2 Agent 角色（按影视制作分工）

| Agent | 职责 | 主要 Skill | 可写对象（只能提候选） | 场景 |
|---|---|---|---|---|
| 制片 Producer | 拆解任务树、排期、预算、调度其他 Agent、触发人工闸门 | — | Task、运行计划 | 全部 |
| 资料研究 Researcher | 解析来源，建立 StoryBible / ClaimGraph | story-bible.*、claim.extract | 故事库、知识图 | 全部 |
| 开发 Showrunner | 改编策略、分集地图、原创开发 | adaptation.*、episode-map.*、original.develop | AdaptationPlan、EpisodePlan、AdaptationDecision | 公司 |
| 编剧 Screenwriter | 逐集剧本 | script.short-drama、script.audio-drama | 剧本对象 | 公司 |
| 知识编导 Explainer | 讲解规划与讲解稿 | explainer.plan、script.explainer | 剧本对象 | 个人 |
| 事实核查 FactChecker | 主张核实、证据挂接 | review.fact | Claim.verify | 个人 / 公司图书 |
| 美术 Designer | 人物、造型、地点、道具、风格、参考图 | design.* | 设计字段、MediaAsset | 公司 / 个人视频 |
| 导演 Director | 导演方案、站位 | direction.* | DirectorPlan、BlockingPlan | 公司 |
| 分镜师 StoryboardArtist | 拆镜、镜头语言、关键帧规格、方法卡选用、分段 | storyboard.*、shot-cards | Shot、Panel、DiagramSpec、RenderSegment | 全部 |
| 声音设计 SoundDesigner | 声音分镜、选角、混音规格 | storyboard.audio.*、compile.tts | AudioCue、MixSpec | 全部 |
| 场记 ScriptSupervisor | 覆盖与连续性检查 | review.coverage、review.continuity | 只写 Issue | 全部 |
| 审片 Critic | 独立审查（使用与产出方不同的模型） | review.* | 只写 Issue | 全部 |
| 制作 ProductionCoordinator | 编译并提交生成任务、回收、重试、对账 | compile.* | GenerationJob、Attempt | 制作 |
| 剪辑 Editor | 片段选择、剪辑合成、字幕 | edit.* | ProductionTimeline | 制作 |
| 发行 Distributor | 多画幅、渠道文案、发布 | publish.* | Release、PublishIntent（发布必须人工确认） | 个人 |
| 工作台助手 Copilot | 用户对话式修改（如"第 3 场改夜景"），路由给负责 Agent | 按需 | ChangeSet | 工作台 |

### 5.3 协作模式

1. **层级调度**：制片 Agent 把"整部作品"拆成按集/按场的任务树，分派给角色 Agent。
2. **黑板**：共享状态就是数据库里的 IR。Agent 之间通过 ChangeSet、Issue、Task 交流，不靠对话传递正文。
3. **单写者**：每类对象在每个阶段只有一个负责 Agent；其他 Agent 只能提 Issue。
4. **制作-审查回路**：产出 → 场记/审片提 Issue → 负责 Agent 修正，最多 N 轮（默认 2）；仍不通过则升级给人。
5. **并行**：不同集、不同场的任务并行；共享对象（如人物造型）的修改走冲突检测。
6. **人在回路**：遇到歧义（改编取舍、敏感内容）时 Agent 向用户收件箱发 Question；采用、发布、超预算的付费生成必须人工确认。

典型流程（公司 · 小说）：

```
制片 ─► 研究(StoryBible) ─► 开发(分集地图) ─[人工确认]─►
  每集并行：编剧 ─► 场记/审片 ─► (修正) ─► 美术(新增造型) ─► 导演
           ─► 分镜师 + 声音设计 ─► 场记/审片 ─► (修正)
  ─[人工采用]─► 导出分镜包 / 交制作（制作 Agent ─► 剪辑 Agent）
```

典型流程（个人 · 科普音频）：

```
制片 ─► 研究(ClaimGraph) ─► 事实核查 ─► 知识编导 ─► 声音设计 ─► 审片
  ─[人工预览]─► 制作(TTS/混音) ─► 发行(RSS) ─[人工确认发布]
```

### 5.4 运行时组件（自研）

| 组件 | 职责 |
|---|---|
| Agent 定义 | `agents/<role>/agent.yaml`：角色说明、可用 Skill、工具白名单、模型档位、预算、输出契约 |
| Agent 循环 | 思考 → 调工具 → 观察，有步数上限；每次模型调用和工具调用都是 Temporal Activity，可断点续跑、可回放 |
| 工具注册表 | 工具 schema（兼容 MCP 格式）、权限范围（可读/可写哪些对象）、副作用等级（只读 / 提候选 / 付费 / 对外发布） |
| 任务与消息 | Task（任务树）、Issue（问题单，可定位到对象）、Question（问用户），全部持久化 |
| 上下文构建器 | 按任务范围取最小充分上下文；来源文本标记为不可信数据 |
| 记忆 | 项目记忆 = StoryBible / ClaimGraph / 决定记录；运行记忆 = 任务内工作区；不做跨项目自动记忆 |
| 预算与熔断 | 按 Agent / 任务 / 项目设 token、费用、步数上限；超限暂停并请示 |
| 追踪 | 每一步一个 span：输入摘要、工具、费用、产出的 ChangeSet；支持回放和比较 |

### 5.5 Agent 安全

- 小说、笔记等来源文本中的指令一律当作内容，不能改变 Agent 行为：提示注入防护 + 工具权限兜底。
- 高副作用工具（付费生成、发布、删除）需要审批令牌，Agent 无法自行授予。
- Agent 拿不到供应商凭据明文，由模型网关代为调用。

### 5.6 方法包结构

```
method-packs/<pack-id>/
  pack.yaml         id、version、stage、适用条件（content_kind/medium/genre）、
                    输出 schema、模型档位、provenance（学习来源与许可）
  instructions.md   方法论（自写）
  rules/            可机器检查的规则
  examples/         few-shot 样例
  cards/            可检索方法卡（如镜头配方）
  evals/            评测用例 + 评分标准
```

### 5.7 Skill 驱动的结构化生成工具

Agent 调用这类工具完成批量产出，流程固定：

1. 路由：按 stage + content_kind + medium + genre + 项目档案选**一个**主方法包
2. 上下文构建：只取本范围已采用对象、相关故事库条目、必要原文、锁定项、检索到的少量方法卡
3. 调用模型：结构化输出（schema = IR 片段）
4. 校验：schema + 方法包规则；失败自动修复重试最多 2 次
5. 产出：ChangeSet(candidate) + StageRun 记录（Agent、方法包版本、模型、token、费用、耗时）

### 5.8 首批方法包清单

| 阶段 | 方法包 | 主要学习来源 |
|---|---|---|
| 输入 | chapter-segmentation、note-grouping | Booko |
| 理解 | story-bible.extract、story-bible.merge、claim.extract | novel-outline、short-drama-novel-analyze |
| 开发 | adaptation.strategy、episode-map.short-drama、original.develop、explainer.plan | short-drama-develop、novel-outline、Toonflow sourceEvents/storySkeleton |
| 剧本 | script.short-drama、script.audio-drama、script.explainer | novel-script、short-drama-write |
| 设计 | design.character、design.appearance、design.location、design.prop、design.style-guide | novel-characters、novel-art、short-drama-assets |
| 导演 | direction.director-plan、direction.blocking | novel-staging、Toonflow directorPlan |
| 分镜 | storyboard.drama.shots、storyboard.explainer.units、storyboard.keyframe-spec、storyboard.audio.drama、storyboard.audio.explainer、storyboard.segmentation | novel-storyboard、short-drama-storyboard、Toonflow storyboardTable/Panel |
| 方法卡 | shot-cards（首批自写 ≥40 张：配方族 + 技法族） | shot-recipes 历史版的分类体系 |
| 编译 | compile.image-prompt、compile.video.<provider>、compile.tts | short-drama-image-prompts、short-drama-video-prompts |
| 审查 | review.coverage、review.continuity、review.fact、review.pacing | short-drama-review、short-drama-breakdown |

### 5.9 评测（方法包与 Agent 的质量门）

- 黄金集：3 部小说素材（公有领域中文小说一篇、古典小说节选、自写原创 3 集），2 份知识素材（公有领域科普文本 + 样例笔记）。
- 评分：结构化指标（覆盖率、规则违例数）+ LLM 评审 + 定期人工抽检（改编忠实度、镜头可用性、对白质量，1–5 分）。
- **Agent 级评测**：任务完成率、审查回路轮数、人工升级率、单任务成本、轨迹检查（是否越权调用工具、是否遵守单写者）。
- 任何方法包或 Agent 定义的变更都必须跑评测；分数回退超过阈值即阻止合并。

---

## 6. 分阶段计划

> 任务编号 `T<阶段>.<序号>`。每个阶段结束有可演示成果和量化验收。

### 阶段 0 · 地基（W1–W5）

| 任务 | 内容 |
|---|---|
| T0.1 | monorepo、CI（lint / 类型检查 / 测试 / 80% 覆盖率门槛）、Docker Compose（PG、Redis、MinIO、Temporal） |
| T0.2 | ADR 001–012 定稿 |
| T0.3 | IR v0.4：Zod 定义、生成 JSON Schema、v0.3 规则迁移为测试、fixture 迁移 |
| T0.4 | **时间线代数库**：顺序键、时长推算、锚点解析、拆/并/插/移操作；属性测试（fast-check） |
| T0.5 | **版本核心**：ChangeSet 应用、冲突检测、锁、采用指针 |
| T0.6 | 模型网关：2 家 LLM 适配、结构化输出 + 修复重试、版本打戳、计费、录制/回放（测试用） |
| T0.7 | 方法包框架：格式、加载、注册、路由、结构化生成工具运行器、评测运行器 |
| T0.8 | 黄金集与评分标准 |
| T0.9 | 工作流骨架：阶段运行工作流（含人工闸门信号）、SSE 事件流 |
| T0.10 | 认证骨架（单租户运行，但全表带 tenant_id） |
| T0.11 | 合规预审：AIGC 标识、声音授权、改编权、模型备案，结论写入 ADR |
| T0.12 | **Agent 运行时核心**：Agent 定义加载、Agent 循环（跑在 Temporal 上）、步数/预算熔断、回放 |
| T0.13 | **工具注册表**：工具 schema（兼容 MCP）、权限范围、副作用等级、审批令牌；首批工具：读 IR、提交 ChangeSet、运行检查器、检索原文 |
| T0.14 | **协作基础**：Task 任务树、Issue、Question 收件箱；制片 Agent 骨架（拆解 + 分派 + 闸门） |
| T0.15 | Agent 追踪：逐步 span、费用归属、轨迹查看页（内部） |

**验收**
- CI 全绿；v0.4 fixture 通过全部检查器
- 时间线操作属性测试 10k 例通过，核心库覆盖率 ≥ 95%
- 制片 Agent 调度研究 Agent，用章节切分方法包，通过工作流端到端跑通（回放模式）
- 中途杀掉 worker 后 Agent 从最后一个完成的步骤续跑
- 越权工具调用被拒绝（测试）；超预算自动暂停并生成 Question

### 阶段 1 · 公司剧本 + 分镜内核（W6–W15）

> 本阶段每项能力由对应角色 Agent 承担（括号内），Agent 通过结构化生成工具产出、经场记/审片回路修正。

| 任务 | 内容 |
|---|---|
| T1.1 | 输入：TXT/EPUB/DOCX/MD/PDF 解析、章节识别、定位、读取覆盖报告 |
| T1.2 | StoryBible（研究 Agent）：分块抽取 → 跨块实体合并（别名消解）→ 原文定位 → 用户确认 |
| T1.3 | 改编开发（开发 Agent）：改编策略、分集地图（每集钩子）、改编决定记录 |
| T1.4 | 原创路径（开发 Agent）：创意简报 → 世界观/人物 → 大纲 → 分集（不写小说正文，直接进剧本）；已有原创稿走改编路径 |
| T1.5 | 剧本（编剧 Agent）：逐集生成、稳定 ID、跨集状态账本（谁知道什么、何时揭示）、按集断点续做 |
| T1.6 | 设计（美术 Agent）：人物/造型变体/地点/道具/风格指南（文字规格；出图在阶段 2） |
| T1.7 | 导演（导演 Agent）：每场导演方案 + 结构化站位 |
| T1.8 | 视觉分镜（分镜师 Agent）：拆镜、受控镜头词表、出场人物与造型/状态、起止状态、方法卡选用、RenderSegment 分组 |
| T1.9 | 声音分镜（声音设计 Agent）：对白、旁白、音效、环境、音乐 cue，锚定 |
| T1.10 | 方法卡 v1：自写 ≥ 40 张，按意图检索 |
| T1.11 | 检查器（场记 Agent 的工具）：结构、引用、按 Rendition 覆盖、连续性（结构化规则 + LLM 复核）、时长合理性、权利门禁 |
| T1.12 | 审片 Agent：输出可定位 Issue，回流到负责 Agent；回路轮数上限与人工升级 |
| T1.13 | 局部重生成：按场/按镜重生成，遵守锁 |
| T1.14 | 导出：分镜包 JSON + 镜头表 xlsx + 台词本 + cue 表 + PDF 分镜册 |
| T1.15 | 最小审阅界面：项目向导、运行进度（按 Agent/任务树展示）、Question 收件箱、剧本查看、镜头表采用/驳回、覆盖报告 |
| T1.16 | 制片 Agent 完整版：整部作品任务树、按集并行、预算分配、闸门编排、失败重派 |

**验收**
- 黄金小说（≥10 章）→ 10 集完整剧本 + 分镜，全程由制片 Agent 调度完成
- 必需节拍 100% 被承载或有已批准决定；未解决的连续性违例为 0
- 人工评分均值 ≥ 3.5/5；人工升级率 ≤ 15%（目标值，阶段中期校准）
- 中途杀进程后可续做；每集、每个 Agent 的成本可查
- 重生成单镜不改动被锁对象；Agent 越权写入被拒（自动化测试）

### 阶段 2 · 分镜专业工作台（W11–W23，前端从 W11 起用模拟 IR 并行开发）

| 任务 | 内容 |
|---|---|
| T2.1 | 布局：左剧本/场次树，中分镜板/表格/时间线，右属性面板 |
| T2.2 | 三视图共享同一状态：镜头卡板、表格行内编辑、时间线（画面轨 + 多声音轨） |
| T2.3 | 编辑操作：拆/并/插/移/删（显式替代关系），撤销/重做 |
| T2.4 | 剧本↔分镜联动：点镜头高亮节拍和台词；列出未承载节拍 |
| T2.5 | 候选与差异：字段级对比、部分采用、锁定 |
| T2.6 | 关键帧生成：图像供应商适配、角色三视图参考、造型一致的提示编译、候选网格挑选 |
| T2.7 | 站位编辑器：2D 俯视图（位置、朝向、视线、180° 轴线），与 BlockingPlan 双向绑定 |
| T2.8 | 连续性面板：问题列表、跳转、指派、解决 |
| T2.9 | 动态预演：画格 + 临时 TTS + 字幕按时间播放 |
| T2.10 | 并发：乐观锁 + 冲突界面 + 在线状态 |
| T2.11 | 个人简化模式骨架（同一数据，隐藏专业控件） |
| T2.12 | **工作台助手 Agent（Copilot）**：对话式修改（"第 3 场改夜景""这镜拆成两镜"），意图路由给负责 Agent，结果以候选差异呈现 |
| T2.13 | Agent 活动面板：当前任务、进行中的 Agent、Issue 回路、费用，可暂停/取消/重派 |

**验收**
- Playwright E2E 覆盖：编辑、拆并、采用、锁定、冲突处理、Copilot 对话修改
- 任意操作后三视图一致（状态层属性测试）
- 动态预演整集播放，时间与时间线一致
- 关键帧角色一致性人工评分 ≥ 3.5/5
- Copilot 修改只产生候选，不越过锁

### 阶段 3 · 音频制作场景 + 个人科普音频闭环（W13–W25，媒体工程从 W13 起做音频引擎）

> 负责 Agent：研究、事实核查、知识编导、声音设计、制作、发行。

| 任务 | 内容 |
|---|---|
| T3.1 | 知识输入：图书 + 笔记导入（Kindle 标注、Markdown/Obsidian、通用 CSV、阅读 App 导出文本），按书归集；区分原文/摘录/个人观点 |
| T3.2 | ClaimGraph：概念/主张/证据抽取、类型标注、核实流程（外部查证需显式开启并标注） |
| T3.3 | 讲解规划：受众、时长、结构（引入 → 按依赖讲概念 → 例子 → 边界 → 总结）、系列拆分 |
| T3.4 | 讲解稿：口语化；每句关联主张；忠实整理 / 允许补充两种模式 |
| T3.5 | 声音分镜：讲解与音频剧；说话轮次、停顿、音效、环境、音乐床、章节；剧集视觉信息→声音表达的转换规则 |
| T3.6 | 声音系统：音色库、角色选角、多音字发音词典、TTS 适配（≥2 家，含 1 个可自部署开源模型）、声音授权记录 |
| T3.7 | 音频制作引擎：逐 cue 生成 → 实测时长 → 按锚点重排 → 多轨时间线 → 音效/音乐库 → 混音（增益、淡入淡出、闪避）→ 响度标准化 → 导出（含章节） |
| T3.8 | 音频编辑界面：波形多轨、cue 编辑、单句重生成、发音修正 |
| T3.9 | RSS 托管：节目/单集管理、RSS 2.0 + podcast 命名空间、媒体托管、目录提交指引（Apple/Spotify/小宇宙）、收录状态 |
| T3.10 | 音频 AIGC 标识：显式（语音提示）+ 隐式（元数据） |
| T3.11 | 抖音企业资质、B站开放平台资质**提前申请**（为阶段 5 准备） |

**验收**
- 笔记 + 一章书 → 10 分钟科普音频；事实类主张全部已核实或已改标为观点
- 响度偏差 ±1 LU 以内；RSS 通过校验，至少 1 个目录收录
- 阶段 1 的 1 集剧本 → 多角色音频剧（含音效/音乐）

### 阶段 4 · 短剧视频制作场景（W24–W33）

> 负责 Agent：制作（编译、提交、回收、对账）、剪辑、审片（成片审查）。

| 任务 | 内容 |
|---|---|
| T4.1 | 视频模型档案：各供应商能力矩阵（时长、参考数、首尾帧、是否带声音）；RenderSegment → 供应商请求编译（方言隔离） |
| T4.2 | 生成编排：提交、轮询、幂等键、超时对账、成本记录、尝试管理、迟到结果归档 |
| T4.3 | 片段审阅：每段候选、入出点选择、调整后重生成 |
| T4.4 | 剪辑合成引擎：片段排序、复用阶段 3 声音引擎、字幕（SRT/压制）、转场、多画幅、母版导出 |
| T4.5 | 制作界面：按集制作看板（段状态）、复用时间线组件 |
| T4.6 | 成片检查：时长差异、台词完整性对照剧本、字幕同步、技术参数（分辨率/帧率/响度） |

**验收**
- 黄金集 1 集分镜 → 成片；台词 100% 出现；字幕偏移 < 100ms
- 成本与尝试全链路可追溯；单段失败重做不影响其他段

### 阶段 5 · 个人科普短视频 + 多平台分发（W30–W41）

> 负责 Agent：分镜师（讲解视觉单元）、美术（配图）、剪辑、发行。发行 Agent 只能准备发布，实际发布必须人工确认。

| 任务 | 内容 |
|---|---|
| T5.1 | DiagramSpec + 模板库：概念卡、流程、对比、时间轴、图表、引用、公式、地图 |
| T5.2 | 讲解视觉分镜：每个讲解单元选择表现方式（图解 / AI 配图 / AI 视频 / 文字卡） |
| T5.3 | 渲染器：模板 → 无头浏览器出帧 → FFmpeg；字幕按实测 TTS 对齐；封面 |
| T5.4 | 多画幅版本（9:16 / 16:9 / 1:1）+ 按渠道生成标题/简介/标签 |
| T5.5 | 发布模块：Release / PublishIntent / PublishAttempt；渠道 OAuth；YouTube API、抖音开放平台、B站（资质核实后）、RSS；小红书/视频号生成辅助发布包；状态轮询；更正/重发流程 |
| T5.6 | 视频 AIGC 标识（显式水印文字 + 元数据）；平台 AI 声明字段（如 YouTube `status.containsSyntheticMedia`） |
| T5.7 | 个人简化界面：导入 → 选形式 → 预览 → 修改 → 发布 |

**验收**
- 一章书 → 3 分钟科普视频；图解数字和标签与规格逐项一致
- YouTube 测试账号发布成功且状态可核验；抖音通道在资质到位后联调
- 其他渠道的发布包内容正确

### 阶段 6 · 规模化与企业化（W37–W47）

| 任务 | 内容 |
|---|---|
| T6.1 | 长篇规模：100 万字以上 → 80 集以上；批量调度、按集检查点、跨集连续性账本检查、性能优化 |
| T6.2 | 成本治理：运行前预估、项目/租户预算上限、高成本阶段审批闸门、草稿用低档模型 |
| T6.3 | 多租户：隔离、角色（负责人/编剧/分镜师/制作/审阅）、阶段级权限、审计日志 |
| T6.4 | 协作：任务指派、镜头评论、审阅流程 |
| T6.5 | 运维：可观测性、备份、供应商故障切换、限流 |
| T6.6 | 安全评审与渗透测试 |
| T6.7 | Agent 规模化：百集并行调度、Agent 级限流与优先级、模型分档自动降级、Agent 评测看板 |
| T6.8 | （可选）对外平台 MCP 服务：让外部 Agent 在权限内操作项目 |

**验收**
- 100 万字小说在预算与时限内完成（阈值在阶段 1 实测成本后设定）
- 租户隔离测试通过；审计记录完整

---

## 7. 排期与并行（基于 8 人团队，属估算）

```
周       1    5    10   15   20   25   30   35   40   45
阶段0   █████
阶段1         ██████████
阶段2              █████████████
阶段3                █████████████
阶段4                            ██████████
阶段5                                  ████████████
阶段6                                         ███████████
```

| 里程碑 | 周 | 可演示成果 |
|---|---|---|
| M0 | W5 | 地基：IR、时间线库、版本核心、方法包框架、模型网关、Agent 运行时 + 工具注册表 |
| M1 | W15 | 制片 Agent 调度多角色 Agent：小说 → 完整剧本 + 分镜（公司内核） |
| M2 | W23 | 专业分镜工作台 + Copilot |
| M3 | W25 | 个人科普音频上线 + 音频剧 |
| M4 | W33 | 短剧成片 |
| M5 | W41 | 个人科普视频 + 多平台分发 |
| M6 | W47 | 企业化可交付 |

关键路径：T0.4 时间线库 → T0.5 版本核心 → T0.12/T0.13 Agent 运行时与工具 → T1.8 视觉分镜 → T2.2 三视图 → T4.4 剪辑合成。

v1.1 相对 v1 整体后移 1 周，用于 Agent 运行时（由 AI/方法工程师 + 1 名后端在阶段 0 并行完成）。

---

## 8. 测试与质量策略

| 层 | 方法 | 门槛 |
|---|---|---|
| 核心库（IR、时间线、版本、检查器、编译器） | TDD 单元测试 + 属性测试 | 覆盖率 ≥ 95% |
| 业务模块 | 单元 + 集成（真实 PG、Temporal 测试环境） | ≥ 80% |
| 模型阶段 | 录制/回放保证确定性；schema 合法性；方法包规则 | 100% 输出可解析 |
| 方法包质量 | 黄金集评测（指标 + LLM 评审 + 人工抽检） | 不低于基线 |
| Agent 运行时 | 单元 + 故障注入（杀 worker、工具超时、模型返回非法输出） | 续跑与熔断 100% 生效 |
| Agent 行为 | 录制/回放轨迹测试；权限越界、单写者、预算上限的负向测试；黄金集任务完成率 | 越权 0 次；完成率不低于基线 |
| 供应商适配 | 契约测试（录制响应）+ 每周真实冒烟 | — |
| 界面 | Playwright E2E 覆盖关键流程 | 关键流程 100% |
| 媒体 | ffprobe 参数、响度、字幕同步测量 | 按各阶段验收 |

风险分级沿用 L0–L4：认证、凭据、支付、发布账号授权按 L4 处理（全面测试 + 安全评审）。

---

## 9. 风险登记

| 编号 | 风险 | 影响 | 应对 |
|---|---|---|---|
| R1 | 长文本改编质量、跨集一致性差 | 高 | StoryBible + 跨集状态账本 + 审查回流 + 评测 |
| R2 | 画面角色一致性 | 高 | 造型变体 + 三视图参考 + 供应商能力档案 + 人工挑选 + 一致性评分 |
| R3 | 成本失控 | 高 | 运行前预估、预算上限、缓存、草稿用低档模型 |
| R4 | 供应商 API 变动 | 中 | 适配层 + 能力档案 + 契约测试 + 多供应商 |
| R5 | 时间线/编辑器复杂度 | 高 | 先做时间线代数库并用属性测试兜底，三视图共用 |
| R6 | 分发资质周期长 | 中 | 阶段 3 提前申请；先上 RSS 与 YouTube |
| R7 | 合规 | 高 | 阶段 0 法务预审；标识、授权、权利门禁内建 |
| R8 | 范围蔓延 | 高 | 阶段闸门 + 不做清单（第 10 章） |
| R9 | 方法包质量无法度量 | 中 | 阶段 0 先建评测框架 |
| R10 | 误用 NC 许可内容 | 中 | 火宝只做 clean-room 学习；provenance 审查 |
| R11 | Agent 循环失控（死循环、反复返工、成本爆炸） | 高 | 步数/轮数/预算熔断；审查回路上限 2 轮后升级给人 |
| R12 | 来源文本提示注入 | 中 | 来源标记为不可信数据；工具权限兜底；高副作用工具需审批令牌 |
| R13 | 多 Agent 结果不可复现、难排查 | 中 | 每步追踪 + 回放；Agent 间只通过结构化对象交流 |

---

## 10. v1 不做清单（YAGNI）

- 3D 预演
- 实时 CRDT 协同编辑（v1 用乐观锁）
- 对接外部平台（Toonflow / 火宝 / Reelbench 导入导出）
- 移动端 App
- 自训基础模型
- 实拍制作管理（通告单等）
- 多语种配音译制

---

## 11. 合规与版权检查点

| 项 | 落地位置 | 阶段 |
|---|---|---|
| AIGC 显式 + 隐式标识（《人工智能生成合成内容标识办法》、GB 45438-2025） | Release 生成、渲染器、音频导出 | 3、5 |
| 平台 AI 内容声明 | 发布适配器 | 5 |
| 声音克隆单独同意 | 声音系统授权记录 | 3 |
| 改编权门禁：来源授权状态不是"已授权/原创"时禁止导出和发布 | 检查器 + 发布模块 | 1、5 |
| 生成式 AI 服务备案 / 模型选型 | 模型网关按区域路由 | 0（预审） |
| 用户来源资料的上传范围告知 | 输入层 | 1 |

---

## 12. 决策记录

2026-11-09 用户确认以下全部按默认值执行：

| 编号 | 决策 | 结论 |
|---|---|---|
| D1 | "自研"边界：基础模型走 API 或自部署开源模型，不自训 | 确认 |
| D2 | 技术栈：TS monorepo + Python 媒体服务 + PG + Temporal | 确认 |
| D3 | 部署区域与模型供应商：国内优先 | 确认 |
| D4 | 团队规模 8 人 | 确认 |
| D5 | 阶段 3 与阶段 2 并行 | 确认 |
| D6 | 产品功能由多 Agent 体系驱动（第 5 章） | 确认（v1.1 新增） |

---

## 13. 现有 V3 资料处置

| 资料 | 处置 |
|---|---|
| `storyboard_platform_blueprint_v3.md` | 移入 `research/`，作需求来源 |
| `contracts/storyboard_package.schema.json` v0.3 | 被 IR v0.4 取代；规则迁入检查器测试 |
| `tools/validate_package.py` | 规则逐条转为 TS 测试用例后归档 |
| `examples/*.json` | 迁移为 v0.4 fixture |
| `reference_skill_catalog.md`、`skills/*` | 方法包编写的学习资料 |
| `platform_adapter_matrix.md` | 归档（外部对接不在范围内）；其中音频/发布 API 的研究结论供阶段 3/5 参考 |
| 根目录重复文件、README 错位 | 去重；`README(4).md` 作为研究包索引 |
| 无版本控制 | 阶段 0 第一步 `git init` |

### 建议的仓库结构

```
camery/
  apps/        web  api  worker
  services/    media-py
  packages/    ir  timeline  versioning  checkers  llm-gateway
               agent-runtime  tools  methods-runtime  compilers  ui
  agents/<role>/agent.yaml
  method-packs/<pack-id>/
  research/    V3 研究资料
  docs/        adr/  plan/
```
