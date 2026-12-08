# T2.3 人审编辑、完整结果读取与原审阅恢复页面

后续正式候选接线见[完整人审计划到正式 Appearance 候选](appearance-native-candidate-phase2.md)。以下保留本批人审页面开发时的边界。

2026-11-25，接续[人工审阅存储与变体计划](appearance-recognition-review-phase2.md)。本批新增完整人审来源读取、编辑器、常驻草稿／冻结原请求 owner、导入导出、实际保存／回执读取页面。没有打开浏览器或调用实际接口。

## 完整原结果才能进入人审

原识别结果区新增明确的“读取完整原结果并开始人工审阅”，仅在原 succeeded／awaiting_review 且四步 complete 时可用。[来源读取器](../../packages/web/src/appearance-review-pending.ts)仍实际重读原 launch、progress，并完整分页读取 observations 和 coverage，不沿用当前已展示的单页来冒充完整结果。

各页固定原 ref／generatedDigest／outputDigest／source pin 与模型 header，检查累计数、重复 cursor 和有界页数。合并后重新计算完整 output SHA，核原 summary counts、逐字 quote 和完整覆盖；不能跨页拼接不同结果、漏行、重复行或从原模型响应补建保存结果。完整来源再次绑定原 recognition／launch／progress，读取过程不保存人审、创建任务或调用模型。

## 由人填写的编辑器

[编辑器](../../packages/web/src/AppearanceReviewEditor.tsx)没有默认决定、理由、变体名称／描述或场景范围。用户逐条填写 accept／reject／needs_work、理由与接受观察所属的变体，并另行确认完整场景覆盖。

变体由人明确新增并填写名称、完整描述、首尾场；接受观察只能分配给一组，改为拒绝／待处理会从未冻结分组移出，删除草稿变体也明确移除其分组。冻结仍使用原完整编译器，要求每条观察完整决定、接受恰归一组且范围连续、不重叠，不从当前页面或旧适用索引自动继承。

显示完整 quote、变化前后和逐场模型覆盖；一次只展开一个所选证据的完整原文块，避免将同一大段原文复制到数百条观察。原识别快照／写版本显式展示，当前正式来源是否推进仍为未读。

## 常驻草稿与冻结原请求

[人审 workspace hook](../../packages/web/src/AppearanceReviewWorkspace.tsx)在无 key 的 AnchorNativeWorkspace 中无条件挂载，与识别 pending owner 独立。草稿和完整冻结请求在切换人物／结果页、业务项目、身份／连接／generation 时保留；跨 scope／client／epoch 时不展示正文、决定、ACK 或变体。回到原 owner 后，草稿恢复会重读实际同一完整原结果和现有 canReview／native author 映射，再接回原人工内容。

完整决定冻结成 `camery.appearance-review-pending/local-v1`，包含完整 recognition、原 launch／progress、全部 output 和完整 review command；只分配一次 reviewId，不发送保存。单独的明确保存按钮才 POST。POST 前同步记 possibly-sent，导航不传 AbortSignal；迟回 ACK 只归同一个 entry，不能落到新项目或替换后的请求。

原 source 逻辑上限 3,670,016 字节，冻结原体 4,718,592 字节，文件上限 5 MiB；各嵌套原文／目录／输出仍保持各自原协议上限。数组边界 65,536，完整 readSet／人物数组不被缩小；文件不截断人审理由、原正文或原模型观察。草稿尚未冻结时只在本窗口内存保留，关闭前须完成冻结并主动导出。

## 原回执优先恢复

恢复文件不携带人审 ACK，导入始终 detached、保存结果未知。明确回到原身份和项目后：

1. 先用完整原 command 只读查原 review；实际回执匹配原 owner／ref／generated/source/context 摘要、counts/state 和完整 command SHA。
2. 重新编译 local plan，再重算与服务端 ReviewBody 同构的 reviewDigest，绑定完整原 command、plan、reviewer、createdAt；同时核回执完整正文摘要。自洽但错误的 reviewDigest 不会被标为已确认。
3. 若原回执存在，恢复该原记录，不换原决定／范围或因当前 source 推进而替换请求。
4. 仅 NOT_FOUND 时，实际重读原 launch／完成进度／全部观察与覆盖，匹配同一原 generated/output/source 后，再确认当前人审能力与 native author，才允许明确按完整原命令保存或重试。

NOT_FOUND 不证明旧请求从未发生；重试始终保留原 reviewId 与原体，不自动新建审阅。已有 actual ACK 时阻止再次发送。移出本地请求不删除服务端审阅、撤销任务、释放预算或修改正式对象。

## 后续与运行状态

已保存的人审计划当前可查看实际回执和原 reviewDigest；正式 Appearance 候选及按集段图像变体继续接入。当前页面没有采用、生成图片或用 needs_work 计划直接交付正式造型的动作。

本批仅源码开发及一般／TypeScript／React 源码审阅。未运行测试、验证、类型检查、lint、构建、CI、SQL／迁移、CLI、服务、worker、浏览器、实际配置／模型／预算／文件导入导出或网络操作，未提交推送。页面、分页、恢复和保存的真实运行行为未知；认证／安全专项与指定外部验收继续后补，阶段 2 尚未完成。
