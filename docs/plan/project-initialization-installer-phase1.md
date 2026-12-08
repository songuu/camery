# T1.10 项目初始化受信安装命令

日期：2026-11-23。状态：源码开发，接续[原子初始化内核](project-initialization-core-phase1.md)。本轮没有执行下列命令，也没有运行测试、验证、类型检查、构建、迁移、SQL 或 CI。认证安全专项和外部验收后补。

## 入口与准备文件

新增独立 project-initialization-cli.ts，以及 source／built 两个 package script：project:init、project:init:built。它不由普通 API 或 worker 导入、启动，也不监听 HTTP。导入模块本身不会创建数据库池、迁移或初始化项目。

输入是明确选择的普通 UTF-8 JSON 文件，不接受数据库 URL、原生整包或角色授权作为命令参数。计划文件样例见 [project-initialization-plan-v1.json](../examples/project-initialization-plan-v1.json)，其中身份与业务项目仅为占位；必须换为实际已登记、由安装操作者明确选定的范围。

| 动作 | 输入与结果 |
|---|---|
| `prepare <plan.json> --out <new-request.json>` | 只读实际身份和未关联项目条件，导出完整冻结请求，不创建项目 |
| `initialize <request.json>` | 先只读恢复精确原回执；只有明确不存在原记录且新建开关开启，才沿原内核同事务初始化 |
| `record <request.json>` | 只读确认同一 scope、作者与完整原命令的历史回执 |
| `migrate` | 显式执行这一项独立迁移；要求新写开关开启，不自动安装其他 schema、登记身份或授权 |

prepare 的计划必须含稳定 initializationId、项目标题、范围说明与计划集数。导出物包含实际 binding、完整原 command、commandDigest 和 requestDigest；原 bindingDigest 也继续核对。scope／command／binding 不一致、任一摘要改变、未知字段或版本均不能作为原请求载入。

摘要只用于保持原命令和来源一致，不是签名、授权或已经保存的证明。真正新建时仍沿核心 Installer 重新读取实际登记与未关联条件；文件中的原生身份描述不能替代真实注册表。

## 独立配置与旧回执

环境在第一次异步读取前捕获，只使用：

- CAMERY_TENANT_ID：明确的当前安装租户；输入文件的 tenantId 必须一致。
- CAMERY_PROJECT_INITIALIZATION_DATABASE_URL_FILE：独立安装连接的密钥文件；沿既有普通文件、大小与数据库 URL 协议边界读取。
- CAMERY_PROJECT_INITIALIZATION_ENABLED：严格 0／1，默认 0；控制新的初始化及显式迁移。

不回退到普通应用、reader 或 adopter 凭据；显式 plaintext CAMERY_PROJECT_INITIALIZATION_DATABASE_URL 被拒绝。输出和错误不打印数据库 URL、密钥内容、SQL 异常或原文件正文。此连接由受信安装者提供，本轮没有扩权或生成角色。

prepare 与 record 不要求开启新写。initialize 首先调用原 record；只有原内核明确返回 NOT_FOUND 且 operation 为原回执缺失，才进入开关及新建分支。缺表、存储错误、旧记录损坏或命令冲突均不降级新写；新建核心还会在原业务锁内再次恢复原记录。关闭新建开关后，仍可恢复已经提交的原 ACK，不能把“未找到”直接当作“上次没有保存”。

## 文件及未知结果边界

计划文件最多 8 KiB，完整冻结请求最多 32 KiB。读取使用已打开句柄的普通文件属性和实际最多 limit＋1 字节，完整 UTF-8／JSON 解析前检查实际长度；不截断后续字段或以首段代替原体。

导出先重新捕获完整请求，再计算 pretty JSON 的实际 UTF-8 字节数；通过后以 wx 新建、写入、sync、close。既有输出路径不会覆盖，也不删除用户文件。失败可能留下尚未确认完整的新文件，CLI 不会宣称已完整导出；后续载入仍须符合完整格式及摘要。原计划文件不改动。

初始化结果失去确认时，保留原 request 文件，以 record 或同一原文件继续；不因缺少标准输出就改 initializationId。CLI 不隐藏重试、重做模型或自动修补来源，数据库池在结果输出前关闭；错误不宣称原事务一定没有提交。

## 分发与当前状态

服务器构建配置新增独立 project-initialization-installer.mjs，显式复制单项迁移到 bundle 同级的 project-initialization-migrations 目录，以匹配源与打包后的 import.meta.url。普通 API／worker 入口不启动该程序，基础 versioning 与 identity schema 仍需既有部署先提供；没有运行时自动扩权或迁移。

本轮代码与 TypeScript／JavaScript 纯源码审阅未发现明确可行动问题；没有实际生成 dist、检查安装包、读取用户文件或连接数据库，不能据此宣称 CLI、构建、迁移或未知结果恢复已经通过运行验收。

向导已能[填写并导出初始化计划](project-initialization-plan-ui-phase1.md)，计划契约与安装端共用；向导实际写入入口尚未接入，原浏览器 21 类 pending 保持。未提交推送、未启动服务、未创建真实项目，完整阶段 1 仍继续开发。
