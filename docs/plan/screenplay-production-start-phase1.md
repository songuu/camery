# T1.6 / T1.10 多集制片意图创建与实际批次发现

日期：2026-11-23。状态：后端／公共契约／浏览器 SDK 源码开发；按用户要求未运行测试、验证或 CI，未实际创建批次、启动 worker 或调用模型。

## 从固定文件接到真实批次

上一轮[协调器](screenplay-production-phase1.md)只能沿部署文件指定的一批工作，[阅读工作台](screenplay-production-reader-phase1.md)已可发现真实持久批次。本轮补明确保存整批意图的 API，以及 worker 对原意图账本的有界发现，避免 API 保存的批次不能进入实际推进路径。

本记录对应后端／SDK 交付；后续[创建工作台](screenplay-production-start-workbench-phase1.md)已接完整原命令冻结、未知结果确认／同体重试及跨身份保留，新增第 21 类 pending，原 20 类不改。原进度工作台继续只读，创建不通过自动按钮回调触发。

## 原生来源与完整前缀

`production-source` 输入首集原 ID、native project 比较提示、预期 snapshotRevision、原 ScreenplayRules 和 episodeCount（1–100）。业务 scope 与 native target 始终由原身份映射选择，不接受任意目标。

后端沿原 `PostgresScreenplayStore.describeSource` 取得真实已采用 head／context／source：

- 仅从真实 `context.nativeContext.episodes` 取前 N 集。原投影已按 native order_key 排序，不能按存储数组猜顺序；输入必须是全局第 1 集，不把中间集偷偷改编号。
- 固定同一精确 adaptation plan id／version 与原 sourceDigest；每个 native episode 必须存在且版本一致，每集恰一份 episodePlan。
- episodePlan 的父计划、原 number、plan.episodes 中对应顺序和 id／version 必须全部相同；每个 beat 还核 typed 原对象、版本、同父计划、原 episode_number 与计划成员。
- 对完整前缀的 plan、episodePlan 和 beat 发出者集合消费原 `outlineDependencyIssues`；missing／future／stale 任一都拒绝，未忽略 actualVersion:null。原 describeSource／captureContinuityContext／validatePackage 的领域关系条件继续保留。

返回完整 plannedEpisodes 与原 package／context／rules／preset 摘要、实际大纲引用和完整 sourceDigest，上限 64 KiB；没有生成、持久写入、占用预算或宣称后集前账已就绪。后续每集仍需真实 describeSource／start／人审／native handoff 与精确已采用前账。

## 版本 2 整批意图与原命令恢复

保留原版本 1 文件／记录，原键、摘要算法和 SQL 迁移不改。版本 2 在同一不可变意图中增加 launch：expectedSnapshotRevision、expectedPackageDigest、expectedContextDigest、expectedPresetDigest；其余原 scope／productionId／作者／集序／规则／notes／execution 保留。

完整公共创建命令可由版本 2 记录精确还原。版本 1 没有这段原命令，不能冒充公共创建回执；仍能走原协调器与只读进度。版本 2 的 preset pin 必须等于完整规范化 execution 摘要，包含价格、预留与限制。

创建步骤：

1. 沿原 candidate:write 与部署项目边界接收严格命令；HTTP 必须恰一个 Idempotency-Key，值为 productionId。
2. **先读取真实原意图**，核原 scope／作者与完整还原命令摘要；匹配就返回原回执。这一步在新的部署作者、启动开关、模型配置和来源当前性之前，停止新创建后仍可确认已保存的旧命令。
3. 仅原记录为 null 才进入新创建。要求当前用户为显式部署作者、新开关启用、完整 preset 摘要相同，再从真实当前首集来源投影完整前缀并比较原 snapshot／package／context pin。
4. 沿原 journal.put 的 scope／productionId advisory lock 与完整摘要写入版本 2 意图；同键不同体冲突，同体恢复原记录。这个 HTTP 请求不入队、不生成任何集、不分配预算，也不审稿或采用。
5. 只读 original-record 入口只需原项目读权限与真实记录作者，不依赖新模型或启动条件，不创建缺失意图。

回执只证明 stored_production_intent；dispatch 为 not_requested，人审／native adoption／handoff 未加载。原表未记录注册时间，明确 registeredAt:not_recorded，不用响应时钟冒充首次提交时间。worker 可能独立推进，回执不声明它还没有任务或当前存活。

版本 2 的**第一集**实际生成也必须使用这份首集 snapshot／package／context pin；来源变化不会悄悄消费更新后的提示或生成身份。旧 run 已存在时检查它的原 source，继续原尾部。后续集的 head 会随采用正常推进，继续沿原实际来源和精确前账，不错误套用第一集 revision。

意图落盘与生成来源不是一个跨请求原子快照：来源在保存意图后变化，第一集会按 pin 停下，而不是更换输入付费。需要新的生产意图时，操作方明确选择新 productionId，不能把它当成未知结果重试。

## 批次发现宿主

`ScreenplayProductionHost` 固定部署 scope／原作者，从真实意图目录取每页最多 20 条元信息；每轮只访问一批，先读完整原记录，再核 scope／作者、productionId、intentDigest、集数与计划引用，才调用原协调器。不能拿目录摘要补造丢失的原 body。

一批等待或失败后下一轮继续后续项，扫描末尾从头复访；各批次依旧最多新建一集。原 generation worker 的 all-run 恢复轮在先，实际 paid call、unknown／reconciling、费用和交付尾部仍由原 workflow／任务身份拥有。制片协调器不新建第二个付费队列，也不造逻辑任务树。

`CAMERY_SCREENPLAY_PRODUCER_ENABLED=1` 现在可不提供文件：只发现已经保存的本项目／作者批次。`CAMERY_SCREENPLAY_PRODUCER_INTENT_FILE` 变为可选 seed；提供时仍按原普通 UTF-8 文件、64 KiB 实际读取边界与严格意图解析，固定内容需重启才重载。

合法 seed 的 scope／不可变意图冲突被单独标为 conflict，本进程不再重放同一冲突文件；它不会覆盖原批次或阻止已保存目录推进。暂时 seed 写入失败标为 unavailable，每次完整扫描最多重试一次，其余批次继续。已保存的原意图仍按原正文推进，不按坏文件换体；完整 producer 配置无法解析时，停止该制片接入，原编剧任务恢复保留。

停止信号在每次读取后、下次写入／推进前检查，已提交的意图与 run 依原身份恢复。原宿主等待 afterRound 后才关闭池。日志按真实 batch 观察变化记录，缓存最多 100 条，并单独记录 seed 失败状态；不输出模型正文、秘密或驱动异常。

## 默认关闭的接口与 SDK

新增 `CAMERY_SCREENPLAY_PRODUCER_START_ENABLED`（默认 `0`），与只读开关、单集 start 开关、worker producer 开关分别控制。原 screenplay launch 及项目／作者配置仍需显式接入；启用任一创建或阅读端口不自动启动服务，也不执行迁移或授予权限。

新增原 screenplay-launch 路由：production-start-capabilities、production-source、production-intents、production-start-record。非配置项目的能力读取返回 disabled，不误报 403 清工作区；实体读写仍限定原项目，写入仍需原 candidate:write。

`ApiClient` 增加显式 source／start／record 方法，核完整 preset／source／command SHA、业务 scope、原作者、首集／集数与全部首集来源 pin；写方法使用原 productionId 幂等头，record 不带写幂等头。没有自动重试或页面自动调用。

## 开发边界

本轮源码审阅发现并修正 seed 冲突阻塞全部批次发现的问题；业务与 TypeScript 源码审阅已收敛，未见剩余明确 P1／P2。这不是运行、数据库或恢复验收通过的证据。

未运行测试、验证、类型检查、lint、构建、检查脚本、Git、SQL、数据库、迁移、浏览器、模型或 CI，未提交推送，未启动服务或创建真实批次。认证安全专项、创建页面、编辑器验收、法务签核与设计伙伴确认后补；阶段 1 仍在开发。
