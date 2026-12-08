# T1.1 / VCA-003 完整来源目录与固定版本导航

补长篇来源只显示当前片段内章节／场景的断点。复用原导入 store 和识别 unit，提供全来源分页目录与绑定原修订／sourceDigest 的跳转。本批依用户要求只开发与阅读源码，不执行测试、验证、类型检查、lint、构建、数据库、浏览器、模型或 CI，不提交推送。

新增 novels/:documentId/units 与 scripts/:documentId/units 两个 project:read GET。输入固定 expectedRevision／expectedSourceDigest、all／headings 分类和原 afterOrdinal；每页最多 50 条，ordinal 是原全局位置，不把筛选后索引当来源身份。来源完整文本和 unit 继续由原 validateImportedDocument 检查，start/end 沿真实 UTF-16 偏移及字符边界。没有新 SQL、导入写入、模型或来源抓取。

目录只给发现元信息，不替代完整标题、正文或人审。标题／speaker 沿原阅读页 120 字符边界预览，截短时显式 labelTruncated，完整内容通过读取原文获得。没有识别出标题时可明确切换全部单元，不把分类空页称为正文缺失或预检通过。

原 createSourcePage query 增加可选配对 revision／digest。无 pin 的旧调用兼容；一旦目录选择建立窗口，下一段、上一段及片段内章节跳转均沿用该 pin。明确重新打开来源才清窗口；若小说追加或来源修订变化，服务端返回 CONFLICT，不把旧偏移静默应用到新文本。

App 查询键包含实际 session generation、项目、来源身份、位置和窗口。目录组件按 scope/document/revision/digest 重挂，epoch／AbortSignal／active 隔离迟到响应，目录与分类只在用户点击时读取。原 15 类 pending 和写入流程不变。

源码审阅发现并修正严格 Source schema 不能接收 summary.format 的字段投影，以及普通下一段导航不应清除目录 pin。上述仅为源码修正，实际脚本格式、追加并发、分页、Unicode 和浏览器操作均未运行。认证安全、编辑器、法务和设计伙伴验收继续后补，完整 T1.1／T1.10 或阶段 1 未判完成。
