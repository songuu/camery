# T2.3 正式造型候选准备与完整原请求恢复页面

后续图像链路见[集段造型图像试镜与完整引用候选](appearance-image-casting-phase2.md)。以下保留本批文字候选页面接线时的边界。

2026-11-25，接续[正式 Appearance 候选内核](appearance-native-candidate-phase2.md)。本批新增人审回执到正式候选的页面操作、独立原请求 owner、文件恢复及版本审阅导航。没有打开页面、创建真实候选或执行采用。

## 明确固定，再明确提交

实际人审回执处只有 reviewed 且存在变体时出现“固定完整正式造型候选请求，暂不提交”。[常驻 owner](../../packages/web/src/AppearanceNativeWorkspace.tsx)先实际重读完整原人审命令对应的回执，核完整 reviewDigest／正文，再读当前正式 head 的 native project／author／canWrite／v09 结构与双版本。

本次只分配 applicationId，固定原人审 reference／reviewId／expectedReviewDigest 和明确的当前 candidate baseline。原变体身份、人工描述和连续范围保持不变，没有调用 native prepare。页面展示完整计划后，“明确准备全部正式造型候选”才 POST；提交仍由宿主读取实际来源及完整范围，不能因 client 文件正确就自动采用。

页面标明新 Appearance 是完整文字造型候选，图片引用为空；本区没有出图、Asset 写入或自动采用。

## 独立保留的原命令

[local-v1 格式](../../packages/web/src/appearance-native-pending.ts)保存完整原 review pending、历史人审回执与完整 native command。逻辑上限 5 MiB、导入／导出文件最多 6 MiB；各嵌套原文、模型输出和人审理由保留原边界，不裁剪描述、范围或依赖。

人审回执在文件中只是历史原内容，重新核完整 command／plan／reviewer／createdAt 的 reviewDigest 不赋予当前连接能力；文件没有 native candidate ACK。当前原候选须另经实际 HTTP 查询确认。

Hook 在未按 scope 重挂的 AnchorNativeWorkspace 中无条件安装，与识别和人审 owner 分离。清除或切换上游人审、项目／身份／连接／generation、离开原结果页，不会替换尚未处理的原 native command；跨范围不显示原正文、计划或候选。计划按 entry／bound／active memo，避免其他锚点编辑导致重复重编整份原文。

POST 前同步保存 possibly-sent 状态，不传导航 AbortSignal；迟回只落同一个 entry。只读操作会随范围取消并隔离旧响应。新 offer 或导入不能覆盖当前原命令，明确移出本地记录不删除服务端候选或撤销已采用造型。

## 原候选优先恢复

导入始终 detached、sourceConfirmed=false、结果未知。回到原身份和项目后，明确恢复：

1. 用完整原 native command 只读查原候选；该接口不会补写 native 提交。
2. 若读到实际候选，匹配 owner／author／applicationId／base 双版本／native scope，并逐操作匹配原 plan 中全部 variant IDs、数量和顺序，要求 add appearances、不可拆选及唯一 operationId。
3. 仅 NOT_FOUND 时实际重读原人审回执和当前项目连接／能力。原 candidate baseline 保持文件中的旧值，不把最新版本填入原命令；仍须用户明确按完整原命令准备或重试。

NOT_FOUND 不代表旧请求未发生；同一原命令重试可能得到已经提交的原候选。只读返回 prepared 时可继续确认同一提交，其他已读 native 状态不再重复准备。来源或版本过期仍由宿主拒绝，不自动换 requestId、重新识别或补一份新计划。

## 版本审阅导航

只有实际读取到非 prepared 的完整原 native 候选，才可把原 project／candidateId／applicationId 导航给既有版本审阅。按钮再次核当前 binding／活动范围与原 entry，App 仍有原 scope／client 导航围栏。

显示 actual status、当前观察双版本和 SOURCE_STALE／READ_DEPENDENCY_CHANGED 等阻塞，不把“候选已提交”当作已采用。完整差异、实际来源状态和最终采用继续由既有直接／共享版本工作台读取；本页不绕过完整包或采用源检查。

## 后续与运行状态

下一步继续按集段图像变体，将文字造型与实际图像来源、锚点引用及采用衔接。本批只完成文字造型候选的页面源码链路，不代表图片已生成或 T2.3／阶段 2 已完成。

本批仅源码开发及一般／TypeScript／React 源码审阅。未运行测试、验证、类型检查、lint、构建、CI、SQL／迁移、CLI、服务、worker、浏览器、实际配置／模型／预算／文件导入导出或网络操作，未提交推送。页面、断线恢复、候选与采用的真实运行行为未知；认证／安全专项与指定外部验收继续后补。
