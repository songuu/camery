# T1.10 / T1.14 剧组页中的本人趋势待决问题

日期：2026-11-23。状态：源码开发，接续[原回答工作台](trend-review-answer-workbench-phase1.md)。认证安全、编辑器与外部验收后补；未运行测试、验证或 CI。

## 集中发现真实原问题

剧组页新增本人趋势问题入口。沿当前 tenant／project／subject 的真实公开登记，逐项恢复原不可变记录与回执，再读取原 task、host-plan、agent.bind、决策及 gate。只有实际 task 与唯一原问题门均读为 waiting，才提供完整原提示、原选项和 AnswerPreparation；不把注册成功、模型自报或后台未知当成待决问题。

读取与新增任务、回答开关分开，只需原 project:read；没有当前作者、当前模型或当前来源可新建的前置要求。没有真实登记目录或 journal 接线时，能力明确关闭。旧内部登记没有公开 launch，明确统计为 legacy，继续原归档／交付文件路径；既有协作收件箱的数据和编号保持，未伪造 logical task assignment。

## 有界续页与未知项

每次最多访问一页 20 个本人登记，遇到首个真实等待问题即返回，完整显示 1 个问题。游标从最后实际访问的 taskId 继续；即使在页中间提前找到，也不跳过该目录页剩余登记。无匹配但有后续登记时，页面可继续查看，不在后台无界寻找。

visited、legacy、本次未找到 task 日志、没有匹配等待问题、读取不可用和 matched 互斥计数；读取失败列为 UNAVAILABLE，不计为无待办。totalPending 固定 not_loaded，空页或到目录末尾均不表示全部任务已清空。状态可在分页之间改变，登记／task／steps 是 separate_reads，明确刷新才从第一页重新发现。

不可用项仅返回原本人目录已知的 taskId 和登记摘要，没有数据库诊断、未核对问题或其他人的正文。单项异常不会吞掉后续已登记任务；目录本身不可读时明确失败，不回退为演示任务。

## 契约与界面衔接

新增 `@camery/ir/trend-review-inbox`、GET question-inbox-capabilities 和 POST question-inbox，位于原 trend-review-start 下。请求限 64 KiB，完整页限 256 KiB，扫描计数、scope、实际 waiting task 与 AnswerPreparation 关系受同一契约约束。SDK 核完整页、原 start command、原回执和 Question SHA。

原登记 catalog 的读取与顺序检查提取共用私有函数；旧 public-catalog 的字段、C 排序及游标 namespace 保持，新 inbox 有独立 scope/session namespace。没有新增 SQL、连接池、迁移或授权。

剧组页明确读取、续页和带入回答；scope/client/identity 改变重建阅读会话，原页指针、epoch、abort 和 StrictMode 清理隔离迟到结果。带入共用 App owner/client 围栏，进入第 24 类回答工作台后仍须明确载入、选择、固定和提交；已有未知 pending 时新问题只成为 offer，不能覆盖原命令。该收件箱没有 signal、模型或预算写入。

同身份的真实答案确认会取消在途收件箱读取。已有确认的问题保留原页数据与续页位置，标注原等待快照已有后续答案，移除可再次带入的入口；即使迟读仍返回这个旧等待记录，也可以继续查看其他登记。它不修改服务器返回的原 item／计数，不宣称任务此刻已完成或预算已结算。

## 当前边界

上述为源码路径，未实际读取本人待办、提交答案或恢复任务。未运行测试、验证、类型检查、构建、CI、SQL、数据库、浏览器、服务、渲染或模型，未提交推送。真实统一收件流程、人机恢复及完整阶段 1 尚待运行和外部验收。
