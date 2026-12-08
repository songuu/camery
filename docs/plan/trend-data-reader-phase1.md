# T1.14 真实热点日报与原观测阅读

将真实趋势仓库接到现有热点页，与原离线接收回执／简报文件工具并列。此记录描述源码开发；按用户要求未运行测试、验证、类型检查、数据库、浏览器、模型、依赖安装或 CI，未提交推送、未启动服务。认证安全专项、编辑器验收、法务签核及设计伙伴确认继续后补。

## 已存日报与真实收件箱

复用 `PostgresTrendDigestStore.readInbox/readDigest`，读取实际制片收件箱元信息和已存不可变日报。收件箱按原 generatedAt/digestId 游标翻页，不伪造总条数；readAt 是原仓库字段，看页面不调用 markRead。

日报可以由真实收件箱条目明确打开，或由用户填写真实 digestId 打开。原 readDigest 继续核对 tenant、digestId、配置版本／摘要、日期和完整记录摘要；缺失返回不存在，存储失败不伪装成零数据。不会自动扫描所有日报、生成替代日报或读取示例文件。

日报属于 `tenant_shared_digest`：经既有当前项目 `project:read` 读取同租户共享研究背景，不声称它是当前项目私有产物。当前 tenant 来自宿主配置及已认证会话，不接受正文自报租户或采集器权限。

## 原排序、覆盖与历史状态

读取原 groups、指定分组的完整 items、notices、collectors，以及完整 record。分组保留 platform/list/period/scope，条目保留原 rank、metrics 的 name/value/unit/window/kind、sourceAt/collectedAt/receivedAt 及原 momentum 的可比基线，不重新混排为跨平台热度分数。

GROUP_TRUNCATED 等原提示继续保留；当前选择和已接收页不冒充全部观测历史。header.counts 是实际日报已选分组／条目／提示／采集器数量，coverage.observationsConsidered 等保持原口径，不把选择数量当作全仓库观测数量。

日报 `generatedAt`、windowStart/windowEnd、coverage 及采集器 inactive/counts/rejectionRate 都是生成时快照。`healthAsOf=generatedAt`，过去的 COLLECTOR_INACTIVE、NO_NEW_DATA、ALL_DATA_STALE 不自动宣称当前仍然如此。新入口不读取当前调度状态，保留 `schedulerStatus:not_loaded`。

## 从日报回到原始 JSON 观测

大条目即使尚未完整载入，也保留日报中的真实 signal/item/collector、来源和接收时间、标题及 URL 元信息。只有实际 items 行可以选择读取原观测；调用固定 digestId、expectedRecordDigest、真实 groupIndex 和 signalId。

应用先确认 signal 确实属于该已存日报分组，再调用只读 `PostgresTrendObservationReader`。原 SQL 固定 tenant_id/signal_id 参数、原联合主键定位，沿用只读事务和 UTC 毫秒 receivedAt 投影。规范记录重建、canonicalUrl、signal/item/collector、批次键及包括原 raw 的完整 intakeDigest 均与原存储绑定。

应用进一步核对原观测的 tenant、signal、item、collector、receivedAt 以及完整 normalized record 与日报选择一致。任意同租户 signalId 不因格式正确就可从这个入口枚举；未出现在所选日报分组的观测在读取原表前拒绝。

返回完整 StoredTrendSignal，包括原规范 record、raw JSON、batchKey 和实际 observationDigest。这里保留原输入 JSON 的全部字段，不宣称保留原网页／网络响应或 CSV 文件的原始字节。URL 只是原出处链接，不由服务端或工具抓取源网站。

## 分页、完整值和会话

各接口输入 32 KiB、响应 960 KiB；原行超过内联阈值时返回摘要和字节引用，明确尚未完整读取。逐页只返回可装下的完整行前缀，不剪正文／指标字段冒充完整条目。

日报 recordDigest 绑定完整原日报，分区 sliceDigest 绑定实际分区／分组及完整 rows；游标进一步绑定 tenant/project/user/session。原观测的分区摘要另绑定原日报、group、signal 和实际 observationDigest。原值导出按各自地址读取，最多 64 MiB，核对连续字节、base64url、SHA-256、UTF-8 及完整对象 JSON。

完整 record 导出的原 JSON 仍可交给既有离线简报工具。普通页与原观测使用不同值地址，不能把某条原观测结果挂到后来选择的另一行。输入／分组／页／行切换取消旧读取，隐藏和卸载停止读取，身份或项目变化隔离旧响应；累计接收行数不表示人已读或已审。

## 默认关闭与范围

新增 `CAMERY_TRENDS_READER_ENABLED=0`，默认关闭；开启时使用 `CAMERY_TRENDS_READER_DATABASE_URL` 或 `_FILE`，tenant 必须与主应用一致。只创建既有日报 store 和新只读观测 reader，资源由主应用关闭流程释放。

不调用 publish、markRead、startSchedule、stopSchedule、模型或采集器写入口，不新建表、应用迁移、发放采集器令牌或开放匿名接收。T1.13 认证与采集器权限专项仍后补。

后续在趋势审阅页新增[原规则报告归档阅读](trend-archive-reader-phase1.md)，使用各自的 owner/task scope，不将租户共享日报身份冒充个人归档身份。两类读取共用只读运行时，文件工具仍保留。

实际数据库容量、历史重读／大值成本、运行调度和交互尚无本轮执行证据。完整 T1.14、阶段 1 和整体目标仍未判定完成。
