# T2.7 正式镜头的机位与场景参考取用核心

本轮为源码开发与只读审阅，不构成运行或人工采用证据。

后续源码进展：正式镜头选择、机位／参考选择、完整原请求恢复和审阅导航已接入，见[页面记录](shot-camera-workspace-phase2.md)。已采用绑定的生成／画面上下文消费继续；下方剩余项保留本记录写入时范围。

## 正式镜头字段

- 仅 v09 的 `NativeShotSchema` 新增可选、无默认值的 `blocking`。既有 v05–v08 镜头和旧包缺省正文／摘要保持原样。
- `camera_placement_id` 继续记录实际机位 ID；`blocking.plan` 固定包含该机位的已采用 BlockingPlan ID／版本，不借当前最新布局解释旧镜头。
- `blocking.reference` 固定原派生视图 ID／版本与图片声明（资产 ID／版本／SHA），或记录明确不使用参考的理由。没有图片字节可用性、许可或现场测量证明。
- automatic 只接受原完整来源目录中唯一匹配；多匹配必须 explicit 选择并给理由，零匹配不能自动补造。不使用参考须 none 和理由。
- 新准备只更新镜头的 `camera_placement_id` 和 `blocking`，作为单个完整操作提交。保留视觉目的、镜头尺寸／镜头运动／焦距、动作、时长、手写说明、既有 `anchor_refs` 和其他字段。
- 只有裸 `camera_placement_id`、没有新 pin 的旧镜头仍视为未证明布局归属，不自动补绑。

## 来源、旧版本与拆并

- 将机位朝向计算移到纯 `camera-scene-orientation.ts`，既有 `blocking-references` 继续 re-export，避免 native graph 反向依赖上下文模块形成循环。
- `shot-blocking-source.ts` 共用原布局完整 source facts、朝向、同根／同版本 view 和实际 ready 图像声明计算 eligible 目录；Native 候选、图边界和历史证明使用相同规则。
- 新准备要求实际 adopted 镜头和布局在同一场，layout source 仍与当前完整来源一致；不悄悄换根、换布局版本或更改机位坐标。
- 中央历史断言只从 state.head／实际 ObjectRevision 读取已采用布局，不读取 proposed preview。继续证明原完整视图／资产成员、人物版本和导演阐述自身的原剧本来源。
- 布局或其上游来源变化时保留旧 pin，并给出 `STALE_SHOT_BLOCKING_SOURCE`。旧参考不会被新的视图或资产元数据冒充证明。
- 修复 v09 拆并替代镜头仍使用旧严格 Shot schema 的阻断：v09 split／merge into 和执行解析使用 NativeShotSchema，完整 blocking pin 可保留；旧版本解析路径不改，结果仍进入中央 native 图与历史断言。
- 正式读取投影增加布局、原视图和资产声明的明确版本关系。

## 准备接口与 SDK

- `POST /api/v1/projects/:projectId/direction/shot-camera-context/read`：固定实际项目／快照／写版本、镜头版本、布局版本及机位，读取完整原镜头、布局、上游上下文和候选目录，核全包与上下文摘要。
- 单镜头完整记录预算 256KiB，完整上下文 4MiB。超过预算明确返回 INPUT_LIMIT，不截断正文；候选编译也拒绝产生超预算的新镜头。
- `POST .../direction/shot-camera-candidates`：32KiB 完整选择命令，先按原 applicationId／摘要／actor／target 查原意图，再处理新准备。host 重读 actual source，caller 不提供 head、history、author 或自己拼装的实际图片证据。
- `POST .../direction/shot-camera-candidates/read`：只读恢复实际原意图／候选，不 finish 未确认写入。
- 候选固定完整上游读集、layout pin 和 shot pin。仅一个 update 操作包含机位及原参考，不拆字段采用；现有版本引擎继续处理锁、并发、历史与人工决策。
- SDK 接入完整原来源摘要、单操作／双版本／镜头版本／机位／布局／选择的响应绑定。没有自动调用生成、图片读取、预算预留或采用接口。

## 剩余与执行范围

页面上的正式镜头选择、机位／参考选择、完整原请求恢复、审阅导航及生成上下文消费继续接入；本轮不宣称 T2.7 完成。

已做独立 domain/history 与 compiler/host/SDK 两面的源码审阅，并修复拆并兼容问题。按用户要求，未运行测试、验证、类型检查、lint、构建、CI、SQL／迁移、脚本、服务、worker、浏览器、真实配置／凭据／图片／模型／预算请求或 Git 操作，未提交推送、真实准备候选或实际采用内容。认证、安全专项与运行验收后补，运行行为未知。
