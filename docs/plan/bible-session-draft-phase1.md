# T1.2 · StoryBible 审阅会话草稿恢复

2026-11-24 接续 v2.1 阶段 1。本轮仅源码开发；依用户要求不运行测试、验证或 CI，认证和安全专项后补。

## 切换记录后继续审阅

原 CandidateReview 在提取记录切换时重建，未保存分组、改名、关联勾选与拒绝理由随局部 state 丢失。本轮由原 BibleWorkbench 保留会话 Map，离开尚未审阅的原候选时留下当前 BibleDraft、待合并勾选 ID、拒绝理由和阅读分区，返回原记录时克隆恢复。

尚未填完的名称、当前引用到拒绝实体的关联、原空白及不完整决定均原样保留；恢复不用确认 schema 归一化，也不自动移除关联、合并同名实体或替用户完成审批。具体原条目仍可用已有完整索引定位。恢复提示明确它是未保存草稿，原确认仍须逐项满足原条件。

## 原候选与来源绑定

草稿键与 CandidateReview React key 共用函数，固定实际 runId、摘要字段 candidateDigest 与原候选 digest、原 documentId／kind／format／revision／sourceDigest／originalDigest／totalCharacters，以及实际 reviewDigest。只有 review 为 null 且摘要指向实际候选时缓存和恢复，避免旧本地决定替代已存 confirmed／rejected。

runDigest 是原 DTO 的可选增补字段，缓存键以已有稳定 runId、候选与冻结源身份为准；旧读取结果随后补齐 runDigest 不重挂编辑稿。原记录展示、来源阅读、运行导航和服务端摘要语义保持，未把这一会话键当作新授权或来源证明。

来源变旧后原人改仍保留，保存继续原 stale/current 条件；新来源、新候选或新运行不套另一份草稿。实际已存审阅仍从原 decision／reason 初始化，不从旧 cache 取决定。

## 会话生命周期

Map 由原 App 的 generation／project key 下 BiblePane／Workbench 持有，身份或项目会话销毁时一并丢弃，无浏览器持久化、文件、后台写入或新增 pending。索引定位及冻结引文仍沿原接口，不在恢复时触发网络、模型、确认或拒绝。

界面提示当前会话切记录可续做，刷新、退出或切换身份／项目后不保留本地草稿。恢复阅读分区与当前分组选择，DOM 焦点仍由用户明确索引定位，避免重放旧滚动。

## 执行状态

未运行测试、验证、类型检查、构建、CI、浏览器、服务、数据库或模型；未实际切换恢复、合并实体、保存审阅、提交或推送。运行表现、编辑器验收、法务签核及设计伙伴确认仍后补，不据此判阶段 1 完成。
