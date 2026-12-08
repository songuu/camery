# T2.3 原识别请求与原子启动

2026-11-25，接续[完整原文与识别内核](appearance-recognition-phase2.md)。本批补完整原 run／launch 持久化、共享预算预占、Durable 原任务入队及可选 HTTP／SDK 源码。没有实际保存记录、入队、预占额度或调用模型；runtime／worker、结果持久化、人审与变体仍继续开发。

## 公有命令与历史回执

[协议](../../packages/ir/src/appearance-recognition-run.ts)的启动命令固定 runId、完整 source query、expectedSourceDigest，以及安装 profileId／expectedProfileDigest。调用者不能提供原文、整包快照、execution、方法正文、预算对象、访问凭据或服务地址。

原任务引用只含精确业务／native／owner/run 身份及 runDigest，任务正文不存整份原文。taskId 由 tenant／project／runId 派生；allocationId 再绑定原 taskId／runDigest。工作流为 appearance.recognize-stage@1，maxAttempts 固定 1，没有自动第二次模型调用身份。

launch 回执最多 64 KiB，只表示初始 queued／held／not_started／not_reviewed，当前 task 与预算均 not_loaded。它绑定完整原 command、source/context/profile/method 摘要、原 author、task／allocation，以及预占上限；预占额度不是实际花费或模型价格证明，也不代表生成媒体或原生采用。

## 完整私有记录

[record codec](../../packages/server/src/anchors/appearance-recognition-record.ts)保存原 key／command／source 全文、完整 installed profile／execution、固定 method／实际模型 inputDigest、createdAt、runDigest、原 allocation／agentDefinition 和 launch 回执。重读重建所有摘要、目标、owner、方法、请求输入、预算 agent 和微秒 enqueue fingerprint，不读取当前配置改写历史原体。

完整记录逻辑 JSON 上限 1.25 MiB。执行配置复用现有 EpisodeExecutionSchema／executionForEpisodes；单次预算 share 固定 maxSteps=1、明确 reservation tokens/cost/currency，未知报价不会被自动补成零。原 held allocation 是历史快照；后续结算不改写原 launch。

## 同 client 原子提交

[PostgresAppearanceRecognitionStore](../../packages/server/src/anchors/appearance-recognition-store.ts)构造只捕获明确安装的 tenant、profiles 和 startsEnabled（默认 false），不读配置文件、不连接／迁移／启动 worker。find／start 为受信 Project host 端口。

start 在业务 project 的 advisory 锁内先查原 owner-key／commandDigest，原回执优先于新建开关、当前 profile 和当前 native source；同键换体拒绝。并发重试确认不明时等待同一锁，再读已提交原体，不新建替代 run 或预占。

仅新请求才读取精确 installed profile，并对实际 business project／native version 行 FOR SHARE、原 principal 映射 FOR SHARE。核 package／snapshot/write／author 后，从实际原包调用与只读准备相同的 source 构造器，重编译完整原文并匹配 expectedSourceDigest；浏览器传来的摘要本身不提供实际来源权限。

随后使用同一个 caller-owned PostgreSQL client，依次调用 enqueueInTransaction（原 reference、原 createdAt、maxAttempts=1）和 allocateInTransaction，再 INSERT 完整记录并实际读回。新队列必须仍 queued、attempts=0、fence=0，预占必须 held。任一步失败整事务回滚；没有第二 pool／嵌套事务／模型、媒体或文件 I/O。既有 shared ledger 保持 task → budget project → allocation 锁序。

## 接口与安装源码

ProjectApplicationOptions 增加可选 appearanceRecognition 端口，缺端口返回 SOURCE_POLICY_MISSING，不创建内存替身。`POST /api/v1/projects/:projectId/anchors/appearance-recognition/launches` 沿用 candidate:write，Idempotency-Key 必须等于 runId；`.../launches/read` 沿用 project:read，以完整原命令只查原记录，缺失返回 NOT_FOUND，绝不调用 start。

SDK startAppearanceRecognition／readAppearanceRecognitionLaunch 区分写入和只读头，绑定完整 command／owner／native project／run，再重算 task／allocation 派生 ID 和 command／receipt 摘要。原回执不会因当前来源推进而被换成新版本。

[独立 migration 源](../../packages/server/src/anchors/appearance-migrations/0001-recognition-runs.sql)建立 camery_appearance.recognition_runs，完整 owner／digest／task／allocation 列及业务 project、task、预算 allocation 外键。JSONB 物理表示预留 4 MiB，不等于放宽逻辑 JSON 上限。[显式安装函数](../../packages/server/src/anchors/appearance-recognition-migrate.ts)要求已安装 Project／Versioning／Durable／共享预算，checksum 与 DDL 同事务；不自动调用，也不创建／修改部署角色授权。

## 未完成与运行边界

后续已补[原工作流／精确 worker 工厂和结果保存](appearance-recognition-execution-phase2.md)。当前仍没有 runtime/config／CLI 装配、原任务进度／结果读取、启动 pending 页面或审阅变体入口；现有页面仍只有只读来源准备。以上接线不表示已开放实际付费执行，不能从历史 ACK 直接猜测当前可执行状态；未知调用与已知完成尾部仍须显式对账／恢复。

本批仅源码开发与只读代码／数据库源码审阅。未执行测试、验证、类型检查、lint、构建、CI、SQL、迁移、CLI、服务、worker、浏览器、实际配置／凭据／预算／媒体／文件或网络操作，未提交推送。真实事务、并发、约束、预算与接口行为未知。认证／安全专项、编辑器验收、法务签核与设计伙伴确认继续后补；阶段 2 尚未完成。
