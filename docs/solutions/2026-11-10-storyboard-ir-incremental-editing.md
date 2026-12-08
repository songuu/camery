---
title: "分镜协议设计成快照校验格式，无法支撑增量编辑工作台"
date: 2026-11-10
tags: [solution, architecture, storyboard, data-model]
related_instincts: []
aliases: ["分镜 IR 绝对时间", "storyboard package global timeline", "Coverage 冗余存储", "快照格式当领域模型"]
---

# 分镜协议设计成快照校验格式，无法支撑增量编辑工作台

## Problem

V3 蓝图的分镜协议（`storyboard_package.schema.json` 0.3.0-draft）有三个结构问题：

- 多集共用一条**绝对时间线**（第 2 集从 120 秒开始）。拆一个镜头，后面所有镜头、声音、生成段、集区间都要改写；第 3 集实测配音变长，第 4–100 集全部受影响。
- **Coverage 表**是 shot/cue 里 beat_refs 的反向边，AudioCue 又复制了台词的文本和说话人，校验器要专门写 `COVERAGE_EDGE` / `AUDIO_SCRIPT` 去对账。
- 包内 `revisions[]` 只有元数据、没有正文；蓝图承诺的候选、锁定、局部采用、base_revision 在 schema 里一个都没有。

## Root Cause

把**交换快照格式**当成了**领域模型**。协议为"一次性整体校验"优化，而产品核心是"局部、增量编辑"的分镜工作台。

## Solution

1. 三层分离：领域模型（数据库、对象级版本）/ 导出快照（JSON 包）/ 目标编译产物。
2. 时间相对化：每集从 0 计时；画面轨只存顺序键 + 时长，开始时间推算；声音锚定到镜头。
3. 去冗余：Coverage 改为计算视图；cue 的文本和说话人从台词派生。
4. 一切修改都是 ChangeSet：用户编辑、Agent 产出、外部替换走同一机制。

```jsonc
// 画面轨：顺序键（分数索引，插镜不重排）+ 时长；start 推算
{"id":"shot_01JC…","episode_id":"ep_03","order_key":"a0V",
 "display_no":"3-12","duration":{"planned":4.0,"measured":null}}

// 声音：锚定到镜头，画面改动时自动跟随；文本从 line_id 派生
{"id":"cue_01JC…","line_id":"line_88",
 "anchor":{"ref":"shot_01JC…","edge":"start","offset":0.3},
 "until":{"ref":"shot_01JD…","edge":"end"}}

// 所有修改都是 ChangeSet
{"id":"cs_…","base_revision":"rev_41","author":"agent_run:ar_9",
 "ops":[{"op":"split","target":"shot_…","into":2}],"status":"candidate"}
```

跨集声音改成两条 cue，用 `continues` 链接（短剧和播客每集本就是独立文件）。

## Prevention

- 设计数据协议前先回答：主要操作是"整体校验"还是"局部编辑"？如果是后者，协议只能是导出格式。
- 对拆 / 并 / 插 / 移操作写属性测试，断言无关对象不变、三视图一致。
- 存储层禁止"可由其他字段推出"的冗余；需要时做成视图。

## Related

- [[session-2026-11-10]] — 架构评审会话
- `docs/plan/implementation_plan_v2.md` 第 3 章（IR v0.5）
- `storyboard_platform_v3/contracts/README.md:52`（原全局时间线规则）
