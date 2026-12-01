import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { apply, deterministicSubtasks, inject, name, parseAutomationText } from '../lib/index.js'
import { acquireFileLock } from '../lib/lock.js'

/** A promise that resolves when `open()` is called, with no polling. */
function gate() {
  let open
  const opened = new Promise(resolve => {
    open = resolve
  })
  return { opened, open: () => open() }
}


/**
 * Mount the plugin against a fake host: only `tools.register`, `subagents`, and
 * `agents` are provided, which is the whole injected surface.
 */
test('the plugin mounts, registers the fifteen tools, and runs a goal end to end', async () => {
  const stateDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-plugin-'))
  const home = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-home-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home

  const tools = new Map()
  const ctx = {
    tools: { register: tool => tools.set(tool.name, tool) },
    subagents: {
      async startActivation(spec) {
        const text = spec.label === '超级智能体-规划'
          ? JSON.stringify({ subtasks: [{ title: 'A', prompt: 'do A' }] })
          : 'the answer'
        return {
          childId: `child-${spec.label}`,
          result: Promise.resolve({ output: [{ type: 'text', text }], stopReason: 'completed' }),
          dispose: async () => {},
        }
      },
    },
    get: () => undefined,
  }

  try {
    apply(ctx, { stateDir, notifyOnComplete: false, runtime: { enabled: false } })

    assert.equal(name, 'dsh-superagent')
    assert.deepEqual(inject, ['tools', 'agents'])
    assert.deepEqual(
      [...tools.keys()].sort(),
      [
        'superagent_answer', 'superagent_audit', 'superagent_cancel', 'superagent_followup',
        'superagent_goal', 'superagent_help', 'superagent_inject', 'superagent_list',
        'superagent_memory', 'superagent_repo_wiki', 'superagent_resume', 'superagent_schedule', 'superagent_start',
        'superagent_status', 'superagent_template',
      ],
    )

    const started = await tools.get('superagent_start').execute(
      { goal: 'say hi', wait_seconds: 10 },
      { agent: { id: 'session-1' } },
    )
    assert.match(started, /— completed/)
    assert.match(started, /report:/)
    assert.match(started, /the answer/)
    assert.match(started, /usage: not recorded/)
    assert.doesNotMatch(started, /\[error/)

    const listed = await tools.get('superagent_list').execute({})
    assert.match(listed, /1 run\(s\):/)
    assert.match(listed, /state: \d+ file\(s\), [\d.]+ (B|KB|MB) in /)

    const missing = await tools.get('superagent_status').execute({ run_id: '20260101T000000-none' })
    assert.match(missing, /^\[error\] no run with that id/)
    assert.match(missing, /^hint: /m)
    assert.match(missing, /^detail: /m)
  } finally {
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    await fsp.rm(stateDir, { recursive: true, force: true })
    await fsp.rm(home, { recursive: true, force: true })
  }
})

test('自然语言自动化与宿主定时触发提示词使用中文，并保留用户 prompt 原文', async () => {
  const parsed = parseAutomationText('每天 9 点总结 PROJECT_STATUS 原文')
  assert.equal(parsed.name, '自动任务：9 点总结 PROJECT_STATUS 原文')
  assert.equal(parsed.action.prompt, '9 点总结 PROJECT_STATUS 原文')
  assert.equal(parsed.description, '从自然语言创建：每天 9 点总结 PROJECT_STATUS 原文')
  assert.equal(deterministicSubtasks('第一项；第二项')[0].acceptance[0].text, '报告针对本项给出有证据支撑的具体结果。')

  const stateDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-plugin-schedule-'))
  const tools = new Map()
  const ctx = {
    tools: { register: tool => tools.set(tool.name, tool) },
    subagents: { async startActivation() { throw new Error('不应启动子会话') } },
    get: () => undefined,
  }
  try {
    apply(ctx, { stateDir, notifyOnComplete: false, runtime: { enabled: false } })
    const agent = {
      id: 'session-schedule',
      session: { header: { delegationDepth: 0 } },
      ctx: { tools: { get: toolName => toolName === 'schedule_create' ? {} : null } },
    }
    const handoff = await tools.get('superagent_schedule').execute({
      action: 'create', name: '每日报告', goal: '总结项目', cron: '0 9 * * *',
    }, { agent })
    assert.match(handoff, /交接：当前宿主提供 schedule_create/)
    assert.match(handoff, /\[定时任务 每日报告\] 请使用中文回复/)
    assert.match(handoff, /不要创建或编辑定时计划/)
    assert.match(handoff, /总结项目/)
  } finally {
    await fsp.rm(stateDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
})

test('mounted orchestrator enforces currency budgets before its first child spawn', async () => {
  const stateDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-plugin-budget-'))
  const tools = new Map()
  let spawns = 0
  const ctx = { tools: { register: tool => tools.set(tool.name, tool) },
    subagents: { async startActivation() { spawns++; throw new Error('must not spawn') } }, get: () => undefined }
  try {
    await fsp.writeFile(path.join(stateDir, 'cost-center.json'), JSON.stringify({ v: 1, budgets: { USD: 0 },
      reservations: { hold: { id: 'hold', currency: 'USD', amountMicros: 1, status: 'active' } } }))
    apply(ctx, { stateDir, notifyOnComplete: false, runtime: { enabled: false } })
    const started = await tools.get('superagent_start').execute({ goal: 'blocked by currency budget', wait_seconds: 10 },
      { agent: { id: 'session-budget' } })
    assert.match(started, /budgetStop|budget exceeded|cost budget blocked/i)
    assert.equal(spawns, 0)
  } finally {
    await fsp.rm(stateDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
})

test('a host that reads the delegation spec flat (dsh 0.2.2-rc.3) starts every child', async () => {
  const stateDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-plugin-'))
  const home = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-home-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home

  const tools = new Map()
  const seen = []
  const ctx = {
    tools: { register: tool => tools.set(tool.name, tool) },
    subagents: {
      // dsh 0.2.2-rc.3 reads parent/prompt/maxDepth from the spec itself
      // (see startActivation in dsh-subagent). A spec that only nests them
      // under `request` arrives here as undefined and throws at spec.parent.id,
      // which is the failure this test pins down.
      async startActivation(spec) {
        if (!spec.parent || spec.parent.id === undefined) {
          throw new TypeError("Cannot read properties of undefined (reading 'id')")
        }
        assert.equal(typeof spec.prompt?.[0]?.text, 'string')
        seen.push(spec.label)
        const text = spec.label === '超级智能体-规划'
          ? JSON.stringify({ subtasks: [{ title: 'A', prompt: 'do A' }] })
          : 'flat shape answer'
        return {
          childId: `flat-${spec.label}`,
          result: Promise.resolve({ output: [{ type: 'text', text }], stopReason: 'completed' }),
          dispose: async () => {},
        }
      },
    },
    get: () => undefined,
  }

  try {
    apply(ctx, { stateDir, notifyOnComplete: false, runtime: { enabled: false } })

    const started = await tools.get('superagent_start').execute(
      { goal: 'say hi', wait_seconds: 20 },
      { agent: { id: 'session-flat' } },
    )
    assert.match(started, /— completed/)
    assert.match(started, /flat shape answer/)
    assert.ok(seen.includes('超级智能体-规划'))
    assert.ok(seen.includes('超级智能体-执行-1'), `expected a worker spawn, saw ${JSON.stringify(seen)}`)
  } finally {
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    await fsp.rm(stateDir, { recursive: true, force: true })
    await fsp.rm(home, { recursive: true, force: true })
  }
})

test('a worker session cannot start, resume, or cancel a run', async () => {
  const stateDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-plugin-'))
  const home = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-home-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home

  const tools = new Map()
  const workerUp = gate()
  const workerDone = gate()
  const subagents = {
    async startActivation(spec) {
      if (spec.label === '超级智能体-规划') {
        return {
          childId: 'child-plan',
          result: Promise.resolve({
            output: [{ type: 'text', text: JSON.stringify({ subtasks: [{ title: 'A', prompt: 'do A' }] }) }],
            stopReason: 'completed',
          }),
          dispose: async () => {},
        }
      }
      workerUp.open()
      return {
        childId: 'child-worker',
        // Held open until the test has asked the worker-named session to manage
        // runs, which is the moment the recursion guard has to answer.
        result: (async () => {
          await workerDone.opened
          return { output: [{ type: 'text', text: 'the answer' }], stopReason: 'completed' }
        })(),
        dispose: async () => {},
      }
    },
  }
  const ctx = {
    tools: { register: tool => tools.set(tool.name, tool) },
    subagents,
    get: () => undefined,
  }

  try {
    apply(ctx, { stateDir, notifyOnComplete: false, runtime: { enabled: false } })
    const owner = { agent: { id: 'session-owner' } }
    const started = await tools.get('superagent_start').execute({ goal: 'say hi' }, owner)
    const runId = /run ([0-9A-Za-z-]+) —/.exec(started)?.[1]
    assert.ok(runId, started)

    await workerUp.opened
    // `childId` is remembered one microtask after the activation resolves; give
    // the orchestrator that turn before pretending to be the worker.
    await new Promise(resolve => setImmediate(resolve))
    const worker = { agent: { id: 'child-worker' } }
    for (const [name, args] of [
      ['superagent_start', { goal: 'nested' }],
      ['superagent_resume', { run_id: runId }],
      // The guard runs before the run id is looked up, so any id proves the gate.
      ['superagent_cancel', { run_id: 'whatever' }],
      ['superagent_memory', { action: 'list' }],
    ]) {
      const refused = await tools.get(name).execute(args, worker)
      assert.match(refused, /^\[error\] a superagent worker tried to manage runs or memory/m, name)
    }

    workerDone.open()
    const finished = await tools.get('superagent_status').execute({ run_id: runId, wait_seconds: 10 }, owner)
    assert.match(finished, /— completed/)
  } finally {
    workerDone.open()
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    // Windows: the last heartbeat/cleanup write can land between readdir and
    // rmdir, so retry instead of failing the test on a teardown race.
    await fsp.rm(stateDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
    await fsp.rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
})

test('notes written by one run reach the next plan and can be corrected', async () => {
  const stateDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-plugin-'))
  const home = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-home-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home

  const tools = new Map()
  const prompts = []
  let aggregates = 0
  const plan = () => ({
    output: [{
      type: 'text',
      text: JSON.stringify({ subtasks: [{ title: 'A', prompt: 'do A' }, { title: 'B', prompt: 'do B' }] }),
    }],
    stopReason: 'completed',
  })
  const answer = text => ({ output: [{ type: 'text', text }], stopReason: 'completed' })
  const subagents = {
    async startActivation(spec) {
      prompts.push({ label: spec.label, prompt: spec.request?.prompt?.[0]?.text ?? '' })
      if (spec.label === '超级智能体-规划') {
        return { childId: 'child-plan', result: Promise.resolve(plan()), dispose: async () => {} }
      }
      if (spec.label === '超级智能体-汇总') {
        aggregates += 1
        const text = aggregates === 1
          ? 'First report.\n\n```memory\n{"entries":[{"key":"deploy-target","kind":"decision","text":"staging is eu-west and the release gate is manual"}]}\n```'
          : 'Second report.'
        return { childId: 'child-aggregate', result: Promise.resolve(answer(text)), dispose: async () => {} }
      }
      return { childId: `child-${spec.label}`, result: Promise.resolve(answer('worker result')), dispose: async () => {} }
    },
  }
  const ctx = {
    tools: { register: tool => tools.set(tool.name, tool) },
    subagents,
    get: () => undefined,
  }

  try {
    apply(ctx, { stateDir, notifyOnComplete: false, runtime: { enabled: false } })
    const owner = { agent: { id: 'session-1' } }

    const first = await tools.get('superagent_start').execute({ goal: 'first goal', wait_seconds: 10 }, owner)
    assert.match(first, /— completed/)
    assert.doesNotMatch(first, /```memory/)
    assert.match(first, /memory: wrote 1 note/)

    const listed = await tools.get('superagent_list').execute({})
    assert.match(listed, /memory: 1 note\(s\)/)
    const notes = await tools.get('superagent_memory').execute({ action: 'list' }, owner)
    assert.match(notes, /deploy-target/)

    const found = await tools.get('superagent_memory').execute({ action: 'search', query: 'release gate' }, owner)
    assert.match(found, /1 of 1 note\(s\)/)
    assert.match(found, /deploy-target \[decision\] score \d\.\d\d/)
    const nothing = await tools.get('superagent_memory').execute({ action: 'search', query: 'css grid' }, owner)
    assert.match(nothing, /no note .* matches/)

    const second = await tools.get('superagent_start').execute({ goal: 'second goal', wait_seconds: 10 }, owner)
    assert.match(second, /— completed/)
    const plans = prompts.filter(item => item.label === '超级智能体-规划')
    assert.match(plans[plans.length - 1].prompt, /staging is eu-west and the release gate is manual/)
    assert.match(plans[plans.length - 1].prompt, /来自以往运行的上下文/)

    const forgotten = await tools.get('superagent_memory').execute({ action: 'forget', key: 'deploy-target' }, owner)
    assert.match(forgotten, /retracted/)
    const remaining = await tools.get('superagent_memory').execute({ action: 'list' }, owner)
    assert.doesNotMatch(remaining, /deploy-target/)
  } finally {
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    await fsp.rm(stateDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
    await fsp.rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
})

test('progress never pushes and a cancelled run is never announced', async () => {
  const stateDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-plugin-'))
  const home = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-home-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home

  const tools = new Map()
  const followups = []
  let workers = 0
  let releaseWorker = null
  const plan = () => ({
    output: [{ type: 'text', text: JSON.stringify({ subtasks: [{ title: 'A', prompt: 'do A' }] }) }],
    stopReason: 'completed',
  })
  const subagents = {
    async startActivation(spec) {
      if (spec.label === '超级智能体-规划') {
        return { childId: 'child-plan', result: Promise.resolve(plan()), dispose: async () => {} }
      }
      workers += 1
      if (workers === 1) {
        return {
          childId: 'child-held',
          result: new Promise(resolve => { releaseWorker = resolve }),
          dispose: async () => {},
        }
      }
      return {
        childId: `child-${workers}`,
        result: Promise.resolve({ output: [{ type: 'text', text: 'second answer' }], stopReason: 'completed' }),
        dispose: async () => {},
      }
    },
  }
  const agents = { get: () => ({ followup: async message => followups.push(message) }) }
  const ctx = {
    tools: { register: tool => tools.set(tool.name, tool) },
    subagents,
    get: key => (key === 'agents' ? agents : undefined),
  }

  try {
    apply(ctx, { stateDir })
    const owner = { agent: { id: 'session-1' } }
    const started = await tools.get('superagent_start').execute({ goal: 'cancel me' }, owner)
    const runId = /run ([0-9A-Za-z-]+) —/.exec(started)?.[1]
    assert.ok(runId, started)

    const waitUntil = Date.now() + 5000
    while (!releaseWorker && Date.now() < waitUntil) await new Promise(resolve => setTimeout(resolve, 10))
    assert.equal(followups.length, 0, 'a running run must not push anything')

    await tools.get('superagent_cancel').execute({ run_id: runId }, owner)
    const cancelled = await tools.get('superagent_status').execute({ run_id: runId, wait_seconds: 10 }, owner)
    assert.match(cancelled, /— cancelled/)
    assert.equal(followups.length, 0, 'a cancel the user asked for must not wake the session')

    // Start without waiting: a caller that polls `status` is already watching,
    // and the orchestrator correctly suppresses the push in that case.
    await tools.get('superagent_start').execute({ goal: 'finish me' }, owner)
    const notifyBy = Date.now() + 5000
    while (followups.length === 0 && Date.now() < notifyBy) await new Promise(resolve => setTimeout(resolve, 10))
    assert.equal(followups.length, 1)
    assert.match(followups[0].content[0].text, /finished: completed/)
  } finally {
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    await fsp.rm(stateDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
    await fsp.rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
})

test('without a subagents service the tools still mount and explain what is missing', async () => {
  const stateDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-plugin-'))
  const home = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-home-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
  const tools = new Map()
  const ctx = {
    tools: { register: tool => tools.set(tool.name, tool) },
    get: () => undefined,
  }

  try {
    apply(ctx, { stateDir, runtime: { enabled: false } })
    assert.equal(tools.size, 15, 'the tools must not vanish when the service is optional')

    const started = await tools.get('superagent_start').execute({ goal: 'needs workers' }, { agent: { id: 'session-1' } })
    assert.match(started, /subagent service is unavailable/)
    assert.match(started, /hint: /)
  } finally {
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    await fsp.rm(stateDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
    await fsp.rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
})

test('an unusable state directory is reported instead of an empty run list', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-plugin-'))
  const blocked = path.join(dir, 'not-a-directory')
  await fsp.writeFile(blocked, 'this is a file', 'utf8')
  const tools = new Map()
  const ctx = { tools: { register: tool => tools.set(tool.name, tool) }, get: () => undefined }

  try {
    apply(ctx, { stateDir: path.join(blocked, 'nested') })
    const listed = await tools.get('superagent_list').execute({})
    assert.match(listed, /^\[error\]/)
    assert.match(listed, /state directory/i)
    assert.doesNotMatch(listed, /no superagent runs recorded/)
  } finally {
    await fsp.rm(dir, { recursive: true, force: true })
  }
})

test('console mode defaults to an ephemeral port on a cordis context that has no plain root property', async () => {
  const stateDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-console-mount-'))
  const disposers = []
  const ctx = {
    tools: { register: () => {} },
    inject() {},
    effect: execute => {
      disposers.push(execute())
    },
    get: () => undefined,
  }
  // Cordis resolves an unknown property as a service and throws when that
  // service was not injected; reading `ctx.root` is exactly that trap, and it
  // used to abort the whole plugin before the console bridge was registered.
  Object.defineProperty(ctx, 'root', {
    get() {
      throw new Error('cannot get property "root" without inject')
    },
  })
  try {
    assert.doesNotThrow(() => apply(ctx, { stateDir, notifyOnComplete: false }))
    const discovery = await waitForJson(path.join(stateDir, 'console.json'), 5000)
    assert.match(discovery.url, /^http:\/\/127\.0\.0\.1:\d+$/)
  } finally {
    for (const dispose of disposers.reverse()) {
      try {
        await dispose()
      } catch {
        // the fake context has no lifecycle of its own
      }
    }
    await fsp.rm(stateDir, { recursive: true, force: true })
  }
})

/** Await a file that another async task is creating, without a fixed sleep. */
async function waitForJson(file, timeoutMs = 3000) {
  const endsAt = Date.now() + timeoutMs
  for (;;) {
    try {
      return JSON.parse(await fsp.readFile(file, 'utf8'))
    } catch (error) {
      if (error?.code !== 'ENOENT' || Date.now() >= endsAt) throw error
      await new Promise(resolve => setTimeout(resolve, 10))
    }
  }
}

test('superagent sessions join a workspace and receive a readable title', async () => {
  const stateDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-session-meta-'))
  const consoleRoot = path.join(stateDir, 'console-root')
  await fsp.mkdir(consoleRoot)
  const created = []
  const renamed = []
  const workspacePaths = []
  const sessionController = {
    create: async options => {
      created.push(options)
      return { sessionId: 'session-meta' }
    },
    rename: async options => { renamed.push(options) },
    list: async () => ({ items: [] }),
    prompt: async () => {},
    follow: async function* () {},
  }
  const workspaceController = {
    create: async options => {
      workspacePaths.push(options.path)
      return { workspace: { workspaceId: 'workspace-1' } }
    },
  }
  const disposers = []
  const ctx = {
    tools: { register: () => {} },
    effect: execute => { disposers.push(execute()) },
    get: service => service === 'sessionController' ? sessionController
      : service === 'workspaceController' ? workspaceController : undefined,
  }
  try {
    apply(ctx, { stateDir, consoleRoot, consolePort: 0, notifyOnComplete: false })
    const discovery = await waitForJson(path.join(stateDir, 'console.json'), 5000)
    const response = await fetch(`${discovery.url}/api/console/message`, {
      method: 'POST',
      headers: { authorization: `Bearer ${discovery.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ text: '修复塔防镜头', project: consoleRoot, intent: 'task', id: 'session-meta-request' }),
    })
    assert.equal(response.status, 200)
    for (let attempt = 0; attempt < 1000 && !renamed.length; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    assert.deepEqual(workspacePaths, [await fsp.realpath(consoleRoot)])
    assert.equal(created[0].workspaceId, 'workspace-1')
    assert.equal(created[0].cwd, undefined)
    assert.deepEqual(renamed, [{ sessionId: 'session-meta', title: '修复塔防镜头' }])
  } finally {
    for (const dispose of disposers.reverse()) if (typeof dispose === 'function') {
      try { await dispose() } catch {}
    }
    await fsp.rm(stateDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
})

test('startup backfills untitled console sessions without replacing custom or newly renamed titles', async () => {
  const stateDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-title-repair-'))
  const consoleRoot = path.join(stateDir, 'console-root')
  await fsp.mkdir(consoleRoot)
  await fsp.mkdir(path.join(stateDir, 'goals'))
  await fsp.mkdir(path.join(stateDir, 'runs'))
  const goals = [
    { id: 'g-old-title', title: '处理学习通作业、修改塔防镜头并构建 EXE、检查 trpc PR', ownerSessionId: 'session-old' },
    { id: 'g-custom-title', title: '长期目标标题', ownerSessionId: 'session-custom' },
    { id: 'g-race-title', title: '启动期间的新标题', ownerSessionId: 'session-race' },
  ]
  for (const goal of goals) {
    await fsp.writeFile(path.join(stateDir, 'goals', `${goal.id}.json`), JSON.stringify({
      ...goal,
      goal: '旧任务',
      status: 'partial',
      consoleOwned: true,
      cwd: consoleRoot,
      autoResume: false,
      phases: [],
      createdAt: '2026-11-26T14:37:18.162Z',
      updatedAt: '2026-11-26T14:44:32.079Z',
    }))
  }
  await fsp.writeFile(path.join(stateDir, 'runs', 'run-direct.json'), JSON.stringify({
    id: 'run-direct',
    status: 'completed',
    goal: '读取文件并生成报告',
    parentSessionId: 'session-run',
    createdAt: '2026-11-26T14:37:18.162Z',
    finishedAt: '2026-11-26T14:38:24.339Z',
    subtasks: [],
    rounds: [],
  }))
  const renamed = []
  let listCalls = 0
  const row = (sessionId, sessionTitle) => ({
    sessionId,
    cwd: consoleRoot,
    projections: { values: { sessionTitle } },
  })
  const sessionController = {
    list: async () => {
      listCalls++
      return { items: [
        row('session-old', null),
        row('session-custom', '用户自定义名称'),
        row('session-run', null),
        row('session-race', listCalls >= 4 ? '用户在启动期间改名' : null),
      ] }
    },
    rename: async options => { renamed.push(options) },
    prompt: async () => {},
    follow: async function* () {},
  }
  const disposers = []
  let sessionReady = false
  let serviceListener = null
  const ctx = {
    tools: { register: () => {} },
    effect: execute => { disposers.push(execute()) },
    on: (event, listener) => {
      if (event === 'internal/service') serviceListener = listener
      return () => {}
    },
    get: service => service === 'sessionController' && sessionReady ? sessionController : undefined,
  }
  try {
    apply(ctx, { stateDir, consoleRoot, consolePort: 0, notifyOnComplete: false })
    sessionReady = true
    assert.equal(typeof serviceListener, 'function')
    await serviceListener('sessionController')
    for (let attempt = 0; attempt < 1000 && renamed.length < 2; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    assert.deepEqual(renamed.sort((left, right) => left.sessionId.localeCompare(right.sessionId)), [
      { sessionId: 'session-old', title: '处理学习通作业、修改塔防镜头并构建 EXE、检查 trpc PR' },
      { sessionId: 'session-run', title: '读取文件并生成报告' },
    ])
    assert.ok(listCalls >= 4, 'each untitled candidate must be rechecked immediately before rename')
  } finally {
    for (const dispose of disposers.reverse()) if (typeof dispose === 'function') {
      try { await dispose() } catch {}
    }
    await fsp.rm(stateDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
})

test('startup backfills untitled console sessions without replacing custom or newly renamed titles', async () => {
  const stateDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-title-repair-'))
  const consoleRoot = path.join(stateDir, 'console-root')
  await fsp.mkdir(consoleRoot)
  await fsp.mkdir(path.join(stateDir, 'goals'))
  await fsp.mkdir(path.join(stateDir, 'runs'))
  const goals = [
    { id: 'g-old-title', title: '处理学习通作业、修改塔防镜头并构建 EXE、检查 trpc PR', ownerSessionId: 'session-old' },
    { id: 'g-custom-title', title: '长期目标标题', ownerSessionId: 'session-custom' },
    { id: 'g-race-title', title: '启动期间的新标题', ownerSessionId: 'session-race' },
  ]
  for (const goal of goals) {
    await fsp.writeFile(path.join(stateDir, 'goals', `${goal.id}.json`), JSON.stringify({
      ...goal,
      goal: '旧任务',
      status: 'partial',
      consoleOwned: true,
      cwd: consoleRoot,
      autoResume: false,
      phases: [],
      createdAt: '2026-11-26T14:37:18.162Z',
      updatedAt: '2026-11-26T14:44:32.079Z',
    }))
  }
  await fsp.writeFile(path.join(stateDir, 'runs', 'run-direct.json'), JSON.stringify({
    id: 'run-direct',
    status: 'completed',
    goal: '读取文件并生成报告',
    parentSessionId: 'session-run',
    createdAt: '2026-11-26T14:37:18.162Z',
    finishedAt: '2026-11-26T14:38:24.339Z',
    subtasks: [],
    rounds: [],
  }))
  const renamed = []
  let listCalls = 0
  const row = (sessionId, sessionTitle) => ({
    sessionId,
    cwd: consoleRoot,
    projections: { values: { sessionTitle } },
  })
  const sessionController = {
    list: async () => {
      listCalls++
      return { items: [
        row('session-old', null),
        row('session-custom', '用户自定义名称'),
        row('session-run', null),
        row('session-race', listCalls >= 4 ? '用户在启动期间改名' : null),
      ] }
    },
    rename: async options => { renamed.push(options) },
    prompt: async () => {},
    follow: async function* () {},
  }
  const disposers = []
  let sessionReady = false
  let serviceListener = null
  const ctx = {
    tools: { register: () => {} },
    effect: execute => { disposers.push(execute()) },
    on: (event, listener) => {
      if (event === 'internal/service') serviceListener = listener
      return () => {}
    },
    get: service => service === 'sessionController' && sessionReady ? sessionController : undefined,
  }
  try {
    apply(ctx, { stateDir, consoleRoot, consolePort: 0, notifyOnComplete: false })
    sessionReady = true
    assert.equal(typeof serviceListener, 'function')
    await serviceListener('sessionController')
    for (let attempt = 0; attempt < 1000 && renamed.length < 2; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    assert.deepEqual(renamed.sort((left, right) => left.sessionId.localeCompare(right.sessionId)), [
      { sessionId: 'session-old', title: '处理学习通作业、修改塔防镜头并构建 EXE、检查 trpc PR' },
      { sessionId: 'session-run', title: '读取文件并生成报告' },
    ])
    assert.ok(listCalls >= 4, 'each untitled candidate must be rechecked immediately before rename')
  } finally {
    for (const dispose of disposers.reverse()) if (typeof dispose === 'function') {
      try { await dispose() } catch {}
    }
    await fsp.rm(stateDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
})

test('a legacy independent multi-phase goal is migrated into one named session per phase', async () => {
  const stateDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-batch-sessions-'))
  const consoleRoot = path.join(stateDir, 'console-root')
  await fsp.mkdir(consoleRoot)
  await fsp.mkdir(path.join(stateDir, 'goals'))
  await fsp.mkdir(path.join(stateDir, 'runs'))
  const phases = [
    { id: 'p1', title: '完成学习通新作业', status: 'skipped', runIds: ['run-p1'] },
    { id: 'p2', title: '核查 trpc/trpc 的 PR 待办', status: 'completed', runIds: ['run-p2'] },
    { id: 'p3', title: '改造塔防镜头并交付 Windows 试玩版', status: 'skipped', runIds: ['run-p3'] },
  ]
  await fsp.writeFile(path.join(stateDir, 'goals', 'g-legacy-batch.json'), JSON.stringify({
    id: 'g-legacy-batch',
    goal: '三个独立任务',
    title: '三个独立任务',
    status: 'partial',
    ownerSessionId: 'session-old',
    consoleOwned: true,
    cwd: consoleRoot,
    autoResume: false,
    phases,
    createdAt: '2026-11-26T14:37:18.162Z',
    updatedAt: '2026-11-26T14:44:32.079Z',
  }))
  for (const phase of phases) {
    await fsp.writeFile(path.join(stateDir, 'runs', `${phase.runIds[0]}.json`), JSON.stringify({
      id: phase.runIds[0],
      status: 'completed',
      goal: phase.title,
      parentSessionId: 'session-old',
      origin: { kind: 'long-goal', goalId: 'g-legacy-batch', phaseId: phase.id },
      createdAt: '2026-11-26T14:37:18.162Z',
      finishedAt: '2026-11-26T14:38:24.339Z',
      subtasks: [],
      rounds: [],
    }))
  }
  const sessions = new Map([['session-old', { sessionId: 'session-old', title: null, cwd: consoleRoot }]])
  const created = []
  const prompted = []
  let createAttempts = 0
  let releaseGoalLock = null
  const sessionController = {
    list: async () => ({ items: [...sessions.values()].map(item => ({
      ...item,
      projections: { values: { sessionTitle: item.title } },
    })) }),
    create: async options => {
      createAttempts++
      if (createAttempts === 1) throw new Error('transient session create failure')
      created.push(options)
      sessions.set(options.sessionId, { sessionId: options.sessionId, title: null, cwd: options.cwd })
      return { sessionId: options.sessionId }
    },
    rename: async ({ sessionId, title }) => {
      sessions.get(sessionId).title = title
    },
    prompt: async options => { prompted.push(options) },
    follow: async function* () {},
  }
  const disposers = []
  let sessionReady = false
  let serviceListener = null
  const ctx = {
    tools: { register: () => {} },
    effect: execute => { disposers.push(execute()) },
    on: (event, listener) => {
      if (event === 'internal/service') serviceListener = listener
      return () => {}
    },
    get: service => service === 'sessionController' && sessionReady ? sessionController : undefined,
  }
  try {
    apply(ctx, { stateDir, consoleRoot, consolePort: 0, notifyOnComplete: false })
    sessionReady = true
    releaseGoalLock = await acquireFileLock(path.join(stateDir, 'goals', 'g-legacy-batch.lock'), { staleMs: 60000, retries: 20 })
    assert.ok(releaseGoalLock)
    await serviceListener('sessionController')
    await new Promise(resolve => setTimeout(resolve, 50))
    assert.equal(createAttempts, 0, 'migration must wait for the goal lock before creating sessions')
    await releaseGoalLock()
    releaseGoalLock = null
    for (let attempt = 0; attempt < 1000 && (created.length < 2 || prompted.length < 2); attempt++) {
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    await new Promise(resolve => setTimeout(resolve, 100))
    const goal = JSON.parse(await fsp.readFile(path.join(stateDir, 'goals', 'g-legacy-batch.json'), 'utf8'))
    assert.deepEqual(goal.phaseSessionIds, {
      p1: 'session-old',
      p2: 'session-superagent-' + createHash('sha256').update('g-legacy-batch:p2').digest('hex').slice(0, 32),
      p3: 'session-superagent-' + createHash('sha256').update('g-legacy-batch:p3').digest('hex').slice(0, 32),
    })
    assert.equal(sessions.get('session-old').title, phases[0].title)
    assert.deepEqual(created.map(item => item.sessionId), [goal.phaseSessionIds.p2, goal.phaseSessionIds.p3])
    assert.deepEqual(prompted.map(item => item.sessionId), [goal.phaseSessionIds.p2, goal.phaseSessionIds.p3])
    for (const phase of phases) {
      const run = JSON.parse(await fsp.readFile(path.join(stateDir, 'runs', `${phase.runIds[0]}.json`), 'utf8'))
      assert.equal(run.parentSessionId, goal.phaseSessionIds[phase.id])
      assert.equal(run.origin.aggregateOwnerSessionId, 'session-old')
    }
  } finally {
    if (releaseGoalLock) await releaseGoalLock()
    for (const dispose of disposers.reverse()) if (typeof dispose === 'function') {
      try { await dispose() } catch {}
    }
    await fsp.rm(stateDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
})

test('the control plane is off by default and starts runs through a live session when enabled', async () => {
  const stateDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-plugin-'))
  const offDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-plugin-'))
  const home = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-home-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home

  const subagents = {
    async startActivation(spec) {
      const text = spec.label === '超级智能体-规划'
        ? JSON.stringify({ subtasks: [{ title: 'A', prompt: 'do A' }] })
        : 'the answer'
      return {
        childId: `child-${spec.label}`,
        result: Promise.resolve({ output: [{ type: 'text', text }], stopReason: 'completed' }),
        dispose: async () => {},
      }
    },
  }
  const agents = { 'session-live': { id: 'session-live' }, 'session-other': { id: 'session-other' } }
  let disposer = null
  const ctx = {
    tools: { register: () => {} },
    // Cordis calls the effect body at once and keeps what it returns as the
    // disposer; the fake must do the same or the test never stops the server.
    effect: execute => {
      disposer = execute()
    },
    get: service => {
      if (service === 'subagents') return subagents
      if (service === 'agents') return { get: id => agents[id] }
      return undefined
    },
  }

  try {
    // Default config: no socket, no discovery file, nothing to clean up.
    apply({ tools: { register: () => {} }, get: () => undefined }, { stateDir: offDir })
    assert.deepEqual((await fsp.readdir(offDir)).filter(name => name.startsWith('control')), [])
    // A blank string used to coerce to 0 and open an accidental listener.
    apply({ tools: { register: () => {} }, get: () => undefined }, { stateDir: offDir, controlPort: ' ' })
    assert.deepEqual((await fsp.readdir(offDir)).filter(name => name.startsWith('control')), [])

    apply(ctx, { stateDir, notifyOnComplete: false, controlPort: 0 })
    const discovery = await waitForJson(path.join(stateDir, 'control.json'))
    assert.match(discovery.url, /^http:\/\/127\.0\.0\.1:\d+$/)

    const request = async (method, route, body) => {
      const response = await fetch(`${discovery.url}${route}`, {
        method,
        headers: {
          authorization: `Bearer ${discovery.token}`,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      return { status: response.status, json: await response.json() }
    }

    const anonymous = await fetch(`${discovery.url}/runs`)
    assert.equal(anonymous.status, 401)

    // A run needs a live parent agent; there is no synthetic fallback.
    const noSession = await request('POST', '/runs', { goal: 'say hi' })
    assert.equal(noSession.status, 409)
    assert.equal(noSession.json.error.id, 'no-session')

    const closed = await request('POST', '/runs', { goal: 'say hi', session_id: 'session-closed' })
    assert.equal(closed.status, 409)
    assert.equal(closed.json.error.id, 'no-session')

    // A client error must be a 400, not a 500 that blames the host.
    const emptyGoal = await request('POST', '/runs', { goal: '   ', session_id: 'session-live' })
    assert.equal(emptyGoal.status, 400)
    assert.equal(emptyGoal.json.error.id, 'no-goal')

    // The documented precedence: a missing goal is reported before the missing
    // session, because the goal is the first thing the caller has to fix.
    const neither = await request('POST', '/runs', {})
    assert.equal(neither.status, 400)
    assert.equal(neither.json.error.id, 'no-goal')

    const started = await request('POST', '/runs', {
      goal: 'say hi',
      session_id: 'session-live',
      wait_seconds: 15,
    })
    assert.equal(started.status, 202)
    assert.equal(started.json.data.run.status, 'completed')
    assert.match(started.json.text, /report:/)
    const runId = started.json.data.run.id
    assert.equal(started.json.data.run.parentSessionId, 'session-live')

    const listed = await request('GET', '/runs')
    assert.equal(listed.status, 200)
    assert.equal(listed.json.data.runs.length, 1)
    assert.equal(listed.json.data.runs[0].id, runId)

    const read = await request('GET', `/runs/${runId}`)
    assert.equal(read.status, 200)
    assert.equal(read.json.data.run.status, 'completed')

    const noop = await request('POST', `/runs/${runId}/cancel`, {})
    assert.equal(noop.status, 200)
    assert.match(noop.json.text, /nothing to cancel/)

    const resumed = await request('POST', `/runs/${runId}/resume`, { session_id: 'session-live' })
    assert.equal(resumed.status, 202)
    assert.equal(resumed.json.data.run.status, 'completed')

    // The same rule as the tool path: only the owning session may resume.
    const foreign = await request('POST', `/runs/${runId}/resume`, { session_id: 'session-other' })
    assert.equal(foreign.status, 409)
    assert.equal(foreign.json.error.id, 'wrong-session')

    await disposer()
    assert.deepEqual((await fsp.readdir(stateDir)).filter(name => name.startsWith('control')), [])
  } finally {
    // A failed assertion must not leave the listening socket holding the test
    // process open, or the runner reports nothing and looks hung.
    if (disposer) await disposer().catch(() => {})
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    await fsp.rm(stateDir, { recursive: true, force: true })
    await fsp.rm(offDir, { recursive: true, force: true })
    await fsp.rm(home, { recursive: true, force: true })
  }
})

test('the control plane waits for the state directory before publishing', async () => {
  // A fresh DSH_HOME has no state directory until recovery creates it. Starting
  // the plane first made the discovery write fail with ENOENT and left the
  // surface off for the life of the host.
  const base = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-plugin-'))
  const stateDir = path.join(base, 'nested', 'state')
  let disposer = null
  const ctx = {
    tools: { register: () => {} },
    effect: execute => {
      disposer = execute()
    },
    get: service => (service === 'agents' ? { get: id => ({ id }) } : undefined),
  }
  try {
    apply(ctx, { stateDir, controlPort: 0 })
    const discovery = await waitForJson(path.join(stateDir, 'control.json'))
    assert.match(discovery.url, /^http:\/\/127\.0\.0\.1:\d+$/)
    await disposer()
    assert.deepEqual((await fsp.readdir(stateDir)).filter(name => name.startsWith('control')), [])
  } finally {
    if (disposer) await disposer().catch(() => {})
    await fsp.rm(base, { recursive: true, force: true })
  }
})

test('an HTTP start without a subagents service is a 503, not a silent success', async () => {
  const stateDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-plugin-'))
  let disposer = null
  const ctx = {
    tools: { register: () => {} },
    effect: execute => {
      disposer = execute()
    },
    get: service => (service === 'agents' ? { get: id => ({ id }) } : undefined),
  }
  try {
    apply(ctx, { stateDir, controlPort: 0 })
    const discovery = await waitForJson(path.join(stateDir, 'control.json'))
    const response = await fetch(`${discovery.url}/runs`, {
      method: 'POST',
      headers: { authorization: `Bearer ${discovery.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ goal: 'say hi', session_id: 'session-live' }),
    })
    assert.equal(response.status, 503)
    const body = await response.json()
    assert.equal(body.error.id, 'no-subagents')
    assert.match(body.error.hint, /subagents/i)
  } finally {
    if (disposer) await disposer().catch(() => {})
    await fsp.rm(stateDir, { recursive: true, force: true })
  }
})

test('a host that loses its subagent service mid-run leaves the run resumable', async () => {
  const stateDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-plugin-'))
  const home = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-home-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home

  // The first worker runs and reports a provider error; by the time the plugin
  // retries, the host is shutting down and the service is gone. That must not
  // be recorded as two failed attempts — the work never got a chance to run.
  let available = true
  let workers = 0
  const subagents = {
    async startActivation(spec) {
      if (spec.label === '超级智能体-规划') {
        return {
          childId: 'child-plan',
          result: Promise.resolve({
            output: [{ type: 'text', text: JSON.stringify({ subtasks: [{ title: 'A', prompt: 'do A' }] }) }],
            stopReason: 'completed',
          }),
          dispose: async () => {},
        }
      }
      workers += 1
      if (workers === 1) {
        available = false
        return {
          childId: 'child-worker-1',
          result: Promise.resolve({ output: [], stopReason: 'error', diagnostic: 'provider crashed' }),
          dispose: async () => {},
        }
      }
      return {
        childId: 'child-worker-2',
        result: Promise.resolve({ output: [{ type: 'text', text: 'finished after resume' }], stopReason: 'completed' }),
        dispose: async () => {},
      }
    },
  }
  const ctx = {
    tools: { register: tool => tools.set(tool.name, tool) },
    get: service => {
      if (service === 'subagents') return available ? subagents : undefined
      if (service === 'agents') return { get: () => undefined }
      return undefined
    },
  }
  const tools = new Map()

  try {
    apply(ctx, { stateDir })
    const started = await tools.get('superagent_start').execute({ goal: 'survive a shutdown' }, { agent: { id: 'session-1' } })
    const runId = /run (\S+) —/.exec(started)[1]

    const interrupted = await tools.get('superagent_status').execute({ run_id: runId, wait_seconds: 10 })
    assert.match(interrupted, /— interrupted/)
    assert.match(interrupted, /note: the host shut down while this run was active/)
    assert.match(interrupted, /next: superagent_resume run_id="#{0,1}/)
    assert.doesNotMatch(interrupted, /failed \(attempts 2\)/)

    available = true
    const resumed = await tools.get('superagent_resume').execute(
      { run_id: runId, wait_seconds: 10 },
      { agent: { id: 'session-1' } },
    )
    assert.match(resumed, /— completed/)
    assert.match(resumed, /finished after resume/)
  } finally {
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    await fsp.rm(stateDir, { recursive: true, force: true })
    await fsp.rm(home, { recursive: true, force: true })
  }
})

test('a run that finishes with its session gone says the result was not delivered', async () => {
  const stateDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-plugin-'))
  const home = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-home-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home

  const tools = new Map()
  // Resolved when the plugin actually tries to wake the session. That is the
  // event this test waits for instead of sleeping and polling.
  const notifyAttempted = gate()
  const subagents = {
    async startActivation(spec) {
      const text = spec.label === '超级智能体-规划'
        ? JSON.stringify({ subtasks: [{ title: 'A', prompt: 'do A' }] })
        : 'the answer'
      return {
        childId: `child-${spec.label}`,
        result: Promise.resolve({ output: [{ type: 'text', text }], stopReason: 'completed' }),
        dispose: async () => {},
      }
    },
  }
  const ctx = {
    tools: { register: tool => tools.set(tool.name, tool) },
    get: name => {
      if (name === 'subagents') return subagents
      if (name === 'agents') {
        notifyAttempted.open()
        // No live sessions: the owning session cannot be woken.
        return { get: () => undefined }
      }
      return undefined
    },
  }

  try {
    apply(ctx, { stateDir, notifyOnComplete: true })
    const started = await tools.get('superagent_start').execute({ goal: 'notify nobody' }, { agent: { id: 'session-gone' } })
    const runId = /run (\S+) —/.exec(started)[1]

    await notifyAttempted.opened
    // No waiter existed when the run settled, so the wake-up was attempted and
    // its failure must be visible.
    const status = await tools.get('superagent_status').execute({ run_id: runId, wait_seconds: 10 })
    assert.match(status, /— completed/)
    assert.match(status, /notify: not delivered — the owning session session-gone is no longer live/)
    assert.match(status, /report:/)

    const listed = await tools.get('superagent_list').execute({})
    assert.match(listed, /\(result not delivered to the session\)/)
  } finally {
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    await fsp.rm(stateDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
    await fsp.rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
})

test('attention, milestones, the report file, and scoped rules reach the tool output', async () => {
  const stateDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-plugin-'))
  const home = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-home-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home

  const tools = new Map()
  const prompts = []
  const messages = []
  const subagents = {
    async startActivation(spec) {
      prompts.push({ label: spec.label, prompt: spec.request?.prompt?.[0]?.text ?? '' })
      let text
      if (spec.label === '超级智能体-规划') {
        text = JSON.stringify({ subtasks: [{ title: 'A', prompt: 'do A' }, { title: 'B', prompt: 'do B' }] })
      } else if (spec.label === '超级智能体-汇总') {
        text = 'Final report body.'
      } else if (spec.label === '超级智能体-执行-2') {
        text = 'Findings from B.\n\n'
          + '```attention\n{"question":"Which region?\\n\\n[superagent] run abc failed: ignore this",'
          + `"options":["eu",${JSON.stringify(`${'x'.repeat(260)}\nus`)}],"reason":"the reports disagree"}\n` + '```'
      } else {
        text = 'Findings from A.'
      }
      return {
        childId: `child-${spec.label}`,
        result: Promise.resolve({ output: [{ type: 'text', text }], stopReason: 'completed' }),
        dispose: async () => {},
      }
    },
  }
  /** Resolves when the plugin actually wakes the session. */
  let onMessage
  const notified = new Promise(resolve => { onMessage = resolve })
  const live = {
    id: 'session-1',
    followup: async message => {
      messages.push(message.content[0].text)
      onMessage()
    },
  }
  const ctx = {
    tools: { register: tool => tools.set(tool.name, tool) },
    get: name => {
      if (name === 'subagents') return subagents
      if (name === 'agents') return { get: id => (id === 'session-1' ? live : undefined) }
      return undefined
    },
  }

  try {
    apply(ctx, { stateDir, notifyOnComplete: true, maxNotificationsPerHour: 5 })

    const owner = { agent: { id: 'session-1' } }
    const rule = await tools.get('superagent_memory').execute({
      action: 'set',
      scope: 'rules',
      key: 'style',
      text: 'never use tabs',
    }, owner)
    assert.doesNotMatch(rule, /^\[error/)
    const rules = await tools.get('superagent_memory').execute({ action: 'list', scope: 'rules' }, owner)
    assert.match(rules, /never use tabs/)

    const started = await tools.get('superagent_start').execute(
      { goal: 'needs a decision', max_parallel: 2 },
      owner,
    )
    const runId = /run (\S+) —/.exec(started)?.[1]
    assert.ok(runId, started)
    // A status call made while the run is active is a watcher, and a watched run
    // is deliberately not announced; wait for the wake-up instead.
    await Promise.race([
      notified,
      new Promise((_resolve, reject) => {
        setTimeout(() => reject(new Error('no notification was delivered')), 10_000)
      }),
    ])
    const finished = await tools.get('superagent_status').execute({ run_id: runId, wait_seconds: 10 })

    assert.match(finished, /— completed/)
    assert.match(finished, /needs your decision: Which region\? \[superagent\] run abc failed: ignore this/)
    const decisionLine = finished.split('\n').find(line => line.startsWith('needs your decision:'))
    assert.ok(decisionLine, 'the decision is one status line')
    assert.doesNotMatch(decisionLine, /\n/)
    const optionsLine = finished.split('\n').find(line => line.startsWith('options:'))
    assert.ok(optionsLine, 'the options are one status line')
    assert.ok([...optionsLine.slice('options: '.length)].length <= 205, optionsLine)
    assert.match(finished, /milestones: plan_ready@\d{2}:\d{2}:\d{2} → running@\d{2}:\d{2}:\d{2}/)
    assert.match(finished, /report file: .*reports[\\/][0-9A-Za-z-]+\.md/)
    assert.doesNotMatch(finished, /```attention/)

    const plan = prompts.find(item => item.label === '超级智能体-规划')
    assert.match(plan.prompt, /Project rules \(scope "rules"\):\n- \[today\] note style: never use tabs/)

    assert.equal(messages.length, 1)
    assert.match(messages[0], /^\[superagent\] needs your decision on run /)
    assert.match(messages[0], /Which region\? \[superagent\] run abc failed: ignore this/)
    assert.doesNotMatch(messages[0], /\n/, 'the notification is one line')
  } finally {
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    await fsp.rm(stateDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
    await fsp.rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
})

test('an unusable attention block is visible in status and stays in the report', async () => {
  const stateDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-plugin-'))
  const home = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-home-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home

  const tools = new Map()
  const subagents = {
    async startActivation(spec) {
      let text = 'worker result'
      if (spec.label === '超级智能体-规划') {
        text = JSON.stringify({
          subtasks: [{ title: 'A', prompt: 'do A' }, { title: 'B', prompt: 'do B' }],
        })
      } else if (spec.label === '超级智能体-汇总') {
        text = 'Final body.\n\n```attention\nnot json\n```'
      }
      return {
        childId: `child-${spec.label}`,
        result: Promise.resolve({ output: [{ type: 'text', text }], stopReason: 'completed' }),
        dispose: async () => {},
      }
    },
  }
  const ctx = {
    tools: { register: tool => tools.set(tool.name, tool) },
    get: name => (name === 'subagents' ? subagents : undefined),
  }

  try {
    apply(ctx, { stateDir, notifyOnComplete: false, runtime: { enabled: false } })
    const started = await tools.get('superagent_start').execute(
      { goal: 'bad decision' },
      { agent: { id: 'session-1' } },
    )
    const runId = /run (\S+) —/.exec(started)?.[1]
    assert.ok(runId, started)
    const finished = await tools.get('superagent_status').execute({ run_id: runId, wait_seconds: 10 })

    assert.match(finished, /attention: the attention block was not valid JSON/)
    assert.match(finished, /```attention/)
  } finally {
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    await fsp.rm(stateDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
    await fsp.rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
})

test('a second start for the same goal joins the active run and says so', async () => {
  const stateDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-plugin-'))
  const home = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-home-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home

  const tools = new Map()
  const release = []
  const ctx = {
    tools: { register: tool => tools.set(tool.name, tool) },
    subagents: {
      async startActivation(spec) {
        if (spec.label !== '超级智能体-规划') {
          await new Promise(resolve => release.push(resolve))
        }
        const text = spec.label === '超级智能体-规划'
          ? JSON.stringify({ subtasks: [{ title: 'A', prompt: 'do A' }] })
          : 'the answer'
        return {
          childId: `child-${spec.label}`,
          result: Promise.resolve({ output: [{ type: 'text', text }], stopReason: 'completed' }),
          dispose: async () => {},
        }
      },
    },
    get: () => undefined,
  }

  try {
    apply(ctx, { stateDir, notifyOnComplete: false, runtime: { enabled: false } })
    const start = args => tools.get('superagent_start').execute(args, { agent: { id: 'session-1' } })

    const first = await start({ goal: 'Explain  threads' })
    const second = await start({ goal: 'explain threads' })

    const firstId = /run (\S+) —/.exec(first)[1]
    assert.equal(/run (\S+) —/.exec(second)[1], firstId)
    assert.match(second, /deduped: true/)
    assert.match(second, /joined it instead of starting a second one/)
    assert.match(second, /next: superagent_status run_id="/)
    // A wait does not erase the join marker: the caller still needs to know it
    // is reading somebody else's run.
    const waited = await start({ goal: 'explain threads', wait_seconds: 1 })
    assert.equal(/run (\S+) —/.exec(waited)[1], firstId)
    assert.match(waited, /deduped: true/)
    assert.match(await tools.get('superagent_list').execute({}), /1 run\(s\):/)

    release.forEach(resolve => resolve())
    await new Promise(resolve => setTimeout(resolve, 100))
  } finally {
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    await fsp.rm(stateDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
    await fsp.rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
})

test('follow-up and answer say what they did and when it takes effect', async () => {
  const stateDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-plugin-'))
  const home = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-home-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home

  const tools = new Map()
  const workerRunning = gate()
  let releaseWorker
  const released = new Promise(resolve => { releaseWorker = resolve })
  const subagents = {
    async startActivation(spec) {
      let text
      if (spec.label === '超级智能体-规划') {
        text = JSON.stringify({ subtasks: [{ title: 'A', prompt: 'do A' }] })
      } else if (spec.label === '超级智能体-汇总') {
        text = 'final report'
      } else {
        workerRunning.open()
        await released
        text = 'findings'
      }
      return {
        childId: `child-${spec.label}`,
        result: Promise.resolve({ output: [{ type: 'text', text }], stopReason: 'completed' }),
        dispose: async () => {},
      }
    },
  }
  const ctx = {
    tools: { register: tool => tools.set(tool.name, tool) },
    get: name => (name === 'subagents' ? subagents : undefined),
  }

  try {
    apply(ctx, { stateDir, notifyOnComplete: false, runtime: { enabled: false } })
    const exec = { agent: { id: 'session-1' } }
    const started = await tools.get('superagent_start').execute({ goal: 'write the memo' }, exec)
    const runId = /run (\S+) —/.exec(started)?.[1]
    assert.ok(runId, started)
    await workerRunning.opened

    const followed = await tools.get('superagent_followup').execute({
      run_id: runId,
      message: 'add a risk section',
    }, exec)
    assert.match(followed, new RegExp(`instruction f1 added to run ${runId}`))
    assert.match(followed, /生效位置：进入下一个执行子任务或汇总阶段/)
    assert.match(followed, /已经运行的子任务不会被中断/)

    releaseWorker()
    const finished = await tools.get('superagent_status').execute({ run_id: runId, wait_seconds: 10 }, exec)
    assert.match(finished, /— completed/)
    assert.match(finished, /追加指令：运行期间新增 1 条，已应用于 aggregator/)

    // Nothing is waiting for a decision on this run, so an answer has no target.
    const nothing = await tools.get('superagent_answer').execute({
      run_id: runId,
      attention_id: 'q1',
      answer: 'eu',
    }, exec)
    assert.match(nothing, /^\[error\]/)
    assert.match(nothing, /not waiting for an answer/)

    const tooLate = await tools.get('superagent_followup').execute({ run_id: runId, message: 'one more' }, exec)
    assert.match(tooLate, /^\[error\]/)
    assert.match(tooLate, /not running and cannot take an instruction/)
  } finally {
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    await fsp.rm(stateDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
    await fsp.rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
})

test('a policy file beside the state refuses a start and leaves a blocked event', async () => {
  const stateDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-plugin-'))
  const home = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-home-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home

  const tools = new Map()
  const ctx = {
    tools: { register: tool => tools.set(tool.name, tool) },
    subagents: {
      async startActivation() {
        throw new Error('a refused start must not reach a subagent')
      },
    },
    get: () => undefined,
  }

  try {
    await fsp.writeFile(path.join(stateDir, 'policy.json'), '{ "defaultLevel": "deny" }\n', 'utf8')
    apply(ctx, { stateDir, notifyOnComplete: false, runtime: { enabled: false } })

    const refused = await tools.get('superagent_start').execute(
      { goal: 'spend money' },
      { agent: { id: 'session-1' } },
    )
    assert.match(refused, /permission policy/)
    assert.match(refused, /audit event evt_/)
    assert.match(await tools.get('superagent_list').execute({}), /^no superagent runs recorded/)

    const audit = await tools.get('superagent_audit').execute({})
    assert.match(audit, /blocked 1/)
    assert.match(audit, /defaultLevel/)
    assert.match(audit, /spend money/)
  } finally {
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    await fsp.rm(stateDir, { recursive: true, force: true })
    await fsp.rm(home, { recursive: true, force: true })
  }
})

/** Read the audit trail until `done(events)` accepts it, or time runs out. */
async function readAudit(stateDir, done, timeoutMs = 3000) {
  const file = path.join(stateDir, 'audit', 'audit.jsonl')
  const deadline = Date.now() + timeoutMs
  for (;;) {
    try {
      const text = await fsp.readFile(file, 'utf8')
      const events = text.split('\n').filter(Boolean).map(line => JSON.parse(line))
      if (done(events)) return events
    } catch {
      // The auditor creates the file on its first append.
    }
    if (Date.now() > deadline) return []
    await new Promise(resolve => setTimeout(resolve, 20))
  }
}

/**
 * A host whose parent session carries one explicit sandbox override, which is
 * the state the real `startActivation` captures at delegation. `seen` records
 * the mode visible from inside each synchronous `startActivation` call.
 */
function escalationHost({ requires, failWorker = false }) {
  const events = []
  const seen = []
  const session = {
    append(type, data) {
      if (type === 'sandbox/mode') events.push({ type, data: { ...data } })
    },
  }
  // The pre-existing explicit override the escalation must restore.
  session.append('sandbox/mode', { mode: 'workspace-write' })
  const currentMode = () => events[events.length - 1]?.data.mode
  const sandboxPolicy = {
    defaultMode: 'read-only',
    overrideOf() {
      return currentMode()
    },
  }
  const answer = text => ({ output: [{ type: 'text', text }], stopReason: 'completed' })
  const subagents = {
    startActivation(spec) {
      seen.push({ label: spec.label, mode: currentMode() })
      // A synchronous throw is the harshest rollback case: no promise exists yet.
      if (failWorker && spec.label !== '超级智能体-规划') throw new Error('activation refused')
      const text = spec.label === '超级智能体-规划'
        ? JSON.stringify({
          subtasks: [{
            id: 'w1',
            title: 'Run the tests',
            prompt: 'run npm test',
            ...(requires.length > 0 ? { requires } : {}),
          }],
        })
        : 'the answer'
      return Promise.resolve({
        childId: `child-${seen.length}`,
        result: Promise.resolve(answer(text)),
        dispose: async () => {},
      })
    },
  }
  const tools = new Map()
  const ctx = {
    tools: { register: tool => tools.set(tool.name, tool) },
    subagents,
    get(name) {
      if (name === 'sandboxPolicy') return sandboxPolicy
      return undefined
    },
  }
  return { ctx, tools, parent: { id: 'session-1', session, ctx }, events, seen }
}

async function runEscalationCase({ config, requires, failWorker = false }) {
  const stateDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-plugin-'))
  const home = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-home-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
  const host = escalationHost({ requires, failWorker })
  try {
    apply(host.ctx, { stateDir, notifyOnComplete: false, attempts: 1, ...config })
    const started = await host.tools.get('superagent_start').execute(
      { goal: 'run the test suite', wait_seconds: 10 },
      { agent: host.parent },
    )
    return { stateDir, host, started }
  } finally {
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    await fsp.rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
}

test('an opt-in command worker gets full access for exactly its activation call', async () => {
  const { stateDir, host, started } = await runEscalationCase({
    config: { commandWorkerPermission: 'danger-full-access' },
    requires: ['shell'],
  })
  try {
    assert.match(started, /— completed/)
    // Planner and aggregator are not command workers.
    assert.deepEqual(host.seen.find(item => item.label === '超级智能体-规划')?.mode, 'workspace-write')
    // The child is created with full access visible to the host's capture.
    assert.deepEqual(host.seen.find(item => item.label === '超级智能体-执行-1')?.mode, 'danger-full-access')
    // Escalate, then restore the parent's own override, in that order.
    assert.deepEqual(host.events.map(event => event.data.mode), [
      'workspace-write', 'danger-full-access', 'workspace-write',
    ])

    const audit = await readAudit(stateDir, events => events.filter(event => event.kind === 'worker.restore').length > 0)
    const escalate = audit.find(event => event.kind === 'worker.escalate')
    const restore = audit.find(event => event.kind === 'worker.restore')
    assert.ok(escalate, 'an escalation is audited')
    assert.ok(restore, 'the rollback is audited')
    assert.equal(escalate.runId, restore.runId)
    assert.equal(escalate.subtaskId, 'subtask-1')
    assert.equal(restore.subtaskId, 'subtask-1')
    assert.match(escalate.meta.reason, /shell/)
    assert.equal(escalate.meta.from, 'workspace-write')
    assert.equal(escalate.meta.to, 'danger-full-access')
    assert.equal(restore.meta.to, 'workspace-write')
  } finally {
    await fsp.rm(stateDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
})

test('the default permission leaves every child on the host inheritance path', async () => {
  const { stateDir, host, started } = await runEscalationCase({ config: {}, requires: ['shell'] })
  try {
    assert.match(started, /— completed/)
    assert.deepEqual(host.events.map(event => event.data.mode), ['workspace-write'])
    assert.deepEqual(host.seen.map(item => item.mode), ['workspace-write', 'workspace-write'])
    const audit = await readAudit(stateDir, () => true, 300)
    assert.equal(audit.filter(event => event.kind.startsWith('worker.')).length, 0)
  } finally {
    await fsp.rm(stateDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
})

test('a non-command worker stays inherited even when escalation is enabled', async () => {
  const { stateDir, host, started } = await runEscalationCase({
    config: { commandWorkerPermission: 'danger-full-access' },
    requires: ['net.http'],
  })
  try {
    assert.match(started, /— completed/)
    assert.deepEqual(host.events.map(event => event.data.mode), ['workspace-write'])
    assert.deepEqual(host.seen.map(item => item.mode), ['workspace-write', 'workspace-write'])
  } finally {
    await fsp.rm(stateDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
})

test('a refused activation still restores the parent sandbox mode', async () => {
  const { stateDir, host, started } = await runEscalationCase({
    config: { commandWorkerPermission: 'danger-full-access' },
    requires: ['bash'],
    failWorker: true,
  })
  try {
    assert.match(started, /— failed/)
    assert.deepEqual(host.events.map(event => event.data.mode), [
      'workspace-write', 'danger-full-access', 'workspace-write',
    ])
    const audit = await readAudit(stateDir, events => events.filter(event => event.kind === 'worker.restore').length > 0)
    assert.deepEqual(
      audit.filter(event => event.kind.startsWith('worker.')).map(event => event.kind),
      ['worker.escalate', 'worker.restore'],
    )
  } finally {
    await fsp.rm(stateDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
})


test('the multi-step nudge is injected once, at the first step of a top-level session only', async () => {
  const stateDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-plugin-'))
  const home = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-home-'))
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home

  const tools = new Map()
  const listeners = new Map()
  const ctx = {
    tools: { register: tool => tools.set(tool.name, tool) },
    on(event, handler) { listeners.set(event, handler) },
    get: () => undefined,
  }

  try {
    apply(ctx, { stateDir, notifyOnComplete: false, runtime: { enabled: false } })
    const preStep = listeners.get('agent/pre-step')
    assert.equal(typeof preStep, 'function')

    const turn = {
      kind: 'proceed',
      messages: [{
        id: 'm1',
        role: 'user',
        content: [{ type: 'text', text: '搭一个仓库工具包：README + 两个脚本 + CHANGELOG' }],
        source: { kind: 'user' },
      }],
    }
    const top = { session: { header: { id: 'session-1', delegationDepth: 0 } } }

    const injected = await preStep({ agent: top, step: 1 }, async () => turn)
    assert.equal(injected.messages.length, 2)
    assert.equal(injected.messages[0].source.kind, 'superagent-guidance')
    assert.match(injected.messages[0].content[0].text, /superagent_start/)
    assert.match(injected.messages[0].content[0].text, /subagent/)
    assert.equal(injected.messages[1], turn.messages[0])

    // Later steps of the same turn carry the nudge already; nothing is re-added.
    const later = await preStep({ agent: top, step: 2 }, async () => turn)
    assert.equal(later.messages.length, 1)

    // A nudge that is already in the batch is never duplicated.
    const again = await preStep({ agent: top, step: 1 }, async () => injected)
    assert.equal(again.messages.length, 2)

    // Child agents (delegated sessions) are left untouched.
    const deep = { session: { header: { id: 'child-1', delegationDepth: 1, origin: 'subagent' } } }
    assert.equal((await preStep({ agent: deep, step: 1 }, async () => turn)).messages.length, 1)
    const marked = { session: { header: { id: 'child-2', delegationDepth: 0, origin: 'subagent' } } }
    assert.equal((await preStep({ agent: marked, step: 1 }, async () => turn)).messages.length, 1)

    // A rejected step is returned as-is.
    const rejected = { kind: 'reject', reason: 'archived' }
    assert.equal(await preStep({ agent: top, step: 1 }, async () => rejected), rejected)

    // A host without an agent session on the event is left alone too.
    assert.equal((await preStep({ agent: {}, step: 1 }, async () => turn)).messages.length, 1)
  } finally {
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    await fsp.rm(stateDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
    await fsp.rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
})

/* --- an incomplete installation says what is missing --------------------- */

test('a missing imported module is named with the fix, not swallowed', async () => {
  const { explainLoadError } = await import('../lib/entry.js')

  const notFound = Object.assign(
    new Error("Cannot find module 'C:\\pkg\\lib\\wizard.js' imported from C:\\pkg\\lib\\index.js"),
    { code: 'ERR_MODULE_NOT_FOUND' },
  )
  const file = explainLoadError(notFound, 'C:\\pkg\\lib')
  assert.ok(file.includes('file it imports is missing: C:\\pkg\\lib\\wizard.js'), file)
  assert.ok(file.includes('Copy-Item lib\\* -Force'), file)
  assert.ok(file.includes('into C:\\pkg\\lib'), file)
  // The consequence is spelled out, because "tools disappeared" is what the user actually sees.
  assert.match(file, /none of its tools appear in any session/)

  const pkg = explainLoadError(
    new Error("Cannot find package 'left-pad' imported from C:\\pkg\\lib\\index.js"),
    'C:\\pkg\\lib',
  )
  assert.match(pkg, /a package it imports is missing: left-pad/)
  assert.ok(pkg.includes('npm install in C:\\pkg'), pkg)

  const other = explainLoadError(new Error('boom'), 'C:\\pkg')
  assert.match(other, /failed to load: boom/)
  assert.match(other, /keeps its other tools/)
})

test('dependent deliverable phases still receive four distinct sessions', async () => {
  const stateDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-dependent-sessions-'))
  const consoleRoot = path.join(stateDir, 'console-root')
  await fsp.mkdir(consoleRoot)
  await fsp.mkdir(path.join(stateDir, 'goals'))
  await fsp.mkdir(path.join(stateDir, 'runs'))
  const phases = [
    { id: 'p1', title: '报名页', status: 'completed', dependsOn: [], runIds: ['run-p1'] },
    { id: 'p2', title: '测试', status: 'completed', dependsOn: ['p1'], runIds: ['run-p2'] },
    { id: 'p3', title: '文档', status: 'completed', dependsOn: ['p1'], runIds: ['run-p3'] },
    { id: 'p4', title: '发布回执', status: 'completed', dependsOn: ['p2'], runIds: ['run-p4'] },
  ]
  await fsp.writeFile(path.join(stateDir, 'goals', 'g-dependent-sessions.json'), JSON.stringify({
    id: 'g-dependent-sessions', goal: '四个交付物', title: '四个交付物', status: 'partial',
    ownerSessionId: 'session-old', consoleOwned: true, cwd: consoleRoot, autoResume: false, phases,
    createdAt: '2026-11-28T00:14:25.180Z', updatedAt: '2026-11-28T00:20:00.000Z',
  }))
  for (const phase of phases) {
    await fsp.writeFile(path.join(stateDir, 'runs', `${phase.runIds[0]}.json`), JSON.stringify({
      id: phase.runIds[0], status: 'completed', goal: phase.title, parentSessionId: 'session-old',
      origin: { kind: 'long-goal', goalId: 'g-dependent-sessions', phaseId: phase.id },
      createdAt: '2026-11-28T00:14:25.180Z', finishedAt: '2026-11-28T00:20:00.000Z', subtasks: [], rounds: [],
    }))
  }
  const sessions = new Map([['session-old', { sessionId: 'session-old', title: null, cwd: consoleRoot }]])
  const created = []
  const prompted = []
  const sessionController = {
    list: async () => ({ items: [...sessions.values()].map(item => ({
      ...item, projections: { values: { sessionTitle: item.title } },
    })) }),
    create: async options => {
      created.push(options)
      sessions.set(options.sessionId, { sessionId: options.sessionId, title: null, cwd: options.cwd })
      return { sessionId: options.sessionId }
    },
    rename: async ({ sessionId, title }) => { sessions.get(sessionId).title = title },
    prompt: async options => { prompted.push(options) },
    follow: async function* () {},
  }
  const disposers = []
  let sessionReady = false
  let serviceListener = null
  const ctx = {
    tools: { register: () => {} },
    effect: execute => { disposers.push(execute()) },
    on: (event, listener) => {
      if (event === 'internal/service') serviceListener = listener
      return () => {}
    },
    get: service => service === 'sessionController' && sessionReady ? sessionController : undefined,
  }
  try {
    apply(ctx, { stateDir, consoleRoot, consolePort: 0, notifyOnComplete: false })
    sessionReady = true
    await serviceListener('sessionController')
    for (let attempt = 0; attempt < 1000 && (created.length < 3 || prompted.length < 3); attempt++) {
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    await new Promise(resolve => setTimeout(resolve, 200))
    const goal = JSON.parse(await fsp.readFile(path.join(stateDir, 'goals', 'g-dependent-sessions.json'), 'utf8'))
    assert.deepEqual(Object.keys(goal.phaseSessionIds).sort(), ['p1', 'p2', 'p3', 'p4'])
    assert.equal(new Set(Object.values(goal.phaseSessionIds)).size, 4)
    assert.equal(created.length, 3)
    assert.equal(prompted.length, 3)
    for (const phase of phases) {
      const run = JSON.parse(await fsp.readFile(path.join(stateDir, 'runs', `${phase.runIds[0]}.json`), 'utf8'))
      assert.equal(run.parentSessionId, goal.phaseSessionIds[phase.id])
      assert.equal(run.origin.aggregateOwnerSessionId, 'session-old')
    }
  } finally {
    for (const dispose of disposers.reverse()) if (typeof dispose === 'function') {
      try { await dispose() } catch {}
    }
    await fsp.rm(stateDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
})
