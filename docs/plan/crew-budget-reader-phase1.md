# T1.10 剧组项目预算与 Agent 费用账本阅读

为阶段 1“每个 Agent 的成本可查”增加真实预算账本的只读入口，独立于原剧组任务／问题列表。本文记录源码开发；按用户要求未运行测试、验证、类型检查、构建、脚本、数据库、浏览器、模型、依赖安装或 CI，未提交推送、未启动服务。认证安全专项、编辑器验收、法务签核和设计伙伴确认继续后补，不判完整 T1.10 或阶段 1 已验收。

## 原始账本与含义

读取原 `camery_agents.budget_projects/budget_allocations/budget_events` 及其实际 `camery_durable.tasks`，不从任务列表数量、模型自述或示例数据计算费用。没有项目预算返回未找到，不填默认配额；合法空项目的零分配来自真实聚合，和未配置／未找到分别展示。

项目 `limits` 为原定义；`held` 累加未结算分配的预留额度；`settled` 累加宿主已经确认的实际 steps/tokens/costMicros；`used=held+settled` 表示账本计占。remaining/debt 按原项目额度分别保留剩余和超额，不因实际确认超出报价而丢弃已经记录的用量。

held 单笔没有 actual，页面明确未知，不把预留金额说成实际消费，也不以零填补。settled 单笔保留真实 actorId、receiptId、reference 与 actual，不将当前阅读用户替换成原确认人。`taskUsage:not_loaded`、`paymentStatus:not_loaded`：本入口不额外读取模型 span 用量或供应方账单／支付状态，宿主确认不等于平台已经支付或发票已经核对。

项目聚合 SUM 和数量使用规范十进制字符串，应用与页面只经 BigInt 计算和格式化。单笔原安全整数也先转 BigInt，微单位费用保留六位小数及原 currency，不经过浮点除法。不同项目或币种不合并成虚假总额。

## 原数据绑定与只读快照

新增 `PostgresBudgetReadStore.readProject`，BEGIN REPEATABLE READ READ ONLY；同一次读取中的原定义、aggregate、事件窗口、过滤计数和本页 allocation/task 使用一个快照。没有项目行锁、分配、settle、事件写入、安装或授权。

复用原预算写路径的 project/allocation codec 和 task fingerprint，不修改原写方法行为。原定义 digest 仍核对；每行绑定真实 tenant/project/task、Agent pin、原微秒 enqueue identity 和 taskFingerprint。settled confirmation 还需与原 settlement_digest 相符。任务 input 仅在内部重算指纹，不公开 input、output、错误正文、租约或驱动配置。

原预算 writer 在同事务修改项目／分配并追加事件。新读取摘要固定项目定义、真实聚合及 max(event_id)/eventCount；每次取页重新读取，摘要不相等则 CONFLICT，前端清除旧窗口并要求明确重读。其他项目的事件序号空洞不当成本项目变化。

Agent ID／state 筛选使用实际 allocation；按 allocationId 的 C 排序 keyset 翻页，计数为完整过滤结果，默认 20、最多 50 行。游标固定当前 tenant/project/user/session、筛选与预算摘要；响应按完整行缩小前缀，不截断单笔确认或 Agent pin。超过单行响应预算会受控失败，不返回伪造小记录。

Durable task 状态是本次取页时的真实记录；预算事件窗口并不冻结任务调度状态。物理 Durable taskId 与协作列表的逻辑 taskId 分别保留，不猜测相互匹配，也不将任务终态称为业务审阅或剧本通过。

## 页面与配置

趋势之外的剧组页并列固定挂载预算面板。只自动读取 capabilities；预算头与分页均由用户明确读取，不轮询、不调用模型、不申请额度或执行结算。旧响应按项目、会话、用户、筛选和读取序号隔离；隐藏时取消读取，预算窗口变更不会拼接旧页。

独立默认关闭配置：

```dotenv
CAMERY_CREW_BUDGET_READER_ENABLED=0
CAMERY_CREW_BUDGET_DATABASE_URL_FILE=/absolute/path/to/budget-database-url
```

启用时使用 `CAMERY_CREW_BUDGET_READER_ENABLED=1`，数据库 URL 也可通过 `CAMERY_CREW_BUDGET_DATABASE_URL` 提供，和 `_FILE` 二选一。数据库需已有原账本和 Durable 表；运行时不迁移、不改权限。独立连接不依赖原 `CAMERY_CREW_ENABLED`、AgentRegistry 或章节内容目录，也不假定预算与协作数据库同址。

API 为 `/api/v1/projects/:projectId/crew/budget` 下 GET capabilities、GET header、POST page。沿用原 `project:read`，tenant/project/user 使用当前会话，page 输入 32 KiB、响应 960 KiB。不增加认证绕过、结算按钮、退款或任务重试端口。

实际数据库配置、角色、负载、浏览器交互及原账本运行兼容性尚未运行确认；此前其他模块的测试或 CI 结果不作为本轮证明。
