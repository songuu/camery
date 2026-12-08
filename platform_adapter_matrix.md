# 分镜平台与音频制作平台适配矩阵 · V3

核查日期：2026-11-09。范围：将本产品的完整剧本、视觉分镜与声音分镜交接到 Toonflow、Reelbench、火宝及音频制作工具。本文保留用户要求的完整功能目标；“已有能力”和“我方需开发适配”分别列明。本轮为官方公开文档、源码及页面只读核查，未执行平台导入或付费生成。

## 1. 对接关系与证据强度

| 对接目标 | 已确认的原生入口 | 我方应开发的适配 | 当前不能直接承诺的部分 |
| --- | --- | --- | --- |
| Toonflow | 官方 MCP 支持应用/画布定位、节点能力发现、节点与连线操作、工作区文件；具体工具以实时 schema 为准 [T1] | 按目标生成路线创建真实文本/媒体节点与引用，回读核对，记录我方 ID 与节点 ID | 不存在本轮已验证的“任意 Storyboard JSON 直接导入”；不能自造画布文件冒充原生格式 |
| 火宝 Huobao | 固定源码具备分镜 GET/POST/PUT 及项目/剧集/资产接口 [H1–H4] | 将我方单镜头编译为目标生成段，建立项目与资产绑定，POST 后补齐 PUT 字段 | 该 CRUD 不覆盖所有数据库媒体列；完整参考图/首尾帧需要额外接口或桥接；没有已验证通用分镜交换包 |
| Reelbench Studio | 官网确认小说/创意→大纲→人物、美术、剧本→分镜→媒体制作 [R1] | 取得对应许可与导入协议后建立桥接；此前保留完整包与人工交接 | 公开页面未给出稳定第三方 storyboard/soundboard 导入 API；不能把开源 Skill 格式当商业 Studio 的已接入 API |
| shuohao-skills | 公开 Skill 使用 outline/cast/art/script/staging/storyboard 等文件与制作包 [S1] | 采用经过审阅的技能与字段映射，输出目标 Skill 可读文件，运行时绑定版本与验证器 | staging→storyboard 尚有手工传递开场调度句的边界；有文件规范不等于已完成商业 Studio 导入 |
| ElevenLabs Studio API | `POST /v1/studio/projects` 的 `from_content_json` 接受章节、块和带 voice_id 的文本节点 [A1] | 声音分镜中的旁白/对白映射为章节与配音节点，绑定声音、发音词典并保存项目回执 | 该输入示例不证明任意音乐、音效、声像、重叠时间线均可无损导入 |
| Wondercraft | 官方支持 `[Speaker]: text` 形式的脚本导入；段落成为 clip [A3] | 导出按人物分段的口语稿与制作说明，回读或人工核对说话人、顺序 | 未确认通用 Soundboard JSON 导入；Convo 仅两位说话人，Standard 可多位 |
| 音频工程交付 | 本产品可自行定义带素材、cue 和时间安排的交付包 | 生成台词本、分轨素材、cue sheet、时间线与混音说明；按目标工具添加专用桥接 | 自定义 JSON/CSV 只属于本产品格式，必须有目标导入器才能称为直接导入 |

上述“可开发适配”表示已有可依据的入口，不表示本次已经完成集成。完整交付必须包括目标平台回读或核验，不能用单次 HTTP 成功代替导入完成。

## 2. 中立分镜与目标平台数据不能强行等同

| 本产品对象 | 目标中的可能表示 | 必须保存的映射 |
| --- | --- | --- |
| SceneOccurrence：剧本的一次场次 | 平台场景资产、集内片段或章节 | 场次 ID 与场景资产 ID 分开；同一场景可多次出现 |
| Shot：一次连续镜头 | 单镜头节点，或生成段 description 里的子镜头 | 镜头 ID、顺序、在目标段内的起止位置 |
| Panel：首帧/关键画面 | 图片节点、参考图、首尾帧输入 | 图片版本、用途、参考顺序、文件校验值 |
| AudioCue：对白/旁白/环境/音乐/音效 | 配音节点、音轨 clip、声音说明字段 | cue ID、角色、文本版本、计划时间与实测时间 |
| RenderSegment：一次媒体生成输入 | 一个视频节点或一行 storyboard | 承载哪些 Shot/Cue、目标能力与编译规则版本 |
| Revision：我方采用版本 | 目标项目/节点/文件的一个状态 | 源版本、目标 ID、写入回执与回读结果 |

生成段长短由目标模型、制作方式和实际内容共同决定。8–15 秒或 2–5 秒等约束来自特定 Skill/模型方案，不作为本产品对所有镜头和音频的全局限制。

无法原生表示的内容保留在旁车文件（sidecar）和差异清单里；这保证原始创作信息不丢失，但不等于目标编辑器已经能操作这些字段。

## 3. Toonflow：以官方 MCP 建立直接桥接

固定源码版本：`6086cdffceb704a632eca143dd16cd461a78cdac`。当前项目标示 MIT；具体复用文件保留其许可和署名要求。[T1–T3]

建议导入顺序：

1. 使用 `getAppState` 确认连接、工作区和目标画布。
2. 读取 `getCanvas`、节点类型和节点工具能力，按实时 `tools/list` schema 编译调用。
3. 上传已采用资产；创建正式脚本/分镜文档及真实引用节点。
4. 按选定模式创建制作单元，并连接正确资产与参考顺序。
5. 回读节点、文档与连线，核对镜头、台词、时长和素材。
6. 保存 canonical ID ↔ node ID、目标工作区、版本与回执。

v118 workflow 的分镜按“场→片段→镜”组织；单镜表含序号、画面、时长、景别、运镜、台词、音效。[T2]

- 文本多参考路线：一个确认片段可含多个单镜，对应一个视频制作单元；不强制先有分镜图。
- 首帧路线：每个单镜对应独立制作单元，首帧表达真实起始状态；是否支持尾帧由目标能力决定。

画布操作依赖已连接前端。打开中的文档应走 `writeDocument` 并携带 `expectedText` 等并发保护；不能直接改画布源文件绕过编辑器。工作区 ZIP 导出属于文件归档，不是通用分镜互换协议。

3D 导演节点可用于预演与关键帧，但其内部私有工具不能当作公开 MCP 工具名使用。音频节点可处理单项音频生成，完整音频剧的排演、混音和分发仍由我方声音分镜与制作流程组织。[T3]

## 4. 火宝：基于固定源码接口实现导入

固定版本：`b48e6b2312166e25b1ff141832d2e82e5d63c142`，2026-11-05。源码接口统一挂载 `/api/v1`。[H1]

### 4.1 接口与顺序

| 阶段 | 已核实源码入口 | 实施注意 |
| --- | --- | --- |
| 建立工程 | `/dramas`、`/episodes`，以及角色/场景/道具路由 | 保存目标 ID，先建立与当前集的关联 |
| 写入分镜基础行 | `POST /storyboards` | 保存 episode_id、storyboard_number、title、description、scene_id、duration 与角色/道具绑定 |
| 补齐详细字段 | `PUT /storyboards/:id` | 写景别、角度、运镜、地点、时间、氛围、结果、图像/视频提示词、音乐/音效说明等 |
| 核对导入 | `GET /episodes/:episode_id/storyboards` | 核对数量、顺序、时长、文本与绑定；不能只核对创建返回 |
| 后续成片 | `POST /merge/episodes/:id/merge` | 源码挂载含 `/merge` 前缀；返回 processing/merge_id 后另查询状态 |

此处为省略统一 `/api/v1` 前缀的路径。它们是审计版本的应用路由，不是厂商承诺长期稳定的公共托管 API。实现时应加适配版本与能力检测。

### 4.2 分镜语义差异

火宝的 `storyboard-breaker` Skill 将一个 storyboard 定义为一个视频生成段，内部可以含多个子镜头。子镜头及台词写在 description 中，数据库行并没有我方所需的独立子镜头对象。[H2–H4]

因此适配器需要：

- 保留我方完整 Shot 与 AudioCue；按目标能力组装 RenderSegment。
- 将子镜头、对白与动作编译为目标 description/video_prompt。
- 将角色、场景、道具 ID 映射为目标项目内真实 ID。
- 用旁车文件保留逐镜头结构、来源、版本和声音时间线。
- 对目标修改进行对账；不能假设 description 可无损反解析回原始结构。

数据库虽然有首帧、尾帧、参考图等列，但分镜 POST/PUT 路由只开放其中一部分。完整媒体引用导入还需核对上传、任务接口或增加桥接扩展。[H2–H3]

`save_storyboards` 是 Agent 内部工具，和 REST CRUD 的行为不同。其 `replace_existing` 路径会替换旧分镜，不能拿它实现保留人工修改的版本合并。[H5]

### 4.3 音频与许可

火宝有角色参考音色上传，以及 bgm_prompt、sound_effect 字段；这些证据支持视频生产中的声音参考，不足以证明完整声音分镜项目导入。[H6]

根 LICENSE 为 CC BY-NC-SA 4.0。商业复用或改造仓库及其 Skill 应取得相应授权或独立实现；不能按宽松商业开源许可处理。[H7]

## 5. Reelbench Studio 与公开 Skill 的关系

官网公开说明其工作流包括导入小说或创意、改编大纲、人物/美术/剧本、分镜、按段排队生成图像与视频；每阶段可编辑或重做，人物与场景通过参考图维持一致性。FAQ 将工作台描述为 shuohao-skills 的界面升级并调整提示词。[R1]

这些说明可作为工作台交互与素材引用设计参考。本轮未取得商业 Studio 源码，也未找到公开稳定的第三方分镜导入契约。因此：

- shuohao-skills 的公开 JSON/制作包适配，可作为独立工程工作推进。
- 商业 Studio 的直接导入，需要获得版本对应的协议、代码或受许可插件入口再验证。
- 无已确认入口时，交付完整分镜包与导入说明，标记目标集成待完成；不得显示“已导入成功”。

官网条款生效日期为 2026-10-04，明确区分 Lifetime 与 Reseller：[R2]

| 版本 | 页面列明的使用范围 | 架构含义 |
| --- | --- | --- |
| Lifetime | 购买者本人机器上的该档程序使用许可 | 不能直接推断可托管给公司平台用户使用 |
| Reseller edition | 可部署、修改、经营一个自有站点并供其用户使用 | 可以作为商业桥接洽谈路径，仍需对应版本与具体条款 |
| 通用限制 | 禁止再售、分许可、公布或分发源码、账号与下载链接 | 源码交付不等于任意再分发许可 |

## 6. 音频分镜的实际导入路径

### 6.1 ElevenLabs Studio API

当前正式 API 提供 `POST /v1/studio/projects`，`from_content_json` 为章节列表，章节内含 blocks，block 内有包含 voice_id、text、type 的节点。[A1]

建议映射：Episode/音频章节 → chapter；对白或旁白段 → block；角色声音 → voice_id；采用文本 → tts_node.text。固定声音与文本版本，并保存 project_id 与后续转换结果。

这可实现结构化叙述与多角色文本交接。音乐、环境声、声像、重叠对白和精确混音自动化仍需按当前接口逐项验证；未原生覆盖的 cue 应由我方制作层处理或另行交接。

更新接口与创建接口分别管理，不把整个项目更新当成自动保留目标端所有人工改稿的保证。[A2]

### 6.2 Voiceover Studio CSV 是历史兼容参考

官方 Voiceover Studio 文档注明 2026-05-15 sunset，并引导新项目使用 ElevenCreative Studio。[A4] 因此该旧文档里的 `speaker,line`、可选 start_time/end_time，只作为历史兼容格式和通用台词本导出的参考。

不能依据旧文档承诺 2026-11 的新 Studio 原生支持相同 CSV 导入，也不能把这一格式作为当前首选平台集成路径。

### 6.3 Wondercraft

官方文档允许粘贴 `[Speaker]: text`，每段形成音频 clip。Standard 可多位说话人；Convo 仅两位。[A3]

建议导出按说话人和段落组织的稿件，并保留我方声音分镜包。该文本路径不证明音乐、音效与时间线同步导入，完整制作还需另行编排。

## 7. “完整导入”的验收定义

一个适配器应报告：完整保留、转换后保留、仅旁车保存、需要用户处理、目标不支持这五类结果。

至少核对：

1. 集、场次、镜头或声音段的数量、顺序和稳定 ID 映射。
2. 台词逐字一致，角色/说话人正确，必要的屏幕文字与事实来源保留。
3. 资产真实存在、采用版本正确、参考顺序一致。
4. 计划时长、生成实测时长和目标时长区分。
5. 目标端能继续编辑或制作，差异项与缺口清楚展示。
6. 修改后复用旧映射，避免重复创建；旧任务不能覆盖新采用版本。
7. 导入、媒体生成、成品采用和公开发布分别保存状态。

产品目标是实现这些直接交接能力；本次文件交付的是可据此开发和验收的架构，不把已有平台能力直接写成我方已经上线功能。

## 8. 官方资料

### Toonflow（固定 commit 6086cdffceb704a632eca143dd16cd461a78cdac）

- [T1] [官方 MCP 文档](https://github.com/HBAI-Ltd/Toonflow-app/blob/6086cdffceb704a632eca143dd16cd461a78cdac/packages/mcp/README.md)
- [T2] [v118 分镜表](https://github.com/HBAI-Ltd/Toonflow-app/blob/6086cdffceb704a632eca143dd16cd461a78cdac/packages/skills/v118workflow/references/storyboardTable.md)；[制作单元](https://github.com/HBAI-Ltd/Toonflow-app/blob/6086cdffceb704a632eca143dd16cd461a78cdac/packages/skills/v118workflow/references/storyboardPanel.md)
- [T3] [官方仓库](https://github.com/HBAI-Ltd/Toonflow-app)；[音频节点](https://github.com/HBAI-Ltd/Toonflow-app/blob/6086cdffceb704a632eca143dd16cd461a78cdac/packages/nodes/audioGenerationNode/readme.md)

### 火宝（固定 commit b48e6b2312166e25b1ff141832d2e82e5d63c142）

- [H1] [路由挂载](https://github.com/chatfire-AI/huobao-drama/blob/b48e6b2312166e25b1ff141832d2e82e5d63c142/backend/src/index.ts)
- [H2] [分镜 REST 路由](https://github.com/chatfire-AI/huobao-drama/blob/b48e6b2312166e25b1ff141832d2e82e5d63c142/backend/src/routes/storyboards.ts)
- [H3] [数据结构](https://github.com/chatfire-AI/huobao-drama/blob/b48e6b2312166e25b1ff141832d2e82e5d63c142/backend/src/db/schema.ts)
- [H4] [分镜 Skill](https://github.com/chatfire-AI/huobao-drama/blob/b48e6b2312166e25b1ff141832d2e82e5d63c142/backend/workspace/skills/storyboard-breaker/SKILL.md)
- [H5] [分镜 Agent 工具](https://github.com/chatfire-AI/huobao-drama/blob/b48e6b2312166e25b1ff141832d2e82e5d63c142/backend/src/agents/tools/storyboard-tools.ts)
- [H6] [角色与声音上传](https://github.com/chatfire-AI/huobao-drama/blob/b48e6b2312166e25b1ff141832d2e82e5d63c142/backend/src/routes/characters.ts)
- [H7] [LICENSE](https://github.com/chatfire-AI/huobao-drama/blob/b48e6b2312166e25b1ff141832d2e82e5d63c142/LICENSE)

### Reelbench 与声音制作

- [R1] [Reelbench Studio 官方首页](https://studio.reelbenchai.com/)，本轮浏览器只读核查。
- [R2] [Reelbench Studio 条款](https://studio.reelbenchai.com/terms)，页面生效日期 2026-10-04。
- [S1] [shuohao-skills 官方仓库](https://github.com/eternityspring/shuohao-skills)。
- [A1] [ElevenLabs 创建 Studio 项目](https://elevenlabs.io/docs/api-reference/studio/add-project)。
- [A2] [ElevenLabs 更新 Studio 内容](https://elevenlabs.io/docs/api-reference/studio/update-content)。
- [A3] [Wondercraft 多说话人脚本导入](https://support.wondercraft.ai/articles/2846305404-import-and-edit-own-script-with-one-or-more-speakers)。
- [A4] [Voiceover Studio 历史文档与迁移说明](https://elevenlabs.io/docs/eleven-creative/audio-tools/voiceover-studio)。
