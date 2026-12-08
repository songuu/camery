---
title: "参考开源项目的许可证：GitHub 显示 NOASSERTION 时必须读根 LICENSE"
date: 2026-11-10
tags: [solution, license, compliance, research]
related_instincts: []
aliases: ["火宝 CC BY-NC-SA", "NOASSERTION license", "clean-room 学习", "许可证核查"]
---

# 参考开源项目的许可证：GitHub 显示 NOASSERTION 时必须读根 LICENSE

## Problem

GitHub API 对 `chatfire-AI/huobao-drama`（火宝短剧）返回 `license: NOASSERTION`，容易被误读为"没有许可限制"。实际根 LICENSE 是 CC BY-NC-SA 4.0（非商业 + 相同方式共享），公司商用复制其代码或提示词会违约。

## Root Cause

GitHub 的许可检测只识别常见 SPDX 软件许可模板；CC 系列等非典型软件许可会显示 `NOASSERTION` 或空值。

## Solution

先查 API，`spdx_id` 为 `NOASSERTION` 或空时读许可原文：

```bash
curl -s "https://api.github.com/repos/<owner>/<repo>" \
  | python -c "import sys,json; print((json.load(sys.stdin).get('license') or {}).get('spdx_id'))"
curl -s "https://raw.githubusercontent.com/<owner>/<repo>/<branch>/LICENSE" | head -5
```

本次核查结论（2026-11-10）：

| 项目 | 许可 | 处理 |
|---|---|---|
| HBAI-Ltd/Toonflow-app | MIT | 可学习、可借鉴，保留声明 |
| eternityspring/shuohao-skills | Apache-2.0 | 可学习，改写借鉴保留署名与 NOTICE |
| zenstory-ai/drama-skills | MIT | 可学习、改写，保留声明 |
| chatfire-AI/huobao-drama | CC BY-NC-SA 4.0（API 显示 NOASSERTION） | 只能 clean-room 学概念 |
| Reelbench Studio | 商业条款（禁止再售、再许可、分发源码） | 只看公开页面 |

## Prevention

- 许可核查流程固定为：API `spdx_id` → 为 `NOASSERTION`/空时读 LICENSE 原文 → 结论写入方法包 `provenance`。
- 商业产品的条款页（terms）单独核查，不要用开源仓库的许可推断商业版本的权利。
- 注意工具类参考里与合规冲突的能力（如剥离视频元数据会去掉 AIGC 隐式标识），不借鉴。

## Related

- [[session-2026-11-10]]
- [[2026-11-10-studio-boundary-reelbench-mode]]
- `docs/plan/implementation_plan_v2.md` 第 0.2 节
