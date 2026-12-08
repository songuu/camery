# T2.2 原候选进入项目素材文件

2026-11-25，接续[原图读取／并排](anchor-casting-images-phase2.md)。补真实归档到项目素材根的文件发布适配器、原身份服务和显式 host 命令源码；尚未创建正式 Asset 或采用锚点，也没有实际写入素材目录。

## 原身份与可采用图像来源

[公开协议](../../packages/ir/src/anchor-casting-materialization.ts)的 command 只有完整原 reference、candidateId、archiveDigest 和拟用 assetId，最多 16 KiB。不接受目录、路径、MIME、图像正文或任意导出 URL。assetId 只为后续候选保留拟用身份；本操作不在原生账中注册、占位或证明该 ID 可用。

[PostgresCastingMaterializer](../../packages/server/src/anchors/casting-materialization.ts)从实际 owner-key 的原准备／launch／task／journal 读 completed archive，并要求尺寸规格 matched、完整原 reference 和选中候选／摘要一致。随后读取实际归档行和真实 bytes／SHA；仅当与 journal 证明一致才调用文件发布。不会读当前新模型或重新请求图片。

数据库读取及进度事务结束后才开始文件 I/O，不在写文件期间持有 task 锁或数据库事务。文件与 native／预算没有跨资源原子提交；本批也没有新 SQL、migration、预算预占或结算。

## 固定目录与不覆盖发布

[LocalCastingMaterializationFiles](../../packages/server/src/anchors/casting-materialization-files.ts)复用已配置的 `referenceFiles` 业务 projectKey／nativeTenantId／nativeProjectId／绝对素材根映射。根目录必须明确安装且已经存在；缺根不会落到临时目录或猜测默认位置。即便生成 profile 不用参考图，需此操作时也必须明确配置项目素材根。

目标只由原 SHA 与原 MIME 派生：`camery-casting/<SHA前两位>/<SHA>.<png|jpg|webp>`。目录逐级核 regular directory／非 symlink／root 内 realpath，原相对路径没有调用者输入。

已有目标不覆盖，只按原声明读取并核 SHA；不一致或不可读即失败。新文件使用同目录随机 staging、`wx` 独占创建、signal 写入、sync 和 close，再核 owned 身份／体积／root 范围，以同卷 hard link 发布。并发最终名已存在时不覆盖，以实际最终文件读回裁决；硬链接不受支持时失败，没有 rename 或覆盖降级。

清理只尝试删除仍在 root 内、同一 inode／device 的 owned staging 链接，不递归删除，也不修改用户原文件。失败／中止不能返回成功回执；若发布已发生但回包未确认，重复原 command 会先读固定最终路径，不重新生成或分配 assetId。进程崩溃可能留下 staging 残留，本批不自动扫描删除。

最终通过既有 [LocalCastingReferenceFiles](../../packages/server/src/anchors/casting-reference-files.ts)按真实 handle 身份、前后大小／mtime／ctime、非空 64 MiB 上限和原 SHA 读回。内部 ready Asset 形状仅用作此物理读取的受控 descriptor，**不写入 native 包或数据库**。

这些路径／身份一致性约束不构成操作系统对恶意并发目录替换的沙箱；sync＋实际读回也不代表跨平台断电持久性已经验收。未来正式采用须仍读取实际文件，不得凭本地文件导入的回执宣称 ready。

## 回执与 host 命令

回执最多 32 KiB，绑定完整 command／摘要、原 task、项目根配置摘要（不回显绝对路径）、相对 file／SHA／MIME、实际字节数与原图像元数据。`materializationState=file_observed` 只表示成功运行时实际读到了原字节；`nativeEffect` 和 `adoptionEffect` 都是 not_requested，不声明当前 native 是否已有其他同 ID 对象。

回执没有易变的重试时间戳；同一安装映射与原 command、原字节重复读取可得相同正文。目录映射变化会改变配置摘要，不可用旧回执默默解释新的物理根。

[worker runtime](../../packages/server/src/anchors/casting-worker-runtime.ts)只增加显式 materialize 方法，纳入既有 pending／close drain 及 transfer 时限信号；构造器不做文件 I/O。[CLI](../../packages/server/src/anchor-casting-worker-main.ts)增加 `materialize <absolute-selected-image-command.json>`，按完整协议解析，并在 help 中明确该命令会发布原文件。原 run／status／恢复命令不自动调用它，不运行新 generation、预算或原生写入。

独立 materialize 仍是受信 host 能力，没有公有物化 HTTP。后续源码已接[原生候选准备与人工采用](anchor-casting-native-selection-phase2.md)，使用实际归档、当前安装／文件读回及原版本约束；页面选择按钮继续开发，导入的物化回执本身不能提供这些权限或证明。

本批仅源码开发与只读源码审阅；未执行测试、验证、类型检查、lint、构建、CI、SQL、CLI、服务、worker、浏览器、ffprobe、实际文件读取／创建／发布／删除或网络请求，未提交推送。真实文件系统、重复请求、硬链接与采用链路仍未运行验收；认证／安全专项和指定签核继续后补。
