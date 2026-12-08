# T1.13／T1.15 · JSON／CSV 本地文件交付

2026-11-24，接续 v2.1 阶段 1。本轮只开发源码与交付说明；按用户要求未运行测试、验证、类型检查、构建、CI、命令、数据库、服务或真实采集，未提交推送。认证与安全专项后补。

## 实际文件入口

新增 `packages/server/src/trend-intake-file-main.ts`、原文件宿主 `intake/file-import.ts`、构建 entry 和启动脚本。JSON／CSV 继续使用原文件解析器及 `createTrendIntakeHost` 的 json／csv 适配，调用同一个 `TrendIntakeApplication` 和原 PostgreSQL repository；不增加接收事务、幂等表、业务哈希或去重算法。

每次只读取一个普通输入文件，按原 8 MiB 上限限制实际读取，文件增长也不会被截断后当作完整批次。CSV 另读最多 32 KiB 的严格 UTF-8 元数据 JSON，包含原 `collectorId/idempotencyKey/dryRun?`。只支持原固定表头；外部工具的任意列先由既有批次准备页显式映射后导出，不在命令入口猜测列含义。

提交前用原解析器读取同一份内存文件快照，应用显式写入开关；随后原宿主仍解析这份相同字节，不重新读取可能已变化的文件。无效条目继续保留原位置，由原应用逐条拒收，不能以整文件先过滤的方式丢掉位置或只交付成功行。

## 显式部署与写入开关

文件宿主默认关闭，必须显式提供：

| 环境项 | 内容 |
|---|---|
| `CAMERY_INTAKE_FILE_ENABLED=1` | 允许使用本地文件宿主 |
| `CAMERY_TENANT_ID` | 原租户 ID |
| `CAMERY_INTAKE_FILE_COLLECTOR_FILE` | 可信部署提供的 collectorId／allowedPlatforms JSON 普通文件 |
| `CAMERY_INTAKE_FILE_DATABASE_URL_FILE` | 已安装原 intake／trends 存储的数据库秘密文件 |

和 MCP 共用原 profile／秘密文件语法、冻结及有界读取实现，各用独立开关与配置名，不回落到 MCP／API 默认身份或数据库。MCP 原配置函数保留为兼容入口。此可信本地进程能力不代表专用采集器令牌认证、在线撤销或安全专项已经完成；不改变现有 HTTP 会话策略。

输入文件决定批次键和 dryRun，不生成新键、不改时间、不覆盖正文。具体规则：

| 文件内容 | 命令开关 | 行为 |
|---|---|---|
| `dryRun: true` | 无 `--commit` | 调用原模拟路径 |
| `dryRun: true` | 有 `--commit` | 在提交前拒绝；开关不能悄悄把原文件转成正式批次 |
| `dryRun: false` 或省略 | 无 `--commit` | 在提交前拒绝，提示正式文件需要开关 |
| `dryRun: false` 或省略 | 有 `--commit` | 按原正式内容提交 |

这与 HTTP 推送脚本的默认强制模拟规则不同；文件交付保持已冻结文件的语义。正式未知结果恢复必须保留原正式输入及 `--commit`。模拟结果不证明后来正式提交时状态不变。

## 完整回执与失败恢复

`--receipt` 必须是新文件，父目录需事先存在。提交前以独占创建保留目标路径，已有文件或输入同路径会拒绝，绝不覆盖、删除或自动创建目录。提交完成后写入原完整紧凑 JSON 回执，等待文件 sync 和 close；没有成功摘要替代逐条结果。

输出保留失败残留：预留后遇到身份错误、停止、提交失败或磁盘错误时，目标可能是空文件或不完整 JSON；文件存在、尺寸非零均不证明收到完整 ACK。程序不把错误包装成 receipt。应保留输入、CSV 元数据和既有输出，用新的回执路径恢复；不要覆盖旧路径或为重试换批次键。

| 退出码 | 含义 |
|---|---|
| 0 | 已写出完整回执，无 rejected；dryRun 与正式仍以回执标记区分 |
| 2 | 已写出完整回执，包含 rejected；其他行已按回执处理，不自动整批重试 |
| 1 | 配置、文件、提交、输出或清理未确认完整结束；正式提交可能已经完成，原完整回执也可能已经存在 |

stdout 只写文件完成摘要（counts、dryRun、replayed），完整业务回执只在目标文件中。摘要输出失败也会报错；stderr 使用受控 code／operation，不打印连接秘密或来源原文。关闭连接池失败会改为退出 1，但不能据此抹去已保存的真实回执。

不自动重试、不签发凭据、不获取来源 URL、不安装数据库。停止信号可阻止尚未开始的提交；已经开始的原应用调用继续等待真实结果和回执输出尝试，然后才释放存储。强制结束进程、磁盘故障或失去 ACK 均需沿原幂等键恢复，不能断言没有写入。

## 后续部署时的命令形态

以下仅说明源码接口，本轮没有构建或执行；需替换部署路径与实际文件。默认关闭时不能使用。

```powershell
node E:/replace-workspace/camery/packages/server/dist/trend-intake-file.mjs --format json --file E:/replace-delivery/batch.json --receipt E:/replace-delivery/receipt-new.json
node E:/replace-workspace/camery/packages/server/dist/trend-intake-file.mjs --format csv --file E:/replace-delivery/batch.csv --metadata E:/replace-delivery/batch.metadata.json --receipt E:/replace-delivery/receipt-csv-new.json
```

上例用于 `dryRun: true` 文件。正式文件使用同样参数并加 `--commit`。JSON 不接受 `--metadata`，CSV 必须提供；重复／未知开关和缺失值均拒绝。

参考[虚构 JSON 批次](../examples/trend-intake/batch.json)、[虚构 CSV](../examples/trend-intake/batch.csv)与其[模拟元数据](../examples/trend-intake/batch.csv.metadata.json)。profile 的采集器和平台必须与所用输入相符；示例没有登记真实授权。JSON／CSV 示例字段并非逐字段相同，不能用于证明跨传输同批回执一致。

实际部署、真实数据、HTTP／MCP／文件一致性、认证安全及阶段 1 整体验收仍待后补。
