# T2.14 正式采用图片回显与素材凭据流转源码

日期：2026-11-30。承接[已选生成图入库与正式候选](generation-publication-phase2.md)，补上正式关键帧原图读取、三视图回显、原图下载和可导出／读取的原素材凭据。本轮未读取实际图片、运行 probe、执行采用或调用模型。

后续已接明确目标的同素材关键帧复用候选，见[正式素材复用记录](adopted-frame-reuse-phase2.md)。该接续保留素材身份，由人工审阅采用。

## 当前正式绑定与实际原图

新增可选 `AdoptedFrameMediaReader`，由默认 generation runtime 复用已安装项目素材根、通用 `readPinned` 与实际 raster probe 装配；构造时无 I/O。图片可来自已经正式采用的任意 ready PNG／JPEG／WebP Asset，不依赖原作者的私有 generation choice 或该作者的登录身份。

只读命令固定 native project、正式快照、写版本、完整 package SHA、镜头／panel／素材引用／Asset 的确切版本、文件 SHA 和 MIME。Project 保留原项目读权限与真实业务到 native 映射，读取前检查双版本，文件读取结束后再次读取实际 native 包并检查同样双版本及完整 SHA。

读取器要求当前正式 panel 的 adopted_asset_ref_id 指向 actual/keyframe 素材引用，该引用绑定当前 ready image Asset 的确切版本；尚未采用的候选、仅候选引用、planned/missing 文件声明及旧版本替代不能充当当前采用图。路径只从实际 native Asset 和已安装项目根取得，不接受客户端路径或 provider 地址。

实际文件经既有 pinned reader 读取完整字节并确认 SHA，再用实际 probe 确认为单帧 raster、实际尺寸及 MIME。单图最多 64MiB，实际 MIME 必须与原声明相符。项目包在读取期间变化时拒绝返回；回复是满足读取前后条件的当次文件观察，不锁定今后的 native 变化。

## 二进制 API 与 SDK

`POST /api/v1/projects/:projectId/workbench/panels/media/read` 接受最多 4KiB 命令，返回实际原图。回复包含实际 MIME／完整长度、附件名、no-store 和 nosniff，以及有界 ASCII `X-Camery-Frame-Receipt`：percent-encoded JSON header 最多 8KiB，解码后的完整凭据最多 4KiB。

凭据包括当前读取者作用域、真实 native target、完整原命令、实际 bytes／尺寸／MIME、意义 `adopted_panel_file_observed` 和完整正文 SHA，不暴露本机路径。

SDK 在首个 await 前捕获原命令、读取身份和本次剩余缓存预算。消费 header 时检查编码／完整预算、严格协议、原作用域／命令／项目、MIME 和正文 SHA；实际图片流按完整长度、MIME、预算及最终 SHA 确认后才交付 Blob。异常、元数据拒绝和读取完成都会关闭 body／reader。

原 generation 候选下载与正式图片下载共用提取出的 `readRasterResponse`，保留旧候选的原归档摘要、64MiB 上限与真实图片确认流程，没有新增自动网络行为。

## 三视图共用预览

镜头详情按实际已采用 panel 提供明确读取按钮。只有实际读回并确认的原图才进入分镜板、镜头表及时间线；三处使用同一个预览缓存，不各自下载，不自动选首图代替作者选择。个人布局板的折叠与坐标沿原工作台逻辑保留。

预览最多保留 8 张、总计 64MiB，包含从原素材凭据重新读取的图片。剩余预算不足时明确要求释放，不自动丢弃某张图或改变画面。支持下载原文件、释放单张／全部预览；换身份、连接、项目、generation、完整投影或离页会取消读取并撤销原 URL。迟回和 SHA 计算完成后的导出仍须匹配当前操作 epoch。

本地镜头字段修改仍明确标为未采用，图片继续说明其正式来源；图片读取不更改正式对象、作者稿或 pending 请求。原 `StoryboardWorkbench` 协议正文、完整投影 SHA 及保存稿的来源编译配方保持不变，媒体观察作为独立状态显示。

## 可携带的原素材凭据

新增 `camery.adopted-frame-handoff/local-v1` 文件，最多 8KiB，携带完整原图片观察凭据。导出前确认完整凭据摘要，异步处理结束后仍在原范围才触发下载。文件不含图片 bytes、路径、登录凭据或写入指令。

文件导入只显示原来源，不自动发送请求。明确重新读取时，以当前身份重新取得原租户／项目权限，使用原命令及完整基线，重新读取原绑定与实际文件；项目内另一位有权限的读取者也可消费来源文件，而不会继承原读取者的权限。快照或绑定变化时保留原凭据，提示明确读取最新正式来源，不自动把旧凭据重置成新素材。

此凭据可用于原图下载、来源核对及后续显式编辑接续，不创建视频素材段、取用时长或模型输入。静态图进入时长剪辑／动态生成仍需后续对应功能明确提供区间与模式能力。

## 开发边界

完成服务器／协议、SDK／二进制和 React／三视图的只读源码审阅；实际编译、图片显示、读取、文件流转、取消恢复及部署行为仍未知。缓存 eligibility 按完整投影索引一次，避免每次渲染扫描 panel×reference×asset；只对已缓存图片生成跨视图预览映射。

未跑测试、验证命令、类型检查、lint、构建、CI、SQL／迁移、服务、浏览器、HTTP、实际文件／probe／模型或 Git，未提交推送。没有新增迁移、自动角色配置或正式数据写入；默认可用性仍取决于真实 generation 部署、素材根、probe 与既有数据库权限。认证／安全专项、实际运行与编辑器验收、法务和设计伙伴确认继续后补。
