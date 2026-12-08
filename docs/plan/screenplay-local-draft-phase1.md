# T1.6 · 未冻结整稿本地草稿文件

2026-11-24 接续 v2.1 阶段 1。本轮仅源码开发；依用户要求不运行测试、验证或 CI，认证和安全专项后补。

## 未完成的文本也能保存

原整稿人审入口只能导出冻结后的完整命令，未冻结 editor JSON 在候选／scope 切换后清除。本轮新增原始文本草稿文件，可在切换前明确下载，在对应 candidate 完整载入后预览并明确载入。

文件 `camery.screenplay-local-draft/local-v1` 保留原 editorText 字符串、实际 tenant／project／subject、原候选来源 pins 及保存时间，authority 固定 local_edit_only。空字符串、未写完的 JSON、暂不符合剧本 schema 的内容都保原文本；不会先解析成 ScreenplayDraft 或偷偷格式化。外层文件仍按严格本地协议捕获，UTF-8 文件上限为原 8 MiB 编辑／命令预算加 64 KiB 封装，超限不截断；导出时原头捕获上限 64 KiB。

文件不携带预览结果、问题目录、人工保留理由、冻结命令、回执或可采用证明。用户已有冻结命令继续从原专用入口导出，本地草稿不能顶替该命令恢复机制。

## 来源与替换

载入须与当前实际 tenant、subject、业务项目一致，并匹配完整原候选 candidateId／candidateDigest、preparation／context／report／output 摘要、原生项目、源快照、package 摘要、实际分集 ID／集号／目标时长、原创建时间与协议版本。只针对 candidate；不从 reviewed 变体开始另一份审稿，也不因文件声称来源一致而跳过完整原稿读取。

界面先展示文件中的身份、原来源和按需展开的完整原文本，明确替换按钮才写本地 editorText。已有整稿在文件预览期间改变时禁用旧预览载入，避免覆盖后续编辑；不匹配来源的文件可阅读但不可载入。

父页再次核 loadedSource／当前 selection key、原 source 对象引用及预览时 editorText，沿原 active、blocked、needsReread、读写锁和 pending 状态；随后调用原 changeEditor，清空旧预览、问题目录、理由与旧焦点，后续仍需明确重新预览及完整审阅。

## 异步与资源

文件读取只在本地进行，先核 File.size，再读 arrayBuffer，按 UTF-8 解码和有界外层解析。alive／epoch／active／blocked、实际 source 引用及读取前文本共同隔离迟到文件；候选或整稿改变后不带入迟到预览。展开原文本前不生成巨大 pre；Blob URL 在发起下载后释放。消息只表示向浏览器发起下载，不声称文件已落盘。

needsReread 时可保留本地文件或预览，但不能载入；有冻结命令、在读写中或 scope 已变化时文件入口禁用。不新增 API、数据库、依赖、模型调用、后台保存、pending 类别或权限路径，不改变原确认、锁定、未知结果重试及正式采用规则。

## 执行状态

未运行测试、验证、类型检查、构建、CI、浏览器、服务、数据库或模型；未实际导出／导入草稿、保存审稿、提交或推送。运行表现、编辑器验收、法务签核及设计伙伴确认仍后补，不据此判阶段 1 完成。
