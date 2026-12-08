# T2.3 完整人审计划到正式造型候选

后续候选准备与恢复页面见[正式造型候选工作台](appearance-native-workbench-phase2.md)。以下保留本批候选内核接线时的边界。

2026-11-25，接续[人审编辑与完整原请求恢复](appearance-recognition-review-workbench-phase2.md)。本批新增完整人审变体的正式 Appearance 候选编译、实际来源读取、直接／共享采用源检查、HTTP 和 SDK。没有创建真实候选、执行采用或生成媒体；候选准备／恢复页面仍待接入。

## 复用正式 Appearance

[纯编译器](../../packages/ir/src/appearance-native-prepare.ts)使用已有 v09 包中的 appearances 集合，不新增造型表或结构版本。只有 reviewed、无 needs_work、非空的原人审计划可准备；一次包含该计划全部变体，不在通用拆选中丢弃部分人审范围。

每项 Appearance 保留原计划身份、人工名称／描述、原角色与完整连续 sceneIds，初始版本为 1，reference_asset_ref_ids 为空。没有图片、Asset 或已生成媒体的假引用；图像变体和原素材引用随后单独接入。

宿主只分配原 change／operation 身份，原计划身份不被替换。新身份必须完整、互不重复、未占用；保留完整原 readSet，验证整个 proposed package。现有正式候选 512 KiB 上限继续适用，过大明确 INPUT_LIMIT，不裁剪描述、readSet 或少提交几个变体。

## 完整范围检查与新增成员

assertAppearanceNativeSource 重投影原集／连续场范围的全部正文、节拍、台词、人物索引、原造型库存及 readSet。比较只将全局 revision／相邻 schema 标识恢复为原上下文值，允许不影响所消费剧本的全局进展；实际包、目标身份、依赖版本和所有已消费内容仍须一致。

因此不仅已有行的 version 变化会过期，新增 scene／beat／line 或该角色 Appearance 等旧 positive readSet 中不存在的成员也会被捕获。显式连续范围外、未消费且不改变上下文的全局进展可以保留；不会将新原文填入旧人审计划。

## 实际闭合来源

[origin reader](../../packages/server/src/anchors/appearance-native-source.ts)在 caller client 上读取实际原 review、run 和 recognition_results，匹配完整 owner/native／runDigest／generatedDigest／task／source 元数据及 expectedReviewDigest。用实际保存的模型结果重新编译完整人审 record，并要求 recordDigest 与原记录一致；不接受客户端提供的 plan 或本地回执作为正式来源。

人审记录已由保存端要求实际 succeeded／awaiting_review 和完整四步。这些闭合原记录在候选采用阶段只读，不再领取或锁定任务，不分配／结算预算、不请求模型，也不依赖当前安装的模型配置。

[native adapter](../../packages/server/src/anchors/appearance-native-selection.ts)准备时捕获当前显式双版本与 adopted head，读取闭合来源，再编译整份原计划。private evidence 仅保留完整原命令、reviewRecordDigest 和原 candidate basePackageDigest，不复制整份原文或模型结果到 generic intent。

只读 isCurrent 对调用者已经加载并展示的 head 重投影完整范围，避免另读一个不同 head。过期为 stale、未知存储问题为 unavailable，直接／共享候选据此阻止采用；旧正向 readSet 未变化的新增成员同样能被标记过期。

## 同一 native 事务采用

assertForAdoption 使用版本宿主提供的同一 client：

1. 读取并重建原实际 review／run／result，匹配 private 原证据。
2. 读取确切原 candidate base snapshot，核完整包摘要；从实际原计划和原 change／operation IDs 重编完整 request，核实际 native changes.request。
3. 仅取得该 native projects 行的 UPDATE 锁，读取其当前 adopted snapshot，完整重投影原消费范围；该锁持续到 VersionStore 完成采用和写回执。

没有 task／budget／可变 source 行锁、第二连接或事务嵌套，不引入 task→native 反向锁链。current source 的新增成员不能插在检查和采用之间。既有 adoptGuarded 对已 adopted 的原决策跳过新 freshness 判断，以及拒绝后只恢复不可逆历史 ACK 的协议保持；不因并发已采用而重新执行候选。

ProjectApplication 的直接采用与 shared workbench 使用同一个 adapter。manual source 新增可选 appearanceReview，无默认值，旧省略字段的 canonical digest 保持；casting 与 appearance 两类私有来源不可混装。直接 operations.selectable 和 shared indivisible 都保持整包，通用选择请求明确拒绝拆选该来源。

## 接口、装配与现有能力声明

- `POST /api/v1/projects/:projectId/anchors/appearance-candidates`：现有 candidate:write，原 applicationId 幂等头；先重放原 intent，新准备才检查 source／baseline 并创建候选。
- `POST .../appearance-candidates/read`：现有 project:read，以完整原命令查实际候选；不会调用 finishCandidate 补写提交。

SDK prepareAppearanceNativeCandidate／readAppearanceNativeCandidate 捕获 16 KiB 完整命令，匹配 owner／ref／actor／base／applicationId／native project，以及完整 add appearances、不可拆选的 operation metadata。

API owned runtime 的 prepare／isCurrent／assertForAdoption 方法身份固定并加入既有 accept／drain。main 向 shared runtime 传同一来源端口。既有 shared adopter 能力声明只在 appearanceNative 配置存在时增加 camery_appearance 的 run／result／review 必需列级 SELECT 和 schema USAGE；未授权写入、DDL、任务或媒体能力，没有执行角色探测或修改部署授权。

## 后续与运行状态

下一步把实际人审回执接到候选准备／原请求恢复页面，再接按集段图像变体。当前只有待审原生文字造型候选源码，不代表已创建、采用、出图或完成 T2.3／阶段 2。

本批仅源码开发及一般／TypeScript／数据库源码审阅。未运行测试、验证、类型检查、lint、构建、CI、SQL／迁移、CLI、服务、worker、浏览器、实际配置／模型／预算／文件或网络操作，未提交推送。真实锁、过期、候选和采用行为未知；认证／安全专项与指定外部验收继续后补。
