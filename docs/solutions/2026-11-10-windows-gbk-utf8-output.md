---
title: "Windows Git Bash 下 Python 打印中文报 UnicodeEncodeError: 'gbk'"
date: 2026-11-10
tags: [solution, windows, encoding, python, gotcha]
related_instincts: []
aliases: ["gbk codec can't encode character", "Windows 中文乱码 python", "PYTHONIOENCODING"]
---

# Windows Git Bash 下 Python 打印中文报 UnicodeEncodeError: 'gbk'

## Problem

在 Windows 的 Git Bash 里用 `python -c` 解析中文网页或 JSON 后 `print`：

- 中文显示为乱码（如 `ɽ���ı�ǩ`）；
- 遇到 GBK 不支持的字符直接报错：`UnicodeEncodeError: 'gbk' codec can't encode character '\xa9'`。

## Root Cause

Windows 控制台默认代码页是 GBK（cp936），Python 的 stdout 按本地编码输出；UTF-8 内容中 GBK 无法表示的字符（©、emoji 等）会编码失败，其余中文按错误编码显示为乱码。

## Solution

任选其一：

```bash
# 1. 强制 stdout 用 UTF-8
export PYTHONIOENCODING=utf-8
python -c "print('中文 ©')"

# 2. 开启 Python UTF-8 模式
python -X utf8 -c "print('中文 ©')"

# 3. 大段文本写入 UTF-8 文件，再用 Read 工具查看
python -c "open('out.txt','w',encoding='utf-8').write(text)"
```

## Prevention

- Windows 上处理中文文本的命令默认加 `PYTHONIOENCODING=utf-8`。
- 大段抓取结果先写 UTF-8 文件再读，避免控制台编码干扰。

## Related

- [[session-2026-11-10]] — 抓取 Reelbench 官网时遇到
