# T2.2 专用试镜执行内核与原 ID 恢复

2026-11-25，接续[原启动与共享预算](anchor-casting-launch-phase2.md)。本批写入专用 workflow、exact worker 工厂、实际来源读取及已知付费尾部恢复源码。没有创建运行进程、接入真实端口或发送模型请求。

## 入口与当前边界

- [casting-execution.ts](../../packages/server/src/anchors/casting-execution.ts)：物理连接、并发许可、参考图传输、远端提交／终态和媒体归档协议及必需宿主端口。
- [casting-workflow.ts](../../packages/server/src/anchors/casting-workflow.ts)：注册 `anchor.casting@1` 的执行流程，复用实际 `ComfyUiConnector.submit/poll/download`。
- [casting-worker.ts](../../packages/server/src/anchors/casting-worker.ts)：只支持精确原 task 的 `runOriginal`，并提供已知 prompt 监测对账及显式已知尾部重放，不用全租户 runOne 抢其他 workflow。
- [casting-execution-source.ts](../../packages/server/src/anchors/casting-execution-source.ts)：从真实 prep、launch、task、预算定义和 allocation 读取原执行资料，复用既有账本解码与任务指纹。

工厂构造时注册 handler，不 claim 工作、不访问 ComfyUI。source 的实际 DB 读取器已实现；后续已补[PostgreSQL 共享许可](anchor-casting-permits-phase2.md)、[具体物理 resolver](anchor-casting-connections-phase2.md)、[图像探测／媒体存储](anchor-casting-media-phase2.md)和[参考图上传／远端核对](anchor-casting-references-phase2.md)，并新增[专用 worker 组合／配置／显式 CLI](anchor-casting-worker-phase2.md)。所有端口为必需能力，没有空实现或默认成功回执。实际配置、部署、运行进程和自动轮询均未提供或执行，不能据此宣称已连通或可正式出图。

## 原执行资料和物理绑定

每次执行先核原 task 归属及固定 workflow/version/input/maxAttempts，再读取并核完整准备、原启动、实际当前 held allocation 与初始预占完全一致、实际原 enqueue 指纹，以及原有费用／预算口径。source 使用已有 RC 事务；不可变记录与当前额度逐项绑定，不称所有查询共享单一 MVCC 快照。后续显式恢复时另在实际 task 行锁内使用同一个 client 核预算。

宿主连接端口必须提供完整原 ModeDefinition、HttpTransport 与不含凭据值的物理绑定回执。内核核模式全文摘要、逻辑连接、完整 profile 摘要、image/comfyui、connector profile、原价格和有证据的并发上限；物理上限不得高于模式声明。首次绑定保存成 journal checkpoint，重放必须与原绑定完全一致，不能换到当前新地址或模式。

后续具体 resolver 用物理 digest 固定声明实例归属与协议，另用 connectionConfigurationDigest 固定端点、项目／profile 和 HTTP／并发策略；当前不支持认证配置。实例声明不证明真实连接健康。原连接不可用时失败关闭，不用新连接解释旧 promptId。transport 和各端口方法身份在工厂创建时捕获，等待期间替换回调不能重定向原执行。

## 参考图和 provider 许可

参考图逐项记录真实传输回执，绑定原 Asset pin／SHA、slot、计划文件名、字节数、实际图像探测和物理连接。stage 端口必须执行受控、可重放的内容寻址传输并核实际字节；不能凭准备单文件名宣称已经上传。

每次真正新提交前还需 `assertAvailable` 核当前远端参考图，防止把旧 checkpoint 当作 Comfy 重启后仍存在的输入。后续具体适配器已按只读本机 ComfyUI 源码补受限 multipart 和远端字节核对，见[参考图记录](anchor-casting-references-phase2.md)；没有实际传图或健康探测。

每个候选在付费提交前经必需共享 permit 端口取得与 task／candidate／binding 固定的许可，并核当前有效。unknown 不释放许可；未发送或实际远端终态才允许释放，释放也须返回绑定原证据摘要的真实持久化回执。后续的 PostgreSQL 适配器已实现跨进程容量、持久化释放证据及严格限定的未提交清理，具体边界见[共享许可记录](anchor-casting-permits-phase2.md)，实际并发行为尚未运行验收。

## 三段外部检查点

1. **submit**：先检查实际原来源仍适合新提交、许可与参考图，再使用原 parameters／seed／callKey 提交。已知 not_sent／rejected 返回明确未提交结果；不保存任意 provider 错误文本。已拿到 promptId 就保存原 ID，即便初态 unknown，也不重复提交。
2. **monitor**：只按原 promptId 查 authoritative history／queue。WebSocket 提示不作为成功依据。monitor 是独立 external checkpoint；网络错误、时限或进程失联会保留 unknown，因此现有预算结算规则不能把它当作已知零费或自动释放。明确 remote failed 保留失败，成功还必须符合一图输出声明；输出数量不符记 rejected_output，保留真实数量和原 promptId，不伪造候选图片。
3. **archive**：只有已知远端成功才下载原 descriptor。内核计算真实下载 SHA，并要求宿主实际探测 MIME／尺寸、持久化，再读回实际字节、核 SHA／字节数及再次探测。journal 只存小回执和对象键，不放 base64／大媒体。归档不依赖当前头仍是旧版本，结果始终归原候选；不修复性再生成。

图像限 PNG／JPEG／WebP，字节上限 64 MiB；图像探测回执与 blob/SHA 分开核，不凭 Content-Type 宣称实际格式。归档不创建原生 ready Asset、不采用根图、不作编辑器／质量／法务证明。尺寸不符仍归档原有效图像并记 mismatch，随后不再付费提交剩余候选；输出数量合同不符也停止后续 paid calls。

顶层结果只返回原 executor 输出合同中的 state／preparationId／recordDigest／原 candidateIds，逐候选真实状态仍在对应 checkpoint。仅所有实际归档且尺寸匹配才为 archived；blocked 不表示已经为每个 ID 生成了图片。

## 精确恢复

`reconcileKnownMonitor` 仅处理一个 unknown monitor。它从原已完成 submit 和连接 checkpoint 取得并核实际 promptId、候选、调用键、step idempotency 和输入，重新匹配原物理绑定，只做一次 history/queue 读取。有真实终态才以受信 worker actor 完成原 step；非终态继续保留。来源 head 后来变化不触发重发旧图。没有拿到 promptId 的 unknown submit 不自动重发。

后续新增 `reconcileKnownArchive`，只对唯一 unknown archive 核原 completed submit／monitor、原 held 额度、实际已存归档与字节 SHA／probe／规格后完成原步骤。该通道不请求 ComfyUI、不重新下载或写媒体；缺真实归档证据继续保留未知。详见[媒体与恢复记录](anchor-casting-media-phase2.md)。

已付费 submit 完成但尚未打开 monitor、或 monitor 完成但尚未打开 archive 时崩溃，原 maxAttempts=1 会使过期 task 变 failed。为覆盖此确定性窗口，新增显式 `resumeKnownTail`：必须是同一 failed 原 task、已有真实 completed submitted 回执，且没有 external running／unknown。不会自动循环恢复，也不改写原 ID、seed、input、enqueue_at 或 maxAttempts。

[Durable 存储](../../packages/durable/src/store.ts)的 host-only `resumeRecordedTask` 在原 task FOR UPDATE 内核 workflow/input/fence、指定 completed effect 的输入 fingerprint 与输出摘要，并再次要求无不明 external。宿主 guard 用**同一个 client**核实际原 prep/launch/task 和当前 held 原额度；它不创建连接、嵌套事务或拿 native 锁。结算同样 task-first，因此不能在 guard 后抢先结算。

只有全部成立才原子写 queued、重置该显式重放的 failure_count、递增 fence，并记录 `recorded_replay` 事件。事件按完整 requestDigest 先重放，同一请求确认不明后重试不会再次重排。未知效果、取消任务、变化的 fence、缺失预算 guard 或已结算额度均不能通过。后续再 runOriginal 只重放原 journal，完成的 submit 不再执行；未开始的付费候选仍逐项检查新提交条件。

## 资源与后续

workflow limits 明确约束单候选监测、轮询间隔、传输和归档时限；worker 采用 30 秒 lease、精确任务 claim、最多 128 个 journal steps，并按整轮上界设置 run timeout。监测恢复与显式已知尾部恢复另有 60 秒端口信号边界。端口需遵循信号及自身 DB／HTTP 时限。

后续已补[实际进度只读 API／页面](anchor-casting-progress-phase2.md)、[UI 原启动／恢复](anchor-casting-launch-workbench-phase2.md)、[实际原图读取／两图并排](anchor-casting-images-phase2.md)及[原生候选／人工采用接线](anchor-casting-native-selection-phase2.md)；继续补页面选择、真实配置与部署及真实费用确认。未知费用没有自动 settle/refund，准备／初始启动回执不冒充当前任务或媒体状态。

本批仅源码开发与只读源码审阅，并补齐审阅指出的已知付费尾部恢复窗口；未执行测试、验证、类型检查、lint、构建、CI、SQL、服务、worker、浏览器、媒体处理或 Comfy 请求，未提交推送。运行、并发、预算、断线和媒体行为均未验收；认证、安全专项与其他指定签核继续后补。
