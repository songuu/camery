# T1.6 节拍来源与已登记引文编辑

2026-11-23：源码开发记录。按用户要求，未运行测试、验证、类型检查、lint、构建、脚本、SQL／数据库、浏览器或 CI；未提交推送、未启动服务或实际读取接口。认证安全和外部验收后补，不判完整 T1.6 或阶段 1 验收通过。

## 实际证据范围

接续[节拍编辑](screenplay-beat-editor-phase1.md)、[原生引用选择](screenplay-reference-editor-phase1.md)及[钩子／首集模块](screenplay-structure-editor-phase1.md)，补齐原 beat.origin.citations 的编辑与实际来源选择。原 inspectScreenplayDraft 要求引用原文存在于对应 reference.quotes 的某个已登记片段中；reference.text、目录 path 或模型摘要不能代替这个依据。

新增两个沿既有 project:read／screenplay:read 的 POST：

- `/api/v1/projects/:projectId/editorial/screenplay/citation-catalog`：从原 preparation.context.references 按 ID／path 搜索，固定每页 20 个实际来源。返回原 referenceId、path、资料类型、quotes 数量、资料正文 UTF-16 长度和完整 referenceDigest；正文长度不是正文已读取证明，目录不返回替代引文。
- `/api/v1/projects/:projectId/editorial/screenplay/citation-quotes`：按真实 referenceId／expectedReferenceDigest，从原 quotes 数组每页读取最多 20 条完整原证据。每条至多 2000 UTF-16 单元，不裁剪正文或用摘要补足；保留重复原片段及实际 index，每条摘要绑定 referenceDigest／index／quote。

两者复用原 source helper，固定 candidate 变体，绑定原 candidate／preparation／context／report 四摘要与原作用域。来源摘要对完整原 reference 计算，不仅摘要 metadata。游标绑定 tenant／project／candidate、原 preparation／report、当前 user／session，以及实际目录摘要或 referenceId／referenceDigest，跨来源或搜索不能续用旧页。原仓库读重放和授权保留，无新 SQL、表、迁移、数据库池、写开关或认证流程。

公共返回区分 frozen_context_metadata／selection_only 和 registered_quote_evidence／citation_evidence_only。浏览器另核完整 scope、原四摘要、真实 referenceDigest、连续 index／分页总量，并逐条重算实际 quote SHA。没有登记引文时保持空目录，不据资料正文长度猜测可引用片段。

## 同一节拍的人类选择

ScreenplayCitationEditor 由原编辑器在当前实际节拍中挂载，scope／客户端／来源窗口／目标 beatId 变化重挂。disabled／页签隐藏／父预览或 frozen pending 时取消请求、清读取页；跨窗口或目标节拍的晚响应不能替换当前目录。目录及证据均需明确读取，不自动查询或复制。

- 从实际目录可明确增加 adapted 或 inspired 归属，quote:null；不伪装成带原文引用。
- 从已核完整原证据可明确增加 quoted 引用，复制原片段，不自动生成或改写文字。
- 原引用的 relationship 和 quote 可继续编辑，也可明确设 null 或逐项移除；空串不自动变 null，quoted 缺引文明确提示，正式规则仍由原预览判断。
- 保留原顺序、重复来源与重复引文，逐 index 移除，不批量去重、换来源 ID 或删除其他项。每节拍最多 64 条引用，超限拒绝发布。

所有修改仅回原 ScreenplayDraftEditor.update 的完整 1 MiB 内存草稿，保留最近 20 步撤回，并沿原 changeEditor 使旧预览／问题目录／保留理由失效。原 19 类 pending、未知原命令、原生采用与定稿锁保持，不自动预览、保存、调用模型、修改源资料或创建正式对象。

完整 JSON 与原引文查看保留。来源当前性、改编归属、大纲覆盖与逐字引文匹配仍须原审稿和后续正式入口独立判断；选择成功不表示保存、采用或法律权利已确认。搜索、分页、Unicode、取消、64 项上限和实际审稿的运行证据待后补。
