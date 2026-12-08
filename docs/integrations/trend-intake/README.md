# 趋势采集器接入包 · v1

本包对应 T1.13–T1.15 当前源码中的 `camery.trend-signal/v1`，支持通用 HTTP 推送与 JSON/CSV 文件交付。采集和定时任务由现有工具负责，Camery 接收观测并生成日报。

本轮仅编写代码和文档，未执行脚本、请求、测试、验证或 CI。服务端已有[HTTP 可选模块与 MCP 注册函数](../../plan/intake-host-phase1.md)、默认关闭的[本地 stdio MCP 宿主](../../plan/intake-mcp-stdio-phase1.md)及[JSON／CSV 文件交付入口](../../plan/intake-file-host-phase1.md)源码。本地入口使用显式部署 tenant／采集器 profile／数据库秘密文件；HTTP 已补[主进程部署接线](../../../deploy/trend-intake-http.md)，以独立开关和指定既有会话 subject 装配原 application／resolver；仍须真实配置与启动，当前复用原登录会话策略。专用采集器 token、认证与安全专项后补。真实日报／归档只读入口已有源码，默认关闭且尚未运行验收。下面的 example.invalid 是占位地址，不能直接连通；进程入口和模板也不代表客户端已经接通。

## 文件与协议

| 文件 | 用途 |
| --- | --- |
| [trend-signal.v1.schema.json](trend-signal.v1.schema.json) | 采集准备时使用的严格批次 JSON Schema |
| [trend-intake-receipt.v1.schema.json](trend-intake-receipt.v1.schema.json) | 逐条回执结构，完整数量与索引还由客户端核对 |
| [push.mjs](push.mjs) / [push.py](push.py) | 无第三方依赖的 Node / Python 推送脚本 |
| [mcp.config.example.json](mcp.config.example.json) | HTTP 连接占位及原工具调用示例，HTTP MCP transport 尚未实现 |
| [mcp.stdio.config.example.json](mcp.stdio.config.example.json) | 本地 stdio 客户端模板，须替换已构建入口、tenant 与文件路径 |
| [collector-profile.example.json](collector-profile.example.json) | 可信部署提供的 collectorId／allowedPlatforms 模板，不签发凭据 |
| [collector-instructions.md](collector-instructions.md) | 可交给外部采集工具的指令模板 |
| [batch.json](../../examples/trend-intake/batch.json) / [batch.csv](../../examples/trend-intake/batch.csv) | 虚构来源与 dryRun 示例 |
| [batch.csv.metadata.json](../../examples/trend-intake/batch.csv.metadata.json) | CSV 文件交付所需的虚构采集器／原键／dryRun 元数据 |
| [external-columns.mapping-template.json](../../examples/trend-intake/external-columns.mapping-template.json) | 可导入的完整列映射模板，含原列目录与明确忽略项 |

JSON 字段以当前 IR 源码为准：顶层 `schema/collectorId/idempotencyKey/dryRun/items`，条目时间为 `collectedAt`，外部标识为 `externalId`。原设计专题中的 `collector/captured_at/signals/external_id` 和查询参数 `?dry_run=true` 是早期设计示例，不是当前适配器支持的请求格式。本包不自动猜测或混用这两种结构。

每批 1–500 条、输入最多 8 MiB、UTF-8 可带 BOM。逐条必填平台、URL、带时区的采集时间、标题与概要。概要最多 500 个 Unicode 码点，引用最多 100 个。`rank` 如有值，须提供 `position/list/period/scope`；`metrics` 每项必须有 `name/value/unit/window`，`value` 是最多 128 字符、最多 12 位小数的十进制字符串，`kind` 可明确来源报数或采集器估计。无数字时不填零来凑字段。

Schema 用于采集准备，严格描述有效条目；服务端仍保留无效条目的位置，逐条返回拒收原因，允许同批部分成功。Unicode 码点、UTF-16 字段上限、URL 规则、字节上限和完整回执计数最终由接收应用处理；JSON Schema 不能证明平台范围、采集器身份或来源数字真实性。

## HTTP 推送

主进程显式启用后挂载 `POST /api/v1/intake/signals`。幂等键在正文 `idempotencyKey`，dryRun 也在正文；原适配器不读取 `Idempotency-Key` 头或 `dry_run` 查询参数。

按 [HTTP 部署说明](../../../deploy/trend-intake-http.md)显式配置并实际启动原 API 后，可将完整入口 URL 作为参数。以下命令只是示例，本轮未执行：

```powershell
node docs/integrations/trend-intake/push.mjs --file docs/examples/trend-intake/batch.json --endpoint https://example.invalid/api/v1/intake/signals
python docs/integrations/trend-intake/push.py --file docs/examples/trend-intake/batch.json --endpoint https://example.invalid/api/v1/intake/signals
```

两个脚本默认强制 `dryRun=true`，即使输入文件写了 false。只有显式 `--commit` 才改为正式提交。`--attempts` 为 1–5，默认 3；`--timeout` 为 1–3600 秒，默认 30。Node 的超时覆盖单次请求及响应读取总时长；Python 沿用标准库的 socket 空闲超时，持续慢速响应可能让单次尝试超过该时长。输入解析后仅序列化一次，同次调用所有尝试使用同一批次键和相同字节。

当前 HTTP 接线复用指定 subject 的既有有效会话，可通过环境变量 `CAMERY_INTAKE_TOKEN` 向原推送脚本提供其 Bearer 载体；脚本仅透传，不创建、刷新或校验凭据，不接受命令行令牌。专用采集器 token 仍后补，不能将任意字符串当作已接入的采集器凭据。HTTP 的会话约束与受信本地文件部署配置分别说明，不相互替代。

curl 示例保留文件正文的 dryRun 值，以下原示例文件为 true；没有自动重试，也不自动跟随重定向：

```powershell
curl.exe --request POST --max-time 30 --retry 0 --header "Content-Type: application/json" --data-binary "@docs/examples/trend-intake/batch.json" --dump-header receipt.headers --output receipt.json https://example.invalid/api/v1/intake/signals
```

宿主所需的请求头可通过另行提供的本地头文件传入 `--header @headers.local`。curl 写出文件不代表业务成功；需同时查看 HTTP 状态和回执，错误响应可能不是 receipt JSON。需要受控错误和逐条结果核对时使用上述 Node/Python 脚本。

## 回执、重试和未知结果

| 情况 | 处理 |
| --- | --- |
| 全部 accepted / duplicate | 输出完整回执，脚本退出 0 |
| 回执中有 rejected | 输出完整回执，退出 2；有效条目已按回执处理，脚本不整批自动重试 |
| 网络超时、HTTP 408/429/5xx | 有界退避后重放同一正文，不另造批次键 |
| HTTP 2xx 但回执损坏或与本批不符 | 视为结果未知，仍仅重试原正文；不可据此认定没有写入 |
| 其他 HTTP 4xx | 退出 1，不自动重试；先按宿主错误说明处理 |
| 尝试耗尽或无法确认 | 退出 1，保留原文件及原键；之后用相同采集器、键、内容重放 |

同租户、同采集器、同键的相同请求重放首次结果；同键改内容会冲突。正式提交结果未知时，重放也保留 `--commit`，否则默认只模拟，不能证明正式写入。首次明确拒收后，修正相应条目并使用新键补投；沿用旧键不能替换首次回执。新采集时刻、排名或指标是真实新观测，应建立新采集批次，不应人为改时间来逃避重复判断。

客户端会检查回执协议、collectorId、idempotencyKey、dryRun、完整逐条数量、连续 index、状态及计数。JSON 的 `index` 从 0 开始；页面显示的条目序号从 1 开始。stdout 仅输出最终可确认回执；受控错误写 stderr，不输出任意服务端错误正文。

## MCP、Codex/GrokBot 与 Muse

工作台现已增加[本地批次准备与外部 CSV 映射源码](../../plan/trend-batch-preparation-phase1.md)：打开 JSON，或明确将工具 CSV 的实际列名映射到本协议字段，保留全部条目位置并导出 dryRun=true 批次。此流程不请求服务端；本地字段提示不替代平台权限、数据库幂等／去重和真实接收回执。原正式输入不应由这里的模拟导出替代未知提交的正式重放。

可参考[虚构外部列 CSV](../../examples/trend-intake/external-columns.csv)与[目标字段→源列名映射示例](../../examples/trend-intake/external-columns.mapping.json)，在页面明确选择同样的对应关系。示例未执行，映射 JSON 供人工参照或共享解析函数参数使用，页面不会自动导入该文件；“工具备注”应明确忽略，collectorId 和批次键仍需自行填写。大十进制数保留字符串，示例链接、指标和平台均不代表真实观测或已授权接入。

现已补[映射模板读写源码](../../plan/trend-csv-mapping-template-phase1.md)，可使用[完整模板示例](../../examples/trend-intake/external-columns.mapping-template.json)。新格式必须带 camery.trend-csv-mapping/local-v1、完整 sourceHeaders、mapping 与 ignoredSourceHeaders，不能将上面的裸 mapping 文件混作模板。原 CSV 列名目录须精确一致，顺序可变；先预览全部对应与忽略项，再明确应用。模板不带数据行、采集器或批次键，应用后仍须重新准备完整 dryRun 批次；未执行浏览器或运行验收。

MCP 工具名为 `camery.submit_trend_signals`，参数就是同一份 envelope。默认关闭的本地 stdio 进程与构建入口已有源码，参考[stdio 配置模板](mcp.stdio.config.example.json)和[部署说明](../../plan/intake-mcp-stdio-phase1.md)；本轮尚未构建、启动或接入客户端。`mcp.config.example.json` 的 HTTP 服务地址仍是占位，HTTP MCP transport 尚未实现。不同客户端的配置入口应遵循各自宿主约定。

Codex、GrokBot 等具备结构化输出能力的工具可使用 [采集指令](collector-instructions.md)，将结果存为 JSON 后通过同一推送脚本、实际宿主 MCP 或受信文件导入端口交付。工具如何调度由用户现有环境负责，本包没有自动创建外部任务。

Muse 接口尚未知，先采用通用文件映射：

| 工具导出含义 | 当前 JSON 字段 | CSV 列 |
| --- | --- | --- |
| 平台内标识 | externalId | external_id |
| 来源链接 | url | url |
| 实际采集时间 | collectedAt | collected_at |
| 原始发布日期 | publishedAt | published_at |
| 自写概要 / 短引用 | summary / quote | summary / quote |
| 名次及榜单口径 | rank.position/list/period/scope | rank_position/rank_list/rank_period/rank_scope |
| 数字及统计口径 | metrics 数组 | metrics 的 JSON 单元格 |
| 标签 / 截图引用 | tags / screenshots | tags / screenshot_urls 的 JSON 单元格 |

工具专属列先显式映射，不能不加区分地作为 JSON 附加字段提交。CSV 元数据另外提供 `collectorId/idempotencyKey/dryRun`，由宿主可信解析器绑定租户/采集器后调用统一文件适配；没有本地匿名直写数据库的路径。

## 本地 JSON／CSV 文件交付

已补[文件宿主源码与命令说明](../../plan/intake-file-host-phase1.md)，使用独立的 `CAMERY_INTAKE_FILE_ENABLED`／`COLLECTOR_FILE`／`DATABASE_URL_FILE` 显式部署配置，tenant 使用 `CAMERY_TENANT_ID`，默认关闭。原 JSON 直接交付；固定列 CSV 同时提供 `--metadata` JSON，不自动猜测外部工具列名。

该命令保留输入中的批次键及 dryRun：模拟文件不加 `--commit`，正式文件必须显式加该开关；不通过开关改写原输入。与前文 HTTP 脚本的默认强制模拟规则分开使用，未知正式请求必须保留原正式文件、CSV 元数据和原键。

`--receipt` 指向新文件，父目录须存在，提交前独占创建，成功写出完整原逐条回执；失败残留可能为空或不完整，文件存在不等于成功。既有路径不覆盖、不删除。恢复时保留输入和旧输出，另选新回执路径；不为重试换键。退出 0／2 分别为无拒收／含拒收的完整回执，退出 1 可能发生于已经提交或已经写出完整回执之后；以真实回执及原键重放恢复。stdout 仅为完成摘要，完整回执位于文件。该入口未执行运行验收，也未完成专用令牌认证。

## 状态页与排查

工作台的“趋势接入”页可在未连接工作区时打开本地 receipt 或 digest JSON，仅在浏览器读取，不上传、不提交、不改变服务端收件箱。页面展示逐条拒收原因、采集器最近推送/采集、当天条数与拒收率、无推送提示、榜单来源与七日缺数信息。状态是文件报告时刻的快照。[真实日报阅读源码](../../plan/trend-data-reader-phase1.md)另从原不可变日报与收件箱读取，历史采集器状态也不能冒充此刻在线；实际部署与运行验收仍后补。

| 现象 | 排查方向 |
| --- | --- |
| INVALID_INPUT / INVALID_FILE | 确认 camelCase envelope、有效 UTF-8、必填字段、CSV 引号及表头；入口不会自动兼容旧专题结构 |
| INPUT_LIMIT | 每批最多 500 条、8 MiB；缩小批次后用独立新键，未知提交结果的原批次先原样对账 |
| COLLECTOR_MISMATCH / PLATFORM_NOT_ALLOWED | 宿主绑定身份或平台范围与正文不符；不能只改正文来改变身份 |
| IDEMPOTENCY_CONFLICT | 相同键对应不同内容；未知结果先找回原内容，明确修正才用新键 |
| IDENTITY_CONFLICT | 外部标识与 URL 已分别指向不同条目；人工核对来源，不自动合并 |
| STORAGE_FAILED | 由宿主确认存储及显式安装状态；恢复后重放原键，不能推定事务从未提交 |
| 404 / 405 或无法连接 | HTTP 入口可能尚未挂载或地址不正确；已写宿主源码不代表已有运行服务，本地 stdio／文件入口不提供 HTTP 地址 |
| 401 / 403 | 按后续宿主认证配置处理，文件内 collectorId 不能代替凭据 |
| 未知推送结果 | 不删除原输入、改时间或更换键；客户端保留重放身份 |
| 无势头或全过期 | 查看真实来源日期及同榜单 7–8 天可比基线，不能用零填补或把缺数据解释成蓝海 |

相关：[统一接收](../../plan/intake-phase1.md)、[每日简报](../../plan/trends-phase1.md)。本包尚未完成真实采集器、认证、重启恢复或运行验收。
