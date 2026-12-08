# T1.7 · 当前原生剧本的预审处置覆盖分页

2026-11-24 接续 v2.1 阶段 1。本轮仅源码开发；依用户要求不运行测试、验证或 CI，认证与安全专项后补。

## 原生来源与实际处置同页读取

预审报告原有普通人工处置覆盖页。本轮为确实保存原生来源选择的报告增加独立只读入口：每页绑定同一正式剧本采用、已审写作稿、报告及实际字面／模型处置目标，不从普通写作稿或历史报告摘要推断原生证明。

`EditorialNativeComplianceCoverageQuery` 在原 run／runDigest／reportDigest、cursor／limit 上附 nativeProject／episode／change／receipt 选择。结果沿原覆盖页，增加实际完整 `nativeReference`、`nativeAdoption: replayed_for_page` 与 `sourceCurrentness: current_at_page_read`。原 `validity: page_observation`、`legalClearance: false`、`advancesStage: false` 保持，不能汇总成法律放行或阶段完成证明。

## 复用原存储及来源宿主

新 `POST .../editorial/compliance-native-review-coverage` 沿原 project:read 与 editorial 32 KiB 请求／960 KiB 响应边界。capabilities 新增默认 false 的 canReadNativeComplianceReviewCoverage，仅在原 compliance 存储、真实身份映射与原生 screenplayProofs 已接入时提供能力；不授予新权限或开启写入。

应用先读真实预审记录及当前报告窗口，要求原选择是 reviewed 且确有相同 native finalization 与 episode。再调用原 native source 应用重放采用与 handoff，核实际业务身份、写作候选、准备／人审摘要及完整 native target／change／receipt。

随后复用原 complianceReviewCoverage 读取最多 20 项真实结果及处置。原流程在页面前后重读报告；报告摘要本就覆盖 source currentness，因此来源由 current 变化也会冲突。最终再核原 sourceDigest，保每页观察含义，不调用不存在的合规全局消费端口、不新建全局通过记录。

旧覆盖游标继续由原用户／会话／项目／运行／报告／sourceDigest／limit 绑定；新入口每页仍重新核原生来源，不能利用普通页游标跳过采用读取。

## 页面与原报告关联

预审报告页复用 ComplianceReviewCoveragePane 的独立 nativeMode 实例，保原普通覆盖入口。原生页要求单一、完整、reviewed 且 current 的原生 screenplay 选择与 episode 信息；SDK 核 run／report／scope 和实际原生查询，页面另用原 editorialSourceVersion 比较原稿与采用证明。

每页展示实际原生引用和原处置状态，零发现、未入库和缺人工处置仍分别显示。原位置／游标链、header／client／generation／身份与 epoch 隔离，切页或失去可用条件不让旧结果导航。可以沿原入口打开对应发现或完整人审记录；不会创建、修改或确认处置。

## 本轮边界

这是绑定当前来源的逐页只读消费，不是全量覆盖验收、专家签核、法律结论或质量通过。制片总览的质量／合规未加载标记不因此改变；没有数据库、迁移、模型调用、付费请求或新增 pending 家族。

仅源码开发及源码阅读审阅，运行行为尚未验证。未运行测试、验证、类型检查、构建、CI、浏览器、服务、数据库或模型，未提交或推送；阶段 1 完整验收、认证安全与外部确认仍后补。
