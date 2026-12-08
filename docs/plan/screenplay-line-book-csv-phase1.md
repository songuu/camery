# T1.6 台词本 CSV 导出开发记录

日期：2026-11-23。状态：源码实现；未执行运行验收。

原编剧记录页新增“导出完整台词本 CSV（含原估时）”。使用当前实际 candidateId、candidate／reviewed 变体与原 reportDigest，沿既有完整输出读取入口取得原台词本和原估时。不会只导出当前分页或角色筛选，也不另算语速或调用模型。

CSV 使用 UTF-8 BOM、逗号和 CRLF，全部单元格按双引号规则转义。第一行为列名，随后一条 `record_type=source` 来源记录及完整 `record_type=line` 台词记录；无台词时仍保留来源记录。台词按原全局 sequence 排序，同名角色按实际 ID 与 version 分开。

台词列包含场景／节拍／台词 ID、角色 ID／版本／名称、原声音类型、lipSync、原计数单位及估时上下限（ms）、台词和演绎。各行携带项目、候选、变体、原输出／报告摘要、分集、标题、台词总数、原语速配置与估时依据。`timing_measured=false`、`native_adoption_proof=not_loaded`、`handoff_proof=not_loaded` 明确保留。

表格软件可能解释为公式的可读文本加前导单引号；`title_json`、`character_name_json`、`text_json`、`delivery_json` 是对应完整原字符串的 JSON 编码，JSON 解析可恢复原文，包括引号、换行和前后空白。CSV 是制作整理副本；完整原 JSON 与既有 TXT 入口继续保留。

TXT 和 CSV 共用台词本身份／顺序约束。CSV 另核逐句估时与原场景、节拍、台词 ID、声音、顺序及完整覆盖，拒绝重复场景／节拍与反向估时区间；读取入口同时核原头的场景／节拍数量、语速配置、依据与估时合计。最大文件 8 MiB，超限或任一读取失败均不交付残缺下载。沿既有 scope/client、epoch、真实 header 指针和未知 pending 隔离，切换期间的迟到读取不能触发下载。

本轮未运行测试、验证、类型检查、构建、CI、服务、数据库、浏览器或模型，未导出真实文件、提交或推送。认证安全专项、编辑器验收、法务签核及设计伙伴确认继续后补；本记录不判定完整阶段 1 已完成。
