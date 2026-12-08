# T2.2 ComfyUI 物理连接适配器

2026-11-25，接续[执行内核](anchor-casting-execution-phase2.md)和[共享许可](anchor-casting-permits-phase2.md)。新增具体 `NodeHttpTransport` resolver 源码；未创建真实配置、探测连接或发送模型请求。

## 显式安装配置

[casting-connections.ts](../../packages/server/src/anchors/casting-connections.ts)提供 `createAnchorCastingConnections({deployment,connections})`。deployment 复用已有完整模式／工作流安装文件结构；connections 为独立、仅宿主可提供的 `camery.anchor-casting-connections/v1` 对象，整体最多 1 MiB、64 个连接。当前没有文件读取／环境／CLI 接线，也不接受认证配置；认证相关继续后补。

每个连接明确指定逻辑 connectionId、稳定 instanceId、baseUrl、允许的业务项目与 connector profile、生成并发上限，以及 HTTP 时限、同时请求上限、请求／响应字节限制和私网／明文策略。没有通配项目、默认端点、默认网络策略或自动重试。URL 不接受凭据、查询或 fragment，构造只规范化与捕获声明，不执行 DNS、文件、秘密或 HTTP 操作。

使用既有受控 `NodeHttpTransport`；真正调用时继续遵循已有目标路径、作用域、DNS 固定、HTTP／字节／时限及结果不确定性行为。此处没有移除或绕过既有传输边界，也没有新增认证机制或安全专项。

## 稳定容量身份与完整重放绑定

`physicalConnectionDigest` 由租户、comfyui 协议和显式 instanceId 派生，形成跨项目／模式的稳定容量 namespace；不随模式或 HTTP 策略变化。安装配置拒绝同一实例或规范化端点注册两个逻辑连接。不同 URL 是否实际指向同一 ComfyUI 实例，仍依赖宿主正确声明同一 instanceId；没有网络探测可证明这一点。

新增可选 `connectionConfigurationDigest`，由规范化端点、完整项目／profile 绑定及 HTTP／并发策略计算。新 resolver 总是写入该字段；旧记录省略时摘要口径保持不变，但与新 resolver 绑定不一致的旧任务会拒绝自动重放，不能默默补值。执行内核比较完整 binding，端点或策略变化后不能继续解释旧 promptId。

## 原模式解析与传输视图

resolve 核实际不可变记录、原 reference 的业务／原生归属和 record／preparation 摘要，随后要求项目与 connector 绑定、完整原 profile 摘要和确切 ModePin 都仍可由该 resolver 的安装快照解析。安装更新后如缺原版本，失败关闭；宿主需保留或恢复对应快照，不能取新模式解释旧任务。

有效生成并发为安装连接上限与有证据的原模式上限的较小值。一个连接实例复用同一底层 HTTP 计数器；每次 resolve 返回仅允许原 tenant／connection／modeDigest 的传输视图。真实生成槽位仍由 PostgreSQL 共享许可约束，HTTP maxInFlight 不冒充远端生成容量。

尚待补参考图 multipart 上传及远端字节核对、媒体 probe／归档／读回、专用进程与配置读取、UI 启动和进度。未将此 resolver 自动挂入 API main，也未启动 worker 或尝试 ComfyUI 连接。

本批仅源码开发与只读源码审阅，未执行测试、验证、类型检查、lint、构建、CI、SQL、服务、网络或模型请求，未提交推送。实际连通性、出图、重启恢复和并发行为均未知。
