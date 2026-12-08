# T1.5 / T1.6 已采用四账到下集约束与分集导航

2026-11-24 明细阅读接续：[下集实际前账](continuity-next-ledger-details-phase1.md)从完整 previous 展示原四账、实际采用身份和历史证据；保持原下集窗口及未检查／未启动状态。仅源码开发，未运行测试、验证或 CI。

承接[四账原生工作台](continuity-native-workbench-phase1.md)，增加明确读取“下一集实际继承哪份账本”的窗口，并将真实下集地址带到正式分集阅读／人工写作入口。本轮仅开发及阅读源码；按用户要求不运行测试、验证、类型检查、lint、构建、数据库、迁移、浏览器、模型或 CI，不提交推送。

## 从历史采用到实际当前前账

历史 native proof 本身不表示当前写作来源就绪。新读取先重放所选四账的实际采用证明，再取得当前正式 head，复用 `captureContinuityContext` 的原分集顺序选择真实下一集，不从标题或数字递增猜测 ID。

随后调用配置的原 `PostgresContinuityStore.describeSource`，由真实 `resolveContinuityNativePredecessor` 为该下一集解析前账。必须精确返回所选 ledger changeId、proofDigest、snapshot ID/version 和 v2 原生前账；当前前账已被另一份采用替代时拒绝，不静默换账。native target、source episode、package ID/digest、snapshot revision、完整 context 和 previousDigest 继续核对，跨读取窗口变化要求明确重读。

没有下一分集返回受控 NOT_FOUND；它不应被解释为整个项目已完成。旧账本、原证明缺失、前账过期或来源变化也不补零约束或空账本。

## 完整约束窗口

`next-constraints` 头保留实际 source/next episode、next 原标题和目标时长、native project、捕获的双版本、package/context 摘要、原 adopted predecessor 元信息与三份完整值引用。source、previous 包装 `{previous: 原完整前账}` 和完整 native context 分开显式读取／导出。

原值按完整规范 JSON UTF-8 SHA-256、连续 offset、字节数、candidate／constraintDigest／section 以及当前 scope、用户与会话绑定。单值最多 64 MiB，单块最多 256 KiB，响应最多 960 KiB；新窗口内容或版本变化不能继续拼接旧值。接收计数不代表真人已阅读。

窗口标记 `captured_next_episode_constraints`，仅说明捕获版本下原解析器实际选择了该前账。`screenplayReadiness:not_checked`、`humanHandoffConfirmed:false`、`modelStarted:false` 分别保留：没有替大纲、首集／语速规则、真人交接或模型启动签发通过结论。

## 明确进入真实下集

读取成功后可显式把真实 native project、next episode、捕获 snapshot revision、来源 ledger candidateId 和 constraintDigest 带入正式分集页。App 导航提示按实际 scope／tenant／user／project 隔离，不承载凭据或写授权，也不新增待确认命令族。

跳转只带地址，不自动请求或写入。在正式页明确点击读取时，重新取得 Workbench；native project 和 snapshot 必须与原提示一致，writeVersion 取本次实际读到的值。过期提示要求返回重读，不自动 rebasing。之后通过精准只读 `formal-script/episode` 读取实际 episode 头，选择该真实分集并清旧 scene／正文／账本筛选。

单集接口复用原普通项目映射、project:read 与双版本检查，episode 计数与原目录共用同一原生头投影。原 catalog 的 episodes 集合仍禁止 episodeId 筛选，没有暗改旧分页语义，也不要求为了导航读完全部分集目录。

原人工候选准备、人审、原生决定及其冻结命令保持原体。导航不覆盖 pending、不自动调用模型、准备候选、审稿或采用；进入后仍按既有来源读取和人工写作流程继续，原前账由写作内核在实际调用时重新解析。

## 接口与运行边界

新增 POST `.../continuity-native/next-constraints`、`next-value` 及 `.../formal-script/episode`，全部为 project:read，请求 32 KiB，响应 960 KiB。下集约束读取依赖已配置的 native 总运行时与原 describeSource 端口，独立于两个 native 写开关；能力只表示端口已配置，不代表实际数据库可用。

没有新表、迁移、权限体系、服务启动或模型任务。认证安全、实际下一集联调、容量、浏览器与编辑器／法务／设计伙伴验收继续后补，不判完整 T1.5、T1.6 或阶段 1 完成。
