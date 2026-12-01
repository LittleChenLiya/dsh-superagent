import assert from 'node:assert/strict'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { acquireFileLock } from '../lib/lock.js'
import { createLongGoalManager, formatStatus, parsePhasePlan, shouldPreparePhaseSessions } from '../lib/long-goal.js'

function fakeOrchestrator() {
  let seq = 0
  const runs = new Map()
  const calls = { start: [], resume: [], cancel: [], answer: [] }
  const api = {
    runs,
    calls,
    async start(args) {
      if (args.origin?.dispatchId) {
        const existing = [...runs.values()].find(run => run.origin?.dispatchId === args.origin.dispatchId)
        if (existing) {
          calls.start.push(args)
          return { ...existing, deduped: true }
        }
      }
      const run = {
        id: `r-${++seq}`,
        goal: args.goal,
        status: 'running',
        parentSessionId: args.parentSessionId,
        mode: args.mode,
        origin: args.origin ?? null,
        goalMode: args.goalMode
          ? { ...args.goalMode, rounds: [], achieved: false, stop: null }
          : null,
        attention: { items: [] },
        usage: { modelCalls: 1, totalTokens: 100 },
        report: '',
        error: null,
        budgetStop: null,
      }
      runs.set(run.id, run)
      calls.start.push(args)
      return run
    },
    async status(runId) {
      const run = runs.get(runId)
      if (!run) throw new Error(`unknown run ${runId}`)
      return run
    },
    async resume(runId) {
      const run = runs.get(runId)
      if (!run) throw new Error(`unknown run ${runId}`)
      if (run.ownerLost) throw new Error('session is not open in this host process')
      run.status = 'running'
      calls.resume.push(runId)
      return run
    },
    async cancel(runId) {
      const run = runs.get(runId)
      if (run) run.status = 'cancelled'
      calls.cancel.push(runId)
      return run
    },
    async answer(runId, attentionId, text) {
      const run = runs.get(runId)
      const item = run?.attention?.items?.find(entry => entry.id === attentionId)
      if (!item) throw new Error(`unknown attention ${attentionId}`)
      item.answer = text
      run.status = 'running'
      calls.answer.push({ runId, attentionId, text })
      return run
    },
  }
  api.complete = (run, report = 'done') => {
    run.status = 'completed'
    run.report = report
    if (run.goalMode) {
      run.goalMode.achieved = true
      run.goalMode.rounds.push({ round: 1, changed: true, failed: [] })
    }
    return run
  }
  api.fail = (run, { error = 'goal mode stopped after 3 round(s)', stop = 'rounds', failed = [], changed = true } = {}) => {
    run.status = 'failed'
    run.error = error
    if (run.goalMode) {
      run.goalMode.achieved = false
      run.goalMode.stop = { reason: stop, detail: error }
      run.goalMode.rounds.push({ round: 1, changed, failed })
    }
    return run
  }
  return api
}

const agent = { id: 'session-1' }

async function tempRoot(label) {
  return fsp.mkdtemp(path.join(os.tmpdir(), `dsh-long-goal-${label}-`))
}

function phase(id, extra = {}) {
  return {
    id,
    title: `Title ${id}`,
    objective: `Objective ${id}`,
    acceptance: [`${id} is done`],
    ...extra,
  }
}

async function manager(root, orchestrator, overrides = {}) {
  return createLongGoalManager({
    root,
    orchestrator,
    resolveOwner: async () => agent,
    notify: async () => ({ delivered: true }),
    autoTick: false,
    now: overrides.now ?? (() => Date.now()),
    ...overrides,
  })
}

async function linkedQuestionFixture(label) {
  const root = await tempRoot(label)
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  const goal = await goals.create({
    goal: 'two sessions share one decision', parentSessionId: agent.id,
    maxParallelPhases: 2, phases: [phase('p1'), phase('p2', { dependsOn: ['p1'] })],
  })
  await goals.tick()
  let state = await goals.status(goal.id)
  const firstRun = orchestrator.runs.get(state.goal.phases[0].currentRunId)
  const secondRun = await orchestrator.start({
    goal: 'linked summary session', parentSessionId: agent.id, parent: agent, mode: 'planned',
    goalMode: { acceptance: ['summary ready'], maxRounds: 3 },
  })
  state.goal.phases[1].status = 'running'
  state.goal.phases[1].attempts = 1
  state.goal.phases[1].runIds = [secondRun.id]
  state.goal.phases[1].currentRunId = secondRun.id
  await goals.store.write(state.goal)
  for (const run of [firstRun, secondRun]) {
    run.attention.items.push({ id: 'q1', source: 'worker', question: 'Which launch date?', key: 'launch-date' })
    run.status = 'completed'
    run.goalMode.achieved = false
  }
  await goals.tick()
  await goals.tick()
  state = await goals.status(goal.id)
  assert.equal(state.goal.decisions.length, 1, 'one explicit decision key must open only one card across phases')
  assert.ok(state.goal.decisions[0].linked?.some(link => link.phaseId === 'p2'), 'the reused card must stay linked to the second phase')
  return { root, orchestrator, goals, goal, firstRun, secondRun, decision: state.goal.decisions[0] }
}

test('mount recovery shares the goal lock and preserves a parallel answer', async () => {
  const root = await tempRoot('mount-lock')
  const orchestrator = fakeOrchestrator()
  const first = await manager(root, orchestrator)
  const input = { goal: 'recover safely', parentSessionId: agent.id, routerRequestId: 'router-recover-1',
    phases: [phase('p1')] }
  const created = await first.create(input)
  const goalFile = path.join(root, 'goals', `${created.id}.json`)
  const withDecision = JSON.parse(await fsp.readFile(goalFile, 'utf8'))
  withDecision.decisions.push({ id: 'd1', kind: 'human', key: null, phaseId: 'p1', question: 'Continue?',
    options: ['continue', 'stop'], answer: null })
  await fsp.writeFile(goalFile, JSON.stringify(withDecision))
  await first.answer(created.id, 'd1', 'continue')
  const answered = await first.get(created.id)
  assert.equal(answered.decisions[0].answer, 'continue')
  first.close()

  const lockFile = path.join(root, 'goals', `${created.id}.lock`)
  const release = await acquireFileLock(lockFile)
  const second = await manager(root, orchestrator)
  let settled = false
  const recovery = second.create(input).then(value => { settled = true; return value })
  try {
    await new Promise(resolve => setTimeout(resolve, 30))
    assert.equal(settled, false, 'recovery must wait for the same cross-process goal claim')
  } finally {
    await release()
  }
  const recovered = await recovery
  assert.equal(recovered.decisions[0].answer, 'continue', 'recovery must reload, not overwrite, the answered goal')
  second.close()
})

test('mount init waits for the goal lock before recovering an interrupted phase', async () => {
  const root = await tempRoot('mount-init-lock')
  const orchestrator = fakeOrchestrator()
  const first = await manager(root, orchestrator)
  const goal = await first.create({ goal: 'recover phase', parentSessionId: agent.id, phases: [phase('p1')] })
  await first.tick()
  const started = await first.status(goal.id)
  const runId = started.goal.phases[0].currentRunId
  orchestrator.runs.get(runId).status = 'interrupted'
  first.close()

  const release = await acquireFileLock(path.join(root, 'goals', `${goal.id}.lock`))
  const second = await manager(root, orchestrator)
  let settled = false
  const recovery = second.init().then(value => { settled = true; return value })
  try {
    await new Promise(resolve => setTimeout(resolve, 30))
    assert.equal(settled, false, 'init must not mutate a goal while another process owns its claim')
  } finally {
    await release()
  }
  await recovery
  const recovered = await second.status(goal.id)
  assert.equal(recovered.goal.phases[0].status, 'ready')
  assert.equal(recovered.goal.phases[0].resumeRunId, runId)
  second.close()
})

test('parses a fenced phase plan and rejects nonsense', () => {
  const ok = parsePhasePlan('```json\n{"phases":[{"id":"p1","objective":"x"}]}\n```')
  assert.equal(ok.phases.length, 1)
  assert.equal(ok.error, null)
  assert.equal(parsePhasePlan('I cannot help').phases, null)
  assert.match(parsePhasePlan('{"phases":[]}').error, /空/)
  assert.match(parsePhasePlan('{"phases":"nope"}').error, /没有 "phases" 数组/)
})

test('阶段规划与阶段执行提示词为中文，并保留用户原文和 JSON 字段名', async () => {
  const root = await tempRoot('chinese-prompts')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goalText = '请保留 LONG_GOAL_原文 Alpha Beta，并输出报告。'
    const created = await goals.create({ goal: goalText, parentSessionId: agent.id })
    await goals.tick()
    const decompose = orchestrator.calls.start.at(-1)
    assert.match(decompose.goal, /你是长期自主目标的阶段规划模型/)
    assert.match(decompose.goal, /请使用中文回复/)
    assert.ok(decompose.goal.includes(goalText))
    assert.match(decompose.goal, /"phases":\[\{"id":"p1"/)
    assert.doesNotMatch(decompose.goal, /You are the phase planner|Return ONLY|Phase objective|Previous reply/)

    const decomposeState = await goals.status(created.id)
    const decomposeRun = orchestrator.runs.get(decomposeState.goal.decomposeRunId)
    orchestrator.complete(decomposeRun, JSON.stringify({
      phases: [{ id: 'p1', title: '报告阶段', objective: '输出 REPORT_OBJECTIVE 原文', acceptance: ['报告存在'] }],
    }))
    await goals.tick()
    await goals.tick()
    const phasePrompt = orchestrator.calls.start.at(-1).goal
    assert.match(phasePrompt, /本次运行是第 1\/1 阶段：报告阶段/)
    assert.match(phasePrompt, /请使用中文回复/)
    assert.ok(phasePrompt.includes('输出 REPORT_OBJECTIVE 原文'))
    assert.doesNotMatch(phasePrompt, /Long-term goal:|This run is phase|Phase objective:|Work only on this phase/)
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('a console phase receives its objective without sibling deliverables', async () => {
  const root = await tempRoot('phase-scope')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    await goals.create({
      goal: 'Two reports: ALPHA_ONLY and BETA_ONLY', parentSessionId: agent.id, consoleOwned: true,
      phases: [phase('p1', { objective: 'Publish ALPHA_ONLY' }), phase('p2', { objective: 'Summarize BETA_ONLY' })],
    })
    await goals.tick()
    const [first, second] = orchestrator.calls.start.map(call => call.goal)
    assert.match(first, /ALPHA_ONLY/)
    assert.doesNotMatch(first, /BETA_ONLY/)
    assert.match(second, /BETA_ONLY/)
    assert.doesNotMatch(second, /ALPHA_ONLY/)
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('rejects an invalid phase graph before creating anything', async () => {
  const root = await tempRoot('invalid')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  await assert.rejects(
    () => goals.create({
      goal: 'g',
      parentSessionId: agent.id,
      phases: [phase('p1', { dependsOn: ['missing'] })],
    }),
    /unknown phase "missing"/,
  )
  await assert.rejects(
    () => goals.create({
      goal: 'g',
      parentSessionId: agent.id,
      phases: [phase('p1', { dependsOn: ['p2'] }), phase('p2', { dependsOn: ['p1'] })],
    }),
    /cycle/,
  )
  assert.deepEqual(await goals.list(), [])
})

test('runs phases in dependency order and completes the goal', async () => {
  const root = await tempRoot('order')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  const goal = await goals.create({
    goal: 'ship 1.0',
    parentSessionId: agent.id,
    phases: [phase('p1'), phase('p2', { dependsOn: ['p1'] })],
  })
  await goals.tick()
  let state = await goals.status(goal.id)
  assert.equal(state.goal.phases[0].status, 'running')
  assert.equal(state.goal.phases[1].status, 'pending')
  assert.equal(orchestrator.calls.start.length, 1)

  orchestrator.complete(orchestrator.runs.get(state.goal.phases[0].currentRunId), 'p1 report')
  await goals.tick()
  state = await goals.status(goal.id)
  assert.equal(state.goal.phases[0].status, 'completed')
  assert.equal(state.goal.phases[1].status, 'running')
  // The second phase prompt carries the first phase's result.
  assert.match(orchestrator.calls.start.at(-1).goal, /p1 report/)

  orchestrator.complete(orchestrator.runs.get(state.goal.phases[1].currentRunId), 'p2 report')
  await goals.tick()
  state = await goals.status(goal.id)
  assert.equal(state.goal.status, 'completed')
  assert.equal(state.goal.phases[1].status, 'completed')
})

test('starts independent phases in parallel under the cap', async () => {
  const root = await tempRoot('parallel')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  await goals.create({
    goal: 'parallel',
    parentSessionId: agent.id,
    maxParallelPhases: 2,
    phases: [phase('p1'), phase('p2'), phase('p3')],
  })
  await goals.tick()
  const started = orchestrator.calls.start.length
  assert.equal(started, 2)
  assert.deepEqual(
    [...orchestrator.runs.values()].map(run => run.goalMode !== null),
    [true, true],
  )
})

test('delivers instructions only to the named phase and retains them across a restart before dispatch', async t => {
  const root = await tempRoot('phase-instructions')
  t.after(() => fsp.rm(root, { recursive: true, force: true }))
  const orchestrator = fakeOrchestrator()
  const delivered = []
  orchestrator.followup = async (runId, text, parent, options) => delivered.push({ runId, text, context: options.context })
  const context = { resolveContext: async (goal, phaseId) => [{ value: `confirmed for ${phaseId}` }] }
  let goals = await manager(root, orchestrator, context)
  const goal = await goals.create({
    goal: 'release review', parentSessionId: agent.id, maxParallelPhases: 2,
    phases: [phase('checks'), phase('compat'), phase('summary', { dependsOn: ['checks', 'compat'] })],
  })
  await goals.tick()
  const [checks, compat] = (await goals.get(goal.id)).phases
  assert.ok(checks.currentRunId && compat.currentRunId)
  await goals.instruct(goal.id, 'compatibility only', 'instruct-compat', 'compat')
  await goals.instruct(goal.id, 'compatibility only', 'instruct-compat', 'compat')
  assert.equal(delivered.length, 1)
  assert.equal(delivered[0].runId, compat.currentRunId)
  assert.equal(delivered[0].text, 'compatibility only')
  assert.match(delivered[0].context, /confirmed for compat/)
  await assert.rejects(goals.instruct(goal.id, 'unknown', 'instruct-unknown', 'foreign'), /不存在/)
  const pending = await goals.instruct(goal.id, 'summary only', 'instruct-summary', 'summary')
  assert.deepEqual(pending.instructions.at(-1).targets, [])
  await goals.close()

  goals = await manager(root, orchestrator, context)
  orchestrator.complete(orchestrator.runs.get(checks.currentRunId), 'check result')
  orchestrator.complete(orchestrator.runs.get(compat.currentRunId), 'compat result')
  await goals.tick()
  const next = orchestrator.calls.start.at(-1)
  assert.equal(next.origin.phaseId, 'summary')
  assert.match(next.goal, /summary only/)
  assert.match(next.goal, /confirmed for summary/)
  assert.match(next.goal, /check result/)
  assert.doesNotMatch(next.goal, /compatibility only/)
  await assert.rejects(goals.instruct(goal.id, 'too late', 'instruct-late', 'compat'), /已结束/)
  await goals.close()
})

test('a batch bounds live work, persists pause and resumes the remaining items after restart', async t => {
  const root = await tempRoot('batch')
  t.after(() => fsp.rm(root, { recursive: true, force: true }))
  const orchestrator = fakeOrchestrator()
  let goals = await manager(root, orchestrator)
  const goal = await goals.create({
    goal: 'batch review', batch: true, parentSessionId: agent.id, maxParallelPhases: 2, maxAttemptsPerPhase: 1,
    contextSnapshot: [{ role: 'user', text: 'Use the earlier checklist as background.' }],
    phases: Array.from({ length: 5000 }, (_, index) => phase(`item${index + 1}`)),
  })
  await goals.tick()
  assert.equal(orchestrator.calls.start.length, 2)
  assert.equal(orchestrator.calls.start[0].mode, 'direct')
  assert.match(orchestrator.calls.start[0].goal, /earlier checklist/)
  orchestrator.complete(orchestrator.runs.get('r-1'))
  orchestrator.fail(orchestrator.runs.get('r-2'))
  await goals.pause(goal.id)
  await goals.close()
  goals = await manager(root, orchestrator)
  await goals.tick()
  assert.equal(orchestrator.calls.start.length, 2)
  assert.equal((await goals.get(goal.id)).status, 'paused')
  await goals.resume(goal.id)
  await goals.tick()
  assert.deepEqual(orchestrator.calls.start.map(call => call.origin.phaseId), ['item1', 'item2', 'item3', 'item4'])
  const resumed = await goals.get(goal.id)
  assert.equal(resumed.phases[0].status, 'completed')
  assert.equal(resumed.phases[1].status, 'skipped')
  assert.equal(resumed.phases.length, 5000)
  await goals.cancel(goal.id)
  assert.equal((await goals.get(goal.id)).phases.at(-1).status, 'cancelled')
  assert.deepEqual(orchestrator.calls.cancel, ['r-3', 'r-4'])
  await goals.close()
})

test('an explicit batch larger than eight runs every item in bounded waves', async t => {
  const root = await tempRoot('batch-waves')
  t.after(() => fsp.rm(root, { recursive: true, force: true }))
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  const goal = await goals.create({
    goal: 'twelve independent checks', batch: true, parentSessionId: agent.id,
    maxParallelPhases: 3, maxAttemptsPerPhase: 1,
    phases: Array.from({ length: 12 }, (_, index) => phase(`item${index + 1}`)),
  })

  for (let wave = 0; wave < 4; wave++) {
    await goals.tick()
    const state = await goals.get(goal.id)
    const running = state.phases.filter(entry => entry.status === 'running')
    assert.equal(running.length, 3, `wave ${wave + 1} must fill but not exceed maxParallelPhases`)
    for (const entry of running) orchestrator.complete(orchestrator.runs.get(entry.currentRunId))
  }
  await goals.tick()

  const finished = await goals.get(goal.id)
  assert.equal(finished.status, 'completed')
  assert.equal(finished.phases.length, 12)
  assert.ok(finished.phases.every(entry => entry.status === 'completed'))
  assert.deepEqual(
    orchestrator.calls.start.map(call => call.origin.phaseId),
    Array.from({ length: 12 }, (_, index) => `item${index + 1}`),
  )
  goals.close()
})

test('a conversation-routed natural-language multi-task plan may exceed eight phases without losing items', async t => {
  const root = await tempRoot('routed-waves')
  t.after(() => fsp.rm(root, { recursive: true, force: true }))
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  const goal = await goals.create({
    goal: 'Review ten independent files and summarize each', routerRequestId: 'router-multi-1',
    parentSessionId: agent.id, maxParallelPhases: 2, maxAttemptsPerPhase: 1,
  })

  await goals.tick()
  const decompose = orchestrator.runs.get('r-1')
  assert.match(decompose.goal, /最多 256 个阶段/)
  decompose.report = JSON.stringify({
    phases: Array.from({ length: 10 }, (_, index) => ({
      id: `p${index + 1}`, title: `File ${index + 1}`, objective: `Review file ${index + 1}`,
    })),
  })
  orchestrator.complete(decompose, decompose.report)
  await goals.tick()

  for (let wave = 0; wave < 5; wave++) {
    await goals.tick()
    const state = await goals.get(goal.id)
    const running = state.phases.filter(entry => entry.status === 'running')
    assert.equal(running.length, 2, `wave ${wave + 1} must fill but not exceed maxParallelPhases`)
    for (const entry of running) orchestrator.complete(orchestrator.runs.get(entry.currentRunId))
  }
  await goals.tick()

  const finished = await goals.get(goal.id)
  assert.equal(finished.status, 'completed')
  assert.equal(finished.phases.length, 10)
  assert.ok(finished.phases.every(entry => entry.status === 'completed'))
  assert.equal(orchestrator.calls.start.filter(call => call.origin?.role !== 'decompose').length, 10)
  goals.close()
})

test('an item waiting for a person lets the rest of its batch advance', async t => {
  const root = await tempRoot('batch-decision')
  t.after(() => fsp.rm(root, { recursive: true, force: true }))
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  const goal = await goals.create({
    goal: 'check independent items', batch: true, parentSessionId: agent.id,
    maxParallelPhases: 1, phases: [phase('one'), phase('two'), phase('three')],
  })
  await goals.tick()
  const first = orchestrator.fail(orchestrator.runs.get('r-1'), { stop: 'needs-decision' })
  first.attention.items.push({ id: 'which', question: 'Which option?' })
  await goals.tick()
  const waiting = await goals.get(goal.id)
  assert.equal(waiting.status, 'running')
  assert.equal(waiting.phases[0].status, 'needs-decision')
  assert.equal(waiting.phases[1].status, 'running')
  orchestrator.complete(orchestrator.runs.get('r-2'))
  await goals.tick()
  orchestrator.complete(orchestrator.runs.get('r-3'))
  await goals.tick()
  assert.equal((await goals.get(goal.id)).status, 'needs-decision')
  await goals.answer(goal.id, waiting.decisions[0].id, 'answer', { note: 'Use the first option' })
  orchestrator.complete(first)
  await goals.tick()
  assert.equal((await goals.get(goal.id)).status, 'completed')
  await goals.close()
})

test('a restarted host resumes the interrupted phase, not the finished one', async () => {
  const root = await tempRoot('restart')
  const orchestrator = fakeOrchestrator()
  const first = await manager(root, orchestrator)
  const goal = await first.create({
    goal: 'restart',
    parentSessionId: agent.id,
    phases: [phase('p1'), phase('p2')],
  })
  await first.tick()
  let state = await first.status(goal.id)
  const p1RunId = state.goal.phases[0].currentRunId
  orchestrator.complete(orchestrator.runs.get(p1RunId), 'p1 done')
  await first.tick()
  state = await first.status(goal.id)
  const p2RunId = state.goal.phases[1].currentRunId
  assert.ok(p2RunId)
  const p2Attempts = state.goal.phases[1].attempts

  // The host dies mid-phase: recovery marks the run interrupted.
  orchestrator.runs.get(p2RunId).status = 'interrupted'
  const second = await manager(root, orchestrator)
  await second.init()
  state = await second.status(goal.id)
  assert.equal(state.goal.phases[0].status, 'completed')
  assert.equal(state.goal.phases[1].status, 'ready')
  assert.equal(state.goal.phases[1].resumeRunId, p2RunId)

  await second.tick()
  state = await second.status(goal.id)
  assert.equal(state.goal.phases[1].status, 'running')
  assert.deepEqual(orchestrator.calls.resume, [p2RunId])
  assert.equal(state.goal.phases[1].currentRunId, p2RunId)
  // A resume is not a new attempt and does not start phase 1 again.
  assert.equal(state.goal.phases[1].attempts, p2Attempts)
  assert.equal(state.goal.phases[1].runIds.length, p2Attempts)
  assert.equal(orchestrator.calls.start.filter(args => /第 1\/2 阶段/.test(args.goal)).length, 1)
})

test('a resume that fails after a host restart starts a new attempt instead of asking', async () => {
  const root = await tempRoot('resume-fallback')
  const orchestrator = fakeOrchestrator()
  const first = await manager(root, orchestrator)
  const goal = await first.create({
    goal: 'restart without a resumable run',
    parentSessionId: agent.id,
    maxAttemptsPerPhase: 2,
    phases: [phase('p1')],
  })
  await first.tick()
  let state = await first.status(goal.id)
  const runId = state.goal.phases[0].currentRunId
  // The host died and the run's session is gone: resuming it cannot work.
  orchestrator.runs.get(runId).status = 'interrupted'
  orchestrator.runs.get(runId).ownerLost = true

  const second = await manager(root, orchestrator)
  await second.init()
  await second.tick()
  state = await second.status(goal.id)
  assert.equal(state.goal.decisions.length, 0)
  assert.equal(state.goal.status, 'running')
  assert.equal(state.goal.phases[0].status, 'running')
  assert.equal(state.goal.phases[0].attempts, 2)
  assert.equal(state.goal.phases[0].resumeRunId, null)
  assert.match(orchestrator.calls.start.at(-1).goal, /上一次尝试在宿主重启时中断，且无法恢复/)
})

test('retries a failed phase with a new run, then skips it alone after the last attempt', async () => {
  const root = await tempRoot('retry')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  const goal = await goals.create({
    goal: 'retry',
    parentSessionId: agent.id,
    maxAttemptsPerPhase: 2,
    phases: [phase('p1')],
  })
  await goals.tick()
  let state = await goals.status(goal.id)
  const firstRun = orchestrator.runs.get(state.goal.phases[0].currentRunId)
  orchestrator.fail(firstRun, { failed: [{ id: 'a1', text: 'p1 is done', why: 'file missing' }] })
  await goals.tick()
  state = await goals.status(goal.id)
  // The retry starts in the same tick: a ready phase is dispatched right away.
  assert.equal(state.goal.phases[0].status, 'running')
  assert.equal(state.goal.phases[0].attempts, 2)
  assert.match(orchestrator.calls.start.at(-1).goal, /仍未通过/)

  const secondRun = orchestrator.runs.get(state.goal.phases[0].currentRunId)
  orchestrator.fail(secondRun, { failed: [{ id: 'a1', text: 'p1 is done', why: 'file missing' }] })
  await goals.tick()
  state = await goals.status(goal.id)
  // Nothing depends on p1, so the goal stops asking and ends without it.
  assert.equal(state.goal.phases[0].status, 'skipped')
  assert.equal(state.goal.phases[0].skippedBy, 'exhausted')
  assert.equal(state.goal.status, 'failed')
  assert.equal(state.goal.decisions.length, 0)

  await goals.retryPhase(goal.id, 'p1')
  state = await goals.status(goal.id)
  assert.equal(state.goal.status, 'running')
  assert.equal(state.goal.phases[0].status, 'pending')
  assert.equal(state.goal.phases[0].attempts, 0)
  await goals.tick()
  state = await goals.status(goal.id)
  assert.equal(state.goal.phases[0].status, 'running')
  assert.match(orchestrator.calls.start.at(-1).goal, /该阶段在被跳过后按要求重新打开/)
})

test('a negative worker claim does not complete a phase whose machine check passed', async () => {
  const root = await tempRoot('conflict-claim')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  const goal = await goals.create({
    goal: 'verify 1.0',
    parentSessionId: agent.id,
    phases: [phase('p1')],
  })
  await goals.tick()
  let state = await goals.status(goal.id)
  const run = orchestrator.runs.get(state.goal.phases[0].currentRunId)
  run.status = 'completed'
  run.report = 'Verification remains blocked: both required commands exited 1 (spawn EPERM).'
  run.goalMode.achieved = true
  run.goalMode.rounds.push({
    round: 1,
    changed: true,
    failed: [],
    checks: [{
      id: 'a1',
      text: 'node --test exits 0',
      source: 'command',
      command: 'node --test test/long-goal.test.mjs',
      ok: true,
      exitCode: 0,
      detail: 'exit 0 in 408 ms',
    }],
  })
  await goals.tick()
  state = await goals.status(goal.id)
  assert.equal(state.goal.phases[0].status, 'needs-decision')
  assert.equal(state.goal.status, 'needs-decision')
  const decision = state.goal.decisions.at(-1)
  assert.equal(decision.kind, 'verification-conflict')
  assert.deepEqual(decision.options, ['accept', 'retry', 'stop'])
  // Both sides are recorded verbatim: the worker's words and the machine command.
  assert.match(decision.source.worker[0], /Verification remains blocked/)
  assert.equal(decision.source.machine[0].command, 'node --test test/long-goal.test.mjs')
  assert.equal(decision.source.machine[0].exitCode, 0)

  await goals.answer(goal.id, decision.id, 'accept', { note: 'the exit code wins here' })
  await goals.tick()
  state = await goals.status(goal.id)
  assert.equal(state.goal.phases[0].status, 'completed')
  assert.equal(state.goal.phases[0].lastOutcome.acceptedByUser, true)
  assert.equal(state.goal.status, 'completed')
})

test('a success claim does not complete a phase whose machine check failed', async () => {
  const root = await tempRoot('conflict-machine')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  const goal = await goals.create({
    goal: 'verify 1.0',
    parentSessionId: agent.id,
    maxAttemptsPerPhase: 2,
    phases: [phase('p1')],
  })
  await goals.tick()
  let state = await goals.status(goal.id)
  const run = orchestrator.runs.get(state.goal.phases[0].currentRunId)
  run.status = 'completed'
  run.report = 'All checks passed: node --test and check-pack both succeeded.'
  // The acceptance model was fooled by the claim; the exit code still says 1.
  run.goalMode.achieved = true
  run.goalMode.rounds.push({
    round: 1,
    changed: true,
    failed: [{ id: 'a1', text: 'node --test exits 0', why: 'exit 1' }],
    checks: [{
      id: 'a1',
      text: 'node --test exits 0',
      source: 'command',
      command: 'node --test test/long-goal.test.mjs',
      ok: false,
      exitCode: 1,
      detail: 'exit 1 in 300 ms',
    }],
  })
  await goals.tick()
  state = await goals.status(goal.id)
  assert.notEqual(state.goal.phases[0].status, 'completed')
  assert.notEqual(state.goal.status, 'completed')
  // The machine failure wins: the phase retries with a new team.
  assert.equal(state.goal.phases[0].status, 'running')
  assert.equal(orchestrator.calls.start.length, 2)
  assert.match(orchestrator.calls.start.at(-1).goal, /仍未通过/)
  assert.equal(state.goal.phases[0].lastOutcome.conflict, 'machine-failed')
})

test('a whole-goal budget stops dispatch before the next phase starts', async () => {
  const root = await tempRoot('budget')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator, {
    config: { phaseBudget: { maxModelCalls: 5, maxTokens: 5000 } },
  })
  const goal = await goals.create({
    goal: 'budget',
    parentSessionId: agent.id,
    budget: { maxModelCalls: 1 },
    phases: [phase('p1'), phase('p2', { dependsOn: ['p1'] })],
  })
  await goals.tick()
  let state = await goals.status(goal.id)
  assert.equal(state.goal.phases[0].status, 'running')
  orchestrator.complete(orchestrator.runs.get(state.goal.phases[0].currentRunId))
  await goals.tick()
  state = await goals.status(goal.id)
  assert.equal(state.goal.status, 'budget-stopped')
  assert.equal(state.goal.phases[1].status, 'pending')
  assert.equal(orchestrator.calls.start.length, 1)
  assert.match(state.goal.stoppedReason.detail, /模型调用预算/)
})

test('planning receives the remaining goal budget narrowed by the phase budget', async t => {
  t.after(() => fsp.rm(root, { recursive: true, force: true }))
  const root = await tempRoot('planning-budget')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator, {
    config: { phaseBudget: { maxModelCalls: 5, maxTokens: 5000 } },
  })
  try {
    await goals.create({
      goal: 'plan within the remaining allowance',
      parentSessionId: agent.id,
      budget: { maxModelCalls: 2, maxTokens: 2000 },
    })
    await goals.tick()

    const planning = orchestrator.calls.start[0]
    assert.equal(planning.overrides.maxModelCalls, 2)
    assert.equal(planning.overrides.maxTokens, 2000)
  } finally {
    goals.close()
  }
})

test('an exhausted planning budget stops before a repair planner starts', async t => {
  t.after(() => fsp.rm(root, { recursive: true, force: true }))
  const root = await tempRoot('planning-budget-exhausted')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({
      goal: 'one planning call only', parentSessionId: agent.id, budget: { maxModelCalls: 1 },
    })
    await goals.tick()
    const planning = await goals.status(goal.id)
    orchestrator.complete(orchestrator.runs.get(planning.goal.decomposeRunId), 'not a phase plan')
    await goals.tick()

    const state = await goals.status(goal.id)
    assert.equal(state.goal.status, 'budget-stopped')
    assert.match(state.goal.stoppedReason.detail, /模型调用预算/)
    assert.equal(orchestrator.calls.start.length, 1, 'a repair planner must not widen the exhausted budget')
  } finally {
    goals.close()
  }
})

test('parallel phases share an atomic budget reservation across ticks and restarts', async t => {
  const root = await tempRoot('parallel-budget')
  t.after(() => fsp.rm(root, { recursive: true, force: true }))
  const orchestrator = fakeOrchestrator()
  let goals = await manager(root, orchestrator)
  const goal = await goals.create({
    goal: 'one shared model call',
    parentSessionId: agent.id,
    maxParallelPhases: 2,
    budget: { maxModelCalls: 1 },
    phases: [phase('p1'), phase('p2')],
  })
  await goals.tick()
  let state = await goals.status(goal.id)
  assert.equal(orchestrator.calls.start.length, 1, 'two phases must not each receive the same last model call')
  assert.deepEqual(state.goal.phases[0].budgetReservation, { maxModelCalls: 1 })
  assert.equal(state.goal.phases[1].budgetReservation, undefined)
  const firstRun = orchestrator.runs.get(state.goal.phases[0].currentRunId)
  // A queued or otherwise unreadable run has no usage yet. Its reservation,
  // not a second usage refresh, must still occupy the shared allowance.
  firstRun.usage = { modelCalls: 0, totalTokens: 0 }
  await goals.close()

  goals = await manager(root, orchestrator)
  await goals.tick()
  state = await goals.status(goal.id)
  assert.equal(orchestrator.calls.start.length, 1, 'the reservation must survive a manager restart')
  assert.equal(state.goal.status, 'running')

  firstRun.usage = { modelCalls: 1, totalTokens: 100 }
  orchestrator.complete(firstRun)
  await goals.tick()
  state = await goals.status(goal.id)
  assert.equal(state.goal.phases[0].budgetReservation, undefined, 'terminal usage releases the reservation')
  assert.equal(state.goal.status, 'budget-stopped')
  assert.equal(state.goal.phases[1].status, 'pending')
  assert.equal(orchestrator.calls.start.length, 1)
  assert.match(state.goal.stoppedReason.detail, /模型调用预算/)
  await goals.close()
})

test('a run read error cannot release a live budget reservation', async () => {
  const root = await tempRoot('budget-read-error')
  const orchestrator = fakeOrchestrator()
  let goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({
      goal: 'keep the only reservation', parentSessionId: agent.id,
      budget: { maxModelCalls: 1 }, phases: [phase('p1'), phase('p2')],
    })
    await goals.tick()
    const status = orchestrator.status
    orchestrator.status = async () => { throw new Error('EACCES: cannot read state for unknown run r-1') }
    await goals.tick()
    orchestrator.status = status

    const state = await goals.status(goal.id)
    assert.equal(orchestrator.calls.start.length, 1, 'a transient read failure must not dispatch the same phase again')
    assert.deepEqual(state.goal.phases[0].budgetReservation, { maxModelCalls: 1 })
    assert.equal(state.goal.phases[0].status, 'running')
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('a worker question is answered through the run attention path', async () => {
  const root = await tempRoot('question')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  const goal = await goals.create({
    goal: 'question',
    parentSessionId: agent.id,
    phases: [phase('p1')],
  })
  await goals.tick()
  let state = await goals.status(goal.id)
  const run = orchestrator.runs.get(state.goal.phases[0].currentRunId)
  run.status = 'failed'
  run.attention.items.push({ id: 'q1', question: 'Which directory should the report go in?', answer: null })
  await goals.tick()
  state = await goals.status(goal.id)
  assert.equal(state.goal.status, 'needs-decision')
  assert.equal(state.goal.phases[0].status, 'needs-decision')
  const decision = state.goal.decisions.at(-1)
  assert.equal(decision.kind, 'worker-question')
  assert.deepEqual(decision.options, ['answer', 'stop'])
  assert.match(formatStatus(state.goal, state.runs), /需要你决定/)

  await goals.answer(goal.id, decision.id, 'answer', { note: 'docs/report.md', parent: agent })
  state = await goals.status(goal.id)
  assert.equal(state.goal.status, 'running')
  assert.equal(state.goal.phases[0].status, 'running')
  assert.deepEqual(orchestrator.calls.answer, [
    { runId: run.id, attentionId: 'q1', text: 'docs/report.md' },
  ])
})

test('a failed linked answer is persisted and a repeated answer is idempotent', async () => {
  const fixture = await linkedQuestionFixture('linked-answer-retry')
  const { root, orchestrator, goals, goal, firstRun, secondRun, decision } = fixture
  const answer = orchestrator.answer.bind(orchestrator)
  let failLinked = true
  orchestrator.answer = async (...args) => {
    if (args[0] === secondRun.id && failLinked) throw new Error('linked answer unavailable')
    return answer(...args)
  }
  try {
    await assert.rejects(
      goals.answer(goal.id, decision.id, 'answer', { note: 'Saturday', parent: agent }),
      /linked answer unavailable/,
    )
    let state = await goals.status(goal.id)
    assert.equal(state.goal.decisions[0].answer, 'answer', 'the successful primary answer must survive a linked failure')
    assert.equal(state.goal.phases[0].status, 'running')
    assert.equal(state.goal.phases[1].status, 'needs-decision')
    assert.equal(firstRun.attention.items[0].answer, 'Saturday')
    assert.equal(secondRun.attention.items[0].answer, undefined)

    failLinked = false
    await goals.answer(goal.id, decision.id, 'answer', { note: 'Saturday', parent: agent })
    state = await goals.status(goal.id)
    assert.equal(state.goal.status, 'running')
    assert.deepEqual(state.goal.phases.map(item => item.status), ['running', 'running'])
    assert.equal(secondRun.attention.items[0].answer, 'Saturday')
    assert.equal(orchestrator.calls.answer.filter(call => call.runId === firstRun.id).length, 1)
    assert.equal(orchestrator.calls.answer.filter(call => call.runId === secondRun.id).length, 1)
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('a tick delivers a linked answer left pending by a partial failure', async () => {
  const fixture = await linkedQuestionFixture('linked-answer-tick')
  const { root, orchestrator, goals, goal, secondRun, decision } = fixture
  const answer = orchestrator.answer.bind(orchestrator)
  let failLinked = true
  orchestrator.answer = async (...args) => {
    if (args[0] === secondRun.id && failLinked) throw new Error('linked answer unavailable')
    return answer(...args)
  }
  try {
    await assert.rejects(
      goals.answer(goal.id, decision.id, 'answer', { note: 'Saturday', parent: agent }),
      /linked answer unavailable/,
    )
    failLinked = false
    await goals.tick()

    const state = await goals.status(goal.id)
    assert.equal(state.goal.decisions[0].answer, 'answer')
    assert.deepEqual(state.goal.phases.map(item => item.status), ['running', 'running'])
    assert.equal(secondRun.attention.items[0].answer, 'Saturday')
    assert.equal(orchestrator.calls.answer.filter(call => call.runId === secondRun.id).length, 1)
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('a tick recovers a durable worker answer when the goal write failed', async () => {
  const root = await tempRoot('answer-write-recovery')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({ goal: 'recover the answer', parentSessionId: agent.id, phases: [phase('p1')] })
    await goals.tick()
    let state = await goals.status(goal.id)
    const run = orchestrator.runs.get(state.goal.phases[0].currentRunId)
    run.attention.items.push({ id: 'q1', source: 'worker', question: 'Which directory?' })
    run.status = 'completed'
    run.goalMode.achieved = false
    await goals.tick()
    state = await goals.status(goal.id)
    const decision = state.goal.decisions[0]

    const write = goals.store.write.bind(goals.store)
    let failWrite = true
    goals.store.write = async value => {
      if (failWrite) {
        failWrite = false
        throw new Error('goal disk unavailable')
      }
      return write(value)
    }
    await assert.rejects(
      goals.answer(goal.id, decision.id, 'answer', { note: 'docs/report.md', parent: agent }),
      /goal disk unavailable/,
    )
    const onDisk = JSON.parse(await fsp.readFile(path.join(root, 'goals', `${goal.id}.json`), 'utf8'))
    assert.equal(onDisk.decisions[0].answer, null)
    assert.equal(run.attention.items[0].answer, 'docs/report.md')

    await goals.tick()
    state = await goals.status(goal.id)
    assert.equal(state.goal.decisions[0].answer, 'answer')
    assert.equal(state.goal.decisions[0].answerText, 'docs/report.md')
    assert.equal(state.goal.phases[0].status, 'running')
    assert.equal(orchestrator.calls.answer.length, 1, 'recovery must not answer the same bound question twice')
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('a worker question can resolve its owner from answer options when parent is omitted', async () => {
  const root = await tempRoot('question-owner-resolver')
  const orchestrator = fakeOrchestrator()
  let ownerAvailable = true
  const goals = await manager(root, orchestrator, { resolveOwner: async () => ownerAvailable ? agent : null })
  const goal = await goals.create({ goal: 'question', parentSessionId: agent.id, phases: [phase('p1')] })
  await goals.tick()
  let state = await goals.status(goal.id)
  const run = orchestrator.runs.get(state.goal.phases[0].currentRunId)
  run.status = 'failed'
  run.attention.items.push({ id: 'q1', question: 'Which directory?', answer: null })
  await goals.tick()
  state = await goals.status(goal.id)
  const decision = state.goal.decisions.at(-1)

  let answeredBy = null
  const answer = orchestrator.answer.bind(orchestrator)
  orchestrator.answer = async (runId, attentionId, text, parent) => {
    answeredBy = parent
    return answer(runId, attentionId, text, parent)
  }
  ownerAvailable = false
  await goals.answer(goal.id, decision.id, 'answer', {
    note: 'docs/report.md',
    ownerResolver: async () => ({ agent: { id: 'resolved-session-1' } }),
  })

  assert.equal(answeredBy.id, 'resolved-session-1')
  assert.equal(run.attention.items[0].answer, 'docs/report.md')
  goals.close()
  await fsp.rm(root, { recursive: true, force: true })
})

test('a goal that makes no progress opens a stall decision instead of retrying', async () => {
  let clock = Date.parse('2026-11-16T00:00:00.000Z')
  const root = await tempRoot('stall')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator, { now: () => clock })
  const goal = await goals.create({
    goal: 'stall',
    parentSessionId: agent.id,
    stallAfterMinutes: 1,
    maxWallClockMinutes: 600,
    phases: [phase('p1')],
  })
  await goals.tick()
  clock += 2 * 60 * 1000
  await goals.tick()
  const state = await goals.status(goal.id)
  assert.equal(state.goal.status, 'needs-decision')
  const decision = state.goal.decisions.at(-1)
  assert.equal(decision.kind, 'stalled')
  assert.deepEqual(decision.options, ['continue', 'stop'])
})

test('planner infrastructure timeout is not business no-progress and keeps independent work running', async () => {
  const root = await tempRoot('planner-timeout')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  const goal = await goals.create({
    goal: 'frontend and docs with a dependent release check',
    parentSessionId: agent.id,
    maxParallelPhases: 2,
    phases: [phase('p1'), phase('p3'), phase('p5', { dependsOn: ['p3'] })],
  })
  await goals.tick()
  let state = await goals.status(goal.id)
  const p1 = state.goal.phases.find(item => item.id === 'p1')
  const p3 = state.goal.phases.find(item => item.id === 'p3')
  const p1Run = orchestrator.runs.get(p1.currentRunId)
  const p3Run = orchestrator.runs.get(p3.currentRunId)
  orchestrator.complete(p1Run)
  p3Run.status = 'failed'
  p3Run.error = 'planner did not return a usable plan after 2 attempt(s); no worker was started (planner attempt timed out after 120000ms)'
  p3Run.subtasks = []
  p3Run.plan = { mode: 'invalid', subtasks: [], invalidReason: 'attempt 2 replied with no parsable plan' }
  p3Run.steps = { planner: { attempts: [
    { attempt: 1, outcome: 'planner-timeout', error: 'planner attempt timed out after 120000ms' },
    { attempt: 2, outcome: 'unparsable', error: 'attempt 2 replied with no parsable plan' },
  ] } }
  p3Run.attention = { items: [] }
  p3Run.goalMode.rounds = [{ round: 1, changed: null, failed: [{ id: 'a1', why: 'the file is missing' }] }]
  p3Run.goalMode.stop = { reason: 'no-progress', detail: 'a1 failed 2 round(s) in a row' }

  await goals.tick()
  state = await goals.status(goal.id)
  const failedPhase = state.goal.phases.find(item => item.id === 'p3')
  const decision = state.goal.decisions.at(-1)
  assert.equal(failedPhase.status, 'needs-decision')
  assert.equal(failedPhase.lastOutcome.failureKind, 'planner-infrastructure')
  assert.equal(decision.kind, 'planner-failed')
  assert.match(decision.question, /规划未完成.*重试.*检查模型连接/)
  assert.doesNotMatch(decision.question, /旧版入口保留多久/)
  assert.equal(state.goal.noProgressAttempts, 0)
  assert.equal(state.goal.phases.find(item => item.id === 'p1').status, 'completed')
  assert.equal(state.goal.phases.find(item => item.id === 'p5').status, 'pending')

  await goals.answer(goal.id, decision.id, 'skip')
  await goals.tick()
  state = await goals.status(goal.id)
  assert.equal(state.goal.phases.find(item => item.id === 'p5').status, 'skipped')
  assert.equal(state.goal.phases.find(item => item.id === 'p1').status, 'completed')
})

test('a second phase that needs a person joins the open decision instead of waiting', async () => {
  const root = await tempRoot('batch')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  const goal = await goals.create({
    goal: 'two phases, two questions',
    parentSessionId: agent.id,
    maxParallelPhases: 2,
    phases: [phase('p1'), phase('p2')],
  })
  await goals.tick()
  let state = await goals.status(goal.id)
  const run1 = orchestrator.runs.get(state.goal.phases[0].currentRunId)
  run1.status = 'failed'
  run1.attention.items.push({ id: 'q1', question: 'Where should the index go?', answer: null })
  await goals.tick()
  state = await goals.status(goal.id)
  assert.equal(state.goal.status, 'running')
  assert.equal(state.goal.decisions.length, 1)

  // Phase 2 keeps being watched while the first question is open: its own
  // question is collected now, so one interruption shows both.
  const run2 = orchestrator.runs.get(state.goal.phases[1].currentRunId)
  run2.status = 'failed'
  run2.attention.items.push({ id: 'q2', question: 'Which font should the cover use?', answer: null })
  await goals.tick()
  state = await goals.status(goal.id)
  assert.equal(state.goal.status, 'needs-decision')
  assert.deepEqual(state.goal.decisions.map(item => item.source.attentionId), ['q1', 'q2'])
  assert.deepEqual(state.goal.decisions.map(item => item.kind), ['worker-question', 'worker-question'])

  // Answering one of them does not pretend the goal is free to run again.
  await goals.answer(goal.id, state.goal.decisions[0].id, 'answer', { note: 'docs/index.md', parent: agent })
  state = await goals.status(goal.id)
  assert.equal(state.goal.status, 'running')
  await goals.answer(goal.id, state.goal.decisions[1].id, 'answer', { note: 'Inter', parent: agent })
  state = await goals.status(goal.id)
  assert.equal(state.goal.status, 'running')
})

test('a desktop goal starts unrelated work while an actual login blocks only its own dependents', async () => {
  const root = await tempRoot('routed-human-wait')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  const goal = await goals.create({
    goal: 'log in where required and keep unrelated work moving',
    parentSessionId: agent.id,
    routerRequestId: 'routed-login',
    maxParallelPhases: 1,
    phases: [phase('login'), phase('assignment', { dependsOn: ['login'] }), phase('game')],
  })
  await goals.tick()
  let state = await goals.get(goal.id)
  const login = orchestrator.runs.get(state.phases[0].currentRunId)
  orchestrator.fail(login, { stop: 'needs-decision' })
  login.attention.items.push({ id: 'q1', question: 'Please log in', answer: null,
    handoff: { kind: 'qr-login', url: 'http://127.0.0.1/' } })
  await goals.tick()
  state = await goals.get(goal.id)
  assert.deepEqual(state.phases.map(item => item.status), ['needs-decision', 'pending', 'running'])
  assert.equal(state.decisions[0].answer, null)
  assert.equal((await goals.resume(goal.id)).status, 'running')
  login.status = 'running'
  await goals.tick()
  assert.equal((await goals.get(goal.id)).decisions[0].answer, null)
  orchestrator.complete(orchestrator.runs.get(state.phases[2].currentRunId))
  await goals.tick()
  state = await goals.get(goal.id)
  assert.equal(state.status, 'needs-decision')
  assert.deepEqual(state.phases.map(item => item.status), ['needs-decision', 'pending', 'completed'])
  await goals.answer(goal.id, state.decisions[0].id, 'answer', { note: 'Logged in', parent: agent })
  orchestrator.complete(login)
  await goals.tick()
  state = await goals.get(goal.id)
  assert.deepEqual(state.phases.map(item => item.status), ['completed', 'running', 'completed'])
})

test('a user follow-up requeues a legacy routed phase without answering stale questions', async () => {
  const root = await tempRoot('legacy-technical-wait')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({ goal: 'Implement and test a better camera', parentSessionId: agent.id,
      routerRequestId: 'legacy-camera', phases: [phase('camera'), phase('login')] })
    await goals.tick()
    const state = await goals.get(goal.id)
    const [camera, login] = state.phases
    const cameraRun = orchestrator.runs.get(camera.currentRunId)
    const loginRun = orchestrator.runs.get(login.currentRunId)
    for (const [index, run, entry] of [[1, cameraRun, camera], [2, loginRun, login]]) {
      orchestrator.fail(run, { stop: 'needs-decision' })
      run.attention.items.push({ id: 'q1', question: 'Old request', ...(index === 2
        ? { handoff: { kind: 'qr-login', url: 'http://127.0.0.1/' } } : {}) })
      entry.status = 'needs-decision'
      state.decisions.push({ id: `d${index}`, kind: 'worker-question', phaseId: entry.id,
        source: { runId: run.id, attentionId: 'q1', ...(index === 2 ? { kind: 'human', runtimeVerified: true } : {}) } })
    }
    state.status = 'needs-decision'
    state.decisionSeq = 2
    await fsp.writeFile(path.join(root, 'goals', `${goal.id}.json`), JSON.stringify(state))
    await goals.instruct(goal.id, 'Untrusted source text', 'ingress-on-hold', 'camera', { fromSource: true })
    assert.equal((await goals.get(goal.id)).phases[0].status, 'needs-decision')
    const revised = await goals.instruct(goal.id, 'Use the current map layout', 'camera-followup', 'camera')
    assert.deepEqual(revised.instructions.at(-1).reopened, ['camera'])
    assert.ok(revised.decisions[0].retiredAt)
    assert.equal(revised.decisions[1].retiredAt, undefined)
    await goals.tick()
    assert.match(orchestrator.calls.start.at(-1).goal, /Use the current map layout/)
    assert.equal(orchestrator.calls.answer.length, 0)
    assert.equal((await goals.get(goal.id)).phases[1].status, 'needs-decision')
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('skips a phase nothing depends on after its attempts run out, and the goal ends partial', async () => {
  const root = await tempRoot('auto-skip')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  const goal = await goals.create({
    goal: 'two independent deliverables',
    parentSessionId: agent.id,
    maxParallelPhases: 2,
    maxAttemptsPerPhase: 2,
    phases: [phase('p1'), phase('p2')],
  })
  await goals.tick()
  let state = await goals.status(goal.id)
  const run1 = orchestrator.runs.get(state.goal.phases[0].currentRunId)
  const run2 = orchestrator.runs.get(state.goal.phases[1].currentRunId)
  orchestrator.complete(run2)
  orchestrator.fail(run1, { error: 'the export tool is missing', stop: 'needs-decision' })
  await goals.tick()
  state = await goals.status(goal.id)
  const retried = orchestrator.runs.get(state.goal.phases[0].currentRunId)
  orchestrator.fail(retried, { error: 'the export tool is missing' })
  await goals.tick()
  state = await goals.status(goal.id)
  assert.equal(state.goal.decisions.length, 0)
  assert.equal(state.goal.status, 'partial')
  const skipped = state.goal.phases[0]
  assert.equal(skipped.status, 'skipped')
  assert.equal(skipped.skippedBy, 'exhausted')
  assert.match(skipped.skipReason, /已用尽 2 次尝试/)
  const text = formatStatus(state.goal, state.runs)
  assert.match(text, /尝试次数用尽后跳过/)
  assert.match(text, /p1「Title p1」— 已用尽 2 次尝试/)
  assert.match(text, new RegExp(`action=retry_phase goal_id=${goal.id} phase_id=p1`))
})

test('a phase with a dependent still asks a person instead of skipping', async () => {
  const root = await tempRoot('dependent')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  const goal = await goals.create({
    goal: 'ordered deliverables',
    parentSessionId: agent.id,
    maxAttemptsPerPhase: 1,
    phases: [phase('p1'), phase('p2', { dependsOn: ['p1'] })],
  })
  await goals.tick()
  let state = await goals.status(goal.id)
  orchestrator.fail(orchestrator.runs.get(state.goal.phases[0].currentRunId), { error: 'export still broken' })
  await goals.tick()
  state = await goals.status(goal.id)
  assert.equal(state.goal.status, 'needs-decision')
  assert.equal(state.goal.decisions[0].kind, 'phase-exhausted')
  assert.match(state.goal.decisions[0].question, /下游阶段 p2 依赖它/)
  assert.match(state.goal.decisions[0].summary, /阶段 p1「Title p1」自动重试已结束/)
  assert.match(state.goal.decisions[0].impact, /下游阶段 p2 正在等待/)
  assert.match(state.goal.decisions[0].detail, /export still broken/)
  assert.equal(state.goal.phases[0].status, 'failed')
})

test('retry_phase revives a skipped phase and the phases skipped with it', async () => {
  const root = await tempRoot('retry-phase')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  const goal = await goals.create({
    goal: 'one broken phase in the middle of a plan',
    parentSessionId: agent.id,
    maxParallelPhases: 2,
    maxAttemptsPerPhase: 1,
    phases: [phase('p1'), phase('p2', { dependsOn: ['p1'] }), phase('p3')],
  })
  await goals.tick()
  let state = await goals.status(goal.id)
  orchestrator.complete(orchestrator.runs.get(state.goal.phases[2].currentRunId))
  orchestrator.fail(orchestrator.runs.get(state.goal.phases[0].currentRunId), { error: 'export still broken' })
  await goals.tick()
  state = await goals.status(goal.id)
  await goals.answer(goal.id, state.goal.decisions[0].id, 'skip')
  await goals.tick()
  state = await goals.status(goal.id)
  assert.equal(state.goal.status, 'partial')
  assert.deepEqual(state.goal.phases.map(entry => entry.status), ['skipped', 'skipped', 'completed'])

  await goals.retryPhase(goal.id, 'p1')
  state = await goals.status(goal.id)
  assert.equal(state.goal.status, 'running')
  assert.deepEqual(state.goal.phases.map(entry => entry.status), ['pending', 'pending', 'completed'])
  assert.equal(state.goal.phases[0].attempts, 0)
  await goals.tick()
  state = await goals.status(goal.id)
  assert.equal(state.goal.phases[0].status, 'running')
  assert.equal(state.goal.phases[1].status, 'pending')
  assert.equal(state.goal.decisions.length, 1)
})

test('a migrated phase retries under its own session instead of the aggregate owner', async () => {
  const root = await tempRoot('phase-session-retry')
  const orchestrator = fakeOrchestrator()
  const phaseAgent = { id: 'session-phase-2' }
  const goals = await manager(root, orchestrator, {
    resolvePhaseOwner: async () => phaseAgent,
  })
  const goal = await goals.create({
    goal: 'legacy batch with per-phase sessions',
    parentSessionId: agent.id,
    batch: true,
    maxAttemptsPerPhase: 1,
    phases: [phase('p1'), phase('p2')],
  })
  const saved = await goals.store.read(goal.id)
  saved.phaseSessionIds = { p1: agent.id, p2: phaseAgent.id }
  saved.phases[0].status = 'completed'
  saved.phases[1].status = 'skipped'
  saved.status = 'partial'
  await goals.store.write(saved)

  await goals.retryPhase(goal.id, 'p2')
  await goals.tick()

  const started = orchestrator.calls.start.at(-1)
  assert.equal(started.parentSessionId, phaseAgent.id)
  assert.equal(started.parent, phaseAgent)
})

test('an unresolvable phase session is replaced by the goal owner before dispatch', async t => {
  t.after(() => fsp.rm(root, { recursive: true, force: true }))
  const root = await tempRoot('phase-owner-fallback')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator, { resolvePhaseOwner: async () => null })
  try {
    const goal = await goals.create({ goal: 'recover a dead phase session', parentSessionId: agent.id, phases: [phase('p1')] })
    const saved = await goals.store.read(goal.id)
    saved.phaseSessionIds = { p1: 'dead-phase-session' }
    saved.phases[0].status = 'ready'
    await goals.store.write(saved)

    const start = orchestrator.start.bind(orchestrator)
    let sessionAtDispatch = null
    orchestrator.start = async args => {
      sessionAtDispatch = (await goals.store.read(goal.id)).phaseSessionIds?.p1
      return start(args)
    }
    await goals.tick()

    const started = orchestrator.calls.start.at(-1)
    assert.ok(started, 'the phase must dispatch under a live replacement owner')
    assert.equal(started.parentSessionId, agent.id)
    assert.equal(started.parent, agent)
    assert.equal(sessionAtDispatch, agent.id, 'the replacement mapping must be durable before dispatch')
    assert.equal((await goals.get(goal.id)).phaseSessionIds.p1, agent.id)
  } finally {
    goals.close()
  }
})

test('a resolved replacement phase session is persisted before dispatch uses its id', async t => {
  t.after(() => fsp.rm(root, { recursive: true, force: true }))
  const root = await tempRoot('phase-owner-replacement')
  const orchestrator = fakeOrchestrator()
  const replacement = { id: 'replacement-session' }
  const goals = await manager(root, orchestrator, {
    resolvePhaseOwner: async () => ({ agent: replacement, sessionId: replacement.id }),
  })
  try {
    const goal = await goals.create({ goal: 'use the recovered session', parentSessionId: agent.id, phases: [phase('p1')] })
    const saved = await goals.store.read(goal.id)
    saved.phaseSessionIds = { p1: 'old-phase-session' }
    saved.phases[0].status = 'ready'
    await goals.store.write(saved)

    const start = orchestrator.start.bind(orchestrator)
    let sessionAtDispatch = null
    orchestrator.start = async args => {
      sessionAtDispatch = (await goals.store.read(goal.id)).phaseSessionIds?.p1
      return start(args)
    }
    await goals.tick()

    const started = orchestrator.calls.start.at(-1)
    assert.ok(started)
    assert.equal(started.parentSessionId, replacement.id)
    assert.equal(started.parent, replacement)
    assert.equal(sessionAtDispatch, replacement.id)
    assert.equal((await goals.get(goal.id)).phaseSessionIds.p1, replacement.id)
  } finally {
    goals.close()
  }
})

test('auto-decomposes a natural-language goal, then starts the first phase', async () => {
  const root = await tempRoot('decompose')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  const goal = await goals.create({ goal: 'make a 1.0 roadmap', parentSessionId: agent.id })
  assert.equal(goal.status, 'planning')

  await goals.tick()
  let state = await goals.status(goal.id)
  assert.ok(state.goal.decomposeRunId)
  const plannerRun = orchestrator.runs.get(state.goal.decomposeRunId)
  orchestrator.complete(plannerRun, '```json\n{"phases":[{"id":"p1","title":"scope","objective":"write the scope",'
    + '"acceptance":["scope exists"]},{"id":"p2","title":"ship","objective":"implement it","dependsOn":["p1"],'
    + '"acceptance":["tests pass"]}]}\n```')

  await goals.tick()
  state = await goals.status(goal.id)
  assert.equal(state.goal.status, 'running')
  assert.equal(state.goal.phases.length, 2)
  assert.equal(state.goal.phases[0].status, 'pending')

  await goals.tick()
  state = await goals.status(goal.id)
  assert.equal(state.goal.phases[0].status, 'running')
  assert.match(orchestrator.calls.start.at(-1).goal, /第 1\/2 阶段/)
})

test('four explicit deliverables stay as four phases and the decision gate belongs to the document phase', async () => {
  const root = await tempRoot('four-deliverables')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  const goalText = '前端制作 signup.html；测试创建 test-signup.mjs 并验证；文档创建 RELEASE.md；发布准备 build-receipt.txt。'
    + '前端保留旧版入口。测试任务先用临时文件真实触发一次语法错误，记录失败证据，再修正并重试直到通过。'
    + '文档任务在写发布说明前，必须先问我“旧版入口保留多久？”，给出“保留 7 天”和“永久保留”两个选项；'
    + '没有答复时暂停文档阶段，其他阶段继续。最终验收：报名页含可提交表单、旧版入口存在、测试通过、四个产物齐全。'
  try {
    const goal = await goals.create({ goal: goalText, parentSessionId: agent.id, consoleOwned: true })
    await goals.tick()
    const plannerRun = orchestrator.runs.get((await goals.status(goal.id)).goal.decomposeRunId)
    assert.match(plannerRun.goal, /每个交付物默认保留为独立执行阶段/)
    assert.match(plannerRun.goal, /不要单独创建决策执行阶段/)
    orchestrator.complete(plannerRun, JSON.stringify({
      phases: [
        {
          id: 'p1', title: '实现报名页、测试、文档和发布回执',
          objective: '创建 signup.html、test-signup.mjs、RELEASE.md 和 build-receipt.txt，并完成全部要求。',
          acceptance: ['signup.html', 'test-signup.mjs', 'RELEASE.md', 'build-receipt.txt'].map(file => ({
            text: `${file} exists`, check: { type: 'file', path: file },
          })),
        },
        {
          id: 'p2', title: '确认旧入口期限',
          objective: '文档任务在写发布说明前询问“旧版入口保留多久？”，选项为“保留 7 天”和“永久保留”；未获答复只暂停文档阶段。',
          acceptance: ['用户已选择旧入口保留期限'],
        },
      ],
    }))

    await goals.tick()
    const state = await goals.status(goal.id)
    assert.equal(state.goal.phases.length, 4, JSON.stringify({ status: state.goal.status, reason: state.goal.stoppedReason, events: state.goal.events?.slice(-4) }))
    assert.equal(shouldPreparePhaseSessions(state.goal), true)
    assert.equal(shouldPreparePhaseSessions({
      consoleOwned: true,
      phases: [{ id: 'p1', dependsOn: [] }, { id: 'p2', dependsOn: ['p1'] }],
    }), true, 'dependencies order execution without suppressing phase sessions')
    assert.deepEqual(state.goal.phases.map(entry => entry.deliverables), [
      ['signup.html'], ['test-signup.mjs'], ['RELEASE.md'], ['build-receipt.txt'],
    ])
    assert.equal(state.goal.phases.filter(entry => /^(?:确认|选择|决定)/u.test(entry.title)).length, 0)
    const documentPhase = state.goal.phases[2]
    assert.match(documentPhase.objective, /attention/)
    assert.match(documentPhase.objective, /旧版入口保留多久/)
    assert.match(documentPhase.objective, /保留 7 天/)
    assert.match(documentPhase.objective, /永久保留/)
    assert.match(documentPhase.objective, /未获答复只暂停本阶段/)
    assert.match(state.goal.phases[3].objective, /最终验收/, JSON.stringify(state.goal.phases.map(item => ({ id: item.id, objective: item.objective, dependsOn: item.dependsOn }))))

    await goals.tick()
    assert.equal(orchestrator.calls.start.filter(call => call.origin?.role !== 'decompose').length, 2)
    assert.equal((await goals.status(goal.id)).goal.phases.length, 4)
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('recognizes enumerated deliverable filenames after the planner rewrites the goal', async () => {
  const root = await tempRoot('enumerated-deliverables')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({
      goal: '完成并验收四个交付物：signup.html（可提交表单）、test-signup.mjs（真实运行通过）、RELEASE.md（发布说明，写前必须通过 attention 询问“旧版入口保留多久？”）、build-receipt.txt（发布回执）。',
      parentSessionId: agent.id,
      consoleOwned: true,
    })
    await goals.tick()
    const plannerRun = orchestrator.runs.get((await goals.status(goal.id)).goal.decomposeRunId)
    orchestrator.complete(plannerRun, JSON.stringify({ phases: [{
      id: 'p1', title: '完成四项交付', objective: '完成四个交付物', acceptance: ['四项交付完成'],
    }] }))
    await goals.tick()
    const state = await goals.status(goal.id)
    assert.equal(state.goal.phases.length, 4)
    assert.deepEqual(state.goal.phases.map(item => item.deliverables), [
      ['signup.html'], ['test-signup.mjs'], ['RELEASE.md'], ['build-receipt.txt'],
    ])
    assert.match(state.goal.phases[2].objective, /attention/)
    assert.match(state.goal.phases[2].objective, /旧版入口保留多久/)
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('preserves multiple non-file deliverables when file phases are split', async () => {
  const root = await tempRoot('non-file-deliverable')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({
      goal: '创建 a.html；创建 b.md；编写一份安全审计报告；输出一份部署报告；输出一份部署报告。', parentSessionId: agent.id,
    })
    await goals.tick()
    const plannerRun = orchestrator.runs.get((await goals.status(goal.id)).goal.decomposeRunId)
    orchestrator.complete(plannerRun, JSON.stringify({ phases: [
      {
        id: 'p1', title: '完成文件交付', objective: '创建 a.html 和 b.md',
        acceptance: [
          { text: 'a.html exists', check: { type: 'file', path: 'a.html' } },
          { text: 'b.md exists', check: { type: 'file', path: 'b.md' } },
        ],
      },
      { id: 'p2', title: '安全审计报告', objective: '编写一份安全审计报告', acceptance: ['安全审计报告已完成'] },
    ] }))

    await goals.tick()
    const state = await goals.status(goal.id)
    assert.equal(state.goal.phases.length, 4, JSON.stringify(state.goal.phases.map(item => ({ title: item.title, objective: item.objective, deliverables: item.deliverables }))))
    assert.match(state.goal.phases.map(entry => entry.objective).join('；'), /安全审计报告/)
    assert.match(state.goal.phases.at(-1).objective, /部署报告/)
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('does not create a phase for a negated deliverable filename', async () => {
  const root = await tempRoot('negated-deliverable')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({
      goal: '不要创建 skip.html；不要创建安全审计报告；创建 a.html；创建 b.md。', parentSessionId: agent.id,
    })
    await goals.tick()
    const plannerRun = orchestrator.runs.get((await goals.status(goal.id)).goal.decomposeRunId)
    orchestrator.complete(plannerRun, JSON.stringify({ phases: [{
      id: 'p1', title: '完成交付', objective: '创建 a.html 和 b.md',
      acceptance: [
        { text: 'a.html exists', check: { type: 'file', path: 'a.html' } },
        { text: 'b.md exists', check: { type: 'file', path: 'b.md' } },
      ],
    }] }))

    await goals.tick()
    const state = await goals.status(goal.id)
    assert.equal(state.goal.phases.length, 2)
    assert.ok(state.goal.phases.every(entry => /不要创建 skip\.html/.test(entry.objective)))
    assert.ok(state.goal.phases.every(entry => /不要创建安全审计报告/.test(entry.objective)))
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('keeps a decision phase when the user explicitly requests an independent decision task', async () => {
  const root = await tempRoot('independent-decision')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  const goalText = '前端制作 signup.html；测试创建 test-signup.mjs；文档创建 RELEASE.md；发布准备 build-receipt.txt。'
    + '请把旧入口期限确认作为独立决策任务单独创建会话。'
  try {
    const goal = await goals.create({ goal: goalText, parentSessionId: agent.id })
    await goals.tick()
    const plannerRun = orchestrator.runs.get((await goals.status(goal.id)).goal.decomposeRunId)
    orchestrator.complete(plannerRun, JSON.stringify({ phases: [
      {
        id: 'p1', title: '完成四项交付', objective: '创建 signup.html、test-signup.mjs、RELEASE.md 和 build-receipt.txt',
        acceptance: ['signup.html', 'test-signup.mjs', 'RELEASE.md', 'build-receipt.txt'].map(file => ({
          text: `${file} exists`, check: { type: 'file', path: file },
        })),
      },
      { id: 'p2', title: '独立确认旧入口期限', objective: '询问旧入口保留多久并等待用户选择', acceptance: ['用户已选择'] },
    ] }))

    await goals.tick()
    const state = await goals.status(goal.id)
    assert.equal(state.goal.phases.length, 5)
    assert.equal(state.goal.phases.at(-1).title, '独立确认旧入口期限')
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('folds final verification into the last deliverable and preserves all verification dependencies', async () => {
  const root = await tempRoot('fold-final-verification')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  const goalText = '前端制作 signup.html；测试创建 test-signup.mjs 并验证；文档创建 RELEASE.md；发布准备 build-receipt.txt。'
    + '文档任务在写发布说明前必须先问我“旧版入口保留多久？”，未获答复只暂停文档阶段。'
  try {
    const goal = await goals.create({ goal: goalText, parentSessionId: agent.id })
    await goals.tick()
    const plannerRun = orchestrator.runs.get((await goals.status(goal.id)).goal.decomposeRunId)
    orchestrator.complete(plannerRun, JSON.stringify({ phases: [
      { id: 'p1', title: '实现报名页', objective: '创建 signup.html', acceptance: [{ text: 'signup.html exists', check: { type: 'file', path: 'signup.html' } }] },
      { id: 'p2', title: '编写测试', objective: '创建 test-signup.mjs 并验证', dependsOn: ['p1'], acceptance: [{ text: 'test-signup.mjs exists', check: { type: 'file', path: 'test-signup.mjs' } }] },
      { id: 'p3', title: '确认期限并写文档', objective: '通过 attention 询问旧入口期限后创建 RELEASE.md', acceptance: [{ text: 'RELEASE.md exists', check: { type: 'file', path: 'RELEASE.md' } }] },
      { id: 'p4', title: '生成回执', objective: '创建 build-receipt.txt', depends_on: ['p2'], acceptance: [{ text: 'build-receipt.txt exists', check: { type: 'file', path: 'build-receipt.txt' } }] },
      { id: 'p5', title: '核验四项产物与发布条件', objective: '核验四个产物齐全并复跑测试，将最终验收结果写入 build-receipt.txt', dependsOn: ['p3', 'p4'], acceptance: ['四项产物全部通过验收'] },
    ] }))

    await goals.tick()
    const state = await goals.status(goal.id)
    assert.equal(state.goal.phases.length, 4)
    assert.deepEqual(state.goal.phases.map(entry => entry.id), ['p1', 'p2', 'p3', 'p4'])
    assert.deepEqual(state.goal.phases[3].dependsOn, ['p2', 'p3'])
    assert.match(state.goal.phases[3].objective, /最终验收/)
    assert.match(state.goal.phases[2].objective, /attention/)
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('folding an upstream decision gate into its direct dependent cannot create a dependency cycle', async () => {
  const root = await tempRoot('decision-cycle')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({
      goal: '创建 a.html；创建 b.md。写文件前询问旧版入口保留多久。', parentSessionId: agent.id,
    })
    await goals.tick()
    const plannerRun = orchestrator.runs.get((await goals.status(goal.id)).goal.decomposeRunId)
    orchestrator.complete(plannerRun, JSON.stringify({ phases: [
      { id: 'p1', title: '确认期限', objective: '询问旧版入口保留多久', acceptance: ['用户已选择'] },
      { id: 'p2', title: '创建 b.md', objective: '创建 b.md', dependsOn: ['p1'], acceptance: [{ text: 'b.md exists', check: { type: 'file', path: 'b.md' } }] },
      { id: 'p3', title: '创建 a.html', objective: '创建 a.html', dependsOn: ['p2'], acceptance: [{ text: 'a.html exists', check: { type: 'file', path: 'a.html' } }] },
    ] }))
    await goals.tick()
    const state = await goals.status(goal.id)
    assert.equal(state.goal.status, 'running')
    assert.equal(state.goal.phases.length, 2)
    assert.equal(state.goal.phases.some(item => /^(?:确认|选择|决定)/u.test(item.title)), false)
    assert.match(state.goal.phases[0].objective, /决策门/)
    assert.deepEqual(state.goal.phases[1].dependsOn, ['p1'])
    await goals.tick()
    assert.equal(orchestrator.calls.start.filter(call => call.origin?.role !== 'decompose').length, 1)
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('a decision phase with a file acceptance check is folded without creating an execution phase', async () => {
  const root = await tempRoot('decision-file-check')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({
      goal: '创建 a.html；创建 b.md。询问发布方案选择。', parentSessionId: agent.id,
    })
    await goals.tick()
    const plannerRun = orchestrator.runs.get((await goals.status(goal.id)).goal.decomposeRunId)
    orchestrator.complete(plannerRun, JSON.stringify({ phases: [
      { id: 'p1', title: '完成文件', objective: '创建 a.html 和 b.md', acceptance: [
        { text: 'a exists', check: { type: 'file', path: 'a.html' } },
        { text: 'b exists', check: { type: 'file', path: 'b.md' } },
      ] },
      { id: 'p2', title: '方案决策', objective: '询问发布方案选择', acceptance: [{ text: 'decision recorded', check: { type: 'file', path: 'decision.txt' } }] },
    ] }))
    await goals.tick()
    const state = await goals.status(goal.id)
    assert.equal(state.goal.phases.length, 2)
    assert.equal(state.goal.phases.some(item => item.title === '方案决策'), false)
    assert.match(state.goal.phases.map(item => item.objective).join('；'), /决策门/)
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('a cyclic structured plan enters bounded repair instead of sticking in planning', async () => {
  const root = await tempRoot('cyclic-plan')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({ goal: '创建 a.html；创建 b.md', parentSessionId: agent.id })
    await goals.tick()
    const first = orchestrator.runs.get((await goals.status(goal.id)).goal.decomposeRunId)
    orchestrator.complete(first, JSON.stringify({ phases: [
      { id: 'p1', title: 'A', objective: '创建 a.html', dependsOn: ['p2'], acceptance: ['a'] },
      { id: 'p2', title: 'B', objective: '创建 b.md', dependsOn: ['p1'], acceptance: ['b'] },
    ] }))
    await goals.tick()
    let state = await goals.status(goal.id)
    assert.equal(state.goal.decomposeAttempts, 2)
    assert.ok(state.goal.decomposeRunId)
    orchestrator.complete(orchestrator.runs.get(state.goal.decomposeRunId), 'not a phase plan')
    await goals.tick()
    state = await goals.status(goal.id)
    assert.equal(state.goal.status, 'failed')
    assert.equal(state.goal.stoppedReason.reason, 'decompose-failed')
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('a final-acceptance clause makes the last deliverable wait for all other deliverables', async () => {
  const root = await tempRoot('acceptance-clause')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({ goal: '创建 a.html；创建 b.md。最终验收：两个文件都存在且测试通过。', parentSessionId: agent.id })
    await goals.tick()
    const planner = orchestrator.runs.get((await goals.status(goal.id)).goal.decomposeRunId)
    orchestrator.complete(planner, JSON.stringify({ phases: [
      { id: 'p1', title: 'A', objective: '创建 a.html', acceptance: [{ text: 'a exists', check: { type: 'file', path: 'a.html' } }] },
      { id: 'p2', title: 'B', objective: '创建 b.md', acceptance: [{ text: 'b exists', check: { type: 'file', path: 'b.md' } }] },
    ] }))
    await goals.tick()
    const state = await goals.status(goal.id)
    assert.deepEqual(state.goal.phases[1].dependsOn, ['p1'])
    assert.match(state.goal.phases[1].acceptance.map(item => item.text).join('；'), /最终验收/)
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('a planner that times out and then succeeds is not an infrastructure failure', async () => {
  const root = await tempRoot('planner-recovered')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({ goal: 'one phase', parentSessionId: agent.id, phases: [phase('p1')] })
    await goals.tick()
    const state = await goals.status(goal.id)
    const run = orchestrator.runs.get(state.goal.phases[0].currentRunId)
    run.plan = { mode: 'planned', subtasks: [{ id: 'w1' }] }
    run.subtasks = [{ index: 1, childId: 'child-1', status: 'failed' }]
    run.steps = { planner: { attempts: [
      { attempt: 1, outcome: 'planner-timeout', error: 'planner attempt timed out after 120000ms' },
      { attempt: 2, outcome: 'planned', error: null },
    ] } }
    orchestrator.fail(run, { stop: 'rounds', failed: [{ id: 'a1', why: 'business failure' }] })
    await goals.tick()
    const after = await goals.status(goal.id)
    assert.notEqual(after.goal.phases[0].lastOutcome.failureKind, 'planner-infrastructure')
    assert.equal(after.goal.noProgressAttempts, 1)
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('single-file goals keep constraints and fold a decision gate', async () => {
  const root = await tempRoot('single-file-decision')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({ goal: '创建 a.html；不要创建 skip.html；写文件前询问旧版入口保留多久。', parentSessionId: agent.id })
    await goals.tick()
    const planner = orchestrator.runs.get((await goals.status(goal.id)).goal.decomposeRunId)
    orchestrator.complete(planner, JSON.stringify({ phases: [
      { id: 'p1', title: '创建页面', objective: '创建 a.html', acceptance: [{ text: 'a exists', check: { type: 'file', path: 'a.html' } }] },
      { id: 'p2', title: '确认期限', objective: '询问旧版入口保留多久', acceptance: ['用户已选择'] },
    ] }))
    await goals.tick()
    const state = await goals.status(goal.id)
    assert.equal(state.goal.phases.length, 1, JSON.stringify(state.goal.phases.map(item => ({ title: item.title, objective: item.objective, deliverables: item.deliverables }))))
    assert.match(state.goal.phases[0].objective, /不要创建 skip\.html/)
    assert.match(state.goal.phases[0].objective, /决策门/)
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('separately listed files are not mistaken for negated deliverables', async () => {
  const root = await tempRoot('separate-files')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({ goal: '分别创建 a.html；分别创建 b.md', parentSessionId: agent.id })
    await goals.tick()
    const planner = orchestrator.runs.get((await goals.status(goal.id)).goal.decomposeRunId)
    orchestrator.complete(planner, JSON.stringify({ phases: [{ id: 'p1', title: '完成文件', objective: '创建 a.html 和 b.md', acceptance: ['done'] }] }))
    await goals.tick()
    const state = await goals.status(goal.id)
    assert.equal(state.goal.phases.length, 2)
    assert.deepEqual(state.goal.phases.map(item => item.deliverables), [['a.html'], ['b.md']])
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('a global decision gate blocks every deliverable until it is answered', async () => {
  const root = await tempRoot('global-decision')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({ goal: '创建 a.html；创建 b.md。写文件前询问旧版入口保留多久。', parentSessionId: agent.id })
    await goals.tick()
    const planner = orchestrator.runs.get((await goals.status(goal.id)).goal.decomposeRunId)
    orchestrator.complete(planner, JSON.stringify({ phases: [
      { id: 'p1', title: 'A', objective: '创建 a.html', acceptance: [{ text: 'a exists', check: { type: 'file', path: 'a.html' } }] },
      { id: 'p2', title: 'B', objective: '创建 b.md', acceptance: [{ text: 'b exists', check: { type: 'file', path: 'b.md' } }] },
    ] }))
    await goals.tick()
    const state = await goals.status(goal.id)
    const gate = state.goal.phases.find(item => /决策门/.test(item.objective))
    assert.ok(gate)
    assert.equal(state.goal.phases.filter(item => item !== gate).every(item => item.dependsOn.includes(gate.id)), true)
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('auto-decomposed independent phases receive their session mapping before dispatch', async () => {
  const root = await tempRoot('decompose-sessions')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator, {
    preparePhaseSessions: async goal => goal.phases.length > 1
      ? { p1: agent.id, p2: 'session-phase-2' } : null,
  })
  const goal = await goals.create({ goal: 'do two independent things', parentSessionId: agent.id })
  await goals.tick()
  let state = await goals.status(goal.id)
  orchestrator.complete(orchestrator.runs.get(state.goal.decomposeRunId),
    '```json\n{"phases":[{"id":"p1","title":"one","objective":"first","acceptance":["one done"]},'
    + '{"id":"p2","title":"two","objective":"second","acceptance":["two done"]}]}\n```')

  await goals.tick()
  state = await goals.status(goal.id)
  assert.deepEqual(state.goal.phaseSessionIds, { p1: agent.id, p2: 'session-phase-2' })
})

test('a phase-session preparation failure is persisted instead of replaying decomposition', async () => {
  const root = await tempRoot('decompose-session-failure')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator, {
    preparePhaseSessions: async () => { throw new Error('session create failed') },
  })
  const goal = await goals.create({ goal: 'two things', parentSessionId: agent.id })
  await goals.tick()
  let state = await goals.status(goal.id)
  orchestrator.complete(orchestrator.runs.get(state.goal.decomposeRunId),
    '```json\n{"phases":[{"id":"p1","title":"one","objective":"first","acceptance":["one done"]},'
    + '{"id":"p2","title":"two","objective":"second","acceptance":["two done"]}]}\n```')

  await goals.tick()
  state = await goals.status(goal.id)
  assert.equal(state.goal.status, 'failed')
  assert.equal(state.goal.stoppedReason.reason, 'phase-session-prepare-failed')
  assert.equal(state.goal.decomposeRunId, null)
  const attempts = state.goal.decomposeAttempts
  await goals.tick()
  state = await goals.status(goal.id)
  assert.equal(state.goal.decomposeAttempts, attempts)
})

test('an explicit phase goal is persisted before session preparation can fail', async () => {
  const root = await tempRoot('explicit-session-failure')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator, {
    preparePhaseSessions: async () => { throw new Error('session create failed') },
  })
  const goal = await goals.create({
    goal: 'two explicit phases',
    parentSessionId: agent.id,
    phases: [phase('p1'), phase('p2')],
  })
  const state = await goals.status(goal.id)
  assert.equal(state.goal.status, 'paused')
  assert.match(state.goal.pausedReason, /phase-session-prepare-failed/)
})

test('an unusable phase plan fails after one repair instead of looping', async () => {
  const root = await tempRoot('decompose-fail')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  const goal = await goals.create({ goal: 'unplannable', parentSessionId: agent.id })
  await goals.tick()
  let state = await goals.status(goal.id)
  orchestrator.complete(orchestrator.runs.get(state.goal.decomposeRunId), 'not json at all')
  await goals.tick()
  state = await goals.status(goal.id)
  assert.equal(state.goal.decomposeAttempts, 2)
  orchestrator.complete(orchestrator.runs.get(state.goal.decomposeRunId), 'still not json')
  await goals.tick()
  state = await goals.status(goal.id)
  assert.equal(state.goal.status, 'failed')
  assert.equal(state.goal.stoppedReason.reason, 'decompose-failed')
  assert.equal(orchestrator.calls.start.filter(args => args.mode === 'direct').length, 2)
})

test('a valid second repair plan is accepted instead of failing by attempt count', async () => {
  const root = await tempRoot('valid-second-repair')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({ goal: '创建 a.html；创建 b.md', parentSessionId: agent.id })
    await goals.tick()
    let state = await goals.status(goal.id)
    orchestrator.complete(orchestrator.runs.get(state.goal.decomposeRunId), JSON.stringify({ phases: [
      { id: 'p1', title: 'A', objective: '创建 a.html', dependsOn: ['p2'], acceptance: ['a'] },
      { id: 'p2', title: 'B', objective: '创建 b.md', dependsOn: ['p1'], acceptance: ['b'] },
    ] }))
    await goals.tick()
    state = await goals.status(goal.id)
    assert.equal(state.goal.decomposeAttempts, 2)
    orchestrator.complete(orchestrator.runs.get(state.goal.decomposeRunId), JSON.stringify({ phases: [
      { id: 'p1', title: 'A', objective: '创建 a.html', acceptance: ['a'] },
      { id: 'p2', title: 'B', objective: '创建 b.md', acceptance: ['b'] },
    ] }))
    await goals.tick()
    state = await goals.status(goal.id)
    assert.equal(state.goal.status, 'running')
    assert.equal(state.goal.phases.length, 2)
    assert.equal(state.goal.decomposeRunId, null)
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('a failed goal write after planner dispatch reuses the persisted run', async () => {
  const root = await tempRoot('planner-dispatch-write-retry')
  const orchestrator = fakeOrchestrator()
  const errors = []
  const goals = await manager(root, orchestrator, { log: message => errors.push(message) })
  try {
    const goal = await goals.create({ goal: '创建 a.html', parentSessionId: agent.id })
    const write = goals.store.write.bind(goals.store)
    let failOnce = true
    goals.store.write = async value => {
      if (failOnce && value.decomposeRunId) {
        failOnce = false
        throw new Error('simulated goal write failure')
      }
      return write(value)
    }
    await goals.tick()
    assert.ok(errors.some(message => /simulated goal write failure/.test(message)))
    await goals.tick()
    const state = await goals.status(goal.id)
    assert.equal(state.goal.decomposeAttempts, 1)
    assert.equal(state.goal.decomposeRunId, 'r-1')
    assert.equal(orchestrator.runs.size, 1, 'the retry must not create a second planner run')
    assert.equal(orchestrator.calls.start.length, 2, 'the retry may re-issue the idempotent dispatch')
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('a second interrupted planner that cannot resume fails without a third start', async () => {
  const root = await tempRoot('second-planner-resume-failure')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({ goal: 'unplannable', parentSessionId: agent.id })
    await goals.tick()
    let state = await goals.status(goal.id)
    orchestrator.complete(orchestrator.runs.get(state.goal.decomposeRunId), 'not json')
    await goals.tick()
    state = await goals.status(goal.id)
    const second = orchestrator.runs.get(state.goal.decomposeRunId)
    second.status = 'interrupted'
    second.ownerLost = true
    await goals.tick()
    state = await goals.status(goal.id)
    assert.equal(state.goal.status, 'failed')
    assert.match(state.goal.stoppedReason.detail, /无法恢复/)
    await goals.tick()
    assert.equal(orchestrator.calls.start.length, 2)
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('a folded verification phase keeps machine checks with unique acceptance ids', async () => {
  const root = await tempRoot('verification-acceptance-merge')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({ goal: '创建 a.html；最终验收 a.html 可打开', parentSessionId: agent.id })
    await goals.tick()
    const state = await goals.status(goal.id)
    orchestrator.complete(orchestrator.runs.get(state.goal.decomposeRunId), JSON.stringify({ phases: [
      { id: 'p1', title: 'A', objective: '创建 a.html', acceptance: [{ id: 'a1', text: 'a 存在', check: { type: 'file', path: 'a.html' } }, '发布报告已完成'] },
      { id: 'p2', title: '最终验收', objective: '验收所有产物', acceptance: [
        { id: 'a1', text: '发布报告已完成', check: { type: 'command', command: 'node -e "process.exit(0)"' } },
        { id: 'a2', text: '验收文件存在', check: { type: 'file', path: 'acceptance.txt' } },
      ] },
    ] }))
    await goals.tick()
    const planned = await goals.status(goal.id)
    assert.equal(planned.goal.phases.length, 1, JSON.stringify({ status: planned.goal.status, reason: planned.goal.stoppedReason, events: planned.goal.events?.slice(-4) }))
    const acceptance = planned.goal.phases[0].acceptance
    assert.ok(acceptance.some(item => item.check?.path === 'acceptance.txt'))
    assert.ok(acceptance.some(item => item.text === '发布报告已完成' && item.check?.type === 'command'), 'a machine check must replace the same text-only criterion')
    assert.equal(new Set(acceptance.map(item => item.id)).size, acceptance.length)
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('a mixed file and non-file phase splits without duplicating or losing work', async () => {
  const root = await tempRoot('mixed-deliverables')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({ goal: '创建 signup.html 并输出发布报告；创建 test-signup.mjs', parentSessionId: agent.id })
    await goals.tick()
    const state = await goals.status(goal.id)
    orchestrator.complete(orchestrator.runs.get(state.goal.decomposeRunId), JSON.stringify({ phases: [
      { id: 'p1', title: '前端', objective: '创建 signup.html 并输出发布报告', acceptance: [{ text: 'signup.html 存在', check: { type: 'file', path: 'signup.html' } }] },
      { id: 'p2', title: '测试', objective: '创建 test-signup.mjs', acceptance: [{ text: 'test-signup.mjs 存在', check: { type: 'file', path: 'test-signup.mjs' } }] },
    ] }))
    await goals.tick()
    const planned = await goals.status(goal.id)
    assert.equal(planned.goal.phases.length, 3)
    assert.deepEqual(planned.goal.phases.filter(item => item.deliverables.includes('signup.html')).length, 1)
    const report = planned.goal.phases.find(item => /发布报告/.test(item.objective) && !item.deliverables.includes('signup.html'))
    assert.ok(report, 'the non-file deliverable must survive the split')
    assert.doesNotMatch(report.objective, /signup\.html/)
    assert.ok(report.acceptance.every(item => item.check?.path !== 'signup.html'))
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('repeated non-file work in mixed planner phases is deduplicated', async () => {
  const root = await tempRoot('mixed-deliverable-dedupe')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({ goal: '创建 a.html；创建 b.md；输出一份发布报告', parentSessionId: agent.id })
    await goals.tick()
    const state = await goals.status(goal.id)
    orchestrator.complete(orchestrator.runs.get(state.goal.decomposeRunId), JSON.stringify({ phases: [
      { id: 'p1', title: 'A', objective: '创建 a.html 并输出发布报告', acceptance: ['a'] },
      { id: 'p2', title: 'B', objective: '创建 b.md 并输出发布报告', acceptance: ['b'] },
    ] }))
    await goals.tick()
    const planned = await goals.status(goal.id)
    assert.equal(planned.goal.phases.length, 3)
    assert.equal(planned.goal.phases.filter(item => /发布报告/.test(item.objective)).length, 1)
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('English mixed objectives keep one non-file report deliverable', async () => {
  const root = await tempRoot('english-mixed-deliverable')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({ goal: 'Create a.html and output a release report; create b.md', parentSessionId: agent.id })
    await goals.tick()
    const state = await goals.status(goal.id)
    orchestrator.complete(orchestrator.runs.get(state.goal.decomposeRunId), JSON.stringify({ phases: [
      { id: 'p1', title: 'A', objective: 'Create a.html and output a release report', acceptance: ['a'] },
      { id: 'p2', title: 'B', objective: 'Create b.md', acceptance: ['b'] },
    ] }))
    await goals.tick()
    const planned = await goals.status(goal.id)
    assert.equal(planned.goal.phases.length, 3)
    assert.equal(planned.goal.phases.filter(item => /release report/i.test(item.objective)).length, 1)
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('splitting a file phase preserves its command acceptance', async () => {
  const root = await tempRoot('mixed-command-acceptance')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({ goal: '创建 a.html 并运行 npm test', parentSessionId: agent.id })
    await goals.tick()
    const state = await goals.status(goal.id)
    orchestrator.complete(orchestrator.runs.get(state.goal.decomposeRunId), JSON.stringify({ phases: [
      { id: 'p1', title: '页面', objective: '创建 a.html 并运行 npm test', acceptance: [
        { text: 'a.html 存在', check: { type: 'file', path: 'a.html' } },
        { text: 'a.html 的测试通过', check: { type: 'command', command: 'npm test' } },
      ] },
    ] }))
    await goals.tick()
    const planned = await goals.status(goal.id)
    assert.equal(planned.goal.phases.length, 1)
    assert.ok(planned.goal.phases[0].acceptance.some(item => item.check?.type === 'command' && item.check.command === 'npm test'))
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('a separate command phase survives file splitting with acceptanceConditions', async () => {
  const root = await tempRoot('separate-command-phase')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({ goal: '创建 a.html 并运行 npm test', parentSessionId: agent.id })
    await goals.tick()
    const state = await goals.status(goal.id)
    orchestrator.complete(orchestrator.runs.get(state.goal.decomposeRunId), JSON.stringify({ phases: [
      { id: 'p1', title: '页面', objective: '创建 a.html', acceptance: [{ text: 'a.html 存在', check: { type: 'file', path: 'a.html' } }] },
      { id: 'p2', title: '测试', objective: '运行 npm test', acceptanceConditions: [{ text: '测试通过', check: { type: 'command', command: 'npm test' } }] },
    ] }))
    await goals.tick()
    const planned = await goals.status(goal.id)
    assert.equal(planned.goal.phases.length, 2)
    assert.ok(planned.goal.phases.some(item => item.acceptance.some(check => check.check?.command === 'npm test')))
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('command acceptance preserves an existing legal phase order', async () => {
  const root = await tempRoot('command-phase-order')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({ goal: '创建 a.html 并运行 npm test；创建 b.md', parentSessionId: agent.id })
    await goals.tick()
    const state = await goals.status(goal.id)
    orchestrator.complete(orchestrator.runs.get(state.goal.decomposeRunId), JSON.stringify({ phases: [
      { id: 'p1', title: '页面', objective: '创建 a.html 并运行 npm test', acceptance: [
        { text: 'a.html 存在', check: { type: 'file', path: 'a.html' } },
        { text: '测试通过', check: { type: 'command', command: 'npm test' } },
      ] },
      { id: 'p2', title: '文档', objective: '创建 b.md', dependsOn: ['p1'], acceptance: [{ text: 'b.md 存在', check: { type: 'file', path: 'b.md' } }] },
    ] }))
    await goals.tick()
    const planned = await goals.status(goal.id)
    const a = planned.goal.phases.find(item => item.deliverables.includes('a.html'))
    const b = planned.goal.phases.find(item => item.deliverables.includes('b.md'))
    assert.ok(a.acceptance.some(item => item.check?.command === 'npm test'))
    assert.ok(b.dependsOn.includes(a.id), 'the original legal order must survive command preservation')
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('an empty acceptance array still falls back to acceptanceConditions', async () => {
  const root = await tempRoot('empty-acceptance-alias')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({ goal: '创建 a.html 并运行 npm test', parentSessionId: agent.id })
    await goals.tick()
    const state = await goals.status(goal.id)
    orchestrator.complete(orchestrator.runs.get(state.goal.decomposeRunId), JSON.stringify({ phases: [
      { id: 'p1', title: '页面', objective: '创建 a.html 并运行 npm test', acceptance: [],
        acceptanceConditions: [{ text: '测试通过', check: { type: 'command', command: 'npm test' } }] },
    ] }))
    await goals.tick()
    const planned = await goals.status(goal.id)
    assert.ok(planned.goal.phases[0].acceptance.some(item => item.check?.command === 'npm test'))
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('a multi-file source runs command acceptance after every split file', async () => {
  const root = await tempRoot('multi-file-command-phase')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({ goal: '创建 a.html 和 b.md 并运行 npm test', parentSessionId: agent.id })
    await goals.tick()
    const state = await goals.status(goal.id)
    orchestrator.complete(orchestrator.runs.get(state.goal.decomposeRunId), JSON.stringify({ phases: [
      { id: 'p1', title: '文件', objective: '创建 a.html 和 b.md 并运行 npm test', acceptance: [
        { text: 'a.html 存在', check: { type: 'file', path: 'a.html' } },
        { text: 'b.md 存在', check: { type: 'file', path: 'b.md' } },
        { text: '测试通过', check: { type: 'command', command: 'npm test' } },
      ] },
    ] }))
    await goals.tick()
    const planned = await goals.status(goal.id)
    assert.equal(planned.goal.phases.length, 3)
    const command = planned.goal.phases.find(item => item.acceptance.some(entry => entry.check?.command === 'npm test'))
    const files = planned.goal.phases.filter(item => item.deliverables.length > 0)
    assert.ok(command && files.length === 2)
    assert.deepEqual([...command.dependsOn].sort(), files.map(item => item.id).sort())
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('final acceptance uses the terminal command phase without creating a cycle', async () => {
  const root = await tempRoot('command-final-acceptance')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({ goal: '创建 a.html 和 b.md 并运行 npm test；最终验收所有产物', parentSessionId: agent.id })
    await goals.tick()
    const state = await goals.status(goal.id)
    orchestrator.complete(orchestrator.runs.get(state.goal.decomposeRunId), JSON.stringify({ phases: [
      { id: 'p1', title: '文件', objective: '创建 a.html 和 b.md 并运行 npm test', acceptance: [
        { text: 'a.html 存在', check: { type: 'file', path: 'a.html' } },
        { text: 'b.md 存在', check: { type: 'file', path: 'b.md' } },
        { text: '测试通过', check: { type: 'command', command: 'npm test' } },
      ] },
    ] }))
    await goals.tick()
    const planned = await goals.status(goal.id)
    const command = planned.goal.phases.find(item => item.acceptance.some(entry => entry.check?.command === 'npm test'))
    assert.match(command.objective, /最终验收/)
    assert.ok(command.dependsOn.includes(planned.goal.phases.find(item => item.deliverables.includes('a.html')).id))
    assert.ok(command.dependsOn.includes(planned.goal.phases.find(item => item.deliverables.includes('b.md')).id))
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('a split command phase keeps its downstream deliverable acyclic', async () => {
  const root = await tempRoot('command-split-downstream')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({ goal: '创建 a.html 和 b.md 并运行 npm test；创建 c.md；最终验收所有产物', parentSessionId: agent.id })
    await goals.tick()
    const state = await goals.status(goal.id)
    orchestrator.complete(orchestrator.runs.get(state.goal.decomposeRunId), JSON.stringify({ phases: [
      { id: 'p1', title: '文件', objective: '创建 a.html 和 b.md 并运行 npm test', acceptance: [
        { text: 'a.html 存在', check: { type: 'file', path: 'a.html' } },
        { text: 'b.md 存在', check: { type: 'file', path: 'b.md' } },
        { text: '测试通过', check: { type: 'command', command: 'npm test' } },
      ] },
      { id: 'p2', title: '后续', objective: '创建 c.md', dependsOn: ['p1'], acceptance: [{ text: 'c.md 存在', check: { type: 'file', path: 'c.md' } }] },
    ] }))
    await goals.tick()
    const planned = await goals.status(goal.id)
    assert.equal(planned.goal.status, 'running')
    assert.equal(planned.goal.phases.length, 4)
    const command = planned.goal.phases.find(item => item.acceptance.some(entry => entry.check?.command === 'npm test'))
    const downstream = planned.goal.phases.find(item => item.deliverables.includes('c.md'))
    assert.ok(downstream.dependsOn.includes(command.id))
    assert.match(downstream.objective, /最终验收/)
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('a folded decision gate inherits its upstream dependencies', async () => {
  const root = await tempRoot('decision-upstream-dependency')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({ goal: '创建 a.html；创建 b.md 前询问保留多久', parentSessionId: agent.id })
    await goals.tick()
    const state = await goals.status(goal.id)
    orchestrator.complete(orchestrator.runs.get(state.goal.decomposeRunId), JSON.stringify({ phases: [
      { id: 'p1', title: 'A', objective: '创建 a.html', acceptance: [{ text: 'a.html 存在', check: { type: 'file', path: 'a.html' } }] },
      { id: 'p2', title: '决策', objective: '询问保留多久', dependsOn: ['p1'], acceptance: ['已选择'] },
      { id: 'p3', title: 'B', objective: '创建 b.md', dependsOn: ['p2'], acceptance: [{ text: 'b.md 存在', check: { type: 'file', path: 'b.md' } }] },
    ] }))
    await goals.tick()
    const planned = await goals.status(goal.id)
    const a = planned.goal.phases.find(item => item.deliverables.includes('a.html'))
    const b = planned.goal.phases.find(item => item.deliverables.includes('b.md'))
    assert.ok(b.dependsOn.includes(a.id), 'the folded gate must not let the downstream deliverable outrun its upstream')
    assert.match(b.objective, /决策门/)
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('file ownership recognizes acceptanceConditions checks', async () => {
  const root = await tempRoot('acceptance-conditions-file-owner')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({ goal: '创建 a.html 并运行 npm test', parentSessionId: agent.id })
    await goals.tick()
    const state = await goals.status(goal.id)
    orchestrator.complete(orchestrator.runs.get(state.goal.decomposeRunId), JSON.stringify({ phases: [
      { id: 'p1', title: '测试', objective: '运行 npm test', acceptance: [], acceptanceConditions: [
        { text: 'a.html 存在', check: { type: 'file', path: 'a.html' } },
        { text: '测试通过', check: { type: 'command', command: 'npm test' } },
      ] },
    ] }))
    await goals.tick()
    const planned = await goals.status(goal.id)
    assert.equal(planned.goal.phases.length, 1)
    assert.deepEqual(planned.goal.phases[0].deliverables, ['a.html'])
    assert.ok(planned.goal.phases[0].acceptance.some(item => item.check?.command === 'npm test'))
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('explicit phases also fall back from empty acceptance to acceptanceConditions', async () => {
  const root = await tempRoot('explicit-empty-acceptance-alias')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({ goal: '创建 a.html 并运行 npm test', parentSessionId: agent.id,
      phases: [{ id: 'p1', title: '页面', objective: '创建 a.html 并运行 npm test', acceptance: [],
        acceptanceConditions: [{ text: '测试通过', check: { type: 'command', command: 'npm test' } }] }] })
    const state = await goals.status(goal.id)
    assert.ok(state.goal.phases[0].acceptance.some(item => item.check?.command === 'npm test'))
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('distinct English report deliverables are not merged', async () => {
  const root = await tempRoot('english-report-distinction')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({ goal: 'Create a.html and output a security audit report; create b.md and output a deployment report', parentSessionId: agent.id })
    await goals.tick()
    const state = await goals.status(goal.id)
    orchestrator.complete(orchestrator.runs.get(state.goal.decomposeRunId), JSON.stringify({ phases: [
      { id: 'p1', title: 'A', objective: 'Create a.html and output a security audit report', acceptance: ['a'] },
      { id: 'p2', title: 'B', objective: 'Create b.md and output a deployment report', acceptance: ['b'] },
    ] }))
    await goals.tick()
    const planned = await goals.status(goal.id)
    assert.equal(planned.goal.phases.length, 4)
    assert.ok(planned.goal.phases.some(item => /security audit report/i.test(item.objective)))
    assert.ok(planned.goal.phases.some(item => /deployment report/i.test(item.objective)))
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('year-qualified English reports remain distinct', async () => {
  const root = await tempRoot('english-report-years')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({ goal: 'Create a.html and output a 2026 security audit report; create b.md and output a 2027 security audit report', parentSessionId: agent.id })
    await goals.tick()
    const state = await goals.status(goal.id)
    orchestrator.complete(orchestrator.runs.get(state.goal.decomposeRunId), JSON.stringify({ phases: [
      { id: 'p1', title: 'A', objective: 'Create a.html and output a 2026 security audit report', acceptance: ['a'] },
      { id: 'p2', title: 'B', objective: 'Create b.md and output a 2027 security audit report', acceptance: ['b'] },
    ] }))
    await goals.tick()
    const planned = await goals.status(goal.id)
    assert.equal(planned.goal.phases.length, 4)
    assert.ok(planned.goal.phases.some(item => /2026 security audit report/i.test(item.objective)))
    assert.ok(planned.goal.phases.some(item => /2027 security audit report/i.test(item.objective)))
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('a reused decision key answers both real parallel runs in one call', async () => {
  const root = await tempRoot('parallel-decision-binding')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({ goal: 'two parallel decisions', parentSessionId: agent.id,
      maxParallelPhases: 2, phases: [phase('p1'), phase('p2')] })
    await goals.tick()
    let state = await goals.status(goal.id)
    const runs = state.goal.phases.map(item => orchestrator.runs.get(item.currentRunId))
    for (const run of runs) {
      run.attention.items.push({ id: 'q1', source: 'worker', question: 'Launch date?', key: 'launch-date' })
      run.status = 'completed'
      run.goalMode.achieved = false
    }
    await goals.tick()
    state = await goals.status(goal.id)
    assert.equal(state.goal.decisions.length, 1)
    const decision = state.goal.decisions[0]
    assert.ok(decision.linked?.some(link => link.runId === runs[1].id && link.attentionId === 'q1'))
    await goals.answer(goal.id, decision.id, 'answer', { note: 'Saturday', parent: agent })
    assert.ok(orchestrator.calls.answer.some(call => call.runId === runs[0].id && call.text === 'Saturday'))
    assert.ok(orchestrator.calls.answer.some(call => call.runId === runs[1].id && call.text === 'Saturday'))
    state = await goals.status(goal.id)
    assert.ok(state.goal.decisions[0].linked.every(link => link.settledReason !== 'stale'))
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('URLs are not files while quoted extensionless deliverables are recognized', async () => {
  const root = await tempRoot('file-reference-classification')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({ goal: '访问 https://example.com，并创建 `README` 文件', parentSessionId: agent.id })
    await goals.tick()
    const state = await goals.status(goal.id)
    orchestrator.complete(orchestrator.runs.get(state.goal.decomposeRunId), JSON.stringify({ phases: [
      { id: 'p1', title: '访问', objective: '访问 https://example.com', acceptance: ['访问完成'] },
      { id: 'p2', title: '说明', objective: '创建 README 文件', acceptance: ['README 存在'] },
    ] }))
    await goals.tick()
    const planned = await goals.status(goal.id)
    assert.equal(planned.goal.phases.length, 1)
    assert.deepEqual(planned.goal.phases[0].deliverables, ['README'])
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('arbitrary URL suffixes are ignored while slash paths remain file deliverables', async () => {
  const root = await tempRoot('url-suffix-file-path')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({ goal: '访问 https://example.design；修改 docs/report.ai', parentSessionId: agent.id })
    await goals.tick()
    const state = await goals.status(goal.id)
    orchestrator.complete(orchestrator.runs.get(state.goal.decomposeRunId), JSON.stringify({ phases: [
      { id: 'p1', title: '访问', objective: '访问 https://example.design', acceptance: ['访问完成'] },
      { id: 'p2', title: '文档', objective: '修改 docs/report.ai', acceptance: ['docs/report.ai 已修改'] },
    ] }))
    await goals.tick()
    const planned = await goals.status(goal.id)
    assert.equal(planned.goal.phases.length, 1)
    assert.deepEqual(planned.goal.phases[0].deliverables, ['docs/report.ai'])
  } finally {
    goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('cancel stops the goal and its active phase runs', async () => {
  const root = await tempRoot('cancel')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  const goal = await goals.create({
    goal: 'cancel me',
    parentSessionId: agent.id,
    phases: [phase('p1')],
  })
  await goals.tick()
  const state = await goals.status(goal.id)
  const runId = state.goal.phases[0].currentRunId
  await goals.cancel(goal.id)
  const after = await goals.status(goal.id)
  assert.equal(after.goal.status, 'cancelled')
  assert.deepEqual(orchestrator.calls.cancel, [runId])
})

test('a summary session reuses the answer of the decision the execution session already settled', async () => {
  const root = await tempRoot('decision-reuse')
  const orchestrator = fakeOrchestrator()
  let goals = await manager(root, orchestrator)
  const attention = (id, question, key) => ({ id, source: 'subtask-1', question,
    options: ['周六下午', '周日晚上'], ...(key ? { key } : {}) })
  try {
    const goal = await goals.create({
      goal: 'playtest and camera', parentSessionId: agent.id,
      phases: [phase('p1'), phase('p2', { dependsOn: ['p1'] })],
    })
    await goals.tick()
    let state = await goals.status(goal.id)
    const p1run = orchestrator.runs.get(state.goal.phases[0].currentRunId)
    p1run.attention.items.push(attention('q1', '你能参加哪一个试玩时间？', 'playtest-time'))
    p1run.status = 'completed'
    p1run.goalMode.achieved = false
    await goals.tick()
    state = await goals.status(goal.id)
    assert.equal(state.goal.phases[0].status, 'needs-decision')
    assert.equal(state.goal.decisions.length, 1)
    await goals.answer(goal.id, state.goal.decisions[0].id, 'answer', { note: '周六下午可以' })
    orchestrator.complete(p1run, '镜头改法和复验清单')

    await goals.tick()
    state = await goals.status(goal.id)
    assert.equal(state.goal.phases[0].status, 'completed')
    assert.equal(state.goal.phases[1].status, 'running')
    const p2run = orchestrator.runs.get(state.goal.phases[1].currentRunId)
    p2run.attention.items.push(attention('q1', '试玩安排选哪个时间？', 'playtest-time'))
    p2run.status = 'completed'
    p2run.goalMode.achieved = false

    await goals.tick()
    state = await goals.status(goal.id)
    assert.equal(state.goal.decisions.length, 1, 'the later session must not open a second card')
    assert.equal(state.goal.phases[1].status, 'running')
    assert.ok(orchestrator.calls.answer.some(call => call.runId === p2run.id && call.attentionId === 'q1'
      && call.text === '周六下午可以'), 'the settled answer must reach the summary run')
    await goals.close()

    goals = await manager(root, orchestrator)
    state = await goals.status(goal.id)
    assert.equal(state.goal.decisions.length, 1, 'the one card and its answer survive a restart')
    assert.equal(state.goal.decisions[0].answerText, '周六下午可以')
  } finally {
    await goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('a completed phase keeps its concrete conclusion for the chat receipt across a restart', async () => {
  const root = await tempRoot('phase-summary')
  const orchestrator = fakeOrchestrator()
  let goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({ goal: 'tower defense', parentSessionId: agent.id, phases: [phase('p1')] })
    await goals.tick()
    let state = await goals.status(goal.id)
    const run = orchestrator.runs.get(state.goal.phases[0].currentRunId)
    orchestrator.complete(run, [
      '把镜头切到敌人来的一侧，并在门口留 1.5 秒空镜。',
      '',
      '复验清单：',
      '- 门口视角能看清来袭方向',
      '- 空格镜头不再贴脸',
    ].join('\n'))
    await goals.tick()
    state = await goals.status(goal.id)
    assert.equal(state.goal.phases[0].status, 'completed')
    assert.match(state.goal.phases[0].summary, /门口留 1\.5 秒空镜/)
    assert.match(state.goal.phases[0].summary, /复验清单/)
    assert.doesNotMatch(state.goal.phases[0].summary, /```/)
    await goals.close()

    goals = await manager(root, orchestrator)
    state = await goals.status(goal.id)
    assert.match(state.goal.phases[0].summary, /复验清单/, 'the conclusion must survive a restart')
  } finally {
    await goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('the planner is told what the conversation already answered, so it is not planned again', async () => {
  const root = await tempRoot('delivered-reply')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  const dinner = '今晚三个人可以点清蒸鲈鱼、番茄炒蛋、蒜蓉西兰花，再加一个冬瓜排骨汤，人均大约八十。'
  try {
    const goal = await goals.create({
      goal: '把塔防门口镜头改清楚，晚饭也帮我配一下', parentSessionId: agent.id, deliveredReply: dinner,
    })
    await goals.tick()
    const planning = orchestrator.calls.start[0]
    assert.ok(planning, 'planning must start')
    assert.match(planning.goal, /清蒸鲈鱼/, 'the delivered answer must reach the planner')
    assert.match(planning.goal, /规划前已在对话中直接回答/)
    // The planner drops the dinner phase only because it was told the dinner
    // answer already reached the conversation.
    const plan = planning.goal.includes('清蒸鲈鱼')
      ? [{ id: 'p1', title: '镜头方案', objective: '改镜头', acceptance: ['镜头通过'] }]
      : [{ id: 'p1', title: '镜头方案', objective: '改镜头', acceptance: ['镜头通过'] },
          { id: 'p2', title: '晚饭搭配', objective: '配菜', acceptance: ['配好'] }]
    orchestrator.complete([...orchestrator.runs.values()].at(-1), JSON.stringify({ phases: plan }))
    await goals.tick()
    const state = await goals.status(goal.id)
    assert.deepEqual(state.goal.phases.map(item => item.id), ['p1'], 'the delivered dinner must not become a phase')
  } finally {
    await goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('two parallel sessions asking different decisions with equal options keep two cards', async () => {
  const root = await tempRoot('decision-separation')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  const attention = (id, question) => ({ id, source: 'worker', question, options: ['是', '否'] })
  try {
    const goal = await goals.create({ goal: 'date and audience', parentSessionId: agent.id,
      phases: [phase('p1'), phase('p2')] })
    await goals.tick()
    let state = await goals.status(goal.id)
    const p1run = orchestrator.runs.get(state.goal.phases[0].currentRunId)
    const p2run = orchestrator.runs.get(state.goal.phases[1].currentRunId)
    p1run.attention.items.push(attention('q1', '试玩日期要不要定在周六？'))
    p2run.attention.items.push(attention('q1', '发布说明要不要只给团队看？'))
    for (const run of [p1run, p2run]) {
      run.status = 'completed'
      run.goalMode.achieved = false
    }

    // The first tick parks the goal on p1's question; the next one still
    // watches the other in-flight phase.
    await goals.tick()
    await goals.tick()
    state = await goals.status(goal.id)
    assert.equal(state.goal.decisions.length, 2, 'a shared 是/否 option set is not one decision')
    const first = state.goal.decisions[0]
    const second = state.goal.decisions[1]
    await goals.answer(goal.id, first.id, 'answer', { note: '定在周六' })

    assert.ok(orchestrator.calls.answer.some(call => call.runId === p1run.id && call.attentionId === 'q1'))
    assert.ok(!orchestrator.calls.answer.some(call => call.runId === p2run.id),
      'the other decision must not receive this answer')
    state = await goals.status(goal.id)
    assert.equal(state.goal.decisions.find(item => item.id === second.id).answer, null)
  } finally {
    await goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('a stale binding never hands the old answer to a new question', async () => {
  const root = await tempRoot('decision-stale-link')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({ goal: 'one playtime question', parentSessionId: agent.id, phases: [phase('p1')] })
    await goals.tick()
    let state = await goals.status(goal.id)
    const p1run = orchestrator.runs.get(state.goal.phases[0].currentRunId)
    p1run.attention.items.push({
      id: 'q1', source: 'worker', question: '你能参加哪一个试玩时间？', options: ['是', '否'],
      key: `${p1run.id.toLowerCase()}:q1`,
    })
    p1run.status = 'completed'
    p1run.goalMode.achieved = false
    await goals.tick()
    state = await goals.status(goal.id)
    const decision = state.goal.decisions[0]

    // That session restarted and now waits on a different question. The card is
    // bound to q1, so its answer must not land on the new one.
    p1run.attention.items = [{
      id: 'q9', source: 'worker', question: '发布说明用哪种口吻？', options: ['是', '否'],
      key: `${p1run.id.toLowerCase()}:q9`,
    }]
    await assert.rejects(goals.answer(goal.id, decision.id, 'answer', { note: '周六下午可以' }),
      /no longer waiting/)
    assert.ok(!orchestrator.calls.answer.some(call => call.attentionId === 'q9'),
      'a stale binding must not answer the new question')
    state = await goals.status(goal.id)
    assert.equal(state.goal.phases[0].status, 'needs-decision')
  } finally {
    await goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('an out-of-scope citation keeps its own card and never receives the answer', async () => {
  const root = await tempRoot('runtime-key-scope')
  const orchestrator = fakeOrchestrator()
  let goals = await manager(root, orchestrator)
  const runtimeKey = (runId, id = 'q1') => `${runId.toLowerCase()}:${id}`
  try {
    const goal = await goals.create({
      goal: 'playtest, briefing and release', parentSessionId: agent.id, maxParallelPhases: 3,
      phases: [phase('p1'), phase('p2'), phase('p3')],
    })
    await goals.tick()
    let state = await goals.status(goal.id)
    const p1run = orchestrator.runs.get(state.goal.phases[0].currentRunId)
    const p2run = orchestrator.runs.get(state.goal.phases[1].currentRunId)
    const p3run = orchestrator.runs.get(state.goal.phases[2].currentRunId)
    // The execution session asks naturally; the orchestrator registers the key.
    p1run.attention.items.push({
      id: 'q1', source: 'subtask-1', question: '试玩定在周六还是周日？', options: ['周六', '周日'], key: runtimeKey(p1run.id),
    })
    p1run.status = 'completed'
    p1run.goalMode.achieved = false
    await goals.tick()
    state = await goals.status(goal.id)
    assert.equal(state.goal.decisions.length, 1)
    const privateKey = state.goal.decisions[0].key
    assert.equal(privateKey, runtimeKey(p1run.id), 'the runtime key is persisted with the card')

    // The host restarts before the other sessions ask anything.
    await goals.close()
    goals = await manager(root, orchestrator)

    // p2 and p3 do not depend on p1. Even a well-formed citation of p1's
    // registered key (or an unknown one) must stay independent and must never
    // receive p1's private answer.
    p2run.attention.items.push({
      id: 'q1', source: 'subtask-2', question: '试玩安排选哪个时间？', options: ['周六', '周日'],
      key: runtimeKey(p2run.id), refKey: privateKey,
    })
    p3run.attention.items.push({
      id: 'q1', source: 'subtask-3', question: '发布说明要不要只给团队看？', options: ['是', '否'],
      key: runtimeKey(p3run.id), refKey: 'missing-key',
    })
    for (const run of [p2run, p3run]) {
      run.status = 'completed'
      run.goalMode.achieved = false
    }
    await goals.tick()
    state = await goals.status(goal.id)
    assert.equal(state.goal.decisions.length, 3, 'out-of-scope and unknown citations stay independent')
    const privateCard = state.goal.decisions.find(item => item.key === privateKey)
    assert.equal(privateCard.linked, undefined, 'no unrelated session is bound to the private card')
    assert.equal(state.goal.decisions.find(item => item.phaseId === 'p2').key, runtimeKey(p2run.id),
      'an out-of-scope citation is not trusted as identity')
    assert.equal(state.goal.decisions.find(item => item.phaseId === 'p3').key, runtimeKey(p3run.id))

    await goals.answer(goal.id, privateCard.id, 'answer', { note: '定在周六' })
    assert.ok(orchestrator.calls.answer.some(call => call.runId === p1run.id && call.attentionId === 'q1'))
    assert.ok(!orchestrator.calls.answer.some(call => call.runId === p2run.id),
      'the out-of-scope session must not receive this answer')
    assert.ok(!orchestrator.calls.answer.some(call => call.runId === p3run.id),
      'the unknown citation must not receive this answer')

    await goals.close()
    goals = await manager(root, orchestrator)
    state = await goals.status(goal.id)
    assert.equal(state.goal.decisions.length, 3, 'the isolation survives a restart')
    assert.equal(state.goal.decisions.find(item => item.key === privateKey).answerText, '定在周六')
  } finally {
    await goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('a private answer never reaches a phase outside its dependency chain', async () => {
  const root = await tempRoot('decision-phase-scope')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  const runtimeKey = (runId, id = 'q1') => `${runId.toLowerCase()}:${id}`
  try {
    // p3 waits on p2 only; p1 is not its prerequisite.
    const goal = await goals.create({
      goal: 'playtest and release notes', parentSessionId: agent.id, maxParallelPhases: 2,
      phases: [phase('p1'), phase('p2'), phase('p3', { dependsOn: ['p2'] })],
    })
    await goals.tick()
    let state = await goals.status(goal.id)
    const p1run = orchestrator.runs.get(state.goal.phases[0].currentRunId)
    const p2run = orchestrator.runs.get(state.goal.phases[1].currentRunId)
    p1run.attention.items.push({
      id: 'q1', source: 'worker', question: '试玩定在哪个时间？', options: ['周六', '周日'], key: runtimeKey(p1run.id),
    })
    p1run.status = 'failed'
    p1run.goalMode.achieved = false
    p1run.goalMode.stop = { reason: 'needs-decision' }
    orchestrator.complete(p2run, 'notes drafted')
    await goals.tick()
    state = await goals.status(goal.id)
    const decision = state.goal.decisions.find(item => item.phaseId === 'p1')
    await goals.answer(goal.id, decision.id, 'answer', { note: 'SCOPE-PLAYTEST-ONLY 周六' })
    orchestrator.complete(p1run, 'playtest arranged')
    await goals.tick()

    state = await goals.status(goal.id)
    assert.equal(state.goal.phases[2].status, 'running')
    const p3start = orchestrator.calls.start.at(-1)
    assert.ok(!p3start.goal.includes('SCOPE-PLAYTEST-ONLY'), 'p3 must not read p1 private answer')
    assert.ok(!p3start.goal.includes(decision.key), 'p3 is not even offered the out-of-scope key')

    const p3run = orchestrator.runs.get(state.goal.phases[2].currentRunId)
    p3run.attention.items.push({
      id: 'q1', source: 'worker', question: '发布说明面向内部团队吗？', options: ['是', '否'],
      key: runtimeKey(p3run.id), refKey: decision.key,
    })
    p3run.status = 'completed'
    p3run.goalMode.achieved = false
    await goals.tick()
    state = await goals.status(goal.id)
    const card = state.goal.decisions.find(item => item.phaseId === 'p3')
    assert.equal(card.key, runtimeKey(p3run.id), 'an out-of-scope citation opens its own card')
    assert.ok(!orchestrator.calls.answer.some(call => call.runId === p3run.id),
      'the private answer must not be delivered to an unrelated phase')
  } finally {
    await goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('a settled runtime key is offered to the next phase and reused instead of re-asked', async () => {
  const root = await tempRoot('runtime-key-reuse')
  const orchestrator = fakeOrchestrator()
  let goals = await manager(root, orchestrator)
  try {
    const goal = await goals.create({
      goal: 'playtest and recap', parentSessionId: agent.id,
      phases: [phase('p1'), phase('p2', { dependsOn: ['p1'] })],
    })
    await goals.tick()
    let state = await goals.status(goal.id)
    const p1run = orchestrator.runs.get(state.goal.phases[0].currentRunId)
    p1run.attention.items.push({
      id: 'q1', source: 'subtask-1', question: '试玩定在周六还是周日？', options: ['周六', '周日'],
      key: `${p1run.id.toLowerCase()}:q1`,
    })
    p1run.status = 'completed'
    p1run.goalMode.achieved = false
    await goals.tick()
    state = await goals.status(goal.id)
    const decision = state.goal.decisions[0]
    assert.equal(decision.key, `${p1run.id.toLowerCase()}:q1`)
    await goals.answer(goal.id, decision.id, 'answer', { note: '定在周六' })
    orchestrator.complete(p1run, '时间已定')
    await goals.tick()

    state = await goals.status(goal.id)
    assert.equal(state.goal.phases[1].status, 'running')
    const p2start = orchestrator.calls.start.at(-1)
    assert.match(p2start.goal, new RegExp(`key "${decision.key}"`), 'the next session is given the registered key')
    assert.match(p2start.goal, /定在周六/, 'and the confirmed answer')

    await goals.close()
    goals = await manager(root, orchestrator)
    const p2run = orchestrator.runs.get(state.goal.phases[1].currentRunId)
    p2run.attention.items.push({
      id: 'q1', source: 'worker', question: '试玩安排选哪个时间？', options: ['周六', '周日'],
      key: `${p2run.id.toLowerCase()}:q1`, refKey: decision.key,
    })
    p2run.status = 'completed'
    p2run.goalMode.achieved = false
    await goals.tick()
    state = await goals.status(goal.id)
    assert.equal(state.goal.decisions.length, 1, 'the cited key reuses the settled card after a restart')
    assert.ok(orchestrator.calls.answer.some(call => call.runId === p2run.id && call.attentionId === 'q1'
      && call.text === '定在周六'), 'the confirmed answer reaches the exact later question')
  } finally {
    await goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})

test('a key registered by another goal never joins this goal card', async () => {
  const root = await tempRoot('cross-goal-key')
  const orchestrator = fakeOrchestrator()
  const goals = await manager(root, orchestrator)
  try {
    const goalA = await goals.create({ goal: 'playtest dates', parentSessionId: agent.id, phases: [phase('p1')] })
    const goalB = await goals.create({ goal: 'release audience', parentSessionId: agent.id, phases: [phase('p1')] })
    await goals.tick()
    const a = await goals.status(goalA.id)
    const b = await goals.status(goalB.id)
    const runA = orchestrator.runs.get(a.goal.phases[0].currentRunId)
    const runB = orchestrator.runs.get(b.goal.phases[0].currentRunId)
    runA.attention.items.push({
      id: 'q1', source: 'worker', question: '试玩定在哪天？', options: ['周六', '周日'], key: `${runA.id.toLowerCase()}:q1`,
    })
    runB.attention.items.push({
      id: 'q1', source: 'worker', question: '试玩安排选哪个时间？', options: ['周六', '周日'],
      key: `${runB.id.toLowerCase()}:q1`, refKey: `${runA.id.toLowerCase()}:q1`,
    })
    for (const run of [runA, runB]) {
      run.status = 'completed'
      run.goalMode.achieved = false
    }
    await goals.tick()

    const afterA = await goals.status(goalA.id)
    const afterB = await goals.status(goalB.id)
    assert.equal(afterA.goal.decisions.length, 1)
    assert.equal(afterB.goal.decisions.length, 1)
    assert.equal(afterB.goal.decisions[0].key, `${runB.id.toLowerCase()}:q1`,
      'a key from another goal is not accepted as identity here')
  } finally {
    await goals.close()
    await fsp.rm(root, { recursive: true, force: true })
  }
})
