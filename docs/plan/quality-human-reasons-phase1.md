# T1.8 人工保留理由保存工作台

延续[逐项人工保留明细](quality-human-details-phase1.md)，为质量报告的真实问题提供明确记录理由的入口。此记录描述源码开发；按用户指示未运行测试、验证、数据库、浏览器、模型、依赖安装或 CI，未提交推送、未启动服务。认证安全专项、编辑器验收、法务签核和设计伙伴确认继续后补。

## 真实问题上下文

从已经读取的 quality 页选择一个实际 finding；请求固定 runId、reportDigest、cycle、section，模型问题另固定 phase/batchIndex。服务端重新取得原 finding、来源、preparation 或实际 batch result 摘要，返回原 target、waivable、窗口和来源当前性。客户端不能自报可保留属性或以摘要代替原问题。

结构、配置规则及未知角色问题使用原 free target / preparation.digest；模型问题使用原 model phase/index / result.digest。完整 finding 沿用内联或完整值引用，超大问题明确尚未完整读取，可从原报告行显式导出。

## 保存与原记录恢复

`POST /api/v1/projects/:projectId/editorial/waiver-context` 沿用 `project:read`。`POST .../editorial/waivers` 沿用 `candidate:review`，内部宿主仅为此路径增加原 `quality:review`。不新增身份模型、角色或权限表。

写入复用 `PostgresQualityStore.waive` 原事务及锁序，只保存一个实际问题的原理由。既有不可保留属性、最新周期、开放窗口和实际来源条件不放宽。命令不携带 actor/time/source 等客户端证明；原记录由仓库产生。

身份沿用原 tenant/project/run/cycle/finding，连同原 target、resultDigest、当前 actor 和理由。没有新 UUID 或无关幂等日志。精确重试先由原仓库查找不可变旧记录，再处理新增写入的来源及窗口要求；保存路由不会预先要求旧 reportDigest 仍然当前，从而保留响应丢失后的原记录恢复能力。理由或作者不同仍按原冲突处理。

## 显式交互与未决命令

编辑理由后先冻结原问题和命令，再明确确认保存；理由为非空、完整 Unicode、无 NUL，最多 2000 UTF-16 单元。冻结、上下文读取和保存期间，父报告选择器暂不可切换，避免用新问题覆盖原命令。

结果未知时只允许重试完全相同的正文或手动导出。未知后的明确拒绝不能反推首次未保存，继续保留原命令。尚未提交或首次明确拒绝的冻结命令可手动放弃。会话或项目切换时外壳保留内存副本，展示原身份并阻止新工作台覆盖，不跨身份自动重发；关闭窗口前需手动导出。移除本地记录不撤销可能已保存的理由。

收到可靠回执后展示原 actorId、at、理由和摘要，并将父报告头/分页标为过期，要求明确重读取得新汇总。保存理由不会解决 Issue、调用模型、改稿、resolveCycle 或推进阶段，也不表示合规、法务或成片签核通过。

## 默认关闭与后续范围

原 `CAMERY_EDITORIAL_ENABLED` 仍默认关闭；新增 `CAMERY_EDITORIAL_REASON_WRITING_ENABLED=0` 独立默认关闭。仅显式配置为 1、实际原仓库写 port 存在且当前身份有原 review 权限时能力为可记录，其余保持只读。

本轮理由入口不调用质量周期 resolution 或合规 dispositions。后续新增独立默认关闭的[周期归并入口](quality-cycle-resolution-phase1.md)与[合规人工处置入口](compliance-human-review-phase1.md)，分别固定实际状态/理由集合和完整目标处置集后另行明确确认。未启动服务或应用数据库变更，运行正确性、交互验收、并发及远端 CI 均未由本轮证明，完整 T1.8 和阶段 1 仍未完成。
