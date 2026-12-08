# T2.2 页面选图与原选择恢复

2026-11-25，接续[原生候选／人工采用](anchor-casting-native-selection-phase2.md)。本批将已读取原图交给现有候选准备与版本审阅，新增完整本地原选择格式和只读原请求查询。只有源码产出，未实际打开页面、读取图片或提交候选。

## 从真实原图进入选择

[图片并排](../../packages/web/src/AnchorCastingImagesPane.tsx)仅为已实际读取、SHA 对应且经浏览器解码的原图提供“选择此原图准备候选”。尺寸不符可继续查看，但不可进入选择。选择只把原 entry／saved preparation／accepted launch／progress／candidate 身份交给父级，不立即发请求。

[选择工作区](../../packages/web/src/AnchorCastingSelectionWorkspace.tsx)以自定义 hook 留在未按 scope 重挂的 AnchorCastingWorkspace 中。原准备面板移除、切换身份／项目或离开锚点页，不丢弃已冻结的原选择；原图 Blob URL 仍由图片区独立回收，不把像素写入恢复文件。

用户先填写锁定理由，再明确冻结。冻结读取当前 catalog 和 workbench head，要求精确 native 归属、原 author、可写 v0.9 及已开放选择；以当前选择基线固定一次 applicationId、assetId、lockId。原生成目标、归档、种子与依赖不刷新，是否仍可采用由服务端原生编译器裁决。

发送候选准备之前，同步保存完整原体并标记可能已发送。POST 不绑定导航取消信号；实际 ACK 只挂到同一 retained entry，跨 scope／client／epoch 时隐藏，错误不更换请求身份、归档或 CAS。新原选择不能覆盖已有待处理请求。

## 完整恢复文件

[本地格式](../../packages/web/src/anchor-casting-selection-pending.ts)为 `camery.anchor-casting-selection-pending/local-v1`，包含完整原准备 pending、对应 saved preparation、原 launch command／accepted receipt、当时完整 progress，以及完整 selection command。捕获上限 4 MiB，UTF-8 文件上限 5 MiB；超过上限拒绝，不截断。旧准备／启动文件的解析和预算保持原样，本区单独接收原选择文件。

捕获绑定所有原 scope／native／author／preparation／launch／task 摘要，进度的候选顺序／种子与原准备一致，选中归档须 completed／matched 且摘要对应。文件不含凭据、媒体正文、目录、服务地址或宿主工作流。存储在本地的回执只用于关联原意图，不证明当前服务端受理、当前文件或采用状态。

导入后为 detached／unknown，不自动绑定、发送或采用。明确恢复时用当前原身份实际读取准备与启动，并比对完整原命令和摘要，再查询原选择候选；原键不存在不解释为此前未发送。原准备／启动读取失败则不绑定。原选择返回 prepared 时，可按相同请求继续完成原生候选准备，不从文件制造 ACK。

## 只读查询与进入审阅

新增 `POST /api/v1/projects/:projectId/anchors/casting-selections/read`，body 是完整原 selection command。查询基于当前真实业务／native／author 映射和原 command digest，要求 actual intent 为对应私有 casting source，再投影现有候选。它没有幂等写头，不调用 finishCandidate／submitWithReceipt，不读取或发布素材文件，不分配新身份；可返回已有但尚未提交 native 的 prepared 原意图。

SDK 新增 readAnchorCastingSelection，与准备调用复用有界 command／scope／base 回应匹配。页面只接受实际 API 返回的对应 managed manual 候选，要求完整三操作且均不可摘取。只有已读取的原生候选能导航到既有版本审阅，传递原 project／application／candidate 身份；不在图片区自动采用或解除原锁。

只读／冻结操作在活动或连接改变时取消，异步摘要迟回不能挂到新 scope。完整原选择 POST 保留到原 entry；导出可在断线时进行。明确移出只释放本地记录，不取消服务器操作、不删除已发布文件，也不解锁。

## 尚未运行的部分

本批只修改源码并进行只读源码审阅，未运行测试、验证、类型检查、lint、构建、CI、SQL、CLI、服务、worker、浏览器、真实配置／凭据／文件导入导出／媒体或网络操作，未提交推送。实际显示、断线恢复、候选提交、文件发布与人审采用尚未运行验收。真实费用确认、部署接入与后续阶段 2 工作继续推进；认证／安全专项和指定外部签核仍后补。
