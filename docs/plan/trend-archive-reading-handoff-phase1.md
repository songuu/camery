# T1.14 · 真实归档接续本地审阅札记

2026-11-24，接续 v2.1 阶段 1。本轮仅源码开发与阅读审阅；按用户要求未运行测试、验证、类型检查、构建、CI、浏览器、服务、数据库或请求，未提交推送。认证安全专项后补。

## 从哪份记录继续

原在线归档已经能读取本人 task／report 的历史头、分区、原观测和完整记录导出；原本地札记能打开导出文件，但此前二者需要人工下载再选文件。

本轮在实际 `record` 分区的完整包装行增加“带入下方本地札记”。只接受当前头与当前页实际返回的 index 0、total 1 原行；其他摘要、机制或匹配行不作为完整报告交接。沿用 `readTrendArchiveValue`，完整读取并核原值字节数／摘要／续页关系，返回不可变 Blob；大 record 引用没有截断或重新拼造为报告。

App 接收时继续绑定原 client、generation／访问项目、tenant 与 user，向同页札记提供待接收项。交接不下载文件、不写服务端、不调用模型，不读取新来源来替换历史报告。

## 明确打开，保留已有备注

待接收项先展示原 task、report、选区、截止和完整字节数。用户可以先导出当前备注、收起待接收项，或明确打开并替换本页阅读本。到达新归档不会自动清空旧内容。

明确打开时在本地读取完整归档包装，核本人范围、task／report、request／report 摘要、归档时间、完整来源、捕获状态与版本、选区全文、配置／证据／覆盖和每项机制计数，并按原 canonical SHA-256 核完整 report。沿用原导出契约及 67,239,936 字节上限，不以头部或摘要页冒充全部 evidence／positions。

读取和摘要计算期间，停止、切换可见状态／待接收项／上下文会使旧结果失效；新打开文件或导入备注也会停止这次带入。备注编辑、清空或其他本地阅读替换同步推进修订标记，旧异步结果不得覆盖后来输入；文字改后再改回也不会恢复旧回调资格。失败保留原阅读本和备注，重新尝试仍需明确打开。

## 历史状态与原流程

打开后仍使用原机制目录、完整来源位置、分页证据展示、备注导入／导出和展示数量记录。首次只计本次实际展示页，不从归档总数、头部计数或旧备注恢复“已读”集合。

原 native_head／candidate_preview、candidate proof、版本和 captured 状态保持；currentSourceProof 仍未读取，历史 report 不能证明当前来源有效。humanDecision 保持 pending，本地备注保持 local_notes，不写共享评论、不产生签核、不采用候选，也不改原趋势任务或未知命令。

## 源码入口

- `packages/web/src/TrendArchivePane.tsx`：当前 record 行的完整值读取与交接。
- `packages/web/src/trend-review-reading-handoff.ts`：有界原归档捕获、完整包装和 report 摘要绑定。
- `packages/web/src/TrendReviewReadingOffer.tsx`：待接收预览、显式打开、停止与旧结果丢弃。
- `packages/web/src/TrendReviewPane.tsx`：原本地阅读本、修订保护及明确替换。
- `packages/web/src/App.tsx`：原身份／client／项目范围内的页面接续。

没有新增 API、依赖、SQL、后台任务、待处理命令族或默认启用项。运行行为与阶段 1 整体验收尚未证明。
