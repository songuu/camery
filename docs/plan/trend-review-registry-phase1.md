# T1.14 趋势审阅持久登记与动态发现

日期：2026-11-23。状态：源码开发，接续[独立趋势审阅进程](../../deploy/trend-review.md)。按用户要求未运行测试、验证或 CI，认证安全专项和外部验收后补。

## 不可变原计划

`review-task-registry.ts` 提供内部可信 PostgresTrendReviewTaskRegistry。完整记录为 version 1、tenant／project／subject、原 entry 和 entryDigest，全部 UTF-8 JSON 上限 256 KiB，摘要包含所有上下文字段。原 entry 继续使用同一 HostEntrySchema，保留 taskId、完整 command、原 availableAt、maxAttempts、对象集合、预算和计划；登记不是实际来源、人审、模型或采用证明。

表 review_tasks 以 tenant／taskId 为主键，与既有 Durable 身份一致，防止同一租户跨项目另注册同一个 taskId。put 使用原完整摘要：同键同体返回原记录，不同体 CONFIG_CONFLICT。写入回应未知可重放同键，不分配新编号或改时间。运行时没有 update／delete 端口。

owner 读取在 SQL 中同时过滤 tenant／project／subject／taskId，再解析原正文，避免其他所有者的坏记录影响该读取。目录也先限定该 scope，再重核每行列值、完整正文和 SHA；每页最多 20 项，取第 21 项判断续页。按 COLLATE C keyset 排序，消费者用实际 UTF-8 字节序核顺序，支持合法的非 ASCII 原任务名。

## 有界目录消费

`review-registry-host.ts` 的 createTrendReviewRegistryHost 读取实际目录项后，再按同一 owner 读取完整原记录并核目录 entryDigest。缺失、错绑或摘要不同报错，不把它当作可重建的新付费任务。

每轮最多处理配置的项数，逐页覆盖全部已保存任务；总目录不受文件 100 项上限限制。frozen page.items 复制后消费，不原地修改冻结数组；只缓存最近 20 个原任务 runtime，防止目录增长带来无界内存。每个 runtime 复用既有单任务宿主和真实工作流，原 enqueue 时间、付费 journal、未知对账、预算 hold、blocked 及停止收尾语义保持。

可信文件仅作可选 seed。每轮最多登记一个 seed，保存回应未知继续同键恢复。CONFIG_CONFLICT／INVALID_INPUT 明确记录并跳过该 seed，不阻已有目录；存储故障保留后续原体重试。固定清单中的 100 项限制仍适用于 bootstrap 文件，不用于限制数据库任务总数。

完整历史交付独立使用 deliveryFor，只读实际 task／allocation journal／archive，再核 owner、scope 和完整原 command SHA；不会先调用当前 source／model 的执行 gate。模型币种或候选 reader 调整后，已完成原交付仍能经原只读路径读取。执行路径继续要求当前配置支持实际来源与币种，缺少时不调用 runTask、不消耗原任务重试次数或创建替代运行。

## 进程接线与安装

独立入口新增 `CAMERY_TRENDS_REVIEW_REGISTRY_ENABLED=1`，默认 0 保留原固定清单路径。开启后用已有趋势连接访问 registry，固定 owner 仍来自 manifest；每个发现的原记录构造单项实际运行时和模型计划绑定。可提前明确配置共享候选 origin；未配置的来源保持不可执行，不回退到演示稿。没有新增 API、登录、角色管理或自动安装。

新显式 source 安装函数 migrateTrendReviewTasks 使用独立 review_task_migrations checksum journal，要求原 review_reports 已安装；唯一键、owner 目录索引、容量和 PUBLIC 撤权写在独立 migration 中。API／worker 不调用安装函数，未分配角色或授予新能力；实际连接的权限与部署仍待后补。

本轮未执行 SQL、迁移或进程；原 manifest 开关、连接项及停机说明见[部署说明](../../deploy/trend-review.md)。后续已补[公开来源准备／原命令创建应用与 SDK](trend-review-start-phase1.md)及[API 部署接线](../../deploy/trend-review-start.md)，通过实际来源生成可信计划，未把内部 put 开放给客户端；创建与恢复页面仍继续后续。

## 证据边界

仅完成源码开发与阅读。未运行测试、验证、类型检查、lint、构建、脚本、Git、SQL、数据库、迁移、浏览器、服务、模型或 CI，未登记或发现真实任务，未提交推送。并发恢复、实际目录、历史交付和完整阶段 1 仍待执行验收。
