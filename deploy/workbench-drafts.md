# 作者草稿与个人布局存储安装

对应 v2.1 阶段 2 的 T2.12／VCA-004/008。仅完成安装入口和分发源码；本轮没有执行下列命令，不表示数据库已安装、镜像已构建或页面已通过验收。认证与安全专项后补。

## 显式入口

API／worker 启动只装配 repository，不读取安装器凭据、不执行迁移或授予角色。独立安装器覆盖以下迁移：

| 版本 | 内容 |
| --- | --- |
| 1 | 作者正文稿与原保存回执 |
| 2 | 作者草稿发现 sequence／索引 |
| 3 | 个人布局与布局回执 |
| 4 | 作者稿与原生候选的固定关联 |
| 5 | 明确归档／删除回执、删除标记与未来生成关联存储边界 |

第 5 版的表／FK 边界现已接工作台准备原关联生产者源码，详见[原关联记录](../docs/plan/frame-generation-link-phase2.md)；没有真实 LIN prepare／submit 生产者或执行历史验收。旧迁移文件及 checksum 不改。

已知待补的部署权限：Project runtime 借用 adopter pool，但现有 adoption role grant／verifier 尚未包含工作台 schema／表。不能只手工 GRANT 而不同时处理允许名单。认证和安全专项按用户要求后补，本轮没有修改角色函数或执行部署；不要把 repository 装配理解为已具备运行权限。

安装器使用与实际 Projects 存储相同目标数据库的独立安装连接，配置为：

```dotenv
CAMERY_WORKBENCH_INSTALLER_DATABASE_URL_FILE=/run/secrets/workbench-installer-url
```

文件为普通 UTF-8 文件，实际最多读取 8192 字节，允许结尾一个 LF／CRLF，内容为 PostgreSQL URL。安装身份须能在目标库创建／升级 `camery_workbench` schema 和迁移记录。CLI 不授予运行角色，不初始化项目、映射用户或变更正式内容；运行角色与后续权限验收独立处理。

普通 API、只读或采用连接配置不作为 fallback；直接 `CAMERY_WORKBENCH_INSTALLER_DATABASE_URL` 会被拒绝。连接 URL 和 secret 内容不进入命令参数、正常输出或错误日志。

## 源码与分发

仓库根目录、已安装工作区依赖时的命令：

```sh
pnpm --filter @camery/server run workbench:install --help
pnpm --filter @camery/server run workbench:install migrate
```

构建交付后的命令：

```sh
pnpm --filter @camery/server run workbench:install:built migrate
```

构建产物须保持相对位置：

```text
dist/
  workbench-installer.mjs
  migrations/
    0001-author-drafts.sql
    0002-draft-discovery.sql
    0003-author-layouts.sql
    0004-draft-candidates.sql
    0005-draft-lifecycle.sql
  node_modules/ …实际运行依赖
```

`migration-files.json` 是源码安装器与构建复制共用的有序清单，构建内联清单并按原字节复制 SQL。不要单独搬走 `.mjs` 或调整 SQL 内容／换行；仓库为这些 SQL 声明 `eol=lf`，保持 Windows／Linux 的 checksum 一致。文件缺失或含 CR 时，在迁移事务开始前拒绝。

容器构建配置包含 `/app/workbench-installer.mjs` 与 `/app/migrations`，默认仍启动 API。相应环境和只读 secret 挂载就绪后，安装入口是 `node /app/workbench-installer.mjs migrate`；安装凭据不放入 API 常驻配置。

无参数、`-h` 或 `--help` 只打印用法，不读 secret、不建连接池。只有单个 `migrate` 动作才进入安装，没有启动时自动迁移或隐藏的验证／dry-run 模式。

## 事务、重复安装与结果

安装器复用 `migrateWorkbenchDrafts` 的单连接事务／advisory lock。先加载完整清单及 SQL，再在同一事务中核 `camery_workbench.migrations` 的连续版本与原 checksum，只追加未记录版本；未知版本、缺口或内容不一致均拒绝。旧 SQL 和旧 checksum 不改写。

迁移正常返回且连接池关闭后，CLI 才输出 `camery.workbench-installation-result/v1`，列出已记录版本，并声明运行权限、正式内容和调度均未改变。失败退出码为 1，不输出成功结果；连接中断或进程终止时不能仅据退出信息判断是否提交。保留迁移账本，用同一发布版本明确重跑，沿已有 checksum 恢复；不要删账本或改旧文件绕过冲突。

本轮未执行 CLI（含帮助命令）、SQL、迁移、构建、服务或请求；实际安装、并发、部署和人工页面验收后补。源码范围见[作者草稿记录](../docs/plan/workbench-drafts-phase2.md)。
