# T1.6 原编剧估时与台词本阅读

2026-11-24 阅读接续：[原候选稿与已存人改稿对照](screenplay-variant-compare-phase1.md)沿同一实际准备和人审读取双方完整草稿，分页查看字段改动并保留原稿阅读，不替代原生候选局部采用。仅源码开发，未运行测试、验证或 CI。

为正式剧本阅读页增加原编剧候选／人审版本的估时、语速依据、台词本和完整输出阅读。此记录描述源码开发；按用户要求未运行测试、验证、类型检查、数据库、浏览器、模型、依赖安装或 CI，未提交推送、未启动服务。认证安全专项、编辑器验收、法务签核及设计伙伴确认继续后补。

## 真实估时来源

原生正文没有保存原编剧语速档与计划停顿，不能从当前台词长度补一个默认语速或零动作时长，然后称为正式剧本的原估时。本入口复用 `PostgresScreenplayStore.read` 的原来源重放和候选／人审输出完整性，读取实际 `preparation.candidate` 或 `review.output`。

使用者明确输入真实 candidateId 和 candidate/reviewed 版本。缺失人审版本时返回不存在，不回退到候选。两种版本分别保留原 outputDigest，实际草稿标题与原 context 分集标题分开展示。

展示原 `ScreenplayTiming` 的配置依据、总毫秒区间、逐场景／节拍／台词的估时和可计量文字单元，以及原 `rules.speech` 的四类声音语速、profile ID 与版本。计划动作／停顿来自原节拍，不补为零。目标秒数是原分集创作目标，既不是配置估时，也不是录音或成片实测。

## 完整原字段与原顺序

可读分区包括语速档、场景估时、指定场景的节拍估时、指定节拍的台词估时、台词本、原草稿场景／节拍、问题、人审保留理由，以及 `output_record` 完整所选输出。

台词本按原全局 order 读取，保留真实角色 pin／姓名、scene/beat/local line ID、sequence、四类声音、完整 text／delivery 及原 lipSync 语义；场景／角色过滤只改变当前目录范围，过滤总数不冒充整集完整数量。ID 来自原记录，不猜测本地 scene/beat 下标。

原问题的 detail、audienceImpact、remedy、collateralImpact 和原 path 等全部保留，人审保留理由不删除原问题。完整输出另保留 draft 顶层 title、openingHook、closingHook、modules、continuity、原 report、完整 timing、lineBook 的标题／版本／顺序及所有原字段；不能用场景目录替代完整草稿。

## 历史完整性与当前正式版本

报告头保留真实 preparation/candidate/output/context 摘要、原 native project／source revision／package digest、来源分集、目标时长及真实人审作者／时间／记录摘要。

`baseCurrentness` 描述原准备基线的对照，采用后原生快照变化时可能是 changed；它不等于已采用内容当前性。`sourceStatus:historical_integrity` 不证明原输出就是当前正式正文。`nativeAdoptionProof`、`handoffProof` 均为 `not_loaded`，`timingMeasured:false`。

页面仅提示原 native project／episode 与正式阅读页当前选择是否相同；ID 一致不替代实际采用／交接证明。父原生项目或分集选择变化不自动重读、覆盖或重新匹配原历史记录，实际采用条件仍由原版本／交接流程负责。

## 传输与运行时

新增 `/api/v1/projects/:projectId/editorial/screenplay` 下的 capabilities、header、page、value，只沿用 `project:read` 和内部 `screenplay:read`。没有写入、审稿、模型调用、锁修改或采用权限。

报告元信息摘要绑定真实 preparation/output、版本、人审记录与基线当前性；具体分区 sliceDigest 绑定实际完整 rows 和选择器，游标进一步绑定当前 user/session/scope。分页按实际完整行前缀返回，不切掉行字段。每页默认 20，最多 50；输入沿 editorial 的 32 KiB，响应沿 960 KiB。

超过内联阈值的完整原记录提供摘要和字节长度，明确尚未完整读取。显式导出按原地址、report/slice/value 摘要读取最多 64 MiB 的完整 JSON，核对连续字节、base64url、SHA-256、UTF-8 和对象形状后才交浏览器下载。累计接收行数不等于人已读或已审。

复用原 editorial 总运行时及同一 scripts 实例，`CAMERY_EDITORIAL_ENABLED=0` 默认关闭；没有新增数据库表、迁移或额外开关。共用受控 response 映射仅补 ScreenplayError，原 Quality／Compliance 错误语义保持。

后续新增独立默认关闭的[编剧人工审稿](screenplay-human-review-phase1.md)，需载入完整原稿、重新预览并冻结理由后另行确认；原只读分区另外增加 reviewed 变体的 `review_record` 完整原审稿读取。审稿保存不会自动采用原生正文。

后续[已有生成记录阅读](screenplay-generation-reader-phase1.md)读取原 generation run、完整生成结果和实际 delivery；仅真实交付记录提供显式带入原候选的操作，仍需另行读取原报告头，不自动开始模型或审稿。

大量来源历史反复读取、完整输出大值开销和交互性能尚无运行证据。本轮不判完整 T1.6、阶段 1 或整体目标完成。
