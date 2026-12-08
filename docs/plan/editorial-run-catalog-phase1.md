# T1.7 / T1.8 / T1.10 合规与质量已有运行目录

2026-11-23：源码开发记录。未执行测试、验证、类型检查、lint、构建、SQL／数据库、浏览器、模型或 CI，未提交推送。认证安全、编辑器验收、法务及设计伙伴确认后补，不判阶段 1、T1.7／T1.8 完整验收通过。

## 已写入的功能

审阅记录页增加当前报告类型的已有运行目录。目录显式读取，每页最多 20 条；选择只带入 runId 和运行摘要，不自动读取报告或推进人审。随后仍需点击原“明确读取报告头”，读取真实状态、来源对照及各阶段覆盖。报告头 runDigest 必须等于选择的目录项；手工改 runId／报告类型则清除这份目录选择，原手工入口保留。

目录行仅代表发现了真实运行身份，不表示生成完成、问题为零、当前来源有效、人审完成、法务放行或成片质量通过。空页与未接入分别显示，不用缺记录推断未知结果。

## 服务与数据边界

- 新只读能力入口 GET `/api/v1/projects/:projectId/editorial/run-catalog-capabilities` 与 POST `.../editorial/run-catalog`；沿原 project:read 和现有会话主体。只有对应真实 reader 与 catalog 均接入才开放该报告类型。
- `PostgresEditorialRunCatalog` 复用原 editorial pool，读取 camery_quality.runs 或 camery_compliance.runs 的 tenant_id／project_id／run_id／digest；表名由严格 kind 白名单确定，查询范围及位置参数化。不读取巨大的 record JSONB，不新增表、迁移、角色或授权。
- 两张 v1 runs 表没有 created_at 列，目录使用真实 runId 的 C 排序 keyset，21 取 20；明确不把 runId 顺序称作创建时间。行数、作用域、严格顺序与 next position 都在服务端绑定。
- 公共游标绑定 tenant／project／kind／user／session；每页仍沿原鉴权，不把游标视作授权。客户端核对返回主体／项目／类型和排序。
- 新契约独立，不给原严格 EditorialCapabilities／Header／Page 添加目录字段。运行时可选 runCatalog，原只读端口装配仍兼容。

## 页面与原命令

目录组件按会话、项目、用户、报告类型独立，active／epoch／AbortController 隔离迟到结果；上一页只沿对应历史游标，已回退后的下一页不会误判旧后续游标为循环。能力读取不持有人工处置业务锁。

选择目录项时仍受原 reading 与三类 reviewLock 控制；原人工理由、周期归并、合规人审固定面板及其 pending 保留。目录没有保存、归并、预审执行、模型、预算、采用或交接动作，原 15 类 pending 不变。

本轮仅源码实现及源码阅读记录；真实数据库、HTTP、浏览器分页、跨窗口拒绝及旧原命令恢复等运行证据，待用户恢复执行验收授权后补齐。
