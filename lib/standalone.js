/**
 * The orchestrator without a host.
 *
 * Everything below this module already works from injected collaborators
 * (`orchestrator.js` has no host imports), so the only thing a standalone run
 * needs is a place to write state, a way to start children, and a parent
 * identity. This file supplies those three and nothing else.
 *
 * @module teamlead/standalone
 */
import { createHash } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'

import { createAgentCli } from './agent-cli.js'
import { createOrchestrator } from './orchestrator.js'
import { createStore } from './store.js'

/** Resolve the state root for a standalone run. */
export function resolveStandaloneStateDir(configured, env = process.env) {
  const value = typeof configured === 'string' ? configured.trim() : ''
  if (value) return path.resolve(value)
  const fromEnv = typeof env.TEAMLEAD_STATE_DIR === 'string' ? env.TEAMLEAD_STATE_DIR.trim() : ''
  if (fromEnv) return path.resolve(fromEnv)
  return path.join(os.homedir(), '.teamlead', 'state')
}

/**
 * Build a runtime that runs without DSH.
 *
 * @param {object} options
 * @param {object} options.config - config already resolved by `resolveConfig`.
 * @param {string} [options.stateDir] - run state root; defaults to `~/.teamlead/state`.
 * @param {string} [options.cwd] - workspace the run belongs to.
 * @param {string} [options.backend] - agent CLI name (`claude`, `codex`).
 * @param {object} [options.preset] - backend descriptor instead of a name.
 * @param {string} [options.commandLine] - arbitrary command that reads the
 *   prompt on stdin and prints the answer; overrides the named backends.
 * @param {string} [options.model] - recorded with usage only.
 * @param {number} [options.childTimeoutMs] - hard kill for one child.
 * @param {(message: string) => void} [options.log]
 */
export function createStandaloneRuntime(options = {}) {
  const cwd = path.resolve(options.cwd ?? process.cwd())
  const stateDir = resolveStandaloneStateDir(options.stateDir, options.env ?? process.env)
  const log = options.log ?? (() => {})
  const config = { ...(options.config ?? {}), stateDir }
  const agent = options.agent ?? createAgentCli({
    preset: options.preset,
    commandLine: options.commandLine,
    backend: options.backend ?? null,
    model: options.model,
    timeoutMs: options.childTimeoutMs,
    cwd,
    env: options.env,
    log,
  })
  const store = createStore(stateDir, { warn: log })
  // A run belongs to a session id. Using the pid would make every new CLI
  // process a stranger and block `teamlead resume` from adopting a run left by
  // a crashed one, so the id is derived from the state directory instead.
  const parent = {
    id: `cli-${createHash('sha1').update(stateDir).digest('hex').slice(0, 8)}`,
    session: { header: { cwd } },
  }
  const orchestrator = createOrchestrator({
    store,
    config,
    spawnChild: spec => agent.spawnChild(spec),
    readUsage: childId => agent.readUsage(childId),
    notify: run => log(`run ${run.id} ${run.status}`),
    cwd,
    log,
  })

  return {
    stateDir,
    cwd,
    store,
    orchestrator,
    parent,
    async init() {
      await store.init()
      // Mark runs left active by a process that died as interrupted, so
      // `status` tells the truth and `resume` can adopt them.
      await orchestrator.recover()
      return this
    },
    /** Start a run and return its record immediately; work continues in the background. */
    async start(goal, extra = {}) {
      return orchestrator.start({
        goal,
        parent,
        parentSessionId: parent.id,
        cwd,
        ...extra,
      })
    },
    /** Take over one interrupted run and keep going from its recorded plan. */
    async resume(runId) {
      return orchestrator.resume(runId, parent)
    },
    /** Status with an optional wait, in seconds, until the run is terminal. */
    async status(runId, waitSeconds = 0) {
      return orchestrator.status(runId, waitSeconds)
    },
    async list() {
      return orchestrator.list()
    },
    async cancel(runId) {
      return orchestrator.cancel(runId)
    },
    /** The merged report for a finished run, or null. */
    async report(runId) {
      const record = await store.read(runId)
      if (!record) return null
      return typeof record.report === 'string' && record.report.trim() ? record.report.trim() : null
    },
  }
}
