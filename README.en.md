[中文](README.md) | English | [日本語](README.ja.md) | [한국어](README.ko.md) | [Español](README.es.md)

# teamlead

One goal in, several parallel task lines out, one merged report at the end.

It runs with or without a host: a standalone CLI, an MCP server for Claude Code / Cursor, or a DeepSeek Harness plugin. All three share the same engine.

[![npm](https://img.shields.io/npm/v/@xiangyixie/teamlead.svg)](https://www.npmjs.com/package/@xiangyixie/teamlead) [![Awesome DSH Plugin](https://awesome-dsh-plugin.com/badge.svg)](https://awesome-dsh-plugin.com)

![One real run in DeepSeek Harness: one goal handed to the superagent, which runs it and returns the summary and artifacts in a session](https://raw.githubusercontent.com/LittleChenLiya/teamlead/main/docs/images/demo.gif)

## What it takes off your plate

|  | Several sessions by hand | teamlead |
| --- | --- | --- |
| Dispatch | Write each prompt, re-explain the project | One goal, split by dependency |
| Progress | Switch windows, remember who is where | Every line reports into one place |
| Interruption | Closing a window or restarting the host loses the thread | State is on disk, the run resumes |
| Blast radius | You notice after the fact | It stops before acting, naming source, path, reason |
| Delivery | Copy, stitch, write the summary yourself | Artifacts are checked against the run's working directory, then summarized |

If these five rows are what your day looks like, a star helps.

## One command

```bash
npx -y @xiangyixie/teamlead run "Group the feedback in feedback.csv into three recurring themes, then write a one-page 0.8.0 release note. Put both in deliverables/"
```

What happens, in order:

1. It reads the working directory and splits the goal into subtasks that can run at the same time.
2. It runs them with an agent CLI you already installed and logged in (default `claude`, or `--backend codex` / `--backend opencode`).
3. It watches each line; a failure keeps its reason instead of claiming success.
4. It merges everything into one report and prints it.

Progress and reports live under `~/.teamlead/state`, so a killed process can be picked up again:

```bash
teamlead status <runId> --wait 600   # keep waiting until it ends or times out
teamlead resume <runId>              # continue from the recorded plan after a crash
teamlead report <runId>              # print the merged report only
teamlead cancel <runId>              # stop the lines that are still running
teamlead list                        # recent runs
teamlead doctor                      # which command is used, where state lives
```

Run `teamlead doctor` first: it tells you whether `claude` / `codex` / `opencode` are found, and when it falls back to the copy a desktop app installed. Child agents use those CLIs' own login state; teamlead never stores a key.

### OpenCode: the desktop app already brings a CLI

The OpenCode desktop installer ships a CLI. On Windows teamlead finds it by itself, with nothing extra to install and nothing to add to PATH:

```bash
teamlead run "Group the feedback in feedback.csv into three themes, put them in deliverables/" --backend opencode
```

It runs `opencode run --auto --format json`: `--auto` lets the child edit files without a permission prompt nobody can answer, and `--format json` is what makes tokens and cost readable. The account you logged into in the desktop app applies as is.

If `opencode` is already on PATH (say `npm i -g opencode-ai`), that copy is used instead.

### Bring your own agent command

`claude`, `codex` and `opencode` are built in. Anything else goes through `--agent-command`, or the `TEAMLEAD_AGENT_COMMAND` env var. There is one rule: the command reads the prompt from stdin and writes the answer to stdout.

```bash
teamlead run "translate the README into English" --agent-command "my-agent"
```

The lines below follow each project's own docs. Neither command is installed on this machine, so start with a one-line goal when you try one:

| CLI | How to wire it | Notes |
| --- | --- | --- |
| Gemini CLI | `--agent-command "gemini"` | Piping into `gemini` is its headless mode and the answer goes to stdout. Add `--yolo` for it to actually edit files; without it you only get advice |
| Qwen Code | `--agent-command "qwen"` | Same lineage as Gemini CLI, piped input is treated as headless input too; `-p "..."` works as well, but the prompt then has to sit in the argument |

Some commands take no stdin and only accept a file holding the message (for example `aider`). Write `{prompt_file}` in the command line instead: teamlead writes the prompt to a temp file, substitutes its path, and removes the file afterwards.

```bash
teamlead run "turn note.md into a step list" --agent-command "aider --message-file {prompt_file} --yes-always"
```

Output from these commands is read as plain text; only the claude JSON envelope and the opencode event stream carry usage, so token counts for the rest are recorded as unknown. Commands not listed here (Cursor CLI, Crush, …) work as long as they satisfy the rule above; no flags are made up for the ones I have not installed.

Qoder, Trae, DeepSeek Harness, Codex++, ChatGPT and 豆包 are graphical apps with nothing to call from a terminal, so they cannot be a backend: teamlead needs a command that reads stdin and writes stdout.

### Point the child at another gateway

When `claude` or `codex` is configured to go through a host-only gateway, a headless run hangs on that route. `--agent-env` changes the route for one run without touching the global config:

```bash
teamlead run "translate the README" --backend codex \
  --agent-env CODEX_HOME=/path/to/relay-codex \
  --agent-env OPENAI_API_KEY=sk-...
```

Put a one-off `config.toml` in that `CODEX_HOME`: `base_url` points at a relay that speaks the Responses API, and `env_key = "OPENAI_API_KEY"` makes the key arrive from the flag above.

`--agent-env` repeats, and `KEY=VALUE` stays one argument. Values show up in the process list; for anything long-lived, prefer a key already present in the parent environment over a flag.

## One real run

`--backend codex` in an empty directory, told to write `hello.txt`:

```
$ teamlead run "create hello.txt here with the text teamlead ok" --backend codex
[teamlead] started 20261204T021135-aa53
20261204T021135-aa53  completed  2/2 subtasks done

- Create the text file: done, hello.txt contains "teamlead ok" (11 bytes).
- Check the contents: the file exists and matches what was asked.
```

Kill it halfway, come back later:

```
$ teamlead list
20261204T021325-d6ef  interrupted  0/1 subtasks done  host process stopped while the run was active

$ teamlead resume 20261204T021325-d6ef
20261204T021325-d6ef  completed  1/1 subtasks done
```

The output above is from a real terminal, not edited by hand beyond translating the Chinese report.

## Plug into Claude Code / Cursor (MCP)

Add one block to your MCP config and dispatch work from your own conversation:

```json
{
  "mcpServers": {
    "teamlead": { "command": "npx", "args": ["-y", "@xiangyixie/teamlead", "mcp"] }
  }
}
```

Six tools are exposed: `teamlead_run`, `teamlead_status`, `teamlead_resume`, `teamlead_list`, `teamlead_report`, `teamlead_cancel`. A model can pass `waitSeconds` to wait for a result, or take the `runId` and check back later.

### Install as a Claude Code plugin

If you would rather not paste that config, install this repository as a plugin marketplace: the same MCP server is mounted for you, plus six slash commands.

```bash
claude plugin marketplace add LittleChenLiya/teamlead
claude plugin install teamlead@teamlead
```

Then dispatch work from your own conversation:

```
/teamlead:run Group the feedback in feedback.csv into three themes, then write a one-page release note into deliverables/
/teamlead:list
/teamlead:status 20261204T021135-aa53
/teamlead:report 20261204T021135-aa53
/teamlead:resume 20261204T021325-d6ef
/teamlead:cancel 20261204T021325-d6ef
```

The plugin carries no second implementation: a few command files and one `.mcp.json`, still pointing at `npx -y @xiangyixie/teamlead mcp`.

## Use it inside DeepSeek Harness

Installed as a plugin, the sidebar gains a **Superagent** entry: every task line's progress, your mid-run corrections, approval cards and artifacts stay in one conversation, and a host restart resumes the run.

```bash
dsh plugin --profile web add @xiangyixie/teamlead
```

Restart DSH afterwards. The plugin runs on the session's model route, so no extra API key.

### Task lines: several jobs at once

![Task lines in the console conversation](https://raw.githubusercontent.com/LittleChenLiya/teamlead/main/docs/images/console-task-lines.png)

### All done: summary and artifacts

![Summary and artifacts once everything finished](https://raw.githubusercontent.com/LittleChenLiya/teamlead/main/docs/images/console-summary.png)

### A card appears only when you need to decide

![An approval card waiting for a decision](https://raw.githubusercontent.com/LittleChenLiya/teamlead/main/docs/images/approval-card.png)

## What it does today

- Simple goals are executed directly; complex ones become parallel subtasks, four at a time by default.
- Reads the repository ontology (modules, entry points, dependencies, conventions) before dispatching, so it knows where the work goes. No paid model calls, no source changes.
- Progress, your added requirements, and artifacts stay in one conversation; standalone, the same records land in the state directory where you can read them later.
- Each run records decisions, dead ends, and next steps; the relevant ones come back before the next plan. Notes are searchable, editable, deletable, timestamped and sourced.
- A user profile is on by default: facts, preferences, and decisions with their reasons, stored separately and reused across projects.
- Browser and Windows desktop control run in the background without stealing focus. Dangerous actions still need your approval.
- Declared artifacts are verified against the working directory; a missing file is an error that names the directories searched, not a claim of success.
- Long work resumes: goal mode has machine checks and round limits, cron tasks fire on schedule, and a host restart does not end the run.
- Spending is capped, the cost is printed, and the call log stays next to the artifacts.

## Boundaries

- A job one model call can answer is a net loss here.
- Subtasks are delegated one level deep. Standalone runs use the installed CLI's own login; teamlead stores no credentials.
- The local console listens on `127.0.0.1` only, mints a new token on every start, requires `Authorization: Bearer`, and rejects any Host header that is not loopback.
- Desktop control works in the background; an elevated action that bypasses confirmation needs your click on the card.

## Upgrading from the old name

This project was called `dsh-superagent`, published as `@xiangyixie/dsh-superagent`. It is now teamlead, published as `@xiangyixie/teamlead`. Existing installs keep working; to upgrade, `remove` first and then `add`. The plugin id inside DSH, the tool names (`superagent_*`) and the state directory are unchanged, so old sessions and old state need no migration.

Both names install: `@xiangyixie/teamlead` is live, and the old package is marked deprecated on npm with a pointer to the new one.

## Docs

If it saves you the job of juggling sessions, a star keeps it going: [Star the repo](https://github.com/LittleChenLiya/teamlead)

- [Full Chinese manual](README.zh.md) (every config key, troubleshooting, internals)
- [Host compatibility](docs/host-compat.md)
- [Changelog](CHANGELOG.md)

MIT License
