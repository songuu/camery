# T1.14 候选稿趋势消费

本轮将趋势字面比对接到既有共享候选来源。新代码仍只供内部宿主组合，没有新增公开路由或认证体系；用户要求后补的认证、安全专项及运行验证保持原安排。未运行测试、验证、脚本、数据库操作或 CI，未提交推送。

## 实际候选来源

`SharedCandidateApplication.readForTrendReview` 调用原有 context、catalog 和 owner source reader，取得实际 native preview。它不从命令接收正文、来源证明、预览或采用身份，也不把其他来源重新包装成 manual。

支持已登记的 manual、development、outline、screenplay 活跃候选。必须存在真实 preview、候选状态仍为 candidate、来源可用且有原来源解析结果。unmanaged、预览不可用、已进入终态或来源仍 pending/unavailable/unchecked 的条目不从这条路径作为可分析候选输出。

stale 候选可以供历史文字研究，但保留旧来源状态和阻断原因，不因此恢复采用资格。既有读取权限、版本期望、来源对账及原子采用逻辑保持；本轮没有修复或更改延期的认证专项。

该接口返回含完整原生数据的内部对象，不是网络 DTO；后续界面不得直接把整个 preview 发送给浏览器。趋势清单和片段仍只取固定字段白名单，避免泄露无关素材路径或把规划资产当成就绪素材。

## 候选趋势应用

`CandidateTrendApplication` 提供与正式来源相同的 list / text / analyze 读取流程，输入复用 `@camery/ir/native-trend-source` 的范围与机制契约。候选地址由宿主传入 subject、projectId、candidateId、sourceKind；列表和文字选择均取候选实际 preview，期望 snapshot/write 指当前正式 head。

输出明确标记 `candidate_preview`，保留候选 ID、真实来源类型、来源当前性、base/preview/current 版本及完整预览证明。分页绑定候选证明、当前正式版本、主体及分集/阶段筛选，不能拿旧游标继续读另一个候选。

正式来源与候选来源共用 `native-analysis.ts`：同一选区规则、实际机制文字要求、单次 10,000 UTF-16 单元、16 机制共享趋势证据快照、原文绝对位置与回执绑定。长字段必须明确 range，不截前缀冒充全文。

分析后重新调用原候选 reader：候选证明、来源或版本改变时标记 changed，条目消失标记 deleted，无法确认可用性标记 unavailable；初始已 stale 或读依赖改变也不标为 current。已有的权限拒绝和身份错误必须继续抛出，不以“无法确认”吞掉。

`humanDecision` 保持 pending。分析结果不采用、拒绝、改写候选或推进原生版本，也不自动解决 Issue；仍由开发/审片提出差异建议，人工决定。

## 宿主组合示意

```ts
import {CandidateTrendApplication,PostgresTrendDigestStore} from './trends/index.js';

const review = new CandidateTrendApplication({
  tenantId: pinnedTenantId,
  candidates: existingSharedCandidateApplication,
  trends: new PostgresTrendDigestStore(trendPool),
});

// candidateAddress 来自宿主现有会话与共享候选目录，不含自报 preview 或证明。
const fields = await review.list(candidateAddress, query);
const text = await review.text(candidateAddress, textQuery);
const report = await review.analyze(candidateAddress, analyzeCommand);
```

示例未执行。真实来源组合、前后版本变化、权限拒绝及恢复场景尚未运行验收。后续已有 [Agent 工具与报告归档](trend-agent-tools-phase1.md) 代码，实际 worker 注册与页面消费仍待接入；当前阶段 1 未完成。

相关：[正式来源消费](native-trend-consumption-phase1.md)、[共享候选](versions-phase1.md)、[趋势规则与调度](trends-phase1.md)。
