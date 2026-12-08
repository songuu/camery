# T1.11 评论原锚版本全文对照

日期：2026-11-24。状态：源码实现，未执行运行验收。

讨论头下新增“明确读取锚点版本的完整原文”。当前台词已变化或已删除时，原评论仍可按服务器保存的原锚点查历史；不会把旧 quote 附到当前文字、恢复台词或重新挂评论。

## 由原线程查原对象版本

新增只读 `POST /api/v1/projects/:projectId/line-comments/historical-source`，沿原 project:read。请求只有实际 threadId、期望线程修订及讨论头的原生读取 snapshot／write 窗口，不接收自报锚点、台词正文、作者或任意历史对象地址。

原评论宿主先按真实 caller 项目范围读保存线程，核原 threadId／revision，再读实际原生项目头并核原 anchor.projectId 与请求窗口。复用原 reads.history，以保存的 lineId 和 lineVersion 定点查一行；beforeVersion 为原版本＋1，MAX_SAFE_INTEGER 分支避免溢出。没有新增 SQL、表、迁移、连接池、角色或写端口。

返回须为同一读取窗口、唯一非删除历史行及同一原版本；原 lineId／version／beatId／speakerId／kind 和 UTF-16 quote 均与原锚精确一致，并核历史记录修订不晚于原锚观察修订。缺版本、窗口变化、契约不支持或超限都受控失败，不改用最新版本或相似文字。完整响应沿原 960 KiB 与 JSON 边界，不截断全文。

原 package／scene／episode 等锚元信息保留，但本次只读取历史 line，故 `ancestryProof=not_loaded`；这不是所有祖先历史、当前正文、采用或四账状态证明，也不承诺线程之后没有新回复。

## 阅读与导出

SDK 核 threadId／线程修订／双版本，面板再逐个标量核完整原 anchor。完整旧台词中以 mark 标出原 `[start,end)`，原 delivery 单独展示；可以导出完整历史行、原锚和本次读取上下文 JSON，字节超限不提供残缺文件。

组件绑定实际 client／generation／项目及同一讨论头对象，另用 epoch／AbortController／活动和父操作锁隔离旧回包。换线程、重读头或原操作在途时取消／阻止旧读取；只读面板不触碰评论正文、回复、理由、当前选区、未知结果或 root pending，不自动请求或改动状态。

未找到原版本只表示本次未取得完整原记录，原评论锚仍保留；权限／存储错误不伪装成没有历史。线程或原生窗口改变时需明确重读讨论头后再读历史。

本轮未运行测试、验证、类型检查、构建、CI、浏览器、服务、数据库或模型，未读取真实历史、导出文件、创建评论、提交或推送。认证安全专项、编辑器验收、法务签核及设计伙伴确认继续后补，不判完整 T1.11／阶段 1 完成。
