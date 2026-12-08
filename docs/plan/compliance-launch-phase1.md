# T1.7 / T1.10 合规预审明确创建与原运行恢复

2026-11-23：源码开发记录。未执行测试、验证、类型检查、lint、构建、SQL／数据库、迁移、浏览器、模型或 CI，未提交推送、未启动服务。认证安全、编辑器验收、法务及设计伙伴确认后补，不判召回率目标、法律适用或阶段 1 完整验收通过。

## 已写入的流程

审阅页新增固定根挂载的合规启动区。先读取显式部署的完整规则与模型配置，再按真实 candidateId／变体读取原剧本的 preparation／review 摘要。来源条件明确 currentness:not_checked、finalization:not_requested，不代表当前有效或原生采用／定稿证明；已有人审的候选不能冒充仍未审阅的变体。

冻结一次 runId、精确来源和 policy＋execution 指纹后，用户另行确认才调用原 PostgresPrecheckStore.start。原事务仍重新解析真实来源、规则、完整 manifest 及预算要求，保存原扫描运行和字面规则结果。API 不 enqueue 或执行模型，不完成人审、签核、relay、采用或阶段推进；独立 worker 随后可发现运行并接续原批次。

回执只确认原 run 已保存及计划批次数、保存时字面发现数。零字面发现不等于模型分类、人审或法律通过；dispatch:not_requested 只说明本次 API 未请求入队，不代表原任务从未执行。

## 显式规则配置

`CAMERY_COMPLIANCE_POLICY_FILE` 沿可信部署路径读取普通文件；以实际字节最多 POLICY_BYTES+1 读取，超过 262,144 字节拒绝，UTF-8 严格解码后调用原 validatePolicy。没有内置 fallback、自动下载或规则改写；缺规则／模型时不开放新启动，仍保留原 ACK 读取能力。

规则 authority 只能为 unverified_configuration。配置文件不能通过 JSON 声称已获法律签核或激活。类别／rule 身份、引用、字段和字面模式仍由原契约约束，法律适用与召回率证据后补。

能力响应返回完整原规则 JSON、真实类别／规则计数、policy digest、完整无凭据 execution 与 preset digest；浏览器分别检查完整 JSON 边界和摘要，核对元信息并展示／导出原规则。预留和总限额只按配置展示，不冒充实际用量或支付。政策按自身 256 KiB 边界处理，不进入较小的 64 KiB 模型部署快照，避免误拒有效大规则包。

## 原命令恢复与作用域

- 先读原 store/captureScanProgress，核原 owner、精确 source selection 和原 policy／execution 指纹；历史 run-record 不读取新规则、新模型、新 preset 或当前 source freshness，也不以新启动开关阻塞历史确认。
- start 同样先恢复同原命令；只有确实未找到原 run 时才检查当前固定原作者、独立写开关与 presetDigest，并调用原 start。旧规则或来源不会被新配置替换。
- 新第 18 类 pending 在固定根 workspace 的内存中保存。POST 前置 unknown，所有错误、404 或不完整回执保留同 runId／完整原体；只以确切 scope／client／sent 对象处理成功与失败。
- 项目或会话变化先分离，A→B→A 也不自动恢复；回到原身份／项目后另行明确附着，可先只读确认再原体重试。原命令可完整导出，本地移除不撤销可能已保存的运行。不新增正文、令牌或命令的浏览器持久化。
- 前端核 tenant／project／actor、runId、完整 command SHA、原 source 和 preset 指纹；真实回执可带入对应 compliance 报告类型，仍需接受地址和明确读取报告头。quality／compliance 各按真实能力禁用或开放导航，原质量默认行为保持。
- 原 17 类 pending、三类人审业务锁和固定面板不变，合规启动不清原人审命令。

## 接口与装配源码

GET `/api/v1/projects/:projectId/editorial/compliance-launch/capabilities`，POST 同前缀 source／runs／run-record。沿原 project:read／candidate:write 策略；runs 要求唯一且等于 runId 的 Idempotency-Key，读取不要求该写入头。其他有权访问但未部署合规入口的项目，能力投影 disabled，不因未配置而清空工作区。

`CAMERY_COMPLIANCE_LAUNCH_ENABLED`、`CAMERY_COMPLIANCE_START_ENABLED` 均默认关闭，复用原 COMPLIANCE 固定项目／显式作者／文件配置。API 只装配来源 pool，构造不会创建 run、任务池、worker 或供应商请求，不新增 SQL、schema、迁移、角色或授权检查。原主程序已有其他检查没有移除。

本轮仅源码实现和阅读记录；真实 HTTP、并发同命令、丢 ACK／规则变更恢复、大规则文件、跨项目窗口、worker 接续及模型／召回率等执行证据，待用户恢复运行验收授权后补齐。
