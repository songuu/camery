# T1.9 版本比较工作台接线

2026-11-24 阅读接续：[完整大对象页内字段对照](versions-complete-field-read-phase1.md)复用原完整值分块读取，延迟值也可明确读入后按原预算列字段差异；不产生新的可采用单位。仅源码开发，未运行测试、验证或 CI。

2026-11-23 追加：原对象字段差异浏览见[字段差异开发记录](versions-field-diff-phase1.md)。这是原 JSON 的只读展示，不产生新的可局部采用单位。

本轮把现有 `SharedCandidateApplication` 接入可选 HTTP 和“版本对比”页面，继续 v2.1 T1.9 / AC-VERS-07 的跨来源消费。源码开发不代表运行验收：按用户当前指示，未运行测试、验证、数据库安装、浏览器、模型或 CI，未提交推送，也未启用此服务。认证安全专项、角色管理及外部验收后补，既有会话、来源、锁与采用约束保持。

后续追加的明确采用/拒绝、原动作回执和 screenplay 四账交接页面见[候选决定接线](candidate-decisions-phase1.md)。下文的“没有新增采用/拒绝入口”仅描述首批比较/局部准备切片；新决定能力有独立默认关闭开关，原来源与锁约束不变。

## 公开契约与现有权威

新增 `@camery/ir/shared-candidate-http` 仅定义能力与地址包装，不改变既有 v1 / v2 候选协议。`SharedCandidateModule` 委托共享应用，不能从 HTTP 正文注入租户、用户、数据库、完整快照或来源证明。

统一路径 `/api/v1/projects/:projectId/shared-candidates`：

| 路径 | 方法 | 契约 / 行为 |
| --- | --- | --- |
| capabilities | GET | 当前配置、已接来源及局部准备能力 |
| catalog | POST | 原 SharedCandidateCatalogQuery；精确双版本、筛选与实时目录头 |
| candidate | POST | candidateId + sourceKind + 双版本；真实来源详情及原子单位 |
| evidence | POST | 地址 + 原 EvidenceQuery；operations / differences / issues / warnings 完整行分页 |
| compare | POST | 原 CompareQuery；head / candidate / 已确认的真实 base 双方比较 |
| value | POST | 原 ValueQuery；完整大对象的 JSON UTF-8 字节页 |
| selection-preview | POST | 地址 + 原 WorkbenchSelection 命令；现有原生预览，不创建持久候选 |
| selections | POST | 同一原命令；经原事务准备独立局部候选 |

读取型 POST 只传选择器，不产生业务写入或模型调用；它们沿用 `project:read`。两条局部操作路径沿用 `candidate:write` 和默认关闭的 preparations 开关。selections 另要求唯一的 `Idempotency-Key` 等于命令 applicationId。没有新增采用/拒绝/解锁入口；页面的准备动作不能冒充定稿、四账交接或正式采用。

响应保留 `{data,requestId}` 包装，总体最大 960 KiB；命令最大 32 KiB，再由核心按原有 16 KiB / 最多 500 个选择操作限制。v2 原有完整总数、来源摘要、双版本与游标继续生效；传输层不直接序列化可信 readBundle，也不扩大 v1 的 500 差异限制。

## 工作台交互

先读取 capabilities，未配置时显示待接入，不继续内容请求。已配置后，从真实 WorkbenchState 取得 snapshot/write 双版本，再读跨来源目录。目录的 unchecked 只代表待读取来源，不能当成已确认 current；详情仍经原来源应用。页面区分 manual / development / outline / screenplay / unmanaged、真实状态、来源阻塞和采用原子单位。

比较支持正式 head、候选 preview 与该候选真实 prepared base。差异按页查看，issues / warnings / operations 单独分页，不用第一页当完整报告；基线变化时要求重新读取，旧页不拼入新版本。跨 schema 或来源能力缺失保持明确失败，不用当前 head 猜测旧基线。

小值显示完整 inline JSON。大值通过用户明确操作取完字节页，核对地址、双版本、顺序 offset、摘要、长度、UTF-8 与 JSON 后导出；不截取前缀冒充全文。浏览器有本地资源上限，超限明确提示，不改变服务器真实总量或完整值引用。

局部准备只允许原应用标为 selectable 的操作 ID，仍按原始顺序和完整读依赖形成新候选；不裁剪 Outline、整集剧本、锁、拆并、迁移或嵌套来源。预览固定一份 applicationId、changeId、双版本与选择列表；明确点击准备后才保存，原候选不改写。结果未知时保留原身份与正文，只显式重试原命令，不重新预览后偷偷换 ID。真实原生失败回执和成功准备分开展示，生成候选仍不等于采用。

隐藏页签停止新读取，项目/会话切换卸载旧页面。待处理准备命令另有不含凭据的外壳内存副本；401/403 保持原清理行为，旧命令仍可显式导出或移除，处理前不打开新的版本准备页面，不跨身份/项目自动重投。关闭窗口会丢失内存副本，不承诺自动持久保存。

## 显式部署组合

`CAMERY_SHARED_CANDIDATES_ENABLED=1` 才启用，依赖同租户 ProjectHost 配置；`CAMERY_SHARED_CANDIDATES_PREPARATIONS_ENABLED=1` 才开放局部准备，两者默认均为 0。

独立目录连接使用 `CAMERY_SHARED_CANDIDATES_CATALOG_DATABASE_URL` 或 `_FILE`；可选 Outline / Screenplay 来源分别使用同前缀的 `OUTLINE_DATABASE_URL[_FILE]` / `SCREENPLAY_DATABASE_URL[_FILE]`。缺来源适配器时不降级来源。reader / adopter 沿用已有 ProjectHost 配置，组合仍调用原 `createSharedCandidateRuntime`，不移除其既有连接、角色或来源边界，不自动迁移、授权或初始化正式内容。

main 负责创建及释放新增宿主；失败沿用原资源清理。新配置读取与启动组合代码均未执行，真实环境是否具备这些表、角色和来源尚未确认。完整 T1.9 与阶段 1 继续保持未验收。
