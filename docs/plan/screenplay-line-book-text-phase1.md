# T1.6 完整台词本可读文本导出

接续[原编剧记录](screenplay-records-phase1.md)，为已经读取的实际 candidate 或 reviewed 输出增加完整 UTF-8 TXT 台词本。依用户要求，本批仅开发及阅读源码，不运行测试、验证、类型检查、lint、构建、数据库、浏览器、模型、网络或 CI，不提交推送。

导出先读取原 output_record 的唯一完整行，再沿原分块／字节长度／摘要／严格 UTF-8 下载协议取得完整原 JSON。它不收集当前 line_book 的分页，也不消费当前 scene/speaker 筛选，避免把第一页或单角色误当整本。

浏览器核实际 scope、context、output digest、原分集、标题和完整行计数，并重算去除自身 digest 字段的完整输出摘要。source report／slice 窗口变化仍由原读取服务拒绝，不自动切变体、换来源或用另一稿补齐。

新增浏览器安全的纯 renderScreenplayLineBookText。输入沿原完整台词本 schema 与 4 MiB 预算，核原行数、顺序全覆盖、全局唯一台词身份、原 sequence、角色 ID 唯一和声音／口型标记一致。按真实 order 输出全部台词，不按 potentially 同名的角色名合并；每条保留原角色 ID／版本、scene/beat/line ID、四类声音、原 delivery 和原 text，包括其中原换行、空格与 Unicode。结果最多 8 MiB，超限明确失败，不截断。

TXT 的来源前缀保留真实项目、候选、变体、output/report 摘要；内容仅为原 JSON 的可读副本，不是回导协议、录音／TTS 实测、人审或原生采用证明。原完整 JSON 导出继续可用，机器处理仍使用原结构数据。

页面只由明确点击发起；原 scope/session、epoch、AbortSignal、active 和 loadedHeader 身份阻止迟到文件下载。普通读取与原准备／审稿／生成／交付流程互斥，原 15 类 pending 保持，不新增冻结命令或任何服务端写入、模型调用。

真实浏览器下载、容量、Unicode 与来源并发联调，认证安全、编辑器、法务和设计伙伴验收继续后补。本批不判完整 T1.6 或阶段 1 完成。
