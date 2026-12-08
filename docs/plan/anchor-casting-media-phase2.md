# T2.2 图像探测、原子媒体归档与未知归档恢复

2026-11-25，接续[执行内核](anchor-casting-execution-phase2.md)。补具体图像探测和 PostgreSQL 媒体适配器，以及已存归档的 journal 恢复源码；没有执行媒体命令、SQL 或真实出图。

## 显式图像探测

[casting-image-probe.ts](../../packages/server/src/anchors/casting-image-probe.ts)提供 `FfprobeCastingImageProbe`。构造需要明确的 ffprobe 可执行文件绝对路径、1–60 秒时限及最大像素数，不猜 PATH、不安装工具、不构造 shell 命令。构造器不读取文件或启动进程。

真正调用 probe 时捕获非空、最多 64 MiB 的原字节，只接受 PNG／JPEG／WebP 签名，通过 stdin 传入固定参数的 ffprobe。限制 pipe 协议、codec、解码线程及单次 allocation，使用 count_frames 取得恰好一帧的真实解码元数据；codec 必须与字节签名一致，尺寸和像素数受界。多帧、解码错误、缺字段、超量或超时均拒绝；动画格式兼容性没有运行验收，不以 HTTP Content-Type、文件扩展名或 magic header 单独作为完整探测结果。

stdout 最多 64 KiB，stderr 超过 4 KiB 中止，任何 error 级诊断均拒绝；不向调用者回显命令输出、路径或媒体信息。abort／时限杀停子进程并收尾监听器，固定 `shell:false`、Windows 隐藏窗口。ffprobe 版本附带的 tags／disposition 不参与所需证据，仍受总 JSON 字节与既有结构预算约束。单次 allocation 限制不是操作系统进程总内存隔离的证明；真实版本兼容、解码与资源行为未运行验收。

## 原子保存与原请求重放

[casting-media.ts](../../packages/server/src/anchors/casting-media.ts)提供 `PostgresCastingMedia(pool,tenantId,probe)`，可接上述具体探测器。probe 方法身份构造时捕获；没有默认成功实现。archive 先捕获实际字节、核 SHA 和原固定输入，再读取原归档：已存且完全相同即返回原回执，不因当前 decoder 不可用而失去已提交、回包丢失的恢复能力。

未命中时才在事务外解码，随后进入原 task 行锁事务。事务内再次优先读取原归档；新写还要求实际 live 原任务、确切不可变 prep／launch／候选、原 connection checkpoint、原 completed submit／monitor 及当前 running archive checkpoint 的输入和步骤键。回执只绑定真实 prompt、原 remoteFile、下载 SHA／尺寸及原规格 matched／mismatch，不依赖当前 native head。

新增显式迁移 004：bytea 原字节、SHA、完整 receipt 和摘要在同一行提交。四列外键保证 task 与 preparation 属于同一条 launch；候选另绑定原身份占位。每个原 task／candidate 只有一条归档，objectKey 为稳定内部标识，不是文件路径或公开下载 URL。读取同一行后核字段、回执摘要、实际字节数与 SHA，返回独立字节副本。

原 archive 不更新、不覆盖媒体，也不生成原生 ready Asset、不采用锚点、不结算预算。单图上限 64 MiB，存储使用当前专用 PostgreSQL 连接；总容量规划、部署角色／备份和实际大对象性能后补，没有自动迁移或创建真实数据库。

## 未知 archive 的只读恢复

[casting-worker.ts](../../packages/server/src/anchors/casting-worker.ts)新增 `reconcileKnownArchive`。仅处理 reconciling 原任务中唯一 unknown archive；核原 held 预算、connection、submitted prompt、completed monitor、原步骤输入和 idempotency key，再读取实际已存媒体、核回执／SHA、重新 probe 和尺寸规格。

只有真实持久化原媒体全部匹配才完成原 unknown journal；缺失、损坏或 decoder 不可用不会触发下载、重新归档或生成。此通道不需当前 ComfyUI 可用，也不用当前新连接解释旧结果。runOriginal 先尝试原已知 monitor，对不属于 monitor 的未知步骤再尝试该 archive 通道；unknown submit 仍不自动重发。

上述恢复只证明原媒体已保存，不能代替人审、根锁、派生视图或费用签核。后续继续补参考图上传及远端字节核对、实际 worker 进程／配置、UI 启动／进度／候选并排及正式采用。

本批仅源码开发与只读源码审阅，修补了已存归档重放不应依赖当前 decoder 的窗口。未运行测试、验证、类型检查、lint、构建、CI、SQL／迁移、服务、worker、ffprobe、媒体处理或网络请求，未读取真实配置／秘密／模型，未提交推送；运行效果未知。认证与安全专项继续后补。
