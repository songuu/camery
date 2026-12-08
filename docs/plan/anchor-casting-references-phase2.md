# T2.2 ComfyUI 参考图上传与原字节读回

2026-11-25，接续[连接](anchor-casting-connections-phase2.md)和[媒体](anchor-casting-media-phase2.md)适配器。新增受限 multipart、具体参考图端口和原文件读取源码，没有调用 ComfyUI 或读取实际媒体文件。

## 协议依据与受限传输

接口依据为本机已安装的 ComfyUI `ComfyUI-Installs/ComfyUI/ComfyUI/server.py` 源码：`store_image_upload`／`upload_image` 接受 image、type、subfolder、overwrite，返回 name／subfolder／type；新增版本可附 asset。`view_image` 在没有 preview 或通道变换时返回原文件。此次仅阅读上述源码，没有向运行服务发送请求。

[HttpTransport](../../packages/model-modes/src/types.ts)增加单图 `imageUpload`；[NodeHttpTransport](../../packages/model-modes/src/http.ts)仅允许 exact `POST /upload/image`、submit、JSON 响应且与 JSON body 互斥。[编码器](../../packages/model-modes/src/image-upload.ts)生成固定 `type=input`、空 subfolder、`overwrite=false` 与一个 image 字段；没有任意 form 字段、文件路径、请求头或覆盖开关。字节在等待之前复制，basename／MIME／扩展名受限，边界由宿主生成且避开原字节。

上传需要显式 `maxUploadBytes`，payload 最多 64 MiB，表单 envelope 另有固定小幅开销。省略时拒绝上传，不从 JSON 限额猜测上传权限；原 JSON maxRequestBytes 上限不变。连接安装 HTTP 配置新增同名可选字段，随完整 connectionConfigurationDigest 绑定。没有修改真实配置或放宽原网络策略。

原 JSON RecordingTransport／ReplayTransport 明确拒绝 binary upload，不静默丢弃上传字段、不把未上传记录为成功。二进制 cassette 支持仍未实现。

## 原名与远端真实字节

[ComfyImageInputs](../../packages/model-modes/src/connectors/comfy-inputs.ts)实现具体上传及 input 原文件读取。上传响应必须保留原名、空子目录与 input 类型；附加 asset 元数据不参与冻结 workflow。服务端改名会失败，不采用新名字，不覆盖冲突文件。read 仅 404 表示缺失，其他 HTTP／二进制错误不视为可安全覆盖。

[PostgresCastingReferences](../../packages/server/src/anchors/casting-references.ts)先核真实原 prep／launch、live 原 task 与完成的 connection checkpoint，再解析完全一致的物理 binding。stage 首先读取原计划文件名：如果已有原 SHA 的真实字节，直接 probe 后出回执；只有 404 才读取本地原 Asset、probe、上传一次，再按原名读回完整字节、核 SHA／字节数／实际 MIME／尺寸。没有盲目自动重传或虚构上传回执。

stage 的回执绑定原 task、Asset pin、slot、原计划文件名、binding、SHA、字节数及实际 image probe。回执不带文件系统路径、凭据或媒体正文；由既有 replayable reference checkpoint 持久化。上传回包丢失后再次 stage 会先查原远端字节，不需要重新生成身份或种子。

每次新付费提交前的 assertAvailable 还要求回执就是原 completed reference journal 输出，并重新读取同一物理 ComfyUI 上的原文件，核实际 SHA、字节数和 probe。缺失／错内容继续失败；此入口不自动补传，不凭旧 checkpoint 宣称重启后仍有输入。

## 原生历史与本地文件

仅远端缺失时，读取原准备中固定 snapshot_revision 的实际原生 adopted snapshot，重算整个 packageDigest；Asset 使用确切 ID／version，旧版只从不晚于原快照的 immutable object_revisions 取值。ready、image、SHA、声明 MIME 与计划名一致才继续，当前新 head 不提供替代路径。

[LocalCastingReferenceFiles](../../packages/server/src/anchors/casting-reference-files.ts)需要显式 `camery.anchor-casting-reference-files/v1` 安装配置：业务租户下最多 256 个项目，每项固定业务 projectKey、nativeTenantId／nativeProjectId 和本地绝对素材根目录。构造不读文件；读图路径仅来自上述真实 Asset 元数据，不接受公有请求携带路径。

读取沿用已有原生文件边界：相对路径、root 内 realpath、同一个已打开 handle、前后文件身份／大小／mtime／ctime、非空 64 MiB 上限及 SHA。返回字节副本并响应 signal，错误不回显路径。这些一致性约束不是操作系统对恶意并发目录改写的沙箱证明；认证／安全专项仍按用户要求后补。

全部执行端口已有具体源码可供后续组合；worker 进程／配置文件加载、部署、UI 启动／进度／候选并排、正式锚点采用与真实费用确认仍待推进。本批未执行测试、验证、类型检查、lint、构建、CI、SQL、服务、worker、ffprobe、媒体读取／处理或网络请求，未提交推送。真实连通、传图、出图和重启恢复尚未验收。
