# T1.14 趋势审阅创建工作台与完整原命令恢复

2026-11-24 接续：[正式台词带入](trend-formal-line-handoff-phase1.md)已补实际台词引用到原生字段读取的入口，明确接收后保原版本与真实选区，不构造目录页；原命令恢复与保存流程保持，未运行测试、验证或 CI。

2026-11-24 接续：[版本工作台实际候选带入](trend-candidate-handoff-phase1.md)已补只读元数据交接，用户明确接收后重读原 head／detail，再沿本文原字段与准备流程继续；未运行测试、验证或 CI。

日期：2026-11-23。状态：源码开发，接续[公开创建 API](trend-review-start-phase1.md)及[部署接线](../../deploy/trend-review-start.md)。认证和安全专项、编辑器及外部验收后补；按用户要求不运行测试、验证或 CI。

## 真实目录与选区

趋势页新增独立创建工作台，按选择来源、读取选区与配置、准备审阅三步组织。正式稿从实际 Workbench head 读取；候选稿先沿原 SharedCandidate 目录选择托管 candidate，再读其真实来源字段，不要求手填原生对象 ID。目录每页最多 20 项，分页保留原读取的 head 和地址，不从预览文本伪造全文。

新增 `@camery/ir/trend-review-sources`，三项 POST：`sources`、`source-text`、`configurations`。请求沿同一 64 KiB 上限；来源响应最多 128 KiB，含真实 head、完整选区及响应 SHA。SDK 核 scope、来源地址、原生项目、快照／写版本、selector／范围和完整摘要。配置目录只返回真实已保存版本、configHash、时区、采集器数量和日报开关，不读取趋势证据或推断人工决定。

实际文本每次最多 10000 UTF-16 单元，终点留空时只读取当前起点的有界完整字符段。页面显示真实范围及其后是否尚有正文；准备固定本次实际范围，核所选 head、selectionDigest 和 configHash，不能把首段当全文。机制仍须在所选实际文本出现。候选状态只描述本次读取，采用情况需另行读取。

配置列表按 tenant 和 config_version 的 C 排序作 20＋1 keyset 分页。新增独立 `0002-configuration-catalog.sql` 匹配索引；显式安装器保留原 001 字节／checksum，校验已装版本连续前缀后仅安装缺失尾部。没有运行时安装或新增授权，本次未执行 SQL 或迁移。

## 固定、保存与恢复

准备显示真实 preset、模型及两层预算上限，尚不预留或读取实际费用。固定动作只在本地生成一次 taskId 和 availableAt，保存完整原分析、准备与 preset 摘要；另一次明确操作才向原意图 API 保存。保存请求发出前即转 unknown，网络中断等情况保留原体，不分配替代任务。

组件位于 App 固定根，作为第 23 类窗口内待确认命令；原有待确认类别保持。scope／client 改变同步 detach 并隔离迟到回包，A→B→A 也不能恢复旧请求的写入权。切标签保留原命令入口，原身份和项目须明确重新连接。只读确认使用完整原命令，不依赖当前 canStart、当前来源或模型仍可用于新建。

新增 `camery.trend-review-pending/local-v1` 完整 JSON 文件，整文件实际 UTF-8 上限 256 KiB。导出保留原 command、preparation 和 payload SHA；导入使用严格结构、fatal UTF-8 和完整摘要关系，始终恢复为 unknown、detached，不自动发请求。文件没有会话权限或服务器保存证明；本地明确移除不撤销可能已保存的任务。未使用自动本地持久化，关闭窗口前须明确导出。

保存 ACK 只显示原任务身份及真实保存回执。实际运行、报告、费用和人工决定尚未读取；没有根据 taskId 拼造 reportId，也没有把保存或候选读取当成任务完成。后续已补[实际任务进度与报告阅读衔接](trend-review-progress-phase1.md)，另需明确读取；已确认 payload 也可完整导出，以便日后只读恢复。

## 当前边界

上述为源码改动。未运行测试、验证、类型检查、构建、CI、服务、浏览器、模型或迁移，未连接数据库、保存真实意图、提交或推送。源码审阅不构成实际运行证据，完整 T1.14 与阶段 1 尚未完成。
