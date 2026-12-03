[中文](README.md) | English | [日本語](README.ja.md) | [한국어](README.ko.md) | [Español](README.es.md)

# dsh-superagent

[![npm](https://img.shields.io/npm/v/@xiangyixie/dsh-superagent.svg)](https://www.npmjs.com/package/@xiangyixie/dsh-superagent) [![Awesome DSH Plugin](https://awesome-dsh-plugin.com/badge.svg)](https://awesome-dsh-plugin.com)

One goal in. It splits the work into task lines that can run in parallel, hands them to sessions, and keeps every line's progress, your mid-run corrections, and the artifacts in one conversation. You get one summary at the end. A restart does not lose the run.

It is a plugin for DeepSeek Harness (`dsh`). After install, the sidebar has a **Superagent** entry.

![Desktop task panel: two lines done, one waiting on your decision](https://raw.githubusercontent.com/LittleChenLiya/dsh-superagent/main/docs/images/desktop-playtest.jpg)

![One example action on the empty state, three parallel lines, one merged note](https://raw.githubusercontent.com/LittleChenLiya/dsh-superagent/main/docs/images/demo.gif)

## Install

```bash
dsh plugin --profile web add @xiangyixie/dsh-superagent@0.27.10
```

Desktop: **Plugins** → **Add plugin** → paste `@xiangyixie/dsh-superagent@0.27.10`. Restart DSH afterwards.

It runs on the model route of the session it is opened from, so **no extra API key**. You only configure `childProvider` / `childModel` when you want subtasks on a different model.

## Use it

1. Click **Superagent** in the sidebar. CLI host: open the local console address it prints. If you would rather not invent a goal, press **跑个示例看看**: it runs one read-only goal on the repository you opened, in three parallel lines, and ends in one getting-started note. No files are changed.
2. Say one sentence:

   > Wrap up this week: group the feedback in feedback.csv into three recurring themes, then write a one-page 0.8.0 release note. Put both in deliverables/.

3. It decides what can run in parallel and starts several lines at once. To change one line, say so in the same conversation; you do not re-explain the context.
4. Actions that cross the workspace boundary or need elevated permissions stop once and ask. Everything else finishes into one summary with artifacts you can open.

![Task lines: one running, one done, each with its steps and artifacts in the same conversation](https://raw.githubusercontent.com/LittleChenLiya/dsh-superagent/main/docs/images/console-task-lines.png)

![Writing outside the workspace stops on one card that names the source, path, and reason](https://raw.githubusercontent.com/LittleChenLiya/dsh-superagent/main/docs/images/approval-card.png)

## Compared with juggling tabs

|  | Several sessions by hand | dsh-superagent |
| --- | --- | --- |
| Dispatch | Write each prompt, re-explain the project | One goal, split by dependency |
| Progress | Switch windows, remember who is where | Every line reports into one place |
| Interruption | Closing a window or restarting the host loses the thread | State is on disk, the run resumes |
| Blast radius | You notice after the fact | It stops before acting, naming source, path, reason |
| Delivery | Copy, stitch, write the summary yourself | Artifacts are checked against the run's working directory, then summarized |

## What it does today

- Simple goals are executed directly; complex ones become parallel subtasks, four at a time by default.
- Reads the repository ontology (modules, entry points, dependencies, conventions) before dispatching, so it knows where the work goes. No paid model calls, no source changes.
- Progress, your added requirements, and artifacts stay in one conversation.
- Each run records decisions, dead ends, and next steps; the relevant ones come back before the next plan. Notes are searchable, editable, deletable, timestamped and sourced.
- A user profile is on by default: facts, preferences, and decisions with their reasons, stored separately and reused across projects.
- Browser and Windows desktop control run in the background without stealing focus. Dangerous actions still need your approval.
- Declared artifacts are verified against the working directory; a missing file is an error that names the directories searched, not a claim of success.
- Long work resumes: goal mode has machine checks and round limits, cron tasks fire on schedule, and a host restart does not end the run.
- Spending is capped, the cost is printed, and the call log stays next to the artifacts.

## Boundaries

- A job one model call can answer is a net loss here.
- Subtasks are delegated one level deep and share the DSH credentials; the plugin never stores a key.
- The local console listens on `127.0.0.1` only, mints a new token on every start, requires `Authorization: Bearer`, and rejects any Host header that is not loopback.
- Desktop control works in the background; an elevated action that bypasses confirmation needs your click on the card.

## Docs

If it saves you the job of juggling sessions, a star keeps it going: [Star the repo](https://github.com/LittleChenLiya/dsh-superagent)

- [Full Chinese manual](README.zh.md) (every config key, troubleshooting, internals)
- [Host compatibility](docs/host-compat.md)
- [Changelog](CHANGELOG.md)

MIT License
