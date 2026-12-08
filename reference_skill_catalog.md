# 分镜平台 V3：真实外部 Skill 研究目录

核查日期：2026-11-09（Asia/Shanghai）。本目录核对 **19 个实际存在的 SKILL.md 入口**：Reelbench 作者的 shuohao-skills 7 个，ZenStory drama-skills 12 个。已只读取得固定提交的入口文件并核对职责；**未安装、未执行、未完成平台集成**，不把说明文档里的能力等同于实测质量。

本文件只包含作者归属、来源链接和本次撰写的分析，不复制第三方 Skill 代码。机器可读目录为 `skills/external_catalog.json`，含逐项输入、输出、限制、来源哈希与核查状态。

## 1. 固定版本与依据

| 原作者仓库 | 固定提交 | 许可证文件标注 | 与用户方向的关系 |
| --- | --- | --- | --- |
| [eternityspring/shuohao-skills](https://github.com/eternityspring/shuohao-skills) | `5612d2a0bd5f19d978c3ee19d1e42840335e3b4b` | Apache-2.0 | 仓库作者直接链接 Reelbench Studio，偏结构化小说改编、剧本、站位与分镜生产包 |
| [zenstory-ai/drama-skills](https://github.com/zenstory-ai/drama-skills) | `3d813c30871b4db5f2387d83bdc3a49db8ce7b2b` | MIT | 分阶段创作、镜头与参考绑定、生产、剪辑和审查 |

许可证描述以固定提交的 LICENSE 为依据；第三方模型、平台账号和输入作品的使用条件需要分别处理。这里不据工具许可证承诺任何小说或图书都能对外改编、发布。

## 2. 适配前必须处理的差异

1. **事实载体不同。**shuohao 以多个阶段 JSON 为主要工作数据，drama-skills 以创作 Markdown 文档为真相。平台应选择统一的已采用数据模型，由适配器生成输入文件，再将外部结果作为候选解析回来；不能让 JSON 和 Markdown 独立改写并互相覆盖。
2. **同职责 Skill 是候选实现。**例如两个 storyboard Skill 不应顺序运行后各自改同一镜头。每个阶段选定一个 owner；另一个可用于替代方案或独立审核。
3. **不把套件默认时长变成行业规则。**shuohao 的切镜、段长和短剧钩子检查属于该套件配置。长知识音频、科普视频、不同视频模型应使用独立制作档案。
4. **来源存在冲突时保守采用。**shuohao README 声称部分资产和分镜帧会实际生成，但本次固定提交的 `novel-art`、`novel-storyboard` 入口明确不出图；后者的 render/export 接收外部已有帧。目录据具体入口记为文本规格与打包能力。
5. **站位交接存在缺口。**官方入口明确 `novel-storyboard` 尚不自动读取 `staging.json`，需要把已采用 blocking 句交接。平台应补结构化桥接，并验证人物/场次映射。
6. **Skill 完成不等于成品完成。**正式分镜、关键帧图片、生成视频、混音成片、下游平台导入，是不同结果状态。

## 3. 逐项目录

### 01. novel-outline

**职责：**原著改编与分集大纲。**来源：**[eternityspring/shuohao-skills / SKILL.md](https://github.com/eternityspring/shuohao-skills/blob/5612d2a0bd5f19d978c3ee19d1e42840335e3b4b/skills/novel-outline/SKILL.md)；Apache-2.0。

- 输入：小说正文；目标集数、时长等改编参数。
- 输出：outline.json；改编说明、人物表、节拍/分集梗概、资产清单；Markdown/HTML评审报告。
- 复用方式：候选改编器；接入统一 Source→AdaptationPlan 对象，复用可机械检查的来源和结构规则。
- 限制：不写完整台词或分镜；输入目前偏小说。 爽点间隔、钩子等短剧规则需按项目配置，不能直接施加给科普。

### 02. novel-characters

**职责：**人物设定与声音方向。**来源：**[eternityspring/shuohao-skills / SKILL.md](https://github.com/eternityspring/shuohao-skills/blob/5612d2a0bd5f19d978c3ee19d1e42840335e3b4b/skills/novel-characters/SKILL.md)；Apache-2.0。

- 输入：小说或短故事；可选 outline.json。
- 输出：人物JSON、Markdown、HTML报告；形象提示词、音色提示词、设定图布局。
- 复用方式：转换到 Character/Appearance/VoiceProfile；将身份、造型与声音选择分开采用。
- 限制：本Skill说明明确不出图。 声音提示词不是已合成音频，也不是任何真实人物声音授权。

### 03. character-refs

**职责：**角色参考图生成与派生。**来源：**[eternityspring/shuohao-skills / SKILL.md](https://github.com/eternityspring/shuohao-skills/blob/5612d2a0bd5f19d978c3ee19d1e42840335e3b4b/skills/character-refs/SKILL.md)；Apache-2.0。

- 输入：角色描述；确认后的角色字段；配置好的图像提供方。
- 输出：asset.json；角色参考PNG；本地报告、派生过期标记。
- 复用方式：参考资产生成适配器；单一正面全身锚点派生其他视角，记录参考依赖。
- 限制：涉及真实生成调用，需要运行环境和提供方；本次未执行。 仅角色参考生成，不含剧本、分镜或成片。

### 04. novel-art

**职责：**场景与叙事道具设定。**来源：**[eternityspring/shuohao-skills / SKILL.md](https://github.com/eternityspring/shuohao-skills/blob/5612d2a0bd5f19d978c3ee19d1e42840335e3b4b/skills/novel-art/SKILL.md)；Apache-2.0。

- 输入：大纲与场景/道具清单；可选 outline.json。
- 输出：art.json；场景/道具状态与一致性锚点；提示词、Markdown/HTML报告。
- 复用方式：转为 Location/Prop/StateVariant，作为分镜可选资产与连续性约束。
- 限制：具体SKILL.md明确不出图，README存在更宽泛说法。 现有检查偏AI短剧资产，科学图表与精确标签需单独规格。

### 05. novel-script

**职责：**完整分集剧本与角色台词本。**来源：**[eternityspring/shuohao-skills / SKILL.md](https://github.com/eternityspring/shuohao-skills/blob/5612d2a0bd5f19d978c3ee19d1e42840335e3b4b/skills/novel-script/SKILL.md)；Apache-2.0。

- 输入：outline.json；可选角色、美术设定；目标剧集范围。
- 输出：script.json；场次与动作/台词节拍流；按角色汇总台词本、时长估算、评审报告。
- 复用方式：接入完整剧本生成与规范化；每条台词带说话人并可导向TTS。
- 限制：不设计镜号、画面提示词或配乐。 语速折算只是估时；真实配音和动作时长仍需回测。

### 06. novel-staging

**职责：**场次开场站位与空间调度。**来源：**[eternityspring/shuohao-skills / SKILL.md](https://github.com/eternityspring/shuohao-skills/blob/5612d2a0bd5f19d978c3ee19d1e42840335e3b4b/skills/novel-staging/SKILL.md)；Apache-2.0。

- 输入：script.json；可选 art.json、outline.json、场景图片。
- 输出：staging.json；可拖动俯视HTML报告；每场开场blocking句。
- 复用方式：独立 BlockingPlan；保存人物位置、朝向、入场状态和空间锚点，再映射至首镜。
- 限制：只规划开场时刻；后续运动归分镜。 官方明确 storyboard 尚不自动读取 staging.json，需新增结构化桥接。 没有场景图时，按设定推测的位置属于暂定。

### 07. novel-storyboard

**职责：**结构化分镜、关键帧计划与生产包。**来源：**[eternityspring/shuohao-skills / SKILL.md](https://github.com/eternityspring/shuohao-skills/blob/5612d2a0bd5f19d978c3ee19d1e42840335e3b4b/skills/novel-storyboard/SKILL.md)；Apache-2.0。

- 输入：script.json；角色/场景参考设定；可选blocking与镜头配方库；目标生成约束。
- 输出：storyboard.json：segment→cut→keyframe；画面和视频提示词、配音对齐单；Markdown/HTML、manifest及逐段生产资料。
- 复用方式：主要分镜候选器；解析为统一 Shot/Panel/RenderSegment，显式映射节拍覆盖和音画对齐。
- 限制：具体SKILL.md明确不产生关键帧图片；render/export消费外部已有帧。 原套件2–5秒切镜、默认15秒段等是其生产档案，不能固定为所有媒介规则。 生产包不等于任意平台原生可导入；需适配器验证。

### 08. short-drama

**职责：**项目路由、制作形态与交付。**来源：**[zenstory-ai/drama-skills / SKILL.md](https://github.com/zenstory-ai/drama-skills/blob/3d813c30871b4db5f2387d83bdc3a49db8ce7b2b/skills/short-drama/SKILL.md)；MIT。

- 输入：创作任务；项目文件与所选阶段。
- 输出：项目配置；按阶段的Markdown文档集合；本地Dashboard与交付清单。
- 复用方式：参考分阶段职责和交付检查；应用内由工作流选择所需技能。
- 限制：不是统一平台API，也不是分镜生成本体。 其五文档为创作真相的约定不能与应用JSON同时作为可独立写入的真相。

### 09. short-drama-novel-analyze

**职责：**长篇原著分析与候选分集。**来源：**[zenstory-ai/drama-skills / SKILL.md](https://github.com/zenstory-ai/drama-skills/blob/3d813c30871b4db5f2387d83bdc3a49db8ce7b2b/skills/short-drama-novel-analyze/SKILL.md)；MIT。

- 输入：小说/长稿文件；章节与材料范围。
- 输出：章节索引；逐章功能提取、剧情单元；改编价值与分集候选。
- 复用方式：长材料接入前置分析；保留来源定位，分集是候选而非章节数直接转集数。
- 限制：只读分析；不写剧本、不建资产、不产媒体。 不替作者批准改编范围，文学功能分析也不等于现实事实核验。

### 10. short-drama-develop

**职责：**故事开发与改编方案。**来源：**[zenstory-ai/drama-skills / SKILL.md](https://github.com/zenstory-ai/drama-skills/blob/3d813c30871b4db5f2387d83bdc3a49db8ce7b2b/skills/short-drama-develop/SKILL.md)；MIT。

- 输入：原创想法、梗概、小说、系列笔记；或已有多集整稿。
- 输出：可追溯改编方案；创作简报、导演阐述、故事引擎；分集地图与交接事实。
- 复用方式：可做原创/改编入口，并把长篇切分与断点续做映射到应用版本。
- 限制：短剧/漫剧写作取向；科普需独立讲解规划器。 已有足够单集剧本可以直接进入下游，不强制补造全部开发资料。

### 11. short-drama-write

**职责：**剧本写作、规范化与定点修改。**来源：**[zenstory-ai/drama-skills / SKILL.md](https://github.com/zenstory-ai/drama-skills/blob/3d813c30871b4db5f2387d83bdc3a49db8ce7b2b/skills/short-drama-write/SKILL.md)；MIT。

- 输入：本集意图或大纲；已有剧本或非规范文本；进入与退出状态。
- 输出：剧本.md；场景ID、动作、对白；VO/OS/SFX/画面文字等生产标签。
- 复用方式：候选剧本写作者或现稿规范化器；场次与对白ID映射到统一 Script。
- 限制：不负责资产、分镜或终审。 原生单集文件范式；全季完整交付需平台索引与逐集覆盖校验。

### 12. short-drama-assets

**职责：**身份、造型、地点与道具状态。**来源：**[zenstory-ai/drama-skills / SKILL.md](https://github.com/zenstory-ai/drama-skills/blob/3d813c30871b4db5f2387d83bdc3a49db8ce7b2b/skills/short-drama-assets/SKILL.md)；MIT。

- 输入：当前剧本；项目视觉方向。
- 输出：视觉设定.md；身份、变体、连续性锁；必要声音方向与未决指代。
- 复用方式：复用身份/变体/瞬态区分，映射到人物、道具、场景状态表。
- 限制：不写图片提示词，不生成媒体。 角色信念和故事语义归写作；镜头姿势与视线归分镜。

### 13. short-drama-image-prompts

**职责：**资产板与关键帧图片提示词。**来源：**[zenstory-ai/drama-skills / SKILL.md](https://github.com/zenstory-ai/drama-skills/blob/3d813c30871b4db5f2387d83bdc3a49db8ce7b2b/skills/short-drama-image-prompts/SKILL.md)；MIT。

- 输入：已采用视觉设定；必要真实参考图；选定提示词语言。
- 输出：图片提示词.md；IMG条目与REF槽位；可复制图像提示词。
- 复用方式：图片规格候选器；将条目、参考用途与冻结正文转换到 ImageSpec。
- 限制：IMG只是提示词条目，不代表图片存在。 不调用图像供应商；实际生图交由执行适配器。

### 14. short-drama-storyboard

**职责：**镜头职责、边界与冻结关键帧。**来源：**[zenstory-ai/drama-skills / SKILL.md](https://github.com/zenstory-ai/drama-skills/blob/3d813c30871b4db5f2387d83bdc3a49db8ce7b2b/skills/short-drama-storyboard/SKILL.md)；MIT。

- 输入：完整当前剧本；必要视觉事实；可选制作时长和节奏档案。
- 输出：分镜.md；SHOT条目：来源、职责、时长、摄影、起点/动作/终点、声音；冻结首帧与可选尾帧提示词、REF/PLAN引用。
- 复用方式：分镜设计与连续性增强器；尤其复用场次覆盖、空间站位、稳定镜号与拆并镜身份。
- 限制：不生成媒体。 PLAN仅是挂图计划，不能冒充真实REF。 原生Markdown需严格解析成应用候选；可读文件不能直接当任意平台项目。

### 15. short-drama-video-prompts

**职责：**模型方言与声音意图编译。**来源：**[zenstory-ai/drama-skills / SKILL.md](https://github.com/zenstory-ai/drama-skills/blob/3d813c30871b4db5f2387d83bdc3a49db8ce7b2b/skills/short-drama-video-prompts/SKILL.md)；MIT。

- 输入：已采用分镜及关键帧；真实参考或挂图计划；目标模型能力档案。
- 输出：视频提示词.md；MOTION与SHOT关联；状态链、参考角色、可复制提示词；按需时间线音乐意图。
- 复用方式：把已批准分镜编译成供应商规格；锁定对白、时长、起止状态与参考用途。
- 限制：不能改分镜边界，也不产媒体。 具体模型方言需要随供应商文档核验。 有音乐意图与声音提示不代表完整音频剧分轨工程。

### 16. short-drama-produce

**职责：**受控媒体执行与任务恢复。**来源：**[zenstory-ai/drama-skills / SKILL.md](https://github.com/zenstory-ai/drama-skills/blob/3d813c30871b4db5f2387d83bdc3a49db8ce7b2b/skills/short-drama-produce/SKILL.md)；MIT。

- 输入：固定的图片/视频/TTS/音乐job；真实参考资产；外部adapter配置和生产授权。
- 输出：媒体文件；任务ID、尝试与运行记录；可查询/取回的异步结果。
- 复用方式：参考任务准备、输入一致性检查、供应商ID先落盘及collect恢复；由平台执行层承接。
- 限制：需要外部凭据、供应商与运行依赖；本次未执行。 原生选择器对视频续接和多镜分组有明确限制，不能假定通用。 原套件逐次生产确认机制应与产品授权模型显式适配，不能静默绕开。

### 17. short-drama-edit

**职责：**片段编排、声音、字幕与成片检查。**来源：**[zenstory-ai/drama-skills / SKILL.md](https://github.com/zenstory-ai/drama-skills/blob/3d813c30871b4db5f2387d83bdc3a49db8ce7b2b/skills/short-drama-edit/SKILL.md)；MIT。

- 输入：实际生成且可读的媒体；已采用分镜和剧本；交付规格。
- 输出：剪辑单.md与CUT条目；成片及中间素材；时长、响度、真峰等测量结果。
- 复用方式：作为后续媒体制作候选；借鉴源片入出点、声音跨切点、台词完整性和混音规格。
- 限制：需FFmpeg/ffprobe及特定叠层运行环境。 输入规格需统一，渲染成功不等于内容正确。 不改写台词或镜头职责；原生面向视频/静态漫剧，不应直接宣称独立音频剧导入。

### 18. short-drama-breakdown

**职责：**参考成片分析与计划对照。**来源：**[zenstory-ai/drama-skills / SKILL.md](https://github.com/zenstory-ai/drama-skills/blob/3d813c30871b4db5f2387d83bdc3a49db8ce7b2b/skills/short-drama-breakdown/SKILL.md)；MIT。

- 输入：有权分析的参考视频或字幕；本项目计划或成片。
- 输出：镜长、集长、对白密度等测量；机制分析与差距；按需参考剧本/分镜还原。
- 复用方式：作为人工评审辅助和已有自有成片的反向校核；测量与内容判断分开。
- 限制：不是原创分镜生成主线。 参考作品还原结果不自动成为可公开复用素材；默认保留在对标范围。

### 19. short-drama-review

**职责：**跨文档与媒体独立审阅。**来源：**[zenstory-ai/drama-skills / SKILL.md](https://github.com/zenstory-ai/drama-skills/blob/3d813c30871b4db5f2387d83bdc3a49db8ce7b2b/skills/short-drama-review/SKILL.md)；MIT。

- 输入：指定范围的当前产物；实际可见媒体或授权观察证据。
- 输出：审查问题、位置、证据、影响、负责人；APPROVE/REVISE/PROVISIONAL等结论。
- 复用方式：分镜完成度、连续性、提示词边界和交付质量审核；问题回给拥有该对象的阶段。
- 限制：不修改受审源文件，不提交生产任务。 缺失或未查看媒体需标未知；不能由文件存在推断画面、口型和混音质量。

## 4. 推荐组装方式（本平台的建议设计）

| 平台职责 | 可复用候选 | 需要的平台封装 |
| --- | --- | --- |
| 原创与原著开发 | short-drama-develop、short-drama-novel-analyze、novel-outline | 原创/改编模式、来源定位、整季范围与覆盖 |
| 完整剧本 | novel-script 或 short-drama-write | 统一场次与台词ID、跨集状态、逐集完成清单 |
| 角色/场景/道具 | novel-characters、novel-art、short-drama-assets | 资产身份、造型、状态和真实文件的独立版本 |
| 空间调度 | novel-staging | staging.json→统一BlockingPlan→逐镜空间约束 |
| 核心分镜 | novel-storyboard 或 short-drama-storyboard | 剧本要素全覆盖、Shot/Panel/RenderSegment分层、稳定ID |
| 关键帧与参考图 | short-drama-image-prompts、character-refs | 计划槽位与真实资产区分、图像执行和采用 |
| 目标模型交付 | short-drama-video-prompts、novel-storyboard export | 目标能力档案、字段转换、缺失项提示、可导入检查 |
| 执行与素材回收 | short-drama-produce | 外部任务ID、超时对账、重试、成本、结果回填 |
| 成片与校核 | short-drama-edit、short-drama-review、short-drama-breakdown | 字幕与配音完整性、真实媒体检查和各平台交付规格 |

### Skill 注册与运行

建议每个外部 Skill 记录：仓库、固定提交、许可证、入口、支持模式、输入/输出适配器、模型档案、所需工具、资源限制、外部调用类型、质量检查及失败语义。运行过程为：选定版本与范围 → 形成输入快照 → 在隔离工作目录执行所选阶段 → 解析候选 → 结构检查与内容审阅 → 采用 → 导出。

首轮无需把19项全部装进每次上下文。按当前阶段加载一个负责 Skill 及所需引用文件，资源准备可以并行，修改与采用以对象版本串行推进。外部 Skill 的工具权限是输入给平台的需求，不是自动取得全部权限。

### 关键分镜对象

建议保留：剧本场次、动作/台词节拍、导演方案、空间站位、单镜头、关键帧、参考图、生成片段、音频事件、供应商请求与生成结果。将 `source_span/scene_id/beat_ids` 映射到每个镜头；镜头拥有自己的 `start_state/action/end_state`，生成片段可以承载一个或多个镜头，二者不可混为一行。

平台应允许整集、整部作品批量完成，同时以场次或剧集作为恢复与复核单位；不能因采用分批执行就把“完整剧本/完整分镜”降级为只交第一集样例。

## 5. 仍需新建的能力（不冒称现成 Skill）

| 拟建能力 | 为什么上述19项尚不足 |
| --- | --- |
| 科普来源与事实约束 | 小说规则不能区分现实证据、作者观点、个人笔记和情景演绎 |
| 科普完整脚本 | 需要围绕讲解目标、概念顺序、例子和受众组织内容，不能强套短剧钩子 |
| 声音分镜 | 需要声场、说话轮次、旁白、停顿、音效、环境声、音乐、分轨与时长；已有TTS/视频声音提示只覆盖部分 |
| 通用分镜转换器 | 不同套件和平台没有共同的原生项目格式，需要稳定ID、类型与版本映射 |
| 下游导入预检 | 要记录支持/不支持的字段，并做实际导入与回读验证，生产包不自动等于原生工程 |
| 个人内容分发 | 账号授权、平台上传、审核回执、RSS与重试不是上述创作Skill已经提供的完整能力 |

声音分镜应与视觉分镜共享剧本和时间关系，但允许没有景别、机位或关键帧的纯音频单元。需要输出可执行的角色台词、声音身份引用、轨道、时间、增益、淡入淡出和混音约束，并按具体音频制作工具适配。

## 6. 其他已核实的参考与平台补充

[eternityspring/reelbench-skills](https://github.com/eternityspring/reelbench-skills) 的官方 README 列出 `video-shots`、`video-sync` 等。前者从已有成片分析镜头，后者把视频与镜头数据并排呈现，可用于自有样片的分析和验收；本目录只核对仓库说明，不将它们计入上述固定提交的19个入口。

Toonflow 的工作流、画布对象与工具接口，以及火宝短剧的分镜数据和服务接口，由本次平台审计单独给出。它们应进入“目标平台适配矩阵”，不能仅因项目也使用分镜就假设数据天然兼容。

另核实原作者历史版本的 shot-recipes：1 个 Skill 配合 71 张独立镜头方法卡，包含配方与技法两族。它已经从当前仓库移出，当前维护地址尚未确认，作为固定版本的可选方法资源评估，不增加上述 19 个当前入口的计数。详细版本、计数与适配边界见 `skills/shot_recipes_reference.md`。

## 7. 核查方法与边界

- 使用原作者GitHub仓库、固定commit的Raw入口文件及LICENSE；保留入口文件SHA-256供复核。
- 当前主分支网页和搜索索引可能与固定提交不同。尤其 drama-skills 搜索摘要仍有11项说法，本次实际取到12项入口。
- 未运行脚本、模型、自测或生成任务；质量门数量和工具能力属于源码/说明声明，不能写成我方已经通过的验证。
- 本目录中的平台封装、统一模型、声音分镜与科普能力是本次建议，不是外部项目已完成的集成承诺。
