# T2.2 选中原归档进入原生候选

2026-11-25，接续[项目素材文件记录](anchor-casting-materialization-phase2.md)。本批提供候选准备 HTTP、SDK、原生三操作编译和现有采用流程接线的源码；尚未实际创建候选、发布图片或采用。后续已补[页面选择与完整原请求恢复](anchor-casting-selection-workbench-phase2.md)。

## 固定原请求与完整候选

[公开命令](../../packages/ir/src/anchor-casting-selection.ts)最多 32 KiB，包含 applicationId、原生 projectId、当前 snapshot/write 版本、完整原 materialization command、拟用 lockId 和人工锁定理由。调用者固定 Asset／lock 身份以保持原体重放，change／operation 身份由现有 Project host 生成。请求不能提供文件路径、文件回执、native head 或私有采用证据。

[原生编译器](../../packages/ir/src/anchor-casting-native-prepare.ts)只使用实际准备记录、当前 adopted v0.9 包及真实物化回执。它要求原生成 readSet、原目标和根／原根锁版本仍匹配，拒绝已有覆盖目标 asset 的锁，不解锁、不改选其他目标。新身份不能占用现有原生身份。

候选含不可拆分的三项变更：新增 ready 图片 Asset、替换原目标 asset 引用、锁定该引用。目标的其余内容保留；版本递增、当前权限、冲突和锁归属仍由版本引擎裁决。生成 Asset 的 consent_ref 保持 null，文件存在不代表法务签核。

## 准备与人工采用

[ProjectApplication](../../packages/server/src/projects/application.ts)新增 prepareCastingSelection，HTTP 为 `POST /api/v1/projects/:projectId/anchors/casting-selections`，Idempotency-Key 必须等于 applicationId。先恢复原 intent，再检查新建配置与当前版本；同一 applicationId 换体拒绝。实际归档读取与文件发布不持 native／task 锁；准备仅创建现有 managed manual 候选，不能自动采用。

[宿主适配器](../../packages/server/src/anchors/casting-native-selection.ts)只从实际原准备／launch／completed matched archive 物化文件，并把完整原 command、文件回执和候选 base 包摘要保存到私有 intent。公有通用 manual command 不能注入该证据，通用 operation selection 拒绝拆开这组三项操作。

人工采用沿用现有 adopt／shared-candidate 决策入口。守卫在调用者的同一数据库事务中、native project 行锁之前，读取实际原准备／launch、completed archive journal、归档元数据、不可变 base snapshot 与完整 native request，重新编译并逐体匹配，再从当前安装素材根实际读回文件／SHA。它不开第二事务、不持 task 锁、不发布文件、不调用模型。

来源不可用时拒绝新的采用；已提交决策回执与版本引擎的已 adopted 历史确认恢复路径保留。直接／共享审阅均把此候选操作标为不可摘取，共享内部证明绑定该标记；缺少采用 host 时直接详情也标来源不可用。拒绝候选不删除已发布文件。文件和数据库没有跨资源原子提交，也没有自动回收或断电持久性承诺。

## 部署与共享审阅

API 新建选择默认关闭：`CAMERY_ANCHOR_CASTING_SELECTIONS_ENABLED=1` 还需 `CAMERY_ANCHOR_CASTING_ASSET_ROOTS_FILE` 指向最多 1 MiB 的完整 CastingReferenceFiles JSON，精确配置业务／native project 素材根。禁止直接 JSON 环境值或默认目录。开启信息只对有精确根映射的 catalog scope 返回；保留根而关闭新建时，原候选仍可通过采用守卫。

main 同时向直接 Project host 和共享审阅 workbench 注入同一适配器。共享 adopter 的源码权限声明按启用状态增加最小列级 SELECT：preparations／launches 原记录、media_archives 元数据和 durable.steps 原 archive 证明；额外需要两个 schema 的 USAGE。没有新增写权限、整表 SELECT 或媒体 bytea 读取。此处仅变更可选声明；实际部署授权未执行。

[SDK](../../packages/web/src/api.ts)提供 prepareAnchorCastingSelection 和后续新增的 readAnchorCastingSelection，捕获并绑定原 scope、author、command 和候选 base 回应。[页面选择／原请求恢复](anchor-casting-selection-workbench-phase2.md)使用实际原图和完整冻结命令，正式采用仍交现有版本审阅。

## 当前证据边界

本批仅源码开发与只读源码审阅；未运行测试、验证、类型检查、lint、构建、CI、SQL、CLI、服务、worker、浏览器、实际配置／凭据／媒体操作或网络请求，未提交推送。真实运行、并发、文件、部署权限和采用行为均未知。认证／安全专项、编辑器验收、法务签核及设计伙伴确认继续后补。
