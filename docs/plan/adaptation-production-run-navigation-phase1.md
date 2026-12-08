# T1.2 / T1.4 / T1.10 从上游制片批次定位原运行

日期：2026-11-23。状态：源码开发，接续[上游制片只读工作台](adaptation-production-reader-phase1.md)。遵照用户要求未运行测试、验证或 CI，认证安全专项与外部验收后补。

## 两步接续

上游批次实际记录中，StoryBible 或五件套的 runDigest 非空时才提供“带入原运行”。只有固定占位编号、尚无真实运行摘要的阶段没有定位按钮。

点击只带入范围、原批次、完整读取记录摘要与指定运行身份，并进入对应工作台。用户再明确“读取并定位原运行”，页面沿原 SDK 读取当前原记录，核对后填入该运行的阅读缓存并选中原运行。不会创建运行、重新调用模型、保存简报、改变新运行来源、确认人审或采用到正式项目。

五件套工作台原已保存简报、当前编辑表单和新运行来源选择保持；只切换所选原运行及其审阅内容。StoryBible 原整篇来源选择和提取身份保持。正式采用、质量与下游剧本接续继续沿原功能。

## 身份与实际记录

新浏览器安全 navigation helper 固定 tenant／project／subject、productionId／intentDigest／productionRecordDigest、kind、runId／runDigest，以及已观察到的 candidateDigest／reviewDigest。引用经过有界 JSON 捕获和冻结，原文、凭据和待执行命令不进入导航。

StoryBible 引用额外固定 documentId／kind／revision／sourceDigest，读取后的原运行和完整来源必须相符。既有 BibleRunViewSchema 新增可选 runDigest，Node read-model 从实际 run.digest 填入；老响应省略时仍可沿原功能阅读，但不能通过新批次定位，不降级为只对比编号。Bible read／status SDK 同时绑定请求 runId 与返回 runId。

五件套引用固定 briefId／revision／digest，以及批次实际已确认 StoryBible 的 runId／runDigest、原文版本／摘要与 reviewDigest。读取时核对原五件套 runDigest、简报正文和元信息，再对比实际来源 descriptor 的完整前置绑定；有实际人审时还核对它对应的 candidateDigest。

已观察的非空候选／人审摘要必须相同，不能拿新结果替换原观察。原观察为 null 时允许同一不可变原运行后来新增候选／人审；读取会展示该运行的实际最新记录。存在来源变化的历史运行仍可定位，不据此认定它当前可供新生成或正式采用。

## 原操作和窗口

目标提示卡独立持有 client／generation／tenant／user／project／navigation 指针，开始读取前捕获父工作台的 operation fence。读取后、成功定位前及错误转交前再次检查当前窗口、请求 epoch、AbortController、导航指针、父操作序号及阻塞状态。

父工作台选择其他运行、保存、开始生成或提交人审会改变 operation；旧定位回包不能覆盖这些新操作。Outline 的 pending start／save／review 和 Bible 的原开始身份及正在进行的操作阻止新定位；待确认原体不被清空或替换。

取消、隐藏或卸载中止当前定位读取；清理同时释放 controller，支持 effect 重放。错误不切换现有工作区，仍可明确重试或暂不带入。换身份／项目／连接后旧成功回包和旧 401／403 不影响新范围，根 Bible 回调也补同一现有 prepareBinding 范围门。

导航只是当前窗口中的阅读接续，未增加 browser pending 类型，原 21 类待确认业务命令保持，也未引入本地存储。

## 当前证据边界

业务与 TypeScript／React／CSS 纯源码审阅未发现明确可行动问题。另补五件套 brief 元信息与正文一致性、人审 candidateDigest 一致性检查；源码阅读不构成实际运行通过证据。

未运行测试、验证、类型检查、lint、构建、脚本、Git、CLI、SQL、数据库、迁移、浏览器、服务、模型或 CI；未提交推送、读取真实运行、保存人审或采用正式内容。旧响应兼容、新定位、取消、切页和浏览器缓存行为仍待实际验收，完整阶段 1 未判完成。后续[上游批次创建界面](adaptation-production-start-workbench-phase1.md)已补源码接线，采用后剧本批次自动交接仍待接入。
