# T1.14 原审阅意图到实际任务与报告阅读

日期：2026-11-23。状态：源码开发，接续[创建工作台](trend-review-start-workbench-phase1.md)。认证和安全专项、编辑器与外部验收后补；未运行测试、验证或 CI。

## 原命令先行的任务快照

新增 `@camery/ir/trend-review-progress` 和 `POST /api/v1/projects/:projectId/trend-review-start/progress`。输入仍为完整原公开命令，沿既有 project:read；先从实际本人 registry 取得不可变登记，并核完整 command 和原回执，再读取任务日志。不要求当前可新建、当前文本 profile 或来源仍可用于新任务。

状态区分任务日志未接线、本次未找到 taskId、已读到任务记录。未找到仅说明配置的任务日志在本次读取没有该记录，不证明从未派发、从未收费或可以更换编号。已读记录绑定原 tenant/task、workflow/version、完整任务 input、原 maxAttempts；返回真实 status、attempts、fence 和日志中的 availableAt，不把重试排期解释为最初创建时间。

原 host-plan 逐项绑定保存时的 command、plan 和 preparationDigest。仅已完成的真实 trend.analysis 输出可提供报告指针；再核实际归档的完整 SHA、原选区／source／config 准备及机制／阈值，才返回真实 reportId、reportDigest、requestDigest 和 createdAt。成功任务另核实际终态回执的同一 report 指针。分析步骤未完成、归档 reader 未配置与已读取归档明确分开，不根据 taskId 构造可用报告。

登记、get、steps 与 archive 为分别读取，契约固定 separate_reads；不是一个原子当前快照。读取错误明确失败，不降级为未找到或未执行。预算当前状态固定 not_loaded，人工决定保持 pending。没有外部调用重试、任务派发、模型运行、取消、批准、采用或结算。

## 生命周期与浏览器衔接

创建 runtime 可借用现有 TrendReaderOptions 中同租户的 journal.get／steps 和 archive.read，main 显式传入；不增连接池、模型 token、队列写入或迁移。未配置原趋势 journal 时仍可保存／恢复原意图，进度返回 not_configured。借用资源仍由原 reader 宿主管理。

SDK 核 scope、完整原 command、source 地址以及嵌套 receipt SHA 和完整 progress SHA；请求与完整响应上限均为 64 KiB。页面在保存／只读确认 ACK 后保留完整已确认 payload，可另行导出原 local-v1 文件；该文件日后导入仍按 unknown／detached 恢复，不因本地曾收到 ACK 而跳过服务器确认。

“明确读取原任务实际进度”没有自动轮询。scope、client、epoch 和实际已确认 payload／receipt 指针隔离旧回包；保存结果未知的 pending 流程保持。报告地址须明确带入下方原归档页，导航按原 scope/client 和单调 sequence 隔离；带入只填选择，不自动读取。

后续已补[本人登记目录与原命令重新打开](trend-review-catalog-phase1.md)，可以从真实公开创建登记只读恢复同一已确认 payload，再明确阅读进度，不必手填任务编号或依赖文件。旧内部任务仅目录元信息，仍走原有归档／交付路径。

归档头实际读回后，再核传入的 task、reportDigest、requestDigest、createdAt、configHash 和完整 source。用户明确编辑 task/report 选择时解除该导航 pin。原归档分区、完整导出以及 TrendRunPane 的真实终态回执和初始配额／charged 计量继续复用；尚未读取时不显示零费用或伪造报告，held 也不代表当前预算或已支付金额。

## 当前边界

本次只写源码与进展记录，未运行测试、验证、类型检查、构建、CI、数据库、浏览器、服务、模型或迁移，未读写真任务、提交或推送。真实 worker、实际 journal 与归档连接、运行回执和完整阶段 1 仍待执行验收。
