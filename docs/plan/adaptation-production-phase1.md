# T1.2 / T1.4 整篇来源到五件套的制片协调内核

日期：2026-11-23。状态：源码开发，接续 v2.1 阶段 1 的整篇来源、StoryBible 与五件套功能。遵照用户要求未运行测试、验证或 CI；认证、安全专项和外部验收后补。

## 本轮开发

新增受信服务端 `createAdaptationProduction`，以真实导入的完整小说或剧本文档为输入，固定 StoryBible 抽取配置及已保存大纲需求，沿原领域仓库创建运行。它在真实 StoryBible 人工确认后才创建五件套运行，读取五件套实际候选和人工审阅状态。

`observeAdaptationProduction` 只观察真实已保存批次；没有批次返回 awaiting_freeze。它持有 journal/read、领域 read、isCurrent、getBrief 端口，不持有 put、start、入队、合并、确认或采用端口。

后续[独立宿主开发](adaptation-production-host-phase1.md)已增加默认关闭的批次发现、可选 seed 和独立 producer entry；新启动匹配部署范围、作者及实际模型配置，原研究／大纲工作器独立恢复原任务。[只读工作台](adaptation-production-reader-phase1.md)已补本人目录与实际进度阅读，页面创建意图和采用后剧本批次交接仍待接入，尚未安装迁移或扩权运行角色。新增安装函数仅为源码入口，没有独立安装 CLI／bundle 接线，当前页面和工作器不会自动启用该内核。

## 固定批次

完整 v1 意图最多 32 KiB，保存业务 tenantId／projectId／productionId／authorId、来源 documentId／kind／原 revision／sourceDigest、StoryBible method pin、两个完整规范化 execution、显式分块字符／字节上限，以及原大纲 briefId／revision／digest。

后续[公开创建接线](adaptation-production-start-phase1.md)保留 v1，新增 v2 的 launch.expectedPreparationDigest，用于完整原准备命令与回执恢复；同一 32 KiB 边界、执行规范化与稳定运行身份继续共用。后端／SDK 创建已接，页面创建及待确认命令界面后补。

来源固定为原导入的整篇文档，没有截取片段或自动追随 latest 的输入。完整原文保留原来源仓库边界，不被 32 KiB 意图限制裁剪。StoryBible 实际分块数量及总预留仍由原 start 校核；内核不会按预算删章或少读一部分。

`PostgresAdaptationProductionStore` 在任何新运行之前追加完整意图。相同业务 scope／productionId 的不同完整摘要冲突，原批次不能通过改作者、模型、来源或大纲来覆盖。受信目录按作者筛选、每页最多 20 项，只输出批次摘要和稳定运行编号；实际进展始终沿领域记录读取。

两个运行编号只由 tenantId／projectId／productionId／stage 计算。它们不包含配置摘要、新 head、作者、时间或轮询次数。显式更换 productionId 表示新的生产意图，不是未知结果的重试方式。

## 原运行恢复和人审

每轮保存／恢复不可变意图，再读取两个固定原运行。只有 BibleError NOT_FOUND／run，或 OutlineError NOT_FOUND／outline run／run，才表示该运行不存在；缺少来源、缺表、存储损坏及其他读取错误直接保留。

已有五件套运行要求存在同一批次原 StoryBible 的真实确认记录，并绑定原来源、候选、确认摘要和完整五件套来源投影。缺少前置记录时报告冲突，不重建上游运行“修复”付费任务身份。已有运行优先恢复，不要求新的来源 head 或模型配置才能识别原记录；旧工作器继续负责原已付费结果和尾部。

没有 StoryBible 时，每轮最多调用一次原 BibleStore.start，返回 bible_created。实际分块研究、跨块候选合并和用户确认继续由原功能完成；协调器只报告 awaiting_bible、awaiting_bible_review、bible_rejected。

确认后的新五件套启动还读取当前来源和最新大纲需求，要求与批次 pin 一致。变化分别返回 source_changed 或 brief_changed，不能静默更新意图或新建替代运行。最终 start 仍沿原来源锁与 brief 检查保存，跨读取窗口的并发变化沿领域冲突处理；分散读取不宣称原子当前性。

五件套来源描述由真实 StoryBible run digest、原文版本／摘要和实际确认 review digest 构造；材料沿原 captureStoredOutlineSource 从受信仓库已重建的人审投影提取。内核不接受调用方摘要作为审批，也不把批次提出人冒充审阅人。

五件套创建后返回 outline_created，随后为 awaiting_outline、awaiting_outline_review、outline_rejected 或 outline_reviewed。所有状态均为 snapshot_at_read。sourceCurrent／briefCurrent 只在准备新下游运行时读取，其他情况保持 not_loaded，不能推导旧来源持续有效。后续宿主接线在每个新 start 前比对实际部署 preset；已有原运行的识别和恢复不受该配置检查替换。

## 接续和停止

每个协调实例拒绝同轮重入；不同实例仍由原批次事务锁和原运行键处理幂等与冲突。每次异步读取后、每个新 start 前检查停止信号。停止期间已经提交的意图或运行沿同一身份恢复，不宣称已回滚。

内核没有 Task、模型、预算结算、Question、Issue、人审确认或原生采用写端口。原 Bible／outline 工作器继续独占入队、预算、实际付费调用与未知结果恢复；本轮不改变它们的运行配置或开关。

outline_reviewed 仅表示原五件套存在真实人工审阅。nativeAdoption、screenplayProduction、qualityReview、complianceReview 均明确 not_loaded。用户沿原页面正式采用五件套后，后续[多集剧本制片](screenplay-production-phase1.md)才消费实际采用计划和精确四账约束；这两段批次的自动交接仍待接线。没有声称黄金小说已完成十集、剧本已定稿或法务已签核。

新增独立 migration SQL 和 migrateAdaptationProductions(pool)，依赖已安装项目、StoryBible 与五件套表；校验和账本与安装锁独立。新表只存不可变意图，不存推算“完成”状态，SQL 撤销 PUBLIC 权限，启动不建表、不授予权限。运行角色的最小 SELECT／INSERT 和安装部署后补。

## 证据边界

本轮仅进行源码开发与源码阅读。业务、TypeScript／接口及数据库存储源码审阅未发现明确可行动问题；该结论不构成执行通过证据。

未运行测试、验证、类型检查、lint、构建、脚本、Git、CLI、SQL、数据库、迁移、浏览器、服务、模型或 CI；未提交推送、创建真实批次或保存真实人审。实际安装、原记录恢复、工作器接续和黄金路径执行均未验收，阶段 1 未判完成。
