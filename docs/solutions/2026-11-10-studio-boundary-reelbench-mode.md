---
title: "AI 短剧平台公司侧边界：前期 + 出镜头，后期交给现有软件"
date: 2026-11-10
tags: [solution, product, scope, short-drama, deployment]
related_instincts: []
aliases: ["Reelbench 模式", "不做剪辑后期", "可继续生产的镜头", "私有化一键部署反推基础设施"]
---

# AI 短剧平台公司侧边界：前期 + 出镜头，后期交给现有软件

## Problem

实施计划 v1.1 为公司侧自研了剪辑合成引擎和多轨混音编辑器，范围膨胀，且与剪映、PR、达芬奇、Audition 等现成软件重复。用户随后明确：公司侧要的是 Reelbench Studio 模式。

## Root Cause

把"完整功能"理解成"全链路自建"，规划前没有先分析目标市场里哪些环节已经被充分满足。

## Solution

1. **产品边界**：前期 + 出镜头。交付"可继续生产的镜头"——剧本、分镜、锚点一致的角色与场景、已生成的镜头与配音。
2. **交付到后期软件**：剪映草稿、FCPXML、EDL、OTIO、SRT、WAV 分轨；粗剪预览只是播放器，不是剪辑器。
3. **部署形态反推基础设施**：公司客户要私有化一键部署 → 基础设施收敛为 PostgreSQL + 存储，持久化执行改为基于 PostgreSQL 自研（取代 Temporal）。
4. 决策同步落到 `docs/product/solution_v2.md`（第 1、12、13 章）和 `docs/plan/implementation_plan_v2.md`（ADR-005、第 6、7 章）。

## Prevention

- 规划前列一张"市场已满足 / 空白"环节表，产品止于空白处，并做好与现有工具的导出衔接。
- 先定部署形态（云端 / 私有化 / 本机），再选基础设施；私有化场景每多一个基础组件都是客户侧运维负担。
- 外部格式（如剪映草稿）在阶段 0 做可行性验证，并准备兜底格式。

## Related

- [[session-2026-11-10]] — 方案 v2 定稿会话
- [[2026-11-10-reference-license-verification]] — 参考项目许可边界
- https://studio.reelbenchai.com/ — 模式参考（只学习，不对接）
