# T3.12 升档／补段候选切换源码

2026-12-02。继续接入原采用取用保留与候选切换。切换仅产生候选准备请求，不自动采用、不改变正式快照，也不把浏览器预览当作成片。

## 命令与边界

新增 `@camery/ir/take-switch` 纯编译器。命令绑定完整工作台摘要、项目双版本、集／视频 pin、镜头 pin、原 adopted take pin、目标 candidate take pin 和 `preserveOriginal=true`。切换原因只作为本次工作台提交前的操作说明；现有通用 native 候选协议不把它伪装成服务器审计字段。两者必须是同一镜头；原取用必须 adopted，目标必须 concrete candidate；候选的段／素材 exact body、provenance、ready video、实测时长及可用区间必须没有来源问题。

编译为现有原子 `StoryboardNativePrepareCommand` 的两条精确 take revision：原 adopted 状态改为 candidate，目标 candidate 状态改为 adopted。原素材、段／素材版本、in/out、timeline offset、播放速率、音频策略、可见说话者及其他取用字段完整保留；没有重建或猜测新素材。原采用仍作为可回退候选保留。

服务器继续复用既有 `project:candidate:write`、完整 adopted head、读集、锁、覆盖校验、候选预算和人工采用回执。失败保持原取用不变。候选准备外层仍是现有工作台候选记录，后续由候选审阅区明确采用或拒绝。

## 工作台

整集装配下显示有 adopted／candidate 取用的镜头，列出原采用和候选精确素材、in/out、速率和声音策略。明确选择原因后提交原子候选准备；保存一份完整本地 native pending，便于候选回执恢复，不覆盖原画面／声音／字幕装配记录。

组件与整集来源、读取者、写权限、代次和父操作阻塞绑定。范围／身份／来源变化撤销在途候选请求；当前没有写权限、已有字段稿或素材读取占用时禁用。没有把 candidate 自动作为动态分镜的视频来源，直到后续人工采用回执与新正式投影重新读取。

## 后续边界

候选切换源码已接，尚未完成真实人工采用后的正式投影重读、升档／补段覆盖回归、FFmpeg粗剪、剪映／FCPXML／OTIO交付和编辑器验收。认证、安全专项、法务与设计伙伴验收继续后补。

本轮仅源码与只读静态审阅，未跑测试、验证命令、类型检查、lint、构建、CI、Git、HTTP、SQL、服务、浏览器、媒体／探针或模型，未提交推送。
