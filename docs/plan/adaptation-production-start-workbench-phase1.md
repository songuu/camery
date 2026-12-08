# T1.2 / T1.4 / T1.10 上游制片创建与完整原命令恢复界面

日期：2026-11-23。状态：源码开发，接续[创建后端与 SDK](adaptation-production-start-phase1.md)、[只读进度](adaptation-production-reader-phase1.md)和[原运行定位](adaptation-production-run-navigation-phase1.md)。遵照用户要求未运行测试、验证或 CI，认证安全专项及外部验收后补。

## 从真实选择到明确保存

剧组页增加固定根生命周期的 AdaptationProductionStartWorkspace，选择整篇来源、已保存简报、两个分块上限，再明确读取整篇准备、固定原命令和保存批次。它接入本轮前已开发的 preparation／start／record SDK，不引入另一套创建接口。

来源目录沿原 list 分页。点击后只从 read 返回值保留文档 id／kind／revision／整体 sourceDigest／标题，目录与当前版本不符就要求重读；没有把页面 excerpt 当作整篇原文。整篇字符数、全部分块与总预算只能来自后端真实 preparation。

简报目录沿原 brief list 分页，点击按目录项实际 revision 读取已保存正文与 digest，不补造创作要求或默认分集计划。若所选旧版本已经不是后端最新简报，preparation 沿原 pin 冲突，用户需重新选择。

默认分块字符／字节上限分别为明确可编辑的 12000／48000，使用原契约的 2–20000 UTF-16 单元与 4–60000 UTF-8 字节边界。改变来源、简报或分块限制清除旧准备，不自动重读；完整原命令固定后禁改。

准备结果展示实际字符数、分块数、简报计划集数、故事抽取总预留和五件套一次预留。两阶段币种分别展示，不跨币种合计，不表示实际费用或包含后续逐集剧本。实际模型 pin 与当前创建能力不符时不能固定，需用户明确重读。

## 第 22 类窗口内原命令

新增独立的上游批次待确认命令，原 21 类业务 pending 保留。固定动作要求当前能力、prepared 对象指针、完整 query key、scope 与当前输入引用同时匹配；只在成功固定时分配一次 productionId，尚不发送请求。

用户确认保存后，完整原体先从 frozen 转为 unknown，再调用 SDK。双击、读取中的旧事件和并发写被同步 posting／readBusy 引用挡住。收到完整原回执才清 pending；网络错误、超时、缺记录或冲突均保留原体，不自动换编号、来源或模型。

独立“只读确认原批次”使用完整原 command 和原 owner 调 record，不依赖当前 canStart 或模型配置；新写开关关闭时仍可沿已配置的原回执阅读入口确认。明确重试保存仍发送同一原命令，由后端先恢复原体，再判断是否允许新写。

## 换身份、项目或连接

工作区在 App 固定根挂载，client／generation／tenant／user／project 变化时，在 render 的同步引用阶段 detach 旧 pending，再处理 effect 或迟到回包。即使 A→B→A，serial 也不同，不能自动重附原体。

成功／失败回包检查 captured scope、client、请求 epoch、AbortController 和同一 pending 对象。旧 ACK 不清掉新或已分离的命令，旧 401／403 不影响新范围。只读请求可停止；已发送写请求保持未知结果处理，切页不声称取消服务端事务。

离开剧组页时，没有原命令就隐藏创建页；有原命令继续显示恢复区域。只有回到同 tenant／user／project 后才能明确重附，再只读确认或原体重试。移除按钮仅移除当前本地记录，不撤销可能已经保存的批次或独立推进的任务。

字段、选择和准备按 scope 分离；pending 独立保留不可变原体。没有自动写入 localStorage／IndexedDB，也没有在其他项目自动重发。关闭窗口仍可能丢失尚未导出的原命令。

## 64 KiB 完整恢复文件

新增 camery.adaptation-production-pending/local-v1 文件格式，含原 tenant／user／project、完整 command、用户实际固定的 preparation、status，以及 commandDigest／payloadDigest。文件不含凭据、正文页或模型令牌。

本地捕获严格核对 source、brief、chunkLimits、两个 preset pin 和 preparationDigest。导出前重算完整 preparation／command／payload 摘要，pretty JSON 加换行的实际 UTF-8 字节最多 64 KiB，完整交给浏览器下载，不截断或声称磁盘已写成功。

导入前后检查读取窗口和原 pending；只读取 File.slice(0, limit+1)，拒绝超限、损坏 UTF-8／JSON、结构错误或任一完整摘要不符。可接受单个 BOM；解析后无论文件原标记 frozen 或 unknown，都强制变为 unknown，并保持 detached。

文件不能证明授权、未发送或已保存，打开不发 API、不分配编号、不覆盖另一个 pending。用户明确恢复后，仍建议先只读确认；同一原命令可再次完整导出。本地无密钥摘要只用于文件完整性，服务端继续独立检查实际来源和原 owner。

## 保存后的接续

完整保存回执留在当前范围，用户可以把原批次带入只读进度页。父级再次核 scope／client／owner，进度页只接收 productionId／intentDigest 和固定运行编号，仍需用户明确读取；不因保存回执自动查询、启动或审阅。

读取实际进度后，沿既有定位入口分别进入 StoryBible 或五件套原运行，继续人工确认／审阅。正式采用、下游剧本、四账、质量与合规仍沿原功能，不把“批次意图已保存”显示为生成完成。

后续[正式采用到多集准备接续](outline-production-handoff-phase1.md)已增加实际 native adoption 与当前完整计划的只读读取，再由用户明确带入剧本准备；未增加上游批次到下游批次的自动创建或持久化关联。

## 当前证据边界

业务与 TypeScript／React／CSS 纯源码审阅未发现明确可行动问题；该结论不构成实际运行通过证据。

未运行测试、验证、类型检查、lint、构建、脚本、Git、CLI、SQL、数据库、迁移、浏览器、渲染、服务、模型或 CI；未提交推送、选择真实来源、保存批次、导出真实文件或确认原回执。页面交互、文件恢复、实际接口与整条制片链仍未验收，完整阶段 1 未判完成。正式采用后的自动剧本批次交接后续开发。
