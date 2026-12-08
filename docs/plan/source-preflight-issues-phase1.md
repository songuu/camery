# T1.1 / VCA-003 · 完整来源预检问题分页

2026-11-24 接续 v2.1 阶段 1。本轮仅源码开发；依用户要求不运行测试、验证或 CI，认证及安全专项后补。

## 预览之后的问题可达

原来源范围预检最多展示前 200 条结构提示，保完整 issueCount 与 issuesTruncated，但其后问题没有阅读／定位入口。本轮保原预览响应和下一步条件，增加固定来源范围的完整问题分页。

当原预检存在后续问题时，可明确从第一条开始，或直接从实际预览前缀之后继续。每页最多 20 条，保原问题 index、code、severity、messageKey 及 locator；条目按原顺序保留，原编号不因从第 201 条开始而改写。文档级提示没有伪造的单元位置，真实单元提示可沿原双版本窗口跳到原字符范围。

## 共享枚举与只读接口

领域层将原窗口／范围捕获与问题枚举集中复用。问题仍先列原文档 warnings，再按已选范围原序列出全部 unknown 单元；不去重、排序或用当前预览数组当全量。原 200 条前缀及计数沿同一枚举器生成，既有单元类别计数、原文片段及 StoryBible nextActions 条件保持。

新增 SourcePreflightIssueQuery／Page 契约及 POST `/projects/:projectId/sources/:documentId/preflight/issues`。请求固定 kind、expectedRevision、expectedSourceDigest、原有序不重叠 ordinalRanges，并带可选 afterIndex／limit。完整计数及有界页来自实际保存的来源，每次重读窗口；位置越界或来源变化明确失败。

后端复用原 sources stores 的只读来源读取，不接受客户端正文，不保存阅读位置或变更业务记录。沿原 project:read 授权，没有新数据库、SQL、迁移、后台任务或模型调用。读取完整目录不表示内容审阅、质量或合规通过。

## 客户端绑定与原文定位

SDK 限请求 32 KiB、响应 64 KiB，核来源身份与版本、完整范围、页内原位置连续性、完整返回行数及后续位置。单元 locator 必须处于原选择范围，完整 total 不取当前页行数。

页面另核整份 sourceRef、精确字符及单元范围、原预检 issueCount，防止拼接不同窗口或选区。生命周期绑定实际 client、项目及原预检对象；改范围、重新预检或换源重建旧目录。active／blocked、AbortController、请求代次及原页对象阻止迟到读取和旧页跳转；只实际已读页中的单元条目可触发原 onNavigate，仍携原 revision 与 digest。

原提示文案集中到 source-labels，旧预览与新完整页复用。没有新增写入、pending、自动预检或自动启动提取。

## 执行状态

未运行测试、验证、类型检查、构建、CI、浏览器、服务、数据库或模型；未实际读取或定位来源问题、提交或推送。运行表现、编辑器验收、法务签核及设计伙伴确认继续后补，不据此判阶段 1 已验收。
