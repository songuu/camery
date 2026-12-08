# 趋势审阅创建 API 部署接线

状态：T1.14 源码开发，未启动或验收。接续[公开创建应用](../docs/plan/trend-review-start-phase1.md)，由现有 API main 显式组装，不启动工作器或实际模型。认证安全专项和外部验收后补。

## 显式配置

全局 `CAMERY_TENANT_ID` 沿原 API；下表各键均加前缀 `CAMERY_TRENDS_REVIEW_START_`。

| 键 | 内容 |
|---|---|
| `ENABLED` | 默认 `0`；明确 `1` 组装创建／原回执 API runtime |
| `STARTS_ENABLED` | 默认 `0`；明确 `1` 才允许保存新的原意图 |
| `PROJECT_ID` | 固定业务项目 |
| `AUTHOR_ID` | 新意图原作者，与负责执行的 owner 目录一致 |
| `DATABASE_URL_FILE` | 独立登记写入／趋势配置读取连接文件 |
| `TEXT_CONFIG_FILE` | 可选，工作器同格式的公开文本配置文件 |
| `ANSWERS_ENABLED` | 默认 `0`；明确 `1` 才允许对原 waiting gate 提交新答案 |
| `ANSWER_DATABASE_URL_FILE` | 可选独立原任务／信号连接；新回答开启时必须提供 |

关闭 ENABLED 时残留业务配置或开启 STARTS_ENABLED 会失败。只接受数据库凭据文件，不读取同前缀明文 DATABASE_URL；同前缀 TEXT_TOKEN_FILE／TEXT_TOKEN 均拒绝。这个 runtime 不需要模型密钥、Session 或模型连接器，不从其他 API／管理员连接回退。

开启新建需要公开文本配置和至少一种实际来源 reader。只读原回执可设置 ENABLED=1、STARTS_ENABLED=0，并省略 TEXT_CONFIG_FILE；不要求当前模型、原作者部署值或当前来源仍可用于新建。原回执的会话／owner 校验继续沿已有应用边界。

连接由安装者明确准备：registry 的原记录读写与 digest_schedules 配置读取；可选 answer 连接仅用于原门的读取和显式信号。ANSWER_DATABASE_URL 明文拒绝，不回退到登记或借用 journal reader 连接。ANSWERS_ENABLED=0 但配置 answer 连接时可只读恢复旧信号；同一 port 也拒绝新写。这里不创建角色、安装迁移、授予权限或启动定时器；当前没有执行数据库连接或权限验收。

## 同一模型描述

`readBibleTextProfile` 从原有 Text schema 提取公开 profile。它保留默认值、完整 8 KiB 实际读取上限、fatal UTF-8、物理 modeDigest 字段、原单次 execution 校核及嵌套冻结，始终不读取模型 token 文件。原 readBibleConfig 复用该 profile，再单独读取 worker token，返回原 profile＋token 形状。

API 与 worker 使用同一公开配置可以得到同一物理 model pin；新 API 的 preset 另绑定 balanced 角色、两层预算、reservation 与 pricing。API 不持有模型 token，也不创建 ModelSession。标签不参与模型摘要；真实执行仍由原 worker 的实际 Driver 再比对。

公开文本配置格式与[既有文本配置](../packages/server/BIBLE-POSTGRES.md)相同。选择文件和新建开关是部署行为，本次只写读取代码，没有打开用户的实际配置、设置环境或调用模型。

## 真实来源与生命周期

main 在现有 Project／SharedCandidate runtime 创建后，按同租户组装趋势创建 runtime。native 只借用真实 project identities／reads；candidate 只借用 owner-resolved readForTrendReview。新 options 暴露绑定的 list／text、configuration.readConfiguration／listConfigurations、registry.read／put／catalog 和受信 presetFor；可选借同租户 trend reader 的 journal.get／steps 和 archive.read 用于原任务进度，意图创建没有直接队列写入、预算、审批或采用端口；可选 answers 经独立连接与明确命令释放原任务门，工作器随后可继续原预算任务。配置目录新增独立 002 C 排序索引，由显式 digest 安装器校验原连续迁移前缀后补齐；运行时不安装。

借用的 project／candidate／trend reader 资源由原宿主所有。创建 runtime 拥有新登记连接池及可选的独立 answer 池，初始化失败会关闭，close 复用同一 Promise 并尝试释放两池；main 将其加入原关闭流程。API 停止后不取消或结算任何实际趋势任务。

原任务进度需现有 `CAMERY_TRENDS_READER_ENABLED=1` 且配置同一实际任务日志的 `CAMERY_TRENDS_READER_JOURNAL_DATABASE_URL_FILE`；配置仍由既有 reader 读取。没接 journal 时 progress 明确返回 not_configured，不影响只读原保存回执。没有设置这些环境或启动实际连接；完整衔接见[任务与报告阅读记录](../docs/plan/trend-review-progress-phase1.md)。

保存意图不意味着任务已经派发。实际执行仍需要[趋势 worker](trend-review.md)明确开启 registry 目录，并使用相同 scope／作者和匹配的真实模型配置；未运行或未配置时保持待执行，不返回演示结果。

## 证据边界

应用、十六个路由、SDK、环境读取及 main 生命周期接线已写入源码；[创建页面与完整原命令恢复](../docs/plan/trend-review-start-workbench-phase1.md)、原任务进度到报告阅读衔接、[本人目录与重新打开](../docs/plan/trend-review-catalog-phase1.md)、[原问题门阅读](../docs/plan/trend-review-questions-phase1.md)、[原回答信号基础](../docs/plan/trend-review-answer-phase1.md)、[回答工作台](../docs/plan/trend-review-answer-workbench-phase1.md)及[剧组问题入口](../docs/plan/trend-question-inbox-phase1.md)也已补入。真实报告、运行回执、费用和问题仍须明确读取。明确提交答案会释放原门并使工作器可继续原预算任务，当前任务／预算状态另读。未运行测试、验证、类型检查、lint、构建、脚本、Git、SQL、数据库、迁移、浏览器、服务、模型或 CI；未启用入口、保存真实意图、提交或推送。
