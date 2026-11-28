/**
 * Scheduled runs: a plan that starts a run by itself, without a tool call.
 *
 * This module owns the plan record, its durable state, the cron/interval clock,
 * the missed-window policy, overlap suppression, the per-plan budget, failure
 * backoff, and the notification decision. By default the orchestrator starts
 * every run, so quota, queueing, budgets, cancel, usage, and the report are the
 * same as for a run a person started. A host may inject an executor for plans
 * that dispatch through another runtime while returning the same run-like shape.
 *
 * Everything is off until a plan exists. `init()` on an empty state directory
 * starts no timer and writes no file, which is why installing this version
 * changes nothing for someone who never calls `superagent_schedule`.
 *
 * Time zones and the clock are injectable so tests never depend on the host's
 * real time, and the next-run computation goes through `cron.js` so a plan is
 * evaluated in the zone it was written in, not the zone the host is in.
 *
 * @module dsh-superagent/schedule
 */
import { randomUUID } from 'node:crypto'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { nextCronTime, parseCron, validateTimeZone, zonedParts } from './cron.js'
import { normalizeGoalSpec } from './goal.js'
import { ACTIVE_STATUSES, TERMINAL_STATUSES } from './store.js'
import { acquireFileLock } from './lock.js'

/** Only the newest due window is run after downtime unless the plan says otherwise. */
export const DEFAULT_MISS_POLICY = 'latest'
/** Consecutive failures before the plan pauses and says so once. */
export const DEFAULT_MAX_CONSECUTIVE_FAILURES = 3
/** How often the timer looks at the plans, in seconds. */
export const DEFAULT_TICK_SECONDS = 30
/** Bounded evidence kept per plan, so a long-lived schedule cannot grow forever. */
const HISTORY_LIMIT = 40
const MISS_LIMIT = 20
const MAX_CATCHUP_STEPS = 2000
const STATE_VERSION = 1
const MISS_POLICIES = new Set(['latest', 'none'])
const OWNER_RECOVERY = new Set(['resume', 'create', 'none'])

function oneLine(value, maxChars = 400) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  return text.length <= maxChars ? text : [...text].slice(0, maxChars).join('')
}

function numberIn(value, { label, min, max, fallback = null }) {
  if (value === undefined || value === null || value === '') return fallback
  const number = Number(value)
  if (!Number.isFinite(number)) throw new Error(`${label} must be a number, got ${JSON.stringify(value)}`)
  const whole = Math.trunc(number)
  if (whole < min || whole > max) throw new Error(`${label} must be between ${min} and ${max}, got ${whole}`)
  return whole
}

function normalizeBudget(raw) {
  const empty = {
    maxModelCalls: null,
    maxTokens: null,
    maxTotalModelCalls: null,
    maxTotalTokens: null,
    maxTotalRuns: null,
  }
  if (raw === undefined || raw === null) return empty
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('budget must be an object with max_model_calls, max_tokens, max_total_tokens, max_total_runs')
  }
  return {
    maxModelCalls: numberIn(raw.maxModelCalls, { label: 'budget.maxModelCalls', min: 1, max: 10000 }),
    maxTokens: numberIn(raw.maxTokens, { label: 'budget.maxTokens', min: 1, max: 1e12 }),
    maxTotalModelCalls: numberIn(raw.maxTotalModelCalls, { label: 'budget.maxTotalModelCalls', min: 1, max: 1e9 }),
    maxTotalTokens: numberIn(raw.maxTotalTokens, { label: 'budget.maxTotalTokens', min: 1, max: 1e15 }),
    maxTotalRuns: numberIn(raw.maxTotalRuns, { label: 'budget.maxTotalRuns', min: 1, max: 1e6 }),
  }
}

/** Keep optional execution metadata durable without accepting live JS values. */
function normalizeExecution(raw) {
  if (raw === undefined || raw === null) return null
  const ancestors = new Set()
  function copy(value, label) {
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
    if (typeof value === 'number' && Number.isFinite(value)) return value
    if (typeof value !== 'object') throw new Error(`${label} must contain only plain JSON values`)
    if (ancestors.has(value)) throw new Error(`${label} must not contain circular references`)
    const prototype = Object.getPrototypeOf(value)
    if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) {
      throw new Error(`${label} must contain only plain JSON values`)
    }
    if (Object.getOwnPropertySymbols(value).length > 0) {
      throw new Error(`${label} must contain only plain JSON values`)
    }
    ancestors.add(value)
    let result
    if (Array.isArray(value)) {
      result = Array.from(value, (item, index) => copy(item, `${label}[${index}]`))
    } else {
      result = Object.fromEntries(Object.entries(value)
        .map(([key, item]) => [key, copy(item, `${label}.${key}`)]))
    }
    ancestors.delete(value)
    return result
  }
  return copy(raw, 'execution')
}

/**
 * Validate one create request into the canonical plan shape.
 *
 * Cron errors are raised here, not when the first window is due: a plan that
 * cannot be parsed must not be persisted as if it were fine. The error carries
 * the 1-based field number from `CronError`.
 *
 * @param {object} input - camelCase create request from the tool layer.
 * @param {{ now: () => number }} options - injected clock.
 * @returns {object} plan ready to persist.
 */
export function normalizeScheduleInput(input = {}, { now }) {
  const name = oneLine(input.name, 80)
  if (!name) throw new Error('name is required; it is what the plan is called in list and in notifications')
  const goal = typeof input.goal === 'string' ? input.goal.trim() : ''
  if (!goal) throw new Error('goal is required; a schedule without a goal would start an empty run')
  if (goal.length > 8000) throw new Error('goal is longer than 8000 characters')

  const cron = typeof input.cron === 'string' && input.cron.trim() ? input.cron.trim() : null
  const everyMinutes = numberIn(input.everyMinutes, { label: 'everyMinutes', min: 1, max: 10080 })
  if (cron && everyMinutes) throw new Error('a schedule takes cron or everyMinutes, not both')
  if (!cron && !everyMinutes) throw new Error('a schedule needs cron (5 fields) or everyMinutes (a fixed interval)')
  const spec = cron ? parseCron(cron) : null

  const timeZone = validateTimeZone(input.timeZone ?? 'UTC')
  const missPolicyRaw = String(input.missPolicy ?? DEFAULT_MISS_POLICY).trim().toLowerCase()
  if (!MISS_POLICIES.has(missPolicyRaw)) {
    throw new Error(`missPolicy "${input.missPolicy}" is unknown; use "latest" (default) or "none"`)
  }
  const mode = input.mode === undefined || input.mode === null ? 'planned' : String(input.mode).trim().toLowerCase()
  if (mode !== 'planned' && mode !== 'direct') throw new Error(`mode "${input.mode}" is unknown; use "planned" or "direct"`)

  const goalMode = input.goalMode === undefined || input.goalMode === null ? null : normalizeGoalSpec(input.goalMode)
  const budget = normalizeBudget(input.budget)
  const humanPriority = input.humanPriority === undefined || input.humanPriority === null
    ? true
    : Boolean(input.humanPriority)
  const ownerSessionId = String(input.ownerSessionId ?? '').trim()
  if (!ownerSessionId) {
    throw new Error('ownerSessionId is required: a scheduled run is owned by a live session, and the scheduler cannot invent one')
  }
  const ownerRecovery = input.ownerRecovery === undefined || input.ownerRecovery === null
    ? null
    : String(input.ownerRecovery).trim().toLowerCase()
  if (ownerRecovery !== null && !OWNER_RECOVERY.has(ownerRecovery)) {
    throw new Error(`ownerRecovery "${input.ownerRecovery}" is unknown; use "resume", "create", or "none"`)
  }

  const createdAt = new Date(now()).toISOString()
  const plan = {
    id: `sch-${randomUUID().slice(0, 8)}`,
    schemaVersion: STATE_VERSION,
    name,
    goal,
    mode,
    execution: normalizeExecution(input.execution),
    enabled: true,
    pausedReason: null,
    schedule: {
      cron: cron ? spec.expression : null,
      everyMinutes,
      timeZone,
      missPolicy: missPolicyRaw,
    },
    goalMode,
    budget,
    concurrency: { humanPriority },
    ownerSessionId,
    // How the host can recover the owner after a restart. "none" is recorded
    // at create time so the plan never passes for portable when it is not.
    ownerRecovery,
    requiresLiveSession: ownerRecovery === 'none',
    cwd: input.cwd ? path.resolve(String(input.cwd)) : null,
    fallbackReason: input.fallbackReason ? String(input.fallbackReason) : null,
    createdAt,
    updatedAt: createdAt,
    nextRunAt: null,
    lastRunAt: null,
    lastAttemptAt: null,
    lastRunId: null,
    lastStatus: null,
    lastOutcome: null,
    lastReason: null,
    activeRunId: null,
    consecutiveFailures: 0,
    totalRuns: 0,
    catchUpRuns: 0,
    skippedRuns: 0,
    totalTokens: 0,
    totalModelCalls: 0,
    missedRuns: 0,
    misses: [],
    history: [],
    lastDeferAt: null,
    ownerBlocked: false,
  }
  plan.nextRunAt = new Date(
    spec ? nextCronTime(spec, now(), timeZone) : now() + everyMinutes * 60000,
  ).toISOString()
  return plan
}

/** Persisted fields added after v1 must read as defaults, not as `undefined`. */
function migratePlan(raw) {
  const plan = { ...raw }
  plan.schedule = { missPolicy: DEFAULT_MISS_POLICY, timeZone: 'UTC', cron: null, everyMinutes: null, ...(raw.schedule ?? {}) }
  plan.budget = normalizeBudget(raw.budget)
  plan.concurrency = { humanPriority: true, ...(raw.concurrency ?? {}) }
  plan.history = Array.isArray(raw.history) ? raw.history.slice(-HISTORY_LIMIT) : []
  plan.misses = Array.isArray(raw.misses) ? raw.misses.slice(-MISS_LIMIT) : []
  plan.enabled = raw.enabled !== false
  plan.pausedReason = typeof raw.pausedReason === 'string' ? raw.pausedReason : null
  plan.consecutiveFailures = Number(raw.consecutiveFailures) || 0
  plan.totalRuns = Number(raw.totalRuns) || 0
  plan.catchUpRuns = Number(raw.catchUpRuns) || 0
  plan.skippedRuns = Number(raw.skippedRuns) || 0
  plan.totalTokens = Number(raw.totalTokens) || 0
  plan.totalModelCalls = Number(raw.totalModelCalls) || 0
  plan.missedRuns = Number(raw.missedRuns) || 0
  plan.activeRunId = raw.activeRunId ?? null
  plan.goalMode = raw.goalMode ?? null
  plan.execution = normalizeExecution(raw.execution)
  plan.ownerRecovery = OWNER_RECOVERY.has(raw.ownerRecovery) ? raw.ownerRecovery : null
  plan.requiresLiveSession = raw.requiresLiveSession === true || plan.ownerRecovery === 'none'
  plan.ownerBlocked = raw.ownerBlocked === true
  plan.cwd = typeof raw.cwd === 'string' && raw.cwd ? raw.cwd : null
  return plan
}

/**
 * Build the scheduler bound to one state directory.
 *
 * @param {object} options - dependencies and defaults.
 * @param {string} options.stateFile - `<stateDir>/schedules.json`.
 * @param {object} options.orchestrator - `{ start, status }`, normally the real orchestrator.
 * @param {(args: object, context: { plan: object, dueAt: string, catchUp: boolean, missedCount: number }) => Promise<{ id: string, status: string, usage?: object }> | { id: string, status: string, usage?: object }} [options.execute] -
 *   starts a scheduled run. Defaults to `orchestrator.start(args)`. `dueAt` is
 *   the ISO timestamp of the due window (or the current time for run-now), and
 *   `plan` is a snapshot taken before the scheduler updates its run state.
 * @param {() => Promise<object[]>} [options.listRuns] - all recorded runs, newest
 *   first. Defaults to `orchestrator.list`. The scheduler reads it before
 *   starting a window so a run that was resumed outside the scheduler (a
 *   `superagent_resume` on an old failed run) is seen as the plan's active run,
 *   not mistaken for an idle plan.
 * @param {(plan: object) => Promise<object | null> | object | null} [options.resolveOwner] -
 *   the agent that owns a run for this plan. Called for every window, so it may
 *   restore a persisted session or create a fresh one after a host restart. It
 *   may return an agent, `{ agent, sessionId }` (when the restored session has a
 *   different id), or null when the host cannot provide one.
 * @param {(input: { event: string, plan: object, run: object | null, message: string }) => Promise<unknown>} [options.notify]
 * @param {() => number} [options.now] - clock, injectable for tests.
 * @param {(fn: () => void, ms: number) => unknown} [options.setInterval] - timer, injectable for tests.
 * @param {(timer: unknown) => void} [options.clearInterval] - cancels that timer.
 * @param {number} [options.tickSeconds] - how often the timer calls `tick`.
 * @param {boolean} [options.humanPriority] - reserve a concurrency slot for manual runs.
 * @param {number} [options.maxConsecutiveFailures] - failures before the plan pauses.
 * @param {number} [options.maxActiveRuns] - operator quota, used for reporting and the reserved slot.
 * @param {(message: string) => void} [options.warn] - diagnostic sink.
 */
export function createScheduler({
  stateFile,
  orchestrator,
  execute = args => orchestrator.start(args),
  listRuns = null,
  resolveOwner = () => null,
  notify = async () => {},
  now = () => Date.now(),
  setInterval: setIntervalFn = (fn, ms) => setInterval(fn, ms),
  clearInterval: clearIntervalFn = timer => clearInterval(timer),
  tickSeconds = DEFAULT_TICK_SECONDS,
  humanPriority = true,
  maxConsecutiveFailures = DEFAULT_MAX_CONSECUTIVE_FAILURES,
  maxActiveRuns = 2,
  warn = () => {},
}) {
  if (!stateFile) throw new Error('createScheduler needs a stateFile')
  if (!orchestrator || typeof orchestrator.start !== 'function' || typeof orchestrator.status !== 'function') {
    throw new Error('createScheduler needs an orchestrator with start() and status()')
  }
  if (typeof execute !== 'function') throw new Error('createScheduler execute must be a function')

  /** @type {Map<string, object>} */
  const plans = new Map()
  const parsed = new Map()
  let loaded = false
  let loadPromise = null
  let timer = null
  let gate = Promise.resolve()
  let ticking = false

  function serialize(task) {
    const result = gate.then(task, task)
    gate = result.catch(() => {})
    return result
  }

  function clone(value) {
    return structuredClone(value)
  }

  function record(plan, event, reason = null) {
    plan.history.push({ at: new Date(now()).toISOString(), event, reason })
    plan.history = plan.history.slice(-HISTORY_LIMIT)
    plan.updatedAt = new Date(now()).toISOString()
  }

  function parsedFor(plan) {
    if (!plan.schedule.cron) return null
    const key = `${plan.schedule.cron}\u0000${plan.schedule.timeZone}`
    let spec = parsed.get(key)
    if (!spec) {
      spec = parseCron(plan.schedule.cron)
      parsed.set(key, spec)
    }
    return spec
  }

  /** Next planned instant strictly after `afterMs`, in the plan's own zone. */
  function nextTimeFor(plan, afterMs) {
    if (plan.schedule.everyMinutes) return afterMs + plan.schedule.everyMinutes * 60000
    return nextCronTime(parsedFor(plan), afterMs, plan.schedule.timeZone)
  }

  async function load({ refresh = false } = {}) {
    if (loaded && !refresh) return
    if (loadPromise) return loadPromise
    loadPromise = (async () => {
      let raw
      try {
        raw = await fsp.readFile(stateFile, 'utf8')
      } catch (error) {
        if (error?.code !== 'ENOENT') warn(`cannot read the schedule file ${stateFile}: ${error?.message ?? error}`)
        loaded = true
        return
      }
      let parsedState
      try {
        parsedState = JSON.parse(raw)
      } catch (error) {
        // Keep the evidence instead of overwriting a file a human may be able to
        // repair; starting empty means the plugin still mounts.
        const kept = `${stateFile}.corrupt-${Date.now()}`
        await fsp.rename(stateFile, kept).catch(() => {})
        warn(`the schedule file ${stateFile} is not valid JSON (${error?.message ?? error}); kept it at ${kept}`)
        loaded = true
        return
      }
      plans.clear()
      const entries = Array.isArray(parsedState?.plans) ? parsedState.plans : []
      for (const entry of entries) {
        if (!entry || typeof entry.id !== 'string' || !entry.id) continue
        let plan
        try {
          plan = migratePlan(entry)
          // A hand-edited cron must not fire a wrong plan; disabling it is visible
          // in list, while mounting with an exception would break every tool.
          if (plan.schedule.cron) parseCron(plan.schedule.cron)
          validateTimeZone(plan.schedule.timeZone)
        } catch (error) {
          warn(`schedule ${entry.id} in ${stateFile} cannot be used: ${error?.message ?? error}`)
          continue
        }
        plans.set(plan.id, plan)
      }
      loaded = true
    })()
    try {
      await loadPromise
    } finally {
      loadPromise = null
    }
  }

  /** Every read-modify-write reloads and persists under one cross-process claim. */
  async function transaction(task) {
    await fsp.mkdir(path.dirname(stateFile), { recursive: true })
    const release = await acquireFileLock(`${stateFile}.lock`, { retries: 200, retryDelayMs: 5 })
    if (!release) throw new Error('schedule state is locked by another process; retry the operation')
    try {
      await load({ refresh: true })
      return await task()
    } finally {
      await release()
    }
  }

  async function persist() {
    const state = {
      version: STATE_VERSION,
      savedAt: new Date(now()).toISOString(),
      plans: [...plans.values()],
    }
    const tmp = `${stateFile}.${process.pid}.${Date.now()}.tmp`
    await fsp.mkdir(path.dirname(stateFile), { recursive: true })
    await fsp.writeFile(tmp, `${JSON.stringify(state, null, 2)}\n`, 'utf8')
    await fsp.rename(tmp, stateFile)
  }

  function ensureTimer() {
    const wanted = [...plans.values()].some(plan => plan.enabled)
    if (wanted && !timer) {
      timer = setIntervalFn(() => {
        tick().catch(error => warn(`scheduled tick failed: ${error?.message ?? error}`))
      }, Math.max(1, Number(tickSeconds) || DEFAULT_TICK_SECONDS) * 1000)
      timer?.unref?.()
      return
    }
    if (!wanted && timer) {
      clearIntervalFn(timer)
      timer = null
    }
  }

  function requirePlan(id) {
    const key = String(id ?? '').trim()
    if (!key) throw new Error('a schedule id is required; call action="list" to see the ids')
    const plan = plans.get(key)
    if (!plan) throw new Error(`no schedule with id "${key}"; call action="list" to see the ids`)
    return plan
  }

  /** Why this plan may not start another run, or null when it still can. */
  function budgetBlock(plan) {
    const budget = plan.budget ?? {}
    if (budget.maxTotalRuns && plan.totalRuns >= budget.maxTotalRuns) {
      return `run limit reached (${plan.totalRuns}/${budget.maxTotalRuns} runs)`
    }
    if (budget.maxTotalModelCalls && plan.totalModelCalls >= budget.maxTotalModelCalls) {
      return `model-call budget reached (${plan.totalModelCalls}/${budget.maxTotalModelCalls} calls)`
    }
    if (budget.maxTotalTokens && plan.totalTokens >= budget.maxTotalTokens) {
      return `token budget reached (${plan.totalTokens}/${budget.maxTotalTokens} tokens)`
    }
    return null
  }

  async function readRun(runId) {
    if (!runId) return null
    try {
      return await orchestrator.status(runId)
    } catch {
      return null
    }
  }

  /**
   * Every active run that belongs to this plan, oldest first.
   *
   * Runs record where they came from (`origin.scheduleId`), and a resume keeps
   * that record, so this is the one place that can see a run the plan itself
   * never started. A plan's own `activeRunId` is only a cache of this.
   */
  async function scheduledActiveRuns(plan) {
    const lister = typeof listRuns === 'function' ? listRuns : orchestrator.list
    if (typeof lister !== 'function') return []
    let runs
    try {
      runs = await lister()
    } catch (error) {
      warn(`cannot list runs while checking schedule ${plan.id}: ${error?.message ?? error}`)
      return []
    }
    return (Array.isArray(runs) ? runs : [])
      .filter(run => run && run.origin?.kind === 'scheduled' && run.origin.scheduleId === plan.id)
      .filter(run => ACTIVE_STATUSES.has(run.status))
      .sort((a, b) => String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')))
  }

  /**
   * The active run this plan owns, whichever path started it.
   *
   * `plan.activeRunId` only remembers runs the scheduler started. A failed run
   * that a person resumed with `superagent_resume` becomes active again without
   * the scheduler writing anything, so the plan must look at the runs
   * themselves before it decides it is idle and starts a catch-up beside it.
   */
  async function activeRunFor(plan) {
    const tracked = plan.activeRunId ? await readRun(plan.activeRunId) : null
    if (tracked && ACTIVE_STATUSES.has(tracked.status)) return tracked
    const active = await scheduledActiveRuns(plan)
    return active[0] ?? null
  }

  /**
   * Point the plan at the run that is really active.
   *
   * Two runs of one plan at once is the defect this record exists to prevent:
   * the older run wins, nothing new starts, and history says the plan was
   * pointed at a run it had not recorded itself.
   */
  function adoptActiveRun(plan, run) {
    if (!run?.id || plan.activeRunId === run.id) return
    plan.activeRunId = run.id
    plan.lastRunId = run.id
    plan.lastStatus = run.status ?? plan.lastStatus
    record(plan, 'active-run-recovered',
      `run ${run.id} was active without the plan recording it; it is now the run this plan tracks`)
  }

  /** A due window with a run already active: advance the grid, count it, start nothing. */
  function skipDueWindow(plan, runId, at) {
    plan.nextRunAt = new Date(nextTimeFor(plan, at)).toISOString()
    plan.lastOutcome = 'skipped'
    plan.lastReason = 'skipped: previous run still active'
    plan.lastAttemptAt = new Date(now()).toISOString()
    plan.skippedRuns = (Number(plan.skippedRuns) || 0) + 1
    record(plan, 'skipped', `${plan.lastReason} (${runId})`)
    return { event: 'skipped', reason: plan.lastReason, runId }
  }

  function messageFor(plan, event, detail, run) {
    const head = `[superagent] schedule "${plan.name}" (${plan.id}): ${event}`
    const lines = [detail ? `${head} — ${detail}` : head]
    if (run?.id) lines.push(`Run: ${run.id}.`)
    if (!plan.enabled) {
      lines.push(`The plan is paused${plan.pausedReason ? ` (${plan.pausedReason})` : ''}; resume it with superagent_schedule action="resume".`)
    } else if (plan.nextRunAt) {
      lines.push(`Next run: ${plan.nextRunAt}.`)
    }
    lines.push('Call superagent_schedule action="list" for the plan and superagent_status for the run report.')
    return lines.join(' ')
  }

  async function safeNotify(plan, event, detail, run) {
    try {
      await notify({ event, plan: clone(plan), run: run ? clone(run) : null, message: messageFor(plan, event, detail, run) })
    } catch (error) {
      warn(`cannot deliver the "${event}" notification for schedule ${plan.id}: ${error?.message ?? error}`)
    }
  }

  /**
   * Turn a finished run into the plan's outcome, and decide whether the user
   * hears about it. Notifications are the exception: an achieved goal, a first
   * failure, a budget stop, an open decision, and the pause after repeated
   * failures. The failure in between is recorded in history and stays silent.
   */
  async function applyOutcome(plan, run) {
    plan.activeRunId = null
    if (!run) {
      plan.lastStatus = 'missing'
      plan.lastOutcome = 'failed'
      plan.lastReason = 'the run record disappeared from the state directory'
      await recordFailure(plan, plan.lastReason, null)
      return
    }
    plan.lastStatus = run.status
    const usage = run.usage ?? null
    if (usage) {
      plan.totalTokens += Number(usage.totalTokens) || 0
      plan.totalModelCalls += Number(usage.modelCalls) || 0
    }
    const open = (run.attention?.items ?? []).find(item => !item.answer) ?? null
    const budgetish = run.goalMode?.stop?.reason === 'budget'
      || (Boolean(run.budgetStop?.detail) && run.status !== 'completed')
      || /budget/i.test(String(run.error ?? ''))
      || /budget/i.test(String(run.goalMode?.stop?.detail ?? ''))
    let outcome
    if (open) outcome = 'needs-decision'
    else if (budgetish) outcome = 'budget'
    else if (run.status === 'completed') outcome = 'achieved'
    else if (run.status === 'cancelled') outcome = 'cancelled'
    else outcome = 'failed'

    if (outcome === 'achieved') {
      plan.consecutiveFailures = 0
      plan.lastOutcome = 'achieved'
      plan.lastReason = 'the run completed'
      record(plan, 'achieved', plan.lastReason)
      await safeNotify(plan, 'achieved', 'the run completed', run)
      return outcome
    }
    if (outcome === 'budget') {
      plan.enabled = false
      plan.pausedReason = `budget reached: ${oneLine(run.budgetStop?.detail ?? run.error ?? run.goalMode?.stop?.detail ?? 'the run hit its budget', 200)}`
      plan.lastOutcome = 'budget'
      plan.lastReason = plan.pausedReason
      record(plan, 'budget', plan.pausedReason)
      await safeNotify(plan, 'budget', plan.pausedReason, run)
      return outcome
    }
    if (outcome === 'needs-decision') {
      plan.enabled = false
      plan.pausedReason = `needs a decision: ${oneLine(open.question, 200)}`
      plan.lastOutcome = 'needs-decision'
      plan.lastReason = plan.pausedReason
      record(plan, 'needs-decision', plan.pausedReason)
      await safeNotify(plan, 'needs-decision', plan.pausedReason, run)
      return outcome
    }
    if (outcome === 'cancelled') {
      plan.lastOutcome = 'cancelled'
      plan.lastReason = 'the run was cancelled; a cancelled run is not announced'
      record(plan, 'cancelled', plan.lastReason)
      return outcome
    }
    const reason = oneLine(run.error ?? run.goalMode?.stop?.detail ?? `the run ended as ${run.status}`, 300)
    await recordFailure(plan, reason, run)
    return outcome
  }

  /**
   * A failure increments the streak. Only the first failure of a streak is
   * announced; the pause at the limit is announced once. That is the backoff:
   * a plan failing every half hour cannot wake the session every half hour.
   */
  async function recordFailure(plan, reason, run) {
    plan.consecutiveFailures = (Number(plan.consecutiveFailures) || 0) + 1
    plan.lastOutcome = 'failed'
    plan.lastReason = reason
    record(plan, 'failed', reason)
    if (plan.consecutiveFailures === 1) {
      await safeNotify(plan, 'failed', reason, run)
    }
    const limit = Math.max(1, Number(maxConsecutiveFailures) || DEFAULT_MAX_CONSECUTIVE_FAILURES)
    if (plan.consecutiveFailures >= limit) {
      plan.enabled = false
      plan.pausedReason = `paused after ${plan.consecutiveFailures} consecutive failure(s): ${reason}`
      record(plan, 'paused', plan.pausedReason)
      await safeNotify(plan, 'paused', plan.pausedReason, run)
    }
  }

  /** Per-run limits: the run's own budget stop and the plan's ceiling. */
  function startArgsFor(plan, parent, ownerSessionId, scheduledAt) {
    const goalBudget = {}
    const calls = plan.budget.maxModelCalls ?? plan.goalMode?.budget?.maxModelCalls ?? null
    const tokens = plan.budget.maxTokens ?? plan.goalMode?.budget?.maxTokens ?? null
    if (calls !== null) goalBudget.maxModelCalls = calls
    if (tokens !== null) goalBudget.maxTokens = tokens
    return {
      goal: plan.goal,
      scheduledAt,
      parentSessionId: ownerSessionId,
      parent,
      mode: plan.mode,
      allowDuplicate: true,
      queue: false,
      goalMode: plan.goalMode ? { ...plan.goalMode, budget: Object.keys(goalBudget).length ? goalBudget : null } : null,
      overrides: {
        maxModelCalls: plan.budget.maxModelCalls ?? undefined,
        maxTokens: plan.budget.maxTokens ?? undefined,
      },
      origin: { kind: 'scheduled', scheduleId: plan.id, scheduleName: plan.name },
      reserveSlot: plan.concurrency.humanPriority !== false && humanPriority,
      muted: true,
    }
  }

  /**
   * The agent a run for this plan should be owned by.
   *
   * A plan outlives the host process that created it, so the session is asked
   * for again on every window: a live agent is used as is, a persisted one is
   * resumed, and (when the host allows it) a fresh session is created. When the
   * id changes, the plan adopts the new one so later windows and notifications
   * do not look at a dead session.
   *
   * @param {object} plan - plan whose window is firing.
   * @returns {Promise<{agent: object | null, reason: string | null}>}
   */
  async function ownerFor(plan) {
    if (plan.execution?.kind === 'router') {
      // Router dispatch owns its runtime lifecycle; it needs no resident agent.
      return { agent: { id: plan.ownerSessionId || `scheduler:${plan.id}` }, reason: null }
    }
    let resolved = null
    let failure = null
    try {
      resolved = await resolveOwner(plan)
    } catch (error) {
      failure = oneLine(error?.message ?? error, 300)
    }
    const agent = resolved?.agent ?? resolved
    if (agent && typeof agent === 'object' && agent.id) {
      const sessionId = typeof resolved?.sessionId === 'string' && resolved.sessionId
        ? resolved.sessionId
        : plan.ownerSessionId
      if (sessionId !== plan.ownerSessionId) {
        record(plan, 'owner-recovered', `the plan now runs as session ${sessionId}`)
        plan.ownerSessionId = sessionId
      }
      if (plan.ownerBlocked) {
        plan.ownerBlocked = false
        record(plan, 'owner-restored', `session ${sessionId} is usable again`)
      }
      return { agent, reason: null }
    }
    return { agent: null, reason: failure ?? `the owning session ${plan.ownerSessionId} is not live` }
  }

  /** Start one run for `dueAt`; returns `{ run }` or a skip/defer record. */
  async function startPlan(plan, dueAt, { catchUp = false, missedCount = 0, at = dueAt } = {}) {
    // Checked again here, not only in the tick: a run can become active between
    // the plan's last look and this start (a resume of an old failed run, a
    // manual run-now, another process). The runs themselves are the shared
    // record, so this sees every path that revived one.
    const active = await activeRunFor(plan)
    if (active) {
      adoptActiveRun(plan, active)
      return skipDueWindow(plan, active.id, at)
    }
    const owner = await ownerFor(plan)
    if (!owner.agent) {
      const reason = `${owner.reason}, so the scheduled run has no agent to own its children`
      plan.nextRunAt = new Date(nextTimeFor(plan, dueAt)).toISOString()
      plan.lastOutcome = 'failed'
      plan.lastReason = reason
      // A host without a way to restore a session is known at create time. It
      // must not look like a run failing on its own terms, and it must not
      // silently pause: the window is recorded as blocked and announced once.
      if (plan.requiresLiveSession || plan.ownerRecovery === 'none') {
        plan.lastOutcome = 'blocked'
        if (!plan.ownerBlocked) {
          plan.ownerBlocked = true
          record(plan, 'blocked', `${reason}; this host requires a resident session for scheduled runs`)
          await safeNotify(plan, 'blocked', `${reason}; keep that session open or run the plan from a resident host`, null)
        }
        return { event: 'blocked', reason }
      }
      await recordFailure(plan, reason, null)
      return { event: 'failed', reason }
    }
    try {
      const scheduledAt = new Date(dueAt).toISOString()
      const run = await execute(startArgsFor(plan, owner.agent, plan.ownerSessionId, scheduledAt), {
        plan: clone(plan),
        dueAt: scheduledAt,
        catchUp,
        missedCount,
      })
      plan.nextRunAt = new Date(nextTimeFor(plan, dueAt)).toISOString()
      plan.lastRunAt = new Date(dueAt).toISOString()
      plan.lastAttemptAt = new Date(now()).toISOString()
      plan.lastRunId = run.id
      plan.lastStatus = run.status
      plan.activeRunId = run.id
      plan.totalRuns += 1
      if (catchUp) {
        plan.catchUpRuns += 1
        record(plan, 'started', `catch-up run ${run.id} for the ${new Date(dueAt).toISOString()} window, `
          + `after ${missedCount} missed window(s)`)
      } else {
        record(plan, 'started', `run ${run.id} for the ${new Date(dueAt).toISOString()} window`)
      }
      return { event: 'started', run }
    } catch (error) {
      if (error?.code === 'schedule-busy') {
        // The orchestrator refuses a second scheduled run inside its own start
        // gate, which is the lock a resume also takes. That is the race this
        // path cannot see from here, so the window is skipped, not retried.
        const run = error.runId ? await readRun(error.runId) : null
        if (run) adoptActiveRun(plan, run)
        return skipDueWindow(plan, run?.id ?? error.runId ?? null, at)
      }
      if (error?.code === 'scheduled-deferred') {
        // The due window is not consumed: the next tick tries again once the
        // manual run that holds the reserved slot has finished.
        plan.lastOutcome = 'deferred'
        plan.lastReason = oneLine(error.message, 300)
        if (plan.lastDeferAt !== plan.nextRunAt) {
          plan.lastDeferAt = plan.nextRunAt
          record(plan, 'deferred', plan.lastReason)
        }
        return { event: 'deferred', reason: plan.lastReason }
      }
      plan.nextRunAt = new Date(nextTimeFor(plan, dueAt)).toISOString()
      const reason = oneLine(error?.message ?? error, 300)
      plan.lastOutcome = 'failed'
      plan.lastReason = reason
      await recordFailure(plan, reason, null)
      return { event: 'failed', reason }
    }
  }

  /**
   * How many windows were missed and which one is the newest.
   *
   * A long downtime can cover thousands of windows. Only the newest is a
   * candidate to run; the rest are counted and recorded as missed. The loop is
   * bounded so an expression that matches every minute cannot make one tick
   * spend minutes computing history.
   */
  function dueWindows(plan, firstDue, at) {
    let latest = firstDue
    let missed = 0
    for (let step = 0; step < MAX_CATCHUP_STEPS; step++) {
      let next
      try {
        next = nextTimeFor(plan, latest)
      } catch {
        break
      }
      if (!Number.isFinite(next) || next > at) break
      latest = next
      missed += 1
    }
    if (missed >= MAX_CATCHUP_STEPS) return { latestDue: at, missed, capped: true }
    return { latestDue: latest, missed, capped: false }
  }

  function recordMissed(plan, missed, latestDue, capped) {
    if (missed <= 0) return
    plan.missedRuns += missed
    const latestIso = new Date(latestDue).toISOString()
    const reason = capped
      ? `host was not running for at least ${missed} window(s); miss policy "${plan.schedule.missPolicy}" runs only the newest, now`
      : `host was not running for ${missed} window(s); miss policy "${plan.schedule.missPolicy}" kept only the ${latestIso} window`
    plan.misses.push({ at: new Date(now()).toISOString(), count: missed, latestDue: latestIso, policy: plan.schedule.missPolicy, reason })
    plan.misses = plan.misses.slice(-MISS_LIMIT)
    record(plan, 'missed', reason)
  }

  async function tickPlan(plan, at) {
    if (!plan.enabled) return null
    let active = plan.activeRunId ? await readRun(plan.activeRunId) : null
    if (plan.activeRunId && (!active || !ACTIVE_STATUSES.has(active.status))) {
      // The run the plan tracks is finished (or its record is gone): record the
      // outcome before deciding anything about the next window.
      const outcome = await applyOutcome(plan, active)
      // A failure limit, a budget stop, or an open decision pauses the plan.
      // Applying the outcome must not then start another window in the same tick.
      if (!plan.enabled) return { event: outcome ?? 'paused', reason: plan.lastReason }
      active = null
    }
    if (active) {
      const due = Date.parse(plan.nextRunAt ?? '')
      if (!Number.isFinite(due) || due > at) return null
      const { latestDue, missed, capped } = dueWindows(plan, due, at)
      // A run that was active across several windows consumed them the same way
      // downtime does. They are counted, so `skipped` (this window) plus
      // `missed` (the later ones) adds up to the windows that did not run.
      if (missed > 0 && plan.schedule.missPolicy !== 'none') recordMissed(plan, missed, latestDue, capped)
      // Requirement: no second run while the previous one is still working.
      return skipDueWindow(plan, active.id, latestDue)
    }
    const blocked = budgetBlock(plan)
    if (blocked) {
      plan.enabled = false
      plan.pausedReason = `budget reached: ${blocked}`
      plan.lastOutcome = 'budget'
      plan.lastReason = plan.pausedReason
      record(plan, 'budget', plan.pausedReason)
      await safeNotify(plan, 'budget', plan.pausedReason, null)
      return { event: 'budget', reason: plan.pausedReason }
    }
    let due = Date.parse(plan.nextRunAt ?? '')
    if (!Number.isFinite(due)) {
      plan.nextRunAt = new Date(nextTimeFor(plan, at)).toISOString()
      return null
    }
    if (due > at) return null
    const { latestDue, missed, capped } = dueWindows(plan, due, at)
    if (plan.schedule.missPolicy === 'none') {
      // "none" also skips the window that is due right now, so the count that
      // goes into the report is the discarded history plus this one.
      recordMissed(plan, missed + 1, latestDue, capped)
      // Stay on the plan's own grid: the next window after the newest missed
      // one, not "one interval from the moment the host happened to notice".
      plan.nextRunAt = new Date(nextTimeFor(plan, latestDue)).toISOString()
      return { event: 'missed', missed: missed + 1, reason: plan.misses.at(-1)?.reason ?? null }
    }
    if (missed > 0) recordMissed(plan, missed, latestDue, capped)
    // The newest missed window is executed now, not just counted: that is what
    // "latest" means. It is recorded as a catch-up so the run total and the
    // missed total can be read against each other. `startPlan` re-checks the
    // active run first: a run the plan did not start (a resume) makes this
    // window a skip instead of a second active run.
    return startPlan(plan, latestDue, { catchUp: missed > 0, missedCount: missed })
  }

  /**
   * Evaluate every plan at one instant. Public because tests and an embedding
   * host use it instead of waiting for the timer.
   *
   * @param {number} [at] - epoch milliseconds; defaults to the injected clock.
   * @returns {Promise<object[]>} one record per plan that acted.
   */
  async function tick(at = now()) {
    if (ticking) return []
    ticking = true
    try {
      return await transaction(async () => {
        await load({ refresh: true })
        const outcomes = []
        for (const plan of plans.values()) {
          if (!plan.enabled) continue
          const result = await tickPlan(plan, at)
          if (result) outcomes.push({ id: plan.id, ...result })
        }
        // An install with no plan must stay indistinguishable from one without
        // this feature, so an empty tick writes nothing.
        if (plans.size > 0) await persist()
        ensureTimer()
        return outcomes
      })
    } finally {
      ticking = false
    }
  }

  return {
    stateFile,

    /** Load plans, reconcile runs finished while the host was down, arm the timer. */
    async init() {
      const summary = await transaction(async () => {
        await load({ refresh: true })
        for (const plan of plans.values()) {
          if (plan.activeRunId) {
            const run = await readRun(plan.activeRunId)
            if (run && TERMINAL_STATUSES.has(run.status)) await applyOutcome(plan, run)
          }
          // A run resumed while the host was down is not in `activeRunId`. It is
          // adopted before the first tick, so the plan cannot mistake itself for
          // idle and start a catch-up beside it.
          const active = await activeRunFor(plan)
          if (active) adoptActiveRun(plan, active)
        }
        ensureTimer()
        return { plans: plans.size, running: Boolean(timer) }
      })
      // A window that came due while the host was down is handled now, not up
      // to a whole tick later. `tick` serializes itself, so it runs after the
      // block above rather than inside it.
      if (summary.plans > 0) await tick()
      return summary
    },

    /** True when a timer is armed; false on an empty plan list (the default). */
    isRunning() {
      return Boolean(timer)
    },

    async create(input) {
      return transaction(async () => {
        await load({ refresh: true })
        const plan = normalizeScheduleInput(input, { now })
        plans.set(plan.id, plan)
        await persist()
        ensureTimer()
        return clone(plan)
      })
    },

    async list() {
      return transaction(async () => [...plans.values()]
        .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
        .map(clone))
    },

    async pause(id, reason = 'paused by request') {
      return transaction(async () => {
        await load({ refresh: true })
        const plan = requirePlan(id)
        plan.enabled = false
        plan.pausedReason = reason
        plan.lastOutcome = 'paused'
        plan.lastReason = reason
        record(plan, 'paused', reason)
        await persist()
        ensureTimer()
        return clone(plan)
      })
    },

    async resume(id) {
      return transaction(async () => {
        await load({ refresh: true })
        const plan = requirePlan(id)
        plan.enabled = true
        plan.pausedReason = null
        plan.consecutiveFailures = 0
        plan.lastOutcome = null
        plan.lastReason = null
        // A resume must not replay the windows that passed while it was paused.
        plan.nextRunAt = new Date(nextTimeFor(plan, now())).toISOString()
        record(plan, 'resumed', `next run ${plan.nextRunAt}`)
        await persist()
        ensureTimer()
        return clone(plan)
      })
    },

    async remove(id) {
      return transaction(async () => {
        await load({ refresh: true })
        const plan = requirePlan(id)
        plans.delete(plan.id)
        record(plan, 'deleted', 'the plan was removed; the runs it already started keep their records')
        await persist()
        ensureTimer()
        return { id: plan.id, name: plan.name }
      })
    },

    /** Start one run now, without changing the plan's next window. */
    async runNow(id) {
      return transaction(async () => {
        await load({ refresh: true })
        const plan = requirePlan(id)
        const active = await activeRunFor(plan)
        if (active) {
          throw new Error(`schedule "${plan.id}" skipped: previous run still active (${active.id})`)
        }
        if (plan.activeRunId) await applyOutcome(plan, await readRun(plan.activeRunId))
        const blocked = budgetBlock(plan)
        if (blocked) throw new Error(`schedule "${plan.id}" cannot start: budget reached: ${blocked}`)
        const owner = await ownerFor(plan)
        if (!owner.agent) {
          const suffix = plan.requiresLiveSession || plan.ownerRecovery === 'none'
            ? '; this host has no way to restore a session, so the plan needs a resident session'
            : ''
          throw new Error(`schedule "${plan.id}" cannot start: ${owner.reason}${suffix}`)
        }
        const scheduledAt = new Date(now()).toISOString()
        const run = await execute(startArgsFor(plan, owner.agent, plan.ownerSessionId, scheduledAt), {
          plan: clone(plan),
          dueAt: scheduledAt,
          catchUp: false,
          missedCount: 0,
        })
        plan.lastRunId = run.id
        plan.lastStatus = run.status
        plan.activeRunId = run.id
        plan.lastAttemptAt = new Date(now()).toISOString()
        plan.totalRuns += 1
        record(plan, 'started-now', `run ${run.id}; the next planned window is ${plan.nextRunAt}`)
        await persist()
        return { plan: clone(plan), run }
      })
    },

    tick,

    /** Disarm the timer; used by tests and by a host that unmounts the plugin. */
    stop() {
      if (timer) {
        clearIntervalFn(timer)
        timer = null
      }
    },
  }
}

/** One plan in the form `superagent_schedule action="list"` uses. */
export function formatScheduleList(plans) {
  if (!Array.isArray(plans) || plans.length === 0) {
    return 'no scheduled runs; the scheduler is idle and nothing runs unless a plan is created with action="create"'
  }
  const lines = [`${plans.length} scheduled run(s):`]
  for (const plan of plans) {
    const when = plan.schedule.cron
      ? `cron ${plan.schedule.cron} (${plan.schedule.timeZone})`
      : `every ${plan.schedule.everyMinutes} minute(s) (${plan.schedule.timeZone})`
    const state = plan.enabled ? 'enabled' : `paused: ${plan.pausedReason ?? 'no reason recorded'}`
    lines.push(
      `- ${plan.id}  ${plan.name} — ${state}`,
      `  when: ${when}; miss policy ${plan.schedule.missPolicy}; next ${plan.nextRunAt ?? 'not computed'}`,
      `  engine: plugin-local timer (fallback: ${plan.fallbackReason ?? 'plan predates host-schedule handoff'}) — `
        + "runs only while this host process is alive and is not listed in the host's scheduled tasks; "
        + 'migrate with action="migrate"',
      `  last: ${plan.lastStatus ?? 'never'}; failures in a row ${plan.consecutiveFailures}; `
        + `runs ${plan.totalRuns} (${plan.catchUpRuns ?? 0} catch-up); missed ${plan.missedRuns}; `
        + `skipped ${plan.skippedRuns ?? 0}`,
      ...(plan.requiresLiveSession
        ? ['  warning: this host cannot restore a session after a restart; the plan needs a resident session']
        : []),
    )
  }
  return lines.join('\n')
}

/** One plan in full, used by create/resume replies and by tests. */
export function formatSchedule(plan) {
  const when = plan.schedule.cron
    ? `cron "${plan.schedule.cron}" in ${plan.schedule.timeZone}`
    : `every ${plan.schedule.everyMinutes} minute(s) in ${plan.schedule.timeZone}`
  const budget = plan.budget ?? {}
  const budgetLines = [
    budget.maxModelCalls ? `model calls per run ${budget.maxModelCalls}` : null,
    budget.maxTokens ? `tokens per run ${budget.maxTokens}` : null,
    budget.maxTotalModelCalls ? `model calls total ${budget.maxTotalModelCalls}` : null,
    budget.maxTotalTokens ? `tokens total ${budget.maxTotalTokens}` : null,
    budget.maxTotalRuns ? `runs total ${budget.maxTotalRuns}` : null,
  ].filter(Boolean)
  const lines = [
    `schedule ${plan.id} — ${plan.name}`,
    `goal: ${oneLine(plan.goal, 300)}${plan.goal.length > 300 ? '…' : ''}`,
    `when: ${when}; miss policy ${plan.schedule.missPolicy}`,
    `engine: plugin-local timer (fallback: ${plan.fallbackReason ?? 'plan predates host-schedule handoff'})`,
    `next: ${plan.nextRunAt ?? 'not computed'}; last: ${plan.lastStatus ?? 'never'}`,
    `owner: session ${plan.ownerSessionId}; mode ${plan.mode}${plan.goalMode ? '; goal mode on' : ''}`
      + `${plan.ownerRecovery ? `; restart recovery ${plan.ownerRecovery}` : ''}`
      + `${plan.requiresLiveSession ? ' (needs a resident session)' : ''}`,
    `budget: ${budgetLines.length > 0 ? budgetLines.join(', ') : 'none beyond the operator caps'}`,
    `human priority: ${plan.concurrency.humanPriority !== false ? 'on (one slot stays free for manual runs)' : 'off'}`,
    `failures in a row: ${plan.consecutiveFailures}; total runs: ${plan.totalRuns} `
      + `(${plan.catchUpRuns ?? 0} catch-up); missed windows: ${plan.missedRuns}; skipped: ${plan.skippedRuns ?? 0}`,
  ]
  if (!plan.enabled) lines.push(`paused: ${plan.pausedReason ?? 'no reason recorded'}`)
  if (plan.history.length > 0) {
    lines.push('recent:')
    for (const entry of plan.history.slice(-5)) {
      lines.push(`- ${entry.at} ${entry.event}${entry.reason ? `: ${entry.reason}` : ''}`)
    }
  }
  return lines.join('\n')
}

/**
 * Map a 5-field cron expression to the RRULE subset the Host Schedule tool
 * accepts, or null when the conversion would not be lossless.
 *
 * The host tool refuses BY parts on MINUTELY and HOURLY and keeps day-of-month
 * and month work behind MONTHLY/YEARLY, so only the plain shapes below are
 * converted. Everything else stays on the plugin-local timer on purpose.
 *
 * @param {string} expression - normalized 5-field cron.
 * @returns {string | null} RRULE body, or null when there is no exact mapping.
 */
export function rruleFromCron(expression) {
  const fields = String(expression ?? '').trim().split(/\s+/)
  if (fields.length !== 5) return null
  const [minute, hour, dom, month, dow] = fields
  if (dom !== '*' || month !== '*') return null
  if (minute === '*' && hour === '*' && dow === '*') return 'FREQ=MINUTELY;INTERVAL=1'
  const step = /^\*\/(\d{1,2})$/.exec(minute)
  if (step && hour === '*' && dow === '*') {
    const every = Number(step[1])
    return every >= 1 && every <= 59 ? `FREQ=MINUTELY;INTERVAL=${every}` : null
  }
  const minuteValue = /^\d{1,2}$/.test(minute) ? Number(minute) : null
  if (minuteValue === null || minuteValue > 59) return null
  if (dow === '*') {
    const hourValue = /^\d{1,2}$/.test(hour) ? Number(hour) : null
    if (hourValue === null || hourValue > 23) return null
    return `FREQ=DAILY;BYHOUR=${hourValue};BYMINUTE=${minuteValue}`
  }
  const hourValue = /^\d{1,2}$/.test(hour) ? Number(hour) : null
  if (hourValue === null || hourValue > 23) return null
  const byDay = weekdaysToByDay(dow)
  if (!byDay) return null
  return `FREQ=WEEKLY;BYDAY=${byDay};BYHOUR=${hourValue};BYMINUTE=${minuteValue}`
}

const WEEKDAY_NAMES = { SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6 }
const WEEKDAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']

function weekdayNumber(token) {
  const text = String(token).trim().toUpperCase()
  if (Object.hasOwn(WEEKDAY_NAMES, text)) return WEEKDAY_NAMES[text]
  if (!/^\d$/.test(text)) return null
  return Number(text) === 7 ? 0 : Number(text)
}

function weekdaysToByDay(field) {
  const days = []
  for (const token of String(field).split(',')) {
    const range = token.split('-')
    if (range.length === 2) {
      const from = weekdayNumber(range[0])
      const to = weekdayNumber(range[1])
      if (from === null || to === null || from > to) return null
      for (let day = from; day <= to; day++) days.push(WEEKDAY_CODES[day])
      continue
    }
    if (range.length !== 1) return null
    const one = weekdayNumber(token)
    if (one === null) return null
    days.push(WEEKDAY_CODES[one])
  }
  const unique = [...new Set(days)]
  return unique.length > 0 ? unique.join(',') : null
}

/** RRULE body for a fixed interval plan. */
export function rruleForInterval(everyMinutes) {
  return `FREQ=MINUTELY;INTERVAL=${Number(everyMinutes)}`
}

/**
 * Prefix an RRULE body with the DTSTART line the Host Schedule tool requires.
 *
 * @param {string} rule - RRULE body such as `FREQ=DAILY;BYHOUR=9;BYMINUTE=0`.
 * @param {string} timeZone - IANA zone the rule is written in.
 * @param {number} [nowMs] - current epoch milliseconds.
 * @returns {string} two-line rrule document.
 */
export function rruleWithStart(rule, timeZone, nowMs = Date.now()) {
  const at = zonedParts(nowMs, timeZone)
  const pad = value => String(value).padStart(2, '0')
  const stamp = `${at.year}${pad(at.month)}${pad(at.day)}T${pad(at.hour)}${pad(at.minute)}${pad(at.second)}`
  return `DTSTART;TZID=${timeZone}:${stamp}\nRRULE:${rule}`
}
