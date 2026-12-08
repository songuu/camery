# T2.3 原识别请求恢复、明确启动与结果页面

后续运行装配见[独立识别 worker 与原任务入口](appearance-recognition-worker-phase2.md)。以下保留本批页面开发时的边界。

2026-11-25，接续[API 运行装配与配置目录](appearance-recognition-runtime-phase2.md)。本批把已安装配置、完整原文、原启动、实际进度与保存结果接入页面；仅开发源码，没有打开页面、创建真实任务或请求模型。

## 固定完整原请求

[pending 协议](../../packages/web/src/appearance-recognition-pending.ts)采用 `camery.appearance-recognition-pending/local-v1`，保存完整原文 source、完整安装声明 catalog 和完整 start command。逻辑内容最多 2,228,224 字节，导入／导出文件最多 2,359,296 字节；原文与目录各自保留原 1 MiB 边界，数组边界 65,536，允许协议内完整 characterIds／readSet，不裁剪正文或配置。

捕获时匹配 business owner、native project／tenant、原包／快照／写版本／人物／分集／范围、所选 profileDigest，以及来源、正文和完整目录摘要。完整内容同步捕获后才 await hash，并递归冻结。恢复文件不含凭据，也不含可冒充服务端已受理的 launch ACK；文件含完整剧本文字，用户须自行保管。

目录中的“固定此配置与原文，暂不提交”只生成一次 runId 并保留原 command，不 enqueue、不预占、不调用模型。预占上限和报价以精确货币单位显示，保留低于分的有效金额，不把舍入后的零或预占上限冒充实际费用。

## 未按范围重挂的 owner

[workspace hook](../../packages/web/src/AppearanceRecognitionWorkspace.tsx)在既有无 key 的 AnchorNativeWorkspace 中无条件挂载。所选人物、集场、source 页面、项目／身份／连接／generation 变化不会覆盖尚未处理的原请求。已有 pending 或操作时阻止新 offer；正式提交另有明确按钮。

发送前同步标记 possibly-sent 并保存完整原 entry。POST 不传导航的 AbortSignal，迟回 ACK 只落到同一 entry；跨 owner／client／epoch 时完整正文、模型、ACK、进度和结果不展示。读请求随活动范围取消并按 epoch／activity／client／entry 归属过滤；失去连接后原请求可导出，不能向其他身份自动重发。

导入始终 detached、结果未知，先回到原业务身份与项目，明确恢复原连接。恢复顺序为：

1. 按完整原 command 调用只读原启动查询，再匹配实际 HTTP 回执的 owner／author／native target／method／配置／预算／原 task 和 allocation 派生身份／正文摘要。
2. 若读到原回执，直接恢复该原记录；不因 source 已推进、新启动已关闭或当前目录变化而用新内容替换历史请求。
3. 仅 NOT_FOUND 时，重读实际 native project／author 映射及原 source query，要求实际原文与完整原来源摘要仍相同，再允许用户明确按完整原命令提交或重试。NOT_FOUND 不解释为请求从未发生。

相同 entry 收到 ACK 后阻止再次发送；未知结果重试仍保留同一 runId、source CAS 和 profileDigest，由服务端原子启动按原记录重放。导出／明确移出本地记录均不撤销服务端任务、不释放预算、不删除已保存结果。

## 实际进度与待审结果

用户明确读取实际原 task；完整 progress 再匹配原 ref、task、历史 source pin、预算预占与完整正文摘要。展示真实 task／四步 journal 状态、已记录响应或错误、可空 usage、held／settled 实际账本及可空 actual。启动 ACK 不表示模型已执行；记录响应不等于待审结果已经保存；没有伪百分比或未知费用填零。

[结果页面](../../packages/web/src/AppearanceRecognitionResultPane.tsx)仅在原 owner 已绑定、实际启动 ACK 与 progress.result 同时存在时挂载。三类读取都固定原 reference、generatedDigest 与 outputDigest：

- observations：完整观察、变化前后、facets、原场与逐字 quote；按完整行分页。
- coverage：逐场原 scene id／version／label／sequence 及模型状态，不把“未识别明确变化”解释为事实无变化。
- evidence：从所选原观察的具体 quote 进入，保留 observationId、evidenceIndex 与完整 quote，核原 block/source／speaker／kind，正文切片和 quote 均匹配 pending 中的完整原文字；UTF-16 范围按页展示，不修改位置。

三个 section 分别保存分页，上一页 cursor 链独立；新观察页收起旧证据，换 scope／client／结果摘要后隐藏并取消旧读取。结果页面只展示待审提议，不写 review/native，当前 source、人工决定、正式采用仍明确未读。人工审阅提交、正式造型变化候选及集段变体继续开发。

## 尚未运行

本批仅源码开发及一般／TypeScript／React 源码审阅。未运行测试、验证、类型检查、lint、构建、CI、SQL／迁移、CLI、服务、worker、浏览器、实际模型／预算／配置／凭据／媒体／文件导入导出或网络操作，未提交推送。真实页面、断线恢复、任务和计费行为未知。

Worker 运行配置／CLI、显式已知尾部恢复、人工审阅和按集段造型变体仍待开发；认证／安全专项、编辑器验收、法务签核与设计伙伴确认继续后补，阶段 2 尚未完成。
