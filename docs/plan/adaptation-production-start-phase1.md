# T1.2 / T1.4 上游制片意图创建与原回执恢复

日期：2026-11-23。状态：后端与 SDK 源码开发，接续[上游协调内核](adaptation-production-phase1.md)、[独立宿主](adaptation-production-host-phase1.md)及[批次阅读](adaptation-production-reader-phase1.md)。遵照用户要求未运行测试、验证或 CI；认证安全专项与外部验收后补。

## 只固定完整意图

新增准备、显式创建和原回执查询应用边界。准备读取真实整篇来源及已保存五件套简报，核对原版本／摘要，按明确分块限制重建完整 ChunkPlan，再以实际 chunks 数校核 StoryBible 总预留。没有按预算删章、按页面截取原文或静默换模型。

创建仅向原 PostgresAdaptationProductionStore.put 追加不可变批次意图，不创建 Bible／outline run、不入队、不调用模型、不保存人审或正式采用。独立 producer 若另行启用，之后沿原批次身份推进，领域 worker 继续独占实际任务及付费未知结果恢复。

后续[创建与恢复界面开发](adaptation-production-start-workbench-phase1.md)已补源／简报选择、完整准备展示、明确保存及第 22 类 browser pending，原 21 类保持；本轮仍未由实际浏览器发起真实请求或验收。

## 准备数据

query 只接受 documentId／kind／expectedRevision／expectedSourceDigest、briefId／expectedBriefRevision／expectedBriefDigest，以及明确 maxCharacters／maxBytes。scope 和提出人来自原会话，不接受正文、方法包、模型配置或另一个 author。

小说从原存储 read 返回的完整导入文档及真实 snapshot.revision 重建；剧本核真实 summary 的文档身份和 kind，再读取完整原文。原 captureSource／createChunkPlan 继续负责格式、原文摘要、结构定位和 4096 分块上限；新应用不会把 UI 章节页当作完整输入。

返回最多 32 KiB 的只读准备元数据：固定来源和简报、计划集数、完整字符数、实际分块数与 planDigest、分块限制、两个实际 preset 摘要、两个阶段各自币种／预留 tokens／预留 cost／限额及 preparationDigest。价格／预留／预算／方法都进入 preset pin，caption label 只在能力返回，不影响固定准备摘要。

StoryBible 先按真实 chunks 验证总预算再报告数量乘积；五件套按既有单阶段执行配置核预算。准备不会预留或结算真实账本，数额不代表实际使用、最终总价或法务已确认。

来源和简报是独立读取的 snapshot_at_read；变化会使本次 pin 不符而冲突，分散读取不宣称同一事务的持续当前性。意图保存后若来源再变化，原 worker／store 在实际新运行和付费调用前沿原锁序及 current 检查阻止新工作，不自动更新意图。

## v2 与完整原命令

原 v1 内部意图结构和摘要语义保留，旧 seed／目录／协调器仍可读。新公开创建保存 v2，只增加 launch.expectedPreparationDigest，固定完整来源准备观察。v1／v2 共用原严格字段和规范化 execution，两个运行编号仍只来自 scope／productionId／stage，版本升级不重发运行。

公开 start command 固定 productionId、完整 query、expectedBiblePresetDigest、expectedOutlinePresetDigest 和 expectedPreparationDigest。服务端用真实当前 preset 与整篇来源重新准备，全部 pin 一致才保存 v2。客户端不选择另一模型身份或改写受信方法配置。

原命令可从已保存 v2 intent 的完整正文、源／简报 pin、分块限制、固定 method／execution 与原 preparationDigest 派生；原回执必须与同一完整 commandDigest 相符。相同 productionId 的不同内容冲突，不覆盖原批次；旧 v1 没有该公开命令语义，不能被新请求冒充升级覆盖。

start 和只读 record 都先读取真实 journal 原体，核 scope／原 owner／完整原命令。已有记录的恢复先于当前部署 author、新启动开关、来源和模型配置判断；实际缺表、存储错误、scope 不符或损坏不当作缺少原记录。

只有确实不存在原记录时，start 才要求当前部署 author、新启动显式开启、原 task:run 及完整准备一致。只读 record 使用原 project:read 与原 owner，可以在新启动关闭或当前模型缺失时恢复原回执，不推进批次。

回执含 commandDigest／intentDigest、稳定运行编号、来源／简报／chunkLimits、两个 preset pin 和 preparationDigest，另带完整 receiptDigest。dispatch 为 not_requested，humanReview／nativeAdoption 为 not_loaded，registeredAt 为 not_recorded；运行编号是固定身份，回执不声称该运行已经建立或任务费用已结清。

## 部署与接口

独立数据池复用原来源／简报读仓库和不可变批次 journal。向 application 暴露 journal.read/put、novels.read、scripts.read 和 outlines.getBrief，模型端仅注入现有 runtime 的 presetFor，不注入 sessionFor、Task、预算账本或领域 start。

配置使用 CAMERY_TENANT_ID，新增：

- CAMERY_ADAPTATION_PRODUCTION_LAUNCH_ENABLED：默认 0，开启应用端口接线。
- CAMERY_ADAPTATION_PRODUCTION_START_ENABLED：默认 0，仅控制新意图保存；保留 LAUNCH_ENABLED=1 时关闭新启动仍可读原回执。
- CAMERY_ADAPTATION_PRODUCTION_PROJECT_ID／AUTHOR_ID：固定业务 scope 和当前可创建的提出人。
- CAMERY_ADAPTATION_PRODUCTION_DATABASE_URL_FILE：专用数据凭据，复用已有普通文件、实际 8 KiB、严格 UTF-8 与 PostgreSQL URL 读取；拒绝明文 DATABASE_URL，无 API／采用／任务凭据回退。

main 已接独立 runtime 和 close，现有 Bible／outline 配置仅提供实际 preset；没有模型时能力标不可创建，但原回执恢复仍不依赖 preset。开关不自动打开 producer，也不新增项目映射、安装迁移、授权运行角色或启动 worker。专用角色所需 journal SELECT／INSERT、来源／checkpoint／brief SELECT 由安装方后补，本轮未执行数据库或角色专项。

新接口沿已有 session 和 project:read／task:run 策略，没有新增登录流程或移除原检查：

- GET /api/v1/projects/:projectId/adaptation-production-start/capabilities
- POST /api/v1/projects/:projectId/adaptation-production-start/preparation
- POST /api/v1/projects/:projectId/adaptation-production-start
- POST /api/v1/projects/:projectId/adaptation-production-start/record

新增 @camery/ir/adaptation-production-start 统一有界 query／command／preparation／receipt；共用 chunkLimits 与原内部 intent 保持一致。SDK 对 scope／owner、完整 query／command 字段和所有预期摘要核对，再重算完整 preparationDigest／receiptDigest；记录恢复使用独立只读路径。实际授权仍由原服务端策略决定，文件或无密钥摘要均不提供权限。

## 当前证据边界

业务与 TypeScript／接口纯源码审阅未发现明确可行动问题；源码结论不构成实际运行通过证据。

未运行测试、验证、类型检查、lint、构建、脚本、Git、CLI、SQL、数据库、迁移、浏览器、服务、模型或 CI；未提交推送、准备真实文档、保存批次或读取真实回执。接口、预算摘要、原回执恢复及数据池尚未实际验收，完整阶段 1 未判完成。
