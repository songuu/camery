# T1.6／T1.14 · 场景、节拍与台词的趋势接续

2026-11-24，接续 v2.1 阶段 1。本轮仅源码开发与阅读审阅；按用户要求未运行测试、验证、类型检查、构建、CI、浏览器、服务、数据库或请求，未提交推送。认证安全专项后补。

## 正式字段范围

原正式台词入口扩展为三类实际来源，共用新的正式字段引用、接收和范围重读实现：

| 正式目录 | 原字段 | 声音类型 |
|---|---|---|
| scenes | `/script_text` | null |
| beats | `/summary` | null |
| lines | `/text` | 原 DialogueLine kind |

NativeTrendSelector 原白名单继续生效；场景状态、演绎说明、任意属性路径和提案字段不从此入口选取。节拍自身的 action／dialogue／narration 分类不会被当作台词声音。

场景、节拍按钮只能取当前实际目录原行，核当前 source／episode／catalog 对象、目录所属分集、正式来源双版本及读取 epoch。场景归属与节拍的分集关系仍由原正式目录和来源 API 提供，不能由用户手填 ID 冒充目录读取。

台词讨论保留原完整 observed_formal_line 引用；趋势入口将其投影成相同的正式字段引用，保留原生项目／package、分集、对象版本、双版本和声音。旧 `trend-formal-line-handoff.ts` 入口委托共用实现，避免两套读取／匹配规则。

## 一条接收流程

App 沿原 client、generation／项目与身份交接，趋势准备页显示原字段、版本和声音信息；没有到达即自动替换。明确接收后重读实际 head，再读取同一 selector／双版本的真实字段片段，绑定 owner、native project、package、episode、对象 ID／version、field 与 voiceKind。

成功后存独立正式字段 pin 与实际 headDigest；范围重读仍核相同来源，不构造字段目录页。首段或长字段片段继续展示真实 start／end、完整字段长度和未读后段状态，每次最多 10,000 UTF-16 单元。普通字段目录和候选路径继续可用，切换来源会清除这份直接 pin。

接收项的序列、原 scope／client／epoch 与 pending 围栏保持；原未知命令存在时不能切换。机制、阈值和配置保留，后续仍要经真实选区、摘要与预算准备、固定命令和明确保存；不自动分析、创建任务、改稿、解锁、采用或产生人工决定。

源码入口为 `trend-formal-source-handoff.ts`、原台词兼容入口、`FormalScriptPane.tsx`、`TrendReviewStartWorkspace.tsx` 和 App。无新 API、依赖、SQL、后台任务、待处理命令族或默认启用配置；运行行为和阶段 1 整体验收仍未证明。
