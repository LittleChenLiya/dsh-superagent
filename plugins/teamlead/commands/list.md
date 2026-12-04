---
description: 列出最近的 teamlead 运行
argument-hint: [最多几条]
allowed-tools: mcp__teamlead__teamlead_list
---

调用 `teamlead_list`，`limit` 用 `$ARGUMENTS`；没给就用 20。

用一行一条的列表回答，写 runId、状态、子任务完成数。看到被中断的运行，提醒可以用 `/teamlead:resume <runId>` 接着跑。
