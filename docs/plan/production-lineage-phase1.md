# T1.2 / T1.4 / T1.6 上游批次与多集剧本持久关联

日期：2026-11-23。状态：源码开发，接续[采用后制片准备](outline-production-handoff-phase1.md)。按用户要求未运行测试、验证或 CI，认证安全专项及外部验收后补。

## 真实证明与不可变关联

共享 @camery/ir/production-lineage 定义可选上游请求 productionId／expectedIntentDigest，以及原批次 id／intentDigest、五件套 runId／runDigest／candidateDigest／reviewDigest 和 sourceDigest 的完整关联。

来源及新保存若请求关联，必须读取当前 caller 同 scope／owner 的实际 journal，沿 observeAdaptationProduction 核原 StoryBible 确认、五件套人审与整批绑定，再对照实际 ScriptSourceView native plan 的原 run／brief／候选／人审／source pins。不能仅凭同名标题、相同 sourceDigest 或客户端自报状态关联；错误不自动降级为未关联。

关联核对仅复用现有 AdaptationProductionReadOptions，不持有模型、Task、批准或采用写端口。与 ScriptSource 是独立观察，不宣称永久当前；实际新生成继续沿原锁序、来源版本及四账证明检查。

带关联的新意图为 v3：完整 v2 launch pin 加 upstream proof，其 sourceDigest 必须等于固定大纲 sourceDigest。未关联继续 v2，原 v1／v2 字段、缺少可选键时的 canonical 摘要及每集固定身份保持。首集 pin 适用于 v2／v3；后续仍等真实人审、采用与精确四账，不以关联替代。

原命令从实际 v3 intent 推导上游 key，完整 commandDigest 必须相同。start／record 继续先恢复 journal 原体，再判断当前作者、开关、来源或模型；已有回执与已存 v3 目录不要求上游 reader 仍可用。旧批次不能通过重试补入关联，也不自动升级或分配新运行。

## 入口、seed 与目录

ScreenplayLaunchModule 可选接现有上游阅读端口，没有新凭据、迁移、授权或 worker 开关。caps 仅在同项目接线存在时宣告 upstreamEnabled；原回执恢复不靠该能力。

旧 seed 只允许 v1／v2 新登记。v3 文件标 seed conflict 并跳过 put，不能凭自报 proof 绕过来源 API；已存 v3 仍继续目录恢复。冲突不阻其他原批次或独立生成任务。

目录的 page.items 是冻结数据，本轮修正为 remaining=[...page.items] 后 shift，避免非空目录在恢复前失败；原元素仍只读。

## 界面与文件

从上游批次定位五件套、实际采用并读取原生接续后，App 仅在同 scope／client／owner、同 run id／digest 及已有非空候选／人审摘要相符时带原批次 key。用户明确接受后，selection 引用和 sourceKey 保留关联要求；缺少阅读能力时阻止这条路径，不自动删 key。用户可明确解除定位与关联，原 pending 不受影响。

SDK 核请求与 proof 一致，来源及固定动作核完整原运行／人审与原生接续；完整 SourceDigest 包含关联。旧恢复文件继续可读，可选请求与实际 proof、全量 SHA 和完整七字段回执同时匹配。现有 22 类 pending 保持，没有自动保存或本地持久化。

普通进度读取只显示“创建时固定的上游关联”，不把关联存在推成当前完成、质量或法务通过。后续新增[上下游链路明确阅读](production-chain-phase1.md)，独立读取真实上游原记录并保留分别观察的边界。

## 证据边界

业务与 TypeScript／React 纯源码审阅后，已修正 v3 seed 跳过关联核对及冻结目录原地 shift 两处问题；复读未发现该范围剩余明确问题。源码结论不构成运行通过证据。

未运行测试、验证、类型检查、lint、构建、脚本、Git、CLI、SQL、数据库、迁移、浏览器、渲染、服务、模型或 CI；未提交推送、保存真实关联或推进实际剧本。版本兼容、真实关联、回执恢复及完整制片链均待执行验收，阶段 1 未判完成。
