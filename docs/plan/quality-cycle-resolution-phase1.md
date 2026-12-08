# T1.8 质量周期归并工作台

延续[人工保留理由](quality-human-reasons-phase1.md)，将已有三轮审阅后的原生周期归并接到工作台。此记录描述源码开发；按用户要求未运行测试、验证、类型检查、数据库、浏览器、模型、依赖安装或 CI，未提交推送、未启动服务。认证安全专项、编辑器验收、法务签核及设计伙伴确认继续后补。

## 读取真实归并上下文

从真实 quality 报告头明确选择周期，不自动扫描运行或开始审阅。新增 `PostgresQualityStore.readResolution(key, cycle, expectedStateDigest, host)` 沿用 `quality:read`，在同一 `REPEATABLE READ READ ONLY` 快照重放原历史并复用本轮原理由统计。

返回实际 run/source/state、最新周期、三轮已存阶段证明、不可保留问题数，以及原 `resolution` 的剩余问题数和 waiverDigest。未齐三轮时 resolution=null，不把未完成或缺失批次当作零问题。上下文不是模型自报，也不是客户端重算结论。

服务端 `POST .../editorial/resolution-context` 沿用 `project:read`，要求原报告摘要，核对真实周期与状态。存在报告头理由汇总时同时核对归并实际 waiverDigest。来源已变化、周期关闭、缺阶段、写入口未开启或权限不足均保持不可发起新归并。

## 明确确认与精确消费集合

界面展示真实覆盖、剩余规则及各阶段问题数、原理由集合和预计结果。冻结后再明确确认，命令包含原 run/cycle、expectedRunDigest、expectedSourceDigest、expectedStateDigest 和可空 expectedWaiverDigest；不生成新的操作 UUID。

保存理由不改变原控制状态的 digest。因此原 `resolveCycle` 新增可选第 5 参数 `{runDigest, sourceDigest, waiverDigest}`：在原 source-before-run 锁序内取得实际归并数据后核对三项摘要，再追加原控制记录。冻结期间有人新增理由，即使状态 digest 未变也会冲突，不会静默扩大被确认消费的理由集合。原四参数调用保持兼容。

`POST .../editorial/resolutions` 沿用 `candidate:review` 与原 `quality:review`，直接调用原事务。旧控制记录恢复仍先于当前来源检查，并核对原作者、前态、run/source/waiver 集合。服务端不在写调用前要求当前报告摘要，从而保留响应丢失后、甚至后续修订后的原回执恢复能力。

## 原始结果与明确边界

原领域按实际剩余问题决定结果：零剩余进入 `reviewed_candidate`；第一周期仍有问题进入 `revision_required`；第二周期仍有问题进入 `needs_human` 并保留原 Question/待投递记录。不会自动开始第三周期、调用模型、修改正文或采用原生候选。创建 Question 不等于已投递到共享收件箱，本入口不执行 relay。

回执来自原控制记录，保留 sequence、actorId、at、requestDigest、record digest、原状态和 resolution；原始控制和 Question 提供完整内联或明确的完整值引用。它是历史回执，不声明来源仍当前、已完成原生采用、法务放行或成片质量通过。成功后父报告头和分页过期，需明确重读后查看新结果。

## 未决命令与运行时开关

冻结或保存期间，理由记录与周期归并共用父级互斥状态，不能互相覆盖。网络/存储/响应异常保留原命令，未知结果只精确重试原正文；未知后的明确拒绝不能反推首次没有生效。首次明确拒绝或未提交的冻结命令可手动放弃。

项目/身份切换后外壳保留待处理命令的内存副本，可明确导出；不跨身份自动重发，也不允许新的工作台覆盖未决命令。关闭窗口会丢失未导出的内存副本；移除本地记录不撤销可能已经保存的周期结果。

新增 `CAMERY_EDITORIAL_RESOLUTION_WRITING_ENABLED=0` 独立默认关闭，与原 editorial 总开关、人工理由开关分开。仅在宿主显式开启、真实 reader/writer port 存在且当前身份有原 review 权限时提供新归并能力。不增加数据库表、角色、迁移或自动任务。

本轮未提供运行或并发正确性证据；完整 T1.8、阶段 1 和整体项目仍未判定完成。
