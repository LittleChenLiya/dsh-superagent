---
description: 接着跑一次被中断的 teamlead 运行
argument-hint: <runId>
allowed-tools: mcp__teamlead__teamlead_resume
---

对 `runId` 为 `$ARGUMENTS` 的运行调用 `teamlead_resume`，`waitSeconds` 传 600。

已经完成的子任务不会重跑；说清这次是从哪一步接着跑的，再把合并报告贴出来。如果这个 `runId` 不存在或已经跑完，直接告诉用户，不要另外新建一次运行。
