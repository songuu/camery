# T2.1 原生目录、历史与编辑页面

2026-11-25，接续[候选提交与恢复工作区](anchor-native-workbench-phase2.md)。本批复用原项目读取与历史 API，未增加路由、SQL、依赖、自动生成或待处理命令族。

## 入口与读取语义

| 内容 | 源码 |
|---|---|
| typed 页面与历史边界 | [anchor-native-catalog.ts](../../packages/web/src/anchor-native-catalog.ts) |
| 原生目录／历史分页及冻结前重读 | [AnchorNativeCatalogPane.tsx](../../packages/web/src/AnchorNativeCatalogPane.tsx) |
| 原生修订、派生和取用编辑 | [AnchorNativeEditor.tsx](../../packages/web/src/AnchorNativeEditor.tsx) |
| 原工作区与完整命令恢复 | [AnchorNativeWorkspace.tsx](../../packages/web/src/AnchorNativeWorkspace.tsx) |

目录按集合读取 anchors、anchor_views、anchor_bindings、panels 或 shots，每页最多 20 个真实对象。先读正式状态，再调用原 `readWorkbenchSnapshot`；严格绑定业务／原生项目、v0.9、快照和写版本，使用对应原生 schema 捕获完整对象。跨页 cursor 固定原快照，返回写版本变化也拒绝拼页。换选择框不伪称已读取新集合。

页面总对象数来自原快照 counts；关系区只显示本页返回的明确关系，不把本页计数冒充完整项目使用量。页面不加载资产文件，不根据 ready 声明推定实际媒体存在或授权。

历史使用原 `readWorkbenchObjectHistory`，每页最多 10 条完整实际记录，绑定同一项目／对象／collection／快照／写版本，并核版本严格倒序、下一页早于上页末版本。页面保留原 parentVersion、snapshotRevision、changeId 和删除标记；删除记录显示原 null，不伪造空内容。旧对象按其 typed schema 阅读，历史采用回执及媒体字节未加载，不凭目录行宣布采用已证明。

目录子工作区按连接／身份／项目 epoch 重建；隐藏、pending、写入或父读取阻塞时中止本次读取。只读失败保留已有页与编辑稿，未截断为完整结果。

## 编辑语义

- **根修订**：明确从实际根行开始，固定原生 ID、类别、期望版本；编辑名称和完整说明，可明确移除本次修订的媒体引用。旧版本与旧媒体记录保留。
- **建立派生**：从所选确切根版本创建独立派生视图计划；不引用另一个派生视图，新计划初始没有媒体，不触发生成。
- **派生修订**：固定派生 ID 及根 ID，可编辑名称／方向等说明。在相同双版本的目录中选择同根的新版本后，才可明确改用该版本；页面同步移除旧派生媒体引用，不能把旧图自动标为新根的产物。
- **取用编辑**：从真实 panel／shot 新建绑定，或编辑原绑定。目标身份固定，可明确选择同一目标的当前目录版本；在同一基线的根／派生目录选择素材，再逐项加入、移除或明确替换同 ID 的原版本。最多 64 项，替换同 ID 的多个旧版本时归并到一次明确取用，其他引用保持原样。

已有绑定仍由原生宿主拒绝重复创建；如目标已有绑定，应读取并编辑原绑定。旧 pin 不自动跟随目录最新值。默认消费确切当前来源，后续[旧来源消费](anchor-native-retention-phase2.md)允许明确选择原生版本及理由，由真实宿主历史解析；目标记录不扩张为全渲染证明。

编辑源独立固定在所读双版本上，翻目录不会自动替换它。素材选择必须来自同一项目／schema／快照／写版本的已读页面；不混用其他页基线。准备冻结前再次只读正式 head，状态变化拒绝冻结，保留旧稿供人工整理。

本地编辑 revision、编辑源指针、请求序号、active／blocked、client／project 和父工作区 draftRevision 共同隔离旧回包；后来的根表单、升级或其他编辑冻结不能被先前异步目录读取覆盖。完整编辑工厂交给原工作区的受控冻结逻辑分配 ID、捕获正文并展示，仍须明确发送；结果未知继续由第 25 个原命令恢复族处理。

## 原生派生修订命令

`AnchorNativeEditCommandSchema` 新增 `revise_view`：派生 ID、expectedVersion 与完整 label／root／view／asset。纯准备器要求根 ID 保持、根及资产来源当前，构造保留旧版本号的 replace payload，内容预览使用下一版本；实际递增仍归原生引擎。无内容变化不产生伪递增候选。没有另建保存机制或绕过原历史、锁、CAS 和人审。

## 尚待完成

后续[使用计数与候选间接影响](anchor-native-usage-phase2.md)已补完整受界原生声明路径、分页与阅读区；历史不可证明部分及旧版排除项单列。旧版本明确保留与消费、媒体候选展示和实际试镜生成仍待推进。目录／历史／编辑页面仅源码接线，不宣称 T2.1 验收完成。

未运行测试、验证、类型检查、lint、构建、schema 生成、CI、浏览器、服务、数据库或请求，未提交推送。认证、安全专项、编辑器验收、法务签核及设计伙伴确认继续后补。
