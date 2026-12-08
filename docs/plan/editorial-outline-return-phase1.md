# T1.8 / T1.10 从质量报告返回原大纲

日期：2026-11-24。状态：源码实现，未执行运行验收。接续[原剧本返回入口](editorial-screenplay-return-phase1.md)。

质量报告按实际周期提供“带入这一周期的原大纲地址”。仅来源 kind=outline、recordSelection 已加载时开放；不得从 brief 派生主体 ID、episodeId 或当前 head 猜原运行。指定周期须唯一，合规报告不能伪装为大纲来源。

返回引用复用原报告元信息边界，独立保留 Outline 原 runId、candidate／reviewed、expectedRunDigest、expectedCandidateDigest 与 expectedReviewDigest，完整捕获冻结最多 8 KiB。报告／来源 SHA 和原大纲运行／候选／人审 SHA 保持各自语义。

App 核当前 prepareBinding、scope、client、身份及项目后，向原大纲页带入地址。原批次导航提示暂不显示，但实际 adaptationRunNavigation 保留，后续实际已采用五件套接续剧本生产时仍能沿原 V3 upstream 关联核对，不因返回阅读丢失关联证明。明确从制片批次再次导航才清旧返回提示。

大纲页需明确读取原 outlineRead。wrapper 绑定 client／generation／项目／身份和真实 navigation，读取另有 epoch、AbortController、活动／阻塞状态及原 captureRunFence。原保存、开始或人审命令尚未确认时不接受返回；取消、换稿、隐藏或旧回包不能切运行。失败保留原简报、生成来源、稿件和待确认命令。

原运行、candidate.digest 与 metadata candidateDigest 必须符合原选择；reviewed 还必须有实际 reviewed 人审及同一人审摘要。candidate 后来已有 review 仍可按报告引用阅读原 candidate，不自动替换为 reviewed，也不因此取得新审阅或采用能力。来源后来 changed 可按原记录阅读，既有当前性／人审／采用条件继续独立。

成功后只将实际原 view 放入既有阅读 cache 并打开该 run；现有简报及下一次生成来源不变。工作台在 pins 匹配时按真实返回导航定位原变体，初始显示也保留 candidate／reviewed，不先闪现另一变体。变体由独立显示选择及当前 focus 派生，返回同一运行不会重挂编辑实例或替换 output／理由／题材判断／保留理由 state；原草稿缓存 key 保持，不依赖旧 effect cleanup 先于新组件初始化。记录导航继续按原方式保留未提交编辑；手动打开运行解除返回 focus。

本轮未增加 API、迁移、写入、模型调用或 pending 类别，未运行测试、验证、类型检查、构建、CI、浏览器、服务、数据库或模型，未读取真实报告／大纲、保存人审、提交或推送。认证安全专项、编辑器验收、法务签核及设计伙伴确认继续后补，不判完整 T1.8／阶段 1 完成。
