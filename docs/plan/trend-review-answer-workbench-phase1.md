# T1.10 / T1.14 原问题回答工作台与未知结果恢复

日期：2026-11-23。状态：源码开发，接续[原问题阅读](trend-review-questions-phase1.md)与[回答协议基础](trend-review-answer-phase1.md)。认证安全、编辑器与外部验收后补；按用户要求未运行测试、验证或 CI。

## 从真实问题到明确选择

原任务问题页在当前已读任务与 gate 均为 waiting 时，提供“准备回答”入口。StartWorkspace 核同一实际页／条目、saved 原命令和回执，再向 App 传完整 preparation。App 核当前 scope／client／owner，并按 sequence 交给独立回答工作台。

后续已补[剧组页本人趋势待决问题入口](trend-question-inbox-phase1.md)，可从真实 owner 登记发现 waiting 门并带入同一准备，不必先手填任务地址。它与原协作收件箱保持来源区分，使用同一 App 围栏及回答 pending，不自动提交。

传入仅作为 offer，不覆盖既有选择或未知结果；用户须明确载入。回答工作台展示完整原问题与原选项，默认不选中任何答案。新 preparation 仍核原任务、对象、问题与保存回执，冻结时另核全部原摘要并确定同一 signalId；固定动作没有发请求。用户再明确提交才释放原门，工作器随后可继续原任务并沿原预算记录用量。

当前 canAnswer 只用于新答案准备。已固定的原体和只读回执恢复不依赖当前可新建任务或当前 canAnswer；服务器仍在新写前核原真实 waiting 门、选项与开关。界面不自动答题、不改原选项、不生成替代信号或任务。

## 第 24 类固定根 pending

TrendReviewAnswerWorkspace 在 App 根无 key、无条件挂载，独立保存第 24 类窗口内待确认命令。它与原趋势创建及其余待确认类别分别持有完整原体；载入其他问题不会覆盖现有未知答案。

提交前同步把原 pending 置为 unknown；只有同一原 sent 对象、scope、client、序列和匹配完整 payload 的真实 ACK 才清除。身份／项目／client 改变时在 render 同步 clone 并 detach，A→B→A 也无法让旧回包重新取得修改权。标签隐藏保留原体入口，跨 scope 的迟到成功或错误不清新记录、不触发错误身份退出。

本地文件沿既有 256 KiB actual UTF-8／fatal 解码／完整 SHA 格式。离线可导入，始终 unknown 且 detached，不发请求。回到原租户、用户和项目后明确连接，再只读确认原信号或明确按原体重试。只读未找到不证明原请求没有保存；移除本地记录不会撤销可能已保存的答案或停止可能已继续的任务。

页面没有自动 localStorage／IndexedDB 持久化。关闭窗口前可明确导出完整原体，导出不修改服务器状态；已确认答案也可导出供以后只读恢复。

## 原回执与继续阅读

确认后展示实际 actorId、信号保存时间与原答案。ACK 只说明原门释放；当前 task 与实际用量未读，人工批准和结算保持独立。用户可明确读取同一完整原 start command 的实际进度，再沿真实报告地址接既有归档与运行费用回执。

同一原答案确认会按 App 的 scope／client／owner 和 sequence 通知原问题工作台。仅原 start receiptDigest 相同时，清旧问题／进度并 abort 旧读取，迟到回包不能重新填入旧 waiting 快照；提示明确重读，不自动请求。原工作台若正持有另一个 pending／posting 则保留它。

源码处理单一路径的 reading/posting ref、原选择和页指针围栏、取消与 StrictMode effect 重放清理；UI 采用原稿纸、绿灰文字和赭色强调，不把来源、问题或答案文本当指令执行。

## 当前边界

这是完整界面接线源码，未实际导入文件、提交答案、释放 gate 或恢复工作器。未运行测试、验证、类型检查、构建、CI、SQL、数据库、迁移、服务、浏览器、渲染或模型，未提交推送。真实问答恢复、费用与人工验收以及完整阶段 1 仍待后续执行。
