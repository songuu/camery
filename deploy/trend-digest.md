# 每日趋势简报独立宿主

状态：阶段 1 源码接线，未启动或执行验收。此入口消费已有统一接收观测及 Durable 日报工作流，不访问采集网站、不调用模型、不替代人工审阅。认证安全专项和部署验收按用户安排后补。

## 显式部署配置

独立入口 `trend-digest.mjs`，包脚本 `start:trend-digest`；源码入口 `src/trend-digest-main.ts`，脚本 `start:trend-digest:source`。均已写入构建配置，本轮没有构建或执行这些命令。默认关闭，不跟随 API 进程自动启动。

| 环境变量 | 内容 |
|---|---|
| `CAMERY_TENANT_ID` | 固定租户 |
| `CAMERY_TRENDS_SCHEDULER_ENABLED` | 明确设为 `1` 才允许配置该进程 |
| `CAMERY_TRENDS_SCHEDULER_WORKER_ID` | 原 Durable worker 身份 |
| `CAMERY_TRENDS_SCHEDULER_SCHEDULE_FILE` | 固定起始日和配置的完整 JSON 文件 |
| `CAMERY_TRENDS_SCHEDULER_DIGEST_DATABASE_URL_FILE` | 日报／制片收件箱与原始观测连接凭据文件 |
| `CAMERY_TRENDS_SCHEDULER_TASK_DATABASE_URL_FILE` | 既有 Durable 任务连接凭据文件 |
| `CAMERY_TRENDS_SCHEDULER_POLL_MS` | 轮次间隔，50–60000，默认 1000 |
| `CAMERY_TRENDS_SCHEDULER_DATES_PER_ROUND` | 每轮最多访问的原日期任务，1–100，默认 20 |

两个凭据文件分别使用既有 runtime secret reader，不回退至 API、管理员或其他 worker 连接；不接受同前缀的明文 `DIGEST_DATABASE_URL`／`TASK_DATABASE_URL`。关闭时残留其他同前缀配置会报错，避免意外启用。日志只输出状态、原内容日及有界计数，不输出配置正文、观测、文件路径或凭据。

计划文件的完整形状如下，`config` 使用现有 `TrendDigestConfigSchema`。这是虚构示例，不是已经登记的采集器或计划：

```json
{
  "firstDate": "2026-11-22",
  "config": {
    "version": "example-daily-v1",
    "timeZone": "Asia/Shanghai",
    "hour": 8,
    "minute": 0,
    "maxPerGroup": 20,
    "staleAfterDays": 30,
    "inactiveAfterDays": 2,
    "collectors": []
  }
}
```

文件必须为普通文件、完整 UTF-8，实际读取上限 266240 字节，超出不截断。内层 config 延用 256 KiB 上限；起始日须为该时区真实存在的当地日。无采集器仍按原规则产生明确缺数提示，不伪造趋势或采集状态。

## 原任务与恢复

起始日必须由部署方明确给出；重启不得改成“今天”。原 tenant／config.version／firstDate 和完整配置固定，bootstrap 复用 startTrendDigestSchedule：配置写入后入队回应未知，下次仍补同一原编号；同版本不同配置或起始日冲突，已停用版本不能复活。

宿主只按 `digestIdentity(tenant,date,config.version)` 精确读取和 `runTask`，从不调用共享队列 `runOne`。原 Task 的 tenant、workflow、version、原 input 和 maxAttempts 必须匹配；只有真实 succeeded 且小型完成指针与原日报编号相符才进入下一当地日。积压逐日处理，每轮访问数有界；未来未到期任务等待，既有租约和重试延迟交由 Durable 决定。

失败、取消或 reconciling 保留原任务并报告 blocked，需显式处理原状态；不换 ID、跳过失败或自动对账。数据库错误与缺失原 next task 为错误，不当成队列空或重新开始。原工作流已发布日报、随后计划停用而未入队下一日时，宿主读取真实 isScheduleEnabled 并报告 disabled，保留原发布记录。

当地日、次日投递时刻、夏令时及整日跳过均复用现有 time helpers，不用进程内“加 24 小时”定时器。日报及制片收件箱沿原数据库事务一次追加，跨日报库／任务库的提交窗口依赖同原键重放，不宣称跨库原子提交。

## 停机与职责

SIGINT／SIGTERM 停止新轮次；若已经领取原任务，等待其发布、journal 与下一日入队尾部结束后，再逐一释放两池。进程停机不调用 stopSchedule，也不取消任务；恢复同一配置会继续原链。永久停用计划仍由受信管理方显式调用原 stopSchedule；新链需要新版本。

通知回调失败独立计数，不改写业务状态或中断恢复。只在状态／日期发生变化时记录观察，避免每次空轮询重复输出。waiting／blocked 为最后观察状态，不是对执行完成的承诺。

部署前由安装者准备已有 Intake、Trends 和 Durable 表及对应连接访问。本入口不安装迁移、创建角色、授予权限或启动其他业务 worker。实际部署接线、重启恢复与日报一次投递仍待执行验收；本轮未运行测试、验证、类型检查、构建、脚本、Git、SQL、数据库、服务、模型或 CI，未提交推送。
