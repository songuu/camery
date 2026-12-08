# T1.6 / T1.9 已审稿转原生完整候选

承接[人工候选准备](screenplay-manual-preparation-phase1.md)与[人工审稿](screenplay-human-review-phase1.md)，补上真实 reviewed 输出进入原生分集候选的入口，再由既有版本对比、采用及四账交接页继续。本轮只开发和阅读源码；按用户要求不运行测试、验证、类型检查、lint、构建、数据库、浏览器、模型或 CI，不提交推送。

## 明确选择原审稿与双版本

页面只从明确读取的 `ScreenplayRecordsHeader` reviewed 变体准备新原生候选，使用原 sourceCandidateId、preparationDigest 与 review.digest。冻结前对照父页实际 native project、episode、snapshot revision 和 writeVersion，要求原头基线 current；缺少实际来源或仍在 candidate 变体时，不补造审稿或版本。

冻结生成一次 applicationId，并固定原来源摘要与双版本。恢复已有原命令不依赖重新读取的报告头、目录或当前基线；服务端仍由原事务决定是否首次准备或恢复已有结果。客户端不选择 native object IDs，不传入稿件替换 reviewed 输出，不自报用户到 native principal 的映射。

## 原准备事务与回执

新增 `GET .../screenplay-finalization/capabilities` 与 `POST .../screenplay-finalization/candidates`。POST 沿既有 `candidate:review`，请求不超过 16 KiB，要求唯一 `Idempotency-Key` 与 applicationId 完全一致。部署必须接入既有 shared candidate 的真实 screenplay 来源宿主；无宿主时能力关闭。

写入直接调用原 `ScreenplayAdoptionApplication.prepareScreenplay`。其既有 journal 固定真实项目／作者映射、原 reviewed 来源、完整分集映射槽位和双版本；原候选提交与来源／共享回执仍在原 native transaction 中完成。入口不新增表、迁移、事务、授权体系或模型调用，也不在原 journal 恢复前额外执行 fresh source 预检。

服务端及页面保留原 `ScreenplayCandidateSchema` 返回：实际 native candidateId、sourceCandidateId、applicationId、episode、原 baseRevision、当前 snapshot/writeVersion、原状态／阻塞原因与 preparation ACK。回执可能描述已记录的阻塞结果，不能一概宣称可采用；后续来源变旧、已采用或已拒绝也必须显示真实状态。提交后的当前 writeVersion 不是原 expectedWriteVersion 的回显，不据此否定已经保存的回执。

准备完成仅创建原生完整分集候选，不改正式正文、不解除已有台词锁、不采用候选、不消费下一集前账，也不等同于四账交接。新候选继续沿现有版本页的原子分集边界、完整操作／差异阅读、明确采用或带理由拒绝和原证明读取；实际采用后可从[四账候选准备入口](screenplay-ledger-preparation-phase1.md)读取原完整账本投影并另行确认保存。

## 导航、待确认命令与配置

取得实际回执后，用户可明确把真实 native candidateId 带入版本页。新提示保留精确候选身份；显式读取才取得当前双版本和该候选详情，不虚构目录行或自动采用。现有局部准备、采用／拒绝及其待确认命令继续互斥。

新增待确认镜像保留原 tenant/user/project、command、episode 与 native project 对照。先冻结后明确保存；结果未知后只重放同一 applicationId 与完整原命令，后来的拒绝不反推首次未保存。原 core 可能先持久化 journal 再返回来源／双版本错误，因此 POST 后此类错误仍保留待确认状态；输出边界异常统一作为存储／回执问题，不把提交后的异常称作客户端输入拒绝。会话／项目切换或 401/403 保留镜像；只在原身份和项目下明确恢复，不自动 POST。可导出完整原意图，不含凭据；删除本地记录不撤销可能已保存的原生候选。未导出的内存内容在关闭窗口后可能丢失。

独立 `CAMERY_SCREENPLAY_FINALIZATION_ENABLED=0` 默认关闭，接在现有 shared candidate 运行时配置上；不借用局部候选准备或决定开关来隐式开启。已有原来源／角色边界不变，认证安全专项后补。实际运行、容量、编辑器、法务与设计伙伴验收没有本轮证据，不判完整 T1.6、T1.9 或阶段 1 完成。
