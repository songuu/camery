# Remotion / FFmpeg 接入可行性与职责划分

日期：2026-11-21。状态：调研结论已形成，主代理文档自查完成；最终独立复核受工具限制未完成。范围：接入可能性、架构落点、前置和验证顺序；不安装依赖、不运行渲染、不启动开发、不改既有排期。

Camery基线：`b497a9b9978ba490f047db0ffeb996329aa0f1fa`加当前在途改动。Remotion研究版本：已核对的最新release `v4.0.545`（2026-11-18），tag指向`f587adbd69c04c051fb2bd69ce23ae99d23d8634`。FFmpeg依据官方当前文档；官网文档随开发版本更新，本报告没有选定或安装生产二进制。

事实、建议和待验分别表述：官方能力不等于Camery已经接通；源码/测试文件存在不等于本轮运行通过；未做性能、编码质量、目标编辑器或断网部署实测。

## 1. 结论

**推荐先落实原生FFmpeg/ffprobe媒体基础，再按模板价值引入可选Remotion worker与Player。两者共用Camery的IR、素材、任务和版本体系。**

- **FFmpeg：既定方案，优先实施基础能力。** [ADR-010](../adr/010-media-processing.md)已选FFmpeg和Python媒体服务，覆盖声音实测、抽帧、静帧运镜、拼接及动态分镜导出。
- **Remotion：条件采用的模板合成候选。** 与TypeScript/React方向相容，适合字幕排版、图文讲解、栏目片头、知识图表和可参数化视频；主要承接T5.5既定的无头Chromium模板渲染职责。
- **首版不需要引入通用剪辑器。** Studio保持前期、镜头与粗剪预览；剪映/FCPXML/EDL/OTIO等工程交接继续独立交付。知识工坊可使用模板生产成片。

| 场景 | 首选路径 | 引入Remotion的增量价值 |
|---|---|---|
| 探测时长、代理、缩略图、尾帧、音轨提取 | FFmpeg/ffprobe | 基础操作无需浏览器渲染 |
| 已有镜头按采用区间组装粗剪 | FFmpeg受控recipe | 只有需要复杂标注/布局时才增加模板层 |
| 固定受众的旁白配图栏目 | 简单版FFmpeg；复杂版Remotion | 统一大字字幕、人物/年代卡、章节标题、横竖屏版式 |
| 图表、知识讲解、图文动画、多规格栏目 | Remotion模板 + FFmpeg素材准备/验收 | React组件复用与参数化布局 |
| 剪映/PR/达芬奇可编辑项目 | 现有exporter计划 | MP4和React composition均不能替代工程格式适配 |

对于此前[固定老年受众场景](2026-11-18-story-studio-review.md)，Remotion的价值在于稳定表达和可复用版式。字幕、语速、画面运动及观看设备仍按实际群体试验，渲染工具本身不会验证内容是否准确、清楚或受欢迎。

## 2. 当前架构已经具备什么

| 当前依据 | 已有事实 | 接入仍缺 |
|---|---|---|
| [ADR-010](../adr/010-media-processing.md)、[主计划](../plan/implementation_plan_v2.md) | FFmpeg/Python媒体服务为已确认设计；Chromium在工坊阶段增加 | 当前没有`services`目录、媒体服务镜像或原生FFmpeg调用实现 |
| [IR包](../../packages/ir/package.json)、[schema](../../packages/ir/src/schema.ts) | IR已到`0.8.0-draft`；有旁白、AudioCue、素材版本、ShotTake及区间 | 渲染适配要绑定实际schema/正式快照，不能复用旧版本假设 |
| [精确时间](../../packages/timeline/src/time.ts)、[resolveTimeline](../../packages/timeline/src/resolve.ts) | BigInt有理数时间、rendition/episode投影和spans已有 | 渲染计划编译、帧量化、音轨与字幕映射 |
| [项目媒体投影](../../packages/server/src/projects/read-projection.ts)、[应用](../../packages/server/src/projects/application.ts) | 权限/候选/正式读取可复用；`canReadMedia:false`，媒体读取仍报`ASSET_NOT_READY` | 生产素材归档、用途授权和字节读取；IR的ready字段不证明可播放 |
| [durable](../../packages/durable/README.md) | 任务、步骤、租约/fence、取消和恢复基础已有 | 原生进程/浏览器宿主、资源限制、产物验收和发布装配 |
| [Web依赖](../../packages/web/package.json)、[API镜像](../../deploy/Dockerfile.api) | React/ReactDOM 19.3.1；API为固定digest的Node 24.22.2 Bookworm slim镜像 | 无Remotion依赖或浏览器安装步骤；技术方向相容不等于运行环境已经兼容 |

本轮在packages、deploy和根依赖/锁文件中未发现Remotion、FFmpeg或ffprobe的运行接入。IR文件检查只覆盖其声明范围；[IR说明](../../packages/ir/README.md)没有把哈希检查当作真实媒体探测。

## 3. 已核对的外部能力与限制

### 3.1 FFmpeg：服务端原生进程优先

1. `ffprobe`可输出机器可读的容器/流/帧信息；未知时长、缺少音轨、旋转和时基必须显式处理。[ffprobe文档](https://ffmpeg.org/ffprobe.html)
2. `-progress`可提供结构化进度；完成进度或退出0均不能独立证明产物合格。`-ss`与stream copy不能承诺任意位置逐帧精切；CFR处理可能复制/丢弃帧。[FFmpeg CLI](https://ffmpeg.org/ffmpeg.html)
3. concat demuxer要求流、codec、timebase等相容；不同规格素材应选择适当解码/转换路径，不直接把文件名列表当可安全拼接输入。[格式与concat](https://ffmpeg.org/ffmpeg-formats.html#concat-1)
4. 有裁切、缩放、混音、响度及字幕滤镜；trim本身不自动重置时间，subtitles依赖libass。构建时必须核对所需滤镜和字体能力。[滤镜文档](https://ffmpeg.org/ffmpeg-filters.html)
5. 协议白名单能减少输入协议，但不能代替文件系统/进程隔离。用户提供的URL、路径或filtergraph不直接进入执行器。[协议文档](https://ffmpeg.org/ffmpeg-protocols.html)

**建议：**复用规划中的`services/media-py`承载原生FFmpeg调用；API负责授权和调度，不在HTTP请求中长时间编码。首批只支持探测、缩略图、代理、音轨提取及一个有限的合成recipe，不增加通用滤镜编辑语言。

`ffmpeg.wasm`保留为以后小文件、本机浏览器预处理选项；当前不作为团队生产主链。官方项目说明了浏览器资源及性能限制，本轮不把其旧benchmark推算成Camery性能。[项目FAQ](https://ffmpegwasm.netlify.app/docs/faq/)、[性能说明](https://ffmpegwasm.netlify.app/docs/performance/)

### 3.2 Remotion：受控React模板与预览

- **服务端能力：**使用bundle、composition选择与`renderMedia`组成渲染流程；Player用于交互预览。renderer API调用应显式传参，不能依赖CLI配置自动生效。[renderer](https://www.remotion.dev/docs/renderer)、[Player](https://www.remotion.dev/docs/player)、[服务端渲染](https://www.remotion.dev/docs/ssr)
- **部署：**渲染涉及浏览器、原生组件、共享库和字体；官方要求受支持的系统，Alpine不在支持范围。现有Bookworm方向相容，但应使用独立、可选的渲染镜像，锁定依赖并实测。[系统要求](https://www.remotion.dev/docs/)、[Docker部署](https://www.remotion.dev/docs/docker)
- **自身编码链：**Remotion 4含平台compositor及FFmpeg相关组件，不能假定复用media-py安装的那个二进制。两个执行器各自固定工具链及许可清单；不依赖旧版`ffmpegExecutable`/`ensureFfmpeg`覆盖方式。官网renderer目录仍可能出现历史API名称，实施时按固定版本支持情况核对。
- **时间与一致性：**Remotion使用帧驱动和number型fps；不能将其等同于Camery的Rational时间语义，也不应宣称仅支持整数fps。同一个composition用于预览与导出有复用价值，但字体、codec、媒体解码和浏览器差异仍需回归。
- **客户端渲染：**当前`@remotion/web-renderer`已被官方标为stable，自v4.0.491起；仍有HTML子集、WebCodecs和浏览器支持边界，并会发送渲染遥测。此路径不作为私有化离线默认方案，Player预览与浏览器导出要分开选择。[web-renderer](https://www.remotion.dev/docs/web-renderer)、[遥测](https://www.remotion.dev/docs/telemetry)
- **OTIO：**已有导入/导出方向，但包含实验性codemods和Agent Skill流程；文字、动画或音频可能转为预渲染素材。不能据此承诺Camery/剪映/PR工程无损往返。[OpenTimelineIO](https://www.remotion.dev/docs/opentimeline)

**建议：**先实现一个经过审核的栏目模板，接收纯数据props，不让最终用户上传任意React代码或执行任意脚本。模板编译在构建阶段完成，任务固定模板bundle摘要；生产执行不临时安装npm包或从互联网下载字体。

## 4. 建议接入架构

```mermaid
flowchart TD
  IR[已采用IR快照 / ShotTake / AudioCue] --> C[时间线投影与渲染计划编译：待实现]
  C --> P[不可变RenderPlan：派生数据]
  P --> D[现有授权 / durable / 预算与配额]
  S[共享素材服务：待实现] --> F[media-py / 原生FFmpeg]
  S --> R[可选Node / Remotion worker]
  D --> F
  D --> R
  P --> V[可选Remotion Player预览]
  F --> Q[探测 / 解码 / 时间与内容检查]
  R --> Q
  Q --> A[共享归档 / 回执 / 资产或预览登记]
  IR --> E[独立工程导出：剪映 / FCPXML / EDL / OTIO]
```

图是建议职责，未标为已有生产服务。Remotion worker可部署为同一安装包里的独立进程/容器，不要求额外云平台、Redis、另一套数据库或工作流引擎。Comfy继续生成媒体；BeefTV保留外部工作区职责；二者均不替代渲染器的时间线和产物验收。

### 4.1 一个派生计划，两个执行适配器

建议的RenderPlan至少固定：租户/项目与用途、schema和snapshot版本、rendition/episode、采用素材的ID/revision/hash、来源区间/播放速率/音轨策略、字幕和模板版本、输出宽高/fps/codec/色彩/采样率，以及compiler/执行工具链摘要。具体schema在实施任务中定义，本报告不提前增加IR字段。

- 计划从现有IR和时间线编译，不独立编辑；用户修改仍回到候选/采用流程。允许草稿预览时明确固定草稿版本，不冒充正式快照。
- 资产引用不包含任意外部URL、凭据或用户路径。宿主按用途授权并封存输入，执行时才映射到受控staging或受限素材网关；同哈希不授予跨项目读取权。
- 时间保持有理数到输出边界，再按同一规则将端点映射到帧；采用半开区间，字幕、音频和画面共享边界。不能分别四舍五入每段时长后累加，也不把30000/1001静默改为30。
- 首个输出规格可选择明确的整数fps以缩小验证面，源VFR和非整数帧率保持原始事实。新增输出帧率必须通过独立量化/长片漂移验收；未知媒体时间返回缺口。
- 可缓存的身份绑定固定输入、模板、recipe和工具链；签名URL有效期不作为素材身份。同样参数不承诺跨硬件/版本逐字节一致。

### 4.2 每种交付明确最终合成与编码责任

| 路径 | 画面/编码责任 | FFmpeg额外处理原则 |
|---|---|---|
| FFmpeg-only | media-py的受控recipe完成裁切、音频、字幕和编码 | 完成后探测/解码验收 |
| Remotion模板 | Remotion组合画面并直接输出目标规格 | 输入确需转换时准备；输出优先验收，适用时仅remux |
| 特殊后处理 | 预先声明中间格式与最后一次编码责任 | 仅在必要滤镜/格式要求下追加，不默认再次压缩 |

不默认采用“FFmpeg预压缩→Remotion编码→FFmpeg再压缩”。字幕只烧录一次；若先由FFmpeg统一混音，Remotion消费同一份确认后的音轨，不再次独立计算音量和时间。代理视频用于预览，正式输出是否允许使用代理必须明确。

### 4.3 生命周期、隔离与恢复

复用现有任务记录，呈现准备素材、执行、验收、归档等进度；进度不另立权威任务账本。子进程成功与资产ready、正式采用分别判断。

- 使用参数数组与禁用shell的进程启动；滤镜/字幕文本仍需类型化生成和专门转义，不接受任意命令。Remotion只运行受信模板，不从业务props构造可执行代码。
- 执行器限制CPU/线程/内存/磁盘/总时间和并发，隔离可读写目录及网络。协议白名单不能替代操作系统隔离；共享GPU是否启用与Comfy资源竞争需要单独评估。
- 同一operation可有多次attempt，各用独立staging。发布由当前lease/fence和唯一回执控制，旧进程不能覆盖结果；不能承诺任何故障下只计算一次。
- 取消要记录意图并终止整个进程树/浏览器，迟到结果不得自动采用。Windows/Linux的停止行为分别验证。
- 编码被杀通常需要重跑该attempt；先恢复已经验收/归档的产物及回执，避免ACK丢失导致重复渲染。任意帧续跑或分段恢复是单独能力，不默认承诺。
- 哈希和probe之后，按产物类型检查完整解码、时长/流/首尾/切点及字幕；语义审阅和目标软件播放不能被参数检查替代。只通过后才进入共享归档/预览或候选登记。

## 5. 许可、成本与离线部署

### 5.1 Remotion

固定版本的[LICENSE](https://github.com/remotion-dev/remotion/blob/f587adbd69c04c051fb2bd69ce23ae99d23d8634/LICENSE.md)是Remotion专有许可，非整仓MIT。个人及符合条件的小型组织等可使用免费许可；不符合条件者需要Company License。Camery的实际组织规模、私有化分发及客户运行方式尚未知，不能仅按研发人数判断。

检索时[官网定价](https://www.remotion.dev/pricing)：Automators为$0.01/render、最低$100/月；Creators为$25/席位/月。自动视频产品应按其具体适用条件评估，不能用Creator单席位直接覆盖整个服务。以上不含自有服务器、存储和模型费用，不构成本项目报价。

[FAQ](https://www.remotion.dev/docs/license/faq)将Player嵌入列入自动化场景，但播放预览本身不计一次render；自有模板参数化与接收用户自带Remotion项目的渲染服务有不同限制。首版选择受信模板也符合本项目执行边界，私有化再分发/白标条件需按实际交付明确。

**离线边界：**当前4.x服务端渲染是否发送遥测取决于licenseKey设置；web-renderer每次渲染有遥测。官网已公布5.0对Automators的变化，但[5.0条款](https://www.remotion.dev/docs/terms)明确仍为未来生效，不能当成4.0.545现状。离线部署须同时固定浏览器/字体/原生包并核对适用许可；不能把网络阻断后仍能产出等同许可条件满足。[遥测规则](https://www.remotion.dev/docs/telemetry)、[4.0条款](https://www.remotion.dev/docs/terms-4-0)

### 5.2 FFmpeg及Remotion附带组件

FFmpeg主要为LGPL，可选GPL组件会改变该构建的许可；编解码选择、构建参数和分发方式都要记录。[FFmpeg官方许可说明](https://ffmpeg.org/legal.html)

Remotion官方明确其分发的FFmpeg构建为GPLv2+，含x264/x265；不能因为另配一个LGPL的media-py构建就把整套渲染镜像标成“只有LGPL”。分别记录二进制、构建来源、许可证、源码获取方式和第三方字体。运行在子进程不是免除分发义务的理由；是否产生其他产品义务按具体交付核对，不在本研究推断Camery必须整体开源。[Remotion的FFmpeg说明](https://www.remotion.dev/docs/miscellaneous/ffmpeg-license)

## 6. 前置、执行顺序与验收建议

仅列后续可实施路线，复用原任务归属；本轮不增加新的必选依赖或另排整条项目工期。

| 顺序 | 工作与原归属 | 具体前置 | 验收信号 |
|---|---|---|---|
| 0 | 固定输出样本/规格及计划契约 | 已有IR/timeline；明确Studio预览或工坊成品用途 | 非相邻取用、旁白/字幕/素材版本能映射；不支持项显式报错，不静默降级 |
| 1 | 媒体基础：LIN-005 / ADR-004/010 | LIN契约、授权输入/存储/staging边界；选定FFmpeg构建与字体 | 实测参数、缩略图、代理可生成；损坏或越权输入不ready；大文件不全量读入内存 |
| 2 | 原生执行宿主及一个recipe：T3.1/2/5 | 步骤0/1；durable/进程适配、预算或资源配额 | 声音实测、画面/字幕同步、完整产物验收；取消/超时/崩溃恢复；不重复发布 |
| 3 | Remotion小型技术验证：T5.5候选 | 一份冻结计划、受信模板/授权样例；依赖及许可范围明确 | 同一个栏目模板在Player和服务端输出中核对字体、画面、音频、切点；记录耗时/峰值内存/临时磁盘，不预填指标 |
| 4 | Remotion生产装配：T5.4/5.5；Studio可选 | 步骤1/2的共享职责和步骤3价值/兼容性通过 | 复用素材/任务/归档；独立可选镜像；断网配置和遥测边界可验证；不修改Studio默认必需部署 |
| 5 | 工程交付：T0.13/T4.1 | 已采用素材与明确目标软件版本；对应exporter | 剪映或FCPXML/EDL/OTIO实际打开，素材/时间对齐；MP4成功不代替该项 |

Remotion纯模板技术验证可用隔离的授权fixture提前开展，不必等待所有LIN或完整知识工坊；真实业务接入仍要满足共享素材与任务门。这里的“提前验证”是后续建议，不是本轮已启动。

首批验证样本应覆盖：正常静帧口播、手机VFR、非零音频起点、不同采样率、中文长字幕/缺字体、无音轨、缺失/损坏素材、长时长累积误差、源版本变化、取消/kill、归档后ACK丢失及跨项目访问。按声明支持范围设定逐帧/音频容差；没有测量前不承诺实时渲染、GPU加速收益或每分钟成本。

## 7. 当前决定与研究范围

- FFmpeg基础可列为原方案的优先实施对象；Remotion保留为模板渲染候选，先用一个固定栏目验证增量价值。
- 本轮只新增研究文档，未修改ADR、主计划、manifest、lockfile、Dockerfile或业务代码。许可确认不阻止当前调研；正式选择依赖/分发前才落实适用条件。
- 研究取得了核心官方文档、固定release/license、本地代码审计与FFmpeg专题核查；后续补充页面/源码抓取返回403，Remotion子代理在汇总阶段遇到额度限制，最终两次文稿独立复核也因403未执行。已有核查结果仍保留，未宣称全部源码独立重验、三方最终复核或运行验证完成。主代理已核对任务映射、范围和14个本地链接，格式检查无问题。
- 后续依赖选型前补最终独立复核。待实测：React/Node/native组件组合、浏览器及中文字体、非整数帧率映射、真实输出质量/吞吐/成本和目标编辑器兼容。上述未知项不影响“FFmpeg基础优先、Remotion按模板价值可选”的研究建议，也不把建议变成生产就绪声明。
