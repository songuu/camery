# shot-recipes：历史分镜方法卡库参考

核查日期：2026-11-09。本文仅分析来源、结构和适配方法，未复制卡库、安装或执行第三方代码。

## 1. 来源与版本边界

作者为 GitHub 用户 **eternityspring**，原始仓库是 `eternityspring/shuohao-skills`。可完整核验的历史快照固定为 `ca08f136703cd7bf0408c4953d6538268e5226a0`，其中存在 `skills/shot-recipes/SKILL.md`，声明版本 `1.0.0`。

- [固定版 SKILL.md](https://github.com/eternityspring/shuohao-skills/blob/ca08f136703cd7bf0408c4953d6538268e5226a0/skills/shot-recipes/SKILL.md)
- [固定版卡片目录](https://github.com/eternityspring/shuohao-skills/tree/ca08f136703cd7bf0408c4953d6538268e5226a0/skills/shot-recipes/references/cards)
- [同版本 LICENSE](https://github.com/eternityspring/shuohao-skills/blob/ca08f136703cd7bf0408c4953d6538268e5226a0/LICENSE)

`SKILL.md` 的许可证声明与同版本根 LICENSE 均为 **Apache-2.0**。此结论仅适用于该历史开源版本，不能扩展到付费 Reelbench Studio 的源代码授权。

## 2. 计数：一个 Skill，71 张方法卡

依据[固定版完整 Git tree](https://api.github.com/repos/eternityspring/shuohao-skills/git/trees/ca08f136703cd7bf0408c4953d6538268e5226a0?recursive=1)，按路径实际计数：

| 对象 | 数量 | 含义 |
|---|---:|---|
| `skills/shot-recipes/SKILL.md` | 1 | 一个独立 Skill 入口 |
| `references/cards/<id>.md` | 71 | 71 个独立方法卡 ID |
| `references/cards/en/<id>.md` | 71 | 对应英文正文，不重复计数 |

历史 README 曾保留“67 张”的旧描述，本报告采用固定目录实数。**它是“1 个历史 Skill + 71 张方法卡”，不是 71 个独立 Skill；不改变主目录中 19 个当前主 Skill 的计数。**

卡片分两族：`recipe` 讨论某种叙事情境怎样切镜；`technique` 解释运镜、角度、景别、构图、景深、光线等手段及其禁用情境。字段包含意图、适用场景、秒数、格数、建议景别和运镜、必备短语与已知问题。

- [配方示例：过肩正反打](https://github.com/eternityspring/shuohao-skills/blob/ca08f136703cd7bf0408c4953d6538268e5226a0/skills/shot-recipes/references/cards/ots-shot-reverse.md)
- [技法示例：三分构图](https://github.com/eternityspring/shuohao-skills/blob/ca08f136703cd7bf0408c4953d6538268e5226a0/skills/shot-recipes/references/cards/rule-of-thirds.md)

## 3. 移除与当前地址的不确定性

2026-08-22 的[提交 `4813f87d…`](https://github.com/eternityspring/shuohao-skills/commit/4813f87d16711cc3c8ebf9c509e6063d63616115)以“move shot-recipes to video skills repository”为题移除该目录，并将分镜文档改为外部可选卡库。

已核查的当前 shuohao 快照 `5612d2a0bd5f19d978c3ee19d1e42840335e3b4b` 和 reelbench-skills tree `df39d5df9d7adc2f82acba5594579d60361a42c7` 均未包含完整卡库。**迁入后的当前维护地址未确认。**现有自测中的三张最小 fixture 也不是完整卡库，不能据此宣称安装当前仓库便已获得 71 张卡。

## 4. 接入分镜架构的方法

建议作为独立、可选的**镜头方法检索层**：按叙事意图、画面任务、题材检索卡片，为分镜规划提供候选，并记录来源版本和采用理由。它不承担完整剧本、整集分镜结构或视频生成。

个人科普场景可优先检索口播、揭示、强调、构图等方法，为解释概念选择画面；公司场景可按对话、反应、情绪和转场等意图选择镜头组合。推荐结果应由项目的叙事要求、画面比例及实际素材共同约束，不必每个镜头都挂一张卡。

`novel-storyboard` 的可选 `--shots` 指向卡片目录，cut 的 `recipe` 引用卡片 ID；多格配方由连续多个 cut 表达。ID、必备短语和格数可以检查，建议景别与运镜仍保留创作选择。关键词通过不能证明最终画面正确。

历史卡库包含 MiniMax H3 词表、提示词和旧生成约定。通用镜头知识与这些模型专用约束应分开保存：前者供方法检索，后者只进入经过验证的模型配置。不得把它们直接设为 Toonflow、Huobao、所有视频模型或音频分镜的共同硬规则。正式纳入前需完成版本兼容及样例映射验证；本次未做运行验证。

架构上应保存卡片 ID、来源 commit、选用说明及映射版本，并允许撤销某张卡而不破坏剧本与镜头的关联。音频制作继续使用声音事件、台词和空间声场等独立字段；不能将景别、构图字段机械转换成声音分镜。
