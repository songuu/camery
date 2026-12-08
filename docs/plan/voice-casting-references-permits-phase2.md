# T2.5 音频参考传输与共享并发槽位

本轮仅源码开发与源码审阅，运行行为未知。按用户要求未运行测试、验证、类型检查、lint、构建、CI、SQL／迁移、CLI、服务、worker、浏览器、真实配置／凭据／模型／预算／媒体文件或网络操作；未执行 Git、提交或推送。

## 持久化容量

- 新 `camery_voice_casting.provider_permits` 保留 voice preparation／candidate／Durable task 的实际 FK，使用既有 `camery_anchor_casting.provider_connections` 物理身份与同一连接行锁。固定 tenant 的 `PostgresVoiceCastingPermits` 在实际 live task 与完整原 voice launch／preparation／候选／连接 journal 绑定后才获取槽位。
- 图像和声音的 acquire 都先锁自己的 task，再锁共同 provider connection。持锁期间共享 helper 统计两表全部 held 槽位，以 incoming 上限和所有已持有槽位的最小声明上限决定容量；无空档、过期或 worker 离开即释放规则。
- 未安装 voice 表时保留 image-only 单表读取；安装后 image／voice worker 都需要两表容量只读权限，并使用更新后的共享 helper。不能把仍运行旧代码的 image worker 当作已经参与共享容量；应在启用 voice 执行前更新两类 worker，使用同一数据库 authority／物理连接 namespace。
- 释放只能由真实 completed 原 submit 的明确未提交结果，或真实 completed 原 monitor 终态证明；原 prompt、request、输出节点及 step key 必须对应。unknown external 不释放。显式未提交清理要求 task 已关闭、精确 expected fence 且没有任何 external／submit checkpoint。
- 独立 voice 显式迁移登记新增 003，仅校验 image provider namespace／permit 表已安装后创建 voice 表；无 API、worker 或构造期 DDL。合法 2MiB voice preparation 的完整摘要沿原 2MiB 预算处理，不降为小 permit 的预算。

## 原生参考与完整文件

- `PostgresVoiceCastingReferences` 从实际原 voice record／launch、live 原 task 与 completed `voice.connection` 读取输入计划。按原 native tenant／project／revision 读取 adopted snapshot 并核完整 package SHA；缺少确切 Asset 才查精确保留历史，核 collection／版本／snapshot 列与正文一致且不晚于原快照。
- 要求 ready audio 和原 SHA；准备与执行共用同一个 WAV MIME 声明集合（`audio/wav`、`audio/x-wav`、`audio/wave`、`audio/vnd.wave`）。声明不是媒体证明，实际仍完整解码 PCM16 WAV、计算 SHA／时长／峰值，并拒绝全零参考。
- 音频文件沿既有受界原生文件 reader，显式选择 audio；旧图像调用缺省仍是 image。路径只来自实际 pinned Asset，root 由安装方按项目配置，检查真实路径、regular file／inode、完整大小和读取前后元数据、实际 SHA。

## 本机 Comfy input 与远端读回

- `LocalVoiceCastingInputFiles` 仅支持安装方明确配置的本机／共享 Comfy input 目录，并固定 connection／physical digest／完整 connection configuration digest；不猜测远端音频上传接口，也不自动创建配置或连接目录。
- 计划输入名固定为 `camery-voice-<完整 SHA>.wav`。发布先写独有临时文件、sync，再用同卷 hard link 发布完整字节，存在则不覆盖；仅清理可证明归本次所有的临时文件。之后按实际目录读回完整字节并重新解码核对。
- 传输最终必须通过原固定 Comfy 连接的 `/view` input bytes 读取，核实际 SHA／PCM。复用现有 input reader 的只读字节方法，不调用图像 upload 或任何虚构的 audio endpoint。未共享 input 目录、不可见、内容改变或返回转码字节时失败，不以本地发布代替真实服务端可读证明。
- 每次付费前 `assertAvailable` 还要读取实际原 launch／frame 与 completed `voice.reference.<rank>` 日志，按原 role／rank／slot／asset／输入名和原连接再次读回音频。

## 继续项

此轮实现了 reference／permit adapters 的源码，尚未装配或执行实际 worker。继续音频归档／实际进度／播放、unknown archive 与已付费尾部恢复、明确 worker 配置装配，以及原生选音和锁定。前置流程见 [音频执行核心](voice-casting-execution-phase2.md)。

后续已补上[归档与显式 worker 装配源码](voice-casting-archive-worker-phase2.md)，真实执行、进度播放和正式选音继续。
