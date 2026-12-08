# T2.3 正式造型时间线与适用变化

2026-11-25，接续 T2.2 图片候选选择。本批开始造型时间线的正式来源读取、投影、API／SDK 与页面；文字变化识别、生成造型变体、原生候选采用仍继续开发。没有运行页面或真实项目请求。

## 复用现有事实源

v0.5 至当前 v0.9 已有 `appearances`：版本、character_id、描述、scene_ids 和 reference_asset_ref_ids。本切片直接读取这些记录，不另建本地造型事实库、不修改既有 schema、不猜测根锚点与人物的绑定。

[协议](../../packages/ir/src/appearance-timeline.ts)有 characters、timeline、variants 三个只读 section，query 16 KiB，response envelope 128 KiB，每页至多 50 条完整记录。回执明确 source=native_adopted_snapshot、recognitionState=not_requested、mediaState=not_generated、adoptionProof=not_loaded；已采用 native 快照不冒充完整剧本定稿或后续造型采用证明。

[投影](../../packages/server/src/anchors/appearance-timeline-project.ts)使用正式 episode／scene 的 order_key 再按稳定 ID 排序；既存造型只按实际 scene_ids 确定登记适用。人物关联场景为剧本 character_ids、实际台词 speaker 所属场景及造型适用索引的并集。台词含旁白／画外音，不能推出画内出场；只有造型索引关联时单独显示剧本未列入该人物。

每场为无适用、唯一适用或多项重叠，不自动挑选其中一项。相邻观察两端都唯一时才比较精确 appearance ID／version，标同一适用或明确切换；任一端缺失／重叠则保留 undetermined，不沿用更早的造型。首场只为所选范围的首次观察，不声明人物的初始造型。按集读取时不带入范围外的隐含状态。

先计算完整范围的相邻关系和总计，再分页，因此下一页的 previous 仍是同一完整序列中的上一观察，不会因分页变成首次观察。目录提供人物造型数及不同来源的场景数，variants 提供指定人物／场景的全部登记适用项、精确版本、描述长度与素材引用数；没有把引用数量当成可用图片或已选造型。

## 现有读取链上的接口

[AppearanceTimelineApplication](../../packages/server/src/anchors/appearance-timeline-application.ts)复用 Project host 的身份映射与 native head reader，一次实际 adopted head 产生一页。绑定当前业务／native project、snapshot/write 双版本和 owner/session；cursor 另绑定 section 与人物／集／场选择。后续页版本不符即拒绝，不自动刷新来源继续拼页。

`POST /api/v1/projects/:projectId/anchors/appearance-timeline/read` 是只读 body 查询，没有幂等写头、原生提交、新身份、模型／媒体调用、新 pool／DDL 或启动探测。每页保持完整行：若预算不足缩小页长并用实际 end 生成 nextCursor；单条仍超限则报错，不截断标签或数据冒充完整记录。HTTP envelope 另预留边界空间。

SDK readAppearanceTimeline 捕获 query，绑定业务 owner、section、双版本、人物／集／场及页长／唯一性／顺序；页面额外绑定首次实际 head 的 native project／schema，以及后续 actual page 的 project／package／schema，避免映射变化后把新结果拼进旧来源。

## 页面

[AppearanceTimelinePane](../../packages/web/src/AppearanceTimelinePane.tsx)位于现有锚点工作区，手动读取正式人物目录、跨集时间线、只看某集和指定场景全部适用造型，三种 section 均独立分页。无默认人物、示例造型、自动轮询或自动采用。

scope、client、generation 或 active 改变时 render 立即隐藏旧页，取消读取并隔离迟回；正式版本改变时提示明确重读目录。不修改现有锚点／试镜 pending，不保留可冒充正式记录的导入时间线。纸色、绿／赭色边框及窄屏流式布局沿用现有锚点样式，未做浏览器布局验收。

## 继续工作与证据边界

后续已补[完整原文来源与带证据识别内核](appearance-recognition-phase2.md)，仍需持久化执行、人工审阅和按集段变体准备／生成。本切片没有以既有适用索引代替剧本语义识别，也没有生成图片或提出正式造型变更。

仅源码开发与只读源码审阅。未运行测试、验证、类型检查、lint、构建、CI、SQL、CLI、服务、worker、浏览器、真实配置／凭据／媒体／文件导入导出或网络操作，未提交推送。实际接口、页面、分页和并发行为未知。认证／安全专项、编辑器验收、法务签核及设计伙伴确认继续后补；阶段 2 尚未完成。
