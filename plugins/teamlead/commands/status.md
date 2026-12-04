---
description: 查看一次 teamlead 运行的进度
argument-hint: <runId>
allowed-tools: mcp__teamlead__teamlead_status
---

对 `runId` 为 `$ARGUMENTS` 的运行调用 `teamlead_status`，`waitSeconds` 传 600。

只讲三件事：现在是什么状态、几条子任务完成、有没有失败和原因。已经跑完就把合并报告贴出来；没跑完就给出 `runId`，让用户决定是继续等还是用 `/teamlead:cancel` 停掉。
