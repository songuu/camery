# T2.2 PostgreSQL 共享 provider 许可

2026-11-25，接续[执行内核](anchor-casting-execution-phase2.md)。新增 `PostgresCastingPermits` 与显式迁移 003 的源码；尚未执行迁移、创建实例或接入运行中的 worker。

## 容量与原身份

[casting-permits.ts](../../packages/server/src/anchors/casting-permits.ts)实现 acquire／assertActive／release。每次变更先锁确切 task，再锁租户内逻辑连接 namespace；跨项目、模式与 worker 的 held 数量和最小声明容量都在该连接锁内计算。满额等待发生在事务外并响应 abort，不持有 SQL 锁睡眠。

首次许可核实际原 launch、准备投影及摘要、候选索引和已完成的 connection checkpoint。许可 ID 固定 task／candidate／binding，同一候选重放返回原记录，已释放许可不可复活。assertActive 另核当前 task lease 和原准备／候选索引。不会因进程退出、时限或远端未知状态自动释放。

namespace 固定逻辑连接与声明的 physical digest；同租户不能用第二个逻辑别名登记同一 physical digest。SQL 三列外键约束 permit 使用 namespace 中的同一物理标识。这只约束宿主提供的身份声明，不证明实际端点、凭据或连接健康；真实 resolver 仍须提供稳定且完整的物理身份。

## 释放证据与未提交清理

正常释放只接受实际已完成 external journal 的输出：原 submit 的 not_submitted，或原 monitor 的真实终态。终态另核已完成原 submit 的 promptId、requestDigest、callKey 与 step idempotency key。原 release 和证据摘要持久化，同证据重放返回原回执，不同证据冲突。

显式 host-only `releaseNeverSubmitted` 处理取得许可后、尚未打开任何 external 步骤就退出的窗口：任务必须 failed／cancelled、owner 与 lease 已清空、fence 精确匹配，且整个 task 没有 submit checkpoint 或任何 external checkpoint。清理也持有原 task 锁，防旧 lease 随后开启提交。返回独立 `no_submit_step` 回执，不伪造 provider 未提交证明，不结算或退还预算。已有任何 external 的任务不走该入口。

## 迁移与剩余工作

[0003-casting-provider-permits.sql](../../packages/server/src/anchors/migrations/0003-casting-provider-permits.sql)新增 namespace 与 permit 表、唯一键、业务／任务外键及 held 部分索引。released 状态要求四项释放／证据字段非 NULL 且符合对象、体积及摘要约束。显式迁移函数按既有顺序加入 003，保留 001／002 checksum 前缀，不在运行构造器中自动 DDL。

实际 worker runtime 接线、物理 resolver、参考图上传和远端字节核对、媒体 probe／存储／读回、UI 启动与进度仍待开发。此适配器不访问 ComfyUI，也不补造模型结果。

本批仅源码开发与只读源码审阅；未执行测试、验证、类型检查、lint、构建、CI、SQL／迁移、服务、worker、网络或模型请求，未提交推送。锁竞争、并发容量、断线和实际恢复行为均未运行验收；认证与安全专项继续后补。
