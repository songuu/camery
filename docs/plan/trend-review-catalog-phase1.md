# T1.14 本人审阅任务目录与原命令重新打开

日期：2026-11-23。状态：源码开发，接续[原任务与报告进度阅读](trend-review-progress-phase1.md)。认证安全和外部验收后补；未运行测试、验证或 CI。

## 真实登记目录

新增 `@camery/ir/trend-review-catalog` 和两个既有 project:read 边界下的 POST：`catalog`、`selection`。目录复用实际 review_tasks 的同一 tenant／project／subject 查询、完整登记 SHA 校核、C 字节排序和 20＋1 keyset 分页，不枚举共享队列或读取别人的任务。游标绑定当前 session 和 scope，应用校验实际顺序与续页尾项。

registry 新增可选 catalog 读口，和原工作器 list 共用私有 page；原 list 的 taskId／entryDigest 返回字段保持。目录只映射实际登记的角色、原定 availableAt、来源模式与 selector、配置版本、机制数量和原 preset 标签。没有读取任务当前状态、费用、来源有效性或人工决定，原定时间不冒充创建时间。

无 launch 的原内部任务明确标为 legacy_task，可以看到真实登记元信息，但不会被补写成公开创建证明。它们继续沿已有任务／报告归档或交付文件阅读。公开任务标为 public_intent，可从目录明确打开完整原命令，无须记住 taskId 或保留本地文件。

## 只读重新打开

selection 输入为目录中的原 taskId 和 expectedRegistrationDigest。应用先读本人真实登记，核所选摘要，再返回实际 launch 的完整 command／preparation 和同一原命令保存回执；缺行、摘要变化和无公开 launch 均明确失败。历史阅读不依赖当前可新建、当前作者部署值、来源或模型 profile，不调用准备、保存、enqueue、模型或结算。

目录及两项请求上限为 64 KiB，完整 selection 响应限 128 KiB；超过上限不截断。SDK 核 scope、task 和所选登记摘要，再核完整 selection、command、preparation、receipt 与 preset SHA。公开契约同时约束 command／preparation／receipt 的原身份、来源、时间、配置与摘要关系。

## 工作台衔接

趋势工作台明确读取本人目录、逐页选择公开任务。读取与翻页沿原 epoch／scope／client 和页指针围栏；selection 额外逐项核所选条目的角色、原时间、来源模式／selector、配置、机制数量和标签。保存结果未知时保留原 pending，不允许目录操作覆盖它。

打开只恢复已确认 savedPayload 和回执，不建立待发送 pending，不自动请求实际进度或重发保存。文件导出仍保留 unknown 恢复语义，供日后明确只读确认；实际任务进度、报告地址与费用继续沿已有显式读取流程。scope/client 改变时旧目录与已确认视图隔离，未新增自动本地持久化。

## 当前边界

本次只修改源码与进展记录。未运行测试、验证、类型检查、构建、CI、SQL、数据库、迁移、服务、浏览器或模型，未读写真登记、提交或推送。源码阅读不构成运行证据，目录、重新打开、真实进度和完整阶段 1 仍待实际验收。
