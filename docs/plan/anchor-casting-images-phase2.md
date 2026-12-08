# T2.2 原候选图片读取与两图并排

2026-11-25，接续[实际进度](anchor-casting-progress-phase2.md)和[原启动页面](anchor-casting-launch-workbench-phase2.md)。新增原图 binary GET、浏览器有界字节读取和手动两图并排源码；没有读取真实图片、运行浏览器或发送请求。

## 只读实际归档

[casting-media.ts](../../packages/server/src/anchors/casting-media.ts)提取 `PostgresCastingMediaReader`，复用原单行读取、完整归属／确定性 objectKey／receipt 摘要／实际 bytes SHA 校核。原写入类继承该 reader，保留 archive／probe 和原事务逻辑；API 不再需要配置假 probe 才能读取图片。

新增 `GET /api/v1/projects/:projectId/anchors/casting/preparations/:preparationId/candidates/:candidateId/image?archiveDigest=...`。仅接受确切归档摘要；不接受文件路径、provider URL、MIME、预览格式或变换。复用既有 project:read 与原 owner／native 映射，没有新增认证流程或绕过访问规则。

[应用层](../../packages/server/src/anchors/casting-application.ts)先用实际进度 reader 证明该原候选已有 completed archive，然后读取实际媒体行。请求摘要、完整 receipt／reference／task／candidate、SHA、字节数、图像元数据、规格和归档时间均须一致。大 blob 读取发生在进度事务结束后，不跨大对象读取持有 task 锁。

只有真实非空、最多 64 MiB 原字节才返回 `StreamableFile`；固定原 MIME／长度、生成 basename、private no-store 和 nosniff，没有 JSON base64 膨胀、图片重编码、文件系统读取或 ComfyUI 请求。API runtime 仅用已有 pool 装配 reader，不增加角色或迁移。unknown archive 即便 host 已存某些字节，仍须先完成原 journal 恢复，公有图片入口不把未完成步骤升格为完成归档。

## 浏览器字节证明

[SDK](../../packages/web/src/api.ts)在既有认证、same-origin／no-store／无重定向传输上增加可选 typed response decoder，旧 JSON 路径保持不变。`readAnchorCastingImage` 先捕获完整 progress，核 owner／project／task 与进度摘要，再以原 candidate／archiveDigest 读取 binary。

使用有界 stream，不依赖未受界的 arrayBuffer。MIME、声明长度（如有）、实际完整字节数和真实 SHA 必须对应原 journal 摘要；超量、截断或错体均拒绝，不拼接为假图片。reader 在完成／失败时取消并释放；fetch 沿用既有 30 秒 deadline 和调用者取消信号。不接受 HTML／SVG 作为栅格候选。

## 明确读取、最多两图

[AnchorCastingImagesPane](../../packages/web/src/AnchorCastingImagesPane.tsx)接在真实进度区中：每次手动读取一个已有完成归档的候选，最多持有两张预览，按原候选顺序并排。没有完成归档时按钮不可读，不显示示例图片；已满两张时先移出一张再选其他原候选。

SDK 字节证明后还需 `createImageBitmap` 确认浏览器可解码且图像大小受界，再创建本地 Blob URL。caption 保留原 decoder 的像素事实，不因浏览器 EXIF 朝向改写准备规格；像素规格不符的实际归档仍可查看并明确标记，不修复性重出图。

client、完整原 reference、progress digest 与活动 epoch 变化时在 render 即隐藏旧图，并中止在途读取、释放旧 URL。Bitmap 迟回仍 close，不挂到新 scope；移出、显示失败、切换和卸载均按确切 URL 回收。图片组件不轮询、不 POST、不删除原归档、不结算预算或生成原生 Asset。

页面分别表达 journal 归档摘要和下方实际字节读取，避免已读图片后仍断言“尚未读取”。仅已核字节并解码的原图可成为预览；读取成功不是艺术质量、权利、费用或正式采用签核。

后续已补[原候选进入项目素材文件](anchor-casting-materialization-phase2.md)、[原生候选准备／人工采用](anchor-casting-native-selection-phase2.md)及[页面选图／完整原选择恢复](anchor-casting-selection-workbench-phase2.md)。图片组件仅发出选择意图，候选准备需在常驻工作区明确冻结并提交，正式采用仍走版本审阅。继续推进真实接入与后续阶段 2 功能；没有自动安装行为。

本批仅源码开发与只读源码审阅。未执行测试、验证、类型检查、lint、构建、CI、SQL、API、服务、浏览器、worker、ffprobe、实际图片读取／处理、文件导出或网络请求，未提交推送。真实传输、显示与资源回收仍未运行验收；认证／安全专项和指定签核继续后补。
