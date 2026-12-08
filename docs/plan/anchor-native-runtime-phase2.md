# T2.1 原生版本引擎与候选提交接线

2026-11-25，接续[原生协议与纯准备](anchor-native-phase2.md)。本文描述新增源码接线，未执行运行验证。

## 包与版本引擎

根 `StoryboardPackage`／`ChangeSet` 联合加入 v0.9，`SCHEMA_VERSION` 指向 `0.9.0-draft`，`EditableCollection` 包含 anchors、anchor_views、anchor_bindings。原 v0.8 定义移入 [legacy/v08-schema.ts](../../packages/ir/src/legacy/v08-schema.ts)，它的包、ChangeSet、相邻转换及旧常量保持独立；v0.9 从该旧定义扩展，避免反向导入根联合造成初始化环。

根规则入口为 v0.9 分派完整原生规则；版本引擎识别 v0.8→v0.9 相邻升级。升级继续使用既有独占 ChangeSet、精确快照、项目级人审和无其他活动候选约束。项目初始化模板仍明确建立 v0.8，不因最新常量变化自动升级已有或新建项目。

新增 [anchor-history.ts](../../packages/versioning/src/anchor-history.ts) 在候选求值与初始版本状态入口读取真实原生对象历史：

- 按 collection／ID／version 找到确切的旧根、旧派生视图、旧资产和旧取用目标；缺失历史或同一版本存在矛盾值时拒绝。
- 使用原 Asset 记录确认旧媒体声明、类别与 SHA-256；派生视图的类别来自它引用的确切根版本，不借用当前新根的声明。
- 根 ID 不能改变类别，派生视图 ID 不能迁移至另一个根，绑定 ID 不能改成另一个目标身份。
- 保留真实旧版本引用及 stale 事实，不重绑、不删除、不发起生成。只证明版本事实与声明匹配，不探测磁盘文件或授予素材许可。

原有锁、ID 退役／复用、读版本、快照和写版本并发约束，以及最终采用仍由既有引擎负责。历史目标的场景／集段／rendition 归属不能从当前目标猜测：只有 target 确切匹配当前对象版本时，绑定才能随当前对象进入窄 scope；否则使用项目范围处理。

## 实际服务端与 SDK 入口

新增 `POST /api/v1/projects/:projectId/anchors/candidates`，位于已有 ProjectModule；SDK 为 `ApiClient.prepareAnchorCandidate`。输入 schema 位于 [anchor-native-http.ts](../../packages/ir/src/anchor-native-http.ts)：

```json
{
  "applicationId": "anchor-edit-original-command",
  "expectedProjectId": "01ARZ3NDEKTSV4RRFFQ69G5FAW",
  "expectedSnapshotRevision": 12,
  "expectedWriteVersion": 19,
  "edit": {
    "kind": "create_anchor",
    "value": {
      "id": "01ARZ3NDEKTSV4RRFFQ69G5FAV",
      "kind": "character",
      "label": "角色根锚点",
      "description": "本次人工整理的形象说明",
      "asset": null
    }
  }
}
```

以上仅为格式示意；原生 expectedProjectId、快照／写版本及新对象 ID 必须来自调用方实际上下文与分配，示例不对应已保存数据。`Idempotency-Key` 必须唯一出现且与 applicationId 相同。完整命令预算现为共享的 524,288 UTF-8 JSON 字节，包含后续可选 retainedSources；exact route 的 Fastify bodyLimit 与契约一致，不截断完整命令。

命令不能提供作者、整份原生包、版本存储、身份映射或授权回调。应用先使用既有 principal／项目权限与真实身份映射读取正式 head；只有 v0.9 可以准备锚点编辑。首次请求执行纯准备并通过原 `submitChangeSet` 求值后，写入原 manual 候选命令日志，使用原 `finishCandidate` 的提交与原子回执路径。

摘要绑定 `anchor-edit` 动作、完整命令、actor、业务 scope 和原生 target；相同 applicationId 先恢复原日志与原回执，不因重试分配新的对象变更。不同内容或身份复用相同 key 冲突。实际提交失败、并发冲突和未知结果继续沿原日志处理；不要用新 key 自动替代结果未知的旧请求。

返回原 WorkbenchCandidateDetail。SDK 核对 managed/manual、项目、applicationId、原 baseRevision 与 baseWriteVersion；不会把提交候选解释为正式采用。采用／拒绝使用已有工作台 candidate API 和独立人审权限，根锚点与派生视图采用使用项目 scope。没有新增认证机制或自动采用。

## 阶段 1 读取与映射接线

- Workbench state／snapshot、趋势原生来源、正式大纲元信息加入 v0.9；项目历史 reader 使用完整最新集合定义，能够读取锚点及现有 typed ledger 记录。
- development／outline／screenplay 的原生映射与保存请求支持 v0.9，旧版本的可选 schemaVersion 和旧默认值保留；通用 v0.9 ChangeSet 不额外强加 500 操作上限，原人工 HTTP 命令仍使用自己的既有预算。
- typed continuity package／ChangeSet 共用明确的 v0.8／v0.9 联合，四账来源、原采用证明、历史回放和下集读取识别两版；来源全包仍保留新集合。
- 项目读取投影表达锚点资产、根、目标和精确取用关系，保留 pinned version、currentVersion 与 stale；旧 target 不从当前对象推导窄 scope。
- web 原创采用、大纲采用和四账阅读的 schema 能力分支接入 v0.9。

## 尚未交付

后续[页面接线](anchor-native-workbench-phase2.md)已加入根候选提交、原命令保留与文件恢复、实际候选差异接续及独立升级审阅，[原生目录与编辑](anchor-native-catalog-phase2.md)已补历史分页、根修订、派生／取用编辑，[使用与影响](anchor-native-usage-phase2.md)已补完整受界声明路径与候选影响。旧版本明确继续使用、试镜候选、锁定根版本后的实际派生生成和费用回执仍待推进。

本批没有新增 SQL 或依赖，没有启动服务、数据库、模型或浏览器，没有执行测试、验证、类型检查、lint、构建、schema 生成或 CI，未提交推送。源码经过只读审查并修正发现的路径／请求预算问题；运行、兼容性和持久化验收均未证明。
