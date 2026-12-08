# v2.1 阶段 1 · 开发入口与剩余交付

2026-11-24。本文收拢当前源码和开发记录的入口，供继续实现使用，不是测试报告或阶段验收结论。遵照当前用户指示，认证和安全专项后补，不运行测试、验证或 CI，不提交推送。历史提交或旧 CI 记录不能覆盖当前新增源码。

## T1.1–T1.15 从哪里继续

下表只说明入口与已有开发记录，不据“文件存在”宣称该任务全部完成。

| 任务 | 当前开发入口 | 对应记录与边界 |
|---|---|---|
| T1.1 来源导入 | [ImportWorkbench](../../packages/web/src/ImportWorkbench.tsx)、[ingest HTTP](../../packages/server/src/ingest.ts)、[原解析器](../../packages/ingest/src/node/parse-script.ts) | [导入前预览](source-import-preview-phase1.md)、[范围查找](source-text-search-phase1.md)、[小说恢复计划](novel-import-recovery-phase1.md)；预览和文件计划不是保存回执 |
| T1.2 StoryBible | [BibleWorkbench](../../packages/web/src/BibleWorkbench.tsx)、[Bible 宿主](../../packages/server/src/bible-runtime.ts) | [StoryBible](storybible-phase1.md)、[人工整理草稿文件](bible-draft-file-phase1.md)；原文定位、合并与人工确认分开 |
| T1.3 原创开发 | [DevelopmentWorkbench](../../packages/web/src/DevelopmentWorkbench.tsx)、[开发宿主](../../packages/server/src/development-runtime.ts) | [设定／分集历史](development-review-history-phase1.md)、[完整草稿文件](development-draft-file-phase1.md)；阶段、上游与已存审阅不可混用 |
| T1.4 五件套 | [OutlineWorkbench](../../packages/web/src/OutlineWorkbench.tsx)、[大纲宿主](../../packages/server/src/outline-runtime.ts) | [完整审稿历史](outline-review-history-phase1.md)、[季引擎阅读](outline-season-reading-phase1.md)、[草稿文件](outline-draft-file-phase1.md)；独立判断与题材声明分开 |
| T1.5 四账 | [四账准备](../../packages/web/src/ScreenplayLedgerPane.tsx)、[原候选人审](../../packages/web/src/ScreenplayLedgerReviewPane.tsx) | [原生接线](continuity-native-workbench-phase1.md)、[下集约束](continuity-next-episode-phase1.md)、[原理由草稿](ledger-reason-draft-phase1.md)；只有实际已采用前账可消费 |
| T1.6 节拍剧本 | [人工审稿](../../packages/web/src/ScreenplayReviewPane.tsx)、[结构编辑](../../packages/web/src/ScreenplayDraftEditor.tsx)、[制片进度](../../packages/web/src/ScreenplayProductionPane.tsx) | [整稿历史](screenplay-draft-history-phase1.md)、[多集制片](screenplay-production-phase1.md)、[原生审阅接续](screenplay-production-native-review-phase1.md)；四账就绪不等于质量／合规通过 |
| T1.7 合规预审 | [审阅页](../../packages/web/src/EditorialReviewPane.tsx)、[预审宿主](../../packages/server/src/compliance-launch-runtime.ts) | [预审](compliance-phase1.md)、[原生处置覆盖分页](native-compliance-coverage-phase1.md)；本页观察和人工处置均不是法律签核 |
| T1.8 质量审阅 | [质量启动](../../packages/web/src/QualityLaunchWorkspace.tsx)、[质量宿主](../../packages/server/src/quality-launch-runtime.ts) | [三角色审阅](quality-phase1.md)、[原生质量消费](native-quality-consumption-phase1.md)、[原始规则草案](quality-policy-draft-file-phase1.md)；经验规则为 unvalidated |
| T1.9 多版本 | [版本对比](../../packages/web/src/VersionComparePane.tsx)、[共享候选决定](../../packages/web/src/SharedCandidateDecisionPane.tsx) | [版本工作台](versions-workbench-phase1.md)、[候选趋势接续](trend-candidate-handoff-phase1.md)；原候选／锁／版本／人类采用条件保持，带入后仍需实际重读与明确准备 |
| T1.10 项目及剧组 | [项目引导](../../packages/web/src/ProjectGuidePane.tsx)、[初始化计划](../../packages/web/src/ProjectInitializationPlanPane.tsx)、[CrewPane](../../packages/web/src/CrewPane.tsx) | [剧组](crew-phase1.md)、[完整筛选范围预算](crew-budget-range-phase1.md)；费用估算、预算预留与真实结算不混同 |
| T1.11 台词协作 | [LineCommentsPane](../../packages/web/src/LineCommentsPane.tsx) | [未提交输入草稿](line-comment-draft-phase1.md)、[完整讨论导出](line-comment-record-export-phase1.md)；用户／角色专项后补，旧未知命令保持 |
| T1.12 立项可拍性 | [ShootabilityPane](../../packages/web/src/ShootabilityPane.tsx) | [可拍性](shootability-phase1.md)、[成本方案对照](shootability-estimate-comparison-phase1.md)；人工单价与区间不是供应商账单 |
| T1.13 intake | [统一应用](../../packages/server/src/intake/application.ts)、[共同宿主](../../packages/server/src/intake/host.ts)、[HTTP runtime](../../packages/server/src/intake/http-runtime.ts)、[MCP 进程](../../packages/server/src/trend-intake-mcp-main.ts)、[文件进程](../../packages/server/src/trend-intake-file-main.ts) | [HTTP 部署](../../deploy/trend-intake-http.md)、[stdio](intake-mcp-stdio-phase1.md)、[文件交付](intake-file-host-phase1.md)；实际入口源码和显式配置默认关闭，专用凭据与运行验收后补 |
| T1.14 trends | [日报进程](../../packages/server/src/trend-digest-main.ts)、[在线数据页](../../packages/web/src/TrendDataPane.tsx)、[采集器状态页](../../packages/web/src/TrendHealthPane.tsx)、[归档札记](../../packages/web/src/TrendReviewReadingOffer.tsx) | [趋势简报](trends-phase1.md)、[新鲜度](trend-freshness-phase1.md)、[归档接续](trend-archive-reading-handoff-phase1.md)；历史阅读不证明当前来源、真实调度／恰一次投递或人工通过 |
| T1.15 采集器接入包 | [接入说明](../integrations/trend-intake/README.md)、[推送脚本](../integrations/trend-intake/push.mjs)、[指令](../integrations/trend-intake/collector-instructions.md) | schema／MCP 配置、离线文件准备及文件 CLI 随接入包维护；真实部署、凭据与采集仍须后补 |

## 当前明确的下一批业务工作

T1.13 已补可选 HTTP 模块及主进程配置、MCP 注册函数与独立 stdio 进程、JSON／CSV 文件交付进程源码。显式部署 profile 提供采集器上下文，HTTP 另绑定指定既有会话 subject，复用原接收应用与完整回执；真实构建／启动、客户端接入与专用凭据仍未执行。默认不启用，不能把注册和入口源码当已开放服务。凭据发行／验证、安全专项及实际启用按当前授权后补。

该工作属于阶段 1 原要求中的网络入口接入，不另建接收应用、幂等表或业务去重实现。阶段 2 的通用服务端工作台草稿、画布／分镜与媒体生成不混入本轮阶段 1 交付。

## 仍未证明的阶段验收

以下保留原 v2.1 范围，不以局部界面、协议 fixture、本地文件或旧 CI 代替：

| 原要求 | 当前证据边界 |
|---|---|
| ≥10 章黄金小说经制片形成五件套、分集地图和 10 集剧本 | 本轮未执行整链、模型或人工验收 |
| 钩子及各阶段闸门全部通过或明确处理 | 源码与逐项只读入口不构成真实完整批次结果 |
| 合规召回率 ≥95%，人工均分 ≥3.5/5 | 未收集本轮真实测试集与人工评分证据 |
| 杀进程续做及逐 Agent 费用可查 | 原持久运行／未知恢复端口与页面不代替杀进程验收；未导出的内存草稿不承诺恢复 |
| 锁定台词拒绝改写，下集消费正确四账版本 | 保留原条件，未执行本轮真实并发、版本与锁场景 |
| HTTP/MCP/文件同批一致、幂等及逐条结果 | 三类宿主装配已有源码，实际启用及跨传输同批联调尚未执行 |
| 跨租户、撤销令牌、冒认、dry_run 无写入与限流 | 认证／安全专项及验证依用户要求后补，不能写为已通过 |
| 每日简报重启后只投递一次、附日期和缺数／过期提示 | 当前源码入口与提示页面不证明实际调度／投递行为 |
| 编辑器验收、法务签核、设计伙伴确认 | 按用户指示后补，无本轮新确认 |

阶段 1 保持未完成。本文没有执行测试、验证、类型检查、构建、CI、服务、数据库、浏览器、模型、推送脚本或配置启用，未提交推送；没有修改原用户的五份受保护规划文档。
