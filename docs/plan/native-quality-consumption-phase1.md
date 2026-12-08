# T1.6 / T1.8 · 当前正式剧本的质量消费证明

2026-11-24 接续 v2.1 阶段 1。本记录描述源码实现；遵照用户要求未运行测试、验证或 CI，认证和安全专项继续后补。

## 从历史匹配到当前读取

原生质量来源与历史报告匹配，只说明原稿和采用选择对应。本次增加单独读取入口，把原质量消费证明与其实际使用的原生采用来源关联起来，不从历史匹配直接推定当前正式版本已审。

新增只读 `POST /api/v1/projects/:projectId/editorial/quality-native-consumption`。请求绑定原 run、runDigest、reportDigest、原生项目、分集、Native changeId 和 script receipt digest。

服务端先沿原报告读取端口取得真实最后周期材料。该材料必须是 reviewed screenplay，并实际保存非空 finalization；普通写作来源不能在消费时升级为原生来源。通过已有业务项目身份映射核对真实原生 target 的 tenant/project，与所选 change/receipt 逐项一致。

随后复用未改的 qualityConsumption：原 Node consumeCurrent 重放当前来源，包括该来源实际选择的采用证明和 handoff；读取全部原共享消息，再在最终事务重读来源和状态。原应用继续在共享读取后核对报告窗口，缺结果、未完成投递或源变化仍按原规则拒绝，不在读取中修复或创建记录。

返回前要求原证明的周期、sourceDigest、stateDigest、对象及变体与最初取得的真实最后周期材料一致。sourceDigest 包含原保存的 selection，原生字段不能仅由报告只读观察或请求正文声明。

## 契约与接线

原质量消费 proof 及其 digest 保持。本次返回新增 nativeProjectId、episodeId、实际 nativeSource，并将独立入口的 nativeAdoption 标为 `replayed_with_quality_source`；旧质量消费接口仍保持 `not_loaded`，不扩张旧证明的含义。

新契约复用原消费契约检查原证明、身份和来源绑定，并约束 screenplay／reviewed／分集及实际 native target。SDK 绑定全部请求身份和地址，重算原 proof 的排序 JSON 摘要，不把附加元数据当成新的签名或新的原生采用回执。

EditorialModule 复用既有 identities，报告能力增加 `canReadNativeQualityConsumption`，旧响应缺字段默认 false。原项目读取授权、质量仓库、来源重放、预算和消息恢复保持，没有新数据库连接、SQL、迁移、写入开关或 pending 类别。

## 页面

质量报告页在原通用消费入口旁增加当前正式剧本入口。仅最后唯一周期为 screenplay reviewed、原生选择已加载、来源 current 且状态 reviewed_candidate 时允许明确读取；普通来源、旧缺元数据及未归并／过期状态分别提示，不从 null 或缺字段补造证明。

读取绑定实际 header、client、会话代次、项目及身份；原人审锁、隐藏及窗口变化会中止并清除本次结果，迟到回包不覆盖新报告。返回后再核对周期、sourceDigest、实际 target、change 和 receipt，源冲突提示重读原报告，不覆盖未知命令。

完整结果可明确导出 JSON。共享计数包含历史 Issue／Question，不代表当前未处理问题数。结果有效性仍为 snapshot_at_read，后续操作必须重新读取条件；不替代四账采用、真人交接、成片质量或法律签核。

## 当前状态

代码已写入；未执行类型检查、构建、测试、验证、CI、浏览器、服务、数据库或模型操作，未实际读取、展示或导出消费证明，未提交推送。不判真实消费成功、真实审阅质量或完整阶段 1 完成。

真实文本质量、编辑器验收、法务签核、设计伙伴确认以及认证和安全专项仍后补。
