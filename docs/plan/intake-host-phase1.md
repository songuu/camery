# T1.13 · HTTP 可选模块与 MCP 宿主注册

2026-11-24 接续：[HTTP 主进程部署接线](../../deploy/trend-intake-http.md)已补独立默认关闭配置、指定既有会话 subject 到 collector 的 resolver、真实原应用与关闭生命周期；未实际启用或运行。下文主进程待办保留为早期开发记录，专用采集器认证安全与运行验收后补。

2026-11-24 接续：已补[实际本地 stdio 宿主源码](intake-mcp-stdio-phase1.md)，复用下述原注册端口。本文后续的 transport 待办是该次开发时的历史边界；实际启用、凭据和运行验收仍待补。

2026-11-24 接续 v2.1 阶段 1。本轮仅源码开发；依用户要求不运行测试、验证或 CI，认证与安全专项后补。

## 一份宿主边界，继续消费原应用

新增 createTrendIntakeHost，要求显式 tenantId、原 application.submit 和 resolveContext。四种原适配仍共同调用 TrendIntakeApplication，不新增接收事务、业务去重、幂等、dryRun 或平台规则实现。

原 CollectorContext 的严格 schema 从应用原样移到共享 contracts；resolver 每请求重新解析，结果受宿主 tenant 限制并冻结。上下文来自调用方传入的可信宿主信息，不从 batch 正文、工具参数或默认用户推断 collector 与平台范围。

宿主提交端共用原 envelope／receipt 协议，核返回 tenant、collector、idempotencyKey、dryRun 与条数，错误只暴露受控 code。新增包装不重新生成业务 ID 或改写原 batch，完整字段与逐条位置继续由原应用和存储负责。

## 可选 HTTP 模块

createApplication 的显式 trendIntake 选项会导入真实 Nest 模块并注册 POST /api/v1/intake/signals，成功 HTTP 200。仅该路由使用原 8 MiB 输入上限，其他路由限制保持；六类原 IntakeError 接入既有安全错误映射。

路由复用原 RequireAccess('authenticated')，再核宿主 tenant，并向 resolver 提供 `{transport: http, principal}`，不把请求正文或请求头凭据作为 resolver 输入。业务采集器绑定和 allowedPlatforms 仍由 resolver 与原应用决定。该入口当前使用现有登录会话载体，**没有实现专用采集器令牌认证**，不把任意 bearer 字符串当采集器。

主进程没有默认 application／resolver 或新增启用环境变量，因此默认不注册该路由。只有显式装配宿主后才存在入口；没有调用 listen、建立新连接池、安装表或启动采集。部署方后续提供的形态为：

```ts
const app = await createApplication({
  ...accessOptions,
  trendIntake: {
    tenantId: accessOptions.tenantId,
    application,
    resolveContext,
  },
});
```

上例中的 application、resolveContext 与 accessOptions 必须由真实部署提供；本记录没有执行此示例，也没有提供默认身份。

## MCP 注册函数与生命周期

registerTrendIntakeMcp 会实际调用注入 registry 的 registerTool，安装原 camery.submit_trend_signals 定义及处理函数，返回 remove 句柄。成功返回原逐条回执的 text 和 structuredContent；失败只返回 isError 与受控 code，不包含输入、凭据、私有错误详情或堆栈。

resolver 得到 `{transport: mcp, invocation}`，invocation 来自可信 MCP 宿主，不来自工具 arguments。registry 是本项目定义的宿主注册端口；它不绑定特定 SDK，也不声称能直接接任意 SDK 实例。调用方仍须提供真实 registry 适配、认证与 MCP transport，函数自身不创建网络服务器或伪造已接通状态。

remove 先停止新调用和仍在解析上下文而尚未提交的请求，再注销原工具；注销失败可以重试。已经进入原应用的事务不被错误宣称已取消，仍返回其真实 ACK，后续依原幂等键恢复，不自动换键重投。

HTTP、MCP 与文件可共同消费同一个 tenant-bound host。它们的线格式各异；应比较原业务回执与重放语义，不能要求不同传输外壳逐字相同。

## 剩余交付

后续仍需实际部署的 CollectorContextResolver、专用采集器凭据方案、真实 MCP registry／transport 及主进程启用接线。认证／安全专项依用户要求后补，不开放匿名写入、不签发测试凭据或运行推送脚本来代替该部分。

仅源码开发及源码阅读审阅，运行行为尚未验证；未运行测试、验证、类型检查、构建、CI、HTTP/MCP 服务、数据库、浏览器、模型、推送脚本或配置启用，未提交推送。没有新 SQL、迁移、依赖或默认开启配置；T1.13 与阶段 1 仍未完整验收。
