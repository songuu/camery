# T1.8 / T1.10 质量审稿明确创建与原运行恢复

2026-11-23：源码开发记录。未执行测试、验证、类型检查、lint、构建、SQL／数据库、迁移、浏览器、模型或 CI，未提交推送、未启动服务。认证安全、编辑器验收、法务和设计伙伴确认后补，不判完整阶段 1 或三轮实际执行通过。

## 已写入的用户流程

审阅页增加固定根挂载的质量启动区。选择大纲 runId 或剧本 candidateId、原候选或已审变体，明确读取真实仓库的摘要条件。返回不包含完整正文，明确 currentness:not_checked、finalization:not_requested，不把历史条件称作当前写入或原生定稿证明。原候选已有人审时不把它伪装为仍可新消费的候选变体。

用户读取部署审稿规则、三角色模型与预留／限额后，冻结一次 runId、来源条件和 presetDigest；冻结不发请求，随后明确确认才调用原 PostgresQualityStore.start。服务端原事务重新解析真实来源、独立审稿模型、结构闸门与预算条件，保存原 run／初始 cycle；API 不 enqueue、不直接调用模型，不自动阶段完成或周期归并。结构阻塞的真实初始状态保持，不把保存回执称作排队、三轮完成、人审通过或采用。

## 原命令与历史 ACK

- 所有可能提交前将第 16 类完整命令置 unknown；任何错误或不完整回执都保留原 runId／完整正文，不能另换 ID 当作重试。原 15 类 pending 保持。
- 独立 run-record 入口沿原 read/captureQualityProgress 读取真实运行，以原作者、来源条件及原 policy＋三 execution 的 fingerprint 核对完整命令。先找历史 ACK，不用当前 preset、模型配置、来源新鲜度或新启动开关阻塞旧确认。
- start 也先查同原命令；只有真正没有原 run 时才要求当前部署作者、独立写开关和当前 presetDigest，然后调用原 start。不会以新模型配置覆盖已存运行。
- 前端以原 tenant／project／user、runId、presetDigest 与完整命令 SHA 核回执。presetDigest 是服务器对完整 policy＋execution 的配置指纹；公开配置说明不包含秘密，也不冒称浏览器独立重算了未返回的完整配置。
- 固定根组件在 scope/client 变化时先分离 pending 并使旧只读请求失效。返回旧项目也不自动重附着；只有原身份／项目明确恢复才可只读确认或原体重试。旧 POST 的成功与错误均须同 client／scope／原 sent 对象，不能用迟到 401/403 影响新工作区。
- 原命令只在内存中，允许完整 JSON 导出；移除本地记录不撤销可能已保存的服务端 run。没有新增令牌或正文持久化，没有导入文件即自动发送。

确认保存后可把真实 runId／runDigest 带入原审阅记录页；仍需另一次明确接受地址与读取报告头。原人工理由、周期归并、合规人审的 pending／业务锁仍保护旧选择，不为这个导航清除命令。

## 服务与配置源码

四个接口位于 `/api/v1/projects/:projectId/editorial/quality-launch`：GET capabilities、POST source、POST runs、POST run-record。沿原 project:read／candidate:write 策略；runs 要求唯一且等于 runId 的 Idempotency-Key。读取能力时，仅对实际有 project:read 的当前项目返回；其他已授权项目显示未配置，不因缺该单项目部署而把用户踢出工作区。

`CAMERY_QUALITY_LAUNCH_ENABLED` 与 `CAMERY_QUALITY_START_ENABLED` 均默认关闭，沿原 QUALITY 固定项目／显式作者／文件配置。三个审稿 execution 完整且币种一致才提供新启动 preset。规则使用原 createDefaultQualityPolicy，状态保留 unvalidated，不自动签核法律或创作效果。worker 与 API 读取同一质量来源库，但 API 只装配自己的来源 pool，不启动任务池或 worker。

构造 API 不安装 schema、不授予角色、不自动校验运行权限或发模型请求；现有启动主程序中其他旧检查没有改动。新 source 读取的 OutlineError 沿原受控 editorial error 映射，不回显原仓库私有诊断。初始结构阻塞、source stale、独立性不足或预算问题仍由原领域语义处理。

本轮仅源码实现及阅读记录；真实 HTTP、并发创建／丢 ACK／旧体恢复、worker 接续、浏览器跨项目／会话和实际模型结果等执行证据待用户恢复运行验收授权后补齐。
