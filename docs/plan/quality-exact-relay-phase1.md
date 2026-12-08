# T1.8 / T1.10 质量发现精确投递与实际共享回执后端

后续源码进展：页面勾选、原批次保留及真实任务导航已接入，见[精确投递工作台记录](quality-exact-relay-workbench-phase1.md)。以下记录保留后端开发时的范围，不代表运行验收。

2026-11-23：源码开发记录。未执行测试、验证、类型检查、lint、构建、SQL／数据库、迁移、浏览器、模型或 CI，未提交推送、未启动服务或实际投递 Issue／Question。认证安全、编辑器验收、法务及设计伙伴确认后补，不判完整阶段 1 或收件箱闭环验收通过。

## 本轮范围

新增精确批次的领域方法、应用层、HTTP 与浏览器 API 客户端源码，先建立“冻结哪些原消息，就只处理哪些消息”的公共接口。浏览器批次勾选、未知命令保留及剧组导航接线后续继续；本轮没有新增 pending 页面，不把后端接口称作页面已完成。原 18 类 pending 保持。

原 relayPending 每次选择当前未送达前 N 条，原样重调可能在首批已经保存后继续选择下一批，因此不直接把该接口当作公共冻结命令的重试协议。新命令携原 runId／runDigest、排序且唯一的最多 20 个 outboxId／outboxDigest／payloadDigest；未知结果的重试只能沿同一组选定身份，不能悄悄多送下一批。

## 真实读取与证明

- readRelayOutbox 沿实际 outbox 行及原 outboxRow 重建来源、模型发现或历史 Question，提供 21 取 20 的 C 排序位置页。原问题／Question 文本只给最多 500 UTF-16 字符的片段，明确缩短，不当全文阅读。
- 目录 delivery:recorded_ack 仅表示来源账记录 ACK；sharedStatus:not_loaded，不把来源标志称作实际共享记录仍存在的证明，也不把历史发现当成当前来源问题。
- readRelaySelected 逐一核冻结 ID 与双 digest，要求来源 ACK 全部已记录，再读取真实 shared logical task，核原 anchor、run input 与 scope，并对实际 Issue／Question 内容做原 shared(false) 核对。只读路径不 ensureBlackboard、不创建或修复任何消息。
- 共享写入与来源 ACK 是两笔事务。仅部分共享记录保存或丢来源 ACK 时，旧冻结命令仍未确认；再写只幂等重放同一原 payload，最后原 run 锁下核来源行后保存 ACK，再读取实际共享证明。不存在以数量或来源 delivered=true 单独假定成功。
- 实际证明不伪造投递时间，deliveryTime:not_recorded；taskContinuation/humanReview:not_loaded。消息已保存不表示 Question 已答复、逻辑任务继续、质量通过或法律放行。

## 原逻辑复用与历史 Question

将原 relayPending 的共享写入／来源 ACK 主体提取为 relayRecords，两条入口复用原实现；旧 1–100 条内部入口及返回结构保留。仍先释放来源读事务，再写 shared blackboard，最后取原来源 run 锁回写 ACK，没有跨库持锁或新消息身份。

原 outboxRow 用当前 run 末状态重建 Question，第二周期及后续 control 会使历史 Question 不可恢复。本轮改为按目标 control 的已重放历史 state 核 sequence／cycle／Question ID 和原 actor，再沿原 outbox digest 比较。原 appendControl 只要历史 state 含 Question 就产生对应消息，因此 reviewed_candidate 的完整共享覆盖计数也计入这些历史 Question，不把真实额外 Question 误作损坏记录。

## 应用与配置

位于 `/api/v1/projects/:projectId/editorial/quality-launch` 的四个新 POST：relay-context、relay-outbox、relays、relay-record。读接口沿原 project:read，写接口沿原 candidate:write 和原质量作者／quality:run host；来源 actor／scope 和 actual task 不由 JSON 自报。

`CAMERY_QUALITY_RELAY_ENABLED` 独立默认关闭。原实际 ACK 先于当前写开关读取；仅 INCOMPLETE 的原证明允许继续判定新写入，缺行、损坏或共享证据不符不会自动当作“从未送达”来修复或选择下一批。缺原端口时明确 unavailable；不新增表、迁移、角色或授权扫描。

公共页游标绑定原 tenant／project／run／runDigest／过滤条件／user／session。写入 Idempotency-Key 使用完整冻结命令 SHA，同批重试同指纹，不同选择用不同指纹；回执逐项绑定真实 outbox／payload 和完整命令，不按 runId 合并不同批次。

此后端不调用模型、派发 Durable 任务、归并周期、豁免、修订、采用或发外部消息；质量 worker 也没有改成自动投递。运行、部分提交、旧 Question、HTTP、浏览器及真实收件箱证据待用户恢复执行验收授权后补齐。
