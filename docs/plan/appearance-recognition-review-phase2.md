# T2.3 原识别观察人工审阅与集段变体计划

后续编辑与恢复页面见[完整原结果的人审工作台](appearance-recognition-review-workbench-phase2.md)。以下保留本批人审内核接线时的边界。

2026-11-25，接续[已知付费日志尾部恢复](appearance-recognition-recovery-phase2.md)。本批新增人审命令／纯计划编译、不可变 review 存储、显式 003 migration 源、Project HTTP 和 SDK。页面人审编辑与正式造型候选尚未接入；没有执行迁移或调用接口。

## 人明确决定每条原观察

[IR 协议和编译器](../../packages/ir/src/appearance-recognition-review.ts)要求完整原 reference、expectedGeneratedDigest 和固定 reviewId。最多 512 条原观察，每条恰有一个 accept／reject／needs_work 决定和非空理由；不能漏掉原观察、重复决定、加入其他结果的观察或默认全选。

用户另行填写完整场景覆盖的 confirmed／needs_work 决定及理由。最多 32 个变体计划，每个明确名称、描述、提议身份、原范围内首尾场和 accepted observationIds：

- 范围是原单集所选场序中的连续闭区间，不推断范围外延续或从缺失场自动继承。
- 同一次审阅的计划不能互相覆盖场景；每个 accepted 观察须恰归一个包含其原场的计划。
- reject／needs_work 观察不能被编入变体，不能把不确定或未处理观察悄悄当作接受。
- 变体的完整 sceneIds 从原范围展开，保留人工名称／描述和原观察身份；不生成图像或创建正式 Appearance。

编译器沿用逐字 evidence／coverage 匹配。若覆盖需重做或有 needs_work，计划状态是 needs_work；只有完整人审才为 reviewed。全部拒绝且覆盖确认可以是零变体的 reviewed，不能因此制造新的造型。该纯函数不证明实际数据库来源或人身份，宿主必须另行读取实际原结果。

## 实际完成结果与不可变记录

[reader](../../packages/server/src/anchors/appearance-recognition-read.ts)新增仅内部的 readForReviewInTransaction：使用 caller 的同一 client，持原 task SHARE，读取真实原 run／candidate／journal，要求 succeeded、实际 awaiting_review 输出、四步均 completed，并与实际保存结果一致。没有 checkout、第二事务、当前 native source、模型目录或 provider 请求。历史来源推进和预算已结算不阻止对该已完成结果的人审。

[review store](../../packages/server/src/anchors/appearance-review-store.ts)固定配置 tenant 和完整 owner/native reference。reviewId／project 的事务 advisory lock 下先读原记录：完整 commandDigest 相同直接返回原回执，改变原 command 或借同 reviewId 指向另一 run 则冲突。新写才读取实际完成结果、编译完整人工计划、INSERT 和 readback；不更新原 model result，不生成新任务或预算。

[record codec](../../packages/server/src/anchors/appearance-review-record.ts)保存原完整 command、compiled plan、实际原 reviewer 和创建时间，核 command／review／receipt／record 摘要及 owner／reference／counts／variants 绑定。回执只表示本份人审计划已保存，nativeEffect／mediaEffect 固定 not_requested，不冒充当前 source、正式造型采用或图片生成。

完整命令最多 512 KiB；record 的 command 与 compiled description 都保留，逻辑预算 1.25 MiB，不裁剪正文或计划；公开回执最多 32 KiB。[003 SQL 源](../../packages/server/src/anchors/appearance-migrations/0003-recognition-reviews.sql)通过复合外键固定实际 tenant／project／runId／runDigest／generatedDigest，JSONB 物理上限 4 MiB。[显式 migrator](../../packages/server/src/anchors/appearance-recognition-migrate.ts)只追加 003，保留 001／002 字节和 checksum 前缀规则；没有执行 DDL、自动安装或改变部署角色。

当前接口保持原识别 owner：人审主体须对应原 reference 的 subject／author 及当前业务／原生项目映射，并使用已有 candidate:review 能力。没有新增认证流程或跨 owner 自动授权；多人交接不在本批新增。

## Project／HTTP／SDK 接线

ProjectApplicationOptions 增加可选 appearanceRecognitionReview find／review 端口；API runtime 用同 owned pool 安装，方法身份绑定并加入现有 accept／drain。新启动关闭不关闭已保存结果的人审；没有端口时显式 SOURCE_POLICY_MISSING。

- `POST /api/v1/projects/:projectId/anchors/appearance-recognition/reviews`：沿用 candidate:review，唯一 Idempotency-Key 必须为原 reviewId。
- `POST /api/v1/projects/:projectId/anchors/appearance-recognition/reviews/read`：沿用 project:read，完整原 command 查原回执；NOT_FOUND 不补写或重做审阅。

两个精确路由均有 512 KiB bodyLimit，避免合法大人审命令在到 Controller 前被默认 16 KiB 拒绝；其他路由限制未放宽。SDK reviewAppearanceRecognition／readAppearanceRecognitionReview 捕获完整原命令、匹配 owner／ref／generated／reviewer／counts／state，核完整 command 与正文 SHA；只有写接口带 reviewId 幂等头。

## 后续与运行状态

下一步开发人审编辑、完整决定冻结／文件恢复与实际回执页面，再用明确选择的 reviewDigest 准备正式造型候选和集段图像变体。计划不默认成为正式对象，不以当前 source 或新模型替换历史人审输入。阶段 2 其余导演分镜与工作台任务仍在原 v2.1 范围内继续。

本批仅源码开发及一般／TypeScript／数据库源码审阅。未运行测试、验证、类型检查、lint、构建、CI、SQL／迁移、CLI、服务、worker、浏览器、实际配置／模型／预算／文件或网络操作，未提交推送。真实人审保存、锁、接口与恢复行为未知。认证／安全专项、编辑器验收、法务签核和设计伙伴确认继续后补，阶段 2 尚未完成。
