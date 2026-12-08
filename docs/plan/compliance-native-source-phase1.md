# T1.6 / T1.7 · 原生定稿证明接续合规来源

2026-11-24 接续 v2.1 阶段 1。本记录描述源码实现；遵照用户要求未运行测试、验证或 CI，认证和安全专项继续后补。

## 本次范围

既有 compliance 核心已能读取带 finalization 的真实 screenplay 来源，重放原生采用审计及当前 handoff。公开预审启动来源原先固定丢弃证明，原命令确认也拒绝含证明的历史来源。本次补齐公开命令、真实来源只读 API 与 SDK，不改核心、数据库或历史方法。

页面带入入口已接线；实际运行与桌面验收未执行，源码状态不代表流程通过。

同日接续[原生定稿对应的历史预审查询](editorial-native-compliance-runs-phase1.md)：明确逐页发现已有预审，同时比较原稿、真实分集及 native 采用选择；精确带入后父页复读仍核对，不据同候选推定同一采用证明或预审通过。

## 真实来源读取

- `GET /api/v1/projects/:projectId/editorial/compliance-native-source-capabilities` 仅说明原生来源读取端口是否接入，不表示预审运行、模型或预算可用。
- `POST /api/v1/projects/:projectId/editorial/compliance-native-source` 按原生项目、分集、实际 scriptChangeId 和 script receipt digest 读取来源。

复用同一原生 screenplay 来源读取服务：实际 target 由既有项目映射派生，adoptionProof 重放采用快照、对象、锁和人工审计，handoff 重读当前 writing 依赖、正文及四账状态。候选、分集、target、change 和 receipt 均使用实际原记录，不从客户端自报正文或普通候选推定采用。

原读取结果仅将 source 从质量来源形式投影为合规来源形式，保留实际编剧 candidateId、准备及人审摘要、完整 finalization、原采用修订和 handoffState。Native changeId 与编剧候选 ID 分别保留；ledger_pending 不被改成 handoff_ready。

## 启动及恢复

ComplianceLaunchSource 增加可选 finalization，沿用相同原生 target/change/receipt 契约，仅 reviewed 来源允许携带。普通来源查询仍固定 finalization:not_requested，不接受在这一结果中混入原生证明。

公开来源到原 ScreenplaySelection 的转换保留证明，原命令回查反向保留同一证明。没有新字段的旧公开 JSON 继续省略，原 domain 继续使用 finalization:null，旧命令、source 和方法摘要保持。

新运行由原 readPrecheckSource 验证真实采用及当前 handoff，再沿原规则完整投影文本、固定分类批次、预算和任务。原命令确认继续先查同一作者／run／完整来源和配置的历史结果，再判新启动开关与作者条件；旧源已发生结果可历史恢复，不用新身份补调未知付费输出。

预审启动工作台递归冻结完整命令，包含新增嵌套证明，供明确发送、导出和原体恢复。新增原生来源 offer 仅填写实际来源，未增加自动操作。

## 页面接续

版本页原交接证据下复用同一只读来源面板，分别提供质量与合规来源读取。每次只读取一个明确选择的类型，先取得其实际能力，再沿原 Native change／receipt／分集读取；结果保留 namespace，并明确带入对应页面，不把质量来源误送成合规来源。

面板绑定原 handoff 对象、client、会话代次、项目和身份，原决定／四账 pending、隐藏或上下文变化时中止迟到读取。质量和合规共用原生来源不变字段比较，包含真实包、项目、分集、采用修订、编剧候选／准备／人审和完整 target/change/receipt；handoff 状态推进不被误判成另一个稿件。

App 分别维护质量与合规的 record/native 最后选择单槽。质量导航不会覆盖合规选择，合规导航也不使旧质量提示重新出现；通用稿件导航仍供原报告发现使用。每次带入通过当前 scope/client/身份及 prepareBinding，不跨工作区发送。

合规页明确接受后，普通与原生选择器互斥；须再次明确读取来源，核对同一实际候选与采用证明，再冻结原命令。手工修改地址会明确提示解除原生证明；按普通记录重读不悄悄保留原生状态。新启动仍须原 canStart、作者、规则／模型 preset 条件，不因只读来源可用而绕过执行条件。

原 unknown 命令、历史 ACK、导出、同身份恢复及 scope A→B→A 分离保持。新来源仅作为待明确接受的元数据，不覆盖已冻结或未知原体，不增加 pending 类别。

## 边界与接线

不因原生采用而产生法律放行，规则 authority 仍为 unverified_configuration，结果仍为 advisory 且 requiresHumanReview。真实采用、四账状态和预审结果保持不同里程碑。

SDK 绑定业务身份、原生项目、分集、change 和 script digest。复用既有映射与证明端口，没有新数据库连接、SQL、迁移、权限流程、业务写入、模型调用、配置开关或 pending 类别。

代码及页面接线已写入。未执行类型检查、构建、测试、验证、CI、浏览器、服务、数据库或模型操作，未实际读取来源、创建预审运行、提交或推送。不判真实来源调用成功、真实预审效果或完整阶段 1 完成。

真实文本质量、人工标签召回、编辑器验收、法务签核、设计伙伴确认以及认证和安全专项仍后补。
