# T1.8 逐项人工保留与豁免明细

继续合规/质量报告阅读的未完成部分：新增质量审阅的逐周期人工保留理由、处理人、时间及原问题证据读取。只交付源码开发记录；按用户当前指示，未运行测试、验证、数据库、浏览器、模型、依赖安装或 CI，未提交推送、未启动服务。认证安全专项及外部验收后补。

## 原始记录和真实问题

`PostgresQualityStore.readWaivers` 沿用 `quality:read`，从原 `camery_quality.waivers` 读取，不增加表、角色或写操作。每条返回完整原 waiver 与实际 QualityFinding；复用原 `waiverRow` / `waiverMaterial`，核对 tenant/project/run/cycle、run/source/result 摘要、findingId、原可豁免属性、target free/model、phase/index、作者理由及记录摘要。

读者不能自报人审记录、actor、reason、source 或“已解决”。返回的 actorId/at/reason 来自原不可变记录，问题、观众影响、建议、连带影响和原文证据仍属于原始 finding。来源过期仍可阅读历史理由，但不据此建立当前来源、法律或成片质量证明。

## 同快照统计与分页

新增读取独立使用 `REPEATABLE READ READ ONLY`；原所有写路径默认仍使用 `READ COMMITTED`，不改变 source-before-quality 的写锁顺序或调用预算。完整历史重放、各周期已保存理由统计、原始页与 finding 验证共用同一事务快照。

请求固定 cycle、expectedStateDigest，可进一步固定 expectedWaiverDigest；完整统计摘要与原 state/source 一起返回。分页按 finding_id 的 C 顺序，真实 offset/limit，最多 50 条。摘要或控制状态变化明确冲突，不能以旧页下标读取新集合后冒充原记录。

历史重放本来就读取各周期 waiver 汇总。新读方法仅复用本次调用的局部 collector；重试清空，跨请求/跨事务不缓存，不用前一次读取的摘要掩盖新理由。空统计保持 digest=null / total=0，只表示该周期没有已存保留理由，不能推断零问题或免除人审。

当前仍需重放原理由集合，深页使用 OFFSET；本轮未测查询计划或实际延迟，未新增 C 排序索引。后续可在保留完整摘要/快照约束下优化 keyset 与索引，不据源码推断大库性能已验收。

## 报告头、完整行和导出

Editorial 的 quality read port 可选提供 readWaivers。没有该能力时，仍返回 `humanReviewDetail:not_loaded`，不开放 waivers 分区；有能力时提供：

- `waiverSummaries`：每周期真实 total、sourceDigest、stateDigest、完整 waiverDigest。
- `humanReviewDetail:available`：表示有明细读取能力，不表示全部已加载、人已读或问题已消失。
- `waivers`：仅 cycle 选择器，不接受 phase/batch；每行完整 `{waiver,finding}`。

报告元信息摘要包含真实 waiver 汇总，所以新增理由后旧报告/游标失效。分区摘要绑定报告、周期、完整 waiverDigest 和总数；原 finding 由 waiver 的 resultDigest 和原仓库重放绑定。每页实际完整前缀可能少于请求上限，续页按真实位置推进。明细中的处理人、时间、理由、原问题和证据不裁掉字段冒充完整记录。

大行沿用原 inline / SHA-256 + 字节数引用及显式完整 JSON 分块导出。文件读取继续绑定原 scope、report/slice 摘要、周期、行 index、原值摘要与长度；不会从摘要卡片编造人审字段。

## 工作台

“合规与质量审阅”页新增质量“人工保留/豁免明细”，按实际周期查看统计和原始行。内联记录呈现 actor/time/reason/target 与实际原问题的观众影响、建议、连带影响、证据，同时保留完整 JSON。超大行明确尚未完整读取并可导出。

合规人类 dispositions 和质量 waiver 保持各自领域，不将质量的保留理由称为合规确认、法务签核或发布放行。控制摘要、逐项历史和当前候选状态分开。本次只读明细之后新增了独立默认关闭的[人工理由保存入口](quality-human-reasons-phase1.md)、另行确认的[周期归并入口](quality-cycle-resolution-phase1.md)和[合规人工处置入口](compliance-human-review-phase1.md)，分别复用原领域事务。理由保存自身不推进周期，合规处置不构成法律放行，不自动调用模型、改稿或采用原生来源。

完整 T1.8、实际数据库并发/容量及阶段 1 仍未由本轮源码证明完成。
