# T1.8 / T1.10 稿件关联运行逐页发现

2026-11-24 追加[从原报告返回原剧本](editorial-screenplay-return-phase1.md)：保留实际周期和原稿版本摘要，目标页明确读取后才定位，不改读当前正式内容。

日期：2026-11-23。状态：源码实现，未执行运行验收。

从原大纲、原剧本记录或制片进度带入审阅来源后，审阅页新增“查找关联运行”。用户明确点击后，先读当前类型的目录能力，再读取一页目录及最多 20 份实际报告头；不创建、恢复、修复或审批运行，不调用模型。原创建工作台和普通运行目录仍可独立使用。

## 原选择器与业务主体分开

质量报告的 `sources.objectId` 是审阅主体：剧本为 episodeId，五件套为按 brief 派生的主体 ID，不能拿它当原 candidateId／runId。原来源快照 SHA 也不是 preparationDigest。

`EditorialHeader.sources` 增加可选只读 `origin={kind,objectId,variant}`，从真实已存来源 `selection.key` 投影原候选／运行地址。合规投影原 candidateId；质量逐周期投影原 runId 或 candidateId，并核原租户／项目一致。保留原主体 ID、来源 SHA 和 currentness。

质量的原 `sources` 和原 reportDigest 计算主体保持，计算摘要后才向响应投影 origin；原已存 source.digest 本身覆盖真实 selection。合规原 reportDigest 计算也保持。没有变更已存运行、来源、证明、迁移、游标协议或模型 DTO。旧服务缺 origin 时仍能读报告，但本次发现将其标为 `SOURCE_ORIGIN_NOT_LOADED`，不从主体 ID 猜候选，也不计为“未关联”。

## 本页结果与未知项

目录元信息先核原 runDigest，再按原 `origin.kind/objectId/variant` 匹配来源；匹配可涉及质量运行的第一或第二周期。列出实际关联周期、原来源摘要、currentness、原状态和创建时间。基础关联只说明同一对象／变体，不据此声称稿件准备或人审摘要完全相同、审阅完成、质量通过或法律放行；原稿版本摘要有独立区分。

每页分开计数关联、未关联、未能确认，逐项读取失败保留原 runId 和错误码，不伪装为没有审阅。认证／权限错误终止本次整页，不生成零结果。原目录游标继续上一页／重读／下一页；不自动扫全库或轮询。末页只是此次目录读取的末页，未接入存储、读取未知项和后来新增运行不因此消失。

选择只带入原类型、runId、runDigest 和来源关联条件。父页仍需明确读取报告头，并再次核原运行摘要及同一 origin 关联，才显示正文；手动改地址解除该选择条件。优先定位对应原周期，不自动接受人审理由或改变当前来源。

## 原稿版本摘要（2026-11-23 追加）

原头来源新增可选 `recordSelection`，由真实已存 selection 投影公开写作版本选择器。剧本包含原 candidateId、变体、expectedPreparationDigest 与 expectedReviewDigest；五件套包含原 runId、变体、expectedRunDigest、expectedCandidateDigest 与 expectedReviewDigest。与原 origin 的类型／变体／实际对象绑定，统一投影 helper 不改变原来源和报告摘要主体。

来源发现分别显示“原稿摘要匹配”“原稿摘要不同”“未加载原稿选择摘要”。匹配复用原来源导航的完整摘要条件，不拿 source.digest、reportDigest、episodeId 或 brief 主体 ID 替代原稿版本摘要。缺 recordSelection 的旧响应仍可按基础关联带入，精确版本入口不可用，不推断相同或不同。

“按匹配原稿摘要带入”保存原冻结来源引用，父页明确复读后仍须存在同一版本摘要匹配的周期，才显示报告并定位该周期；缺失或不匹配时拒绝，不静默降级为普通关联。改地址仍解除所选条件，原 frozen／unknown 人审命令不变。

这里匹配的是原写作记录，故意不把 selection 内部的 finalization 投影为新 authority；摘要相符不证明原生采用、当前正式 head 或法务放行。currentness 可同时为 changed，仍按原读取窗口展示。每页“含原稿摘要匹配的运行数”不是完成数量或全项目统计。

## 生命周期与边界

组件绑定 client、generation、项目／租户／本人、原来源引用、导航序号及类型；请求另有 epoch、AbortController、活动／阻塞状态、原 view 与 match 指针。停止、切来源、换身份或旧回包不能选择其他工作区的运行。有人审锁时不带入地址，原 frozen／unknown 命令保持，不增加 pending 类型。

本轮未运行测试、验证、类型检查、构建、CI、浏览器、服务、数据库或模型，未读取真实目录、创建运行、提交或推送。认证安全专项、编辑器验收、法务签核及设计伙伴确认后补，不判完整 T1.8／阶段 1 完成。
