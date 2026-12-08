# T1.2 / T1.4 / T1.6 上下游制片链路阅读

日期：2026-11-23。状态：源码开发；接续[持久关联](production-lineage-phase1.md)，未执行验收。认证安全专项及外部验收后补；按用户要求未运行测试、验证或 CI。

## 原记录与关联

新增 `@camery/ir/production-chain` 共享只读契约，整体上限 320 KiB。请求沿用下游 productionId／expectedIntentDigest。响应包含完整下游记录、可空的完整上游记录、两份原 recordDigest 与整体 chainDigest；状态严格区分 not_linked、upstream_not_loaded 和 linked_at_read。

服务端先调用现有下游 record，读取实际 journal、owner、生成、人审、剧本采用与四账证明。仅在已存 v3 关联存在且同项目上游 reader 已接入时，再通过现有 AdaptationProductionApplication.record 读取真实原上游记录。同 scope／owner、原批次／意图摘要、五件套运行／候选／人审摘要必须与保存的关联相符，并有真实 outline_reviewed 记录。

原故事文档 SHA 与五件套材料 sourceDigest 含义不同，不互相比较；原意图和 Outline 原运行摘要承载完整绑定。已配置 reader 的缺失记录、冲突、拒绝或存储错误继续作为受控错误返回，不伪装成“尚未接入”。没有已存关联的旧批次不会按标题、来源或当前配置补关联。

接口为 `POST /api/v1/projects/:projectId/editorial/screenplay-launch/production-chain`，沿现有 project:read。复用 ScreenplayLaunchModule 的可选上游只读接线；不增加凭据、开关、迁移、写入、运行或审批端口。

## 明确读取与完整导出

SDK 绑定实际 tenant／project／subject／批次／原意图，核完整外层 SHA 与嵌套两份原 recordDigest。面板从已选的真实原批次明确读取；请求 epoch、selection 指针及 loadedRecord 指针防止取消、换身份或切记录后的旧回包覆盖。返回的实际 downstream 成为当前展示记录，chain 与该同一对象绑定；普通重读、目录切换或能力刷新清旧 chain。

面板分别展示原材料版本、StoryBible 人工确认、五件套人工审稿和实际剧本／四账就绪数。只读链路不新增 pending，不改变现有 22 类未知结果恢复；不启动模型、写任务、人审或采用。

导出使用完整紧凑 JSON 加换行，按全部 UTF-8 字节限制 320 KiB，超限不截断。仅当前可见 scope、当前 chain 及同一 downstream 指针可导出；浏览器下载不构成已保存到磁盘的确认。

## 观察边界

observation 固定为 separate_reads。上下游是分别读取的实际记录，不宣称同一事务或永久当前。原生大纲采用在此不另行读取，质量和合规始终 not_loaded；linked_at_read 只说明原关联与本次读到的上游证明相符，不表示整个阶段完成。

本轮未运行测试、验证、类型检查、lint、构建、脚本、Git、CLI、SQL、数据库、迁移、浏览器、渲染、服务、模型或 CI；未提交推送或读取真实链路。运行兼容、真实链路和完整阶段 1 仍待执行验收。
