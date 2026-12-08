# T4.3 AIGC 标识声明源码

2026-12-02。继续接入后期成片前的 AIGC 来源标识清单。它只读取当前画面／声音引用的 Asset origin 和 consent_ref，不写回成片、不修改 Asset、不执行规则校验。

`generated` 来源标为 `aigc_source_declared`，`uploaded`／`licensed` 标为 `non_aigc_source_declared`；缺失 Asset 或 origin 不明保留 `asset_missing`／`source_origin_unknown`。这些是原 Asset 的来源字段声明，不代表媒体内容检测、用户后期回写或法务结论。

报告固定 `verification=not_run`、`legalReview=not_signed`、`mediaProof=not_loaded`，按完整画面／声音来源 digest、集／视频 pin 生成。CSV 保护公式注入并受8MiB预算；历史台账导出不获得权限，也不改变采用或渲染准备状态。

本轮补充 AIGC 标识服务交接：新增复核请求、服务回执、显式授权／存储应用端口和未决捕获适配器；审片交接区可导出请求并读取同源回执，仍不运行媒体规则校验或写回标识。

本轮仅源码与只读静态审阅，未跑测试、验证、类型检查、lint、构建、CI、Git、HTTP、SQL、服务、浏览器、真实媒体或模型，未提交推送。后续仍需按已核实规则进行后期成片 AIGC 回写、ffprobe／规则校验、法务签核及发行备案包。
