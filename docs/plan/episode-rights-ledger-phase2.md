# T4.2/T4.3 素材授权台账声明源码

2026-12-02。继续接入交付前的素材引用／授权台账。台账只整理原 `AssetReference` 与公开 Asset 声明，不执行法务判断、不写授权记录、不改变采用关系。

台账收集画面工作台和声音来源中的引用，按精确 reference／asset 版本去重，保留 actual／planned、purpose、controls、must_not_control、asset origin、consent_ref、ready／missing 状态。没有 Asset 正文时保留 `asset_missing`，planned 引用保留 `planned_reference`；ready 但无 consent_ref 时为 `no_consent_reference`。这些状态是声明缺口，不是法律结论。

声音引用只有在项目、包、快照／写版本、整包 SHA、集和视频 pin 与画面完全一致时才会合并；同 ID/version 的 reference 或 asset 正文冲突会拒绝台账，不静默优先某一侧。

报告固定 `legalReview=not_signed`、`mediaProof=not_loaded`、`meaning=rights_declaration_ledger_only`。同源画面／声音 digest 来自完整工作台和声音投影；不会把路径、Blob、provider 地址或文件读取权导出。JSON 与 CSV 均受8MiB文本／4MiB报告预算。

台账按钮接在整集审片交接区，历史交接仍绑定原读取者和原快照；导入或导出不会取得权限、自动批准、写回 consent_ref 或触发 FFmpeg。后续法务签核、授权台账正式存储、AIGC标识和发行备案包仍需独立流程。

本轮补充授权台账服务交接：新增法务审阅请求、服务回执、显式授权／存储应用端口和未决捕获适配器；审片交接区可导出请求并读取同源回执，`legalReview` 仍保持 `not_signed`。

本轮仅源码和只读静态审阅，未跑测试、验证、类型检查、lint、构建、CI、Git、HTTP、SQL、服务、浏览器、真实媒体或模型，未提交推送。
