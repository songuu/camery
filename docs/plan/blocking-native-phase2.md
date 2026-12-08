# T2.7 BlockingPlan 原生存储与候选接口

本轮完成以下源码接线。没有运行、数据库或人工采用证据。

后续源码进展：布局页面的正式准备、完整原请求恢复和人工审阅导航已接入，见[正式页面记录](blocking-native-workspace-phase2.md)。下方待办保留本记录写入时范围；镜头正式取用与运行验收继续。

## 原生身份与历史

- v09 新增可选、无默认值的 `blocking_plans` 集合及编辑类型。旧包缺省仍保持原正文／摘要；仅首次明确添加时出现集合。
- 每场一个活动布局身份，修订由 native engine 递增版本；布局不能把同一身份移动到另一场。单份完整计划 512KiB，集合最多 1000 项／8MiB。
- 嵌套 CameraPlacement 纳入 native identity owner 与历史 ID。原机位在同一布局中可保留身份修订；删除后不能复用或迁入另一布局，不能与正式对象、地点站位或其他机位冲突。
- 新增机位还须拒绝当前及历史 ChangeSet／operation ID。该规则补足了嵌套机位不经过直接 add/reserve 的路径，不改变旧 schema 的顶层操作规则。
- `blocking-source.ts` 统一读取完整场次／父集／节拍／四类台词／角色、固定导演阐述、场景根／地点、全部同根视图与实际资产声明；原上下文读取和 native history 使用同一成员计算。
- `source-history.ts` 抽取 owned immutable revision 事件流，包含删除 tombstone、同版本／同快照矛盾、身份迁移、已知 snapshot 及 v09 升级边界。它只提供历史来源成员，不合成正式包。
- `blocking-history.ts` 核原时点的完整 source readSet、view／asset 成员和人物版本，并继续证明其固定导演阐述自身的原剧本来源。即使当前导演对象已修订或移除，也不借新版本证明旧 pin。
- 中央历史断言覆盖 native submit／adopt／restore；持久化仍先读取实际 owned history 再恢复。没有新增 SQL、迁移或权限操作。
- 当前 source 变化产生 `STALE_BLOCKING_SOURCE`，保留旧 pin；正式对象目录、历史查询、场次／分集 owner 和 readSet 关系已包含布局对象。

`contextDigest` 保留准备时的原上下文标识；native 历史证明的是实际对象成员及版本，不把该字段单独当作旧全包 SHA 或媒体可用性证明。

## 完整候选与原请求

- `blocking-native-prepare.ts` 提供单个完整 create／revise 操作，指令包含布局、确切场次／导演／场景根 pin、双版本和原 contextDigest；不接收 caller head／history／author。
- Project 重读实际 head 和完整 BlockingContext，匹配原上下文摘要，再编译单个 add／replace。完整 source readSet 包括导演及所有派生视图／资产声明；修订另固定原布局版本。
- 现有 native engine 决定全局／退休 ID、锁、历史和采用。没有自动拆选或修改剧本、镜头及图片绑定。
- `POST /api/v1/projects/:projectId/direction/blocking-candidates` 明确准备，先查原 applicationId／命令摘要／actor／target 的实际意图，再处理新准备；原意图重放不生成替代请求键。
- `POST .../direction/blocking-candidates/read` 只读恢复实际原意图／候选，不 finish 未确认写入。完整请求预算 256KiB，完整响应 960KiB。
- SDK 接入两接口并绑定原 applicationId、原生项目／双版本、单布局操作、contextDigest、场次及完整布局正文。实际候选仍交给既有人工审阅／采用通路。

## 完整审阅绑定补充（2026-11-26）

- `blocking-native-match.ts` 为 SDK 和页面提供同一导演／场景布局候选匹配规则：candidate／adopted 必须有且仅有一项对应 add／replace 的完整差异，核新对象身份、正式递增版本、完整布局（含机位身份）、原上下文摘要和场次／导演／场景根 pin。
- 页面从固定原请求再核完整来源 basis／readSet／父集／地点以及修订前完整正文。旧布局修订不强迫其旧来源等于本次新来源，保留显式复用旧坐标的现有流程；after 必须对应本次冻结来源。
- prepared 或无预览的终态回执仍可沿原请求恢复状态；candidate／adopted 缺失完整差异不再作为已确认候选展示。lookup／prepare 均经过完整匹配后才交给常驻 owner。
- 宿主在实际 native 提交预演之后、保存新原意图之前，计算完整差异与外层／准备回执各一份问题及警告，总预算为 960KiB 减去 64KiB 元数据余量。超限明确返回 `INPUT_LIMIT`；导演阐述与布局共用此预算方法。原意图优先及只读不补写路径保持。
- 本批两面只读源码审阅未发现明确问题；没有运行测试、验证、类型检查、构建、CI 或实际请求，运行与人工采用效果未知。

## 当前剩余

布局页面的正式候选固定／提交按钮、完整原请求文件恢复、原候选审阅导航和正式镜头机位／参考图取用仍需接入。当前俯视编辑页继续保存本地草稿，不会因新增接口而自动写入或采用。T2.7 尚未完成。

本轮仅开发与只读源码审阅，修复机位与 ChangeSet／operation ID 的冲突缺口；按用户要求未运行测试、验证、类型检查、lint、构建、CI、SQL／迁移、脚本、服务、浏览器、真实配置／凭据／媒体／模型／预算请求或 Git 操作，未提交推送或实际采用内容。认证、安全专项及运行验收后补。
