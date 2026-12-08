# T2.5 TTS 配置目录与 API 运行装配

2026-11-25，接续[原记录持久化与原子启动](voice-casting-persistence-phase2.md)。本轮把可信 TTS 配置声明、默认关闭的文件装配、owned API 生命周期和只读目录页面接入源码；未启动服务或实际合成。

## 已安装目录

[voice-casting-catalog.ts](../../packages/server/src/anchors/voice-casting-catalog.ts) 读取严格 `camery.voice-casting-deployment/v1` 声明：最多 64 个唯一 mode release、128 个唯一 profile，每个 profile 显式绑定业务 projectKeys；一个项目最多 32 个 profile。完整 deployment 上限 16 MiB，单 profile／原 mode 各 1 MiB，单 public entry 64 KiB，完整项目目录 1 MiB；超过范围整体失败，不裁 profile 或能力。

安装时使用私有模式注册表核 exact pin、TTS／Comfy 连接器、独立 identity／instructions speech 通道、可选 expression、完整静态／动态参数与 reference slot 覆盖、声明输出节点及 API workflow 路径。只运行纯结构构造，不编译虚拟样文、不创建模型 session、transport 或健康请求。

公开目录包含人工名称／说明、mode/config/workflow 摘要、明确 PCM16 输出要求、seed 输入声明、根身份／克隆音频输入要求、逐字读音适配、情绪支持、指令长度／audio slots／并发的证据来源，以及精确逐次请求报价。未知价格、未核能力和参考传输要求均保留 unknown/blockers；`connectionState: not_probed` 不表示 Comfy 可连接或模型有效。

profile 的非空音频槽位需要对应参数。目录显示 required／unavailable，避免将工作流默认音频当成没有选择的引用。声音模式、槽位和输出规格均为安装声明，不代表已通过实际音色、发音、长度或听感验收。公开数据没有 workflow 正文、连接 URL、凭据或媒体文件路径。

## 默认关闭的显式文件配置

[voice-casting-config.ts](../../packages/server/src/anchors/voice-casting-config.ts) 支持：

- `CAMERY_VOICE_CASTING_ENABLED`：默认 0；关闭时不读取 manifest 或数据库凭据文件。
- `_PREPARATIONS_ENABLED`、`_LAUNCHES_ENABLED`：启用目录后仍各自默认 0；原记录查询／恢复不靠这些新操作开关。
- `_CONFIG_FILE`、`_DATABASE_URL_FILE`：仅显式绝对宿主路径。manifest 必须是完整有界 regular file、严格 UTF-8 JSON，不接受重复键、直接 JSON 或环境中的直接数据库 URL。

loader 在首次 await 前捕获 env 文件名和原 Project 配置；deployment／Project／API tenant 必须相同。沿已有 PostgreSQL authority 解析器核 voice URL 与 Project reader／adoption 的物理 host、port、database 一致，拒绝改变实际 authority 的 URL query 参数。此处只是配置语义，不查询数据库、探测角色或执行迁移。

新增[关闭状态的 env 示例](../../deploy/.env.voice-casting.example)与[空模式／空 profile manifest](../../deploy/voice-casting-api.example.json)。tenant 和文件路径是明确替换项，没有伪造可用工作流、种子、模型或价格；本轮没有读取或修改真实配置／凭据文件。

## Owned API 生命周期

[createVoiceCastingRuntime](../../packages/server/src/anchors/voice-casting-runtime.ts) 构建私有已安装目录、固定 tenant 的 preparation／launch 存储和一个最多 4 连接、有限查询等待的 owned pool。构造不建立查询、安装 schema、启动 worker、读取音频或连接 Comfy。

新增 host-only `operations.run` 包住 VoiceCastingApplication 的完整公共操作，包括身份／来源等待前后的部分，避免只追踪单次 SQL 导致在途操作的后续步骤碰到已关闭连接池。接收的 promise 在执行回调前登记；回调仍在当前调用栈同步捕获 command／scope 后才首次 await。关闭先拒绝新操作，等待所有已接收操作成功或失败，再 `pool.end()`；close 幂等。

`main.ts` 默认关闭地装配 voice config／runtime，并把可选 `voiceCasting` 交给已有 App 模块。原 image casting、appearance 和 shared candidate 的来源守卫保持。释放顺序仍先 `app.close()`，voice 等在途工作结束并关闭，之后才关闭其依赖的 Project host；启动后续部分失败也进入现有有序清理。没有安装或启动实际音频执行器。

## HTTP、SDK 与目录页

新增只读 `GET /api/v1/projects/:projectId/anchors/voice-casting/catalog`，沿既有 project:read／实际业务-native owner 映射，仅返回当前项目安装声明、准备／启动开关、完整安装／响应摘要和未生成状态。空查询严格解析；目录读取不创建 preparation、Durable task、额度或音频。

SDK `readVoiceCastingCatalog` 固定原 tenant／subject／project 并核完整 body SHA。新[VoiceCastingCatalogPane](../../packages/web/src/VoiceCastingCatalogPane.tsx) 在原生锚点工作台独立只读显示这些声明，明确读取才请求；按 scope／client／epoch／active／blocked 及 AbortController 隔离迟回。用户没有在此页选择模型执行、保存准备或付费启动的按钮。

报价沿原精确微金额格式显示，未知值不变成零价。页面说明输出是需按实际字节核对的要求、种子是工作流输入声明、能力证据来自安装方，连接未探测、实际费用没有调用回执。没有填充默认 workflow 或示例音频。

## 后续与本轮边界

后续已补上[页面完整原请求冻结／文件恢复与显式保存／启动源码](voice-casting-workspace-phase2.md)。继续实际进度，以及独立音频 worker 的物理配置、输入传输、归档读回／播放和 native 选音锁定。把入口装进 API 不代表这些执行部件已完成，也不证明实际 TTS 可用。

本轮只有源码开发与源码审阅。按用户要求未运行测试、验证、类型检查、lint、构建、CI、SQL／迁移、CLI、服务、worker、浏览器、实际模型／预算／媒体文件或网络操作，未执行 Git、提交或推送。认证、安全专项、编辑器验收、法务与设计伙伴确认继续后补；运行效果未知，未宣称 T2.5 或阶段 2 完成。
