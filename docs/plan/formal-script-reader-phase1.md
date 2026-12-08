# T1.6 / T1.10 正式剧本与四账阅读

新增“正式剧本与四账”只读页面与有界读取接口，将当前已采用原生快照中的分集、场景、节拍、四类声音台词和 typed 四账呈现给用户。只记录源码开发：按用户当前指示，未运行测试、验证、浏览器、数据库、模型或 CI，未提交推送，也未启动服务。认证安全专项及外部验收继续后补，原项目读取权限保持。

## 原生来源与顺序

`FormalScriptApplication` 复用现有 ProjectHost 映射和 `ProjectReadStore.head`，只读真实 `revision.status=adopted` 的原生快照。每个正文/目录/四账请求都带当前 snapshot/write 双版本；业务项目与原生项目分别保留，游标额外绑定 package、用户/会话、选择器和版本。来源变化后要求明确重读，不能把旧页接到新快照。

分集、场景按原生 order_key 再 id 排序；节拍与台词先按真实场景、节拍层级排序，再按自身 order_key/id。说话人使用真实 character id/version/name，不能把同名角色合并。保留 on_screen、inner_monologue、off_screen、narration 四种声音、locked 和 only_rendition_ids；阅读不会解锁或修改正文。

分集 target_seconds 仅显示目标时长，不据此宣称语速估时、实际录音或成片时长。当前原生行没有写作规则的完整语速配置，阅读层不另设平均语速冒充原估时结果。

## 有界页面

`@camery/ir/formal-script` 定义独立只读契约，统一路径 `/api/v1/projects/:projectId/formal-script`，全部沿用 `project:read`：

| 方法与路径 | 内容 |
| --- | --- |
| GET capabilities | 是否配置 ProjectHost，明确 readOnly |
| POST catalog | 分集、场景、节拍、台词、typed 四账快照头部 |
| POST text | scene.script_text/start_state/end_state、beat.summary、line.text/delivery 的完整分段 |
| POST ledger | facts / knowledge / characters / threads / dependencies 完整行分页 |

响应为直接 JSON，最大 960 KiB；请求最大 32 KiB。目录/四账每页最多 50 行，实际可按完整前缀预算缩小，保留完整 total 和服务端游标；单行仍超限则明确报错，不截断后冒称完整记录。页面默认每页 20 行，翻页不能按页号猜全局行偏移。

正文分段默认 4,000、最多 8,000 个 UTF-16 单元，选择器包含真实 collection/objectId/objectVersion/field/episode。响应保留 start/end/total 和 nextCursor，不拆有效代理对；上限最小为 2，不能用单单元窗口拆开字符。源对象与选择分集的真实祖先必须一致，固定字段外不可读取。长场景/台词/表演说明均可继续读取，前一段不是全文。

## 四账与证据边界

读取当前快照实际包含的 ContinuitySnapshot，不因存在该对象就升级为来源已核实、可继承或已完成人工交接。每个头部/行页明确 `adoptionProof: not_loaded`。

- facts：事实类型、原文、introduced/retired 原始证据。
- knowledge：角色、factId、witness/told/deduced 来源及 learned 证据。
- characters：叙事状态、appearance、spot/location、holding 精确引用及 changed 证据。
- threads：伏笔、预定回收分集、planted/paidOff 证据。
- dependencies：原 based_on id/version 与当前直接对象版本，标明 current / changed / missing。

直接依赖对照不是前账证明链验证，不据此标成 source fresh、下集约束就绪或四账已采用。ledger.snapshotRevision 保留为账本记录时的修订，与当前读取 snapshot/write 分开。已有真实采用/交接读取仍见[候选决定页面](candidate-decisions-phase1.md)，由原来源宿主检查真实 script/ledger 证明与写作依赖；本页提供进入版本/交接页的导航。

旧 schema 没有 continuity_snapshots 时返回空 typed 清单，不把 legacy episode_state_snapshots 的自由文本替换成 typed 四账。多个实际快照保持各自 id/version，不按排序猜哪个是已采用可继承账本。原始完整 typed 行可展开查看，不隐藏与回收、知情或历史证据有关的字段。

## 接入与页面状态

模块跟随既有 ProjectHost 配置，不增加数据库、角色、安装或写入开关；缺少 ProjectHost 时 capabilities 返回 enabled=false，页面不继续内容读取。原生读取失败保持受控错误，没有初始化空 IR 或示例正式稿。

页面先由用户明确读取真实 WorkbenchState 双版本，再进入目录。单一可取消读取序列隔离子目录、正文和四账，切换分集/场景/角色/对象/字段时废弃旧页；隐藏页签暂停读取，身份或项目变化时卸载旧内容。没有自动保存、本地正文持久化、模型调用、采用或解锁操作。可导航到既有台词讨论与候选决定页面。

后续在本页并列新增[原编剧估时与台词本阅读](screenplay-records-phase1.md)，按真实候选和版本读取原语速／停顿依据。该来源使用独立默认关闭的 editorial 读取运行时，与原生 ProjectHost 阅读分开；即使来源项目／分集 ID 相同，也不将历史估时替代当前正式稿或采用证明。

T1.6 / T1.5 / T1.10 与阶段 1 的完整运行和外部验收仍未由本轮源码证明。
