# T1.2 / T1.4 / T1.10 上游制片只读目录与进度工作台

日期：2026-11-23。状态：源码开发，接续[上游协调内核](adaptation-production-phase1.md)与[独立宿主](adaptation-production-host-phase1.md)。遵照用户要求未运行测试、验证或 CI，认证安全专项和外部验收后补。

## 本轮开发

剧组页新增“原作到五件套制片进度”。先读取当前项目的阅读能力，由用户明确读取本人批次目录、翻页和选择记录；不自动轮询实际批次，不保存意图、创建运行、入队、确认或采用候选。已有 21 类 browser pending 保持，本轮没有新写命令或本地持久化。

后续[原运行定位接线](adaptation-production-run-navigation-phase1.md)已允许从实际 runDigest 非空的阶段带入 StoryBible／五件套原工作台；目标重新读取并核对原记录后才定位，人工审阅与采用保持独立。

[上游创建后端](adaptation-production-start-phase1.md)另补整篇准备、显式保存 v2 意图和原回执恢复，[创建与恢复界面](adaptation-production-start-workbench-phase1.md)已接实际目录选择和第 22 类 pending；本页继续只读，保存回执只带入地址，仍需明确读取进度。

页面沿既有纸色／衬线标题风格，以两步材料流程显示 StoryBible 和五件套各自的原运行、候选和真实人审。固定原作版本与大纲需求版本来自整批意图；任务排队、具体费用、结果未知恢复和人审正文仍在各原工作台处理。

这次进度是 snapshot_at_read。sourceCurrent／briefCurrent 分别呈现本次未读取、新运行准备时一致或与固定版本不同，不能据历史运行判断来源持续有效。原生采用、多集剧本、质量和合规始终 not_loaded，不把五件套人工审阅冒充黄金十集完成或法务签核。

## 真实原记录

新增浏览器安全的 @camery/ir/adaptation-production，统一能力、目录、读取 query 与完整进度 schema，响应上限 32 KiB。只读状态只允许实际 observer 分支，不接受写入路径的 bible_created／outline_created，也不把未保存意图的 awaiting_freeze 当作真实记录。

schema 绑定状态与六个运行／候选／人审摘要的空值矩阵，以及相应来源／需求当前性。已驳回有真实审阅记录，但页面单独标为驳回。未开始、等待候选、等待人审和已审阅保持区分，后续证明不推算。

服务端先读取真实 journal，绑定 tenant／project／当前 caller owner／productionId／完整原 intentDigest，再调用只读 observer 沿原领域仓库读取记录。observer 会重新读取 journal；原记录消失或意图不同报错，不合成历史完成状态。原领域仓库继续负责完整原文、分块、候选及人工审阅审计的重建。

响应只含来源和需求定位元数据、实际运行编号、摘要与状态，不含原文、完整意图、提示词或模型凭据。recordDigest 使用既有 canonical projectCommandDigest；客户端核 tenant／project／subject／author／批次／原 intentDigest，再校核完整响应摘要，页面另与当前目录项的两个运行编号绑定。该摘要只用于完整性，不提供授权或人审证明。

## 读取接口与身份

接口均沿已有 API/session 策略和 project:read 要求接入，没有新增登录流程或移除原检查：

- GET /api/v1/projects/:projectId/adaptation-productions/capabilities
- POST /api/v1/projects/:projectId/adaptation-productions/catalog
- POST /api/v1/projects/:projectId/adaptation-productions/record

目录只查当前 caller 的已保存批次，每页最多 20 项；不让调用方指定其他 author。游标绑定 tenant／project／user／session，每页重新沿原读取策略判断；浏览器拒绝回到已走过的 nextCursor，不做隐式循环读取。

读取历史批次不依赖当前 producer 配置的 author，部署作者轮换不会遮蔽原作者的真实历史。阅读能力只表明端口已配置；实际缺少迁移、授权或领域记录时返回对应读取错误，不声称数据库已具备可用证明。

## 独立只读部署

新增 CAMERY_ADAPTATION_PRODUCTION_READER_ENABLED（默认 0）、CAMERY_ADAPTATION_PRODUCTION_READER_PROJECT_ID 和 CAMERY_ADAPTATION_PRODUCTION_READER_DATABASE_URL_FILE，复用 CAMERY_TENANT_ID。明文 DATABASE_URL 和关闭时残留的 reader 专属配置报错，没有普通 API、采用、任务或 producer 凭据回退。

配置读取在首次异步操作前同步捕获声明的环境数据，复用已有普通文件／实际 8 KiB／严格 UTF-8 秘密读取和 PostgreSQL URL 边界。独立池只向 application 暴露 journal.read/list、bible.read/isCurrent、outlines.read/getBrief 的绑定方法，没有 start、put、preset、安装或人审写端口。

reader 不读取 producer seed、text token 或模型配置，也不自动启用 producer。main 已补可选 runtime 接入与 close；池错误仅输出固定诊断，关闭应用后释放池。新只读数据库身份应由安装方提供最小源／StoryBible／五件套／journal SELECT 权限；本轮没有运行授权、角色专项或数据库检查。

## 窗口与导出

页面按实际 client／generation／tenant／user／project 建立独立会话。同步引用检查当前 scope、active、请求 epoch、AbortController、所选目录项和已读取记录；换项目、身份或连接后，旧成功／失败回包和旧 401／403 都不能影响新范围。

清理时先 abort 再清空 controller，支持 effect 重放和重新开始读取。标题层停止按钮在能力读取阶段也可用；停止只取消本次读取，不取消任何服务端批次。403／401 清掉当前能力、目录和记录后沿原会话错误处理。

导出完整的本次 JSON 读取记录，交给浏览器下载，保留 recordDigest 和当前 unknown 边界。导出需要同步匹配当前 loaded record 和窗口身份；没有截断、没有“已写磁盘”回执。该文件是进度快照，不能作为 producer 原意图恢复文件。

## 当前证据边界

业务及 TypeScript／React／CSS 纯源码审阅已完成；已修正新 Controller 的 api/v1 前缀，并补 effect 清理后 controller 释放与能力读取取消按钮。源码复读未发现该范围剩余明确问题，结论不构成实际运行通过证据。

未运行测试、验证、类型检查、lint、构建、脚本、Git、CLI、SQL、数据库、迁移、浏览器、服务、模型或 CI；未提交推送、创建批次、安装授权或保存真实人审。HTTP、浏览器、文件下载及数据库读取尚未实际验收，完整阶段 1 未判完成。上游页面创建意图与正式采用后剧本批次自动交接仍待后续开发。
