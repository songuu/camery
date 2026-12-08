# T2.3 集段造型图像试镜与完整引用候选

2026-11-25，接续[正式造型候选工作台](appearance-native-workbench-phase2.md)。本批把实际已采用的 Appearance 接入现有 Comfy 试镜准备／原子启动／独立 worker／参考图传输／归档／实际选图与采用源码链路。没有调用模型、连接真实 Comfy、写实际素材文件或执行采用。

## 固定正式造型和身份根图

[试镜协议](../../packages/ir/src/anchor-casting.ts)新增可选 command.appearance 固定 ID／version；source.appearance 记录实际 adopted Appearance 的名称、完整描述、原 sceneIds，以及实际 character id／version／name。范围最多 256 场，与本阶段人审计划边界一致，不裁剪描述或场景。

造型模式必须明确选择 derived view、使用根参考图，且根为 character、原根图有覆盖 asset 的 native lock。根锚点与正式 character 不按名称自动配对，用户明确选择身份根图。不能退化为没有根图的自由文字出图，不能借风格根或场景根充当角色身份。

[准备器](../../packages/server/src/anchors/casting-prepare.ts)从实际当前 adopted head 读取完整 Appearance／character，将两者 exact version 加入 readSet。正式造型不能由命令提供内容或从旧版本隐式继承；prompt 保留完整根身份基线并明确分隔本次正式造型描述，仍使用中性均匀平光、原视图规格与原可选画风。完整内容超模式限制时拒绝，不自动摘要或截断。

原 preparation／record／compiled workflow／candidate request digest 包含新增原来源。后续新付费调用仍经过既有实际 source、held budget、精确 mode／connection、根图传输与原 journal 边界；不新增付费重试、fallback model、下载或独立预算路径。

## 保留旧记录与原回放

新增 appearance 字段均 optional、无默认值。无该字段时，旧命令和 source 继续保持字段缺席，原 prompt 字节不变；旧三操作选择、原来源／预算／归档回放继续沿原协议。record codec 核新增字段 presence、命令 pin、实际 Appearance／character readSet，web receipt 再匹配同一原 pin。

有新字段的准备快照明确保存原造型内容与范围，不因当前 native 描述或范围变化而改写旧任务。新生成或后续采用所消费的当前版本变更会由原 source／CAS 检查拒绝；已付费原归档继续保留，不自动重生或迁移到新 Appearance。

## 选图后的五操作候选

普通试镜仍为原 Asset／target image／lock 三操作。造型图像选择额外固定 appearanceReferenceId 及宿主的两个 operation IDs，[纯编译器](../../packages/ir/src/anchor-casting-native-prepare.ts)在同一完整候选中：

1. 新增对应实际归档文件的 ready image Asset。
2. 更新所选派生视图的精确 asset 引用。
3. 加入原 target asset 锁。
4. 新增 actual、purpose=character 的 AssetReference，指向同一新 Asset，controls 保留原正式造型描述，明确不改变身份、剧情、范围、镜头与戏剧光线。
5. 替换原 Appearance，保留原角色、名称、描述、scene_ids 和全部既有 reference_asset_ref_ids，只追加该新引用；native engine 负责推进对象 version。

全部新增身份互异且未占用，额外 ID 的 presence 与原 source.appearance 严格一致。完整原 Appearance 和 character 内容／版本在 candidate base 中重核，两个 pin 显式写入 base_revisions；原对象变化不能静默覆盖旧图片引用。没有先生成孤立引用、后补另一份单独造型命令的半包路径。

[native selection adapter](../../packages/server/src/anchors/casting-native-selection.ts)在物理 materialize 前核分支与额外 IDs 的完整性；采用时继续用 caller 的同一 client 读取实际 completed archive／真实文件证明和 immutable base，按三／五操作分支重建整个 request，再核实际 native changes.request。没有新 SQL 表、迁移、task／budget 锁或权限声明。

Project private intent、host operation ID 分配、web pending／实际 candidate 捕获和恢复同步支持三／五操作；完整 casting source 一律 indivisible，直接与 shared 采用仍沿同一既有 source guard，通用拆选不能丢掉 Appearance 更新或 AssetReference。

## 页面选择与付费前查看

[正式造型目录](../../packages/web/src/CastingAppearancePicker.tsx)只读实际 Workbench adopted appearances，绑定 native project／schema／snapshot／writeVersion，完整描述和原对象身份与 ref 一致，支持独立分页及旧响应取消。没有自动人物、示例造型或按名称寻找根图。

[试镜编辑器](../../packages/web/src/AnchorCastingEditor.tsx)新增明确的造型图像复选框，初始关闭；开启后必须明确选择正式 Appearance、派生视图和支持根参考图的安装配置。冻结时 Appearance、target、style 都须来自同一已读双版本；原实际配置 pin、种子、预算帽及 pending owner 保持原流程。关闭造型模式会移除该选择，不在旧命令中补 undefined／null 字段。

原保存回执在付费 launch 前展示正式造型／角色版本、完整描述和 sceneIds。选中的实际归档图只表示固定生成来源，仍需用户审阅图像效果；选择页面说明完整五操作的影响，再由既有版本工作台读取真实差异并明确采用。当前代码不把 byte/dimension 匹配称为语义质量或权利签核。

## 运行状态与后续

T2.3 从识别、原任务／预算、结果读取、人审、文字 Appearance 候选到造型图像试镜与原图引用候选的源码接线已持续补齐；真实连接、识别质量、出图一致性、断线和采用仍未验收。阶段 2 的 T2.4 场景锚点／轴线视图、声音锚点与导演分镜等任务继续按 v2.1 推进，不缩减到本批已写部分。

本批仅源码开发及一般／TypeScript／React／数据库源码审阅。未运行测试、验证、类型检查、lint、构建、CI、SQL／迁移、CLI、服务、worker、浏览器、真实 Comfy／模型／预算／配置／媒体文件或网络操作，未提交推送。认证／安全专项、编辑器验收、法务签核和设计伙伴确认继续后补，阶段 2 尚未完成。
