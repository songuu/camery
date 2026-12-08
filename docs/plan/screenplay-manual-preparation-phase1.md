# T1.6 人工剧本候选准备

承接[原编剧记录阅读](screenplay-records-phase1.md)与[人工审稿](screenplay-human-review-phase1.md)，补上从正式分集进入人工候选准备的工作流。本记录描述源码开发；按用户要求不运行测试、类型检查、lint、构建、数据库、浏览器、模型或 CI，也不提交推送。认证安全专项及编辑器、法务、设计伙伴验收继续后补，不判完整 T1.6 或阶段 1 完成。

## 写作来源与完整前账

正式剧本页提供实际 native project、选中 episode 与 snapshot revision。客户端给出的 native project 仅供比较，服务端使用既有项目身份绑定解析真正写入目标。来源读取调用原 `PostgresScreenplayStore.describeSource`，消费已采用大纲、角色／地点／改编引用与完整前账原证明；缺少正式来源或前集依赖时保留原领域拒绝。

四类声音的语速与首集五模块沿原 `ScreenplayRulesSchema` 显式输入，不补造默认语速或模块。原首集配置允许 null 的语义照旧，规则缺项由原领域问题描述。来源头包含实际 episode、snapshot/package/context/rules 摘要与完整值引用，不把历史采用完整性称作当前原生采用或交接成功。

`source`、`context` 和 `previous` 独立读取；后者包装为 `{previous: 原值或 null}`。完整 context 包含原大纲、人物、改编资料、四账与 rules。各区按完整规范 JSON UTF-8 字节摘要读取，最多 64 MiB，单块最多 256 KiB，响应最多 960 KiB。原 scope、当前身份／会话与 source/section/value 摘要固定游标；来源变化拒绝继续拼接旧值。页面明确读取完整值后才能展示或导出完整 JSON，不用摘要代替全文。

## 人工稿与原候选事务

人工稿使用原完整 `ScreenplayDraftSchema`，保留场景、节拍、台词声音、改编来源、首尾钩子、模块、连续性与计划停顿；稿件仍限 1 MiB。显式冻结时才生成一次本地 candidateId，并固定原快照、package/context 摘要、rules 和完整 draft。冻结不发模型、保存或审稿请求。

`POST .../editorial/screenplay-prepare/candidates` 沿既有 `candidate:write` 与内部 `screenplay:prepare`，仅调用原 `PostgresScreenplayStore.prepare`。native preparation 新增可选 `expectedContextDigest`：首次写入前比较真实 context，保存字段与原 commandDigest；旧输入不含字段时，旧 command／preparation 摘要保持原构造，不要求数据迁移。原生成交付调用可继续省略该字段。

原候选查找与精确 commandDigest 比较依旧早于 fresh source 读取；HTTP 层不加新的当前来源预检阻塞已提交命令的旧回执恢复。服务端核对原 scope、native target、actor、episode、快照／package／context、完整 rules/draft 与原 commandDigest。回执是实际保存的 preparation/candidate 摘要、作者／时间及来源当前性；不表示已人审、采用、写入正式正文、交接或下集账本已消费。

保存会调用原确定性候选逻辑生成实际问题、估时、台词本和连续性结果。候选内的待审问题仍交由后续人工审稿处理，不把候选保存称作全部错误已解决。成功后可显式打开该真实 candidateId 的原记录，再沿已有审稿流程继续。

## 待确认命令与运行配置

冻结命令同步保留到 App 原身份／项目镜像。未知结果只重试同一原命令，不生成新 ID 或替换来源；切换会话／项目或 401/403 不静默清除。恢复不自动提交，导出不含凭据，移除本地记录不撤销可能已保存的候选。关闭窗口前未导出的内存内容仍可能丢失。

独立 `CAMERY_EDITORIAL_SCREENPLAY_PREPARE_ENABLED=0` 默认关闭，还需要 editorial 运行时、已有项目身份绑定和原 writer／权限。来源读取与准备写入能力分开表示。source/value 请求为 32 KiB，candidate 请求为 8 MiB，原 native 候选与 preparation 大小预算保留；没有新表或迁移。

来源大值分块会重新读取原来源，实际容量、并发和交互没有运行证据。本文不代表真实模型出图、编辑器导入、完整安全校验或远端 CI 已完成。
