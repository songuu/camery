# T2.14／LIN-007 输入暂存与 Comfy 连接装配源码

日期：2026-11-30。承接[发送与恢复记录](generation-execution-phase2.md)，补充已安装连接注册表、真实原生资产／文件读取、可恢复输入计划、prepare 消费及显式服务装配。只开发源码，没有读取本机模型／工作流文件、探测 ComfyUI、上传图片或实际出图。

## 已安装连接与纯工作流

`createGenerationConnections` 消费受信宿主配置、完整 API 工作流原字节和既有模式注册表。每个连接明确业务 tenant、项目集合、稳定 connectionId／instanceId、配置 bigint 修订、端点、connector profile、完整 mode pin、workflow SHA、环境声明、字段映射及 HTTP 限额／网络策略。构造只复制配置／字节并建立既有 NodeHttpTransport，不读文件、DNS、凭据或远端环境。

工作流文件最多 4MiB，核原字节 SHA，模式核完整定义 SHA、image／comfyui／keyframe 和 connector profile。端点归一化，不允许 URL 中嵌入凭据、查询参数或 fragment；沿用既有 transport 策略，没有新增认证配置或绕过。当前每个物理 instance／端点只登记一个连接，连接对应一个完整模式 pin，重复命名空间明确冲突。

连接 pin 的 identityDigest 固定 tenant／instance／端点，environmentDigest 固定声明环境、connector profile、映射、bindings、HTTP 策略和项目集合。解析必须与原完整 pin 相同，配置改变不会偷偷把旧任务路由到新实例。**这些摘要证明安装声明一致，不证明实际服务器环境已探测。**模式容量、费用与真实环境仍须由后续实际 gate／验收提供证据。

`ComfyFrameWorkflow` 从远程适配器中提取纯准备能力：没有 transport 或执行入口，只按原完整 compiled text、尺寸、种子和已确认输入名编译既有模板。`ComfyGenerationAdapter` 继承此能力，远程 submit／observe 仍要求显式 gate，没有为纯准备安装空 gate。

## 实际原生图片来源

`PostgresGenerationInputSource` 先确认图片属于整个原 registered link 的 references，再从对应 native tenant／project／snapshot 读取实际 package，使用生产者相同的 64MiB／131072 数组边界校原 SHA、项目、package ID、修订及 adopted 状态。确切资产不在原快照中时，只读对应历史版本，核 collection／object／version／snapshot 不晚于原来源，再核 ready、image、SHA 和 raster MIME。

本地文件读取复用原 `LocalCastingReferenceFiles` 的有界实现，新增通用 `readPinned` 接收真实业务／native 作用域；既有 casting `read` 只转发原真实字段，没有构造伪造 casting task。路径只能来自实际 pinned Asset 和受信项目根，沿用真实路径／打开文件身份、大小／修改时刻、完整 SHA 和 64MiB 限额，不从 HTTP 接收文件路径。

图片实际解码继续复用既有 probe 端口（可由已有 FfprobeCastingImageProbe 提供），要求一张 png／jpeg／webp，并核实际 SHA 与原声明 MIME。构造不执行 probe；本轮未调用任何探针进程。

## 先保存计划，再读传确认

新增 migration 0003 的 `camery_integrations.input_transfers`，以业务 owner scope／原 prepareKey 为主键，并外键绑定实际 workbench link。同一键固定完整 prepare 命令（含种子／连接 pin）、原 target／reference、确定的输入名及完整记录 SHA；同键异体冲突。计划预算为完整命令＋16KiB，不复制整个快照或工作流。

首次 stage 在事务内调用 Project 的原来源检查：锁作者／当前确切未归档稿修订／原生项目，核原双版本及完整重新编译结果，读取实际资产声明后，保存计划和租约才离开事务。输入名由 scope、原 key、完整命令摘要和声明 MIME 决定，恢复不分配替代名称。

每次暂存领取独立 owner 和递增 bigint fence；已有租约先拿行锁、再读数据库时钟判定。租约为十分钟，Project 单次 stage 使用五分钟 signal；异常保留原计划及租约，到期后可显式按原请求恢复，不提供换名、强制覆盖或清除未知身份的捷径。

事务外先读取 ComfyUI 原名 input：已有时直接核实际原 SHA／解码信息；缺失才读取实际 pinned 文件、核 bytes 与解码后上传。上传固定原名、`overwrite=false`，不做自动重命名回退。上传异常后仍尝试读取原名：只有实际原名完整字节吻合才能承认成功，否则保留未知／不可用；不能用上传 HTTP 成功或文件名本身代替图片证据。

确认后以原 owner／fence／未过期租约再入事务，核整个原 plan 未变，保存实际 bytes、解码信息和首次 verifiedAt，更新完整 SHA 并清租约。回执摘要由原 plan digest、确切 asset／slot／SHA／providerName 与实际 evidence 派生。再次显式 stage 会重查实际远端字节，保持原回执不变；已有文件不符时拒绝而不覆盖。

## prepare 消费与发送前读取

`PostgresGenerationInputs.prepare` 使用调用方 PoolClient 仅读原计划／原 link／已确认回执，再纯编译原已安装工作流；没有 SQL 锁内上传、探针或 provider 请求。需要图片而尚无实际回执时明确拒绝。无图片输入可直接纯准备，不伪造上传回执。

`assertAvailable` 在发送前重新核完整 prepared input、当前仍安装的原连接／工作流和 SQL 原回执，再读取原 provider input 实际字节及解码信息；只读、不上传。显式 `createGenerationServices` 将 registry／source／inputs／ledger／execution／workflow 及 Project options 装配在一起：提交顺序是必需 host gate → 实际 input 只读检查 → 原 workflow 的 SQL lease gate → 单次 Comfy submit。

装配函数不迁移、不起 worker、不 enqueue、不读文件或调用模型。返回的 relay 仍须显式配置并调用。宿主必须提供实际来源／预算／并发 gate、已安装模式、工作流原字节、同库 pool、项目根和 probe；默认 main／Project runtime 仍未自动装入这些配置。迁移函数现在要求 durable 与 workbench generation_links 已安装；没有增添角色 GRANT、built installer 或 SQL 分发入口。

## 项目接口与 SDK

| 项目内 POST 路径 | 语义与边界 |
| --- | --- |
| `generations/connections/list` | 空对象命令／1KiB；最多 32 个完整 pin、8MiB 回复；只列安装声明，`not_probed`，不返回端点／工作流／环境原文 |
| `generations/inputs/stage` | 完整原 prepare 命令／192KiB，Idempotency-Key 必须对应原 prepareKey；32KiB 回复只投影 asset／slot／SHA／receiptDigest，不含 provider 输入名或 bytes |

沿用既有 Project authority 与候选写权限，不改变认证策略。SDK 在首个 await 前捕获原 owner／key／完整命令，核回复 scope／linkId／整个命令摘要；目录核 connectionId 唯一。接口只是连接声明／输入确认，不冒充准备成功、生成完成或媒体归档；本轮没有新增页面按钮或调用接口。

## 静态审阅与后续

连接／字节、数据库／租约与 TypeScript／HTTP／SDK 三面只读源码审阅完成。修复了摘要路径的隐含 2MiB 上限：原快照改复用生产者完整边界，`generationDigest` 按各自声明预算排序并 SHA，原先接受的小记录序列化规则保持一致。没有截断大快照或工作流来规避边界。

后续已接默认配置文件装载／启动调度、实际共享预算预占／结算及物理并发 gate，见[默认运行与资源控制记录](generation-runtime-phase2.md)。实际安装部署、持续观察、无回执的人工证据对账、媒体归档／候选挑选及页面仍待接续。workbench adopter GRANT／verifier 缺口、认证／安全专项和运行验收继续后补。

未运行测试、验证命令、类型检查、lint、构建、评测、CI、CLI、脚本、服务、SQL／迁移、浏览器、HTTP、图片探测／上传、媒体／模型或 Git，未提交推送；实际编译、文件、连接、持久化、并发和出图结果未知。
