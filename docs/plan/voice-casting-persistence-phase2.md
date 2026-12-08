# T2.5 TTS 原记录持久化与显式原子启动

2026-11-25，接续[候选准备与音频结果协议](voice-casting-preparation-phase2.md)。本轮增加 PostgreSQL 存储／显式安装函数、原子启动、可选 HTTP 模块和 SDK 的源码。没有运行迁移、实例化服务、生成任务或音频。

后续默认关闭的配置目录、owned API 生命周期、main 装配和只读目录页已新增源码，见[配置目录与运行装配](voice-casting-runtime-phase2.md)。下文保留持久化首轮边界；真实 TTS worker 仍待接入。

## 原准备记录

[voice-casting-store.ts](../../packages/server/src/anchors/voice-casting-store.ts) 固定安装 tenant，沿业务项目、准备 ID、原 subject／native 作者及 native 项目查询不可变记录。记录正文、行列、原命令 SHA 和完整 record SHA 互相绑定；其他 owner／native 绑定不能读取为本人的原记录。

新保存按同业务项目 advisory lock 串行，先返回相同原请求的已存记录；仅新原请求才进入当前来源检查。在同 caller client 下读取实际业务→native 映射，持有 project／native project 与 principal 的 SHARE 锁，核对完整 adopted 包 SHA、快照／写版本及作者绑定。随后保存原 record、准备／全部候选身份占位并读回；整个保存失败会回滚，不返回伪 saved 回执。

应用层也先找原记录，再查看新准备开关、当前 head 或 profile；并发保存后重读仍以原 command SHA 为准。配置变化、来源过期或新准备关闭不会把既有同正文请求变成新的准备。客户端不提供 record、mode 定义、workflow、连接或宿主观察时间。

## 原启动与预算事务

[voice-casting-launch.ts](../../packages/ir/src/voice-casting-launch.ts) 定义显式 launch ID、原 record／preparation 摘要和完整 owner／native task reference。工作流名 `voice.casting@1`，每个原任务 maxAttempts=1。

[voice-casting-launch-store.ts](../../packages/server/src/anchors/voice-casting-launch-store.ts) 使用与准备相同的 project advisory lock。已有原 launch 优先返回；相同准备 ID 下不同 launch 正文会冲突，不创建第二个任务。新路径依次完成：

1. 读取实际原 preparation、核完整摘要和 launch 身份冲突。
2. 同 client 核当前 native 来源并持有 SHARE 锁；读取数据库 UTC clock，重新计算当日授权声明有效日期和原报价／上限阻断。准备时未生效、启动时已生效的声明按实际启动日期判断；已到期声明不能沿旧准备日期放行。
3. 占用 launch 身份、enqueue 原 `voice.casting@1` 任务、预留原项目额度、插入不可变 launch 并读回。全部使用一个 caller-owned transaction；任一步冲突／失败都会回滚任务、身份占位与预留。

报价仍只接受明确、已声明的逐次请求单价。BigInt 核完整总额、币种、上限和候选数后，只有不超过 JS safe integer 的预留才转给既有预算账；没有四舍五入或未知价格归零。音频传输准备标记可留给后续 worker，其他阻断不允许新启动。

[voice-casting-launch-record.ts](../../packages/server/src/anchors/voice-casting-launch-record.ts) 绑定原 deterministic runner、完整 allocation、原 enqueue 微秒指纹、任务／额度派生 ID 和原时间。回执只记录队列 committed、初始 queued／held、执行未开始和音频未生成；当前任务、额度及媒体均 not_loaded。历史原回执恢复不拿今天的日期或新配置改写旧事实。实际付费前仍需 worker 重新读取来源、授权日期与实际 held 额度。

## 显式 SQL 安装源

新增独立 `camery_voice_casting` schema 的[001 preparations／identities](../../packages/server/src/anchors/voice-migrations/0001-voice-preparations.sql)、[002 launches](../../packages/server/src/anchors/voice-migrations/0002-voice-launches.sql)。身份占位覆盖 preparation、candidate、launch；candidate 的非空 index 和 preparation／launch 的空 index 使用显式 NULL 约束。launch 引用原 preparation、身份占位、Durable task 和项目预算 allocation。

[migrateVoiceCasting](../../packages/server/src/anchors/voice-casting-migrate.ts) 只供显式宿主调用，检查原项目／版本前置表、checksum 连续前缀，再应用缺少尾部；002 另需已有 Durable／共享预算表。DDL 与迁移日志在同事务，不自动授予角色。原记录逻辑限 20 MiB，JSONB 物理文本限 32 MiB；启动逻辑 128 KiB、物理 256 KiB。没有运行此函数、SQL 或权限探测，也未改旧 migration 字节。

## 可选 API 与 SDK

[VoiceCastingModule](../../packages/server/src/anchors/voice-casting-http.ts) 沿既有 `candidate:write`／`task:run`／`project:read`，通过可选 `AccessOptions.voiceCasting` 显式安装；tenant 由外层宿主覆盖。新准备／启动开关均默认关闭，原查询仍可用于恢复。当前 main 的环境配置与 owned runtime 尚未接入，因此现有默认启动不会自动开放这些路由。

- `POST /api/v1/projects/:projectId/anchors/voice-casting/preparations`：完整原 preparation，Idempotency-Key 必须唯一且等于准备 ID，完整请求上限 512 KiB。
- `GET .../preparations/:preparationId`：实际已存原 preparation，只读。
- `POST .../preparations/:preparationId/launch`：正文与路由准备 ID 一致，Idempotency-Key 必须唯一且等于原 launch ID，上限 64 KiB。
- `GET .../preparations/:preparationId/launch`：实际原启动回执，只读，不补建任务或预算。

SDK 新增对应四个方法，准备绑定原完整 command／context／preparation SHA、根／派生／根锁及完整 readSet、原文、发音证据、参考音频和全部候选；启动绑定原正文、owner、receipt SHA 与原 task／allocation 派生 ID。响应绑定不能独立证明原生历史、私有 workflow、音频内容或授权。

## 后续与运行边界

继续接可信 profile 目录、默认关闭的 API owned runtime／环境装配、页面原命令冻结／恢复、Durable 物理音频执行和参考传输、归档读回与实际播放比较、选音锁定。可选模块和启动存储不意味着这些执行部件已接好；目前没有实际 TTS。

本轮仅源码开发，代码与数据库规则均经过源码审阅，运行效果未知。按用户要求未运行测试、验证、类型检查、lint、构建、CI、SQL／迁移、CLI、服务、worker、浏览器、真实模型／预算／媒体文件或网络操作，未执行 Git、提交或推送。认证、安全专项、编辑器验收、法务与设计伙伴确认继续后补，未宣称 T2.5／阶段 2 完成。
