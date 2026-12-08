# T1.8 / T1.10 质量第二周期明确修订与历史恢复

2026-11-23：源码开发记录。未执行测试、验证、类型检查、lint、构建、SQL／数据库、迁移、浏览器、模型或 CI，未提交推送、未启动服务。认证安全、编辑器验收、法务及设计伙伴确认后补，不判完整阶段 1 或两周期真实执行通过。

## 已写入的流程

质量启动区可选择“修订原运行第二周期”。先明确读取原质量 run 的真实状态窗口，再选择同一业务对象的新大纲／剧本版本并读取原摘要条件。只有原作者、原第一周期处于 blocked／revision_required、对应原方法与独立修订开关可用、当前角色具备既有候选写权限时，才允许冻结修订命令。

冻结内容为原 runId、runDigest、expectedStateDigest 和新来源精确条件，不分配新运行 ID，也不取当前新启动 preset 替代原规则／三角色模型。明确提交后调用原 PostgresQualityStore.revise：原仓库仍判定真实新来源、同一对象、审稿独立性、两周期累计预算与原状态。API 不入队、不执行模型、不 resolveCycle、豁免、relay 或自动采用。原 worker 随后按已有机制发现第二周期；任务与进度必须另读。

最多第二周期。已有第二周期时，新修订条件禁用；原第二周期结果需要人工处理时，不自动创建第三周期或另起 run 冒充继续。

## 原事务与历史证据

- 将原 revise 内部 previousRevision closure 提取为共享私有 helper；原先恢复历史修订、读新 source、检查累计预算、持 run 锁、并发再查、insertCycle／appendControl 的顺序不变。原 revise 继续返回 QualityReview，不改旧调用返回类型。
- 新 readRevision 只消费原 required 历史重放：核对原作者、修订前 expectedStateDigest 和真实 cycle2 source selection，返回原 revision control 的 digest／actor／at／stateDigest、第二周期来源及初始状态。后续阶段推进不替换这份 ACK。
- readRevision 沿原 RC 事务与 publication 稳定性重放，业务路径仅读取；没有新增 SQL、表、迁移、角色或授权。目录计数不参与该回执证明。
- revision-record 及修订写入口都先恢复同原命令的历史 ACK。已经保存的第二周期，不用后来 state、当前模型配置、当前 preset 或新修订开关挡住确认。
- 真正没有历史修订时才判定独立写开关及当前原状态，并调用原 revise。回执绑定原 runDigest、expectedStateDigest、新 source 条件、完整 commandDigest、原 actor 和控制记录；不把控制记录当成最新审稿报告。

## 接口与页面

新增 POST `/api/v1/projects/:projectId/editorial/quality-launch/revision-context`、`revisions`、`revision-record`。读取沿原 project:read，写入沿原 candidate:write，revisions 要求唯一且等于原 runId 的 Idempotency-Key；host 仅为该路径增加 quality:revise，不扩大 worker 的 read/run 权限。

`CAMERY_QUALITY_REVISION_ENABLED` 默认关闭，独立于新 run 的 START_ENABLED。旧 options 使用 optional readRevision／revise 兼容，未接完整原证据读取时不开放写入。修订使用原执行配置及两周期总预算；不要求新启动 preset 可用。

原固定根 workspace 增加第 17 类修订命令，与第 16 类新启动命令单槽互斥。冻结不发请求；POST 前置 unknown，任何失败、404 或不完整回执都保留原体。按命令 kind 选择原创建／原修订接口及历史读取，导出使用独立 local schema。跨项目／会话先分离，回到原身份与项目后需明确恢复；成功和错误均沿原 scope／client／sent 对象处理，晚响应不清新意图。

真实修订回执仍可带入原报告阅读入口，runDigest 继续绑定同一原 run；需要另行接受地址并读报告头，不替换原三类人工处置业务锁。其他原 15 类 pending 保留不变。没有新增浏览器正文、凭据或命令持久化。

本轮仅源码实现及阅读记录；丢 ACK、并发修订、阶段推进后的历史确认、预算与独立性拒绝、浏览器跨范围恢复以及真实 worker 第二周期等执行证据，待用户恢复运行验收授权后补齐。
