# T1.1 / T1.10 / VCA-003 已保存来源范围预检与下一步导航

2026-11-23：源码开发记录。未执行测试、验证、类型检查、lint、构建、数据库、浏览器、模型或 CI，未提交推送。认证安全、真实编辑器验收、法务及设计伙伴确认后补，不判完整阶段 1 或 VCA-003 验收完成。

## 已写入的流程

在已打开的来源页填写结构单元范围，每行一段，人类编号从 1 开始、包含起止编号，可选择不连续的最多 128 段。点击“读取范围与下一步条件”后，服务端从现有来源库读取完整原文，按 expectedRevision / expectedSourceDigest 和实际 ordinal 单元解析；过期、越界、重叠或乱序输入拒绝。客户端不上传替代原文。

响应 SourcePreflightV1 包含真实 sourceRef、选区、完整选区计数、有界问题与原文片段，以及具体下一步条件。原 SourcePage 和导入回执严格结构保持不变；导入前文件预览与已保存来源预检独立。

## 范围与位置语义

- API ordinalRanges 使用零起始、右端不含的 `{startOrdinal,endOrdinal}`；例如界面 1-10 对应 `[0,10)`。返回选区同时携实际 UTF-16 `{start,end}`，不取前端自报偏移。
- 支持相邻或不连续范围，按原文顺序读取。不合并、不重排、不丢弃未识别单元；总数沿全部选文计算。
- 旧 parser warning 只标文档级，不编造行号；所选 unknown 单元使用真实 ordinal 和完整正文范围。DOCX locator 指提取后的正文，sourceRef 保留 originalDigest。
- 问题最多返回 200 条，另有完整 issueCount / issuesTruncated。原文预览最多 200 单元且总共 20,000 UTF-16 字符，不拆代理对；每段标真实 start/end/unitEnd、缩短标签和是否未展示完整选文。
- 定位按钮沿原 revision/digest 阅读窗口跳转。预检本身不更新 checkpoint、不写原文／正式 IR、不创建候选或任务、不调用模型或预算服务。

## 下一步的真实能力

`POST /api/v1/projects/:projectId/sources/:documentId/preflight` 沿原 project:read 和 sources 模块入口；返回的 StoryBible 下一步条件来自实际 Bible 模块／项目 preset 及原 task:run 权限。缺入口或任务权限显式不可用。

现有 BibleStart 契约只消费整篇来源，因此局部范围返回 RANGE_NOT_SUPPORTED，不默默扩为整篇。多段相邻选区若实际完整覆盖来源，则仍是整篇。可用导航只冻结来源和选区，前往故事档案页；不会在导航中调用 bibleStart。接收页再次显示被冻结的修订与整篇范围，并保留原独立“开始新提取”操作及服务端版本条件。

浏览器按会话／项目／document／revision／digest 固定预检面板；编辑范围立即清除旧条件，离开时停止本次读取，晚响应不覆盖当前界面。导航不清除原 15 类 pending；换来源、正式导入、切项目、失去访问或断开会清除这份导航来源。

## 本轮未提供的证据

以上是实现源码与边界记录，不是运行通过结论。真实 HTTP／浏览器、CRLF／代理对／DOCX／过期窗口及不连续范围等执行证据，待用户恢复运行验收授权后补齐。结构提示缺失不表示质量、合规或审阅通过。
