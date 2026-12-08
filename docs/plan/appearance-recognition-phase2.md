# T2.3 带原文证据的造型变化识别

2026-11-25，接续[正式造型时间线](appearance-timeline-phase2.md)。新增连续集场完整来源、固定识别方法、结构化待审观察、原文证据匹配及只读准备页面。没有实际调用模型；持久化执行、人工审阅、按集段变体准备／生成仍继续开发。

## 实际来源与连续范围

[协议](../../packages/ir/src/appearance-recognition.ts)固定业务 owner、native tenant／project／package、原 snapshot/write、目标人物、分集和可选首尾场。首尾都须在同一正式分集，并按 native order_key／稳定 ID 构成连续范围；null 明确表示整集。

[原文投影](../../packages/ir/src/appearance-recognition-context.ts)从一次实际 adopted native head 读取所选范围全部场景正文、开场／结束状态、全部节拍摘要和全部台词 text／delivery。包含其他人物以及人物表未列出目标角色的场景，不按旧造型索引或对白过滤来源；旁白／画外音保留实际类别和 speakerId。没有范围外隐含前情。

原分集／人物／场／节拍／台词及全部该人物既存造型组成精确 readSet。现有造型描述仅为参考库存，适用索引只投影范围内 scene_ids，不作为当场外观证据。正文与独立台词可能重复，仍保留完整原来源，不摘要替代。

每个原文 block 具有固定 collection／id／version／field、sceneId 和确定性 blockId。一次至多 256 场，完整 context 最多 1,015,808 字节，source envelope 最多 1 MiB；超量拒绝，要求显式缩小连续范围，不省略场、截断正文或自动分批执行。

[只读应用](../../packages/server/src/anchors/appearance-recognition-source.ts)先解析当前身份与业务／native 归属，再读取一次原 head 并核 native package 和双版本。`POST /api/v1/projects/:projectId/anchors/appearance-recognition/source` 仅返回完整 source/context 摘要，不保存记录、不分配身份、不创建任务／候选、不预占预算、不发起模型或媒体请求。导入或重算本地摘要不能建立实际 native 来源权限。

## 方法与待审观察

[原生固定方法](../../packages/script/src/appearance/node/method-assets.ts)为 `appearance.recognize@1.0.0`，复用 MethodRegistry、已有严格 DTO 子集和 structured generation。方法只给受信指令，剧本、人物与造型文字留在不可信 source envelope，不授予权限或产生采用／法务证明。

输出 observation 包含局部 ID、准确人物／场景、initial_description／change／explicit_continuation／ambiguous、服装／头发／妆容／配饰／状态等 facets、简短 before／after 提案，以及逐字 evidence。未知 before 保持 null，初次描述不编造前态；没有明确延续证据不能自动继承造型。

[证据匹配](../../packages/ir/src/appearance-recognition-evidence.ts)要求原 contextDigest、唯一 observation／facet、原场顺序、至少一段本场原文；额外佐证只可来自范围内本场或更早场，不可引用未来场。UTF-16 半开 start/end 必须精确切出 quote，不拆代理对、不归一化空白或 Unicode；现有造型描述不是可冒充本场原文的 block。

coverage 与完整选场顺序一一对应，每个 observation 恰在所属场登记一次。无明确变化时仍需逐场列 no_explicit_change_found，且不冒充“确实不存在变化”；歧义保留 uncertain。字面证据和完整覆盖只证明结构对应，不能证明语义归属正确、模型质量通过或人工已经批准。

## 显式 Node 执行内核

[generation](../../packages/script/src/appearance/node/generation.ts)提供 prepareAppearanceRecognition 与 generateAppearanceRecognition。准备固定完整来源、方法 pin 和实际 structured request inputDigest；执行只调用一次受信 MethodRunner，核 tenant／connection／mode／call 身份、原方法、真实 trace、input/output digest 与 ModelReceipt。区分 live_model／synthetic_replay，不伪造模型证据。

完整结果仍为 candidate／not_reviewed，nativeEffect 和 mediaEffect 均 not_requested。模型响应后证据或结构不符会失败，不自动修复、重试、换键或生成原生对象；未知调用异常保持 unknown outcome。完整输出最多 512 KiB，结果包最多 2 MiB。

后续已补[原 run／共享预算原子启动及可选 HTTP／SDK](appearance-recognition-launch-phase2.md)，当前仍未装配运行配置、worker 或执行页面。实际付费调用前的来源／额度检查、结果保存和 unknown 调用对账仍须宿主完成，之后才能向用户开放执行按钮；当前不能凭本地 source 文件直接进入原生采用。

## 页面与 SDK

SDK readAppearanceRecognitionSource 绑定完整 query、owner、native project／package、原版本、目标与范围，并对应 source/context 两个摘要。[来源面板](../../packages/web/src/AppearanceRecognitionSourcePane.tsx)复用 formalScriptCatalog 读取全部正式分集／场目录，独立于人物时间线已有出场索引；可选择整集，或跨目录页选择同集连续首尾场。

准备按钮只读取来源，页面显示完整场数／原文块／readSet 数与原摘要，可明确选择一场阅读所有原文。不会将来源读取显示为模型识别成功、已保存任务或已批准造型。scope/client、native 包与双版本、人物、active 改变时 render 即隐藏旧选择和结果，取消在途只读操作；不需要把只读请求包装成可能已付费的 pending。

## 当前边界

本批仅源码开发与只读源码审阅。未运行测试、验证、类型检查、lint、构建、CI、SQL、CLI、服务、worker、浏览器、模型调用、真实配置／凭据／媒体／文件导入导出或网络操作，未提交推送。来源读取、字面匹配、真实模型质量与页面行为均未运行验收。认证／安全专项、编辑器验收、法务签核及设计伙伴确认继续后补；T2.3 与阶段 2 尚未完成。
