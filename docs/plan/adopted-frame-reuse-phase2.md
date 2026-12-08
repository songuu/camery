# T2.14 正式关键帧素材复用候选源码

日期：2026-11-30。承接[正式采用图回显与素材凭据流转](adopted-frame-media-phase2.md)，把已读取的正式图片交给明确目标镜头／帧槽位，形成可恢复、不可拆分的正式候选，再通过已有人工审阅采用。本轮仅开发源码，未实际读取图片、创建候选或执行采用。

后续已接同素材直接用途、真实候选前后影响及当前对象版本来源阅读，见[用途与影响记录](frame-asset-usage-phase2.md)。

## 保留素材身份，明确新增用途

原 ready image Asset 的 ID／版本／文件保持不变。复用一次新增一个 target-specific actual/keyframe AssetReference，以及一次新建或修订目标 panel；不新增 Asset、不复制文件、不重跑模型、不分配付费任务或预算。引用的 controls／must_not_control 由作者明确填写，不沿用原镜头用途。

新建目标支持首帧、尾帧或带位置比例的中间帧；修订目标固定另一个确切 panel pin，保留其原正文、原候选引用和其他字段，只在完整候选中追加新引用并改为该选用引用。原来源 panel 不会被当作另一个目标修订。目标 shot 和 panel 均属于实际同项目 native 包，图关系、历史身份和既有锁继续由 native 域处理。

`KeyframeTargetSchema` 抽出原 publication 的相同 create／revise、位置及文本规则，由 publication 和 reuse 共用，不改变已存 publication 命令。`resolveAdoptedFrameBinding` 抽出原 panel→actual/keyframe reference→当前 ready image Asset 的同等绑定规则，由读图与复用共用。

## 来源与采用条件

命令固定原图片观察中的完整 native package SHA、双版本、source shot／panel／reference／Asset pin、文件 SHA／MIME，另固定目标 shot、referenceId、目标 panel、用途与原 applicationId。便携素材凭据可以先在原读图区明确重新读取，随后使用本次实际观察发起复用；文件导入本身不产生复用候选。

只读 context 使用实际 native 包与明确目标镜头，返回最多 128 项完整 panel 及完整 query。超过 256KiB 清单预算时拒绝，不截取目标，也不替作者选择第一个镜头或槽位。

准备候选时实际读取／probe 原图，使用当前提交作者和真实 native target 形成新的 observation。读取后再次检查正式双版本与完整包 SHA，编译完整两项操作及来源／目标 read set，再进入既有 CandidateIntent 与 native 提交流程。只读恢复先恢复原 owner／applicationId／命令摘要；新准备全部步骤在并发 winner 恢复范围内。

采用时复用原 versioning client 和项目行锁，重读原完整 native 来源、实际图片与 probe，核 observation 的完整摘要、作者／项目、bytes／尺寸／MIME及原命令，再按原 operation IDs 重编并比较完整两项 request。旧来源、目标或文件变化会阻止新采用，已完成采用的原回执沿既有恢复路径读取。不会为旧命令自动换基线或申请新 key。

工作台与共享候选审阅 runtime 均注入同一个 reuse port；来源证据标记为不可拆分，原生拆选入口也拒绝拆出单独引用或 panel。正式写入仍需明确人工采用，拒绝和回执恢复继续沿原决策流程。

## API 与页面

| 项目内 POST 路径 | 行为及完整预算 |
| --- | --- |
| `workbench/panels/reuse/context` | source 原命令与 targetShot pin，4KiB 请求／256KiB 目标回复；只读 |
| `workbench/panels/reuse/read` | 完整原复用 command，16KiB 请求／960KiB 候选回复；只读恢复 |
| `workbench/panels/reuse` | 同一原 command／Idempotency-Key；明确准备及提交原候选 |

SDK 在首个 await 前复制原作用域和完整命令；context 核全 query／项目／同镜头目标／唯一身份与完整摘要。候选核原作者、applicationId、双版本和精确 reference／panel 两项操作，且均不可拆选。

已读取的正式图片增加“用于另一槽位”入口。页面保存原图片观察，要求从对应原基线的完整镜头目录明确选择目标，再读取目标实际槽位，填写本次用途并固定原请求。已有镜头字段稿／未完成表单须先处理；复用稿／请求占用时阻止父工作台替换来源或打开另一个编辑，子流程仍可明确移出本地稿，不互相阻塞。

支持 `camery.adopted-frame-reuse/local-v1` 完整原请求导出／恢复，最大 32KiB；原命令仍限 16KiB。文件导入仅恢复原意图。明确提交先只读查原候选，未找到或仅有 `prepared` 原意图时才按原键接续。只读恢复不补写；已确认实际候选可进入既有审阅区。

读取与文件／摘要迟回须匹配当前 client／owner／epoch／原操作。未发送的读取离页取消，已发 POST 保留原请求等待回执，晚 ACK 不归入新的连接范围。移出本地稿不删除原素材、图片或服务器候选。

## 开发边界

完成领域／采用事务和文件／TypeScript 与 UI 的只读源码审阅；未发现确定可操作问题。没有运行测试、验证命令、类型检查、lint、构建、CI、SQL／迁移、权限配置、服务、浏览器、HTTP、实际读图／probe／模型或 Git，未提交推送。编译、交互、并发恢复与实际采用均未知。

本批无新增迁移、文件发布器或付费任务类型。默认装配依赖既有 generation 项目素材根／probe 和实际 native 数据库部署权限；认证／安全专项、运行与编辑器验收、法务及设计伙伴确认仍后补。复用是明确图片用途及关键帧候选，不为静态图捏造视频区间、时长或模型输入能力。
