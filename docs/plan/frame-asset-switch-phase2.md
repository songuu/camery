# T2.14 选中采用用途的图片切换源码

日期：2026-12-01。承接[图片用途追踪与候选影响](frame-asset-usage-phase2.md)，补上跨用途页选择目标、读取其他正式采用图、实际预览、确认整包范围、原请求恢复和人工审阅采用。本轮未运行应用、读取真实图片或创建实际候选。

## 保留未选用途的绑定

本流程通过另一个正式图片 Asset 承载替换版本／变体，原 Asset 继续保留。因为既有素材引用按 ID 解析，选用不同 Asset 身份并为每个目标新增独立引用，才能保持未选用途在原正式基线中的绑定。

每包明确选择 1–32 个排序唯一的 panel，固定其原 panel／shot／reference pin。目标必须当前采用原 ready image Asset，且引用为 actual/keyframe；只在候选清单中的用途、其他 Asset、不同正式基线、重复目标或已变化的绑定不能混入。

每个目标产生两项 native 操作：新增用途明确的实际关键帧引用、完整修订该 panel 并把采用项设为新引用。panel 原正文、旧候选引用和其他字段保留；原 Asset／原用途引用／新图 Asset 均不修改，未选 panel 不进入操作包。旧图仍在被切换槽位的候选中。用途图因而可以看到旧图的采用角色移除、候选角色保留及新图的采用关系新增。

不复制文件、不重新生成、不预占预算或分配付费任务。切换是完整不可拆分候选，正式效果仍取决于既有人工采用决定。

## 原范围、目录与实际替换图

from 固定当前原图片的 native project、完整 package SHA、snapshot/write 双版本、Asset pin、文件 SHA／MIME。replacement 是同一完整基线上的另一个实际已采用图片绑定，保留其原 shot／panel／reference／Asset pin。

替换图目录从实际同项目 native head 读取，按 source panel ID 排序分页，每项保留原槽位来源。它显示其他 ready PNG／JPEG／WebP 的 actual/keyframe 采用绑定；同一个图片 Asset 在不同槽位出现时保留其不同来源，不暗中挑选第一项。目录最多 100,000 项，默认／最大 20 项一页；没有其他采用图时提示先完成新图的正式采用，再明确刷新原用途来源。

目录只证明正式声明。用户明确预览后，SDK 沿既有原图 API 核真实 MIME、字节长度和 SHA；替换区最多持有一张 64MiB 原图，单独撤销其 Blob URL。它与工作台原图预览缓存各自有界，不把目录或未读取图片当作实际预览。

准备候选时重新读取／probe 实际替换图，并在读取后再检查原双版本与完整包 SHA。旧素材不需要再次读取实际文件：即使旧文件暂不可用，也可在其确切 native 声明下明确改用可用的新图。全部目标绑定、旧候选引用与其 Asset、新图原绑定均进入 read set；完整预览、历史身份和锁继续走 native 域。

## 采用与恢复

CandidateIntent 保存原 owner／applicationId／完整 command 摘要，以及本次实际 replacement observation。原请求先恢复；首次 miss 后的来源读取、实际图片读取、求值和 intent 提交都支持同键并发 winner 恢复。只读 lookup 不完成尚未提交的 `prepared` 意图，明确按原键提交才继续。

采用 guard 使用原 PoolClient 和锁定的 native head，重核原全包／原目标／替换图绑定，重新读取实际图片和 probe，比较原完整 observation，再按原所有 operation IDs 重编并比较 2N 整包。不领取新任务、不另开文件发布事务。来源、目标或图片改变时阻止新采用；已经完成采用的原回执继续沿既有版本恢复路径读取。

默认 generation runtime 和共享候选审阅 runtime 注入同一 switch port；普通工作台、共享审阅的展示及原生拆选入口均把来源视为不可拆分，不能只取出新引用或部分 panel。

## API、SDK 和原请求文件

| 项目内 POST 路径 | 行为与完整预算 |
| --- | --- |
| `workbench/panels/switch/sources` | 原 from／cursor，8KiB 请求／256KiB 回复；只读实际替换图目录 |
| `workbench/panels/switch/context` | 原 from／全部 target pins／replacement，32KiB 请求／512KiB 回复；只读完整绑定 |
| `workbench/panels/switch/read` | 原完整 command，32KiB 请求／960KiB 候选回复；只读恢复 |
| `workbench/panels/switch` | 同一完整 command 与 Idempotency-Key；明确准备及提交完整候选 |

目录 cursor 绑定原读取者、native target 和完整 from；每页重新授权，不沿用另一个账号的分页权限。完整目录页和 context 都有正文 SHA，超预算拒绝，不截断目标或目录项。

SDK 在首个 await 前捕获原 owner／query／command。目录核原 scope、完整 query、排序／唯一 panel、范围／分页继续条件、同基线与不同 Asset 身份；context 核完整 query、全部 target pins 与实际 panel／reference、采用角色和 2N 操作数；正式候选核原作者、双版本／applicationId、精确 reference-add／panel-replace 配对及不可拆选状态。

新增 `camery.selected-frame-switch/local-v1` 完整原请求文件，最大 64KiB，command 仍限 32KiB；导入只恢复意图，没有自动联网／提交。原 scope、key、选择和新引用 IDs 保持不变。

## 页面接续

仅在线 current 用途页的实际采用槽位可加入清单；候选预览页和离线记录不会成为新的选择依据。选择可以跨页增减，但须属于同一个原素材／完整基线；不会把新页条件偷偷合并到旧清单。

软清单允许继续选择镜头、读用途页或换看图片；在明确操作或原请求固定后才占用原生编辑。替换目录、实际预览和完整 context 分开，固定原请求须有本 epoch 的实际预览与同一全部 targets 的 context，并要求作者填写新用途的 controls／must_not_control。

已有工作台字段稿／其他原请求须先处理再固定或提交；切换与单槽位复用通过 sibling 控件占用互斥，避免相互覆盖或自阻塞。本地移除、导出与原候选恢复保留独立控制；关闭本地清单不删除任何正式素材或服务器候选。

未发送的目录／图片／文件读取离页或换连接后取消，预览 URL 撤销；原 targets 和用途稿保留。已发送 POST 继续等待原回执，晚 ACK 不作为新范围确认。`prepared` 只在用户明确提交后续交，实际候选确认后才进入原审阅区。

## 开发边界

进行了领域／后端接线与 TypeScript／SDK／页面的有界只读源码审阅，未发现确定问题。实际编译、页面、图片预览、并发／恢复和采用效果仍未知。

未跑测试、验证命令、类型检查、lint、构建、CI、SQL／迁移、权限配置、服务、浏览器、HTTP、实际项目／图片／probe／模型或 Git，未提交推送。本批无新迁移或正式文件写入；实际部署仍需要既有 generation 图片读取根／probe、native 数据库及共享审阅权限。认证／安全专项、实际运行和编辑器验收、法务及设计伙伴确认继续后补。
