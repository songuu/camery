# T1.13 · 本地 stdio MCP 采集宿主

2026-11-24，接续 v2.1 阶段 1。本轮仅源码开发；依用户指示未运行测试、验证、类型检查、构建、CI、服务、数据库或采集请求，未提交推送。认证与安全专项后补。

## 实际入口与原应用

新增 `packages/server/src/trend-intake-mcp-main.ts`，通过原 `TrendIntakeApplication`／`PostgresIntakeRepository` 接入已有存储。原 `registerTrendIntakeMcp` 安装到进程内真实注册表，公开 `camery.submit_trend_signals`；业务批次、平台范围、逐条部分接收、dryRun、请求内容哈希及幂等重放继续由原应用处理。

进程入口、源码／构建产物启动脚本和 esbuild entry 已写入，尚未构建或启动。此入口使用本地 stdio，不创建 HTTP 监听器，不安装表、授予权限、生成凭据或调用来源 URL。原 HTTP 模块仍须另行提供实际 application／resolver 并显式挂载。

## 协议范围

当前实现目标为 MCP `2025-06-18`，使用 UTF-8 JSON-RPC 单行消息，stdout 只写协议消息，受控诊断走 stderr。采用该版本的 [stdio 传输规范](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports)。

处理 `initialize`、`notifications/initialized`、`ping`、`tools/list` 和 `tools/call`；只声明 tools 能力。客户端请求其他协议版本时，返回本宿主支持的 `2025-06-18`，客户端决定是否继续；正常工具调用等待初始化通知。遵循 [初始化与版本协商](https://modelcontextprotocol.io/specification/2025-06-18/basic/lifecycle)。

仅有一页工具目录，无分页 cursor。未知方法、未知工具、无效协议参数返回受控 JSON-RPC 错误；原业务失败仍由原 MCP 包装返回 `isError`。成功完整保留原逐条回执的文本及 structuredContent，参考 [工具结果与错误](https://modelcontextprotocol.io/specification/2025-06-18/server/tools)。未声明资源、提示词、服务端请求或工具变更通知能力。

单连接请求 ID 为安全整数或最长 128 字符的字符串；最多记录 65,536 个请求 ID，达到上限需重新连接，不淘汰旧 ID 后允许重复执行。协议错误无法识别 ID 时使用 null；合法通知不返回响应，带写方法名的通知也不会执行提交。

## 有界分帧、背压与退出

原工具参数仍受应用的 8 MiB 上限；传输帧另外留 32 KiB JSON-RPC 外壳空间。增量累积到有界缓冲区，接受 LF／CRLF，严格 UTF-8 解码；超长帧或 EOF 残帧关闭会话，不执行残缺内容。JSON 解析失败返回 Parse error。不支持请求数组批处理。

逐帧串行等待原应用和输出回调，再读取下一个请求；不堆积待提交批次。输出保留完整回执，不截断、不替换为成功摘要。实际性能、客户端兼容性和运行行为尚未验证。

EOF 或退出信号停止新读取，等待已经开始的原提交及其输出尝试，然后释放连接池。数据库写入不支持取消，取消通知不会回滚已开始的批次；该边界符合 [取消通知对不可取消请求的处理](https://modelcontextprotocol.io/specification/2025-06-18/basic/utilities/cancellation)。断线或输出失败可能发生在提交完成之后，调用方必须保留原批次键和原内容，之后按原应用重放恢复；不能将无 ACK 当作未写入，也不能换键重投。

## 显式部署文件

默认 `CAMERY_INTAKE_MCP_ENABLED=0`，不读取采集器／数据库文件或创建连接池。设置为 1 时必须提供：

| 配置 | 内容 |
|---|---|
| `CAMERY_TENANT_ID` | 明确的原租户 ID |
| `CAMERY_INTAKE_MCP_COLLECTOR_FILE` | 可信部署提供的采集器 JSON 普通文件，最多 32 KiB |
| `CAMERY_INTAKE_MCP_DATABASE_URL_FILE` | 已安装原 intake／trends 存储的 PostgreSQL 连接秘密文件，复用现有有界秘密读取器 |

采集器文件严格包含 `collectorId` 和 `allowedPlatforms`，见[模板](../integrations/trend-intake/collector-profile.example.json)。tenant 固定取部署环境，不允许工具参数或 profile 另选 tenant。profile 在启动时读取并冻结；变更平台范围需要停止并重启进程，尚未实现在线撤销／热更新。

该 stdio 实例供拥有本地启动配置的可信调用方使用，不从工具参数取得平台权限。**这不是专用采集器令牌认证，也不代表凭据撤销、跨租户隔离或安全专项已验收。**原应用的范围核对继续保留。关闭状态混入其他本宿主配置、明文 URL 环境变量或缺失文件均报配置错误，没有 API 默认配置回落。

[stdio 客户端配置模板](../integrations/trend-intake/mcp.stdio.config.example.json) 必须替换构建文件、tenant、profile 和秘密文件路径，Node 路径按客户端实际环境配置。`mcpServers` 是常见客户端配置形态，不属于 MCP 线协议；须按目标客户端适配。客户端直接运行构建产物 `node …/dist/trend-intake-mcp.mjs`，避免包管理器启动日志混入 stdout。本轮没有执行示例。

仍需真实部署配置、原存储安装、客户端接入、认证安全及 HTTP/MCP/文件同批一致性验收；阶段 1 保持未完成。
