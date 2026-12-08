# T2.5 声音候选执行核心

本轮仅源码开发与源码审阅，运行行为未知。按用户要求未运行测试、验证、类型检查、lint、构建、CI、SQL／迁移、CLI、服务、worker、浏览器、真实配置／凭据／模型／预算／媒体文件或网络操作，未执行 Git、提交或推送。

## 原任务和连接

- `PostgresVoiceCastingExecutionSource` 固定业务 tenant，以原完整 reference 读取真实 preparation、launch、Durable task 和共享 budget allocation。历史 launch 与 record 相符，当前 allocation 必须仍完整对应原 held 预留，task 的 workflow／version／maxAttempts／input 和 enqueue 指纹必须相符。
- 普通读取是同一 READ COMMITTED 事务内的多条实际查询，不宣称单个 MVCC 快照。显式恢复守卫可复用调用方已锁 task 的同一 client，不再 checkout、BEGIN 或引入原生来源锁。
- 新参考传输／付费提交之前，重新读取原完整记录、held allocation、实际正式双版本、完整包 SHA、作者映射、当前 live 任务与数据库 UTC 日期。过期声明、来源变化或额度变化不会通过换 CAS、报价、版本或 request key 绕开。
- 新声音连接解析器沿既有连接配置形状，保留完整 workflow／mode／profile 摘要和实际 endpoint／HTTP policy identity，按安装项目与 connector profile 选择；与图像连接使用相同的物理 instance identity。构造只捕获声明与方法，不探测 DNS／HTTP，也不读取凭据或启动任务。

## 执行步骤与字节证据

- Durable `voice.casting@1` 分开记录 `voice.connection`、每个参考输入、候选 permit、原提交、权威 history 终态、释放和归档。原候选参数直接来自完整已保存执行记录，台词、指令、读音、seed 与 workflow 不重新编写。
- 参考证据必须匹配原 role／rank／slot／asset／SHA／计划输入名和实际 PCM16 WAV probe；每次付费前必须由适配器重新确认真实输入仍可用。没有提供返回默认成功的 adapter。
- 使用既有 `ComfyUiConnector` 的 submit／poll／download。终态只接受已安装输出节点的单个 audio descriptor；下载后按完整 RIFF/WAVE PCM16 样本解码，计算实际 SHA／帧数／时长／峰值；不凭文件后缀或 MIME 宣称是音频。
- 采样率／声道／最长帧数／全零静音不匹配会保留实际证据并停止后续候选提交。归档回执完整绑定原 reference、候选、request、物理连接、prompt、输出节点和 remote file；还要读回实际存储字节并重新解码，与原下载及回执一致后才完成 archive 步骤。
- 未提交或已知远端终态才可释放对应 provider permit；未知提交／监测／归档不自动换键、重新生成或结算 held 额度。已证明未提交或输出规格错误时，后续候选不会继续付费提交。

## 显式 worker 和恢复边界

- `createVoiceCastingWorker` 只注册工作流并提供 exact-original dispatch，构造不 claim／enqueue／reserve／调用模型。端口方法身份在任何 await 前固定。
- 原监测步骤为 unknown 且具有实际原 submitted prompt、原连接 journal 和完整原输入绑定时，可显式只读查询该 prompt 的权威 history 并完成原 monitor reconciliation；unknown submit 不会因此重新 `/prompt`。
- unknown archive 的实际持久化读取恢复、已付费尾部 replay、物理音频输入传输、跨图像／声音共享的持久化并发槽位、音频归档 adapter／播放 API 和正式选择锁定仍待继续。此次 source／workflow／connections／worker 核心尚未装入 main 或启动脚本，没有宣称实际 TTS 可用。

前置页面与恢复意图边界见 [原请求工作区](voice-casting-workspace-phase2.md)。

后续已补上[实际参考音频传输与共享并发槽位 adapter 源码](voice-casting-references-permits-phase2.md)，归档与运行装配继续。
