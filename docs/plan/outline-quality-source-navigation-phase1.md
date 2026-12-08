# T1.4 / T1.8 / T1.10 从五件套记录接续三轮审稿

日期：2026-11-23。状态：源码开发，接续[已审故事材料进入五件套](outline-source-navigation-phase1.md)与[剧本记录到审阅来源](screenplay-editorial-source-navigation-phase1.md)。按用户要求不执行测试、验证或 CI；认证安全专项及外部验收后补。

## 实际版本到审稿来源

大纲页在已读取候选后新增独立的质量审稿接续入口，明确区分“未审阅的原候选”和“已保存的人审版本”。按钮不取编辑器内存草稿；原候选已有 reviewed 或 rejected 记录时不能再次当成未审候选，rejected 也不提供已审稿来源。

来源描述要求当前 detail 与 status 的 runId、runDigest、candidateDigest、reviewStatus 一致，candidate.digest 与 review.candidateDigest 必须仍指向原候选。来源发生变化、记录正在读取或原保存／启动／审阅命令尚待确认时不能带入。实际审阅是否仍可创建，继续由原 source API 和创建事务判定。

OutlineRunView 本身不返回 tenant／project／author 字段。新地址沿原 SDK 请求的 tenant／业务 project 和当前阅读身份绑定 scope，不猜原作者，不把普通业务 ID 当 native actor ID。捕获的有界只读 reference 保留实际 runDigest、candidateDigest、明确变体和可空 reviewDigest；reviewed 必须有真实已保存审阅摘要。

## 复用原质量启动

App 沿当前 prepareBinding、client、项目和身份接收地址，并切到质量审阅页。接收只保存本窗口导航数据，不自动读取来源、创建运行、请求入队或调用模型。接续面板检查当前引用指针与活动状态，切换记录后旧按钮事件不能选择先前引用。

QualityLaunchWorkspace 将上轮仅剧本的来源提示扩为大纲／剧本联合类型，复用原 screenplay schema 和匹配函数，合规入口仍仅接受剧本。App 导航状态按 quality／compliance 区分来源类型，最后一次明确导航覆盖地址，不覆盖业务原命令。

用户明确接受后才填入 outline／runId／variant，清旧来源、回执和第二周期上下文，回到创建新运行。随后仍需明确读取原 qualityLaunchSource，读回的 runId、变体、expectedRunDigest、expectedCandidateDigest、expectedReviewDigest 均须与原地址一致；冻结时继续保留同一来源约束。手动改来源会明确解除本次固定。

原 screenplay 导航和 preparation／review 摘要约束保留；没有增加 pending 类型，原 21 类固定根命令及跨工作区分离、原体确认／重试／导出／明确移除保持。新地址不能覆盖 frozen／unknown 命令，也不自动转为原运行第二周期。

## 当前边界

本轮业务及 TypeScript／React 纯源码审阅未发现明确可行动问题；不据此宣称页面、来源读取、审稿创建或恢复流程已通过运行验收。

这里接通的是大纲到已有三轮审稿的来源选择。三轮审阅、独立模型与累计预算、Issue／Question、周期归并、人工处置、正式采用和当前消费证明继续由各原入口承担；导航不是这些步骤的完成证明。

原 source API 的 currentness 仍为 not_checked，finalization 为 not_requested；本轮没有新建原生定稿或法律放行证明，没有修改服务端权限、认证或规则配置。

未运行测试、验证、类型检查、lint、构建、检查脚本、Git、SQL、数据库、迁移、浏览器、模型或 CI；未提交推送、未启动服务、未读取真实运行或创建真实审稿。完整阶段 1 与真实编辑器、法务、设计伙伴验收仍未完成。
