# T1.11 台词评论核心与工作台

2026-11-24 另补[原锚版本的历史全文对照](line-comment-history-phase1.md)，台词变化／删除后仍沿原锚阅读，不自动重挂评论。

2026-11-24 追加[正式台词定点进入讨论](formal-line-comment-handoff-phase1.md)：以真实原生台词和双版本明确读完整源对象，保留原评论写入及未知结果条件。

编写原生台词上的版本评论、回复、解决/重开、持久回执、来源变化投影及可选 HTTP/工作台接线。公开入口沿用现有会话与项目权限；用户/角色管理及认证安全专项按用户安排后补。未运行测试、验证、数据库安装或 CI，未提交推送。这里只记录源码实现，不据此判定 T1.11 或阶段 1 已验收。

## 实现范围

- `@camery/ir/line-comments` 定义精确来源锚、作者快照、评论、状态事件、命令和回执。
- `packages/server/src/comments/projection.ts` 从原生快照创建锚，投影 current / changed / deleted。
- `PostgresLineCommentStore` 提供持久追加、原操作重放、线程详情与按台词/状态筛选的分页头部。
- `LineCommentsApplication` 复用已登记项目映射与 `ProjectReadStore.head`，从真实正式快照取源；没有初始化新 IR、生成采用项或覆盖正文。
- `migrateLineComments(pool)` 为单独显式安装函数，不在启动、读取或评论时自动安装或授权；本轮没有调用。

核心仍可供可信内部宿主组合；新增 HTTP 应用在调用核心前解析既有会话及项目权限，正文命令不接收作者字段。作者 userId 来自会话；暂无显示名服务，label 使用该 ID 的前 120 个 ASCII 字符，完整 userId 独立保留。没有新增 MCP 挂载、账号、角色或授权管理。

## 可选 HTTP 与工作台

路径统一为 `/api/v1/projects/:projectId/line-comments`：

| 方法与后缀 | 内容 | 现有权限 |
| --- | --- | --- |
| GET capabilities | 是否配置及可写能力 | project:read |
| GET threads | 台词/状态筛选、游标分页及真实来源当前性 | project:read |
| GET threads/:threadId | 当前讨论头与计数 | project:read |
| GET threads/:threadId/messages | comments 或 events 完整行分页 | project:read |
| POST threads | 建立精确台词选区讨论 | candidate:write |
| POST replies | 追加回复 | candidate:write |
| POST status | 带理由解决或重开 | candidate:write |

复用 `candidate:write` 是现有权限集合下的临时映射；未引入新角色规则。写入另外受显式开关控制，默认关闭。未配置评论运行时时 capabilities 返回 enabled=false，页面显示待接入并停止内容读取，其余操作受控不可用。错误保留 SOURCE_CHANGED / THREAD_CONFLICT / THREAD_RESOLVED / IDEMPOTENCY_CONFLICT，不将未知提交结果伪装为失败回滚。

启动配置 `CAMERY_COMMENTS_ENABLED=1` 时，需要同租户已配置的 ProjectHost 及 `CAMERY_COMMENTS_DATABASE_URL` 或 `_FILE`；`CAMERY_COMMENTS_WRITES_ENABLED=1` 才开放已有权限下的写入。两个开关默认均为 0，数据库表需事先单独安装。启动仅组合现有项目映射、正式 head 和评论存储，不自动安装表或分配授权。本轮未设置配置或连接数据库。

工作台新增“台词讨论”页签，读取实际正式台词分页，保留四类声音、版本和 locked 状态；从原文选择 UTF-16 范围后创建讨论，读取回复/状态记录并解决或重开。“全部讨论”可查看已删除台词的旧锚与讨论，不依赖当前台词仍存在。只读用户仍可阅读，评论不解锁正文。项目/会话变化时卸载旧页面，隐藏页签暂停读取并保留当前草稿。提交结果未知时冻结原命令及 ID，提供原操作重试与显式本地导出；不自动持久化浏览器草稿，不生成新 ID 重投。

待处理命令另有不含凭据的外壳内存副本。401/403 仍走原有会话/项目清理；切换项目或退出后，旧页面卸载也不删除该副本。恢复横幅只提供导出及显式移除，处理旧记录前不开放新的评论页面，不将旧命令发到新身份或项目。副本不写 localStorage，关闭窗口仍会丢失，应先显式导出。正式台词刷新期间停用依赖旧页的选择和新评论编辑，并取消旧读取，避免晚响应覆盖新的选区。

## 精确台词来源

创建命令包含当前 snapshot/write 期望、lineId/lineVersion、UTF-16 的 `[start,end)` 和完全相同的 quote。应用从实际 head 核对版本及文本，保存真实 beat → scene → episode、speaker、package/project 和四类声音 kind。选择不能切开代理对；quote 最多 2,000 个 UTF-16 单元，评论正文最多 4,000 个。

锚保存的是创建时的原生版本及原文位置。评论事务内读取快照后，正式内容仍可能继续变化；这不会让已经确认的旧版本锚失效，也不承诺评论提交瞬间正式 head 没有更新。读取时与当次真实 head 比较：

| sourceState | 含义 |
| --- | --- |
| current | 台词版本、归属、说话者、声音类别及原文范围仍与锚一致 |
| changed | 台词版本或关联来源已变化，原评论仍保留在原锚上 |
| deleted | 当前 head 已不存在该台词，保留旧 quote 和讨论 |

无关对象更新不令台词评论过期。模块不自动平移偏移、不按相似文本重锚，也不因正文出现相同词句就把旧评论移到新台词。台词上的 `locked` 状态不阻止讨论；评论、解决和重开均不修改正文或锁。

## 并发与未知结果

操作键作用域为 tenant + project。同操作 ID、作者及命令重放最初回执；换作者、改正文或其他命令内容则冲突。回执保留原时间与原线程修订；后续回复不会把旧回执伪装成最新状态。用户显示名变化不改变原操作身份，原评论保留原作者标签。

每次追加评论或状态事件增加一次线程修订。reply/setStatus 要求 `expectedThreadRevision`，并发旧修订明确冲突。已解决线程先用理由重开才能继续回复；重复状态不是新事件。线程最多 500 条评论、500 个状态事件，超限受控拒绝，不静默丢弃历史。

线程投影与不可变操作/回执行在同一事务写入，项目级事务锁串行化操作身份，更新还核对实际修订。COMMIT 回应未知时可以原 ID、原命令再次调用；代码先查历史回执，再读当前来源或处理新修改。上述为恢复设计，尚未运行并发、回滚或丢 ACK 场景。

线程头部以固定创建时间与 threadId 降序分页，回复或状态变化不移动创建排序；列表不一次传送全部讨论正文。核心详情返回完整有界线程，HTTP 只返回头部和按需正文页。列表的 updatedAt 来自真实存储，详情没有该元数据，返回 null，不用最大时间戳伪造。列表是实时分页，不声明冻结整份项目目录。

公开游标绑定租户、业务项目、用户/会话和筛选；正文页另外绑定线程、期望修订与 section。修订变化返回 THREAD_CONFLICT，工作台清空旧页并重新读取讨论头，避免将不同修订的评论/事件混合。列表每页最多 50 个头部，正文每页最多 50 个完整行，并按序列化后 768 KiB 正文字节预算提前翻页；请求 64 KiB、响应 960 KiB 上限受控，不截断正文冒充完整行。游标不替代每次请求的现有权限解析。

## 组合示意

```ts
import {LineCommentsApplication,PostgresLineCommentStore} from './comments/index.js';

const comments = new LineCommentsApplication({
  tenantId: pinnedTenantId,
  identities: projectHost.identities,
  reads: projectHost.reads,
  store: new PostgresLineCommentStore(commentPool),
});

// trustedContext 来自宿主已解析的用户与项目，不来自评论正文。
// command 的 line/version/range 来自实际原生台词。
const receipt = await comments.create(trustedContext, command);
// 回应未知时保留同一 operationId 和全部命令字段重试，不生成新 ID。
```

用户/角色管理、显示名服务、部署启用及实际运行验收后补。此处示例未执行，也未据源码推断真实环境已经可用。
