# T2.5 声音进度与原音频试听

本轮仅源码开发与源码审阅，运行行为未知。按用户要求未运行测试、验证、类型检查、lint、构建、CI、SQL／迁移、CLI、服务、worker、浏览器、真实配置／凭据／模型／预算／媒体文件或网络操作，未执行 Git、提交或推送。

## 真实 journal 观察

- 新浏览器安全 IR 投影原声音 task、connection／reference／候选各阶段状态、明确未提交、指定节点远端终态和归档日志证据。候选 seed 可为原声明的 null，完整音频信息与纯 WAV decoder 共用 schema。预算／正式采用仍标 not_loaded，归档证据的当前字节可用性标 not_loaded。
- fixed-tenant `PostgresVoiceCastingProgressStore` 读取原实际 preparation／launch，并对 exact task 持有 SHARE 锁直到完整 journal 与数据库时钟读取结束。实际 task 输入、workflow／version／maxAttempts 和全部不超过 128 个版本化 step key／kind／幂等键均绑定。
- 对原连接、输入参考、候选 permit／submit／monitor／release／archive 的输入与完成输出分别核对 SHA／原 pin／request／prompt／输出节点，原 transfers 和 priorStopReason 沿当前 workflow 规则保持。unknown 或尚无记录保留，不改成完成或失败。
- 归档 journal 的音频规格和 mismatch 原因按原准备单计算；进度读取不读 blob，不合成、不结算或写正式内容。

## 原音频 GET

- 新 `GET .../anchors/voice-casting/preparations/:preparationId/progress` 和 `GET .../:preparationId/candidates/:candidateId/audio?archiveDigest=...`，沿既有 project:read／实际原 owner 映射；不新增认证体系或绕过已有策略。
- 音频读取在单一 accepted operation 内先读真实 owner-scoped 进度并确认 completed 原 archiveDigest；task 读取事务结束后才读取实际 blob，核回执／reference／候选／完整 SHA／PCM 信息／规格与原因，响应固定原 `audio/wav`，private/no-store、nosniff，无 caller 文件路径、provider URL、转码或 MIME override。
- API runtime 只装配只读 progress 和 media reader，不启动 worker 或 decoder 进程。内部 progress helper 不再次注册顶层 operation，避免 close 停新后中断已接受的完整音频读取。

## SDK 与试听页面

- `readVoiceCastingProgress` 绑定实际保存／启动回执、完整 body／context SHA、owner／native scope、task ID、原候选／seed 和参考顺序。`readVoiceCastingAudio` 只接受原完整进度下的 archive，流式读到完整原字节数且不超过 64MiB，核 MIME／SHA 后返回 Blob。
- 声音工作区在实际 ACK 下显示独立手动进度页；每次观察重新获取实际原启动与准备单，不把恢复文件中的回执副本当作 proof。实际原 task reference 可同步明确导出给专用 worker，导出不执行。
- 手动最多载入两份真实原音频，`controls`／`preload=none`，不自动播放。同时只播放一份；移出或 scope／client／activity／progress 变化时暂停、移除源、释放 Blob URL，迟回不会创建播放器。effect setup 会重新绑定原 Blob 源，以支持 React StrictMode 的 effect replay。
- 显示实际帧数／采样率推算的时长、声道、规格与静音等 mismatch 原因，显示时长可舍入但不用于决定规格。播放器报错时移出本地试听，不生成占位声音或修改原归档。

## 后续

继续音频项目文件 materialization、原生选音候选与正式锁定，以及阶段 2 的其余功能。本轮没有实际连接或证明 ComfyUI TTS、音频播放、预算结算或正式采用。前置 [归档与 worker 记录](voice-casting-archive-worker-phase2.md)。

后续已补上[音频落盘与正式选音候选核心源码](voice-casting-native-selection-phase2.md)，Project 路由与页面挂接继续。
