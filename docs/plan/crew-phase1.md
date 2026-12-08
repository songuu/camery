# T1.10 · Question 收件箱与剧组面板

任务关系阅读接续：[父任务与前置依赖逐项阅读](crew-task-relations-phase1.md)复用真实精确任务查询，保留任务树和各次状态观察，可返回已读路径，并进入该任务的问题和原意见。仅源码开发，未运行测试、验证或 CI。

2026-11-22 接续 v2.1 阶段 1。按最新用户要求直接开发，本轮不运行测试、校验命令、浏览器验收或 CI；认证与安全专项后补。本文记录实现范围，不代表阶段 1 验收完成。

已写入的功能：

- 工作台新增「剧组与问题」入口，按需加载页面；沿用现有工作台的项目和会话上下文。
- 项目概览展示真实任务状态计数、待决/已答问题及审阅意见数量；GET 不创建任务或触发调度。
- 剧组面板提供任务状态、Agent 筛选、前置依赖、相关对象与审阅意见数量，能定位到该任务的问题。
- Question 收件箱提供待答/已答切换、完整题目、原始选项或自由回答、相关对象、回答摘要与交付状态。
- 回答复用 `PostgresCollaborationStore.answerQuestion` 的原始问题摘要、回答幂等、项目事务及信号 outbox。不把「保存回答」当成剧本定稿或任务已完成。
- 网络超时或响应不完整时保留原回答，提供同一请求重试；未确认前不改写回答。项目/会话切换销毁当前页面上下文，迟到响应不回填新项目。
- 列表按任务/问题 ID 使用项目内实时游标；大页面以完整记录减少行数，不截断题目或选项。历史回答只展示明确标注的摘要。刷新读取当前队列，不承诺跨页历史快照。

## 服务接入

新增 `@camery/ir/crew` 独立契约。Server 的 `CrewModule` 复用既有访问边界；本轮没有新增登录、角色授予或数据库安装流程。

`createApplication` 可注入 `crew: CrewOptions`，由可信宿主提供读取存储和持有真实 Agent 注册表的协作存储。没有配置时，capabilities 返回 disabled，页面展示「待接入」，不伪装为无任务。

主入口配置：

```dotenv
CAMERY_CREW_ENABLED=1
CAMERY_CREW_DATABASE_URL_FILE=/absolute/path/to/crew-database-url
CAMERY_CREW_CONTENT_DIRECTORY=/absolute/path/to/worker-content
```

数据库 URL 也可通过 `CAMERY_CREW_DATABASE_URL` 提供，和 `_FILE` 二选一。数据库须已有 `camery_agents` 协作表及所需部署权限；启动不迁移、不授权。

主入口通过现有 `loadChapterWorkerContent` 加载章节工作流的真实 Producer/方法绑定，读取和回答共用该注册表。其他工作流宿主可使用 `createCrewRuntime(config, agents)` 注入自己已注册的 Agent 定义。任务树内任一 Agent 精确版本不可用时，问题保留可读，回答入口明确不可用，不用空注册表或伪造定义替代。

回答产生的通知沿用已有协作 outbox relay 交付；部署侧需要继续运行对应 relay/worker。HTTP 保存回答不重新调模型或分配预算，`pending` 也不表示任务已经恢复执行。

接口：

| 方法 | 路径 | 用途 |
|---|---|---|
| GET | `/api/v1/projects/:projectId/crew/capabilities` | 接入和回答能力 |
| GET | `/api/v1/projects/:projectId/crew/summary` | 项目计数 |
| GET | `/api/v1/projects/:projectId/crew/tasks` | 任务筛选与分页 |
| GET | `/api/v1/projects/:projectId/crew/questions` | 问题筛选与分页 |
| POST | `/api/v1/projects/:projectId/crew/answers` | 保存指定问题的原始回答 |

仍后补：本轮全部测试/验证/CI、实际部署接入、认证和安全专项、真实页面验收。现有多来源候选工作区改动保持，不在本轮重新验证或发布。

后续增加[项目预算与 Agent 费用账本只读源码](crew-budget-reader-phase1.md)，与本页原任务／Question 流程并列。预算连接独立默认关闭，不需要本页 Agent 注册表；预留与宿主确认用量分开，不执行新分配、结算或模型。

后续增加[Question 原记录与完整回答阅读源码](crew-question-records-phase1.md)，从原问题和精确通知记录读取完整 JSON，而非从列表回答摘要重建。原 answers、canAnswer、草稿和 pending 流程保持，完整读取与原字节导出仅由用户明确操作。

之后补齐[待确认回答保留与恢复](crew-answer-recovery-phase1.md)：原命令在发送前冻结并保留到 App 外壳，未知状态不因切换／重试拒绝丢失；回到原身份项目后明确恢复，不自动重发。服务端 answers、权限与幂等路径不变。

关闭窗口后可使用[本地恢复文件导入](crew-answer-file-recovery-phase1.md)重新打开原 local-v1 导出，先进入 detached 区并明确恢复；导入不上传、不发起 API 或覆盖已有待处理命令。

任务卡片新增[原审阅意见阅读](crew-task-issues-phase1.md)，从真实 issue 读取完整观众影响、建议和连带影响，目录窗口与原记录摘要分别绑定；不将阅读称为处理完成、正文重定位或媒体验收。
