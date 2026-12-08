# T1.6 / T1.10 从多集进度接续原运行与交付候选

日期：2026-11-23。状态：源码开发，接续[批次进度阅读](screenplay-production-reader-phase1.md)与[明确创建工作台](screenplay-production-start-workbench-phase1.md)。按用户要求未运行测试、验证或 CI，未启动服务、读取真实运行或执行模型。

## 实际运行才可带入

批次进度表新增“带入原运行”，仅本次实际读取前缀中 runDigest 非空的集次可用。awaiting_start 的保留 runId 与尚未读取的后集都不提供跳转，不把计划身份当作已存在的任务或稿件。

新 `screenplay-production-navigation.ts` 定义浏览器只读 reference：原租户／业务项目／subject、productionId／intentDigest／本次 productionRecordDigest、实际 runId／runDigest／candidateId、native project／episode ID／集次，以及本次已观察到的 preparationDigest（可为 null）。它没有凭据、授权回调、生成输入或付费指令。

reference 从原完整响应的固定 scope 与实际 row 提取、严格捕获并深冻结；当前批次读取指针、client／scope 绑定或活动状态不一致时不带入旧行。新目录读取与错误会同步清原记录指针，不由晚事件使用旧表格导航。

App 沿原 prepareBinding、client、当前身份和项目接收地址，切到正式剧本页；这一步不查询原运行。与原下集约束导航互斥保留最后一次明确地址，不能把两个目标混在一个入口；待处理命令不受地址替换影响。

## 接受地址，再读原运行

地址沿 FormalScriptPane → ScreenplayRecordsPane → ScreenplayGenerationPane 传递；现有单集启动回执与本人运行目录入口保留。用户必须明确“接受这个原运行地址”，才能把 runId 与原约束放入阅读选择；接受不读取、不入队、不恢复任务或调用模型。

新地址抵达时，不自动覆盖当前生成记录或正在处理的交付命令。接受入口沿原阅读、交付、任务及父级业务锁禁用；已接受的同一运行／摘要／批次观察／preparation 条件不会误示未接受，也不重复清旧阅读结果。

之后用户明确读取原生成记录头：

- 原 tenant／业务 project／author 必须与 reference 的实际 subject 相同，不能把普通业务用户 ID 当成 native actor ID。
- 实际 runId／runDigest／candidateId、native project／episode ID／集次必须一致。
- 若批次观察时已经有 preparationDigest，原生成记录中的实际 delivery 必须继续匹配。原观察为 null 时允许后来取得新的真实 delivery，不把观察后正常推进当成错误。
- 任何不匹配都不展示该原头或完整值，不借另一 run、最新候选或不同集次补结果。

来源旧了仍可按原身份阅读历史记录，不把 baseCurrentness:changed 当成重新生成理由。实际任务、预算、模型输出、交付、人审、native adoption 与 handoff 仍由各原入口独立读取，不以导航地址宣称已经完成。

## 实际交付到原候选

原生成记录只有 delivery 非空时，才把实际交付候选带入记录阅读。该路径除 candidateId 外，保留真实 preparationDigest、contextDigest、native project／episode、原 snapshotRevision 与 packageDigest。

候选原头必须继续匹配以上完整条件，才进入原输出／审稿记录与编辑器阅读。candidate／reviewed 变体切换保留原准备来源条件；手动改 candidateId 或从另一实际准备回执选择候选，才明确离开这次交付来源。

没有自动读取候选、预览、审稿、准备采用或接受原生正文。原编辑、预览、冻结、未知恢复、锁和正式采用条件保持；当前已经有待处理命令时不能被新地址替换。新交付准备回执的原单 ID 入口也保留，没有用缺失的旧 header.delivery 制造来源证明。

## 当前正式来源单独读取

正式剧本页另提供“明确读取本集当前正式来源（只读）”：

1. 从原实际业务项目重新读取 WorkbenchState。
2. 要求 native project 与原 reference 相同，再按这份当前 snapshotRevision／writeVersion 和实际 episodeId 读取正式分集。
3. 比较实际返回 schema／分集并固定新的真实源上下文；读取期间地址变化，旧成功或错误不能落入新目标。

这里明确选择当前正式内容，不能把历史原运行的 snapshotRevision 直接当作当前 head。原候选是否仍可审稿、定稿或采用，由原服务继续检查当前性与完整上下文，不因当前来源阅读而改写 frozen body 或绕过旧闸门。

App 对正式阅读的错误回调增加与本次 scope／client／身份相同的条件，防止旧请求 401／403 影响新的工作区；没有改变服务端权限或引入新认证方案。

## 开发边界

本轮业务与 TypeScript／CSS 源码审阅未见剩余明确 P1／P2；这不是实际渲染、原生成记录、采用链或服务接续验收通过的证据。

未新增 pending 类型，原 21 类保留。未运行测试、验证、类型检查、lint、构建、检查脚本、Git、SQL、数据库、迁移、浏览器、模型或 CI，未提交推送，未启动服务或实际查询用户运行。认证安全专项及外部验收后补，阶段 1 继续开发。
