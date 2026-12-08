# T2.2 原启动页面与完整请求恢复

2026-11-25，接续[准备页面](anchor-casting-workbench-phase2.md)、[实际进度](anchor-casting-progress-phase2.md)及[原子启动](anchor-casting-launch-phase2.md)。新增明确冻结／入队按钮与完整原启动恢复文件源码；没有点击启动、导入导出文件或请求模型。

## 先恢复原启动，再冻结新请求

[AnchorCastingWorkspace](../../packages/web/src/AnchorCastingWorkspace.tsx)仍由常驻、未 keyed owner 持有完整原准备，新增原 launch intent、可能已发送标志及单独实际 launch receipt。只有已绑定当前原归属连接，并已读到实际原准备回执，才显示启动区；准备保存不自动入队。

冻结按钮先 GET 服务端已有原 launch。命中时保留服务端原 command，不分配另一轮身份；不先依赖当前模式／来源／新启动开关，因此旧原启动仍能恢复。只有明确 NOT_FOUND 且当前操作仍属于原 client／scope／activity，才读取实际当前 catalog／head，核原业务／native／作者、原 snapshot／write、开放开关和原声明费用／能力，再分配一次 launchId。

没有读到 launch 不证明此前请求从未发生；另一窗口仍可能随后提交。新的本地冻结只保存请求，不预占预算。若并发窗口形成不同 command，服务端既有“一份 preparation 仅一个 launch”规则继续管原子预算／入队；页面保留原意图，不用另一个 ID 静默替换它。

新启动保留原准备、所有候选／种子、原 record／public digest，不从当前 catalog 重新编译或更新旧 CAS。原费用必须有证据、币种／预算帽一致、整数微单位可表示，阻塞项只允许执行时实际处理的参考图传输；这不是当前项目余额或真实连接可用性的证明，最终仍由服务端原子启动处理。

## 明确预占并入队

冻结后用户再点“明确预占预算并入队”。POST 使用固定完整 command 和原 launchId 幂等键。发送路径前同步保留完整 intent 并标可能已发送；导航／断线不清除该请求，也不取消已发送的 POST。

迟回 ACK 只能挂到仍保留的同一 entry 和同一 intent；归属变化时旧数据仍受原 workspace bound 围栏隐藏。读操作有活动 epoch／取消围栏，读失败或 POST 结果不明均不更新 ID、候选、种子、来源或配置。重试沿原完整 command；已有实际 ACK 时不再开放重复入队按钮。

实际启动回执只表示历史队列受理与初始预算预占。页面明确专用 worker 随后执行，不把排队当成当前运行／出图。已有[手动进度区](anchor-casting-progress-phase2.md)继续分别读取真实 journal；现在其 epoch 和回执还绑定保留的完整 launch command，不会在另一启动 ID 冲突时显示或导出不同原请求的进度。

## 完整本地恢复格式

[anchor-casting-launch-pending.ts](../../packages/web/src/anchor-casting-launch-pending.ts)新增独立 `camery.anchor-casting-launch-pending/local-v1`：

- `preparation`：既有完整原准备 pending，包括归属、原 CAS／配置、候选／种子及保留来源。
- `saved`：与原准备逐项和摘要对应的公开准备回执，用于固定 record／public digest；不是凭文件取得的服务端写入证明。
- `command`：原 launchId、preparationId、expectedRecordDigest 和 expectedPreparationDigest。

捕获上限 3 MiB、文件上限 4 MiB，完整超限拒绝，不截断。原准备 local-v1 文件仍按旧捕获／文件限额读取；没有更改公有 command、旧摘要或通用恢复格式。文件不包含访问凭据、私有 workflow、物理端点或本地素材路径。

原 launch receipt 另核完整归属／native 映射、准备／command／receipt 摘要、原成本和候选数量，以及派生 task／allocation ID；不同原命令会拒绝，不覆盖保留内容。

导入完整启动文件后，owner 仅保留 detached、可能已发送的原请求，**不设置实际准备或 launch ACK**。须回到原身份／项目，明确恢复连接，再实际读取原准备和原启动；若私有 record digest 已不同，拒绝把当前记录提升成旧请求的证明。读取来源不会更新旧 CAS。

显式导出在已有 launch 时携带整个准备与启动，避免只导出 preparation 而丢失原入队命令。导出异步完成通知也只关联仍保留的原 entry。清除本地记录不撤销服务端准备、任务、预算或媒体；结果不明时页面提示先保管完整原文件，没有自动 localStorage、撤销或重新生成。

## 后续边界

本批只接 UI 原启动／恢复，继续复用服务端既有 task:run／原 owner 规则，没有新增或绕过认证。实际图片读取／并排、正式 Asset 与锚点采用、真实费用确认，以及后续阶段 2 功能仍待推进。

未执行测试、验证、类型检查、lint、构建、CI、浏览器、服务、worker、实际文件导入导出、SQL 或网络请求，未提交推送。真实启动／恢复交互尚未验收；认证／安全专项及指定签核继续后补。
