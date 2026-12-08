# T2.5 Project 选音候选与原请求恢复接线

本轮仅源码开发与源码审阅，运行行为未知。按用户要求未运行测试、验证、类型检查、lint、构建、CI、SQL／迁移、CLI、服务、worker、浏览器、真实配置／凭据／模型／预算／媒体文件或网络操作；未执行 Git、提交或推送。认证和安全专项继续后补。

## 私有 origin 与不可拆候选

- Project manual source 新增可选 `voiceCastingSelection` 私有 evidence，无默认值；旧无此字段的记录和摘要不补值。image casting／voice casting／appearance 三类闭合来源互斥，不允许派生局部操作以丢失原来源。
- voice evidence 绑定原 actor／business scope／native target、原 launch reference、完整 selection 命令和 materialization。原 native request 必须是确切三操作：ready generated audio Asset／相同目标的音频 pin 替换／相同目标的 asset 字段锁；原 SHA／文件路径／MIME／Asset ID／锁 ID 和理由对应。
- 工作台与 shared candidate 投影均标记不可拆；缺 host 时 source unavailable，采用受阻。公共 generic manual 命令不能直接提供私有 source evidence。

## 准备、恢复、采用

- 新 `POST /api/v1/projects/:projectId/anchors/voice-casting-selections` 固定原 `applicationId` 幂等键与完整正文；沿原 candidate:write 权限、当前实际双版本和原 native head，通过可信 adapter 落盘／编译，保存完整私有 intent 后沿既有 native submission receipt 完成。
- 新 `POST .../anchors/voice-casting-selections/read` 是 project:read 原请求查找。先按原 authority／command digest 查 intent，再读原候选，不调用 finishCandidate，不在查询时补交原 native request。
- 原 intent 重放先于当前 source adapter／新建开关／当前基线读取；结果不明时保留原 applicationId、命令、Asset／lock／host operation identities，不能改成新准备。
- direct adoption 和 shared adoption 都装配同一 voice adapter 的 supplied-client guard。采用仍需真实原 archive／journal／不可变基线／完整 request 重编译与原文件实际读取；新选音关闭不撤掉已配置的历史 guard。没有自动采用、部分采用、重生成或预算结算。

## 可选 host 装配

- API config 增 `CAMERY_VOICE_CASTING_SELECTIONS_ENABLED`（缺省 0）和可选绝对 `CAMERY_VOICE_CASTING_ASSET_ROOTS_FILE`。roots JSON 使用既有 voice reference-files schema，受界 1MiB，tenant 及实际 project／native IDs 固定；不默认填当前目录，不读目录来声称可用。
- roots 可继续保留而关闭新选音，用于原候选恢复／采用。公开目录新增可选 `selectionsEnabled` 字段；旧目录／本地原请求无此字段仍保持原 SHA，只有明确 true 才表示该实际 scope 新入口已配置。
- runtime 返回叠加后的 projectOptions，保留已有 image／appearance 能力并加入 voice source；main 同时传给直接 Project 和 shared candidate host。host 自有 pool 仅用于新准备／原记录读取，采用 guard 使用调用方 client。
- shared adopter 的既有 capability closure 只新增 voice preparation／launch／archive 元数据和相同 Durable step 列读取，不增加 bytea、预算、任务或新写权限。此处仅更新源码，未实际检查角色、授权、迁移或连接。

## HTTP 与 SDK

- 两个新 POST 的完整 body budget 均为 32KiB。SDK 新 `prepareVoiceCastingSelection`／`readVoiceCastingSelection` 捕获完整原 command，绑定实际 owner／native scope／applicationId／原双版本和不可拆三操作回执；原 prepare POST 与只读恢复分开。
- 当前尚无“从试听明确选择→固定／恢复完整选音请求→进入正式审阅”的 UI 连接；下一步继续该页面。后端源码接线不代表实际 TTS、文件落盘或采用验收已完成。

前置 [音频落盘与选音核心](voice-casting-native-selection-phase2.md)。

后续已补上[明确选音、完整原请求恢复与正式审阅导航源码](voice-casting-selection-workspace-phase2.md)；实际运行验收仍后补。
