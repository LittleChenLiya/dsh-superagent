# Release checklist — teamlead

Ordered by **external usability**: item 1 is what a stranger hits first, item 12
is housekeeping. "User" below means "someone who installed the plugin and did
not read the source". Effort is S (under an hour), M (half a day), L (a day or
more).

Status legend: `[ ]` not started, `[~]` in progress, `[x]` fixed and covered by
an offline test.

---

## Rename release — done 2026-12-04

The package is `@xiangyixie/teamlead`, the repository is
`LittleChenLiya/teamlead`, and the old package is deprecated.

1. `[x]` Published `@xiangyixie/teamlead@0.27.11`, then `0.27.12` with
   `teamlead resume` and `0.27.13` with `--agent-env` (122 files, 2.3 MB). The
   registry answers `202` and makes a new version readable about five minutes
   later.
2. `[x]` Deprecated every old version:
   `npm deprecate @xiangyixie/dsh-superagent@<=0.27.11 "renamed: install @xiangyixie/teamlead"`.
3. `[x]` `npx -y @xiangyixie/teamlead@0.27.11 doctor` installs from the
   registry and finds `claude 2.1.278` and `codex-cli 0.142.0`.
4. `[x]` Renamed the GitHub repository to `teamlead`. GitHub redirects the web
   URLs, but `raw.githubusercontent.com` links used by the README screenshots
   do not redirect, so every `docs/images/*` URL, `repository`/`homepage`/`bugs`
   field and docs link now points at `LittleChenLiya/teamlead`.
5. `[x]` `plugin-index.json` names `@xiangyixie/teamlead` with its published
   `0.27.13` (commit `3b8fdd9`), `0.27.12` (commit `0d77c1f`) and `0.27.11`
   (commit `f2fc1c7`) entries.
6. `[x]` Ran it for real: `codex` was pointed at a plain OpenAI-compatible
   relay through an isolated `CODEX_HOME`, because both CLIs on this machine
   route through host-only gateways and hang headless. One run wrote
   `hello.txt`; another was killed mid-run, listed as `interrupted`, then
   finished with `teamlead resume`. The README first screen carries that
   transcript.

---

## Harness coverage — 0.27.15

Built-in child backends are `claude`, `codex` and `opencode`. Each one was run
for real on this machine; the others below are graphical apps with no headless
entry point, which is why no preset exists for them.

1. `[x]` `opencode`: the desktop installer ships `opencode-cli.exe` v2.4.2 under
   `%LOCALAPPDATA%\Programs\ai.opencode.desktop\resources`. It is found only
   when `opencode` is absent from PATH (`bundledCandidates`), and every path is
   a layout seen here — no other platform's layout is guessed.
2. `[x]` Verified end to end: `teamlead run "在当前目录创建 hello.txt…"
   --backend opencode` in an empty directory finished `2/2`, wrote an 11-byte
   file with the right content, and recorded usage (4 calls, 43310 tokens) from
   the `step_finish` events. Plain `opencode run` answered a stdin prompt, and
   `--auto` is what lets it write files unattended.
3. `[x]` No backend exists for Qoder, Trae, DeepSeek Harness, Codex++, ChatGPT
   or 豆包: Qoder and Trae only ship native helper modules and a launcher,
   DeepSeek Harness ships an Electron runtime plus node/pnpm, the rest are chat
   apps. All of them are GUI-only, so the README says so instead of inventing a
   command.
4. `[~]` Not verified: `opencode` installed through npm on Windows (a `.cmd`
   shim). The preset sets `shellOnWindows: true`, the same path `claude` uses,
   but no shim of this CLI has been run here.
5. `[x]` Tests: `parseOpencodeJson` (text joining, summed usage, error event)
   and `bundledCandidates` (Windows-only, empty for other backends, real file
   check decides the fallback).

---

## Harness coverage — 0.27.14

Built-in child backends stay at `claude` and `codex`, because those are the two
CLIs whose headless invocation can be run on this machine. Everything else is
wired by the user, so each claim below says how far it was verified.

1. `[x]` `--agent-command` gained `{prompt_file}`: the prompt is written to a
   temp file and its path replaces the marker, which is what a CLI taking
   `--message-file` needs. Covered by `test/agent-cli.test.mjs` with a fixture
   that reads the file and proves it is removed afterwards.
2. `[x]` README (zh + en) lists Gemini CLI, Qwen Code and OpenCode with the
   command that satisfies "prompt on stdin, answer on stdout", and states that
   none of them is installed here. The old `gemini -p -` example was a guessed
   flag and is gone.
3. `[~]` Not verified: a real run through any CLI other than `claude` /
   `codex`. Verify by installing one, then
   `teamlead run "write ok.txt with the text ok" --agent-command "gemini"`, and
   confirm the file exists before adding a preset for it.
4. `[x]` Claude Code plugin: `.claude-plugin/marketplace.json` plus
   `plugins/teamlead/{.claude-plugin/plugin.json,.mcp.json,commands/*.md}`.
   `claude plugin validate --strict` passes for both the plugin and the
   marketplace. Not verified: an actual `claude plugin marketplace add` and
   install, which would write to this machine's user settings.
5. `[x]` `test/claude-plugin.test.mjs` keeps the plugin honest: entry name
   matches the manifest, `plugin.json` version equals `package.json` version,
   the MCP server key matches what the commands call, and every `allowed-tools`
   entry is a real MCP tool name.
6. `[x]` Published `0.27.14` (122 files, 2.3 MB) and listed it in
   `plugin-index.json` at commit `ea96080`. Verified from outside the checkout:
   `npx -y @xiangyixie/teamlead@0.27.14 doctor` and an MCP handshake that lists
   the six tools.
7. `[x]` Gotcha for next time: `npx -y @xiangyixie/teamlead@<new>` run from
   inside this checkout fails with `'teamlead' is not recognized`. npm treats
   the project itself as providing the package, skips the install, and then has
   no shim to run. Run the smoke test from any other directory.

---

## P0 — blocks external use

### 1. Cross-process cancel only edits the state file `[x]`

- **Problem.** `superagent_cancel` called from a different host process rewrote
  `<runId>.json` to `cancelled`, but the process that owns the run kept
  planning, spawning workers, and spending tokens. The user saw "cancelled"
  while the run continued. The run's owner also overwrote the file on its next
  save, so the "cancelled" state disappeared.
- **Who is hit.** Anyone running the web and headless profiles at the same time,
  or cancelling from a second terminal. This is the first trap a real user
  falls into because the tool result looks successful.
- **Fix.** A `<runId>.cancel` marker file, written by any process and polled by
  the owner once per second; the marker aborts the owner's children. `cancel`
  from a non-owner writes the marker and waits up to 5 s for the owner to
  acknowledge, then reports honestly instead of claiming success. Recovery
  treats a marked run as `cancelled` instead of `interrupted`, and `resume`
  clears the marker. No socket, pipe, or host IPC involved.
- **Effort.** M.

### 2. No per-run spending cap `[x]`

- **Problem.** Only wall-clock (`deadlineMinutes`) and active-run count were
  bounded. A planner that produces 8 subtasks, each retried twice with a
  tool-using model, could quietly spend an unbounded amount of money.
- **Who is hit.** Every user, on the first pathological goal.
- **Fix.** Two hard budgets per run — `maxModelCallsPerRun` (default 80) and
  `maxTokensPerRun` (default 0, disabled) — checked before every child spawn only when explicitly configured.
  Exceeding a budget stops new spawns, ends the run `partial` with a readable
  error, and still merges the work that finished.
- **Effort.** S.

### 3. Usage and price reporting `[x]`

- **Problem.** Three separate defects: (a) runs recorded before usage reading
  worked print `usage: not recorded` with no explanation; (b) cached prompt
  tokens are reported next to uncached ones but never priced, so the cost is
  not reproducible; (c) there was no price table at all, so no run could say
  what it cost.
- **Who is hit.** Anyone deciding whether to trust the plugin with a real goal,
  and anyone comparing it with calling the model directly.
- **Fix.** `cost` is computed from an explicit per-model table
  (`pricing.<model>.{input,output,cacheRead,currency}`, per 1M tokens) and
  stored on the run. Missing models are reported as `unpriced` and excluded,
  never estimated. `formatRun` prints `cost: ¥0.0276 (estimate)` or
  `cost: not computed (no price for haoduo/gpt-6.1-sol)`, and explains why a
  run has no usage instead of printing two bare words.
- **Effort.** M.

### 4. Windows sandbox failure is opaque `[x]`

- **Problem.** When `@deepseek-ai/dsh-sandbox-windows-acl` fails before the
  command runs, it prints `windows-acl-run: --temp is not an existing
  directory` and exits 127. The plugin passed that string through verbatim, so
  the user saw a host-internal message and could not tell whether the goal, the
  API key, or the machine was at fault, nor whether a retry would help.
- **Who is hit.** Every Windows user who hits the intermittent ACL failure.
- **Fix.** Classify the message, explain it is a host sandbox launch failure
  (not the goal, not the key), state that the subtask is retried once, and give
  three concrete next steps (retry, restart the host, run the
  `diagnose-windows-sandbox-acl` skill). The run still reports `failed` for that
  subtask; nothing is faked.
- **Effort.** S.

### 5. Corrupt state and kill-during-write `[x]`

- **Problem.** A truncated or empty `<runId>.json` made `read` throw
  `Unexpected end of JSON input` out of every tool. `list` died as a whole, so
  one bad file hid every other run. A `.tmp` file left by a killed process sat
  in the runs directory forever.
- **Who is hit.** Anyone whose machine sleeps, whose antivirus locks a file, or
  who kills the host during a save.
- **Fix.** Unparsable files are moved to `<runId>.json.corrupt-<ts>` (evidence
  kept), skipped by `list`, and named with their quarantine path when the user
  asks for that run by id. Temp files older than 10 minutes and cancel markers
  whose run is already terminal are removed at mount. The behaviour is
  documented in the README.
- **Effort.** S.

---

## P1 — needed before it feels finished

### 6. Tool errors are raw host strings `[x]`

- **Problem.** Every tool returned `[error: ${error.message}]`, so users saw
  `Cannot read properties of undefined (reading 'maxDepth')`, bare `fetch
  failed`, or a stack-shaped message with no next step.
- **Who is hit.** Everyone who hits any failure.
- **Fix.** One classifier (`lib/errors.js`) maps the message to a plain
  sentence, a `hint:`, and the untouched `detail:` line. Covered: quota, unknown
  run, corrupt state, budget, Windows sandbox, auth (401/403), network,
  disk/permission, context length, and host API-shape errors. Subtask lines in a
  report use the one-sentence form.
- **Effort.** M.

### 7. README cannot be followed by a stranger `[x]`

- **Problem.** Install, config, and accounting were documented, but there was
  no end-to-end "do this, expect that" path, no troubleshooting table, and no
  pricing/budget example. The one known footgun (cancel across processes) was
  buried under "Known limits".
- **Who is hit.** Every new user, and every reviewer.
- **Fix.** Add a Quickstart with exact commands, expected output, and the
  five-minute verification; a troubleshooting table keyed by the error text the
  user actually sees; pricing and budget configuration examples; and a
  state/recovery section describing the quarantine files.
- **Effort.** S.

### 8. Package contents are unverified `[x]`

- **Problem.** `npm pack` was never inspected: a missing `lib/usage.js` or
  `cordis.patch.yml` would install cleanly and then fail on first use.
- **Who is hit.** Everyone installing from a tarball or a registry.
- **Fix.** Offline check of the tarball file list, then install that tarball
  into a throwaway profile and confirm `--dump-config` shows the row.
- **Effort.** S.

### 9. Offline test coverage for the fixes above `[x]`

- **Problem.** Cancellation, budgets, pricing, corruption, and error text had no
  tests; the regression that once turned a good run into `failed` (concurrent
  saves) was covered only by one Windows-specific case.
- **Who is hit.** Every future change.
- **Fix.** `node:test` cases with fake stores and fake child spawners only; no
  network, no API key, no real model.
- **Effort.** M.

---

## P2 — hardening after first external users

### 10. Orphaned runs can hold the quota `[x]`

- **Problem.** If the owning process dies without being restarted, its run stays
  `active` in the file and `maxActiveRuns` stays full. Only a new mount's
  recovery cleared it.
- **Who is hit.** Users who kill a host and immediately start another run in the
  same process, and anyone sharing a state directory between machines.
- **Fix (decided).** `.owner` records the hostname that created the state
  directory. When it matches this machine, a run is reclaimed only if its
  heartbeat is older than 90 s **and** its owner pid is gone; a live pid vetoes
  reclamation. When the directory is shared or the owner is unknown, the pid is
  ignored and the heartbeat alone decides. Every reclamation writes
  `run.reclaimed.basis`, prints it in `superagent_status`, and logs one line.
  Heartbeat is refreshed every 30 s by the owning process.
- **Effort.** M.

### 11. Notification edge cases `[x]`

- **Problem.** If the owning session was gone, the completion message was
  dropped with a log line only. If the user was polling, the message was
  suppressed — correct, but invisible.
- **Who is hit.** Headless users who close the session before the run ends.
- **Fix.** The outcome is stored on the run (`notify.delivered`,
  `notify.reason`). A failure is shown by `superagent_status`
  (`notify: not delivered — ...`) and marked in `superagent_list`
  (`(result not delivered to the session)`). The polling rule is documented.
- **Effort.** S.

### 12. State growth `[x]`

- **Problem.** Each run keeps up to 32 KB per subtask plus the report; nothing
  pruned old runs.
- **Who is hit.** Long-running installs.
- **Fix.** Opt-in `keepRuns` (days) deletes terminal runs older than the window
  at mount, never active ones, and logs the removed ids. `superagent_list` prints
  the state directory's file count and size, plus the number of quarantined
  files.
- **Effort.** S.

### 13. Publish metadata `[x]`

- **Problem.** No `repository`, no `homepage`, no `CHANGELOG`, version still
  `0.1.0`, and the npm name was never checked for availability.
- **Who is hit.** Reviewers and packagers.
- **Fix.** Public repository at
  <https://github.com/LittleChenLiya/dsh-superagent>; `repository`, `homepage`, and
  `bugs` point at it; version `0.9.1`; `CHANGELOG.md` ships in the package.
  `exports` advertises the plugin entry point plus `cordis.patch.yml` (the
  bundle patch the host resolves by path); internals stay private because the
  internal subpaths ship without types. `npm pack --dry-run` prints a
  15-file, 73.4 kB tarball (240.7 kB unpacked) with no runtime dependencies.
  Name availability on the registry is still unverified because
  that needs a registry lookup at publish time.
- **Effort.** S.

---

## P0 — found by the independent pre-release review

### 14. Mount and resume could run the same run twice `[x]`

- **Problem.** (B1) `recover()` rewrote *any* active run, so starting a second
  profile on a shared state directory marked the first profile's live run
  `interrupted`; the live process then saved `running` again, and a resume ran
  the same subtasks. (B2) `superagent_resume` checked only this process's
  memory, skipped the start gate, and skipped the `maxActiveRuns` quota, so two
  resumes (in one process or across two) could both schedule the same run.
- **Fix.** One `ownership()` verdict is shared by `recover`, `sweepOrphans`, and
  `resume`: a fresh heartbeat, a live local pid, or a live process holding the
  lock means "leave it alone". Resume takes the same serial gate as start,
  claims `<runId>.lock` with `wx`, re-reads under the lock, refuses a live
  owner, and applies the quota. A remote lock older than 10 minutes is treated
  as dead. Covered by two orchestrators on one real state directory.
- **Effort.** M.

### 15. Spending caps could be bypassed, and cancel could hang `[x]`

- **Problem.** (B3) `spentCalls` was summed from `subtask.usage`, which only
  exists after a child finishes *and* its session log is readable; with an
  unreadable log the counters stayed at 0, so `maxModelCallsPerRun: 2` still
  produced four workers and an aggregator. (I1) a child that ignores abort could
  hold `cancel` forever. (I2) the terminal status was saved before the notify
  outcome, leaving a window with no notify row. (I3) a resumed run kept
  `notified: true`, so it never woke the session again.
- **Fix.** A spawn is counted and saved *before* the child exists, so it is
  always in the budget even with no readable usage; finished attempts and
  heartbeats replace the per-child snapshot when the log is readable. Spawning
  is abortable and a late child is disposed. The terminal status and its notify
  outcome land in one save; waking the session is bounded. Resume resets
  `notified`/`notify`/`cancelPending` and rebuilds `limits` from the current
  config.
- **Effort.** M.

### 16. A stranger following the README usually failed `[x]`

- **Problem.** (A) The README assumed the author's machine: no DSH install step
  (`npm i -g dsh` installs an unrelated package), a `file:` install, the wrong
  key name (`DASHSCOPE_API_KEY` for a `deepseek-official` route), and Node
  `>=22.19` where the host requires `>=24.9`. (B) pricing keys never matched the
  `provider/model` ids in the usage log. (C) the README promised that raising a
  cap and resuming worked, but limits were frozen at start. (D) a broken
  stateDir was swallowed and shown as "no runs recorded". (E)
  `MISSING_CREDENTIAL` and unknown model ids were unclassified. (F) new runs
  showed alarming `usage: not recorded`, `interrupted` had no next step, and
  cancelled subtasks looked failed. (G) a host without `subagents` silently
  mounted nothing. (H) `exports` exposed subpaths without types.
- **Fix.** README rewritten around `npx @deepseek-ai/dsh@0.2.2-rc.1`,
  `dsh plugin --profile web add @xiangyixie/dsh-superagent`, `DEEPSEEK_API_KEY`, Node
  `>=24.9`, and real expected output. Pricing accepts the exact `provider/model`
  key and falls back to the bare model name. Resume rebuilds limits. State
  initialization failures are reported by every tool. New error classes and
  hints. `usage: accounting pending` while active, a `next:` line for
  `interrupted`, `skipped`/`cancelled` subtask wording, and split elapsed time.
  `subagents` is optional and `start` explains the missing service. `exports`
  reduced to `.` and `./package.json`.
- **Effort.** M.

### 17. The first real-host run found four defects `[x]`

- **Problem.** Against `dsh@0.2.2-rc.1` with a keyless stub route: (a) a
  graceful host shutdown turned every in-flight child into "service
  unavailable", burned both attempts and settled the run `failed`, so a
  one-shot headless turn destroyed resumable work; (b) `ownership()` trusted a
  fresh heartbeat before the pid, so a `kill -9` left the run `running` for
  90 s on the machine that could prove the pid was dead; (c) a reclaimed run
  printed "cost: not computed" despite having a readable usage snapshot;
  (d) `subtask.usage` was usually `null` because the read at completion races
  the log flush.
- **Who is hit.** Every headless user whose turn ends while a run is active,
  and anyone who kills the host and expects `resume` to work.
- **Fix.** `subagent-unavailable` is recognised as the host going away: no
  attempts burned, subtasks left `pending`, run settled `interrupted` with a
  note. A dead pid on a locally written run outranks the heartbeat; a shared
  directory still trusts the heartbeat. Reclaim republishes usage and cost.
  Settle writes the final per-child usage back onto each subtask. Transcripts
  and numbers in [e2e-2026-11-14.md](e2e-2026-11-14.md).
- **Effort.** M.

### 18. Other UIs and plugins cannot use it as an engine `[x]`

- **Problem.** The only calling surface is the five host tools, which exist
  inside a DSH session. A panel, a scheduler, or another plugin cannot list or
  start runs without importing `lib/` and fabricating a Cordis context.
- **Fix.** Opt-in local HTTP control plane (`lib/control.js`, `controlPort`):
  `GET /health`, `GET /runs`, `GET /runs/:id`, `POST /runs`,
  `POST /runs/:id/cancel`, `POST /runs/:id/resume`, bound to `127.0.0.1` with a
  per-process bearer token in `<stateDir>/control.json` (0600), a `Host` check
  against DNS rebinding, no CORS, and bounded bodies/timeouts. Every route runs
  through the same orchestrator, and replies carry the tool's exact `text`.
  `POST /runs` requires a live `session_id`; there is no synthetic parent.
  Contract in [embedding.md](embedding.md), verified on real `dsh@0.2.2-rc.1`
  with 17/17 checks in
  [transcripts/control-plane.log](e2e/transcripts/control-plane.log), plus 7
  offline transport tests and one plugin-level end-to-end test. A second real
  pass with two hosts on one state directory verified cross-process cancel in
  [transcripts/cross-cancel.log](e2e/transcripts/cross-cancel.log) (9/9 checks).
- **Effort.** M.
