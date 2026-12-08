# T1.10 / T1.8 剧组任务原审阅意见阅读

将任务卡片中的 issueCount 连接到原协作意见目录、完整观众影响／建议／连带影响及原 JSON 导出。本文描述源码开发；按用户要求未运行测试、验证、类型检查、构建、脚本、数据库、浏览器、模型、依赖安装或 CI，未提交推送、未启动服务。认证安全专项、编辑器验收、法务签核和设计伙伴确认继续后补，不判完整 T1.10、T1.8 或阶段 1 完成。

## 原记录与来源

从 `camery_agents.agent_tasks/agent_issues/agent_events` 读取当前项目实际逻辑 task 与其原意见，用户选择来自真实任务卡片的 taskId/treeId，不生成虚拟问题或从汇总扩写正文。0 条任务也能明确读取真实目录；缺任务返回未找到，缺端口显示未接入，和合法空目录分开。

复用原 `createIssue` 和 canonical digest：每条核对 issueId、taskId、tenant/project、关联 objectId 及原 record_digest，不截取后再拼接成完整 Native Issue。完整记录保留原 problem、audienceImpact、suggestion、ripple、path、severity 与 evidenceScope。

task.agent 仅是任务负责 pin，原 Issue 没有意见作者字段，本页不推断作者。对象 ID 和 JSON Pointer path 是原定位，不证明当前正文仍是同版本，也不自动重定位、创建评论、改正文或采用候选。

evidenceScope 是原意见的 text/media 声明，不成为媒体验收证明；`resolutionStatus:not_loaded`，不推断已处理、已豁免或人审通过。阅读不会推进任务或执行新审片。

## 同快照目录与分页

新 reader 使用 READ ONLY / REPEATABLE READ，同一次读取中的 task 元信息、原意见计数、issue_opened 事件窗口、过滤计数和本页原记录都来自同一快照。没有调用 withTask、项目锁、AgentRegistry、模型、relay 或写入路径。

原 putIssue 同事务插入不可变 issue 和 issue_opened 事件。目录摘要固定实际 issueCount、该 task 的最大意见事件 ID／事件数量以及原任务身份元信息；任务 status 排除在目录摘要外，明确只是头部读取时捕获的执行状态。物理 Durable taskId、任务树或其他绑定变化仍需重读。

每次取页／完整值重新取得窗口，摘要不符则 CONFLICT，前端清除旧头、页和全文，要求明确重读，不拼接新旧目录。只读状态不被称为历史任务状态冻结。

支持按原 severity/evidenceScope 筛选，按 issueId 的 C 排序 keyset 翻页。总数与事件 ID 使用规范十进制字符串，页面 BigInt 展示，不经 Number 造成大计数精度损失。默认 20、最多 50 行，游标绑定当前 tenant/project/user/session、真实 task/tree、目录摘要与筛选；响应按完整行前缀适配预算，不把页号乘 20 当作全局索引。

目录行只给明确的 problem 摘要（最多 512 UTF-16 单元，避免切开代理对）、真实原定位／严重度／证据声明、ripple 数量和完整记录引用。完整 audienceImpact、suggestion 和 ripple 尚未读取时不会用摘要替代。

## 完整原意见与页面

完整原值受原方法数据的 2,097,152 字节边界约束，引用与值流使用同一规范 JSON UTF-8、原 SHA-256 和完整长度。分块绑定当前身份、task/tree、目录窗口、issueId 与原摘要，并检查连续 offset、base64url、完整长度、SHA、UTF-8 和对象 JSON；浏览器再按专用 Issue 契约核对原 scope、定位、严重度、证据声明及 ripple 数量。

问题、观众影响、建议均保留全文。ripple 每 10 项的本地展示分页不删除原数组，完整 JSON 和导出保留全部项；完整下载使用已读取并核对的原字节，不导出当前显示切片冒充原记录。

只有 capabilities 可自动读取；目录头、筛选页和每条完整意见由用户明确读取，不轮询。任务／用户／项目切换在 render 即隔离旧头和正文，筛选变化清旧页／正文并取消旧请求，迟到响应不能混入新任务。原 Question 回答、待确认恢复、文件导入和完整 Question 阅读保留原流程。

## 接入与边界

沿 `CAMERY_CREW_ENABLED=0` 默认关闭的既有 Crew runtime、同一 pool 新增可选 `CrewOptions.issues`。reader 本身不 resolve Agent；默认 Crew 部署仍沿原内容目录／注册表配置，不新增匿名服务、角色、授权或安装迁移。

复用固定 `task-metadata.ts` Schema／SQL 投影，Question 原记录 reader 改为引用相同内容，原字段和作用域不变；不读取或公开任务 input/output/job。

路径为 `/api/v1/projects/:projectId/crew/task-issues` 下 GET capabilities、POST header/page/value。沿原 project:read，输入 32 KiB、响应 960 KiB。单条或元信息超出响应预算时受控失败，不返回假完整记录。

实际 SQL 执行计划、负载、并发窗口、浏览器交互和服务兼容性尚未运行验收；源码阅读与旧模块 CI 不作为这些条件的证明。
