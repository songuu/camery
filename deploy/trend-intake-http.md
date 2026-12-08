# 趋势采集 HTTP 主进程装配

状态：v2.1 阶段 1 源码接线。未运行测试、验证、类型检查、构建、CI、API、数据库或请求，未提交推送；认证安全专项和运行验收按用户安排后补。

## 显式启用

原 API `main.ts` 已接入可选 intake runtime。启用后向原 `createApplication` 传 `trendIntake`，由既有模块注册 `POST /api/v1/intake/signals`，沿用该单一路由的 8 MiB 输入上限、完整逐条回执和原受控错误映射。没有单独 HTTP 进程、额外监听端口或 HTTP MCP transport。

| 环境项 | 内容 |
|---|---|
| `CAMERY_TENANT_ID` | 与原 API 相同的明确租户 |
| `CAMERY_INTAKE_HTTP_ENABLED` | 默认 0，明确设为 1 才读取部署文件并装配 |
| `CAMERY_INTAKE_HTTP_SUBJECT_ID` | 被绑定的既有会话 userId，不是 sessionId、native authorId 或 token |
| `CAMERY_INTAKE_HTTP_COLLECTOR_FILE` | 可信部署提供的 collectorId／allowedPlatforms JSON 普通文件，最多 32 KiB |
| `CAMERY_INTAKE_HTTP_DATABASE_URL_FILE` | 已安装原 intake／trends 存储的 PostgreSQL 秘密文件 |

profile 与本地 MCP／文件宿主共用原严格语法，参考[模板](../docs/integrations/trend-intake/collector-profile.example.json)。三个入口各有独立配置名，不回退到其他入口或 API 数据库 URL；同前缀明文 `DATABASE_URL` 不接受。关闭时残留 subject／文件配置会报错，不读取文件或创建 intake 池。

读取配置在首个 await 前固定相关环境值。runtime 再固定 tenant／subject／collector 与数据库 URL，平台列表冻结；profile 变化需重启装配，不宣称在线配置撤销或热更新已经实现。tenant 不同于 API 时拒绝装配。

## 既有会话与原应用

路由继续使用原 `RequireAccess('authenticated')` 及 AccessGuard，不改变原登录、会话校验或策略。控制器提供的 principal 经原 parseIdentity 解析，再与配置 tenant／subject 精确绑定；请求正文不能选择 subject、tenant 或 allowedPlatforms。其他已登录用户不会自动成为该采集器。

当前复用既有有效会话载体，**未实现专用采集器 token 的发行、存储、撤销、限流或安全专项验收**。部署配置指定某个现有用户不等于创建该用户或生成凭据。resolver 失败沿原适配器的受控上下文错误处理，不回显用户或秘密。请求缺失／失效会话仍先由原 guard 处理。

`TrendIntakeApplication` 和 `PostgresIntakeRepository` 保持原 schema、collectorId 核对、平台范围、批次哈希、部分拒收、dryRun 与幂等重放。正式提交结果未知时仍保留原 tenant／collector／键和内容；此装配不生成替代批次键、不自动重投、不获取来源 URL、不安装表或授予数据库角色。

## 启动失败与关闭

main 的可选配置、tenant 核对、options 接线和资源清理均包含 intake host。正常关闭先等待原 API close，再释放 intake runtime；启动其他模块失败也会清理已创建的 intake host。

runtime 停止后拒绝尚未开始的新提交，等待已经进入原应用的全部真实 Promise，再关闭独立连接池。重复 close 共用同一次关闭结果；不把关闭当作事务取消，也不据错误推断没有提交。日志只写受控状态，不打印连接 URL、profile 正文或观测原文。

本轮没有实际启用配置、读取真实秘密、建立连接、启动 API 或发出 dryRun／正式请求。需要后续真实部署与原 HTTP／MCP／文件同批联调，不能以主进程接线源码认定 T1.13 或阶段 1 已验收。
