# T1.2 / T1.4 上游制片批次发现与独立宿主

日期：2026-11-23。状态：源码开发，接续[上游制片协调内核](adaptation-production-phase1.md)。遵照用户要求未运行测试、验证或 CI；认证安全专项及外部验收后补。

## 接入行为

新增默认关闭的独立 adaptation-producer 入口。它按受信部署的 tenantId／projectId／authorId 发现真实已保存批次，恢复原意图，调用原上游协调器，每轮最多推进一个批次、创建一个原运行。StoryBible 与五件套工作器继续独立处理各自的已保存运行、任务、费用和交付尾部。

新进程不持有 Task、预算账本或 sessionFor 端口，不启动领域工作器。它只从既有模型 runtime 获取当前实际 preset，核对固定方法／模型／价格／预留／限制后才开始新的运行。没有配置或配置变化时保留原批次身份；已经存在的原运行先恢复，不要求重新提供当前模型才能读取历史结果。实际调用仍由原工作器负责。

源码新增 start:adaptation-producer:source 与 start:adaptation-producer 脚本，分别指向 TS 源入口与独立 dist/adaptation-producer.mjs；现有 build 配置增加该 bundle entry。本轮没有构建、启动或部署这些入口，也没有修改原 Bible／outline 工作器启动行为。

## 明确部署

| 配置 | 行为 |
| --- | --- |
| CAMERY_ADAPTATION_PRODUCER_ENABLED | 仅 0／1，默认 0；关闭时不读领域配置、不创建连接池 |
| CAMERY_TENANT_ID | 实际业务租户，与两个领域部署一致 |
| CAMERY_ADAPTATION_PRODUCER_PROJECT_ID | 实际业务项目，与两个领域部署一致 |
| CAMERY_ADAPTATION_PRODUCER_AUTHOR_ID | 固定批次提出人，发现及 seed 都必须匹配 |
| CAMERY_ADAPTATION_PRODUCER_DATABASE_URL_FILE | 专用 journal 数据库凭据文件，必填；无 API／采用／任务凭据回退 |
| CAMERY_ADAPTATION_PRODUCER_INTENT_FILE | 可选完整 v1／v2 意图 seed；不提供时只发现已保存批次 |
| CAMERY_ADAPTATION_PRODUCER_POLL_MS | 50–60000 毫秒，默认 1000 |

CAMERY_ADAPTATION_PRODUCER_DATABASE_URL 明文配置被拒绝。关闭时残留 producer 专属配置也报配置错误，不能误认已经启用。已有 CAMERY_BIBLE_* 和 CAMERY_OUTLINE_* 部署仍需各自 enabled、scope 与原数据库配置；允许 text 配置缺失，此时恢复真实记录，新启动在 preset 不可用处等待／报错，不生成替代模型配置。

启用时三个配置读取器在首次异步文件读取前同步捕获各自声明的环境字段。journal 凭据复用已有普通文件、实际 8 KiB 上限、严格 UTF-8 秘密读取与 PostgreSQL URL 配置边界；seed 在普通文件句柄上实际最多读取 32 KiB 加一字节，拒绝超限或损坏 UTF-8，不截断。

三个连接池要求明确指向同一配置 host／port／database，使用三个不同的登录身份。journal 只承接新批次表；Bible 和 outline 继续使用原各自角色及原 verify*RuntimeRole 调用。没有扩权原角色或关闭现有检查。新 journal 角色的授权安装与专项审计后补，本轮不新增或执行角色管理。

## 种子和目录恢复

seed 只是可选整批固定输入，不作为完成证明。内容损坏／文件不可读时记录 seedUnavailable，仍发现已保存批次；该文件仅启动时读取，修复后须明确重启。结构正确但 scope／author 不符时标为 conflict，不登记其他身份的批次。

同编号不同完整意图冲突时保留原记录，继续发现其他真实批次。临时登记存储错误最多每次完整目录扫描尝试一次，不在每个批次前反复写 seed。已提交但回执未知的 seed 继续沿同编号原 journal 恢复。

目录按固定 scope／author 每页最多 20 项，以实际数据库分页游标续读。每次从已捕获页取出一项后，再读取原记录、比对完整意图摘要和两个稳定运行编号，再调用协调器；某一批次报错不阻塞该页后续项。扫到末尾清游标，下一遍从头观察，不把旧空页或缺少迁移当作新项目状态。

## 停止与观察

round 和 run 互斥，循环内部单轮串行；停止信号阻止后续取项和新 start。正在提交的原事务返回后，宿主退出，随后按序释放全部连接池；一个池释放失败仍尝试其他池。宿主不声称撤销已提交的原意图或运行。

日志只输出真实观察的 productionId／state／sourceCurrent／briefCurrent。按批次保留最多 100 条最近观察，只在摘要变化时输出；seed 错误状态变化时提示，连续轮次失败合并提示。观察／告警回调抛错独立计入 notificationErrors，不算业务推进失败，也不能中断批次发现。不会输出原文、意图文件、数据库连接串、模型令牌或驱动错误原文。

后续[只读工作台](adaptation-production-reader-phase1.md)已补本人批次目录／详情 HTTP 与剧组页面，页面创建意图或原生采用后的剧本批次自动交接仍待接入。outline_reviewed 后的 nativeAdoption、screenplayProduction、qualityReview、complianceReview 保持 not_loaded，人工确认／采用和四账约束沿原功能。

## 当前证据边界

业务及 TypeScript／接口纯源码审阅已完成；根据审阅修正了通知异常混入业务失败的问题，并独立记录通知失败次数。源码复读未发现该增量的新明确问题，结论不构成运行通过证据。

本轮为源码实现与源码阅读，未运行测试、验证、类型检查、lint、构建、脚本、Git、CLI、SQL、数据库、迁移、浏览器、服务、模型或 CI；未提交推送、安装授权或创建真实批次。bundle、连接池、目录、公有入口和停止行为均未通过实际执行验收，不判完整阶段 1 完成。
