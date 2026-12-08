# T1.6 / T1.10 编剧人工审稿

延续[原编剧记录阅读](screenplay-records-phase1.md)，增加明确整稿编辑、实际问题预览、逐警告理由及原审稿保存；尚无候选时可从[人工候选准备](screenplay-manual-preparation-phase1.md)进入，再显式打开真实候选。此记录描述源码开发；按用户要求未运行测试、验证、类型检查、数据库、浏览器、模型、依赖安装或 CI，未提交推送、未启动服务。认证安全专项、编辑器验收、法务签核及设计伙伴确认继续后补。

## 从完整原稿开始

从明确读取的 candidate 记录发起，显式载入其 output_record 完整值；摘要或首个文本块不能充当可编辑整稿。载入固定原 scope、candidate/preparation/context 摘要与真实 draft，reviewed 变体只作已存历史阅读，不覆盖原审稿记录。

编辑器处理原 `ScreenplayDraftSchema` 的完整 JSON，包括场景、节拍、四类声音台词、首尾钩子、模块、连续性及计划停顿。原语速档和来源 context 来自宿主仓库，客户端不自报一份“已确认来源”或重置语速。稿件仍受原 1 MiB 预算。

## 临时预览与完整问题

显式预览才调用服务端确定性领域函数。原 `inspectScreenplayDraft` 使用真实 preparation.context 检查结构；无结构错误时，原 `createScreenplayCandidate` 重算实际问题、估时、台词本和连续性预览，不调用模型、不写库。

结构错误时 output/timing 为 null，不补零估时或空台词本掩盖缺失。有效结构下仍可存在领域错误，errorCount 大于零就不可保存；每条剩余 warning 必须恰有一个明确、非空、最多 1000 UTF-16 单元的理由，错误不允许带理由放行。

临时预览固定原 candidate/preparation/context、当前整稿摘要、实际输出／问题、基线当前性及已有审稿。`previewDigest` 与 issues/value 分区摘要用于后续按需读取，区别于已存记录摘要。`sourceStatus:ephemeral_preview` 不表示已保存或已采用。

问题目录使用独立完整 `issueId`（Text(3000)），不从最多 512 单元的通用 row.label 猜身份。分页必须读取完整原问题集，核对连续索引、唯一原 ID、原总数和游标终点；零问题也须明确读取空页。理由无默认值，不把目录接收数当作人已读或已审。原 detail、audienceImpact、remedy、collateralImpact 和完整字段继续可读／导出。

完整预览输出和超大问题沿单独预览 value 协议读取，固定原整稿、preview/slice/value 摘要与实际索引，最多 64 MiB；不将未保存预览冒充原 stored output。

## 原命令确认与不可变审稿

冻结前要求实际预览可审、整稿没有错误、目录完整且所有剩余 warning 均有理由。冻结的是整个 draft、原 candidateDigest 和完整 waivers，二次明确确认才发出保存。waivers 保持原数组顺序；原仓库请求身份包含该顺序，重试不能排序或另造操作 ID。

`POST .../editorial/screenplay/reviews` 沿用 `candidate:review` 与内部 `screenplay:review`。直接调用原 `PostgresScreenplayStore.review`：使用真实来源重算，保留全部警告精确理由、不可保留错误、不可变记录、原锁序以及来源要求。保存前不要求一个当前预览或报告头，从而保留原事务在 fresh 之前恢复精确旧回执的能力。

服务端核对实际返回 review 的 scope、候选摘要、作者，以及原顺序 `{candidateDigest,draft,waivers}` 的完整规范 decisionDigest。回执保留实际 actorId/at/review digest/output digest/draft digest、估时和完整原 review 引用，标记 `historical_integrity`。新增原读取分区 `review_record` 仅在 reviewed 变体返回，供随后完整读取已存审稿原记录。

保存只产生原人审版本，不改正式正文、采用候选、解锁台词、消费下集账本、发起模型或交接。可随后通过[原生候选准备入口](screenplay-native-preparation-phase1.md)将真实 reviewed 输出转为完整分集候选，再沿原版本／四账事务明确决定；`nativeAdopted:false`、`timingMeasured:false` 仍描述此审稿回执。

## 未知结果、会话及默认开关

原记录选择器与审稿读／预览／冻结／保存互斥。修改未冻结稿件使旧预览及未冻结理由失效，需明确重新预览。未冻结编辑仅在面板内存中；冻结命令另在 App 保留原项目／身份镜像。

网络、存储或响应绑定异常导致结果未知时，仅重放同一原命令。未知后的明确拒绝不能反推首次未保存；晚响应不能清掉已卸载身份的镜像。身份／项目切换后可导出，不跨身份自动重发。关闭窗口会丢失未导出的内存命令；移除本地记录不撤销可能已保存的审稿。

新增独立 `CAMERY_EDITORIAL_SCREENPLAY_REVIEW_ENABLED=0`，默认关闭；同时要求 editorial 总运行时、真实 writer 和原 review 权限。其余只读记录照常可用。四个新增大命令路由（preview、preview-page、preview-value、reviews）各限 8 MiB，响应仍为 960 KiB；原领域完整候选／审稿 8 MiB 预算也保留，含元信息，超限受控拒绝而非部分保存。

没有新增表、迁移、模型任务或权限体系。分页和大值读取会重复执行来源历史读取及确定性预览，实际容量、性能和交互尚无运行证据；不判完整 T1.6、T1.10、阶段 1 或整体目标完成。
