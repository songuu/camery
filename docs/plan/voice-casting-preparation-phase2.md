# T2.5 TTS 候选准备、原记录与音频结果协议

2026-11-25，接续[声音档案与只读上下文](voice-anchor-context-phase2.md)。本轮新增可信配置的纯候选准备器、不可变记录编解码，以及 Comfy 音频终态和实际 WAV 样本协议。持久化、显式启动、Durable worker、传输、归档、候选播放及锁定采用尚未接入，不能执行实际 TTS。

后续原准备持久化、同事务队列／预算启动和可选 API／SDK 已新增源码，见[持久化与原子启动](voice-casting-persistence-phase2.md)。下文保留首轮协议边界；真实 worker／音频执行仍未接入。

## 输入与模式

[voice-casting.ts](../../packages/ir/src/voice-casting.ts) 定义完整原请求：准备 ID、原生声音来源命令、显式 profile 全摘要和 mode pin、1–8 个完整候选 ID／对应 seed 声明、是否使用根音频、音频输出规格、附加指令与费用上限。支持 seed 的配置必须有固定且不同的 seed；不支持时明确为 null，不伪造可复现性。派生候选必须使用根身份音频。

模型注册表新增可选 `compiler.speech` 和 speech layer，缺省不补字段，不改旧 mode 的摘要主体。该 recipe 只允许 TTS 的 identity／expression／instructions；朗读原文是另一个独立工作流参数，不进入声音说明通道。原有 image、keyframe、video、text 编译路径保持原样；没有扩充 OpenAI 的 TTS 连接器。

[voice-casting-contracts.ts](../../packages/server/src/anchors/voice-casting-contracts.ts) 仅供可信安装宿主声明 workflow、参数映射、连接、原模式和明确 `outputNodeId.audio`。配置包含独立 text／instructions、可空 seed、可空 `camery.voice-pronunciation/1` 适配参数、identity／clone 音频槽位和输出规格。浏览器命令不携带 workflow、连接 URL、文件路径或凭据。

首个音频协议为普通 RIFF/WAVE PCM16，采样率 8000–192000、1–2 声道、最长接受 1–300 秒；这是已声明的输出验收规格，不保证模型遵守。MP3、FLAC、RF64、WAVE extensible、浮点 WAV 等解码不在本轮范围，没有自动转码。

## 纯候选准备

[prepareVoiceCasting](../../packages/server/src/anchors/voice-casting-prepare.ts) 从可信业务／native 绑定、实际 adopted v09、双版本与原生历史消费已保存声音档案、派生、角色及可选正式台词。新候选的根／目标必须仍为当前确切版本；派生还要求真实 native lock 覆盖根音频字段。场次等明确旧来源继续沿现有 retained 来源语义读取。

固定 profile SHA、完整 mode 定义 SHA、原声源 context SHA、全包 SHA、readSet、根锁 pin、观察时间及每个候选编译后的 workflow／request SHA。原文逐字保持，情绪、表达、语言和附加说明进入独立 instructions；完整逐字读音提示只有配置声明对应适配参数才可映射，不支持时拒绝静默丢弃。存在歧义／重叠时仍保留原证据并形成启动阻断。

根身份音频与克隆参考音频是两个明确 role，分别映射不同 audio 槽位。每个引用须来自实际 ready WAV 资产的确切版本／摘要，并有对应的已声明 audio 输入槽位。参考文件名按完整 SHA 固定，状态为需要传输；实际本地文件、Comfy 输入存在性、字节上传及读回均未由本轮完成。

静态参数、文字、指令、seed、读音提示和所选参考参数必须完整覆盖所有映射，不能重名、遗漏或保留未选输入；沿现有 `ComfyWorkflowTemplate` 处理明确节点路径。本准备器不联网、写文件、生成身份、保存记录、预留费用或排队。

## 费用与声明

仅明确的 per-request 价格可在音频实测前形成候选上界，复用现有 BigInt 微金额解析；按秒计费、未知或未核实证据保留 unknown，不按估计语速拼出零价或确定时长。费用币种、总额和用户上限形成准备阻断；未核并发能力也保留阻断。

克隆档案的未记录、撤回或未允许克隆声明沿原 context 保留；按宿主观察时间的 UTC 日补充未生效／到期事实。它仍只是人工声明，不证明文档真实性、范围适用或法务批准。准备时的日期／来源事实不能替代新付费执行前的重新读取。

公开准备状态始终 prepared_only、未排队、未预留费用、未生成音频、连接未探测。原只读 context 中固定的 `TTS_EXECUTOR_NOT_CONFIGURED` 不是新 launch 的能力判定；准备器不把它当作配置后的业务阻断，但执行宿主必须另行绑定完整执行端口。本轮尚没有该执行宿主或启动接口。

## 原记录与恢复基础

[voice-casting-record.ts](../../packages/server/src/anchors/voice-casting-record.ts) 保存原 command、完整 profile、mode 定义、候选私有参数、公开 preparation、创建时间和全层摘要。解码仅使用原保存值，不读当前注册表／配置／native head、不改 seed 或原文、不分配新键。

记录编解码重新核对原来源命令与 context、根／派生、原文、全部 readSet／根锁 pin、profile／mode SHA、完整指令与发音提示、音频 role／槽位、静态动态参数全覆盖、全部候选 workflow／request SHA、原费用及阻断。原 mode 在独立纯注册表中重建指令。该内容完整性不替代宿主实际 native 来源、任务或权限证明。

公开 saved receipt 仅是编码协议，函数明确只能在宿主实际持久化并读回原记录后调用。本轮未调用该函数或返回保存回执，也未新增表／SQL／迁移。完整请求限 512 KiB、profile／mode 各 1 MiB、公开准备 2 MiB、私有执行输入 16 MiB、记录 20 MiB；超限整体拒绝，不裁候选、正文或规则。

## 音频结果协议

现有 Comfy 连接器已从权威 history 返回完整 outputs/files 并支持字节下载，本轮未改其提交／轮询行为。[voice-casting-output.ts](../../packages/server/src/anchors/voice-casting-output.ts) 只接受原 prompt、候选／请求／物理绑定及已声明输出节点的单个 audio 项；descriptor 还须出现在连接器原 files 内。queued、running、unknown 不变成完成结果；缺失、数量错误或 descriptor 不符明确拒绝。其他节点的图像／音频不会被盲选为本候选。

远端成功只给文件声明，不代表可播放音频。[voice-casting-audio.ts](../../packages/server/src/anchors/voice-casting-audio.ts) 对捕获的完整字节解析精确 RIFF/WAVE 标识、chunk 范围、单一普通 PCM16 fmt／data、声道、采样率、byteRate、blockAlign 与全部样本；计算全字节 SHA、实际样本帧数、采样帧比时长和峰值。最多 64 MiB，不信 MIME、扩展名或 header-only 时长。按整数样本帧比对时长上限，采样率／声道不符、超时长及全零样本分别形成规格不符事实，不证明发音、音色或听感质量。

源码审阅发现 Node ASCII 解码比较会清除高位字节，已将 RIFF/WAVE 改为 Buffer 字节精确比较，chunk ID 改为 latin1。该修复仅经源码复审，没有运行格式样本或解码。

## 待接与运行边界

继续接原记录持久化／原命令优先恢复、已安装 profile 目录、显式启动与原子预算／Durable enqueue、实际音频输入传输、原任务执行／未知调用处理、完整归档读回与实际播放比较，最后选择和 native 锁定。没有承诺上面的纯协议已替代这些执行边界。

本轮只开发与阅读／审阅源码。按用户要求未运行测试、验证、类型检查、lint、构建、CI、SQL／迁移、CLI、服务、worker、浏览器、真实模型／预算／媒体文件或网络操作；未执行 Git、提交或推送。认证、安全专项、编辑器、法务和设计伙伴确认继续后补；T2.5／阶段 2 运行完成仍未证明。
