# T1.4 / T1.5 / T1.6 已采用五件套接续多集剧本准备

日期：2026-11-23。状态：源码开发，接续五件套正式采用与[多集制片创建工作台](screenplay-production-start-workbench-phase1.md)。遵照用户要求未运行测试、验证或 CI；认证安全专项与外部验收后补。

## 实际原生采用证明

新增 POST /api/v1/projects/:projectId/outline-adoption/candidates/:candidateId/production-source，沿原 project:read 和 OutlineAdoptionApplication.readBundle 的受信读取路径定位当前正式候选、原 run／application 及原生 head／writeVersion。

实际 native change 必须 adopted，完整 native request 必须与不可变 outline intent 一致，且存在恰好一条对应项目 scope 的真实 adoption。prepared、candidate、unchanged、rejected 或丢失证明不能成为此入口的已采用来源。

沿 state.revisions 找到 adoption.to_revision 当时的实际 plan，要求当前 head 仍为同一 id／version／完整 plan，并核原 run、brief、candidate、review、source 与 reviewer 绑定。只剩同名计划或采用后改过版本均返回冲突，不以候选状态文字替代证明。

原生分集按既有 continuity 的 order_key 词法序推导 ordinal，拒绝重复排序键，逐集核原映射 episodeId／planId、实际 episode plan id／version／归属及 native episode 前缀。没有读取原生 Episode 不存在的 number 字段，也没有创造身份。完整分集数必须等于实际计划及原映射数，相关当前依赖问题会阻止接续。

## 32 KiB 只读元数据

新增浏览器安全的 @camery/ir/outline-production。query 固定原候选 runId／applicationId 与本次选定 snapshot／writeVersion；返回真实 adoption、native project／package、plan id／version／sourceDigest、原 run／候选／人审摘要及全部原生分集版本／episodePlan 引用。

响应为 snapshot_at_read／adopted_native_outline／readOnly，最多 32 KiB，不返回完整原生包、ChangeSet、原文或模型凭据。SDK 绑定 caller scope、候选、完整 query 与原 head，再重算完整 handoffDigest。无密钥摘要不提供授权或新的人工签核。

读取不创建候选、采用、分集或剧本批次，也不调用模型；原权限与角色安装路径保持，没有新增迁移或运行时授权。原作后来变化不抹除实际已采用的原生版本，新的剧本来源仍由原 describeSource 检查实际当前写作上下文。

## 明确进入准备

正式采用面板仅对实际 adopted 候选显示接续区域。用户先读取采用计划，再明确带入剧组页，并在多集创建工作区明确接受该计划用于下次来源读取。

父面板用 AdoptionLifetime.capture 观察当前 ticket，不 next／cancel 原操作；子面板另有 candidate 指针、scope／client、epoch／AbortController 和父 fence。切换候选、新的采用／读取操作或待确认命令不能被旧回包越过。旧成功及旧 401／403 沿原 App 范围门隔离。

接受保留规则 JSON 和写作要求；原集数有效时限制在计划可用前缀内，无效时以 min(10, 实际集数) 提供可编辑数量。它清旧来源准备，不读取、不固定或保存剧本批次。原待确认命令存在时不能覆盖，解除定位也不修改原体。

随后仍读取最新原生 head 与真实前 N 集，要求 native project／package、精确 plan id／version／sourceDigest、每集 id／version／number 和 episodePlan 引用与选定前缀相同。其他对象推进 head 不抹除计划身份，计划或所选分集变化则要求明确重读。

sourceKey 包含 handoffDigest，当前来源还必须持有同一 selectedOutline 引用；异步来源回包和最终固定命令均再次核对，不能从 A 计划读来源却在切到 B 后固定 A 的内容。

未选择接续计划时，既有入口继续工作。本轮没有新增 pending 类型，现有 22 类命令及旧多集恢复文件语义保留；冻结文件仍保存实际 source plan／context 与完整写作命令，后端及原协调器继续检查精确前账与人工审稿／采用。

## 范围和证据

本轮是人工采用后的只读接续，没有增加跨上游批次与剧本批次的自动持久化关联或自动创建。上游进度的 nativeAdoption／screenplayProduction 仍为 not_loaded，独立读取不静默改写那个观察，也不推断质量、合规、法务或十集完成。

后续[批次持久关联](production-lineage-phase1.md)已补可选上游原批次要求，实际核对后随明确创建的新剧本意图保存为 v3；未自动创建下游，也未回填本页未读取的聚合状态。

业务与 TypeScript／React 纯源码审阅已完成；修正原生分集字段误用，改按实际 order_key 推导前缀，复读未发现该范围剩余明确问题。源码结论不构成执行通过证据。

未运行测试、验证、类型检查、lint、构建、脚本、Git、CLI、SQL、数据库、迁移、浏览器、渲染、服务、模型或 CI；未提交推送、读取真实采用证明、创建剧本批次或保存人工决定。接口、历史证明、页面接续与实际制片链仍待执行验收，完整阶段 1 未判完成。
