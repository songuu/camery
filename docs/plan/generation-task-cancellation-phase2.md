# VCA-010 任务取消、原回执恢复与迟到结果

更新：2026-12-01。承接[原任务观察](generation-task-observer-phase2.md)、[恢复动作](generation-task-recovery-phase2.md)及[事件流](generation-task-events-phase2.md)，对应 v2.1 的 T3.7／VCA-010、T3.11 候选消费切片。本文记录源码，不代表运行验收。

后续已补[原资源凭据与迟到选择确认](generation-resource-followthrough-phase2.md)，将实际占用／结算及明确作者确认接入既有快照、choice 和入库路径。

## 取消能力与独立状态

当前 Comfy 适配器不提供按单个 prompt 取消的端口。本轮不调用全局 interrupt 或清空队列，不推定取消请求已撤回远端计算。

- **确认未发送：**在原 job→durable task 锁顺序下，没有 mandatory sending marker 才能证明未进入供应商提交。原 task 可在同一事务里取消，并保存取消记录及原键回执。
- **有 sending marker、已发送或结果未知：**只登记 `requested_remote_unconfirmed`，不取消原 worker、不使其租约失效、不因请求释放预算／permit。原 worker 继续观察，原产物继续归档。
- **结果先于取消请求确认：**登记 `completed_before_request`，不撤销实际结果、归档或费用。请求后的观测结果与供应商实际完成时间不混为一谈。

取消投影独立于执行、归档和费用：`not_requested`、`cancelled_before_send`、`requested`、`completed_before_request`。原回执记录当时的处理结果；后续快照可根据原 not_sent 证据确认本地取消生效，不改写原回执。没有远端取消确认状态，`remoteCancel` 明确为 unsupported。

## 原子未发送证明

取消事务和发送路径共用原 job／task 行锁。`beginSubmission` 在首次写 sending 前、`assertSending` 在实际发送闸门处读取原取消记录，已登记请求阻止新的供应商提交。闸门已通过后的在途调用无法据此推定撤回，因此保持原租约以接收结果。

worker 若已打开 `generation.submit` 外部 journal、但尚未写 sending marker，受信 `cancelUnsentInTransaction` guard 核实唯一原步骤的 key、完整 input、fingerprint、idempotencyKey、原任务及 fence。原 not_sent progress／event、external journal 完成证明、task cancelled、取消记录与回执在同一事务提交。没有 external step 时不伪造 progress。

既有 `settleUnsent` 消费真实无外部步骤证据，或原 completed external＋not_sent 证据，之后才可做零结算与释放。取消 API 本身不退款、不结算、不释放仍有不确定外部效果的资源。发送取消竞争时不会把已发送任务标成未发送。

## 原键恢复与 API

追加显式迁移 `0007-generation-cancellation.sql`，保存每个原任务的首次取消记录和作者范围的原请求回执；不新增执行或计费账本。旧迁移不改。既有显式安装器只追加第7项，启动不执行迁移。

- `POST /projects/:projectId/generations/tasks/cancel` 沿用既有 candidate:write 与可信作者作用域；原键从 Idempotency-Key 取得。
- `POST .../tasks/cancel/read` 沿用项目读取权限及作者作用域，只读恢复同键／同摘要回执。
- command 固定原 generation、operation、requestDigest、worker fence、进度修订和作者理由。新命令须核对真实条件；旧回执先于当前宿主／安装能力检查返回。
- 同一任务已有取消记录时保持首个原记录，后续明确请求各自保存原正文回执，不覆盖首个请求，也不重复取消或撤回远端。

迁移已登记且显式运行宿主正在接收动作时，服务端才开放新取消能力。历史快照无此字段仍可按旧协议读取；未安装、旧宿主或不支持的状态不伪造取消能力。

## 迟到结果与有界原观察

已发送或未知任务不调用通用 durable cancel，原提交回执可继续通过原 lease／fence 保存。只按原远端 ID 观察，成功后由原 archive lane 下载，manifest、bytes、candidateId 和正式采用流程保持原身份。

取消请求存在且原观察窗口用尽、结果仍未确认时，在同一 task／journal 追加一个有界只读观察窗口，新增观察位置数最多为冻结的原 maximumObservations（索引最多239）。如果原 task 已以 `observation_limit_reached` 完成，默认 dispatcher 可在原 completed external 证明、原输出／remoteId／进度修订和仍持有的预算／permit guard 下重开同一 task。`RecordedTaskResume.expectedStatus` 默认仍为 failed；仅此受信业务 guard 使用 succeeded。

重放命中原提交缓存，不再 prompt，不新建任务或第二份预算。追加窗口结束状态为 `cancelled_observation_limit_reached`，不会再次自动入队；fence 耗尽也不会被反复选中。网络 GET 的失败按原 durable 规则处理，不能把有界观察位置数解释为永不重复的网络读取次数。缺少原远端身份、原回执或窗口耗尽后仍未知时继续保留未知，不据此释放费用或宣称远端已取消。

新的原 task 续做须为恢复和下次领取预留两次 int32 fence 递增；已存在的 recorded replay 回执仍优先恢复，不因新的余量条件遮蔽原确认。

任务快照、事件状态摘要和候选页都携带独立取消／迟到投影：请求后确认成功、失败／拒绝、仍等待或结果未知。已有图片进入原候选，可由作者明确挑选和审阅；`autoAdopt=false`，不自动采用、不改已有选择／正式素材。SDK 核对原 scope／任务／operation／request 和记录摘要，并拒绝取消状态与迟到结果相互矛盾的组合。

## 前端流程

读取在线原任务快照 → 明确固定取消理由和原条件 → 导出完整 `camery.generation-cancel/local-v1` 原请求 → 只读恢复原取消回执 → 必要时按原键明确请求取消 → 明确重读或重新订阅原任务。

取消原请求、观察详情和候选读取目标分别持有原身份。浏览别的任务不换取消目标，历史文件导入不发送。取消、恢复动作和事件订阅的网络操作互斥；已发出的写入不被视图切换误当作未执行，迟回仅附着原 Entry 和原连接代次。移出本地请求不撤销服务器取消，不退款或删除迟到结果。

## 本轮边界

完成取消协议、原子未发送 guard、原请求／回执、服务能力、默认接线、API／SDK、前端取消与恢复、迟到窗口及原候选提示。未实现当前连接不支持的单 prompt 远端取消，不宣告所有提供商取消能力、认证／安全专项或阶段验收完成。

仅源码编辑与只读静态审阅。未运行测试、验证、类型检查、lint、构建、CI、Git、HTTP、SQL／迁移、服务、浏览器、实际取消、订阅、下载／探测或模型，未提交推送。新增迁移和运行权限未实际安装；编译、竞争时序、取消及迟到产物的实际表现未知。认证、安全专项和运行／编辑器验收继续后补。
