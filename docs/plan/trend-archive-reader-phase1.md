# T1.14 热点规则报告真实归档阅读

在趋势审阅页增加真实反同质化规则报告归档，保留原文件导入和运行回执工具。此记录描述源码开发；按用户要求未运行测试、验证、类型检查、数据库、浏览器、模型、依赖安装或 CI，未提交推送、未启动服务。认证安全专项、编辑器验收、法务签核及设计伙伴确认继续后补。

## 原归档身份与状态

复用 `PostgresTrendReviewArchive.read`，使用当前会话确定 tenant、业务 project 和 subjectId，用户只填写真实 taskId 与 reportId。原归档仍按 tenant/project/task/subject 共同读取，正文不能自报另一用户，页面不枚举其他任务或用户的报告。

原 archive 继续核对 operation/report ID、report/request/record 摘要及归档项目，应用再次核对真实 reportDigest 和 projectKey。不存在或不在当前 owner/task 范围的记录不会由示例或另一来源报告替代。

header 保留原 native_head 或 candidate_preview 元信息、实际选中文本、配置版本、30 日证据窗口、evidenceHash、原阈值和完整数量。capturedSourceState 及 currentSnapshot/Write/PreviewRevision 是报告里的当时对照，字段名称明确为 captured；`currentSourceProof:not_loaded`，不把历史 current 称作当前仍未变化。

`humanDecision:pending` 原样保留。字面重复或证据不足只表示原规则与原阈值的结果，不因阅读而成为语义认定、人工定稿或机会评估。这里读取规则报告，不运行新分析或模型，不写本地笔记到仓库。

## 原机制、证据与位置

提供 mechanisms、segment、matches、source_positions、segment_positions、match_positions、coverage 和 record 分区。机制摘要显示原 match／不同 item／位置数量；完整 suggestions、mechanismsToAvoid、evidenceNote 继续可读，不把摘要或当前页说成完整证据已读。

三类坐标严格分开：segment_positions 相对原选中文本；source_positions 是原 native 字段的绝对 UTF-16 半开区间；match_positions 相对原观测 title/summary/quote。机制和 match 选择必须来自实际原报告索引，不能用当前页下标猜全局 match 身份。

大 match 即使尚未完整读取，也保留真实 signal/item/collector/platform/URL、collected/published/received 时间、原 field 和位置总数。单个值过大时返回完整引用，位置可以继续按实际 match 单独分页或显式导出。

## 回到不可变原观测

只从真实机制的实际 matches[matchIndex] 读取对应 signal，再复用只读原观测 reader。应用核对真实 tenant/signal/item/collector、platform、URL 和三类时间；对完整原字段按原机制逐次 indexOf（含重叠）得到所有 UTF-16 位置，与归档 positions 逐项相等才展示。

原观测返回完整 fieldText、原位置与机制，以及完整 StoredTrendSignal（规范 record、raw JSON、批次键、摘要）引用。高亮仅表达实际字面区间，重叠区间可以视觉合并，但原位置列表不删除或改成语义分词。相对字段位置不当作剧本源位置。

换报告／页／机制／match 时取消旧读取并清除旧观测，避免将 A 的原观测显示在 B 的选择下。来源链接仅由用户明确打开安全 HTTP(S) 地址，本入口不抓取原网站。

## 完整导出与预算

record 分区返回原 `TrendReviewExport` 包装，保留 tenant/project/task/subject、report/request 摘要、创建时间及完整 report，可交给既有离线审阅工具。reportDigest 是报告正文摘要，完整导出文件另有规范 JSON 字节摘要，两者不混为同一个值。

输入沿趋势 reader 的 32 KiB，响应 960 KiB，逐页默认 20、最多 50。完整行以 inline 或真实摘要／长度引用返回，不剪掉位置、完整平台覆盖或原字段。header 对大 coverage 只给真实计数，完整 collector/platform 数组在 coverage 分区及完整记录中保留。

完整值导出上限 67,239,936 字节（64 MiB 加 128 KiB），容纳原 64 MiB 报告及合法 scope 包装，保持原离线文件预算。游标固定当前 owner/session、task/report/摘要、分区及实际索引，分块核对连续字节、base64url、完整长度、SHA-256、UTF-8 和对象 JSON。

普通分区与原观测使用各自的 slice/value 地址。累计接收数不表示人已读；分页和大值会重复重放原归档，实际开销尚未测量。

## 运行时与未完成项

沿用 `CAMERY_TRENDS_READER_ENABLED=0` 默认关闭的只读运行时及同一 pool，增加原 archive.read port。没有新表、迁移、授权角色、调度、发布、markRead、人工决定、模型调用或共享数据写入。

本轮只提供源码接入，不判真实并发／容量、完整 T1.14、阶段 1 或整体目标完成。

后续源码增加[真实运行回执阅读](trend-run-reader-phase1.md)：从本页实际报告绑定原 Durable 终态、预算分配日志与完整交付，日志库独立可选；未配置时本页原归档能力不受影响。
