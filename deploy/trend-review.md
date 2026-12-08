# 趋势审阅独立进程

状态：T1.14 源码接线，未构建、启动或验收。接续[固定任务宿主](../docs/plan/trend-review-host-phase1.md)，只运行可信清单里的原趋势开发／审片任务，不抓取外部网站，不采用或改写稿件。

`trend-review.mjs` 已写入 server 的构建入口；包脚本 `start:trend-review`，源码脚本 `start:trend-review:source` 对应 `src/trend-review-main.ts`。本轮没有执行这些命令。默认关闭，不随 API 或每日简报进程自动启动。

## 配置

除 `CAMERY_TENANT_ID` 外，下表键均加前缀 `CAMERY_TRENDS_REVIEW_`。配置只读文件中的凭据，不回退至 API、管理员或其他 worker 的环境配置。

| 键 | 内容 |
|---|---|
| `ENABLED` | 明确为 `1` 才配置该进程 |
| `WORKER_ID` | 固定原 worker 身份 |
| `MANIFEST_FILE` | 完整可信任务清单，最多 100 项／2 MiB |
| `REGISTRY_ENABLED` | 默认 `0` 固定文件任务；明确 `1` 从实际 owner 登记目录发现原任务 |
| `ACCESS_DATABASE_URL_FILE` | 已有会话运行库连接 |
| `ACCESS_TOKEN_FILE` | 已签发的原 `cmry_…` token，只含 token，无 Bearer 前缀 |
| `TRENDS_DATABASE_URL_FILE` | 真实趋势观测／配置与审阅报告归档连接 |
| `TASK_DATABASE_URL_FILE` | 既有 Durable／预算 journal 连接 |
| `PROJECT_READER_DATABASE_URL_FILE` | 原业务／原生身份映射 reader 连接 |
| `PROJECT_ADOPTION_DATABASE_URL_FILE` | 原 ProjectRuntime 的来源读取连接 |
| `CANDIDATE_CATALOG_DATABASE_URL_FILE` | 清单含候选任务时必需，真实共享候选目录连接 |
| `CANDIDATE_OUTLINE_DATABASE_URL_FILE` | 清单含 outline 来源候选时必需 |
| `CANDIDATE_SCREENPLAY_DATABASE_URL_FILE` | 清单含 screenplay 来源候选时必需 |
| `TEXT_CONFIG_FILE` | 既有 Bible 文本配置格式的完整真实模型配置 |
| `TEXT_TOKEN_FILE` | 该模型连接原凭据文件 |
| `POLL_MS` | 轮次间隔 50–60000 ms，默认 1000 |
| `TASKS_PER_ROUND` | 每轮最多访问 1–100 项，默认 20 |
| `RUN_TIMEOUT_MS` | 总任务超时，规则如下 |

同前缀的明文数据库 URL、ACCESS_TOKEN 和 TEXT_TOKEN 会被拒绝。关闭时残留其他同前缀配置也会报错。manifest 和秘密文件按实际读取字节有界，不把超限或坏 UTF-8 截断为合法内容。manifest 必须与固定租户相符，所有计划、命令和 owner 沿原 schema；不从模型或来源文本接受连接配置。

manifest 保留每项原 taskId、完整 command、availableAt、maxAttempts 和 plan，结构见[宿主契约](../docs/plan/trend-review-host-phase1.md)与 `trends/review-host.ts`。它是可信部署输入；普通上传文件不是审批或授权。重启保留原清单内容与时间，不按“现在”生成新任务编号或补造入队时间。

文本配置复用 [现有文本配置说明](../packages/server/BIBLE-POSTGRES.md)及 readBibleConfig，不启动 Bible worker。新 Driver 固定 balanced；每项任务／分配预算仍来自该原 manifest 的计划，币种必须匹配文本配置。既有 text.limits 的加载不会替代原任务预算或实际 Agent 用量。

## 来源与会话

入口复用 createProjectRuntime，候选任务另外复用 createSharedCandidateRuntime。原连接与角色检查保留，不安装迁移、创建账号、授予权限或打开任何候选写路由。原服务内部仍有自己的应用边界，趋势工具只消费实际读取方法。

native 任务读取真实当前正式字段；candidate 任务沿现有 owner-resolved preview reader 读取 manual／development／outline／screenplay 原候选。缺少 seed 所需 origin 接线会在配置阶段失败。固定模式的纯 native 清单不启动共享候选运行时，也不接受多余候选连接。registry 模式可提前明确配置 origin；发现的原任务缺少 reader 或币种不符时，报告配置冲突，不调用 runTask。候选工具不返回演示稿。

registry 模式详见[持久登记与动态发现](../docs/plan/trend-review-registry-phase1.md)。manifest 保留固定 scope 并作为可信 seed，每轮至多登记一项；实际数据库目录每页 20 项，不限于 seed 文件的 100 项。原登记最多 256 KiB，超过不截断。安装者需显式准备新表，进程不安装或授予权限；未安装不能假装空目录。历史交付另走实际原 journal／archive，只读路径不依赖当前模型与来源执行配置。

每次工作流权限解析和工具调用，使用已有 AccessService.authenticate 查询当前 session／membership，再核固定 tenant／project／subject。这里仅接既有解析，不发行、延长或撤销 session，也不新实现登录／角色管理；认证安全专项按用户安排后补。原 session 失效时保留原任务失败／恢复路径，不切换匿名主体。

## 模型与恢复

modelFor 绑定原 task 和完整 plan SHA，再用实际注册表创建原 live_model Driver。每次原 attempt 独立 ModelSession，最多 4 次模型决策，沿原外部 step key 与 ModelReceipt。重启继续读原 journal；已付结果、请求摘要冲突及 unknown 的显式对账规则不变，不以新供应商或新编号重发。

Agent 原 8 span／128 KiB 上下文门保持。模型请求另有协议和输出 schema 包装，Session 输入上限 192 KiB、输出 32 KiB，transport 序列化请求上限 256 KiB；这些上限不扩大 Agent 可积累的来源和工具内容。

总任务超时至少 `max(40000, 4 × text.timeoutMs + 20000)`，默认取该下限与 300000 的较大值，上限 600000。显式配置不足或文本超时无法容纳时拒绝，不静默降低模型超时。预算 hold 先于模型 decision，任务结束仍为人工 pending／原 hold，不自动结算、采用或豁免。

该进程未接新的 Question 服务。模型提问沿既有 Runtime 的不可用处理保留 blocked，不伪造回答；已有 Question 收件箱和独立业务回路不变。完整交付仍由已存在的只读 API／宿主 readDelivery 按实际 task／allocation／archive 读取，本入口不自动发消息或落盘报告。

## 停机与运行边界

SIGINT／SIGTERM 阻止新项；已经开始的原 runTask 及模型／journal 尾部收回后，依次关闭候选运行时、项目运行时和三类连接池。部分初始化失败也释放已分配资源。停机不取消、对账、结算或换编号，重启复用原 manifest。

日志只输出原任务 ID、实际 task／业务状态和受控错误码，不输出 manifest、来源正文、token、连接 URL 或模型建议。已完成的业务 blocked 是正常终态，不自动创建再审任务。

本轮未运行测试、验证、类型检查、lint、构建、脚本、Git、SQL、数据库、迁移、浏览器、服务、模型或 CI；未入队真实任务、提交推送或生成真实建议。动态目录已补源码，在线新任务创建、实际部署／模型恢复与完整阶段 1 验收仍未完成。
