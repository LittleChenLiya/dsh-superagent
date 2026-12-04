---
description: 把一件事拆成几条并行任务线，交给子 agent 跑，最后给一份合并报告
argument-hint: <要做的事>
allowed-tools: mcp__teamlead__teamlead_run
---

调用 `teamlead_run`，`goal` 直接用下面这段原文，不要改写、不要自己补背景：

$ARGUMENTS

`waitSeconds` 传 600，`maxSubtasks` 不传。拿到结果后：

- 合并报告完整贴出来，不要压缩成摘要；
- 哪几条子任务失败了、原因是什么，单独说一句；
- 如果结果里写着「还没跑完」，把 `runId` 告诉用户，让他用 `/teamlead:status <runId>` 接着看，不要自己反复轮询。
