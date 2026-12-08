# T1.15 · 可复用 CSV 列映射模板

2026-11-24，接续 v2.1 阶段 1。本轮仅源码开发与阅读审阅；按用户要求未运行测试、验证、类型检查、构建、CI、浏览器、服务、数据库或请求，未提交推送。认证安全专项后补。

## 模板范围

在原本地批次准备页的 CSV 映射区域增加模板导入／导出。文件协议为 `camery.trend-csv-mapping/local-v1`，严格包含 sourceHeaders、mapping 和 ignoredSourceHeaders；只保留列名配置，不携带原行、collectorId、幂等键、凭据或接收结果。

每份完整 UTF-8 JSON 模板最多 1 MiB，可带单个 BOM。原列目录仍最多 128 个、各 512 UTF-16 单元，名称有效且唯一。目标继续使用原 15 字段，五个必需字段齐全、来源列实际存在、同一来源不能重复分配。原映射检查抽为共享 captureTrendCsvMapping，文件解析与模板共用，数据行解析和原位置保持。

ignoredSourceHeaders 必须恰好是未映射列的完整补集；不能遗漏、重复或混入已映射／陌生列。模板须匹配当前 CSV 完整目录的精确名称和成员，允许原列换序，由原解析器按名字重新定位；不猜测近似列名、裁剪额外列或默许丢数据。

## 明确预览与应用

只有原页已明确应用的映射可以导出模板。读取模板只新增本地预览，展示全部字段对应与完整忽略目录，不修改已有映射、原 CSV、批次标识或已准备产物。

用户明确应用预览后，才设置对应关系并确认忽略所列其余原列，清除旧准备产物。采集器与批次键仍由原页保持，必须继续明确准备全部原行；后续 JSON 仍强制 dryRun=true，服务端平台范围／幂等／逐条回执继续由原接收应用负责。

模板读写独立于原文件读取。父页 revision、当前原文件对象、子项 serial／operation、active／blocked 围栏共同丢弃旧结果：换文件、清空、隐藏、父读取或改稿后，旧模板不能覆盖新输入；文字改回也不复活旧应用资格。停止只丢弃未完成读取结果，不写文件、上传或回滚外部状态。

## 原示例与兼容

新增[完整模板示例](../examples/trend-intake/external-columns.mapping-template.json)，对应原[虚构工具 CSV](../examples/trend-intake/external-columns.csv)。原 external-columns.mapping.json 仍是供人工参照／解析函数参数使用的裸 mapping，不自动当作新模板导入；模板格式不能混用。

源码入口为 IR trend-intake-files.ts、web trend-csv-mapping-template.ts、TrendCsvMappingTemplatePane.tsx 和 TrendBatchPreparePane.tsx。无新 API、依赖、SQL、后台任务、待处理命令族或默认启用配置；原列匹配不证明来源内容真实、字段口径相同或采集器已获授权。运行行为与阶段 1 整体验收仍未证明。
