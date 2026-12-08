# T1.8 / T1.10 从原审阅报告返回原剧本

同日追加[质量报告返回原大纲](editorial-outline-return-phase1.md)，两类原稿各按真实选择器及独立摘要定位，不互用业务主体 ID。

日期：2026-11-24。状态：源码实现，未执行运行验收。

原质量／合规报告的真实来源周期新增“带入这一周期的原剧本地址”。仅对 screenplay 且已加载 recordSelection 的周期开放，缺少原选择摘要时明确说明未加载，不从 episodeId、报告主体 ID 或当前正式 head 猜候选。

## 地址保留原报告与原变体

新窗口内返回引用最多 8 KiB，保留 tenant／业务项目／当前阅读 subject、原报告类型／runId／runDigest／reportDigest、实际周期、原 sourceDigest，以及原 candidateId、candidate／reviewed 变体和 preparation／review 摘要。必须来自报告中唯一的指定周期，捕获后冻结。报告 SHA、来源快照 SHA 与原稿准备 SHA 各自保留，不互相替换。

App 先核当前 prepareBinding、scope、client、身份与项目，再带入原剧本记录页，清冲突的原生成／下一集导航提示。FormalScriptPane 只转交地址，不切换正式项目、分集或快照；窗口内原 pending 类型及未知恢复保持。新导航没有 API、写端口、模型调用、持久化或新 pending 类别。

## 明确读取后才定位

原编剧记录页顶部展示原地址和“明确读取并定位报告引用的原稿”。读取仍用既有 screenplayRecordsHeader，核原租户／项目、候选、变体、准备摘要；reviewed 还核真实人审摘要。成功后才切换原记录头和分区选择，原原生项目／分集对照继续显示。失败、取消或迟到回包不覆盖此前已读 header／page／来源绑定。

报告当时使用 candidate，而候选后来已有 review，仍可阅读原 candidate 正文；不能静默改读 reviewed，也不把后来的 review digest 当作报告当时的候选来源。原创建／审阅／采用入口继续使用各自已有条件，这项历史阅读没有放宽来源当前性或采用权限。

读取绑定 epoch、活动状态和实际 incoming navigation 对象指针；换地址、隐藏或换 scope/client 后旧回包不切记录。有人审、准备、定稿、交付或启动锁时不能接受返回地址。成功定位后普通重读继续保留原返回 pins；手工修改输入或另选实际候选时才明确解除。仍由用户按需读完整分区／原文及导出，不自动开启人审或保存稿件。

本轮未运行测试、验证、类型检查、构建、CI、浏览器、服务、数据库或模型，未读取真实报告／稿件、执行人审、提交或推送。认证安全专项、编辑器验收、法务签核及设计伙伴确认继续后补，不判完整 T1.8／阶段 1 完成。
