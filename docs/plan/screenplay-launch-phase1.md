# T1.6 编剧生成显式启动与原 run 确认

承接[常驻宿主](screenplay-worker-phase1.md)，补真实分集到 generation run 的显式启动入口和页面。依用户要求，本批只开发及阅读源码，不执行测试、验证、类型检查、lint、构建、脚本、数据库、迁移、浏览器、模型、网络或 CI，不提交推送。

## 完整来源与受信模型档案

来源继续使用原 ScreenplayPrepareApplication 的真实项目身份映射、原 screenplay.describeSource、原大纲／语速／五模块与完整前账解析。source／context／previous 三份完整值沿原 64 MiB、连续字节／摘要和身份游标读取，不提供猜测的语速、模块或空前账。

部署 preset 只从原 createScreenplayModelRuntime 提供。页面可读 label 与完整 execution（含模型身份、证据类型、reservation、价格和 limits），没有密钥、URL 或 HTTP 可写的 profile；preset.digest 是规范 SHA-256(execution)，不含显示 label。

新命令固定真实 native project、episode、原 snapshot、package/context 摘要、完整规则、notes、preset 摘要，以及仅分配一次的 runId 和候选 ID。冻结不请求；另行明确确认才保存 run。JSON 请求最多 32 KiB，原 store.start 的独立 32 KiB 领域预算还包含 key/execution，不隐式放宽。

## 旧命令先恢复，首次保存再检查

启动应用先沿原 read 与 captureScreenplayGenerationProgress 重放已有 run、实际来源及输出／交付完整性，核原作者、完整 wire command、真实 execution 摘要和 source pins。已存在的原 run 不先读取新 preset、新 native project 或当前 source。

没有原 run 时才解析实际普通项目到 native target 的持久映射，核对本次部署 preset，并调用原 store.start。领域 start 新增可选 expectedContextDigest；仅提供时保留于 run 和原命令摘要，首次保存时核完整 context。没有该字段的旧 run／旧命令继续使用原构造，旧摘要不重写，没有数据迁移。

保存后沿原 enqueueScreenplayTask，保留固定 task/call/reference。原 dispatcher 优先处理已存在的任务／已付尾部，再检查需要新建任务时的来源。HTTP 不直接调用模型，实际执行仍由单独启动的 scoped worker 完成。

## 原 run 确认与任务未知

run-record 只读取原 run，匹配当前原作者与整个冻结命令；它不依赖新 preset、当前来源或写开关，不入队、不重发模型。回执 dispatch:not_requested 仅表示这次只读确认没有请求调度，不说明历史上未调度。

若保存 run 成功但 enqueue 或响应失败，客户端保留未知原体。可原体重试以恢复原 run／task，或明确读取原 run 确认。已保存 run 也可由常驻 worker 在后续扫描发现；只确认 run 不能冒称原任务已排队、稿件生成完成或预算已结算。

回执绑定整个 wire commandDigest、原作者、run／候选、来源、context/preset 摘要和原创建时点。task 分支只给实际原任务 ID 和状态，不发送完整 journal；人审、原生采用和四账交接均为 not_loaded。

## 页面状态与原命令

页面需明确载入父页真实分集、填写真实 rules／notes、读取来源和部署档案，再冻结一次 IDs。第 15 类 pending 镜像在发送前同步保存到 App 当前窗口内存；按实际 client/generation/tenant/user/project 隔离，项目切换或认证失败先 detached，旧回调不能清理 detached 或新范围命令。

冻结体重试与只读确认不重新生成 ID，不要求读取新来源。所有 POST 异常继续保留未知；只在精确原 ACK 后清除。原 14 类命令与固定写入面板保留。成功后可显式把实际 runId 带入原生成记录输入，仍需另行点击阅读，不自动获取结果或采用。

## 配置与未执行边界

`CAMERY_SCREENPLAY_LAUNCH_ENABLED` 默认 0；启用时要求已配置同租户 Project runtime 和原 CAMERY_SCREENPLAY_ENABLED 固定项目／作者部署。独立 `CAMERY_SCREENPLAY_START_ENABLED` 默认 0；没有模型 preset、写开关或实际原作者不允许新的启动。scope 与原 candidate:write／project:read、可信 screenplay:prepare 保持，认证安全新建设继续后补。

新 launch runtime 使用独立 source/task pool，构造不触发任务或 provider；API close 释放两池。实际最小角色、来源与任务库安装和生产模型须外部准备，不自动迁移、授予或启动 worker。

新增 GET `.../editorial/screenplay-launch/capabilities`，POST source、value、runs、run-record，沿原 editorial 请求 32 KiB、响应 960 KiB。runs 需要唯一 Idempotency-Key 精确等于原 runId；只读 record 不要求该头。旧人工候选、generation reader 和显式 delivery 路径不变。

真实模型／预算／故障恢复／并发／容量、构建、浏览器、编辑器、法务和设计伙伴验收均未执行；本批不判完整 T1.6 或阶段 1 已完成。
