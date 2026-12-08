# T1.9 / T1.10 候选决定与四账交接展示

继续 v2.1 的明确采用/拒绝、定稿审批及真实四账消费。新增工作台决定面板、原事务回执分页、可选接口和已采用剧本的真实交接读取。这里只记录源码开发；遵照用户当前指示，未运行测试、验证、浏览器、数据库、模型或 CI，未提交推送、未启用服务。认证安全专项、用户/角色管理和外部人工验收后补，原授权、来源证明、锁、双版本与事务保持。

## 明确决定

`SharedCandidateDecisionSchema` 固定 action、requestId、candidateId、sourceKind 和原命令。adopt/reject 的 command 仍使用原 SharedCandidateAdopt/Reject 契约：精确双版本、真实 atomicScope，拒绝还需明确理由。传输不接受 actor、tenant、完整正文、手工来源证明或单独的“已采用”标记。

`POST /api/v1/projects/:projectId/shared-candidates/decisions` 沿用 `candidate:review`；唯一 `Idempotency-Key` 必须等于原 requestId。新增 `CAMERY_SHARED_CANDIDATES_DECISIONS_ENABLED=1` 才开放，默认关闭，与局部候选准备开关独立；capabilities 的 canDecide 只是当前功能/权限能力，具体候选继续分别使用真实 canAdopt 和 canReject。

路由按 action 委托现有 `SharedCandidateApplication.adoptCandidate/rejectCandidate`。它先核实当前唯一来源和真实原子单位，再由 manual/development、Outline 或 Screenplay 原宿主处理原幂等意图、来源、锁、CAS 与事务回执。没有新写入引擎，也不把 Outline/整集剧本改成可裁剪的手工稿。Screenplay 定稿锁仍要求原锁作者；另一位 reviewer 可以具备拒绝能力，不能借统一按钮取得采用能力。

面板从实际详情固定一次请求身份、范围和命令；用户明确确认后才提交。状态未知时保留原命令及理由，显式重试原 key/body；未知后的冲突不能推断原操作未落盘。首次明确冲突可手动放弃并重新读取。外壳另保留无凭据内存副本，401/403 仍按原规则清理会话/项目；旧记录可以手动导出或移除，不在新身份/项目自动重发。关闭窗口仍会丢失内存记录。

## 原回执与消息

决定返回原 `CandidateReceiptSchema` 紧凑回执，保持动作当时的状态、采用/拒绝证明、snapshot/write 与完整问题/警告计数。HTTP 成功、事务回执已取得、实际 adopted/rejected 是不同事实；界面不能仅凭成功响应显示“已采用”。旧回执的修订也不能替代当前正式基线。

`POST .../receipt-messages` 只需 `project:read`，地址为 candidate/source + 原 CandidateReceiptQuery（kind、requestId、section、cursor、limit）。继续委托原 receiptMessages，从不可变动作记录读取完整行及绑定游标；每页最多 50 行，页面按需读取 20 行。准备回执和决定回执保持独立，换候选或回执时不能拼接旧页。不因未显示全部消息而把计数改小，亦不将已拉取等同于人已审阅。

新决定与父工作台浏览互斥：面板冻结或提交时，父页不能切换候选、重读基线或发起局部准备；父页读取/有局部命令时不能启动新决定。只读历史页和交接读取可以与已在途的父页读取并行，各自固定候选、原请求及读取版本；面板读取期间阻止父页再启动新操作，不把两处读取冒称同一事务快照。原动作确认后父页目录和比较基线标记待重读，回执保留为历史动作，不自动当成新基线。

## 剧本与四账分开

`POST .../handoff` 为只读 `project:read`；输入仅真实 screenplay 地址和当前 snapshot/write。新共享应用读取方法核对唯一 screenplay owner、实际 adopted 状态及原生整集原子范围，委托原 `ScreenplayAdoptionApplication.handoff` 读取正式剧本与四账证明，核对候选、项目和 episode，返回前再次确认双版本仍匹配。正文不能自报 ledger、proof 或状态。

`SharedCandidateHandoffSchema` 包含明确读取上下文及原 `ScreenplayHandoffSchema`：

| 显示事实 | 依据 |
| --- | --- |
| 剧本已采用 | 真实 script changeId、digest、from/to revision |
| ledger_pending | 剧本证明存在，但没有已采用四账证明 |
| handoff_ready | 同一原生 episode 的真实 ledger changeId、proofDigest、snapshot id/version、adoptedRevision |
| 人工交接确认 | 当前契约不提供，不能从 handoff_ready 推断 |

面板显式读取最新 WorkbenchState 后再请求交接；原决定回执不是四账证明。旧正文或依赖变化、缺证明、未采用及错误来源保持明确错误，不用摘要或成功文本补齐。lineCount / warningCount 为该真实剧本来源的计数，不表示成片审阅、法律签核或外部验收。

本轮没有提供四账正式采用的新写接口，没有调用安装、授权、启动或模型。完整 T1.9、T1.10、T1.6/四账端到端及阶段 1 仍未据此验收。
