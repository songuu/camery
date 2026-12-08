# T1.10 Question 原记录与完整回答阅读

在原 Question 收件箱摘要旁增加完整原记录与完整回答的只读入口。此记录描述源码开发；按用户要求未运行测试、验证、类型检查、构建、脚本、数据库、浏览器、模型、依赖安装或 CI，未提交推送、未启动服务。认证安全专项、编辑器验收、法务签核和设计伙伴确认继续后补，不判完整 T1.10 或阶段 1 完成。

## 原问题、回答与通知

提取原 `PostgresCollaborationStore` 的 question 重建逻辑为纯 `decodeStoredAgentQuestion`；原私有方法仍委托同一逻辑，回答写入、幂等、问题摘要和 outbox 路径保持原行为。完整阅读不从列表的 answer.excerpt 猜测全文。

新增 reader 在 READ ONLY / REPEATABLE READ 事务内读取原 question、关联逻辑 task 和实际 outbox；不调用 withTask、不锁项目，也不 resolve Agent、修改问题或执行 relay。核对实际 tenant/project/task/question、原 questionDigest、原 scope 与对象归属。Agent pin、逻辑 taskId、任务树和已记录的物理 Durable taskId 分开保留。

存在通知记录时，继续用原 outbox 解码验证 record_digest、确定性 answer ID、signal ID、gate、物理 task、原回答人及完整 answer 值；仅展示实际 delivered 标志。内部 gate key、原 outbox payload 和任务 input 不作为阅读响应公开。

`capturedDelivery:none/pending/delivered` 是本次读取时的通知记录，不代表任务已恢复、执行完成或业务审批通过。没有 gate 的已保存回答可保持 none；尚未回答不能伪造回答或通知。之后 relay 状态变化不会改写此前页面捕获状态。

## 元信息与完整值

原记录头只带明确标注的问题摘要（最多 2000 UTF-16 单元，避免切开代理对）、真实选项／对象数量、回答人、捕获状态及完整 record/answer 引用，不用摘要组装假完整 Question。

完整 `record` 是原 AgentQuestion：version、身份／scope、完整 prompt/choices/objectIds、status/questionDigest，以及原 answer（如有）。完整 `answer` 是原 `{actorId,value}`；value 允许文字、对象、数组、数字、布尔或 null，保留原 JSON 类型，不转换成字符串替代。

完整值沿原方法数据的 2,097,152 字节边界。引用与分块使用同一份规范 JSON UTF-8、SHA-256 和真实长度，header 不内嵌大数组。原 questionDigest 固定问题体，recordDigest 固定包含回答的完整记录，两者分开：open→answered 后 questionDigest 可以相同，但旧 recordDigest 的完整值读取会 CONFLICT 并清除旧头／全文，要求明确重读。

通知 delivered 的变化不改变原问题／回答字节，因此不以通知进度阻断同一完整记录读取。分块游标绑定 tenant/project/current user/session、task/question、两类摘要、section 和完整值摘要；下载核对连续字节、base64url、完整长度、SHA-256、UTF-8 和对象 JSON，再按原记录／回答契约读取。

不把原记录中的大数组送入通用响应的 131072 元素上限；逐块响应只输送 base64，浏览器完整读取后保留原数组。页面可分别查看完整记录、完整回答及导出原 JSON 字节，不静默截断回答或只导出当前显示摘要。

## 页面与接入

入口固定当前真实选中问题的 taskId/questionId/questionDigest，tenant/project/current subject 来自会话。与原题目／回答操作并列固定挂载，字段摘要不替代全文。只有 capabilities 自动读取；原记录头、全文和完整回答均需明确读取，不轮询、不自动提交回答或继续任务。

身份／项目／问题地址变化时取消旧请求，render 即隐藏旧记录；同一问题列表摘要刷新不自动丢弃已读取全文。隐藏页签停止未完成读取，清空只读区域不影响原回答草稿或 pending。导出只使用已经读取并核对的完整原字节。

沿既有 `CAMERY_CREW_ENABLED=0` 默认关闭的 Crew runtime 与同一个连接池增加可选 `CrewOptions.questionRecords`；缺少端口时能力关闭，不把缺配置当作没有回答。读取 store 本身不要求 Agent 注册表，但默认 Crew 部署仍沿原内容目录／注册表配置；本轮不新增独立网络服务、匿名读取、授权角色或安装迁移。

路径为 `/api/v1/projects/:projectId/crew/question-record` 下 GET capabilities、POST header、POST value。沿原 project:read，输入 32 KiB、响应 960 KiB，不修改原 answers 接口或 canAnswer 决策。实际数据库与页面运行兼容性、交付时序和容量仍未运行验收，不能用旧模块 CI 证明本轮可运行。

本轮 TypeScript 专用代理完成了纯源码阅读；独立代码／数据库源码审阅代理因协作代理服务返回 HTTP 403 未能完成。该错误不是应用或数据库的运行结果，也没有改用测试、数据库命令或其他验证绕过；独立审阅仍待后补。
