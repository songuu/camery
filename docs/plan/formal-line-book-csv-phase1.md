# T1.6 · 原生正式台词本 CSV

2026-11-24，接续 v2.1 阶段 1。本轮仅源码开发与阅读审阅；按用户要求未运行测试、验证、类型检查、构建、CI、浏览器、服务、数据库或请求，未提交推送。认证安全专项后补。

## 同一正式快照的整集交付

正式剧本页新增“导出本次原生台词本 CSV”，读取当前实际 episode／version 和正式 snapshot／write。它从原 ProjectReadStore head 投影，不从候选审稿的 local ID 台词本、手填正文或旧审稿估时重建正式内容。

TXT 和 CSV 共用实际场景／节拍／台词排序与完整覆盖检查，按 scene.order_key／ID、beat.order_key／ID、line.order_key／ID 排列。说话人按真实 character ID 解析，同名角色不合并。原 TXT 模板保持，默认无 format 请求仍走 TXT；运行及逐字节兼容性尚未验证。

## CSV 内容

文件为 UTF-8 BOM、CRLF 分行、逐格引号转义。首条 source 记录保留完整元数据，真实零台词集也有 source 行，不伪造空台词。

- tenant／访问项目／原生项目／package／schema、正式双版本和请求 subject。
- 分集 ID／version／顺序／标题、原 target_seconds、完整 scene／beat／line 和 lockedLine 计数。
- 每行真实 scene／beat／line ID、version、order_key、全局 sequence、beat kind 和说话人 ID／version／name。
- 四类原 voice_kind、原 line_locked、only_rendition_ids 的完整 JSON、text 和 delivery。
- 标题、顺序键、说话人名、台词和演绎说明的 JSON 伴随列，保留精确原字符串。

可读格沿既有编剧 CSV 惯例处理可能被表格软件当作公式的前缀，JSON 列用于恢复准确原值；不能仅凭可读格还原原文。未完整 Unicode 不做 UTF-8 替换，整份导出报错。全部 UTF-8 字节限 8 MiB，超限不删行、不截断为完整文件。

`target_seconds` 是原创作目标；CSV 没有补造语速 profile、plannedPause 或估时，不把目标写成实际录音时长。metadata／header 继续为 timing_measured: false、adoption_proof／handoff_proof: not_loaded。line_locked 只表示本次快照存储状态，不推定整集已定稿或已经签核。

## 原导出接口

复用原 export-header／export-value 两条只读 POST 路由，新增可选 `format: utf8_csv`，不新增 API 路由、权限或后台任务。CSV header 格式为 utf8_csv、kind 为 native_episode_line_book_snapshot；TXT 仍为 utf8_txt／native_episode_text_snapshot。契约绑定格式与 kind，SDK 与下载端核请求格式。

CSV 续页绑定格式、原 episode／version、全文 digest／byteLength 及原 source，不能混用 TXT 续页。TXT 的默认请求与原游标地址结构保持。

浏览器沿原完整文档读取器按最多 32 个 256 KiB 分片收齐，核 source／episode／字节偏移／总数／无重复游标、完整 SHA-256 和 fatal UTF-8 后才交给浏览器下载；CSV MIME 与扩展名明确为 CSV。停止、换分集／版本／上下文时原读票据失效，无部分文件下载。原 `readFormalScriptTextDocument` 名保留兼容入口。

源码入口：IR formal-script 契约、server projects/formal-line-book-csv.ts 与 formal-script-application.ts、web formal-script-export-download.ts、api.ts、FormalScriptPane.tsx。无新依赖、SQL、迁移、待处理命令族或默认启用项；运行行为和阶段 1 整体验收尚未证明。
