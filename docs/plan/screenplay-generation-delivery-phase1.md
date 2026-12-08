# T1.6 已有生成结果显式交付候选

承接[已有生成记录阅读](screenplay-generation-reader-phase1.md)，允许实际原 run 作者将已保存的生成结果明确交付到既有编剧候选，继续人工审稿。本批仅开发及阅读源码；按用户要求不执行测试、验证、类型检查、lint、构建、数据库、迁移、浏览器、模型、网络或 CI，不提交推送。

## 不可变命令与原事务

命令仅含原 runId、原 candidateId、expectedRunDigest 和 expectedGeneratedDigest。它不分配新候选、模型调用、Task 或随机请求身份；同一 run 的唯一 delivery 继续由原 generation 表及原事务保证。完整命令摘要由这些固定字段规范 JSON 得到。

交付前沿原 `PostgresScreenplayGenerationStore.read` 读取、重建并校核完整历史进度，核对当前项目／租户、原作者、run／generated 摘要和预定 candidateId。发送还需原 candidate:write 与独立默认关闭的 `CAMERY_EDITORIAL_SCREENPLAY_GENERATION_DELIVERY_ENABLED=1`，可信宿主只为这次显式交付授予原 screenplay:prepare。

接着调用原 store.deliver：既有 delivery 先恢复，首次交付才进入原来源新鲜性 gate 和 preparation／delivery 同连接事务。应用层不先调用 isCurrent 或重取新写作来源，不以新摘要替换原命令。候选与 delivery 的固定身份、当前源、原稿、模型输出和来源绑定继续由原内核处理。

写后再沿原 read 读取真实 delivery；原 store 同时校核其实际 preparation，回执不取自浏览器或仅靠写方法的返回对象。只保存已生成稿件的候选，不执行模型、不新增预算、不审稿、不定稿或采用正文。

## 只读确认与未知结果

`delivery-record` 使用同一完整命令和原作者，只读实际原 delivery／preparation。它独立于交付写开关，不调用当前来源解析器，不重新分配标识，不触发交付。未找到、摘要不符或作者不符时不生成替代 ACK。

短回执保留实际 run/generated/preparation/delivery 摘要、原候选、原生项目／分集、原作者／时点和完整 wire commandDigest。humanReview、nativeAdoptionProof、handoffProof 均为 not_loaded；历史交付不被解释为当前来源就绪或正式内容已采用。

前端先冻结四字段原命令，再单独明确发送；任何 POST 异常保留未知原体，仅同体重试或明确只读确认。第 14 类独立 pending 镜像同步保存到 App 当前窗口内存，按真实连接／generation／tenant／user／project 绑定；切换与认证失败先 detached，晚到回调不能清理 detached 或新身份下的原命令。显式恢复不自动请求，移除本地记录不撤销可能完成的交付。

已捕获的 run 作者、生成值、来源状态仅用于发起新命令的界面条件，原 frozen command 重试和恢复不重新读取新窗口。已有 13 类 pending 与准备／审稿／定稿固定挂载继续保留。交付回执仅可显式带入真实 candidateId，之后仍须另行读取稿件和审稿。

## HTTP 与配置

- `GET .../editorial/screenplay-generations/delivery-capabilities`：原 project:read，只说明端口、开关与本次角色能力，不代表实际数据库、原作者匹配或来源就绪。
- `POST .../deliveries`：原 candidate:write，完整命令最多 32 KiB；唯一 `Idempotency-Key` 必须精确为原 runId。
- `POST .../delivery-record`：原 project:read，加实际原作者与全命令绑定；最多 32 KiB。

所有响应最多 960 KiB。旧 reader capabilities 继续 readOnly:true；写能力单独查询，不修改旧只读契约。EditorialOptions 的 generation 端口仅增加可选 deliver，旧只读注入仍相容。运行时复用已有 pool/store，写开关默认关闭，不自动安装、授予、启用或启动服务。

没有新 SQL、迁移或 journal。原不可变 run/generated 与真实 delivery 足以重新构造唯一命令，不再建设第二套交付状态。认证安全、实际 PG 并发／回滚／丢 ACK 联调、浏览器、编辑器、法务和设计伙伴验收继续后补，不判完整 T1.6 或阶段 1 完成。
