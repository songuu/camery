# T1.6 / T1.10 从原剧本记录接续质量与合规审阅

2026-11-23 追加[稿件关联已有运行发现](editorial-source-runs-phase1.md)：沿真实原来源选择器逐页读取关联运行，未知项保留，不将来源带入等同于需要再创建一次审阅。

2026-11-23 追加[制片进度直接接续入口](screenplay-production-editorial-phase1.md)：从实际已人审行读取并核对 reviewed 原头后，复用本文的来源 offer，不替代原来源读取和创建确认。

日期：2026-11-23。状态：源码开发，接续[多集进度到原运行与候选](screenplay-production-run-navigation-phase1.md)。按用户要求未运行测试、验证或 CI，认证安全专项及外部验收后补。

## 从已读取记录带入

ScreenplayRecordsPane 在实际原记录头仍为当前读取指针、页面活动且无阅读或业务锁时，提供“带入质量审稿来源”和“带入合规预审来源”。地址从真实 header 捕获并冻结，包含 tenant／业务 project／当前阅读 subject、candidateId、原 candidate／reviewed 变体、preparation／review／context／report 摘要、native project／episode、原 snapshotRevision 和 packageDigest。业务用户 ID 不替代 native actor ID。

candidate 已有 review 时不静默改为 reviewed，必须明确切换版本并重读。reviewed 缺少真实审阅摘要时也不能带入。新 helper 沿原记录头 983040 字节边界读取，只携带有界的来源地址，不复制正文或把历史来源当成当前 head。

地址沿 FormalScriptPane 到 App，仍按当前 scope／client／项目／身份接收，再切到审阅页。没有自动查询来源、创建运行、任务入队、调用模型或修改原人审记录。

## 明确接受，再读来源

质量及合规启动工作台分别展示对应地址；新地址不覆盖当前来源表或待处理命令。用户明确接受后才填写 candidateId 与原变体、清旧来源及回执，再沿各自已有 source API 明确读取。

读取结果须与接受时的候选、变体、expectedPreparationDigest 和 expectedReviewDigest 相同，才展示并允许继续冻结；冻结时继续保留这一约束。原准备摘要覆盖固定写作上下文，原 source API 并不重新提供 native ID，不能声称新增原生采用或定稿证明。手动修改来源明确解除这次固定，仍由原服务判定真实来源。

质量入口接受新原稿时回到“创建新运行”并清旧第二周期上下文，防止沿旧 run 意外修订；原第二周期入口仍可明确选择，继续使用原运行的规则、预算与最多两周期约束。合规仍为 advisory 预审，配置的 unverified_configuration 状态不变。

## 原命令与工作区生命周期

两类工作台继续固定在 App 根部，没有增加 pending 类型，原 21 类保留。有 frozen／unknown 原命令时不能接受或替换来源；原体确认、重试、导出、分离恢复与明确移除继续走原入口。

两类工作台的来源、配置、表单与回执新增本窗口递增 scope serial；实际 client 或 scope 变更都会使旧读取失效，并先分离原 pending。切走再切回也不能因旧 scope 字符串相同恢复旧来源。新入口及原读／冻结／发送路径拒绝旧渲染的 scope／client，迟到成功和错误沿原请求票据判定。

App 对两类启动入口的错误回调沿当前 prepareBinding、client、项目和身份收口，旧请求错误不能作用于新的工作区。没有修改服务端认证、权限或业务闸门。

## 当前边界

本轮业务与 TypeScript／React／CSS 纯源码审阅未发现明确可行动问题；这不代表实际渲染、来源读取或审阅创建已通过运行验收。

这是从真实稿件到现有审阅启动入口的开发接线，不是质量三轮、合规分类、人审、原生采用、四账交接或多集流水线完成证明。制片进度里的 qualityReview／complianceReview 仍按原实现保留 not_loaded，不据导航宣称审阅完成。

未运行测试、验证、类型检查、lint、构建、检查脚本、Git、SQL、数据库、迁移、浏览器、模型或 CI；未提交推送、未启动服务、未读取真实运行或创建审阅任务。阶段 1 仍继续开发。
