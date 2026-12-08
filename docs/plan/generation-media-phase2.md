# T2.14 生成结果下载、归档与作者挑选源码

日期：2026-11-30。承接[默认启动与资源控制](generation-runtime-phase2.md)，新增原输出清单、实际图片归档、受权原图下载和作者挑选。认证／安全专项与运行验收后补；本轮没有实际下载、探测、归档或生成任何图片。

后续已补明确项目文件发布、完整正式关键帧候选及人工审阅／采用接线，见[正式入库与候选记录](generation-publication-phase2.md)。本文记录的私有 choice 含义保持不变。

## 固定完整输出，再处理实际字节

默认 dispatcher 对已记录 `remote_succeeded` 的原 generation 启动独立归档 lane；它不领取替代生成任务、不改 seed，也不调用 prompt。原 paid task 的 terminal／资源释放流程与媒体归档分开，归档不会再次预占费用或把估价当账单。

`GenerationArchiver` 使用原 preparation／operation／remoteId 和确切连接 pin，只允许 GET。首次从原远端任务读取完整 files，按安装上限检查数量与文件身份，再先保存不可变 manifest 和稳定 candidateId，之后才下载。未配置 `maximumOutputImages` 时仍为一张；可明确声明 1–8 张，只有显式声明才新增 pin 摘要字段，旧省略字段的 pin 不变。

按 image 计价时，提交前按声明的最大图片数预占；按 request 计价仍是一次请求。输出超上限、重复文件或文件描述不完整会拒绝，不截取前几张，也不自动修复生成。文件名／子目录沿既有 Comfy 约定检查，不接受 URL、路径穿越或不完整 Unicode。

清单固定完整 owner／native target、generation／operation／preparation、原请求 SHA、remoteId、连接 SHA、原镜头 pin／完整 context SHA、模式 ID／digest、原请求种子、请求尺寸与完整输出成员。模式的可能长版本正文仍留在原 preparation，清单只投影有界身份，不截断原正文。

## 独立归档租约与 SQL 原档

新增显式 migration 0005，包括 output_manifests、candidate_archives、generation_choices 和原挑选回执表；旧迁移 SQL／checksum 不变。所有归档属于现有 integrations 账本，不把远端状态塞回 workbench link。

归档有自己的十分钟数据库时钟租约和 bigint fence，不要求原 paid task 仍有活 lease。claim／renew／freeze／save／finish 先取得原 manifest 行锁，再检查 owner／fence／未过期；已过期处理者不能写入新 claim 的结果。失败只保留原清单／候选身份／已存字节，记录五分钟后可恢复，不清空原档或换 remoteId／文件。

每张文件经既有 Comfy downloader 读取实际 bytes，再经原实际 raster probe 确认为单帧 PNG／JPEG／WebP。保留 SHA、完整 bytes、实际 MIME／尺寸、请求规格比较及归档时间；真实 bytea 和不可变 receipt 在同一 SQL 行事务提交。单张及整个原 generation 的图片总量均不超过 64MiB，不截断图片、不重编码或缩放。

重试先读原 manifest 和已有 bytea，核完整 receipt／原成员／SHA；已有图片不重新下载或覆盖。全部齐全时可只依赖 SQL 原档恢复 complete，即使原连接配置已变更也不必连接 provider。只有缺清单或缺字节时才解析原 pin；解析不符时明确保留原请求，不换连接。

finish 逐项读回实际原字节和 SHA 后，才在同 fence／活租约下确认整个批次 complete。部分已归档图片可以单独预览和下载，但批次未完整或图片尺寸不匹配时不能挑选。尺寸不匹配的真实图片继续保留，标记 mismatch，不冒充合格候选。

## 不挤掉主任务的后台下载

归档使用独立、最多一个在途的 archivePending lane，调度主 lane 继续处理原任务与资源，不等待整批图片下载。停机先停止新领取，再等待已接受的 dispatch 和 archive 两路结束，最后关闭自有 pool。

同一连接的主任务与归档共用本地有界 HTTP 队列和原 maxInFlight：普通请求优先、归档仅 GET 且低优先，等待支持 AbortSignal。请求正文与上传 bytes 在等待前复制。避免 `maxInFlight=1` 时后台下载让原输入确认／prompt 立即收到本地并发错误而被错误固化为 not_sent；原有超时和队列上限仍保留。

HTTP 等待队列与 SQL 的物理生成并发槽分别计数。快照／字节复制在任何 HTTP 前失败会明确归为 not_sent，不伪造未知远端效果。

## 原图读取与候选挑选 API

| 项目内 POST 路径 | 行为与完整预算 |
| --- | --- |
| `generations/candidates/list` | 原 generationId／1KiB；最多 8 个完整候选，256KiB 回复；仅读 SQL，不触发 provider 下载 |
| `generations/candidates/media` | 原 generationId／candidateId／archiveDigest，1KiB；从实际归档返回完整 raster bytes，最多 64MiB |
| `generations/candidates/select` | 原候选／回执 SHA、期望挑选修订与理由，8KiB；固定原 Idempotency-Key，回复最多 32KiB |
| `generations/candidates/selection-receipts/read` | 原 key／可选命令 SHA，4KiB；只读原回执，回复最多 32KiB |

沿用 Project 原实际业务授权与作者作用域。原图端点返回实际解码 MIME、完整长度、附件名和 no-store；没有 provider URL 或本机路径从浏览器直接读取。SDK 在首个 await 前捕获 owner／命令，核完整 manifest／receipt 摘要与成员关系；binary 按 chunk 约束完整长度、MIME 与原 SHA 后才返回 Blob。

作者挑选只有 `private_generation_choice_only` 含义，不是正式 Asset、panel／shot 写入或版本采用。每份选择绑定原 native target、确切镜头和完整 context SHA；同一原画面上下文可以在不同参数／种子／模式的归档候选之间比较。挑选事务先恢复同 scope／key 的原回执，再读实际完整原字节、匹配规格和批次 complete，核 bigint 期望修订后原子更新当前 choice 与不可变回执。

不同请求基线冲突时不自动换 key。读旧成功回执不因后来有新挑选而丢失，也不把旧结果写回当前服务器选择。费用、生成任务和媒体原档不因挑选而重建、删除或结算。

## 页面与跨刷新恢复

关键帧工作区新增 contact sheet，沿原纸色／橄榄色样式显示实际候选、原请求模式／种子／尺寸、实际规格与 SHA。支持输入原 generationId，或从当前已确认 link 的原 submitKey 读取任务；没有新建 generation／prepare／预算按钮。

每张原图需明确读取预览，再可下载实际原文件；只有完整批次中的规格匹配图片才能固定挑选。页面还可阅读整个原清单、归档回执与挑选记录。图片 URL 在替换、换页、换 scope 与卸载时释放，迟回只能归原 epoch；不生成示例图或把空目录当完成。

固定挑选后，原 scope／key／完整 command 独立保存；可导出／恢复 `camery.generation-choice/local-v1` 文件。文件导入只恢复意图，不发 POST。明确保存先查原 key，原回执存在则恢复，否则才按原 command／原 key 写入。未发送的读取在离页或换连接时同步取消并使 ticket 失效；已经发出的 POST 保留原操作等待结果，跨 epoch 不将 ACK 附到新范围。

已确认原回执与当前 choice 分开；读取较旧回执不会把页面上已知较新 choice 降回旧 revision。移出本地请求不撤销服务器挑选。正式素材发布、正式候选变更及人审采用仍须走后续版本控制流程，本批不会直接覆盖正式 keyframe。

## 源码审阅与未运行事项

数据库／归档租约、领域／下载调度与 TypeScript／React／SDK 三面仅做只读源码审阅。修复后台 HTTP 并发挤掉提交、已有完整原档仍依赖新连接，以及离页后的文件／哈希迟回和旧回执读取覆盖新 pending 四类问题；修复复读未见新增确定问题。

实际启用仍需要既有部署文件、真实 Comfy 工作流／模式、probe、素材根、显式安装至 migration 0005 及相应角色权限。既有 workbench grant／verifier 与跨服务权限专项后补；没有自动 DDL、GRANT 或认证绕过。持续观察、真实账单证据、正式素材物化／采用与编辑器验收仍按各自边界接续。

未运行测试、验证命令、类型检查、lint、构建、评测、CI、CLI、脚本、SQL／迁移、服务、浏览器、HTTP、真实下载、图片探针、媒体／模型或 Git，未提交推送。实际编译、交互、下载归档、并发恢复和候选挑选结果未知。
