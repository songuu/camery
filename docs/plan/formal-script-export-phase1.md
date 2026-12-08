# T1.6 原生正式快照整集剧本记录导出

2026-11-23：源码开发记录。按用户要求，未运行测试、验证、类型检查、lint、构建、脚本、SQL／数据库、浏览器或 CI；未提交推送、未启动服务或实际请求接口。认证安全与外部验收后补，不判完整 T1.6 或阶段 1 验收通过。

## 实际导出来源

接续[完整候选剧本 TXT](screenplay-script-text-phase1.md)，补齐原生正式快照的整集记录导出。两者是不同来源：原候选／reviewed 变体导出保留，新增入口只读原 FormalScriptApplication.current 的实际 adopted native head，经既有项目映射／project:read 及 expectedSnapshotRevision／expectedWriteVersion 核对，再核真实 episodeId／episodeVersion。

新增 POST `/api/v1/projects/:projectId/formal-script/export-header` 与 `export-value`，复用原 ProjectHost 读端口，无新数据表、SQL、连接池、迁移、写开关、授权或模型任务。

读取该分集全部实际场景、节拍和台词，逐级核真实祖先，按原 order_key／ID 顺序排版。原场景 title、script_text、开场与结束状态、场地名称与版本、节拍类别／必需标记／摘要、四声音台词、真实说话人 ID／名称／版本、演绎、原对象 ID／版本、locked 与限定表现版本均保留。相同姓名不合并，不因当前场景／说话人过滤或当前分页丢行。

原生 scene.script_text 和独立 beat／line 对象可能重复叙述，分别标明原字段，不用文字去重推测哪一份是权威。目标秒数仍是创作目标，锁定台词数量只描述本次快照。已存四账快照只显示数量，完整四账、采用／交接证明未加载；不能以导出或全部锁定直接认定审批、真人交接、成片质量或法律签核通过。

没有场景的实际分集仍能导出快照记录，但文件明确“尚无场景对象”，不把空内容冒充完成剧本。

## 完整字节与窗口

服务端确定性生成 UTF-8 TXT，源字段不 trim／替换／裁剪；不完整 Unicode 明确失败，避免编码替换原文。正文、身份头、分隔与尾换行共同限制 8 MiB，超过即拒绝，不提供截断副本。实际导出场景／节拍／台词计数须与整集原对象覆盖一致。

头部返回真实源 schema／package／双版本、分集元信息、完整计数、锁定台词数、完整 byteLength／SHA。每个 value 请求均重新核同一原生双版本和分集版本、重建同一完整文档并核预期 byteLength／digest；每页最多 262144 字节，base64url 游标绑定真实 source、user／session、原分集及文档 digest／总长。源在下载中变化时拒绝继续，不拼接新旧窗口。

浏览器下载器另核源映射、schema／package／双版本、所选原分集身份及完整原计数，逐块核 canonical base64url、连续 offset、总字节、游标循环，最多 32 块覆盖 8 MiB。完整 SHA 与严格 UTF-8 核对后才创建下载 Blob；中断、过期、缺块或未知结果均没有部分“完整剧本”文件。

正式阅读页按钮明确导出当前所选分集的全部原生记录，不取当前筛选。沿原读取 ticket、active、scope 与下集导航世代取消，切换或断开时旧响应不能触发下载。回执提示不宣称人审完成；新读取／导航清旧提示。文件名由真实分集 ID／版本和完整文档 SHA 组成。

这是只读可读副本，不增加 pending、不改正式正文、锁、原候选或四账；原 19 类 pending 和未知原命令保持。所有 HTTP、UTF-8、大稿、完整覆盖、取消及页面运行证据待后补，未以源码审阅代替执行验收。
