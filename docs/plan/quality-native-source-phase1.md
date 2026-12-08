# T1.6 / T1.8 · 原生定稿证明接续质量来源

2026-11-24 接续 v2.1 阶段 1。本记录描述源码实现；遵照用户要求未运行测试、验证或 CI，认证和安全专项继续后补。

## 本次范围

既有质量核心支持原生 screenplay adoption proof，但公开启动／修订命令原先只投影普通写作记录，并在原命令确认时拒绝非空 finalization。本次补齐可选证明字段、真实来源只读 API、SDK 及页面接续，沿用原核心的采用证明和 current handoff 重放，不引入另一套审阅执行流程。

页面接线已写入，实际运行和桌面验收尚未执行；源码状态不表示真实流程通过。

同日接续[原生采用证明对应的历史审阅查询](editorial-native-source-runs-phase1.md)：明确逐页发现已有质量运行，同时比较原稿摘要及真实历史 native 选择；精确带入后父页复读仍核对，不据同候选推定同采用证明。

同日接续[当前正式剧本的质量消费证明](native-quality-consumption-phase1.md)：单独读取实际最后周期的原生来源与原质量消费证明，复用当前来源／共享记录重放；历史匹配不代替这次读取，原普通消费接口语义保持。

## 来源读取

- `GET /api/v1/projects/:projectId/editorial/quality-native-source-capabilities` 仅说明原生来源读取端口是否接入，不表示模型、预算或新运行可用。
- `POST /api/v1/projects/:projectId/editorial/quality-native-source` 指定原生项目、分集、已知 scriptChangeId 和 expectedScriptDigest，读取其实际来源。

沿用既有 project:read 及项目身份映射，实际 target 从 resolveProject 派生，不接收请求自报的存储 target。原 adoptionProof 端口重放持久采用记录、对象版本、锁、原快照及人工审计，再核对实际业务 key、原生 target、分集、changeId、receipt digest、编剧准备及人审来源。

随后用同一 selection 调用原 handoff，重读当前 writing 依赖、正式正文与四账交接状态；两次实际 script proof 必须一致。返回 ledger_pending 或 handoff_ready 原状态，不把前者伪装成账本已交接。

响应中的 adoptedRevision 是原采用修订，不是当前项目的完整双版本窗口。currentness 仅表示本次 handoff 已重放；源条件可能随后变化，首次创建运行及模型调用仍走原来源和预算判定。

## 保留原生证明的命令

QualityLaunchSource 的 screenplay 分支增加可选 finalization：真实原生 target、changeId 和 expectedReceiptDigest，仅 reviewed 变体可携带。编剧 candidateId 仍是写作记录身份，Native changeId 仍是原生采用地址，不互相代替。

公开命令到既有 QualitySourceSelection 的映射保留完整证明，原命令确认反向投影同一证明。普通旧来源继续映射 finalization:null，公开 JSON 继续省略这一字段，保持旧命令语义与摘要。

原恢复顺序保持：先查同一 run／作者／完整原来源和配置的历史运行，再判是否允许新启动；新增证明不会绕过原命令冲突、已关闭开关或作者条件。第二周期继续复用同一来源映射，不丢失原生证明，也不自动创建第三周期。

原报告的 recordSelection 仍只投影写作记录定位，不从阅读元数据追加原生采用 authority。带证明的命令必须由原质量核心重新读取真实 adoption／handoff，JSON 字段本身不授予采用、定稿、四账或审阅通过状态。

## 接线与当前状态

复用 EditorialModule 已有 identities 和 screenplayProofs，新增两个只读路由及 SDK 请求绑定；没有新数据库连接、SQL、迁移、配置开关、pending 类别、项目写入或模型调用。

版本页原交接证据下增加明确读取质量来源入口，仅使用已返回的实际剧本 changeId、receipt digest 和分集；能力读取及来源读取均按点击执行。读取成功后再明确带入质量启动页，不从 Native changeId 猜编剧 candidateId。

App 带入元数据绑定当前 scope/client/身份及 prepareBinding；普通或原生质量来源使用独立的最后选择状态及同一序号，合规导航不覆盖这一选择，也不会使旧原生 offer 重新出现。原通用来源元数据仍供已有报告关联发现使用。带入只填写来源地址，不请求新运行。

质量页分别保留普通与原生来源选择器，明确接受时互斥。原生来源须再次显式读取，并核同一项目／包／分集、原采用修订、编剧准备及人审摘要、完整 native target/change/receipt；账本交接状态可以在重读时前进，不把它纳入不可变写作身份。手工修改地址明确解除原生证明并提示；不静默按普通记录继续保留原证明状态。

冻结启动或第二周期命令前再次核对选择器指针和真实结果，递归冻结完整命令，包括新加入的嵌套 finalization。原 unknown 命令的发送、确认、导出和同身份恢复仍使用这一完整原体，不因新来源或开关改变而覆盖。

普通来源结果固定 `finalization=not_requested`，因此不接受含原生证明的 source；专用原生来源结果才携带实际证明与 handoff 状态。原生来源读取可独立于新启动配置，但冻结新运行仍要求原 author／preset／canStart 条件，不以读取能力代替执行授权或预算可用。

交接面板读取绑定原 handoff 对象及 client／会话／身份，scope 变化、原决定或账本 pending、隐藏及迟到回包不替换新窗口。质量页保持原请求 epoch、来源指针和根生命周期，未增加 pending 类别或自动接受、读取、冻结、发送操作。

代码及页面接线已写入。未执行类型检查、构建、测试、验证、CI、浏览器、服务、数据库或模型操作，未实际读取原生证明、创建质量运行、提交或推送。不判原生来源真实调用成功、真实审阅质量或完整阶段 1 完成。

真实文本质量、编辑器验收、法务签核、设计伙伴确认以及认证和安全专项仍后补。
