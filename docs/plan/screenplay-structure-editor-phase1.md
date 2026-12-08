# T1.6 首集五模块与钩子结构化编辑

2026-11-23：源码开发记录。按用户要求，未运行测试、验证、类型检查、lint、构建、脚本、SQL／数据库、浏览器或 CI；未提交推送、未启动服务或实际读取接口。认证安全和外部验收后补，不判完整 T1.6 或阶段 1 验收通过。

## 原宿主要求

接续[节拍编辑器](screenplay-beat-editor-phase1.md)及[引用目录](screenplay-reference-editor-phase1.md)，增加原结构要求读取。新 POST `/api/v1/projects/:projectId/editorial/screenplay/structure-context` 复用同一 source 校核，固定原 candidate 变体，绑定原 candidate／preparation／context／report 四摘要及作用域。旧引用目录改用同一个只读 source helper，其搜索、分页与身份绑定不变。

从实际 preparation.context 投影原分集、原大纲开场钩子／集末卡点类型与正文、原大纲节拍 ID／版本，以及原 rules.firstEpisode 的完整五模块配置。模块包含实际 ID、label、purpose、minBeats 与 requiredKinds；firstEpisode:null 保持，不补造配置。非首集仍如实展示部署原配置，并明确不表示本集必须满足首集模块。

结构要求限制 32 KiB，完整 response 附原 digest，浏览器另核 scope／原四摘要并重算完整 SHA。sourceStatus:frozen_context_metadata、authority:editing_guidance_only，仍是原冻结上下文的编辑指引，不是当前采用、正式定稿或闸门通过证明。无新 SQL、数据库池、表、迁移、写开关或授权流程。

## 同一份内存稿

结构编辑区明确读取要求后才能选择；没有自动请求或自动应用。当前 source／客户端变更重挂读取 session，disabled／页签隐藏／父预览或 frozen pending 期间取消原请求，旧响应不能替换新窗口。稳定来源下暂时禁用时保留只读原元信息，但所有修改入口停用；不取得父人审写锁。

- 开场钩子和集末卡点可明确建立、选择契约支持的类型、选择当前整稿实际节拍并填写人工理由，也可明确置为 null。新建时类型取原大纲声明，节拍和理由仍留待人工填写，不生成理由或猜测映射。
- 原五模块要求完整展示。用户选择实际模块 ID 后增加空映射，再明确逐项选当前稿节拍；不把第一项或相近名称自动分配给模块。
- 本地节拍选择按真实场景／节拍顺序，可按 ID／摘要搜索，每页最多 20 项；仅标签预览有界并标明截断，不改变原正文或整稿数组。
- 原重复／未知模块及重复／失效节拍引用保留，逐项显示并明确移除，不批量去重、换 ID、重指向或删除其他记录。新的重复映射不追加，原数据不因打开编辑器被修复。

所有修改回到原 ScreenplayDraftEditor.update，继续完整 1 MiB 边界、最近 20 步撤回及原 changeEditor 失效预览／问题目录／理由。没有另存一份草稿、增加 pending、调用模型或自动预览、保存、采用、解锁。原 19 类 pending 和未知原命令保持。

编辑器不会计算一个替代原闸门的绿色结论。模块最少节拍数、必需类型、首集适用性、钩子类型变化与位置、估时、来源和四账约束仍交给原宿主预览及正式采用链判断。完整 JSON、原结构要求和连续性原记录均保留，运行中的分页、撤回、取消、冻结和实际审稿证据待后补。
