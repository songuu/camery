# T1.5 / T1.6 · 下集实际前账明细

2026-11-24 接续 v2.1 阶段 1。本文仅记录源码开发；依用户要求未运行测试、验证或 CI，认证和安全专项后补。

## 实际前驱到四账明细

原生四账页面读取真实下集约束后，在完整 previous 值下增加四账明细。该值来自原 resolver 实际选中的 v2 已采用前账，不从候选投影、历史证明头或下集序号重建。

用户仍须明确读取完整原值；原完整 UTF-8 字节、摘要、candidate／constraintDigest／section 及 scope／会话绑定保持。读入后展示下集原地址、本次读取双版本、前账原分集、账本来源快照、原采用修订、实际来源候选／changeId／snapshot 及原证明摘要。

事实／知情／角色状态／伏笔复用既有四账分页、搜索、原状态及证据阅读。活动、退役、尚未回收和已回收各自保留；每条证据仍可明确读取原事件版本的完整正文。完整 previous JSON 与下载继续保留。

## 原记录与窗口

新增公开 `ContinuityNextPreviousSchema` 只描述此端口实际返回的 `{previous: 原 v2 完整记录}`，保留原 scope、native target、snapshot、origin 和账本，不改变领域旧 v1/v2 或任何序列化摘要。此端口原核心已要求 v2，不把旧 v1 静默补成 v2。

包装按原前账 4 MiB 预算捕获，内部账本继续按原 2 MiB／8192 数组预算捕获。将业务 tenant/project、原生 project、实际原来源候选／change、proof digest、snapshot ID／版本、采用修订与原约束头逐一绑定；账本分集须为该原 sourceEpisode，不能是下集。

账本来源快照必须早于原采用修订，采用修订不得晚于本次下集读取快照。native tenant 与业务 tenant 分属不同命名空间，不进行错误等值比较，native target 的实际绑定继续由原服务端 resolver 建立。

`previous.digest` 保留其原证明摘要含义，只与原头字段匹配，不改当作去掉自身字段的任意新正文 hash。明细显示的完整源值摘要为外层 previous 包装摘要，与原证明摘要分别保留。

## 行为边界

沿原 readNextValue、scope／candidate／context／epoch、取消与人审／写入锁；窗口变化继续清旧约束值，不改读新的前驱或清除原 pending。

没有新 API、SQL、连接、迁移或模型调用，不自动启动下集、生成、保存审阅、采用、确认真人交接或导航。原 `screenplayReadiness:not_checked`、`humanHandoffConfirmed:false`、`modelStarted:false` 保持，读取明细不将其改成通过。

## 尚未执行

未运行测试、验证、类型检查、构建、CI、浏览器、服务、数据库或模型；未实际读取前账明细、启动下集、提交或推送代码。运行表现、编辑器验收、法务签核与设计伙伴确认仍后补，不据此判阶段 1 完成。
