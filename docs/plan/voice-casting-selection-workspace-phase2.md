# T2.5 明确选音与完整原请求恢复页面

本轮仅源码开发与源码审阅，运行行为未知。按用户要求未运行测试、验证、类型检查、lint、构建、CI、SQL／迁移、CLI、服务、worker、浏览器、真实配置／凭据／模型／预算／媒体文件或网络操作，未执行 Git、提交或推送。

## 从实际原音频明确选择

- 只有实际读取完整原字节／SHA 后建立、且规格 matched 的本地音频预览才显示选择动作；不从声明卡片、未知输出或未加载字节的候选自动选择。
- Progress 页面保留实际 HTTP preparation／launch 和实际 progress，连同完整原生成请求交给选音 owner。原样文／台词、声音档案、词典、情绪、mode／profile／预算与候选身份保持，不重新生成音频。
- 未冻结选择和人填锁定理由保存在不随目录 key 卸载的工作区。冻结时重新读实际原 preparation／launch／progress，要求所选原 archive 完整对应；再读当前已配置选音 scope 与实际 head，明确固定一次 selection 双版本、applicationId、proposed Asset／lock ID 与理由。冻结不落盘或提交。

## 固定正文和候选准备

- 用户单独明确发送后，沿完整原请求落盘并准备不可拆音频 Asset／目标引用／asset lock 候选。发送前同步标记可能已发，POST 不传导航 AbortSignal；迟到实际 ACK 只附回同一 retained entry，不附给新 scope／新选择。
- 实际原候选回执绑定原 owner／project／native scope／applicationId／选择基线和确切三操作、原声音根或派生目标；prepared 原意图可按原命令明确继续，实际完整候选可导航到已有版本审阅，最终采用不在试听页自动发生。
- 原生成工作区和正式选音 owner 分开持有原请求。一个未处理的选择不会被再次点击另一候选覆盖；用户先明确移出未冻结选择或旧原记录，再开始其他选择。

## 恢复与文件

- 新完整选音格式保存原生成请求、完整保存／启动回执内容、原 progress 和确切 selection 命令。whole snapshot 预算 9MiB，文件预算 10MiB，保留完整读音证据及原文，不截断成完整请求。
- 这些保存的回执内容仅作原意图绑定，导入后不创建实际候选 ACK，不授予服务器保存／文件／采用证明。导入不发送请求。
- 原候选查询先于 generation／catalog／head 重读：查到服务端原 intent 后直接恢复原连接与实际 ACK，即便新选音开关关闭或后续 head 已变化，也不改旧命令。查询本身不补交。
- 只有 NOT_FOUND 才重新读实际原 preparation／launch／progress 和原 archive，再核实际 catalog 新选音入口与精确原 selection CAS。无法对应时保留原请求；不会换到当前新版本或换键。
- scope／client／activity 变化时取消只读工作，原记录隐藏并保留，回到原身份／项目后明确恢复。异步导出在全部摘要 await 后、创建下载前，再核 owner／ticket／同一 retained 对象。移出只释放本窗口记录，不删除服务端候选、原音频文件或解除已存在的锁。

## 接线与后续

VoiceCastingAudioPane → VoiceCastingProgressPane → 常驻 VoiceCastingSelectionWorkspace → 实际 Project 选音接口 → 既有 AnchorCandidateNavigation，保留生成与正式采用的分界。沿原页面样式，没有新增自动播放或付费动作。

此轮没有实际执行合成、落盘、试听或采用，T2.5 运行／编辑器／法务和设计伙伴验收仍后补；继续阶段 2 的其余功能。前置 [Project 选音接线](voice-casting-project-selection-phase2.md)。
