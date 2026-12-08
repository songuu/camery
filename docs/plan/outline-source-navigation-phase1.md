# T1.2 / T1.3 / T1.4 / T1.10 已审故事材料进入五件套

2026-11-23：源码开发记录。未执行测试、验证、类型检查、lint、构建、SQL／数据库、浏览器、模型或 CI，未提交推送。认证安全、编辑器验收、法务及设计伙伴确认后补，不判完整阶段 1 或完整业务闭环已验收。

## 已写入的流程

StoryBible 及原创开发页新增“从已审结果进入五件套”。打开当前记录后，只有 StoryBible 已确认且读取窗口未报告来源过期，或原创设定与分集均已审阅且来源未变，才形成来源提示。提示来自当前选中记录与一致的 status，不取另一条运行的缓存。

用户先点击“查找本次已审来源”，沿既有目录精确读取对应 run 的已审元信息，核对原审阅与来源摘要。随后点击“带入五件套页”只携带确定的来源描述导航，不保存简报、不启动模型／任务、不占用预算或采用内容。

大纲页显示带入来源，用户另行点击“将这份来源用于下一次生成”才更新来源选择；原简报、候选、审稿和各类未确认命令保留。存在原保存／开始命令时禁止这个替换，先沿原命令恢复。所选来源即使不在来源目录首页也单独可见，版本信息可展开核对。保存简报、开始新生成仍沿原操作和版本条件。

## 服务与兼容

- `POST /api/v1/projects/:projectId/outlines/sources/locate` 沿原 project:read 与大纲模块安装边界；没有对应模块或目录记录时明确失败，不伪造可用来源。
- 新 OutlineSourceLocateQuery 区分 Bible／Development。现有 BibleRunView 没有 runDigest，因此以其真实 runId、documentId／revision／sourceDigest 和 reviewDigest 精确匹配，实际 runDigest 仅从受信目录取得；不改旧 Bible DTO 或猜测私有摘要。原创提示绑定原 runDigest、briefDigest 与两阶段 reviewDigest。
- 前后端复用同一个 outlineSourceMatchesHint，返回 source 仍用原 OutlineSourceSelection。结果明确 discovery:metadata、freshness:not_checked、readOnly:true，不把目录存在当成当前生成授权或实际采用证明。
- 原 PostgresOutlineSourceCatalog.list 增加内部可选 runId，与 cursor 互斥；相同 tenant／project 和既有 JOIN／codec 之上追加参数化 runId，结果最多一条且身份再绑定。原不带 runId 的游标 hash、分页参数和排序保持；无新表、列、迁移或数据库权限。
- 真正开始大纲生成时仍由原 OutlineStore.start／source resolver 执行当前来源解析和原事务，不以导航替代后续判定，也不自动重发未知模型运行。

## 窗口边界

来源查找按真实 hint key 重建，采用 active／epoch／AbortController 隔离晚响应；换记录、切页停止本次读取。导航描述只在当前窗口内存按会话／项目保留，失去访问或断开清除；接收来源不清除原 15 类待确认命令，不改 source checkpoint 或正式版本。

本轮仅有源码实现及阅读记录；运行、HTTP、SQL、浏览器与恢复等真实证据待用户恢复执行验收授权后补齐。
