# T2.5 音频归档与显式 worker 装配

本轮仅源码开发与源码审阅，运行行为未知。按用户要求未运行测试、验证、类型检查、lint、构建、CI、SQL／迁移、CLI（含 help）、服务、worker、浏览器、真实配置／凭据／模型／预算／媒体文件或网络操作；未执行 Git、提交或推送。

## 原音频与回执

- `PostgresVoiceCastingMedia` 在同一 SQL 行中原子保存完整 bytea 与不可变 `VoiceCastingArchive`。新增独立 voice 004 迁移源，字节长度界于 44B 与 64MiB；完整 launch 四列 FK 对齐原项目／准备／任务，候选 FK 对齐原 identity。
- 写前捕获完整元数据与字节，按实际 PCM16 WAV 解码核原 SHA、帧数、时长、采样率、声道与峰值。原归档已存在时先按完整意图读回，不重新要求当前模型或连接安装声明。
- 新归档 task-first 锁下读取实际原 preparation／launch／候选及绑定，要求真实 completed submit／monitor 和 running 原 archive step；原 prompt、输出节点、request、terminal 与各原幂等键必须对应。测得规格和 mismatch 原因按原准备单的 audio 要求计算，不能由调用者自报成功。
- 存储 readback 核全部列、回执摘要与实际 blob SHA，再完整解码并对比原 measured audio。独立只读 reader 不需要外部 decoder 进程、文件路径、Comfy 连接或写能力。

## 结果不明与付费尾部

- unknown monitor 延续原 known prompt 的只读权威 history 恢复；unknown archive 只读已提交的原 blob 和回执，核原 connection／submit／monitor／archive 输入、幂等键、实际 SHA／PCM／规格后完成原步骤 reconciliation。
- 未找到实际归档时不会补下载、补写、重新提交或更换 request key。unknown submit 仍要求人工明确处理，不因 monitor／archive 恢复入口而自动重投。
- 显式 `resumeKnownTail` 仅接受 failed 原任务，要求无 running／unknown external、实际原 completed paid submit、完整原连接和记录。通过既有 `resumeRecordedTask` 保留原步骤，并在调用方同 client／task lock 内重新核实际原 held allocation；结算已改变会阻断恢复。
- 恢复既有 paid tail 不凭旧日期继续新付费，工作流每次新参考传输或 submit 仍走当前来源／DB UTC 日期和额度守卫。没有新增预算结算、正式 Asset 或自动采用。

## 默认关闭的配置与运行入口

- 新 worker JSON 包含完整部署、连接、参考项目目录、本机 input 目录、限制与 poll 间隔，tenant 必须一致。引用音频的 profile 必须具备原生文件 root 和 exact physical／canonical configuration digest 的 input root；没有参考输入的 profile 可明确提供空 root 列表，不补无用目录。
- 连接解析与配置作者共用纯 `voiceCastingInstalledConnectionIdentity`，避免 endpoint 拼写／尾斜杠形成不同物理或配置摘要。构造只捕获声明，不探测。
- `CAMERY_VOICE_CASTING_WORKER_ENABLED` 缺省为 0，关闭时不读取文件或凭据；启用仅接受明确绝对 JSON／database secret 文件，不接受内联 JSON 或直接 URL。示例见 `deploy/.env.voice-casting-worker.example`，没有示例模型／费用／音频或实际凭据。
- `createVoiceCastingWorkerRuntime` 装配一个 lazy pool 与 source／connections／permits／references／media／Durable worker。完整 operation 在执行任何 callback 前登记；close 同步停新、等待已接受的操作结束再释放 pool，避免中途切断原任务。
- 新 `voice-casting-worker-main.ts` 沿现有 import-inert 命令约定，一次仅处理明确原 reference。支持 `status`、`run`、`monitor`、`archive`、`resume`、`unused`；最后一项另带原 candidate 与 expected fence。SIGINT／TERM 阻止新的派发，已接受原操作完成后清理。没有 queue-wide discovery、自动迁移、替代 launch 或预算结算。
- `@camery/server` 新增 source／built worker 脚本，构建配置登记独立入口；本轮没有执行这些脚本或产生 dist。

## 后续

继续真实进度和已归档音频读取 API／SDK／试听 UI，原生候选选音、项目文件 materialization 与正式锁定。此轮没有接通或证明真实 ComfyUI TTS。前置传输和共享容量约束见 [参考音频与槽位](voice-casting-references-permits-phase2.md)。

后续已补上[实际进度和原音频试听读口源码](voice-casting-progress-playback-phase2.md)，正式选音和运行效果继续。
