# T1.6 已有编剧生成记录阅读与交付候选入口

承接[编剧生成内核](screenplay-phase1.md)与[原编剧记录阅读](screenplay-records-phase1.md)，将已经保存的 generation run、生成结果和实际 delivery 接到正式分集页。本轮仅开发及阅读源码；按用户要求不执行测试、验证、类型检查、lint、构建、数据库、迁移、浏览器、模型、网络或 CI，不提交推送。

## 原记录与真实来源

新阅读端口复用 `PostgresScreenplayGenerationStore.read`，沿原历史来源、生成候选、模型 profile、delivery 与实际 preparation 绑定读取。再以原 `captureScreenplayGenerationProgress` 校核完整不可变进度，不将普通 candidateId 或猜测任务 ID 充当生成证据。

另调用原 `isCurrent` 对 run 的原始来源作本次捕获查询。`baseCurrentness:current/changed` 只是此次原基线观察；不是读后持续有效或可立即采用的授权。生成结果即使来源过期也保留，页面不会替换原来源、重新生成、准备或交付。

头部保留原 runId、作者、创建时间、run/context 摘要、native project、来源快照与 package digest、真实分集、原 generated model 的 call/connection/model/evidence 字段。`live_model` 是原记录字段，不扩大为当前实机连通、模型质量、实际账单或真人签核证据。

generated 或 delivery 为 null 表示本次进度没有相应记录；不意味着未曾调度或未曾发起外部调用。task、budget、human review、native adoption 和 handoff 均明确 `not_loaded`，不由 output 或 delivery 推导完成状态。

## 完整值与窗口

run、generated 和 delivery 分别保留完整原 JSON 引用，不把最大约 80 MiB 的 progress 聚合塞进 HTTP 响应。原 run 仍受 64 MiB、generated 受原 16 MiB 领域边界约束；单值下载最多 64 MiB，单块 256 KiB，响应最多 960 KiB。

reportDigest 绑定全部原值引用、原 run 与捕获来源状态。value 每次重读同一实际进度；新结果、delivery 或来源状态变化会拒绝旧窗口，要求明确重读，不拼接不同窗口。游标绑定当前 tenant/project/user/session、runId、reportDigest、section、原值 digest 和 offset。

前端仅明确读取完整原字节，核对连续 offset、原总量、SHA-256、严格 base64url 和致命 UTF-8 后提供原 JSON 展开／导出。原数组顺序不变，原记录 digest 与包含 digest 字段的完整值字节摘要分别保留。

## 交付后继续审稿

只有实际 delivery 非空时提供显式“带入原交付候选”操作，使用原 delivery.candidateKey.candidateId。操作仅设置既有原记录页的 candidate 输入及 candidate 变体；还须明确读取原报告头，不自动调用模型、投递、准备、审稿、定稿或采用。

新阅读面板按真实连接、generation、tenant、user、project 隔离。来源／run 编辑、隐藏或会话变化取消旧读取，旧响应不能写入新窗口。能力读取不占父业务锁；普通读取与已有人工准备／审稿／定稿互斥。原 13 类 pending 与固定挂载的写入面板保留，不新增冻结命令族。

## 接线与未执行边界

新增 `GET .../editorial/screenplay-generations/capabilities`、`POST .../header` 与 `POST .../value`，均沿原 project:read，只读 POST 请求最多 32 KiB。已有 EditorialOptions 可选接入 generation read/isCurrent；运行时复用原 pool 与已有 generation store，总运行时仍沿原默认关闭配置，不自动安装、授予或启动。

没有新增 SQL、迁移、生成宿主、调度任务、预算分配或模型请求。认证安全、实际连接与容量、浏览器、编辑器、法务和设计伙伴验收继续后补；本批源码不证明完整 T1.6 或阶段 1 已完成。

后续[显式交付候选](screenplay-generation-delivery-phase1.md)提供独立默认关闭的写入口和第 14 类原命令保留；既有 reader 接口仍只读，只有用户单独明确确认才调用原交付事务。
