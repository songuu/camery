# T1.10 正式项目初始化内核

日期：2026-11-23。状态：受信安装端源码开发，接续[当前项目工作向导](project-guide-phase1.md)。按用户要求未运行测试、验证或 CI；认证安全专项和外部验收后补。

## 当前交付与安装边界

新增 ProjectInitializationInstaller，为已有业务项目的正式内容初始化提供 prepare／initialize／record 内部入口。本轮没有接入 HTTP、main、普通项目 runtime 或向导按钮，也没有创建、授权任何业务项目、用户或角色。已有工作向导仍只读当前项目，不冒称已经能创建正式项目。

现有 ProjectIdentityRegistrar 负责受信安装登记，普通项目运行角色只读身份映射且不能 INSERT 原生项目。新内核沿这个边界单独使用安装端连接，不给既有 reader／adopter 扩权，不通过普通应用请求传入数据库凭据或整份原生快照。租户和人工身份必须已经登记；业务访问权由既有部署体系提供，本类自身不产生授权。

后续已接[独立受信安装命令](project-initialization-installer-phase1.md)，支持完整准备文件、原体初始化与只读回执恢复；HTTP 和向导写入入口仍待接。不能把内部方法及尚未安装的迁移，写成完整新建项目或完整 T1.10 已交付。

## 准备、命令和空模板

prepare 从真实业务租户、指定 user 主体及不可变原生身份映射读取来源，确认目标业务项目尚未关联正式内容，再返回固定 template 和 bindingDigest。普通业务 subjectId 与 nativeActorId 分开，不按用户字符串猜原生身份。

命令严格包含 initializationId、原绑定摘要、项目标题、范围说明与计划集数；不接受原生 actor／tenant／project ID、任意 IR 内容或角色配置。scope 和命令都在异步前捕获；计划集数限定 1–100，原文不自动裁剪或补内容。

固定 studio-fiction-empty-v1 构造完整 v0.8 空模板：只有项目元信息和初始 adopted revision 1，所有正式内容集合为空，rights_status 保持 unknown。这里的 adopted 只表示空基线的版本状态，不代表故事、人审、来源权利或法务通过。

原生 scope 的三类数量必须等于实际快照，因此均为 0。请求的计划集数保留在不可变命令及初始说明中，不把计划的 10 集伪装成已经存在的分集；后续真实大纲采用再形成分集及实际数量。

## 同一事务创建

初始化使用既有 projectCommandTransaction。锁键与 ProjectIdentityRegistrar 的业务项目 advisory lock 一致，防止两条受信登记路径对同一业务映射并发争抢。

1. 先读该 scope／initializationId 的实际原记录，核原作者和完整命令摘要；命中时恢复原历史回执。
2. 新命令才读取和固定已有 tenant／user 映射；tenant KEY SHARE 与实际 actor 二次 KEY SHARE 及值对照避免两读间变化。旧项目已有绑定而无对应原记录时明确冲突，不能覆盖或重置。
3. 同一 PoolClient 依次写原生初始 project／snapshot／历史、业务项目关联和初始化 journal，然后重读实际原记录；全部由外层一次提交或回滚。

VersionStore 抽出 initializeState 复用原初始化主体，原 initialize 的事务及相同基线重放语义保持。新增 initializeNewInTransaction 借用调用方客户端，不另开事务、不提交或释放连接，并要求 INSERT 确实创建了新原生项目。ID 碰撞即拒绝，即使已有快照看起来相同，也不把未登记的既有对象接管为新初始化。

新 ID 仅由受信分配器在确认无原记录后产生；未确认提交后的重试优先读 journal，不分配替代身份或覆盖新 head。

## 不可变原回执

新 journal 以 tenant／业务 project 为主键，一项目只保存一次初始化；实际 initializationId、subject、完整命令摘要及记录摘要单独保留。复合 FK 指向原业务项目映射，不引入另一套项目身份事实源。

record 与 initialize 的历史回放都核完整记录、原绑定和命令摘要，并 JOIN 实际业务映射、原生项目的 initial_revision 及该初始 snapshot。回执中的 native project／package／tenant 与实际持久值一致，原快照 SHA 及按原命令重建的固定模板 SHA 也须一致。

原生 head 后续推进不会把历史回执中的初始 revision／writeVersion 1 换成当前版本；原记录证明缺失或损坏时明确失败，不以“缺记录”断言没有提交，也不借当前空项目补造原回执。不同 initializationId 或同 ID 不同正文均不能重新初始化已有业务项目。

## 迁移与后续

新增独立 project-initialization-migrations/0001-project-initializations.sql 及 migrateProjectInitializations，保留既有身份和版本迁移原文与校验和。新迁移有独立锁及版本／checksum 记录，只由显式安装调用；没有运行时自动建表、扩权或启动服务。

本轮 TypeScript、事务与 PostgreSQL 纯源码审阅未发现明确可行动问题；最后收紧的新 ID 必须创建语义纳入收尾审阅。源码结论不代表真实数据库、并发提交、断线恢复、迁移或界面初始化已通过运行验收。

未运行测试、验证、类型检查、lint、构建、检查脚本、Git、SQL、数据库、迁移、浏览器、模型或 CI；未提交推送、未注册身份或创建真实项目，未给普通应用增加权限。完整阶段 1 仍继续开发。
