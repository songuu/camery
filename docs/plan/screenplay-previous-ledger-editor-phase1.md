# T1.5 / T1.6 原前账阅读与候选声明引用

2026-11-23：源码开发记录。按用户要求，未运行测试、验证、类型检查、lint、构建、脚本、SQL／数据库、浏览器或 CI；未提交推送、未启动服务或实际读取接口。认证安全与外部验收后补，不判完整 T1.5、T1.6 或阶段 1 验收通过。

## 冻结原前账

接续[四账候选声明编辑](screenplay-continuity-editor-phase1.md)，新增 POST `/api/v1/projects/:projectId/editorial/screenplay/previous-ledger`，沿既有 project:read／screenplay:read 读取原 preparation.context.previous。复用原 source helper，固定 candidate 变体并核 candidate／preparation／context／report 四摘要，不从客户端接收前账、原生证明或身份。

四个分区 facts／knowledge／characters／threads 直接复用原 ContinuityLedgerSchema 元素契约，返回完整原记录及逐记录摘要，不只给标签或正文片段。原前集 ID／版本／顺序、snapshot ID／版本、adoptedRevision、proofDigest、完整 ledgerDigest、原项目／package 和账本 snapshotRevision 分别保留，不把账本记录的 revision 混成后续采用 revision。

previous:null 保留为没有原前账引用，不能伪造空账或据此认定后续写作就绪；有实际前账但某个筛选无记录时仍返回原前账身份。原 native context 对前集、版本及实际前账的重放关系继续负责，原生准备／采用／后继约束 resolver 未改动。

每页最多 20 项，可按原 ID／正文搜索，knowledge 按原角色／事实 ID 搜索。目录摘要绑定原 context、前账、分区、完整搜索及实际原行；不透明游标绑定 tenant／project／candidate、preparation／report、当前 user／session 与目录摘要。浏览器另核 scope、四摘要、真实前集及 revision 范围、完整逐行 SHA、连续 index／总量及游标循环。

sourceStatus:frozen_predecessor_evidence、authority:historical_constraints_only 明确是原准备时保存的历史约束，不等同于现在最新的前账或写入授权。原基线 current／changed 如实显示，新的预览及正式采用仍须重新核对来源。回包 prefix helper 从 citationBody 更名为 contextReadBody，原来源目录和引文页字段不变；无新 SQL、表、迁移、连接池、写开关或认证流程。

## 明确选择进入候选

读取器在当前候选声明中按需打开，不自动读四个分区或复制内容。scope／客户端／原来源／目标声明 index、ID 或 op 变化重挂；disabled／页签隐藏／父预览或 frozen pending 时取消读取并清页。原前账完整正文与证据 JSON 按需展开，接收数量不被称作人审进度。

- 活动事实 ID 可明确带入 retire_fact／learn／use_fact 的 factId；已退役事实保留阅读，不能通过该按钮成为新的活动引用。
- 未回收伏笔 ID 可明确带入 payoff；已回收记录仍完整可读，不自动重新埋设或改写。
- set_character 可明确深拷贝原完整角色状态，包括实际角色、摘要、造型／位置／持物引用及版本、原顺序。复制仅替换当前候选 value，不复制旧证据来冒充本集证据，声明 ID／op／evidence 保留。
- knowledge 完整只读，原获知方式可核对；本集的新获知仍需另行声明、证据及原 reducer 检查。

所有选择进入原 ScreenplayContinuityEditor.edit 和 ScreenplayDraftEditor.update，继续完整 1 MiB 内存稿、最近 20 步撤回及原 changeEditor 失效预览／问题目录／理由。目标声明改变后旧原文选区按原对象引用失效。原 19 类 pending、未知原命令与原生定稿／采用锁保持，没有新写入口、自动预览、模型调用、覆盖前账或交付下集。

实际搜索、分页、复制、前账变更与原生审稿／采用的运行证据待后补；本轮源码不构成真实四账采用、正确下集依赖或完整阶段验收证明。
