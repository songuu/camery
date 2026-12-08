# 分镜创作与交付平台 · V3 交付包

更新：2026-11-09。根据本次独立任务及最新功能澄清整理。

## 本版的产品定义

以分镜为中心，完整支持两个正式场景：

- **个人场景**：图书、笔记 → 完整科普脚本 → 视觉或声音分镜 → 完整短视频或音频 → 产品内发起跨平台分发。
- **公司场景**：原创或现成小说、图书、笔记 → 完整剧本 → 完整视觉或声音分镜 → 导入短剧或音频制作环境。

个人端采用简化界面，公司端展开专业镜头、站位、关键帧、声音、时间线和平台交接。二者使用共同的内容对象、采用版本及任务记录。完整交付覆盖用户选定的全作品或全季范围，分批生成不改变最终范围。

本次交付是研究与功能架构、数据协议草案和本地校验器。外部 Skill 尚未安装运行，第三方平台适配器、媒体生成和账号分发尚未实施。

## 建议阅读顺序

| 文件 | 内容 |
| --- | --- |
| [storyboard_platform_blueprint_v3.pdf](storyboard_platform_blueprint_v3.pdf) | 22 页主报告，包含完整两端流程、分镜工作台、对象模型、真实 Skill、平台适配、发布及实施依赖 |
| [storyboard_platform_blueprint_v3.md](storyboard_platform_blueprint_v3.md) | 同一主报告的可编辑 Markdown 版本，文末保留官方来源 |
| [reference_skill_catalog.md](reference_skill_catalog.md) | 19 个实际 Skill 的职责、输入输出、固定提交、许可、限制和复用策略 |
| [platform_adapter_matrix.md](platform_adapter_matrix.md) | Toonflow、Reelbench、火宝与音频目标的具体接入证据、字段转换、损失与回读要求 |
| [contracts/README.md](contracts/README.md) | 交付协议、时间和完整性规则、运行方法、验证记录与质量边界 |

## 架构图

- `diagrams/01_platform_architecture`：双场景功能和平台架构。
- `diagrams/02_storyboard_model`：剧本、镜头、关键画格、声音与生成段的关系。

两张图均提供 PNG、可编辑 SVG 及 Mermaid 源文件。SVG 与 Mermaid 分别表达同一架构，视觉排版不要求完全一致。图中目标集成均是建议设计，不代表已经连接或运行。

## Skill 研究和运行配置

`skills/external_catalog.json` 包含 19 个当前入口的机器可读研究记录：shuohao-skills 七项、ZenStory drama-skills 十二项。每项保存固定提交、来源地址、许可、检查方式和内容哈希；另外保留 Toonflow、火宝的平台研究引用。

`skills/pipeline_profiles.proposed.json` 给出四条建议流程：个人科普音频、个人科普视频、公司小说、公司图书与笔记。该文件是配置草案，不是可执行编排引擎。每个阶段选择一个主实现，其他 Skill 可以用于替代或审查。

`skills/shot_recipes_reference.md` 记录另行核实的历史方法库：**1 个 Skill 配合 71 张独立镜头方法卡**。该入口已经移出当前仓库，迁移后的维护地址尚未确认；因此只作为固定历史版本的可选研究资源，不计入 19 个当前 Skill，也不把 71 张卡计为 71 个 Skill。

文件包没有复制第三方 Skill 源码。实际复用需要采用相应许可并完成输入输出适配；图书与笔记解析、科普讲解、独立声音分镜、目标编译、回读及分发仍是需要实现的本产品能力。

## 分镜协议与两个样例

协议：`contracts/storyboard_package.schema.json`，版本 `0.3.0-draft`，使用 JSON Schema draft 2020-12。

| 样例 | 范围 | 用途 |
| --- | --- | --- |
| `examples/fiction_package.json` | 自拟原创故事，一集、两场、六镜；42 秒计划时间；视频与独立音频两个目标 | 演示镜头、关键画格、多镜生成段、声音及分别覆盖 |
| `examples/knowledge_package.json` | 月相科普，一集、四个讲解节拍；60 秒计划时间；纯音频 | 演示没有镜头与画格的声音分镜，保留仅链接来源状态 |

两个样例均保持 `planned`，没有真实图片、声音或视频，不能直接据此声称已生成成品或成功导入外部平台。通用 JSON 是本产品的协议草案，不是各参考平台已经共同支持的原生格式。

## 校验器

依赖 Python 3.9+ 和提供 `Draft202012Validator` 的 `jsonschema` 包。工具只读本地数据与指定素材，不联网、不生成媒体、不上传、不执行 Skill。

在解压后的本目录运行：

```bash
python3 tools/validate_package.py examples/fiction_package.json
python3 tools/validate_package.py examples/knowledge_package.json
```

两个正式样例已重新校验通过。另对临时两集变体、缺失引用、时间重叠、未声明跨集声音、第二集错误归零、假素材路径与错误就绪状态进行了定向验证；结果记录见 `contracts/README.md`。临时破坏用例没有混入交付样例。

检查覆盖 Schema、稳定引用、集和场次归属、分别按目标计算的节拍承载、时间、采用状态、素材路径与哈希。它不能证明知识事实、艺术质量、实际媒体可用性或外部平台已经接收，这些需要内容审阅和真实集成验收。

## 开发使用方式

先围绕协议实现分镜编辑、视觉与声音时间线、完整范围和版本采用；再接入真实 Skill，开发各平台的转换、导入及回读；个人路径继续完成媒体合成与渠道分发。开发顺序体现依赖关系，不取消或延后定义任一用户场景。

平台适配必须说明原生保留、转换保留、仅附带保存、需补充或不支持；最终使用远端对象和实际回读确认导入结果。文件导出、平台导入、媒体完成和公开分发使用不同状态。
