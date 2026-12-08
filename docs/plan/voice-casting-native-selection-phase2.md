# T2.5 原音频项目文件与选音候选核心

本轮仅源码开发与源码审阅，运行行为未知。按用户要求未运行测试、验证、类型检查、lint、构建、CI、SQL／迁移、CLI、服务、worker、浏览器、真实配置／凭据／模型／预算／媒体文件或网络操作，未执行 Git、提交或推送。

## 实际原归档到项目 WAV

- 新 materialization 命令只含原 launch reference、确切 candidate、archiveDigest 与 proposed Asset ID；不接受文件路径、目录、上传或客户端 ready 声明。文件回执保留原完整命令、storage 配置摘要、实际 WAV 信息、SHA／字节数，明确 native／adoption 尚未请求。
- fixed-tenant `PostgresVoiceCastingMaterializer` 先读真实 owner-scoped progress／completed archive，再读实际原 blob。需要原摘要、音频规格匹配、空 mismatch 原因和完整 PCM 信息一致，才进入受控文件发布。
- `LocalVoiceCastingMaterializationFiles` 只使用安装方 project／native tenant／native project 对应目录，固定 `camery-voice/<SHA前两位>/<完整SHA>.wav`。生成子目录必须真实目录且不可为符号链接；沿既有原子完整文件 publisher，独有 staging + sync + hard link 发布，已有目标不覆盖。
- 按实际原 native 文件 reader 读回完整文件，核 inode／大小／读取前后元数据／完整 SHA，再纯解码 PCM 并比对原音频。采用时 `assertAvailable` 也只读该固定原文件，不创建目录、不补文件或重新生成。
- 专用 worker 新增显式 `materialize` 命令，单原命令、沿 accepted operation/drain；没有输出 root 时明确失败，不补默认工作区路径。该操作只发布项目文件，不创建正式 Asset 或采用。

## 纯三步候选

- 新 `VoiceCastingSelectionCommand` 固定双版本、原 materialization、拟议锁 ID 与人审理由。host 生成的 ChangeSet／operation IDs 和真实文件回执不来自公共命令。私有 evidence 存完整命令、原文件回执和实际基线 package SHA。
- `prepareNativeVoiceCastingSelection` 只从完整已存 preparation 与实际文件信息编译候选：验证原 owner／native project、完整根／派生版本和依赖 readSet、原音频规格、现有音频锁以及 ID 碰撞。派生还要求原根身份音频及确切锁版本。
- 不改原声音 description、production、语言／表达、情绪、读音词典和授权声明。候选只有不可拆的三步：新增 audio Asset、替换确切根／派生的 asset 引用、锁定其 asset 字段；preview 才增加目标版本，原 replace 正文保留旧版本交给引擎正式推进。
- 已锁音频不隐式解锁；源版本变化不替换成当前基线。纯编译不做 I/O，也不提交或采用。

## 可信 host 适配器与采用守卫

- `PostgresVoiceCastingNativeSelection.prepare` 由可信 Project host 提供实际 head／writeVersion／作者／identity 与 host operation IDs。短事务读取原 preparation／launch 后结束，再于事务外实际落盘、编译完整候选，返回私有 evidence 和原 retained sources。
- `assertForAdoption` 只使用调用方已有 client，不另开事务、不取 task 锁，不启动模型或发布文件。重读原记录、completed 原 archive journal／幂等键／回执列、原不可变基线 SHA、实际 native changes.request，按实际三步 IDs 重新编译并核整个请求，再只读原 WAV 文件。
- 失败沿既有 `ADOPTION_SOURCE_CASTING_UNAVAILABLE` 边界报告，不放行部分操作或伪造文件证明。当前 adapter 尚未接入 Project 私有 origin、prepare HTTP／SDK／页面及 shared/direct adoption 路由；公共手工接口不能因本地 evidence 而获得此来源权限。

## 后续

继续 Project origin／幂等候选保存与原采用守卫装配、只读原候选恢复、SDK 和明确选音页面，再推进阶段 2 其余功能。未宣称正式选音已可用、实际 TTS 已接通或阶段 2 完成。前置 [进度与试听记录](voice-casting-progress-playback-phase2.md)。

后续已补上[Project 私有来源、原请求接口与 SDK 源码](voice-casting-project-selection-phase2.md)，明确选音页面继续。
