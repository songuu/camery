# T2.4 正式场景来源选择与画面上下文

2026-11-25，接续[结构化制作字段](scene-anchor-production-phase2.md)。本轮接上正式目录选择和只读画面文字消费；没有运行接口、模型或页面。

## 正式场次与轴线来源

[SceneAnchorSourcePicker](../../packages/web/src/SceneAnchorSourcePicker.tsx) 复用既有工作台的正式场次项目页，以及按 scene scope 读取的地点依赖页。新建和修订场景根均已接入；固定编辑基线的原生项目、快照／写版本、schema 和业务项目，不把新基线填回旧稿。

先明确读取场次，再读取该场地点。完整行通过原工作台 row ID/version 绑定和原生 scene/location 结构，地点 ID 必须等于所选场次的 `location_id`。用户从完整地点的 spot 列表选择两个不同端点，单独点击应用，才把场次／地点版本及两端 ID 填入原结构稿。原轴线说明与光线句保留，页面提示核对。读取完成本身不改稿，也不生成示例站位。

场次每页最多 20 项；地点依赖查找最多 128 页，有 cursor 循环、重复 ID、计数和同 head 约束。一个完整地点最多 2048 个站位，超过范围整体拒绝，不裁掉站位后冒充完整来源。每个完整响应限 1 MiB。空地点、少于两个站位、失败和来源变化都保留原编辑稿；手填确切 ID/version 与明确历史保留仍放在高级录入中。

只读操作有 client／scope／active／blocked epoch、AbortController 和卸载围栏。迟回不能跨项目更新来源，应用仍进入原完整命令冻结、提交、审阅与采用流程。原恢复文件格式无需改版本；没有增加自动读、后台写或付费操作。

## 画面字段消费者

[scene-frame-context.ts](../../packages/ir/src/scene-frame-context.ts) 从宿主实际 adopted v09、确切双版本和原生历史组装画面上下文：

- 必选结构化场景根，或直接引用该根版本的派生视图；来源默认要求当前，明确保留时沿原可信历史读取固定根、场次、地点和资产声明。
- 原完整场景描述、所选最多 16 个道具根的说明及真实尺寸进入 `appearance`；所选派生方向与视图说明进入 `camera`；本场光线句进入 `dramaticLighting`。
- 可选画风根的完整描述与 `frameText` 进入 `style`。老画风根没有分层字段时沿完整 description。`anchorText` 和中性 `anchorLighting` 不进入画面 sections。
- 输出保留确切根／派生／画风／道具原生声明、场次与地点 pin、轴线端点标签、完整分层文字、readSet 和明确保留理由。场次剧本文字和未使用地点描述没有标成已消费内容。

完整命令上限 256 KiB，完整响应含传输封套限 960 KiB；超限拒绝，不缩短正文或减少道具后继续。`mediaProof: not_loaded`、`generationState: not_requested`、`budgetState: not_reserved`、`nativeState: not_changed` 明确表示当前边界。

纯准备器不装载媒体、编译模型模式、分配请求 ID、排队、计费或采用。后续关键帧流程仍须另外处理机位／动作、输入槽位、参考图数量、模式能力、费用与原请求恢复；本上下文不证明这些步骤完成。

## HTTP、SDK 与只读页面

新增 `POST /api/v1/projects/:projectId/anchors/frame-context/read`，复用已有 `project:read` 和实际 native 映射，先核双版本和项目，再读真实来源。没有写 intent 或新表、事务、迁移、授权配置。路由请求上限同步为 256 KiB，响应保留完整预算。

SDK 对完整命令和响应做有界结构捕获，并绑定原项目、双版本、目标、所选画风／道具、场次／地点、轴线、保留选择及完整 sections；响应绑定不替代服务端原生历史或媒体证据。

原生目录可打开[只读画面上下文](../../packages/web/src/SceneFrameContextPane.tsx)，固定原目标后从同 head 根目录明确加入画风和道具，或者明确保留目标来源树并填写理由。换目录行不自动改选择；读前核同一 head，迟回受 epoch／client／active／revision 围栏约束。完整预览按场景与道具、方向、光线、画面画风显示；关闭只取消只读请求，不触碰原写入或付费命令 owner。

## 边界

仅完成源码开发与源码审阅，运行效果未知。按用户要求未运行测试、验证、类型检查、lint、构建、CI、SQL／迁移、CLI、服务、worker、浏览器、实际模型／预算／媒体文件或网络操作；未执行 Git、提交或推送。认证、安全专项、编辑器、法务与设计伙伴确认后补。站位／机位几何、关键帧实际生成和阶段 2 其他任务继续开发，未宣称 T2.4 或阶段 2 完成。
