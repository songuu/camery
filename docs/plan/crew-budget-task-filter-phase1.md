# T1.10 · 真实预算物理任务筛选与下钻

2026-11-24 接续 v2.1 阶段 1。本轮仅源码开发；依用户要求不运行测试、验证或 CI，认证和安全专项后补。

## 物理任务与逻辑任务分开

现有预算 allocation 来自真实 Durable 物理任务，原 CrewTask 是逻辑剧组任务，当前没有可消费的精确映射。本轮不按名字或相同字符串连接两个命名空间；新增预算原目录内的物理 taskId 精确筛选，并从已完整读取的实际 allocation 带入任务或实际 Agent pin.id 范围。

目录新增可选 taskId，与原 state／agentId 筛选组合使用。任务带入清 Agent／状态筛选，读取该原物理任务的全部状态；Agent 带入清任务／状态筛选，仅按原 pin.id，允许同 ID 的真实不同版本，完整 pin 仍按单笔保留。带入只切筛选并取消旧只读请求，仍须用户明确读取，不自动读取、更不投递任务。

已读行必须仍属于原 loadedPage，原头对象与 budgetDigest 窗口一致，才可带入；手改筛选清旧页和带入说明。可以清除带入筛选回到原全范围，但仍固定原预算头。scope／epoch／AbortController 生命周期沿原预算阅读会话。

## 只读后端

公共 CrewBudgetPageQuery、SDK、应用和 BudgetReadStore 增加可选 taskId。PostgreSQL total 与 item 查询共用同一 tenant／project／state／agent／task 参数，物理 task 精确等值过滤；原 C 排序 allocationId 游标仍生效，新增第五参数后游标／limit 分别为 $6／$7。

原只读 REPEATABLE READ 事务、全项目 aggregates／snapshot、taskFingerprint 和 settlement digest 读取保持，无 DDL、索引、迁移或账号权限变更。应用游标仅在提供 taskId 时附加该维度；省略 taskId 的原绑定字段和值不变，不把新 null 键强加给旧游标。

SDK 逐行核实际 allocation.taskId，应用也核原返回行，避免不符合实际任务筛选的结果被接收。分页 total 与原全项目／状态计数比较时，任务／Agent 子范围只允许小于等于原全范围，不要求子范围等于全项目。

## 金额含义

原预算头仍是同一事件窗口中的全项目 limits／held／settled／used／remaining／debt，目录筛选不把它改成任务或 Agent 小计。完整单笔保原预留与宿主实际确认；held 未确认值仍未知，不补 0，settled 不改称已付账单。物理任务状态仍是各页读取时的实际观察，预算事件快照不冻结其后续状态。

没有新增确认、结算、重试、模型、文件、后台任务或 pending 类别；原角色授权及未知结果规则保持。

## 执行状态

未运行测试、验证、类型检查、构建、CI、浏览器、服务、数据库、SQL／EXPLAIN 或模型；未实际读取账本、筛选、提交或推送。运行表现、编辑器验收、法务签核及设计伙伴确认仍后补，不据此判阶段 1 完成。
