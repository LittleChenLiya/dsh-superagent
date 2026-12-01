import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const clientPath = path.join(packageRoot, 'lib', 'client.js')
const pkg = JSON.parse(await readFile(path.join(packageRoot, 'package.json'), 'utf8'))

/**
 * Materialize lib/client.js the way the host does: provide a module loader on
 * `window`, import the file, and hand its factory a minimal `require`.
 * @returns {Promise<object>} the module exports the host would see.
 */
async function materialize(overrides = null, hooks = {}, windowWidth) {
  let captured = null
  globalThis.window = {
    innerWidth: windowWidth,
    __ModuleLoader__: {
      load: descriptor => {
        captured = descriptor
      },
    },
  }
  const react = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    cloneElement: (node, props) => ({ ...node, props: { ...node.props, ...props } }),
    useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: () => {},
    useRef: value => ({ current: value }),
    ...hooks,
  }
  // The host hands plugin clients its own component library (route A). The
  // stub keeps the module resolvable without a browser; it deliberately ships
  // no icons so the entry glyph falls back to the inline mark.
  const primitives = {
    Button: props => ({ type: 'button', props, children: [] }),
    FishLogo: props => ({ type: 'svg', props, children: [] }),
    IconPluginPinwheelOutlineRegular: props => ({ type: 'svg', props, children: [] }),
    IconPanelLeftOutlineRegular: props => ({ type: 'svg', props, children: [] }),
    IconPanelRightOutlineRegular: props => ({ type: 'svg', props, children: [] }),
    IconSearchOutlineRegular: props => ({ type: 'svg', props, children: [] }),
    ...overrides,
  }
  await import(`${pathToFileURL(clientPath).href}?t=${Date.now()}`)
  assert.ok(captured, 'the client bundle must call window.__ModuleLoader__.load')
  return {
    descriptor: captured,
    exports: captured.factory(specifier => {
      if (specifier === 'react') return react
      if (specifier === '@deepseek-ai/dsh-client-ui-primitives') return primitives
      throw new Error(`unexpected specifier ${specifier}`)
    }),
  }
}

test('second-batch payload builders preserve the backend contracts', async () => {
  const { exports } = await materialize()
  const cron = exports.automationRuleFromDraft({
    name: ' 日报 ', description: ' summary ', triggerType: 'cron', cron: ' 0 9 * * * ', timeZone: 'UTC',
    everyMs: '', source: '', eventTypes: '', prompt: ' 汇总项目 ', relativePath: ' artifacts/daily.md ',
    events: ['completed', 'failed', 'completed'], maxRuns: '10', maxModelCalls: '', maxTokens: '2000', maxCost: '100',
  })
  assert.deepEqual(cron, {
    name: '日报', description: 'summary', trigger: { type: 'cron', cron: '0 9 * * *', timeZone: 'UTC' },
    action: { type: 'run', prompt: '汇总项目' }, output: { relativePath: 'artifacts/daily.md' },
    notify: { events: ['completed', 'failed', 'completed'] },
    budget: { maxRuns: 10, maxModelCalls: null, maxTokens: 2000, maxCost: 100 },
  })
  const source = exports.automationRuleFromDraft({
    triggerType: 'source', source: ' github ', eventTypes: ' push, pull_request, ', prompt: 'review', relativePath: 'out/review.md',
  })
  assert.deepEqual(source.trigger, { type: 'source', source: 'github', eventTypes: ['push', 'pull_request'] })
  const every = exports.automationRuleFromDraft({ triggerType: 'every', everyMs: '60000', prompt: 'tick', relativePath: 'out/tick.md' })
  assert.deepEqual(every.trigger, { type: 'every', everyMs: 60000 })
  assert.equal(exports.automationRuleFromDraft({ triggerType: 'every', everyMs: '1.5', prompt: 'x', relativePath: 'x.md' }).trigger.everyMs, 1.5,
    'invalid numeric input is not silently converted into an unlimited budget')
  assert.equal(exports.automationTriggerLabel({ trigger: { type: 'every', everyMs: 120000 } }), '每 2 分钟')

  const model = {
    project: { cwd: '/work/a' }, detail: { id: 'run-1', goal: '发布', model: 'test/model' },
    more: { cloudWorker: { provider: 'remote', model: 'cloud/model' } },
  }
  const spec = exports.cloudWorkSpecFromDraft(model, {
    runId: 'run-1', subtaskId: 'release', attempt: '2', repoSnapshot: '/work/a', prompt: ' 构建 ',
    modelProvider: 'remote', modelRef: 'cloud/model', toolAllow: ' read_file, write_file, ', approvalMode: 'manual',
    maxTokens: '1000', maxCostUsd: '0.5', maxWallSeconds: '600', maxToolCalls: '8',
    deadline: '2026-12-01T09:30', checkpointRef: 'checkpoint/release',
  })
  assert.deepEqual(spec.run, { id: 'run-1' })
  assert.deepEqual(spec.subtask, { id: 'release' })
  assert.equal(spec.attempt, 2)
  assert.equal(spec.prompt, '构建')
  assert.deepEqual(spec.toolScope, { allow: ['read_file', 'write_file'] })
  assert.deepEqual(spec.budget, { maxTokens: 1000, maxCostUsd: 0.5, maxWallSeconds: 600, maxToolCalls: 8 })
  assert.equal(spec.deadline, new Date('2026-12-01T09:30').toISOString())
  assert.deepEqual(spec.checkpoint, { ref: 'checkpoint/release' })
  assert.equal(Object.keys(spec).some(key => /secret|password|credential|token/i.test(key)), false)

  const handoff = { registry: 'https://registry.npmjs.org', package: { name: '@scope/review-skill', version: '1.2.3' }, installed: false, executed: false }
  const command = exports.marketInstallCommand(handoff)
  assert.match(command, /^npm install --ignore-scripts --registry https:\/\/registry\.npmjs\.org '@scope\/review-skill@1\.2\.3'$/)
  assert.equal(exports.shareUrlOf({ token: 'shr_abc' }), '/superagent/api/share/shr_abc')
  const stableA = `art_cnVuLUE.${'A'.repeat(43)}`
  const stableB = `art_cnVuLTI.${'B'.repeat(43)}`
  assert.deepEqual(exports.availableArtifacts({ artifacts: [{ id: stableA, name: 'one' }, { id: stableA, name: 'duplicate' }],
    runs: [{ id: 'run-1', artifacts: [{ href: '/tmp/report.md', name: 'raw' }] }],
    workbench: { runs: [{ artifacts: [{ id: stableB, name: 'two' }] }] } }).map(item => item.shareId), [stableA, stableB])
})

test('global assistant saves carry immutable identity, fixed scopes and optimistic revisions', async () => {
  const { exports } = await materialize()
  assert.equal(exports.assistantDraftFromProfile({}).name, '超级智能体')
  const draft = exports.assistantDraftFromProfile({ name: 'Old', avatar: 'assistant', role: 'assistant',
    id: 'global-assistant', revision: 7, tools: ['read_file'], permissions: ['workspace.read'] })
  Object.assign(draft, { name: ' Release Assistant ', avatar: 'bot', provider: ' local ', model: ' test/model ',
    tools: 'read_file, write_file, read_file', permissions: 'workspace.read, memory.global', expectedRevision: 7 })
  const update = exports.assistantProfilePayload(draft, [{ id: 'global-assistant', role: 'assistant', revision: 7 }])
  assert.deepEqual(update, { action: 'update', id: 'global-assistant', expectedRevision: 7, patch: {
    name: 'Release Assistant', avatar: 'bot', provider: 'local', model: 'test/model',
    tools: ['read_file', 'write_file'], permissions: ['workspace.read', 'memory.global'],
    memoryScope: 'global', workspaceScope: 'global',
  } })
  assert.equal(Object.hasOwn(update.patch, 'id'), false)
  assert.equal(Object.hasOwn(update.patch, 'role'), false)
  const create = exports.assistantProfilePayload(draft, [])
  assert.equal(create.action, 'create')
  assert.equal(create.profile.id, 'global-assistant')
  assert.equal(create.profile.role, 'assistant')
  assert.equal(Object.hasOwn(create.profile, 'expectedRevision'), false)
  assert.throws(() => exports.assistantProfilePayload(draft, [
    { id: 'global-assistant', role: 'assistant' }, { id: 'another', role: 'assistant' },
  ]), /多个助理/)
})

test('approval risk is translated first and raw tool details stay collapsed', async () => {
  const { exports } = await materialize()
  const translated = exports.approvalRiskView({ toolName: 'shell.execute', callArguments: '{"cmd":"rm -rf build"}',
    riskSummary: '可能删除构建目录。', recommendation: '请确认目录后允许。' })
  assert.equal(translated.impact, '可能删除构建目录。')
  assert.equal(translated.recommendation, '请确认目录后允许。')
  assert.deepEqual(translated.details[0], ['工具', 'shell.execute'])
  assert.match(exports.approvalRiskView({ toolName: 'shell.execute' }).impact, /可能修改文件/)
  assert.doesNotMatch(exports.approvalRiskView({ toolName: 'shell.execute', callArguments: '{"cmd":"rm -rf build"}' }).impact, /cmd/)
  assert.match(exports.approvalRiskView({ toolName: 'shell.execute', callArguments: '{"cmd":"rm -rf build"}' }).impact, /执行命令/)
  assert.match(exports.approvalRiskView({ toolName: 'read_file' }).impact, /预计读取信息/)

  const approval = { id: 'approval-1', kind: 'approval', toolName: 'shell.execute', callArguments: '{"cmd":"rm -rf build"}',
    riskSummary: '可能删除构建目录。', recommendation: '请确认目录后允许。', ownerSessionId: 'chat-a' }
  const card = await panelHarness({ approvals: [approval], workbench: { projects: [], runs: [], goals: [],
    inbox: [{ id: 'inbox-1', kind: 'approval', item: approval, project: { cwd: '/work/a', name: 'A' } }] } },
    { defaultRailOpen: true })
  let nodes = await openInspectorPanel(card, 'inbox')
  assert.equal(card.model().more.panel, 'inbox')
  const detail = nodes.find(node => node.type === 'details' && node.props?.className === 'dsa-approval-details')
  assert.ok(detail, textOf(nodes))
  assert.equal(detail.props.open, undefined, 'raw tool name and arguments are collapsed by default')
  assert.ok(textOf(nodes).includes('影响'))
  assert.ok(textOf(nodes).includes('可能删除构建目录。'))
  assert.ok(textOf(nodes).includes('建议'))
  assert.ok(buttonIn(nodes, '允许一次'))
  assert.ok(buttonIn(nodes, '本会话都放行'))
  assert.ok(buttonIn(nodes, '拒绝'))
})

test('assistant next steps and blockers render inline without another panel', async () => {
  const card = await panelHarness({ messages: [{ id: 'm1', role: 'assistant', text: '已完成初稿。',
    nextSteps: ['复核证据', '提交评审'], blockers: ['缺少定价'] }] }, { homeVisible: false })
  const nodes = card.render()
  const status = nodes.find(node => node.props?.className === 'dsa-message-status')
  assert.ok(status)
  assert.ok(textOf(status).includes('下一步'))
  assert.ok(textOf(status).includes('复核证据'))
  assert.ok(textOf(status).includes('阻塞'))
  assert.ok(textOf(status).includes('缺少定价'))
  assert.equal(nodes.some(node => node.props?.['aria-label'] === '下一步' || node.props?.['aria-label'] === '阻塞'), false)
})

test('the client bundle parses as JavaScript', () => {
  const result = spawnSync(process.execPath, ['--check', clientPath], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
})

test('reloading the client refreshes an existing stylesheet without appending another one', async () => {
  const { exports } = await materialize()
  const id = 'dsh-superagent-native-style'
  const previous = { id, textContent: '.dsa-task-receipt{display:block}' }
  const originalDocument = globalThis.document
  const appended = []
  globalThis.document = {
    getElementById: requested => requested === id ? previous : null,
    head: { appendChild: element => appended.push(element) },
    createElement: () => ({}),
  }
  try {
    const ctx = { slots: { inject() {} } }
    exports.apply(ctx)
    assert.match(previous.textContent, /\.dsa-header\{[^}]*justify-content:flex-end/)
    assert.match(previous.textContent, /\.dsa-receipt-copy\{display:grid/)
    exports.apply(ctx)
    assert.equal(appended.length, 0)
  } finally {
    if (originalDocument === undefined) delete globalThis.document
    else globalThis.document = originalDocument
  }
})

test('the package declares its browser half consistently', () => {
  assert.deepEqual(pkg.dsh.client, { platform: 'web' })
  assert.equal(pkg.exports['./client'], './lib/client.js')
  assert.ok(pkg.files.includes('lib/client.js'), 'lib/client.js must be packed')
})

test('the bundle registers under the package id and exports apply/inject', async () => {
  const { descriptor, exports } = await materialize()
  assert.equal(descriptor.id, pkg.name)
  assert.equal(typeof exports.apply, 'function')
  assert.deepEqual(exports.inject, ['slots', 'uiWorkspace'])
})

test('apply seats the 超级智能体 entry between 插件 and 自动化任务', async () => {
  const { exports } = await materialize()
  const registered = []
  const ctx = {
    slots: {
      inject: (name, callback) => callback(),
      register: (props, component) => {
        registered.push({ props, component })
        return () => {}
      },
    },
  }
  exports.apply(ctx)
  const main = registered.find(entry => entry.props.name === 'main')
  const row = registered.find(entry => entry.props.name === 'sidebar.panellist')
  assert.equal(main?.props.key, 'superagent')
  assert.equal(row?.props.id, 'superagent')
  assert.equal(row?.props.label, '超级智能体')
  assert.ok(row.props.order > 0 && row.props.order < 10, 'the row sorts between 插件 (0) and 自动化任务 (10)')
  assert.equal(typeof row.component, 'function')
})

test('only the Host panellist creates the plugin entry and Rail search stays in place', async () => {
  const { exports } = await materialize()
  const registered = []
  exports.apply({ slots: {
    inject: (name, callback) => callback(),
    register: (props, component) => { registered.push({ props, component }); return () => {} },
  } })
  const brandedEntries = registered.filter(entry => entry.props.id === 'superagent' || entry.props.label === '超级智能体')
  assert.equal(brandedEntries.length, 1, 'the plugin must create exactly one branded entry')
  assert.equal(brandedEntries[0].props.name, 'sidebar.panellist')

  const card = await panelHarness({}, { defaultRailOpen: false })
  let nodes = card.render()
  assert.equal(nodes.some(node => node.props?.['data-plugin-entry'] === 'superagent'), false,
    'the internal sidebar must not duplicate the Host entry')
  assert.equal(nodes.some(node => node.props?.className === 'dsa-sidebar'), false)
  const railToggle = nodes.find(node => node.props?.['aria-label'] === '展开右侧栏')
  assert.ok(railToggle, 'the main header exposes the rightbar toggle')
  assert.deepEqual(nodes.filter(node => node.props?.className === 'dsa-header-action')
    .map(node => node.props['aria-label']), ['展开右侧栏'])
  assertRemovedMenuControls(nodes)
  railToggle.props.onClick()
  nodes = card.render()
  const head = nodes.find(node => String(node.props?.className ?? '').includes('dsa-side-head'))
  assert.ok(head, 'the workbench head is always mounted with the rightbar')
  assert.deepEqual([...walkTree(head)].filter(node => node.props?.['data-rail-search'] === 'true')
    .map(node => [node.props['aria-label'], node.props.title]), [['搜索任务与交付', '搜索任务与交付']])
  assert.equal([...walkTree(head)].some(node => node.props?.['aria-label'] === '收起右侧栏'), false,
    'the workbench head has no duplicate close icon')
  nodes = await openSearch(card)
  assert.equal(nodes.some(node => node.props?.className === 'dsa-inspector-drawer'), false,
    'Rail search becomes an inline input instead of opening a drawer')
  assert.ok(nodes.some(node => node.props?.['aria-label'] === '任务列表'),
    'Rail search renders its results inside the rail')
  assertRemovedMenuControls(nodes)
})

test('a failing seat never throws out of apply', async () => {
  const { exports } = await materialize()
  const ctx = {
    slots: {
      inject: () => {
        throw new Error('no slots here')
      },
      register: () => {
        throw new Error('unreachable')
      },
    },
  }
  assert.doesNotThrow(() => exports.apply(ctx))
})

test('a missing react still yields a plugin face the host accepts', async () => {
  const { descriptor } = await materialize()
  const exports = descriptor.factory(() => {
    throw new Error('react is not in the module table')
  })
  // The loader refuses the whole composition when `apply` is absent.
  assert.equal(typeof exports.apply, 'function')
  assert.doesNotThrow(() => exports.apply({ slots: { inject: () => {}, register: () => {} } }))
})

test('the main panel renders its own loading seat, without a frame', async () => {
  const { exports } = await materialize()
  const registered = []
  const ctx = {
    slots: {
      inject: (name, callback) => callback(),
      register: (props, component) => {
        registered.push({ props, component })
        return () => {}
      },
    },
  }
  exports.apply(ctx)
  const panel = registered.find(entry => entry.props.name === 'main')
  const shell = panel.component({})
  // The registered wrapper injects Host context; Panel owns the state hooks.
  const panelTree = typeof shell.type === 'function' ? shell.type({ ...shell.props, children: shell.children }) : shell
  const tree = typeof panelTree.type === 'function' ? panelTree.type({ ...panelTree.props, children: panelTree.children }) : panelTree
  assert.equal(tree.type, 'div')
  assert.equal(tree.props.className, 'dsa-root')
  const note = tree.children[0].children[0]
  assert.equal(note.props.className, 'dsa-note')
  assert.equal(note.children[0], '正在连接超级智能体…')

  const row = registered.find(entry => entry.props.name === 'sidebar.panellist')
  const icon = row.component({ size: 16, active: true })
  assert.equal(icon.type, 'img')
  assert.match(icon.props.src, /^data:image\/png;base64,/u)
  assert.equal(icon.props.width, 16)
  assert.equal(icon.props.height, 16)
})

test('memo/forwardRef host components are not mistaken for missing exports', async () => {
  // Regression: `typeof ui.MarkdownText === 'function'` rejected React.memo
  // objects, so assistant prose silently fell back to raw markdown text.
  const warnings = []
  const originalWarn = console.warn
  console.warn = (...args) => warnings.push(args.join(' '))
  try {
    await materialize({
      Button: { $$typeof: Symbol.for('react.forward_ref'), render: () => null },
      MarkdownText: { $$typeof: Symbol.for('react.memo'), type: () => null },
      UserMessageBubble: () => null,
      StateDot: () => null,
      Menu: () => null,
      Tooltip: () => null,
    })
  } finally {
    console.warn = originalWarn
  }
  const text = warnings.join('\n')
  assert.ok(!text.includes('MarkdownText'), text)
  assert.ok(!text.includes('Button'), text)
})

test('the ready panel links a scoped follow-up and a direct artifact preview from inspector search', async () => {
  const originalFetch = globalThis.fetch
  const requests = []
  globalThis.fetch = async route => {
    requests.push(String(route))
    return String(route).includes('/artifact?')
      ? { ok: true, text: async () => '# Feedback' }
      : String(route).includes('/runs/a?')
        ? jsonResponse(first)
        : jsonResponse({ artifacts: [] })
  }
  try {
    const first = { id: 'a', goal: 'Release notes', status: 'running', parentSessionId: 'chat-a',
      artifacts: [{ name: 'Feedback.md', href: 'feedback.md' }] }
    const goal = {
      id: 'g1', goal: first.goal, ownerSessionId: 'chat-a', status: 'running', decisions: [],
      phases: [
        { id: 'p1', title: 'Draft', status: 'running', runId: first.id },
        { id: 'p2', title: 'Review', status: 'pending', dependsOn: ['p1'] },
      ],
    }
    const patch = { selectedGoalId: goal.id, messages: [
      { id: 'receipt', role: 'assistant', text: '已接下任务', taskId: goal.id, at: Date.now() },
      { id: 'phase-receipt', role: 'assistant', text: '阶段 p1 已通过验收', taskId: goal.id,
        phaseId: 'p1', runId: first.id, at: Date.now() },
    ], workbench: { sessionId: 'chat-a', runs: [first], goals: [goal], inbox: [] } }
    const openSummary = async () => {
      const card = await panelHarness(patch, { defaultRailOpen: false })
      let nodes = card.render()
      assert.equal(nodes.some(node => String(node.props?.className ?? '').includes('dsa-task-receipt-card')), false)
      assert.equal(nodes.some(node => node.props?.className === 'dsa-hero'), false)
      nodes = await openSearch(card)
      const row = () => nodes.find(node => String(node.props?.className ?? '').includes('dsa-task-row')
        && node.props.title === first.goal)
      assert.ok(row(), 'search results expose the current task')
      await row().props.onClick()
      await settle()
      nodes = card.render()
      if (!nodes.some(node => node.props?.['data-flow-detail'])) {
        await row().props.onClick()
        await settle()
        nodes = card.render()
      }
      assert.ok(nodes.some(node => node.props?.['data-flow-detail']),
        `the selected task expands inline in the conversation flow: ${textOf(nodes).slice(-900)}`)
      return { card, nodes }
    }
    const artifactCase = await openSummary()
    const artifactDetail = artifactCase.nodes.find(node => node.props?.['data-flow-detail'])
    assert.ok(artifactDetail, `the selected task expands inline in the conversation flow: ${textOf(artifactCase.nodes).slice(-900)}`)
    const artifact = [...walkTree(artifactDetail)].find(node => node.type === 'button' && textOf(node).includes('查看产物'))
    assert.ok(artifact, 'the current-task artifact opens directly without the raw task list')
    await artifact.props.onClick()
    assert.equal(artifactCase.card.model().preview?.kind, 'md', JSON.stringify({ requests, reason: artifactCase.card.model().reason, detailError: artifactCase.card.model().detailError, previewError: artifactCase.card.model().previewError }))
    assert.equal(artifactCase.nodes.some(node => node.props?.title === '打开阶段 p1 的执行证据'), false,
      'phase receipts do not add a duplicate task card')

    const followupCase = await openSummary()
    const followupDetail = followupCase.nodes.find(node => node.props?.['data-flow-detail'])
    assert.ok(followupDetail)
    const followup = [...walkTree(followupDetail)].find(node => node.type === 'button' && textOf(node).includes('补充要求'))
    assert.ok(followup, 'the current-task summary exposes one scoped follow-up')
    await followup.props.onClick()
    assert.equal(followupCase.card.model().reply.taskId, goal.id)
  } finally {
    if (originalFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = originalFetch
  }
})

test('ordinary conversation keeps assistant bubbles without legacy task cards or badges', async () => {
  const card = await panelHarness({
    messages: [
      { id: 'user-request', role: 'user', text: '请处理发布', at: Date.now() },
      { id: 'plain-reply', role: 'assistant', text: '普通回复', at: Date.now() },
      { id: 'task-reply', role: 'assistant', text: '已接下这项任务。我会在后台推进。',
        receipt: 'registered', taskId: 'goal-1', at: Date.now() },
      { id: 'phase-reply', role: 'assistant', text: '阶段已完成。',
        receipt: 'accepted', taskId: 'goal-1', phaseId: 'p2', runId: 'run-phase', at: Date.now() },
    ],
    workbench: { name: '测试工作台', projects: [], runs: [
      { id: 'run-phase', goal: '阶段执行', status: 'completed', createdAt: Date.now() },
    ], inbox: [], goals: [
      { id: 'goal-1', title: '处理任务', goal: '处理任务', status: 'running', phases: [
        { id: 'p1', status: 'completed' }, { id: 'p2', status: 'running' },
      ] },
    ] },
  }, { defaultRailOpen: false, homeVisible: false })
  const nodes = card.render()
  const bubble = nodes.find(node => String(node.props?.className ?? '').includes('dsa-assistant-bubble'))
  assert.ok(bubble, 'plain assistant replies are wrapped in a bubble')
  assert.ok(textOf(bubble).includes('普通回复'))
  assert.equal(nodes.some(node => String(node.props?.className ?? '').includes('dsa-task-receipt-card')), false)
  assert.equal(nodes.some(node => String(node.props?.className ?? '').includes('dsa-brandmark')), false)
  assert.equal(textOf(nodes).includes('已接下这项任务'), false, 'generic receipt prose is not duplicated')
  assert.equal(textOf(nodes).includes('阶段已完成。'), false, 'phase receipts do not add duplicate cards')
})

test('dispatch metadata stays out of chat and task history mounts only from inspector search', async () => {
  const now = Date.now()
  const goals = [
    { id: 'g1', goal: '源码目录盘点', status: 'running', phases: [],
      subtasks: [{ index: 1, title: '前端工作线', status: 'running', childId: 'child-1' }] },
    { id: 'g2', goal: 'Git 工作树审计', status: 'completed', phases: [] },
  ]
  const card = await panelHarness({
    messages: [
      { id: 'user-request', role: 'user', text: '盘点这些任务', at: now },
      { id: 'dispatch-1', role: 'assistant', text: '已派出多个会话', taskIds: ['g1', 'g2', 'g2'], at: now },
      { id: 'worker-dispatch', role: 'assistant', text: '已派出子会话', taskId: 'g1', at: now },
    ],
    workbench: { goals, runs: [], inbox: [] },
  }, { defaultRailOpen: false })
  let nodes = card.render()
  assert.equal(nodes.some(node => node.props?.className === 'dsa-dispatch-strip'), false)
  assert.equal(nodes.some(node => String(node.props?.className ?? '').includes('dsa-task-receipt-card')), false)
  assert.equal(nodes.some(node => node.props?.['aria-label'] === '任务列表'), false)
  assert.equal(nodes.some(node => node.props?.className === 'dsa-task-home'), false)
  assertRemovedMenuControls(nodes)
  nodes = await openSearch(card)
  assert.ok(nodes.some(node => node.props?.['aria-label'] === '任务列表'), 'the task list is available from Rail search')
  assert.equal(nodes.some(node => node.props?.className === 'dsa-dispatch-strip'), false,
    'opening search does not move dispatch metadata into the task list')
  assertRemovedMenuControls(nodes)
})

test('openRun ignores stale responses and shows inline retry state', async () => {
  const originalFetch = globalThis.fetch
  const first = deferred()
  const second = deferred()
  globalThis.fetch = async url => url.includes('/runs/run-a?') ? first.promise : second.promise
  try {
    const card = await panelHarness({ detail: { id: 'run-old', goal: '旧详情', status: 'completed' } })
    const openingA = card.dispatch({ type: 'openRun', runId: 'run-a', owner: 'owner' })
    assert.equal(card.model().detail, null, 'switching runs clears the previous detail immediately')
    assert.equal(card.model().detailBusy, true)
    const loadingCard = await panelHarness({ detailBusy: true, detailTarget: { runId: 'run-a', owner: 'owner' } })
    const loading = loadingCard.render().find(node => String(node.props?.className ?? '').includes('loading-stale'))
    assert.ok(loading, 'the pending run exposes the stale-detail loading state')
    assert.equal(loading.props['aria-busy'], 'true')
    const openingB = card.dispatch({ type: 'openRun', runId: 'run-b', owner: 'owner' })
    second.resolve({ ok: true, status: 200, json: async () => ({ ok: true, data: { id: 'run-b', goal: 'B', status: 'running' } }) })
    await openingB
    first.resolve({ ok: true, status: 200, json: async () => ({ ok: true, data: { id: 'run-a', goal: 'A', status: 'running' } }) })
    await openingA
    assert.equal(card.model().detail.id, 'run-b')
    assert.equal(card.model().detailBusy, false)
  } finally {
    globalThis.fetch = originalFetch
  }

  let failRun = true
  globalThis.fetch = async url => {
    if (url.includes('/runs/run-c?') && failRun) {
      failRun = false
      return { ok: false, status: 503, json: async () => ({ message: '暂时不可用' }) }
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, data: { id: 'run-c', goal: 'C', status: 'running' } }) }
  }
  try {
    const card = await panelHarness()
    await card.dispatch({ type: 'openRun', runId: 'run-c', owner: 'owner' })
    assert.equal(card.model().detail, null)
    assert.match(card.model().detailError, /暂时不可用/)
    await card.dispatch({ type: 'retryRun' })
    assert.equal(card.model().detail.id, 'run-c')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('openWorker ignores stale child and parent responses and clears stale detail on failure', async () => {
  const originalFetch = globalThis.fetch
  const sessionResponse = deferred()
  globalThis.fetch = async () => sessionResponse.promise
  try {
    const card = await panelHarness({ detail: { id: 'run-1', parentSessionId: 'owner' } })
    const opening = card.dispatch({ type: 'openWorker', runId: 'run-1', childId: 'child-a' })
    card.setSession('chat-b')
    sessionResponse.resolve({ ok: true, status: 200, json: async () => ({ ok: true, data: { title: 'A', records: [] } }) })
    await opening
    assert.equal(card.model().workerSession, null)
    assert.equal(card.model().detail.id, 'run-1')
  } finally {
    globalThis.fetch = originalFetch
  }

  const first = deferred()
  const second = deferred()
  globalThis.fetch = async url => url.includes('/worker/child-a?') ? first.promise : second.promise
  try {
    const card = await panelHarness({ detail: { id: 'run-1', parentSessionId: 'owner' } })
    const openingA = card.dispatch({ type: 'openWorker', runId: 'run-1', childId: 'child-a' })
    const openingB = card.dispatch({ type: 'openWorker', runId: 'run-1', childId: 'child-b' })
    second.resolve({ ok: true, status: 200, json: async () => ({ ok: true, data: { title: 'B', records: [] } }) })
    await openingB
    first.resolve({ ok: true, status: 200, json: async () => ({ ok: true, data: { title: 'A', records: [] } }) })
    await openingA
    assert.equal(card.model().workerSession.id, 'child-b')
    assert.equal(card.model().workerSession.title, 'B')
  } finally {
    globalThis.fetch = originalFetch
  }

  const parentA = deferred()
  globalThis.fetch = async url => {
    if (url.includes('/runs/run-a?')) return parentA.promise
    if (url.includes('/runs/run-b?')) return { ok: true, status: 200, json: async () => ({ ok: true, data: { id: 'run-b', parentSessionId: 'owner' } }) }
    return { ok: true, status: 200, json: async () => ({ ok: true, data: { title: 'B child', records: [] } }) }
  }
  try {
    const card = await panelHarness({ detail: { id: 'run-old', goal: '旧任务', parentSessionId: 'owner' } })
    const openingA = card.dispatch({ type: 'openWorker', runId: 'run-a', childId: 'child-a' })
    assert.equal(card.model().detail, null)
    assert.equal(card.model().detailBusy, true)
    await card.dispatch({ type: 'openWorker', runId: 'run-b', childId: 'child-b' })
    parentA.resolve({ ok: true, status: 200, json: async () => ({ ok: true, data: { id: 'run-a', parentSessionId: 'owner' } }) })
    await openingA
    assert.equal(card.model().detail.id, 'run-b')
    assert.equal(card.model().workerSession.id, 'child-b')
  } finally {
    globalThis.fetch = originalFetch
  }

  globalThis.fetch = async () => { throw new Error('父任务不可用') }
  try {
    const card = await panelHarness({ detail: { id: 'run-old', goal: '旧任务', parentSessionId: 'owner' } })
    await card.dispatch({ type: 'openWorker', runId: 'run-c', childId: 'child-c' })
    assert.equal(card.model().detail, null)
    assert.equal(card.model().detailBusy, false)
    assert.match(card.model().detailError, /父任务不可用/)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('worker inline retry keeps the child target after a parent load failure', async () => {
  const originalFetch = globalThis.fetch
  let parentAttempts = 0
  globalThis.fetch = async url => {
    if (url.includes('/worker/child-c?')) return { ok: true, status: 200, json: async () => ({ ok: true, data: { title: 'C', records: [] } }) }
    parentAttempts += 1
    if (parentAttempts === 1) return { ok: false, status: 503, json: async () => ({ message: 'parent unavailable' }) }
    return { ok: true, status: 200, json: async () => ({ ok: true, data: { id: 'run-c', parentSessionId: 'owner', goal: 'C', status: 'running' } }) }
  }
  try {
    const card = await panelHarness()
    await card.dispatch({ type: 'openWorker', runId: 'run-c', childId: 'child-c' })
    assert.equal(card.model().detail, null)
    assert.match(card.model().detailError, /parent unavailable|操作未完成/)
    assert.equal(card.model().detailTarget.childId, 'child-c')
    await card.dispatch({ type: 'retryRun' })
    assert.equal(card.model().detail.id, 'run-c')
    assert.equal(card.model().workerSession.id, 'child-c')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('retryPreview ignores stale responses after another artifact opens', async () => {
  const originalFetch = globalThis.fetch
  const first = deferred()
  globalThis.fetch = async url => {
    if (url.endsWith('/a.md')) return first.promise
    return { ok: true, status: 200, text: async () => 'B body' }
  }
  try {
    const card = await panelHarness({ preview: { name: 'A', url: '/a.md', kind: 'md', item: {} } })
    const retryingA = card.dispatch({ type: 'retryPreview' })
    await card.dispatch({ type: 'artifact', item: { name: 'B', href: 'b.md', runId: 'run-1', owner: 'owner' } })
    first.resolve({ ok: true, status: 200, text: async () => 'A body' })
    await retryingA
    assert.match(card.model().preview.url, /b\.md/)
    assert.equal(card.model().previewText, 'B body')
  } finally {
    globalThis.fetch = originalFetch
  }

  const failedRetry = deferred()
  globalThis.fetch = async url => {
    if (url.endsWith('/a.md')) return failedRetry.promise
    return { ok: true, status: 200, text: async () => 'B body' }
  }
  try {
    const card = await panelHarness({ preview: { name: 'A', url: '/a.md', kind: 'md', item: {} } })
    const retryingA = card.dispatch({ type: 'retryPreview' })
    await card.dispatch({ type: 'artifact', item: { name: 'B', href: 'b.md', runId: 'run-1', owner: 'owner' } })
    failedRetry.resolve({ ok: false, status: 503, text: async () => 'A failed' })
    await retryingA
    assert.match(card.model().preview.url, /b\.md/)
    assert.equal(card.model().previewText, 'B body')
    assert.equal(card.model().previewError, '')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('openRun and preview retry ignore responses after a session switch', async () => {
  const originalFetch = globalThis.fetch
  const runResponse = deferred()
  const previewResponse = deferred()
  globalThis.fetch = async url => url.includes('/runs/run-a?') ? runResponse.promise : previewResponse.promise
  try {
    const card = await panelHarness()
    const opening = card.dispatch({ type: 'openRun', runId: 'run-a', owner: 'owner' })
    card.setSession('chat-b')
    runResponse.resolve({ ok: true, status: 200, json: async () => ({ ok: true, data: { id: 'run-a', goal: 'A' } }) })
    await opening
    assert.equal(card.model().detail, null)

    const previewCard = await panelHarness({ preview: { name: 'A', url: '/a.md', kind: 'md', item: {} } })
    const retrying = previewCard.dispatch({ type: 'retryPreview' })
    previewCard.setSession('chat-c')
    previewResponse.resolve({ ok: false, status: 503, text: async () => 'failed' })
    await retrying
    assert.equal(previewCard.model().previewText, '')
    assert.equal(previewCard.model().previewError, '')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('late send success cannot settle a newer session request', async () => {
  const originalFetch = globalThis.fetch
  const first = deferred()
  const second = deferred()
  const bodies = []
  globalThis.fetch = async (route, options = {}) => {
    if (String(route).endsWith('/message')) {
      bodies.push(JSON.parse(options.body))
      return bodies.length === 1 ? first.promise : second.promise
    }
    return jsonResponse({})
  }
  try {
    const card = await panelHarness()
    const sendingA = card.dispatch({ type: 'send', text: 'A 的消息' })
    card.setSession('chat-b')
    const sendingB = card.dispatch({ type: 'send', text: 'B 的消息' })
    first.resolve(jsonResponse({ accepted: true }))
    await sendingA
    assert.equal(card.model().sending, true, 'A success must not clear B sending state')
    second.resolve(jsonResponse({ accepted: true }))
    await sendingB
    assert.equal(card.model().sending, false)
    assert.equal(bodies.length, 2)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('a router response started by an old send cannot land after a session switch', async () => {
  const originalFetch = globalThis.fetch
  const routerResponse = deferred()
  const routerStarted = deferred()
  globalThis.fetch = async route => {
    if (String(route).endsWith('/message')) return jsonResponse({ accepted: true })
    if (String(route).endsWith('/router')) {
      routerStarted.resolve()
      return routerResponse.promise
    }
    return jsonResponse({})
  }
  try {
    const card = await panelHarness()
    const sending = card.dispatch({ type: 'send', text: 'A 的消息' })
    await routerStarted.promise
    card.setSession('chat-b')
    routerResponse.resolve(jsonResponse({ revision: 1, messages: [{ id: 'old', role: 'assistant', text: 'A 的旧回复' }] }))
    await sending
    assert.deepEqual(card.model().messages, [], 'the old router snapshot is discarded after the session changes')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('late send failure cannot replace or clear a newer session error', async () => {
  const originalFetch = globalThis.fetch
  const first = deferred()
  const second = deferred()
  const bodies = []
  globalThis.fetch = async (route, options = {}) => {
    if (String(route).endsWith('/message')) {
      bodies.push(JSON.parse(options.body))
      return bodies.length === 1 ? first.promise : second.promise
    }
    return jsonResponse({})
  }
  try {
    const card = await panelHarness()
    const sendingA = card.dispatch({ type: 'send', text: 'A 的消息' })
    card.setSession('chat-b')
    const sendingB = card.dispatch({ type: 'send', text: 'B 的消息' })
    second.reject(Object.assign(new Error('B 失败'), { status: 502 }))
    await sendingB
    const errorB = card.model().sendError
    assert.equal(errorB.text, 'B 的消息')
    first.reject(Object.assign(new Error('A 失败'), { status: 502 }))
    await sendingA
    assert.deepEqual(card.model().sendError, errorB, 'A failure must not overwrite B error identity or payload')
    assert.equal(card.model().sending, false, 'A finally must not change B settled sending state')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('duplicate send activation is rejected and stop targets the active request', async () => {
  const originalFetch = globalThis.fetch
  const pending = deferred()
  const signals = []
  let calls = 0
  globalThis.fetch = (route, options = {}) => {
    if (!String(route).endsWith('/message')) return Promise.resolve(jsonResponse({}))
    calls += 1
    signals.push(options.signal)
    return pending.promise
  }
  try {
    const card = await panelHarness()
    const sending = card.dispatch({ type: 'send', text: '只发送一次' })
    const duplicate = card.dispatch({ type: 'send', text: '只发送一次' })
    assert.equal(calls, 1, 'double activation issues one message request')
    await card.dispatch({ type: 'stopSending' })
    assert.equal(signals[0].aborted, true, 'stop aborts the current request signal')
    pending.reject(new DOMException('Aborted', 'AbortError'))
    await sending
    await duplicate
    assert.equal(card.model().sending, false)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('opening an independent run clears the previous goal selection', async () => {
  const originalFetch = globalThis.fetch
  const goalA = { id: 'goal-a', title: '目标 A', goal: '目标 A', status: 'running', ownerSessionId: 'chat-a', phases: [] }
  const runB = { id: 'run-b', title: '独立任务 B', goal: '独立任务 B', phaseTitle: '执行阶段 B', status: 'running', parentSessionId: 'chat-a' }
  globalThis.fetch = async route => String(route).includes('/runs/run-b?') ? jsonResponse(runB) : jsonResponse({})
  try {
    const card = await panelHarness({ selectedGoalId: goalA.id, detail: { id: 'run-a', title: '旧任务', status: 'completed' },
      workbench: { goals: [goalA], runs: [], inbox: [] } })
    await card.dispatch({ type: 'openRun', runId: runB.id, owner: 'chat-a' })
    assert.equal(card.model().selectedGoalId, runB.id, 'an independent run replaces goal A selection')
    assert.ok(card.model().workbench.runs.some(run => run.id === runB.id), 'the opened run is available to navigation immediately')
    const selectedCard = await panelHarness({ selectedGoalId: runB.id, workbench: card.model().workbench },
      { defaultRailOpen: true })
    const railNodes = selectedCard.render()
    const active = railNodes.find(node => String(node.props?.className ?? '').includes('dsa-recent-item')
      && node.props['data-recent-task'] === runB.id)
    assert.ok(active, 'the independent run has a recent-task entry')
    assert.equal(active.props['data-session-title'], '独立任务 B',
      'a recent task uses its task goal as the navigation title')
    assert.equal(textOf([...walkTree(active)].find(node => node.props?.className === 'dsa-recent-title')), '独立任务 B')
    const nodes = await openSearch(selectedCard)
    await selectedCard.dispatch({ type: 'focusGoal', goalId: runB.id })
    const current = selectedCard.render().find(node => node.props?.['aria-label'] === '当前任务')
    assert.ok(current && textOf(current).includes('执行阶段 B'), 'the current-task overview still follows run B')
    assert.equal(textOf(nodes).includes('undefined'), false, 'a run without phases never renders an undefined phase title')
    const detailCard = await panelHarness({ detail: runB, workbench: { goals: [goalA], runs: [runB], inbox: [] } })
    const detailText = textOf(detailCard.render())
    assert.match(detailText, /执行阶段 B/u, 'run detail falls back to phaseTitle when phases are absent')
    assert.equal(detailText.includes('undefined'), false)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('untitled owning sessions use the task goal in recent-task navigation', async () => {
  const goal = {
    id: 'goal-untitled-session', title: '任务标题不得回退', goal: '任务目标不得回退', status: 'running',
    ownerSessionId: 'chat-untitled', phases: [],
  }
  const card = await panelHarness({ workbench: {
    goals: [goal], runs: [], inbox: [], sessions: [{
      sessionId: 'chat-untitled', title: '', first: '首条消息详情不得回退',
      preview: '助手回复不得进入标题', updatedAt: '2026-11-28T09:00:00.000Z',
    }],
  } }, { defaultRailOpen: true })
  const recent = card.render().find(node => String(node.props?.className ?? '').includes('dsa-recent-item'))
  assert.ok(recent)
  assert.equal(recent.props['data-session-title'], '任务标题不得回退')
  assert.equal(textOf([...walkTree(recent)].find(node => node.props?.className === 'dsa-recent-title')), '任务标题不得回退')
  assert.doesNotMatch(textOf(recent), /首条消息详情不得回退|助手回复不得进入标题/u,
    'message details never replace the task goal in recent-task navigation')
})

test('SessionHome never uses a first message as an ordinary session title', async () => {
  const sensitiveFirst = '敏感首条消息'
  const session = { sessionId: 'chat-untitled-home', title: '', first: sensitiveFirst,
    preview: '安全的助手预览', updatedAt: '2026-11-28T09:00:00.000Z' }
  const model = { sessionId: 'chat-current', messages: [],
    workbench: { goals: [], runs: [], sessions: [session] } }
  const { exports } = await materialize()
  const [entry] = exports.recentSessionEntries(model)
  assert.equal(entry.title, '未命名会话')
  assert.doesNotMatch(entry.title, /敏感首条消息/u)
  const [activeEntry] = exports.recentSessionEntries({ ...model, sessionId: session.sessionId,
    messages: [{ id: 'active-user', role: 'user', text: sensitiveFirst }] })
  assert.equal(activeEntry.title, '未命名会话', 'the active transcript also uses the neutral title placeholder')
  const directPreview = exports.sessionPreview(model, { sessionId: session.sessionId })
  assert.equal(directPreview.title, '未命名会话')
  assert.doesNotMatch(directPreview.title, /敏感首条消息/u)

  const card = await panelHarness({ workbench: model.workbench }, { defaultRailOpen: false })
  let nodes = card.render()
  const home = nodes.find(node => node.props?.['data-conversation'] === 'home')
  const recent = [...walkTree(home)].find(node => node.props?.['data-session-card'] === 'true')
  assert.ok(recent, 'SessionHome renders the ordinary session card')
  assert.equal(recent.props['data-session-title'], '未命名会话')
  const cardTitle = [...walkTree(recent)].find(node => node.props?.className === 'dsa-session-card-title')
  assert.equal(textOf(cardTitle), '未命名会话')
  assert.doesNotMatch(textOf(cardTitle), /敏感首条消息/u)

  await recent.props.onClick()
  nodes = card.render()
  const preview = nodes.find(node => node.props?.['data-session-preview-root'] === 'true')
  assert.ok(preview)
  assert.equal(preview.props['data-session-title'], '未命名会话')
  const workbenchHeading = [...walkTree(preview)].find(node => node.type === 'h2')
  assert.equal(textOf(workbenchHeading), '超级智能体的工作台')
  assert.doesNotMatch(textOf(workbenchHeading), /敏感首条消息/u)
})

test('SessionHome keeps same-title ordinary sessions by id and excludes taskKey siblings', async () => {
  const duplicateTitle = '你是 长期自主运行的独立验收'
  const sessions = [
    { sessionId: 'ordinary-old', title: duplicateTitle, preview: '旧会话进展', updatedAt: '2026-11-28T08:00:00.000Z' },
    { sessionId: 'ordinary-new', title: `  ${duplicateTitle}  `, preview: '新会话进展', updatedAt: '2026-11-28T10:00:00.000Z' },
    { sessionId: 'task-old', title: '同一任务旧会话', taskKey: 'release-task', preview: '旧阶段已完成', updatedAt: '2026-11-28T09:00:00.000Z' },
    { sessionId: 'task-new', title: '同一任务新会话', taskKey: 'release-task', preview: '验收包已生成', updatedAt: '2026-11-28T11:00:00.000Z' },
    { sessionId: 'different', title: '另一个验收目标', preview: '不同任务正常展示', updatedAt: '2026-11-28T07:00:00.000Z' },
  ]
  const model = { sessionId: 'current', messages: [], workbench: { goals: [], runs: [], sessions } }
  const { exports } = await materialize()
  const entries = exports.recentSessionEntries(model)
  assert.deepEqual(entries.map(entry => entry.sessionId), ['ordinary-new', 'ordinary-old', 'different'],
    'taskKey sessions never enter SessionHome while same-title ordinary sessions remain distinct')
  assert.equal(entries.some(entry => entry.sessionId === 'task-new'), false)

  const card = await panelHarness({ workbench: model.workbench }, { defaultRailOpen: false })
  const home = card.render().find(node => node.props?.['data-conversation'] === 'home')
  const cards = [...walkTree(home)].filter(node => node.props?.['data-session-card'] === 'true')
  assert.deepEqual(cards.map(node => node.props['data-session-id']), ['ordinary-new', 'ordinary-old', 'different'])
  assert.equal(cards.filter(node => node.props['data-session-title'] === duplicateTitle).length, 2)
  await cards.find(node => node.props['data-session-id'] === 'ordinary-new').props.onClick()
  const preview = card.render().find(node => node.props?.['data-session-preview-root'] === 'true')
  assert.equal(preview.props['data-session-id'], 'ordinary-new', 'each same-title ordinary session opens its own id')
})

test('SessionHome excludes task-owned sessions while keeping same-title ordinary sessions by id', async () => {
  const title = '生产宿主发送恢复验收'
  const workbench = {
    goals: [{ id: 'goal-recovery', title, status: 'running', ownerSessionId: 'task-recovery', phases: [] }],
    runs: [{ id: 'run-recovery', goalId: 'goal-recovery', goal: title, status: 'completed', updatedAt: '2026-11-28T12:00:00.000Z',
      artifacts: [{ name: '恢复验收报告.md', href: '/artifacts/recovery.md' }] }],
    inbox: [],
    sessions: [
      { sessionId: 'task-recovery', title, taskOwned: true, updatedAt: '2026-11-28T14:00:00.000Z' },
      { sessionId: 'ordinary-a', title, taskOwned: false, preview: '普通会话 A', updatedAt: '2026-11-28T13:00:00.000Z' },
      { sessionId: 'ordinary-b', title, taskOwned: false, preview: '普通会话 B', updatedAt: '2026-11-28T11:00:00.000Z' },
    ],
  }
  const model = { sessionId: 'task-recovery', messages: [{ id: 'a1', role: 'assistant', text: '任务恢复完成', at: 14000 }],
    workbench }
  const { exports } = await materialize()
  assert.deepEqual(exports.recentSessionEntries(model).map(entry => entry.sessionId), ['ordinary-a', 'ordinary-b'],
    'a task-owned active session and its listed card are both excluded without title-based deduplication')
  assert.deepEqual(exports.recentTaskEntries(model).map(task => task.id), ['goal-recovery'],
    'the task remains available to the rightbar')

  const card = await panelHarness({ sessionId: 'task-recovery', messages: [], workbench }, { defaultRailOpen: true })
  const nodes = card.render()
  const home = nodes.find(node => node.props?.['data-conversation'] === 'home')
  const cards = [...walkTree(home)].filter(node => node.props?.['data-session-card'] === 'true')
  assert.deepEqual(cards.map(node => node.props['data-session-id']), ['ordinary-a', 'ordinary-b'])
  assert.equal(cards.every(node => node.props['data-session-title'] === title), true)
  const recent = nodes.find(node => String(node.props?.className ?? '').includes('dsa-recent-item'))
  assert.ok(recent && textOf(recent).includes(title), 'the rightbar still shows the task')
  assert.match(textOf(nodes), /恢复验收报告\.md/u, 'the rightbar still shows the task artifact')
})

test('SessionHome infers task identity without taskOwned and preserves same-title ordinary ids', async () => {
  const title = '生产宿主同名会话'
  const workbench = {
    goals: [{ id: 'goal-inferred', title, ownerSessionId: 'goal-owner', phaseSessionIds: { p1: 'phase-owner' } }],
    runs: [{ id: 'run-inferred', goal: title, parentSessionId: 'run-parent', ownerSessionId: 'run-owner' }],
    sessions: [
      { sessionId: 'by-task-key', title, taskKey: 'shared-task' },
      { sessionId: 'by-goal-id', title, goalId: 'goal-inferred' },
      { sessionId: 'by-task-id', title, taskId: 'run-inferred' },
      { sessionId: 'by-nested-task', title, task: { id: 'run-inferred' } },
      { sessionId: 'goal-owner', title },
      { sessionId: 'phase-owner', title },
      { sessionId: 'run-parent', title },
      { sessionId: 'run-owner', title },
      { sessionId: 'by-owner-relation', title, parent: { sessionId: 'goal-owner' } },
      { sessionId: 'by-parent-chain', title, parentSessionId: 'by-owner-relation' },
      { sessionId: 'session-superagent-d94a31df9d4c7b446ee17cae9ae7dc3e', title },
      { sessionId: 'ordinary-a', title, taskOwned: false },
      { sessionId: 'ordinary-b', title },
      { sessionId: 'ordinary-parented', title, parentSessionId: 'ordinary-a' },
      { sessionId: 'chat-superagent-notes', title },
    ],
  }
  const model = { sessionId: 'session-superagent-d94a31df9d4c7b446ee17cae9ae7dc3e',
    messages: [{ id: 'active-task', role: 'assistant', text: '任务会话不得进入首页', at: 20000 }], workbench }
  const { exports } = await materialize()
  assert.deepEqual(exports.recentSessionEntries(model).map(entry => entry.sessionId),
    ['ordinary-a', 'ordinary-b', 'ordinary-parented', 'chat-superagent-notes'],
    'every positive task signal excludes legacy rows without taskOwned; only a real parent chain counts')
  assert.deepEqual(exports.recentSessionEntries({ sessionId: 'session-superagent-unlisted-task', messages: model.messages,
    workbench: { ...workbench, sessions: [] } }), [], 'an unlisted active superagent session cannot be re-added from messages')

  const card = await panelHarness({ sessionId: model.sessionId, messages: [], workbench }, { defaultRailOpen: false })
  const home = card.render().find(node => node.props?.['data-conversation'] === 'home')
  const cards = [...walkTree(home)].filter(node => node.props?.['data-session-card'] === 'true')
  assert.deepEqual(cards.map(node => node.props['data-session-id']),
    ['ordinary-a', 'ordinary-b', 'ordinary-parented', 'chat-superagent-notes'])
  assert.equal(cards.every(node => node.props['data-session-title'] === title), true)
})

test('SessionHome never merges untitled sessions into one card', async () => {
  const sessions = [
    { sessionId: 'untitled-empty', title: '', updatedAt: '2026-11-28T10:00:00.000Z' },
    { sessionId: 'untitled-space', title: '   ', updatedAt: '2026-11-28T09:00:00.000Z' },
    { sessionId: 'untitled-missing', updatedAt: '2026-11-28T08:00:00.000Z' },
    { sessionId: 'titled', title: '有标题会话', updatedAt: '2026-11-28T07:00:00.000Z' },
  ]
  const model = { sessionId: 'current', messages: [], workbench: { goals: [], runs: [], sessions } }
  const { exports } = await materialize()
  assert.deepEqual(exports.recentSessionEntries(model).map(entry => entry.sessionId),
    ['untitled-empty', 'untitled-space', 'untitled-missing', 'titled'])
  const card = await panelHarness({ workbench: model.workbench }, { defaultRailOpen: false })
  const home = card.render().find(node => node.props?.['data-conversation'] === 'home')
  const cards = [...walkTree(home)].filter(node => node.props?.['data-session-card'] === 'true')
  assert.equal(cards.length, 4)
  assert.equal(cards.filter(node => node.props['data-session-title'] === '未命名会话').length, 3)
})

test('SessionHome hides generic and title-repeating previews and tightens top spacing', async () => {
  const model = { sessionId: 'current', messages: [], workbench: { goals: [], runs: [], sessions: [
    { sessionId: 'generic', title: '通用会话', preview: '打开会话可查看完整内容。', updatedAt: '2026-11-28T12:00:00.000Z' },
    { sessionId: 'repeat', title: '发布已完成', preview: '发布已完成', updatedAt: '2026-11-28T11:00:00.000Z' },
    { sessionId: 'progress', title: '发布验收', preview: '验收包已生成，剩余一项签名核对。', updatedAt: '2026-11-28T10:00:00.000Z' },
  ] } }
  const { exports } = await materialize()
  assert.deepEqual(exports.recentSessionEntries(model).map(entry => [entry.sessionId, entry.preview]),
    [['generic', ''], ['repeat', ''], ['progress', '验收包已生成，剩余一项签名核对。']])
  const card = await panelHarness({ workbench: model.workbench }, { defaultRailOpen: false })
  const home = card.render().find(node => node.props?.['data-conversation'] === 'home')
  const homeNodes = [...walkTree(home)]
  assert.ok(homeNodes.some(node => node.type === 'img' && node.props?.className === 'dsa-home-mark'
    && /^data:image\/png;base64,/.test(node.props.src)),
  'SessionHome shows the centered product mark instead of a text greeting')
  assert.equal(homeNodes.some(node => node.type === 'h1'), false,
    'the old greeting text line is gone')
  assert.equal(homeNodes.filter(node => node.type === 'p').length, 0,
    'SessionHome does not render the redundant subtitle paragraph')
  assert.doesNotMatch(textOf(home), /告诉我目标，我会帮你推进、处理异常，并在完成后交付。/u)
  assert.equal(homeNodes.filter(node => node.props?.['data-session-card'] === 'true').length, 3,
    'SessionHome keeps the recent-session cards')
  assert.ok(card.render().some(node => node.type === 'textarea' && node.props.placeholder === '想做什么，直接跟我说…'),
    'the composer keeps its placeholder')
  assert.equal([...walkTree(home)].filter(node => node.props?.className === 'dsa-session-card-preview').length, 1)
  const source = await readFile(clientPath, 'utf8')
  assert.match(source, /\.dsa-main \.dsa-chat-home\{[^}]*padding:clamp\(8px,2vh,24px\)/u)
})

test('recent sessions use numeric recency and never list nested task identity', async () => {
  const sessions = [
    { sessionId: 'task-old', title: '旧任务会话', task: { id: 'task-nested' }, updatedAt: 1000 },
    { sessionId: 'task-new', title: '新任务会话', task: { id: 'task-nested' }, updatedAt: 3000 },
    { sessionId: 'ordinary', title: '普通会话', updatedAt: 2000 },
  ]
  const { exports } = await materialize()
  assert.deepEqual(exports.recentSessionEntries({ sessionId: 'current', messages: [],
    workbench: { goals: [], runs: [], sessions } }).map(entry => entry.sessionId), ['ordinary'])
})

test('recent task sessions linked through goal phase owners stay out of SessionHome', async () => {
  const goal = { id: 'goal-phase-sessions', goal: '统一发布目标', status: 'running', ownerSessionId: 'owner',
    phaseSessionIds: { p1: 'phase-old', p2: 'phase-new' }, phases: [] }
  const sessions = [
    { sessionId: 'phase-old', title: '旧阶段会话', updatedAt: '2026-11-28T09:00:00.000Z' },
    { sessionId: 'phase-new', title: '新阶段会话', updatedAt: '2026-11-28T10:00:00.000Z' },
  ]
  const { exports } = await materialize()
  const entries = exports.recentSessionEntries({ sessionId: 'current', messages: [], workbench: { goals: [goal], runs: [], sessions } })
  assert.deepEqual(entries, [], 'goal-owned and phase-owned sessions are available through the task, not SessionHome')
  assert.deepEqual(exports.recentTaskEntries({ sessionId: 'current', messages: [],
    workbench: { goals: [goal], runs: [], sessions } }).map(task => task.id), ['goal-phase-sessions'])
})

test('recent tasks merge transitively by task identity and owner session, keeping the newest state', async () => {
  const runs = [
    { id: 'old', taskKey: 'shared-task', goal: '旧状态', status: 'running', parentSessionId: 'chat-old', updatedAt: 1000 },
    { id: 'middle', taskKey: 'shared-task', goal: '中间状态', status: 'running', parentSessionId: 'chat-new', updatedAt: 2000 },
    { id: 'new', goal: '最新状态', status: 'completed', parentSessionId: 'chat-new', updatedAt: 3000 },
  ]
  const { exports } = await materialize()
  const entries = exports.recentTaskEntries({ workbench: { goals: [], runs } })
  assert.deepEqual(entries.map(task => task.id), ['new'])
  assert.equal(entries[0].status, 'completed')
})

test('rightbar merges task states, preserves artifact filenames and shows one empty state', async () => {
  const at = '2026-11-28T10:00:00.000Z'
  const longName = 'release-acceptance-evidence-20261128-final-signed.pdf'
  const runs = [
    { id: 'run-old', goalId: 'goal-same', goal: '旧任务标题', status: 'running', parentSessionId: 'chat-a', updatedAt: '2026-11-28T08:00:00.000Z' },
    { id: 'run-new', goalId: 'goal-same', goal: '最新任务目标', status: 'completed', parentSessionId: 'chat-a', updatedAt: at,
      artifacts: [{ name: longName, href: `/artifacts/${longName}` }] },
  ]
  const card = await panelHarness({ workbench: { goals: [], runs, inbox: [], sessions: [{ sessionId: 'chat-a', title: '重复会话标题' }] } },
    { defaultRailOpen: true })
  let nodes = card.render()
  const recent = nodes.filter(node => String(node.props?.className ?? '').includes('dsa-recent-item'))
  assert.equal(recent.length, 1)
  assert.equal(textOf([...walkTree(recent[0])].find(node => node.props?.className === 'dsa-recent-title')), '最新任务目标')
  const statusDot = [...walkTree(recent[0])].find(node => node.props?.className === 'dsa-recent-status')
  assert.ok(statusDot, 'task state is carried by the status dot, not recent-meta')
  assert.match(recent[0].props['aria-label'], /已完成/u)
  assert.equal([...walkTree(recent[0])].some(node => node.props?.className === 'dsa-recent-meta'), false)
  const artifact = nodes.find(node => String(node.props?.className ?? '').includes('dsa-artifact-item'))
  assert.equal(textOf([...walkTree(artifact)].find(node => node.props?.className === 'dsa-artifact-name')), longName)
  assert.doesNotMatch(textOf(artifact), /重复会话标题/u, 'artifact source does not repeat the session title')
  assert.equal([...walkTree(artifact)].find(node => node.props?.className === 'dsa-artifact-name').props.title, longName)

  const repeatedSource = await panelHarness({ workbench: { goals: [], inbox: [], sessions: [{ sessionId: 'chat-a', title: '同一任务标题' }],
    runs: [{ id: 'run-source', goal: '同一任务标题', status: 'completed', parentSessionId: 'chat-a',
      artifacts: [{ name: '报告.md', href: '/artifacts/report.md' }] }] } }, { defaultRailOpen: true })
  const repeatedArtifact = repeatedSource.render().find(node => String(node.props?.className ?? '').includes('dsa-artifact-item'))
  assert.equal([...walkTree(repeatedArtifact)].some(node => node.props?.className === 'dsa-artifact-source'), false,
    'artifact rows never render a source line')
  assert.equal([...walkTree(repeatedArtifact)].some(node => node.props?.className === 'dsa-artifact-meta'), false,
    'artifact rows contain only the filename')

  const empty = await panelHarness({ workbench: { goals: [], runs: [], inbox: [], sessions: [] } }, { defaultRailOpen: true })
  nodes = empty.render()
  assert.match(textOf(nodes), /暂无最近任务或产物/u)
  assert.equal(nodes.some(node => String(node.props?.className ?? '').includes('dsa-recent-item')), false)
  assert.equal(nodes.some(node => String(node.props?.className ?? '').includes('dsa-artifact-item')), false)
  assert.doesNotMatch(textOf(nodes), /0\s*(?:项|个|条)/u)
})

test('rightbar keeps one empty state for null, undefined and empty lists across close and reopen', async () => {
  for (const value of [null, undefined, []]) {
    const card = await panelHarness({
      tasks: value, goals: value, runs: value, artifacts: value,
      workbench: { projects: [], tasks: value, goals: value, runs: value, inbox: [], sessions: [] },
    }, { defaultRailOpen: false })
    for (let pass = 0; pass < 2; pass++) {
      let nodes = card.render()
      assert.equal(nodes.some(node => node.type === 'aside'), false, 'the empty rightbar starts closed')
      nodes.find(node => node.props?.['aria-label'] === '展开右侧栏').props.onClick()
      nodes = card.render()
      const empty = nodes.filter(node => node.props?.className === 'dsa-workbench-empty'
        && node.children.includes('暂无最近任务或产物'))
      assert.equal(empty.length, 1, `${String(value)} shows exactly one empty state on pass ${pass + 1}`)
      assert.equal(empty[0].props.role, 'status')
      assert.equal(nodes.some(node => String(node.props?.className ?? '').includes('dsa-recent-item')), false)
      assert.equal(nodes.some(node => String(node.props?.className ?? '').includes('dsa-artifact-item')), false)
      assert.doesNotMatch(textOf(nodes), /0\s*(?:项|个|条)/u)
      nodes.find(node => node.props?.['aria-label'] === '收起右侧栏').props.onClick()
      assert.equal(card.render().some(node => node.type === 'aside'), false)
    }
  }
})

test('rightbar renders each nonempty task, goal, run or artifact source without the empty state', async () => {
  const cases = [
    { patch: { tasks: [{ id: 'task-only', goal: '独立任务', status: 'running' }] }, selector: 'dsa-recent-item' },
    { patch: { goals: [{ id: 'goal-only', goal: '独立目标', status: 'running' }] }, selector: 'dsa-recent-item' },
    { patch: { runs: [{ id: 'run-only', goal: '独立运行', status: 'completed' }] }, selector: 'dsa-recent-item' },
    { patch: { artifacts: [{ id: 'artifact-only', name: '报告.md', href: '/artifacts/report.md' }] }, selector: 'dsa-artifact-item' },
  ]
  for (const { patch, selector } of cases) {
    const card = await panelHarness({
      tasks: null, goals: null, runs: null, artifacts: null,
      workbench: { projects: [], tasks: null, goals: null, runs: null, inbox: [], sessions: [] },
      ...patch,
    }, { defaultRailOpen: true })
    const nodes = card.render()
    assert.equal(nodes.some(node => String(node.props?.className ?? '').includes(selector)), true,
      `${Object.keys(patch)[0]} renders its list`)
    assert.equal(nodes.some(node => node.props?.className === 'dsa-workbench-empty'
      && node.children.includes('暂无最近任务或产物')), false)
  }
})

test('user messages are left-aligned, bubble-free and fit their content', async () => {
  const source = await readFile(clientPath, 'utf8')
  assert.match(source, /\.dsa-main \.dsa-user\{[^}]*width:fit-content[^}]*align-self:flex-start/u)
  assert.match(source, /\.dsa-main \.dsa-user > :not\(\.dsa-read-receipt\)\{[^}]*width:fit-content[^}]*align-self:flex-start[^}]*padding:0[^}]*border:0[^}]*border-radius:0[^}]*background:transparent[^}]*text-align:left/u)
})

test('consecutive identical assistant messages collapse but different replies remain', async () => {
  const card = await panelHarness({ messages: [
    { id: 'u1', role: 'user', text: '开始处理', at: 1 },
    { id: 'a1', role: 'assistant', text: '已收到，正在核对发布清单。', at: 2 },
    { id: 'a2', role: 'assistant', text: '已收到，正在核对发布清单。', at: 3 },
    { id: 'a3', role: 'assistant', text: '发现两项差异，需要你确认。', at: 4 },
  ] }, { defaultRailOpen: false, homeVisible: false })
  const nodes = card.render()
  const assistants = nodes.filter(node => node.props?.['data-message-role'] === 'assistant')
  assert.equal(assistants.length, 2)
  assert.equal(assistants.filter(node => textOf(node).includes('已收到，正在核对发布清单。')).length, 1)
  assert.match(textOf(nodes), /发现两项差异，需要你确认。/u)
})

test('recent session cards open one read-only preview and use the real Host openSession API', async () => {
  const originalFetch = globalThis.fetch
  const requests = []
  const opened = []
  globalThis.fetch = async (route, options = {}) => {
    requests.push({ route: String(route), body: options.body ? JSON.parse(options.body) : null })
    return jsonResponse({})
  }
  try {
    const card = await panelHarness({ workbench: {
      goals: [], runs: [], inbox: [], sessions: [{ sessionId: 'chat-other', title: '独立对话',
        first: '帮我检查发布流程', lastAssistant: '已复核发布流程，发现两项待确认。', updatedAt: '2026-11-28T09:00:00.000Z' }],
    } }, { defaultRailOpen: false, uiWorkspace: { openSession: async sessionId => { opened.push(sessionId); return { sessionId } } } })
    let nodes = card.render()
    const recent = nodes.find(node => String(node.props?.className ?? '').includes('dsa-session-card'))
    assert.ok(recent, `recent sessions render as native buttons: ${textOf(nodes)}`)
    assert.equal(textOf(recent), '独立对话 已复核发布流程，发现两项待确认。')
    await recent.props.onClick()
    nodes = card.render()
    const preview = nodes.find(node => node.props?.['data-session-preview-root'] === 'true')
    assert.ok(preview, 'selection mounts exactly one ordinary session preview')
    assert.equal(preview.props['data-session-id'], 'chat-other')
    assert.equal(nodes.filter(node => node.props?.['data-session-preview-root'] === 'true').length, 1)
    assert.equal(nodes.some(node => node.props?.className === 'dsa-recent-list'), false,
      'the recent list unmounts while its preview is visible')
    assert.equal([...walkTree(preview)].filter(node => node.props?.['data-conversation']).length, 1,
      'the preview has exactly one ordinary conversation root')
    assert.equal([...walkTree(preview)].filter(node => node.type === 'textarea').length, 0)
    assert.ok([...walkTree(preview)].some(node => node.props?.['data-message-role'] === 'user'))
    assert.ok([...walkTree(preview)].some(node => node.props?.['data-message-role'] === 'assistant'))
    const assistant = [...walkTree(preview)].find(node => node.props?.['data-message-role'] === 'assistant')
    assert.ok(assistant, 'the assistant reply remains visible without a repeated title')
    assert.equal([...walkTree(assistant)].some(node => node.props?.['data-assistant-head'] === 'true'), false)
    assert.equal([...walkTree(preview)].some(node => String(node.props?.className ?? '').includes('dsa-brandmark')), false,
      'ordinary conversation does not restore the legacy brand badge')
    const open = [...walkTree(preview)].find(node => node.props?.['data-action'] === 'open-session')
    assert.equal(textOf(open), '打开会话')
    await open.props.onClick()
    assert.deepEqual(opened, ['chat-other'])
    assert.equal(requests.some(request => request.route.endsWith('/session/switch')), false,
      'the real Host API must not be proxied through the legacy switch endpoint')
    nodes = card.render()
    assert.equal(nodes.some(node => node.props?.['data-session-preview-root'] === 'true'), false,
      'successful Host navigation removes the preview DOM')
    assert.equal(nodes.some(node => node.props?.className === 'dsa-workbench'), false,
      'the plugin right rail is cleared after Host takeover')
    assert.equal(nodes.some(node => node.props?.className === 'dsa-task-title'), false,
      'Host takeover leaves no old centered title button')
    assert.ok(nodes.some(node => node.props?.['data-conversation'] === 'home'))
    assert.ok(nodes.some(node => node.props?.['aria-label'] === '展开右侧栏'))
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('recent task navigation uses the task goal and previews one ordinary conversation', async () => {
  const goal = {
    id: 'goal-session-title', title: '统一发布目标', goal: '统一发布目标', status: 'running',
    ownerSessionId: 'chat-owner', phases: [{ id: 'p1', title: '准备阶段', status: 'completed', runId: 'run-owned' }],
  }
  const run = {
    id: 'run-owned', goalId: goal.id, goal: '阶段执行', phaseTitle: '执行阶段 W2', status: 'completed', parentSessionId: 'chat-owner',
  }
  const card = await panelHarness({ workbench: {
    goals: [goal], runs: [run], inbox: [], sessions: [{
      sessionId: 'chat-owner', title: '发布评审会话', first: '阶段 W2 的原始详情', preview: '助手已整理评审结论。',
    }],
  } }, { defaultRailOpen: true })
  let nodes = card.render()
  const recent = nodes.find(node => String(node.props?.className ?? '').includes('dsa-recent-item'))
  assert.ok(recent)
  assert.equal(textOf([...walkTree(recent)].find(node => node.props?.className === 'dsa-recent-title')), '统一发布目标')
  assert.equal(recent.props['data-session-title'], '统一发布目标')
  assert.doesNotMatch(textOf(recent), /发布评审会话|执行阶段 W2|阶段 W2 的原始详情/u,
    'session and phase details do not replace the task goal')
  await recent.props.onClick()
  nodes = card.render()
  const previews = nodes.filter(node => node.props?.['data-session-preview-root'] === 'true')
  assert.equal(previews.length, 1)
  const preview = previews[0]
  assert.equal(preview.props['data-session-title'], '统一发布目标')
  assert.equal([...walkTree(preview)].filter(node => node.props?.['data-conversation']).length, 1)
  assert.ok([...walkTree(preview)].some(node => node.props?.['data-message-role'] === 'assistant'))
  assert.equal([...walkTree(preview)].some(node => node.props?.['data-assistant-head'] === 'true'), false,
    'ordinary assistant replies no longer repeat a visible title')
  assert.equal([...walkTree(preview)].some(node => node.type === 'textarea'), false)
  assert.equal([...walkTree(preview)].some(node => String(node.props?.className ?? '').includes('dsa-task-receipt-card')), false)
})

test('every panel mount keeps SessionHome visible even when the active session has restored messages', async () => {
  const source = await readFile(clientPath, 'utf8')
  assert.doesNotMatch(source, /\.dsa-main\[data-empty=true\]\s*>\s*\.dsa-scroll\{[^}]*display\s*:\s*none/u,
    'the empty-state flag must never hide the conversation surface')
  const sessions = [{ sessionId: 'chat-recent', title: '最近发布', first: '检查发布结果', updatedAt: '2026-11-28T09:00:00.000Z' }]
  const emptyCard = await panelHarness({ workbench: { goals: [], runs: [], inbox: [], sessions } }, { defaultRailOpen: false })
  const emptyNodes = emptyCard.render()
  const emptyMain = emptyNodes.find(node => node.props?.['data-main-chat'] === 'true')
  assert.equal(emptyMain.props['data-empty'], true)
  const home = [...walkTree(emptyMain)].find(node => node.props?.['data-conversation'] === 'home')
  assert.ok(home, 'an empty conversation mounts SessionHome inside the visible scroll container')
  assert.ok([...walkTree(home)].some(node => node.props?.['data-session-card'] === 'true'))

  const messageCard = await panelHarness({ messages: [{ id: 'm-home-regression', role: 'user', text: '继续发布', at: 1 }] },
    { defaultRailOpen: false })
  const messageNodes = messageCard.render()
  const messageMain = messageNodes.find(node => node.props?.['data-main-chat'] === 'true')
  assert.equal(messageMain.props['data-empty'], false)
  assert.ok([...walkTree(messageMain)].some(node => node.props?.['data-conversation'] === 'home'),
    'restored messages never auto-open the previous Transcript')
  assert.equal([...walkTree(messageMain)].some(node => node.props?.['data-conversation'] === 'main'), false)
  assert.equal([...walkTree(messageMain)].some(node => node.props?.['data-message'] === 'm-home-regression'), false,
    'the previous transcript is not mounted behind Home')

  messageCard.setSession('chat-restored-other')
  messageCard.setModel({ ...messageCard.model(), messages: [
    { id: 'm-home-regression', role: 'user', text: '继续发布', at: 1 },
    { id: 'm-late-home', role: 'assistant', text: '后台刷新不能抢走首页', at: 2 },
  ] })
  assert.ok(messageCard.render().some(node => node.props?.['data-conversation'] === 'home'),
    'Host session changes and late message refreshes cannot auto-enter Transcript')
})

test('restored task selection stays available to the rightbar without covering SessionHome', async () => {
  const run = { id: 'run-restored', goal: '已恢复任务', status: 'completed', parentSessionId: 'chat-a' }
  const card = await panelHarness({
    selectedGoalId: run.id,
    messages: [{ id: 'restored-message', role: 'user', text: '历史 Transcript', at: 1 }],
    workbench: { goals: [], runs: [run], inbox: [] },
  }, { defaultRailOpen: false })
  let nodes = card.render()
  assert.ok(nodes.some(node => node.props?.['data-conversation'] === 'home'))
  assert.equal(nodes.some(node => node.props?.['data-conversation'] === 'main'), false)
  assert.equal(nodes.some(node => node.props?.className === 'dsa-inspector-drawer'), false,
    'hydrated detail never auto-opens the inspector over Home')
  nodes.find(node => node.props?.['aria-label'] === '展开右侧栏').props.onClick()
  nodes = card.render()
  const rail = nodes.find(node => node.props?.id === 'dsa-workbench')
  assert.equal(rail.props['data-selected-task'], run.id)
  const selected = nodes.find(node => node.props?.['data-recent-task'] === run.id)
  assert.equal(selected.props['data-current'], 'true')
  assert.equal(selected.props['aria-current'], 'page')
})

test('only an explicit composer send leaves SessionHome for Transcript', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async route => String(route).endsWith('/router')
    ? jsonResponse({ revision: 0, messages: [], facts: [], pending: 0 })
    : jsonResponse({})
  try {
    const card = await panelHarness({ messages: [{ id: 'restored-user', role: 'user', text: '历史消息', at: 1 }] },
      { defaultRailOpen: false })
    assert.ok(card.render().some(node => node.props?.['data-conversation'] === 'home'))
    const textarea = card.render().find(node => node.props?.['aria-label'] === '给超级智能体发消息')
    assert.ok(textarea, 'the visible Home composer keeps its input')
    textarea.props.onInput({ target: { value: '新的目标' } })
    const send = card.render().find(node => node.props?.['aria-label'] === '发送给超级智能体')
    assert.ok(send, 'the visible Home composer keeps its send action')
    assert.equal(await send.props.onClick(), undefined)
    assert.ok(card.render().some(node => node.props?.['data-conversation'] === 'main'),
      'an explicit send reveals Transcript immediately')
    assert.equal(card.render().some(node => node.props?.['data-conversation'] === 'home'), false)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('long user prompts collapse to two lines and expand only from the explicit control', async () => {
  const source = await readFile(clientPath, 'utf8')
  assert.match(source, /(?<!\.dsa-main )\.dsa-prompt-text\[data-expanded=false\]\{[^}]*display:-webkit-box;[^}]*-webkit-line-clamp:2;[^}]*-webkit-box-orient:vertical;[^}]*overflow:hidden/u,
    'both main and preview prompt containers use the same two-line clipping rule')
  const longText = `请先核对真实代码与验收证据，再执行发布收尾。\n\`\`\`js\nconst evidence = await verify()\n\`\`\`\n${'长 prompt 内容必须默认折叠，不能占据整个对话视野。'.repeat(12)}`
  assert.ok(longText.length > 280)
  const card = await panelHarness({ messages: [
    { id: 'short-prompt', role: 'user', text: '短消息保持 TRAE 气泡', at: 1 },
    { id: 'long-prompt', role: 'user', text: longText, at: 2 },
    { id: 'threshold-prompt', role: 'user', text: '字'.repeat(280), at: 3 },
  ] }, { defaultRailOpen: false, homeVisible: false })
  let nodes = card.render()
  const shortRow = nodes.find(node => node.props?.['data-message'] === 'short-prompt')
  assert.ok([...walkTree(shortRow)].some(node => node.props?.className === 'dsa-bubble'))
  assert.equal([...walkTree(shortRow)].some(node => node.props?.['data-prompt-toggle'] === 'true'), false,
    'short messages never gain a disclosure')
  const longRow = nodes.find(node => node.props?.['data-message'] === 'long-prompt')
  const promptText = nodes.find(node => node.props?.['data-prompt-text'] === 'true')
  const toggle = nodes.find(node => node.props?.['data-prompt-toggle'] === 'true')
  assert.ok(promptText)
  assert.equal(promptText.props['data-expanded'], 'false')
  assert.equal(promptText.children.join(''), longText, 'collapsed summary keeps the complete original text for expansion')
  assert.equal(toggle.children.join(''), '展开原文')
  assert.equal(toggle.props.type, 'button')
  assert.equal(toggle.props['aria-controls'], promptText.props.id)
  assert.equal(toggle.props['aria-expanded'], 'false')
  const thresholdRow = nodes.find(node => node.props?.['data-message'] === 'threshold-prompt')
  assert.equal([...walkTree(thresholdRow)].some(node => node.props?.['data-prompt-toggle'] === 'true'), false,
    'the approximately 280-character threshold keeps the normal bubble')
  await toggle.props.onClick()
  nodes = card.render()
  const expanded = nodes.find(node => node.props?.['data-prompt-text'] === 'true')
  const collapse = nodes.find(node => node.props?.['data-prompt-toggle'] === 'true')
  assert.equal(expanded.props['data-expanded'], 'true')
  assert.equal(collapse.children.join(''), '收起原文')
  assert.equal(collapse.props['aria-expanded'], 'true')
})

test('Panel can call ctx.uiWorkspace.openSession directly without a wrapper or console fallback', async () => {
  const originalFetch = globalThis.fetch
  const opened = []
  const requests = []
  globalThis.fetch = async route => { requests.push(String(route)); return jsonResponse({}) }
  try {
    const card = await panelHarness({}, {
      directPanelContext: true,
      uiWorkspace: { openSession: async sessionId => { opened.push(sessionId); return { sessionId } } },
    })
    assert.equal(await card.dispatch({ type: 'openSession', sessionId: ' chat-direct ' }), true)
    assert.deepEqual(opened, ['chat-direct'])
    assert.deepEqual(requests, [], 'direct Host navigation never calls the console API')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('a Host navigation failure keeps the preview and shows an actionable error', async () => {
  const originalFetch = globalThis.fetch
  const requests = []
  globalThis.fetch = async route => { requests.push(String(route)); return jsonResponse({}) }
  try {
    const card = await panelHarness({ workbench: {
      goals: [], runs: [], inbox: [], sessions: [{ sessionId: 'chat-other', title: '独立对话', first: '预览内容' }],
    } }, { defaultRailOpen: false, uiWorkspace: { openSession: async () => { throw new Error('宿主暂时不可用') } } })
    let nodes = card.render()
    await nodes.find(node => String(node.props?.className ?? '').includes('dsa-session-card')).props.onClick()
    nodes = card.render()
    const open = [...walkTree(nodes)].find(node => node.props?.['data-action'] === 'open-session')
    assert.equal(await open.props.onClick(), false)
    assert.match(card.model().toast.text, /无法打开会话：宿主暂时不可用/u)
    nodes = card.render()
    assert.equal(nodes.filter(node => node.props?.['data-session-preview-root'] === 'true').length, 1,
      'a failed navigation leaves the read-only preview available for retry')
    assert.deepEqual(requests, [], 'a Host failure never falls back to /session/switch')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('user read receipts stay accessible without entering the default visual transcript', async () => {
  const card = await panelHarness({ messages: [
    { id: 'u-pending', role: 'user', text: '等待宿主确认', pending: true, accepted: true, readAt: 1, at: 1 },
    { id: 'u-router', role: 'user', text: '路由消息已收到', readAt: 2, at: 2 },
    { id: 'u-live', role: 'user', text: '实时消息已收到', accepted: true, at: 3 },
    { id: 'reply-u-router', role: 'assistant', text: '收到，开始处理。', receipt: 'delivered', at: 4 },
  ] }, { homeVisible: false })
  const nodes = card.render()
  const pending = nodes.find(node => node.props?.className === 'dsa-user' && textOf(node).includes('等待宿主确认'))
  const routed = nodes.find(node => node.props?.className === 'dsa-user' && textOf(node).includes('路由消息已收到'))
  const live = nodes.find(node => node.props?.className === 'dsa-user' && textOf(node).includes('实时消息已收到'))
  assert.ok(pending && routed && live)
  assert.equal([...walkTree(pending)].some(node => String(node.props?.className ?? '').includes('dsa-read-receipt')), false,
    'a pending row is not read yet')
  for (const row of [routed, live]) {
    const receipt = [...walkTree(row)].find(node => String(node.props?.className ?? '').includes('dsa-read-receipt'))
    assert.ok(receipt, 'accepted messages retain their technical read state')
    assert.equal(receipt.props.role, 'status')
    assert.equal(receipt.props['aria-label'], '消息已读')
  }
  assert.equal(textOf(nodes).includes('已送达'), false)
})

test('main chat keeps the Host conversation geometry and native composer contracts', async () => {
  const source = await readFile(clientPath, 'utf8')
  const start = source.indexOf('/* Final visual layer:')
  const end = source.indexOf('\n`', start)
  assert.ok(start >= 0 && end > start, 'the final visual layer exists')
  const css = source.slice(start, end)
  assert.match(css, /\.dsa-root > \.dsa-header\{[^}]*display:flex[^}]*justify-content:flex-end/u, 'the rail toggle keeps the panel corner, not the conversation column')
  assert.match(css, /\.dsa-main \.dsa-flow\{[^}]*width:min\(792px,calc\(100% - 24px\)\)[^}]*margin:0 auto/u)
  assert.match(css, /\.dsa-main \.dsa-chat-home\{[^}]*width:min\(902px,calc\(100% - 24px - clamp\(0px,6cqi,104px\)\)\)[^}]*margin:0 auto/u)
  assert.match(css, /\.dsa-main \.dsa-composer\{[^}]*width:min\(100%,var\(--dsh-composer-card-max-width,902px\)\)[^}]*margin:0 auto/u)
  assert.match(css, /\.dsa-main \.dsa-send-recovery\{[^}]*width:min\(100%,var\(--dsh-composer-card-max-width,902px\)\)[^}]*margin:0 auto/u)
  assert.match(source, /\.dsa-body\[data-rail=open\]\{[^}]*grid-template-columns:minmax\(0,1fr\) 420px/u)
  assert.match(css, /\.dsa-main \.dsa-user\{[^}]*width:fit-content[^}]*align-self:flex-start/u)
  assert.match(css, /\.dsa-main \.dsa-assistant-bubble\{[^}]*padding:16px 20px[^}]*border:0[^}]*border-radius:16px[^}]*background:var\(--dsa-chat-card\)/u)
  assert.match(css, /\.dsa-artifact-message-head\{[^}]*border-bottom:[^}]*\}/u)
  assert.match(css, /\.dsa-artifact-message-body\{[^}]*padding:12px 16px/u)
  assert.match(css, /\.dsa-main \.dsa-composer \.dsa-add\{[^}]*width:28px;height:28px[^}]*background:var\(--dsw-specific-selector\)/u)
  assert.match(css, /\.dsa-main \.dsa-composer \.dsa-send\{[^}]*width:34px;height:34px[^}]*background:var\(--dsw-alias-button-info-fill\)/u)
  assert.doesNotMatch(css, /\.dsa-main \.dsa-composer \.dsa-send\{[^}]*state-success-primary/iu)
  assert.doesNotMatch(css, /176px/u, 'the rightbar has no obsolete empty inner column')
  const narrow = source.slice(source.indexOf('@container dsa-shell (max-width:960px)'))
  assert.match(narrow, /\.dsa-body\[data-rail=open\]\{[^}]*grid-template-columns:minmax\(0,1fr\) 240px/u)
  const mobile = css.slice(css.indexOf('@container dsa-shell (max-width:560px)'))
  assert.match(mobile, /\.dsa-body\[data-rail=open\] \.dsa-workbench\{[^}]*grid-row:2/u)

  const card = await panelHarness({ messages: [
    { id: 'visual-user', role: 'user', text: '检查视觉与交互。', accepted: true, at: 1 },
    { id: 'visual-assistant', role: 'assistant', text: '已核对三档布局。', at: 2 },
  ] }, { defaultRailOpen: false, homeVisible: false })
  const nodes = card.render()
  const head = nodes.find(node => node.props?.className === 'dsa-header dsa-main-head')
  assert.ok(head)
  assert.equal(textOf(head), '')
  assert.deepEqual([...walkTree(head)].filter(node => node.props?.className === 'dsa-header-action')
    .map(node => node.props['aria-label']), ['展开右侧栏'])
  assert.ok([...walkTree(nodes)].some(node => node.props?.className === 'dsa-assistant-bubble'
    && textOf(node).includes('已核对三档布局。')))
})

test('router snapshots preserve live read state and reconcile duplicate user ids', async () => {
  const { exports } = await materialize()
  const merged = exports.mergeRouterMessages([
    { id: 'user-local', role: 'user', text: '同一句话', at: 100, accepted: true },
    { id: 'pending-local', role: 'user', text: '还在发送', at: 100, pending: true },
    { id: 'old-local', role: 'user', text: '历史消息', at: 100 },
    { id: 'assistant-local', role: 'assistant', text: '正在输出', at: 100, streaming: true },
  ], [
    { id: 'command-1', role: 'user', text: '同一句话', at: 101, readAt: 102 },
    { id: 'command-old', role: 'user', text: '历史消息', at: 101 },
    { id: 'reply-command-old', role: 'assistant', text: '收到。', at: 102 },
  ], 103)
  assert.equal(merged.filter(message => message.text === '同一句话').length, 1)
  assert.equal(merged.find(message => message.text === '同一句话').id, 'command-1')
  assert.equal(merged.find(message => message.text === '同一句话').accepted, true)
  assert.equal(merged.find(message => message.text === '同一句话').readAt, 102)
  assert.equal(merged.find(message => message.text === '历史消息').readAt, 101, 'an assistant reply backfills older read state')
  assert.equal(merged.find(message => message.id === 'pending-local').pending, true)
  assert.equal(merged.find(message => message.id === 'assistant-local').streaming, true)
})

test('authoritative user events settle pending rows and mark replayed rows as read', async () => {
  const { exports } = await materialize()
  const base = { messages: [{ id: 'u-local', role: 'user', text: '你好', pending: true, at: 1 }], typing: false }
  const settled = exports.applySessionEvent(base, { type: 'user/message', data: { content: '你好' }, time: 2 })
  assert.equal(settled.messages.length, 1)
  assert.equal(settled.messages[0].pending, false)
  assert.equal(settled.messages[0].accepted, true)
  const replayed = exports.applySessionEvent({ messages: [], typing: false }, { type: 'user/message', data: { content: '重放消息' }, time: 3 })
  assert.equal(replayed.messages.length, 1)
  assert.equal(replayed.messages[0].accepted, true)
})

test('assistant process rows stay collapsed behind one disclosure', async () => {
  const card = await panelHarness({ messages: [{
    id: 'process-1', role: 'assistant', text: '已完成。', reasoning: '核对输入与输出。',
    tools: [{ callId: 't1', name: 'read_file', status: 'completed', arguments: '{"path":"input.txt"}' }], at: 1,
  }] }, { homeVisible: false })
  const nodes = card.render()
  const details = nodes.find(node => node.props?.className === 'dsa-process-details')
  assert.ok(details)
  assert.ok(textOf(details).includes('查看过程'))
  assert.equal(details.props.open, undefined)
  assert.ok(textOf(details).includes('读取文件'))
})

test('assistant markdown keeps paragraphs and renders markdown, bare, and autolinks', async () => {
  const card = await panelHarness({
    messages: [{
      id: 'markdown-reply', role: 'assistant', at: Date.now(),
      text: '第一段。\n\n第二行\n继续第二段。\n\n- [PR #8204](https://github.com/trpc/trpc/pull/8204)\n- https://example.com/report\n- <https://example.org/query>\n\n**重点**和 `代码`。\n\n[直接评审请求查询]\n(https://api.github.com/search/issues?q=test)',
    }],
  }, { homeVisible: false })
  const nodes = card.render()
  assert.equal(nodes.filter(node => node.props?.className === 'dsa-md-paragraph').length, 4)
  assert.equal(nodes.filter(node => node.type === 'br').length, 1)
  assert.equal(nodes.filter(node => node.type === 'li').length, 3)
  assert.deepEqual(nodes.filter(node => node.type === 'a').map(node => node.props.href), [
    'https://github.com/trpc/trpc/pull/8204',
    'https://example.com/report',
    'https://example.org/query',
    'https://api.github.com/search/issues?q=test',
  ])
  assert.equal(textOf(nodes).includes('[直接评审请求查询]'), false)
  assert.ok(nodes.some(node => node.type === 'strong' && textOf(node).includes('重点')))
  assert.ok(nodes.some(node => node.type === 'code' && textOf(node).includes('代码')))
})

test('markdown headings, inline code and process disclosures consume Host color tokens', async () => {
  const source = await readFile(clientPath, 'utf8')
  const start = source.indexOf('.dsa-md-heading{margin-top:8px')
  const end = source.indexOf('.dsa-rowitem{', start)
  assert.ok(start >= 0 && end > start, 'the final markdown and process rules are present')
  const finalRules = source.slice(start, end)
  assert.match(finalRules, /\.dsa-md-heading\{[^}]*color:var\(--dsw-alias-label-primary\)/u)
  assert.match(finalRules, /\.dsa-md-inline-code\{[^}]*background:var\(--dsw-alias-interactive-bg-hover\);[^}]*color:var\(--dsw-alias-label-primary\)/u)
  assert.match(finalRules, /\.dsa-md-code-block\{[^}]*border:1px solid var\(--dsw-alias-border-l2\);[^}]*background:var\(--dsw-alias-bg-base\)/u)
  assert.match(finalRules, /\.dsa-md-code-block pre\{[^}]*color:var\(--dsw-alias-label-primary\)/u)
  assert.match(finalRules, /\.dsa-process-details summary\{[^}]*border:1px solid var\(--dsw-alias-border-l2\);[^}]*background:var\(--dsw-alias-interactive-bg-hover\);[^}]*color:var\(--dsw-alias-label-tertiary\)/u)
  assert.match(finalRules, /\.dsa-process-details summary::before\{[^}]*background:var\(--dsw-alias-state-business-primary\)/u)
  assert.match(finalRules, /\.dsa-process-body\{[^}]*background:var\(--dsw-alias-interactive-bg-hover\)/u)
  assert.match(source, /--dsh-ws-blue:var\(--dsw-alias-state-business-primary\)/u)
  assert.doesNotMatch(finalRules, /#f4f4f5|#d8e7ff|#29292c|#19191b|#161617|#a7a7ac|#7aaaff/iu,
    'late workspace rules must not replace Host colors with a custom blue-gray palette')

  const card = await panelHarness({ messages: [{ id: 'token-markdown', role: 'assistant', at: 1,
    text: '# 发布结论\n\n使用 `npm test` 验证。', reasoning: '核对测试结果。' }] }, { defaultRailOpen: false, homeVisible: false })
  const nodes = card.render()
  assert.ok(nodes.some(node => node.props?.className === 'dsa-md-heading' && textOf(node).includes('发布结论')))
  assert.ok(nodes.some(node => node.props?.className === 'dsa-md-inline-code' && textOf(node).includes('npm test')))
  assert.ok(nodes.some(node => node.props?.className === 'dsa-process-details' && textOf(node).includes('查看过程')))
})

test('conversation accents resolve status, focus and links through the Host primary token', async () => {
  const source = await readFile(clientPath, 'utf8')
  const start = source.indexOf('/* Low-attention default.')
  const end = source.indexOf('\n`', start)
  assert.ok(start >= 0 && end > start, 'the final conversation rules are present')
  const finalRules = source.slice(start, end)
  assert.match(finalRules, /--dsa-accent:var\(--dsw-alias-state-business-primary,#7AAAFF\)/u)
  assert.doesNotMatch(finalRules, /\.dsa-assistant-dot\{/u, 'assistant rows no longer carry a redundant status dot')
  assert.match(finalRules, /\.dsa-recent-status\{[^}]*color:var\(--dsw-alias-state-business-primary\)/u)
  assert.match(finalRules, /\.dsa-session-card:focus-visible[^}]*outline:var\(--dsw-focus-ring-width,2px\) solid var\(--dsa-accent\)/u)
  assert.match(finalRules, /\.dsa-decision-detail-link\{[^}]*color:var\(--dsa-accent\)/u)
  assert.match(source, /\.dsa-md-link\{color:var\(--dsw-alias-link,var\(--dsw-alias-state-business-primary\)\)/u)
  assert.match(finalRules, /\.dsa-send-recovery\{[^}]*var\(--dsw-alias-state-error-primary,#F25A5A\)/u)
})

/** Hook storage keyed by component path, so conditional drawers cannot steal
 * another component's state in the lightweight React stub. */
let activeHookCache = null
function hookCache() {
  const values = new Map()
  const scopes = []
  return {
    hooks: {
      useState(initial) {
        const value = typeof initial === 'function' ? initial() : initial
        const scope = scopes.at(-1)
        if (!scope) return [value, () => {}]
        const index = scope.cursor++
        const entries = values.get(scope.key) ?? []
        if (entries[index] === undefined) entries[index] = value
        values.set(scope.key, entries)
        return [entries[index], next => {
          entries[index] = typeof next === 'function' ? next(entries[index]) : next
        }]
      },
      useRef(initial) {
        const scope = scopes.at(-1)
        if (!scope) return { current: initial }
        const index = scope.cursor++
        const entries = values.get(scope.key) ?? []
        if (entries[index] === undefined) entries[index] = { current: initial }
        values.set(scope.key, entries)
        return entries[index]
      },
    },
    enter(type, path) { scopes.push({ key: `${type.name}:${path}`, cursor: 0 }) },
    leave() { scopes.pop() },
    begin() { activeHookCache = this; scopes.length = 0 },
    end() { scopes.length = 0; activeHookCache = null },
  }
}

/** Depth-first walk over a stub element tree, rendering function components. */
function* walkTree(tree, visit, path = 'root') {
  if (Array.isArray(tree)) {
    for (let index = 0; index < tree.length; index += 1) yield* walkTree(tree[index], visit, `${path}.${index}`)
  } else if (tree && typeof tree === 'object') {
    if (typeof tree.type === 'function') {
      activeHookCache?.enter(tree.type, path)
      try {
        yield* walkTree(tree.type({ ...tree.props, children: tree.children }), visit, `${path}/render`)
      } finally {
        activeHookCache?.leave()
      }
    } else {
      visit?.(tree)
      yield tree
      yield* walkTree(tree.children, visit, `${path}/children`)
    }
  }
}

function keyboardDocument() {
  const elements = new Set()
  const document = {
    activeElement: null,
    body: { isConnected: true, focus() { document.activeElement = this } },
    querySelectorAll: () => [...elements],
    querySelector: () => null,
    addEventListener() {},
    removeEventListener() {},
  }
  const attach = node => {
    node.isConnected = true
    node.getClientRects = () => [{}]
    node.getAttribute = name => name === 'class' ? node.props?.className ?? null : node.props?.[name] ?? null
    node.querySelectorAll = selector => document.querySelectorAll(selector)
    node.querySelector = selector => document.querySelector(selector)
    node.contains = () => false
    node.focus = () => { document.activeElement = node }
    elements.add(node)
    if (typeof node.props?.ref === 'function') node.props.ref(node)
    else if (node.props?.ref) node.props.ref.current = node
  }
  return { document, attach }
}

const flushFocus = () => new Promise(resolve => setTimeout(resolve, 0))
const escapeEvent = () => ({ key: 'Escape', defaultPrevented: false, preventDefault() {}, stopPropagation() {} })
const detachDialogs = document => {
  for (const node of document.querySelectorAll()) {
    if (node.props?.role === 'dialog') {
      node.isConnected = false
      node.getClientRects = () => []
    }
  }
}

/** Mount the stateful panel without a browser; effects remain inert. */
async function panelHarness(patch = {}, options = {}) {
  const cache = hookCache()
  let currentModel = {
    phase: 'ready', sessionId: 'chat-a', project: { cwd: '/work/a', name: '工作区 A' },
    capabilities: { chat: true }, messages: [], runs: [], goals: [], approvals: [], typing: false,
    workbench: { name: '测试工作台', projects: [{ cwd: '/work/a', name: '工作区 A' }], runs: [], goals: [], inbox: [] },
    ...patch,
  }
  let shell
  let firstPanelHook = true
  let panelAttemptHook = true
  let seatStateIndex = 0
  const hasDetail = Boolean(currentModel.detail || currentModel.detailTarget || currentModel.workerSession || currentModel.preview)
  // The production Seat starts with the conversation; the workbench is opt-in.
  const legacyOpen = options.defaultRailOpen === true
  const seatStateOverrides = legacyOpen
    ? [true, null, hasDetail, options.homeVisible ?? true]
    : [false, null, hasDetail, options.homeVisible ?? true]
  let renderedModel = null
  const effects = []
  const uiWorkspace = options.uiWorkspace ?? null
  const { exports } = await materialize(null, {
    ...cache.hooks,
    useEffect(effect, dependencies) {
      if (options.effects) effects.push({ run: effect, dependencies })
    },
    useState(initial) {
      if (firstPanelHook) {
        firstPanelHook = false
        return [currentModel, updater => { currentModel = updater(currentModel) }]
      }
      if (panelAttemptHook) {
        panelAttemptHook = false
        return cache.hooks.useState(initial)
      }
      if (seatStateIndex < seatStateOverrides.length) {
        const override = seatStateOverrides[seatStateIndex++]
        return cache.hooks.useState(override)
      }
      return cache.hooks.useState(initial)
    },
    useCallback: callback => callback,
  }, options.windowWidth)
  exports.apply({
    uiWorkspace,
    slots: {
      inject: (name, callback) => callback(),
      register: (props, component) => { if (props.name === 'main') shell = component },
    },
  })
  const mountPanel = () => {
    firstPanelHook = true
    panelAttemptHook = true
    const panel = shell()
    if (options.directPanelContext) {
      panel.props = { ...panel.props, ctx: { uiWorkspace }, onOpenSession: null }
    }
    activeHookCache?.enter(panel.type, 'root')
    try {
      return panel.type({ ...panel.props, children: panel.children })
    } finally {
      activeHookCache?.leave()
    }
  }
  const render = () => {
    cache.begin()
    seatStateIndex = 0
    const seat = mountPanel()
    renderedModel = seat.props.model
    const nodes = [...walkTree(seat, options.attach)]
    cache.end()
    return nodes
  }
  return {
    render,
    model: () => currentModel,
    effects,
    restoreEffect(workbench = currentModel.workbench) {
      const effect = effects.findLast(entry => entry.dependencies?.length === 4 && entry.dependencies[3] === workbench)
      assert.ok(effect, 'the panel exposes its selection restoration effect')
      return effect.run()
    },
    setModel(next) { currentModel = next; render() },
    setSession: sessionId => { currentModel = { ...currentModel, sessionId }; render() },
    renderedModel: () => renderedModel,
    dispatch: action => {
      cache.begin()
      const seat = mountPanel()
      cache.end()
      return seat.props.dispatch(action)
    },
  }
}

test('new goal selections persist the canonical kind/id/owner envelope', async () => {
  const originalStorage = globalThis.sessionStorage
  const values = new Map()
  globalThis.sessionStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
  }
  try {
    const card = await panelHarness({ workbench: { goals: [{ id: 'goal-a', ownerSessionId: 'owner-a' }], runs: [], inbox: [] } })
    await card.dispatch({ type: 'focusGoal', goalId: 'goal-a' })
    assert.deepEqual(JSON.parse(values.get('dsh-superagent:selection:chat-a')),
      { kind: 'goal', id: 'goal-a', owner: 'owner-a' })
    assert.equal(card.model().selectedGoalId, 'goal-a')
  } finally {
    if (originalStorage === undefined) delete globalThis.sessionStorage
    else globalThis.sessionStorage = originalStorage
  }
})

test('openTask drops a delayed lookup after A to B to A session switches', async () => {
  const originalFetch = globalThis.fetch
  const originalStorage = globalThis.sessionStorage
  const values = new Map()
  const delayedA = deferred()
  globalThis.sessionStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
  }
  globalThis.fetch = async (route, options = {}) => {
    const url = String(route)
    if (url.includes('/workbench?q=goal-a')) return delayedA.promise
    if (url.includes('/workbench?q=goal-b')) return jsonResponse({
      goals: [{ id: 'goal-b', ownerSessionId: 'chat-b' }], runs: [], inbox: [],
    })
    if (url.endsWith('/sessions')) return jsonResponse({ sessions: [] })
    if (url.endsWith('/router')) return jsonResponse({ revision: 0, messages: [], facts: [], pending: 0 })
    if (url.includes('/workbench')) return jsonResponse({ goals: [], runs: [], inbox: [] })
    return jsonResponse({})
  }
  try {
    let card
    card = await panelHarness({ workbench: { goals: [], runs: [], inbox: [] } }, {
      uiWorkspace: { openSession: async sessionId => {
        card.setModel({ ...card.model(), sessionId, selectedGoalId: null, detail: null, focusedBench: null })
        return { sessionId }
      } },
    })
    const openingA = card.dispatch({ type: 'openTask', taskId: 'goal-a' })
    await card.dispatch({ type: 'openSession', sessionId: 'chat-b' })
    card.render()
    await card.dispatch({ type: 'openTask', taskId: 'goal-b' })
    assert.equal(card.model().selectedGoalId, 'goal-b')
    assert.match(values.get('dsh-superagent:selection:chat-b'), /goal-b/u)

    await card.dispatch({ type: 'openSession', sessionId: 'chat-a' })
    card.render()
    assert.equal(card.model().selectedGoalId, null)
    delayedA.resolve(jsonResponse({ goals: [{ id: 'goal-a', ownerSessionId: 'chat-a' }], runs: [], inbox: [] }))
    await openingA

    assert.equal(card.model().selectedGoalId, null, 'the old generation must not reselect goal A after switching back')
    assert.equal(values.has('dsh-superagent:selection:chat-a'), false, 'the old generation must not write session A storage')
    assert.match(values.get('dsh-superagent:selection:chat-b'), /goal-b/u, 'session B selection remains intact')
  } finally {
    globalThis.fetch = originalFetch
    if (originalStorage === undefined) delete globalThis.sessionStorage
    else globalThis.sessionStorage = originalStorage
  }
})
test('openTask drops a delayed same-session goal success after a known goal opens', async () => {
  const originalFetch = globalThis.fetch
  const originalStorage = globalThis.sessionStorage
  const values = new Map()
  const delayedA = deferred()
  globalThis.sessionStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
  }
  globalThis.fetch = async url => String(url).includes('/workbench?q=goal-a')
    ? delayedA.promise
    : jsonResponse({ goals: [], runs: [], inbox: [] })
  try {
    const card = await panelHarness({ workbench: {
      goals: [{ id: 'goal-b', ownerSessionId: 'chat-a' }], runs: [], inbox: [],
    } })
    const openingA = card.dispatch({ type: 'openTask', taskId: 'goal-a' })
    await card.dispatch({ type: 'openTask', taskId: 'goal-b' })
    assert.equal(card.model().selectedGoalId, 'goal-b')

    delayedA.resolve(jsonResponse({ goals: [{ id: 'goal-a', ownerSessionId: 'chat-a' }], runs: [], inbox: [] }))
    await openingA

    assert.equal(card.model().selectedGoalId, 'goal-b', 'a same-session stale goal cannot replace the newer selection')
    assert.equal(card.model().focusedBench, null, 'a stale query cannot replace the known goal workbench')
    assert.match(values.get('dsh-superagent:selection:chat-a'), /goal-b/u)
  } finally {
    globalThis.fetch = originalFetch
    if (originalStorage === undefined) delete globalThis.sessionStorage
    else globalThis.sessionStorage = originalStorage
  }
})

test('openTask drops a delayed same-session failure after a known goal opens', async () => {
  const originalFetch = globalThis.fetch
  const delayedA = deferred()
  const requests = []
  globalThis.fetch = async url => {
    requests.push(String(url))
    return String(url).includes('/workbench?q=goal-a')
      ? delayedA.promise
      : jsonResponse({ goals: [], runs: [], inbox: [] })
  }
  try {
    const card = await panelHarness({ workbench: {
      goals: [{ id: 'goal-b', ownerSessionId: 'chat-a' }], runs: [], inbox: [],
    } })
    const openingA = card.dispatch({ type: 'openTask', taskId: 'goal-a' })
    await card.dispatch({ type: 'openTask', taskId: 'goal-b' })
    assert.deepEqual(requests, ['/superagent/api/console/workbench?q=goal-a'])

    delayedA.reject(new Error('stale A failed'))
    assert.equal(await openingA, false, 'a superseded lookup failure is discarded and reports no successful navigation')
    assert.equal(card.model().phase, 'ready')
    assert.doesNotMatch(card.model().reason ?? '', /stale A failed/u)
    assert.equal(card.model().selectedGoalId, 'goal-b')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('openTask drops a delayed same-session run lookup after openWorker selects a child', async () => {
  const originalFetch = globalThis.fetch
  const delayedA = deferred()
  const runRequests = []
  globalThis.fetch = async url => {
    const route = String(url)
    if (route.includes('/workbench?q=run-a')) return delayedA.promise
    if (route.includes('/runs/run-a?')) {
      runRequests.push(route)
      return jsonResponse({ id: 'run-a', goal: '迟到任务', status: 'completed', parentSessionId: 'chat-a' })
    }
    if (route.includes('/runs/run-b/worker/child-b?')) {
      return jsonResponse({ title: 'B 子会话', records: [] })
    }
    if (route.includes('/runs/run-b?')) {
      return jsonResponse({ id: 'run-b', goal: '当前任务', status: 'running', parentSessionId: 'chat-a' })
    }
    return jsonResponse({ goals: [], runs: [], inbox: [] })
  }
  try {
    const card = await panelHarness({ workbench: { goals: [], runs: [], inbox: [] } })
    const openingA = card.dispatch({ type: 'openTask', taskId: 'run-a' })
    await card.dispatch({ type: 'openWorker', runId: 'run-b', childId: 'child-b' })
    assert.equal(card.model().detail.id, 'run-b')
    assert.equal(card.model().workerSession.id, 'child-b')

    delayedA.resolve(jsonResponse({ goals: [], runs: [{ id: 'run-a', parentSessionId: 'chat-a' }], inbox: [] }))
    await openingA

    assert.deepEqual(runRequests, [], 'a stale task lookup must not start its run-detail request after a worker opens')
    assert.equal(card.model().detail.id, 'run-b')
    assert.equal(card.model().workerSession.id, 'child-b')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('openTask drops a delayed same-session lookup failure after openWorker selects a child', async () => {
  const originalFetch = globalThis.fetch
  const delayedA = deferred()
  const runRequests = []
  globalThis.fetch = async url => {
    const route = String(url)
    if (route.includes('/workbench?q=run-a')) return delayedA.promise
    if (route.includes('/runs/run-a?')) {
      runRequests.push(route)
      return jsonResponse({ id: 'run-a', goal: '迟到任务', status: 'completed', parentSessionId: 'chat-a' })
    }
    if (route.includes('/runs/run-b/worker/child-b?')) {
      return jsonResponse({ title: 'B 子会话', records: [] })
    }
    if (route.includes('/runs/run-b?')) {
      return jsonResponse({ id: 'run-b', goal: '当前任务', status: 'running', parentSessionId: 'chat-a' })
    }
    return jsonResponse({ goals: [], runs: [], inbox: [] })
  }
  try {
    const card = await panelHarness({ workbench: { goals: [], runs: [], inbox: [] } })
    const openingA = card.dispatch({ type: 'openTask', taskId: 'run-a' })
    await card.dispatch({ type: 'openWorker', runId: 'run-b', childId: 'child-b' })

    delayedA.reject(new Error('stale task lookup failed'))
    assert.equal(await openingA, false, 'a superseded lookup failure is discarded and reports no successful navigation')
    assert.deepEqual(runRequests, [])
    assert.equal(card.model().detail.id, 'run-b')
    assert.equal(card.model().workerSession.id, 'child-b')
    assert.equal(card.model().phase, 'ready')
    assert.doesNotMatch(card.model().reason ?? '', /stale task lookup failed/u)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('openTask does not continue into openRun after a same-session selection changes', async () => {
  const originalFetch = globalThis.fetch
  const delayedA = deferred()
  const runRequests = []
  globalThis.fetch = async url => {
    const route = String(url)
    if (route.includes('/workbench?q=run-a')) return delayedA.promise
    if (route.includes('/runs/run-a?')) {
      runRequests.push(route)
      return jsonResponse({ id: 'run-a', goal: '迟到任务', status: 'completed', parentSessionId: 'chat-a' })
    }
    return jsonResponse({ goals: [], runs: [], inbox: [] })
  }
  try {
    const card = await panelHarness({ workbench: {
      goals: [{ id: 'goal-b', ownerSessionId: 'chat-a' }], runs: [], inbox: [],
    } })
    const openingA = card.dispatch({ type: 'openTask', taskId: 'run-a' })
    await card.dispatch({ type: 'openTask', taskId: 'goal-b' })

    delayedA.resolve(jsonResponse({ goals: [], runs: [{ id: 'run-a', parentSessionId: 'chat-a' }], inbox: [] }))
    await openingA

    assert.deepEqual(runRequests, [], 'a stale task lookup must not start its run-detail request')
    assert.equal(card.model().detail, null)
    assert.equal(card.model().detailBusy, false)
    assert.equal(card.model().selectedGoalId, 'goal-b')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('selection restoration accepts canonical JSON and legacy raw ids without querying known goals', async () => {
  const { exports } = await materialize()
  const originalStorage = globalThis.sessionStorage
  const values = new Map()
  globalThis.sessionStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
  }
  const workbench = { goals: [{ id: 'goal-a' }], runs: [{ id: 'run-a', parentSessionId: 'owner-a' }] }
  const opened = []
  const openTask = async action => opened.push(['task', action])
  const openRun = async action => opened.push(['run', action])
  try {
    values.set('dsh-superagent:selection:chat-a', JSON.stringify({ kind: 'goal', id: 'goal-a', owner: 'owner-a' }))
    assert.deepEqual(exports.recallSelection('chat-a'), { kind: 'goal', id: 'goal-a', owner: 'owner-a' })
    await exports.restoreSelection({ sessionId: 'chat-a', workbench, openTask, openRun })
    values.set('dsh-superagent:selection:chat-a', JSON.stringify({ kind: 'run', id: 'run-a', owner: 'owner-a' }))
    await exports.restoreSelection({ sessionId: 'chat-a', workbench, openTask, openRun })
    values.set('dsh-superagent:selection:chat-a', 'goal-a')
    assert.deepEqual(exports.recallSelection('chat-a'), { kind: null, id: 'goal-a', owner: null })
    await exports.restoreSelection({ sessionId: 'chat-a', workbench, openTask, openRun })
    values.set('dsh-superagent:selection:chat-a', 'run-a')
    await exports.restoreSelection({ sessionId: 'chat-a', workbench, openTask, openRun })
    assert.deepEqual(opened, [
      ['task', { taskId: 'goal-a' }],
      ['run', { runId: 'run-a', owner: 'owner-a' }],
      ['task', { taskId: 'goal-a' }],
      ['run', { runId: 'run-a', owner: 'owner-a' }],
    ])
    values.set('dsh-superagent:selection:chat-a', 'missing-old')
    opened.length = 0
    await exports.restoreSelection({ sessionId: 'chat-a', workbench, openTask, openRun })
    assert.deepEqual(opened, [['task', { taskId: 'missing-old' }]])
    assert.equal(values.get('dsh-superagent:selection:chat-a'), 'missing-old')
  } finally {
    if (originalStorage === undefined) delete globalThis.sessionStorage
    else globalThis.sessionStorage = originalStorage
  }
})

test('selection restoration preserves both formats when a lookup fails', async () => {
  const { exports } = await materialize()
  const originalStorage = globalThis.sessionStorage
  const values = new Map()
  globalThis.sessionStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
  }
  try {
    for (const saved of ['legacy-goal', JSON.stringify({ kind: 'goal', id: 'goal-a', owner: null }),
      JSON.stringify({ kind: 'run', id: 'run-a', owner: 'owner-a' })]) {
      values.set('dsh-superagent:selection:chat-a', saved)
      await assert.rejects(exports.restoreSelection({ sessionId: 'chat-a', workbench: { goals: [], runs: [] },
        openTask: async () => { throw new Error('temporary lookup failure') },
        openRun: async () => { throw new Error('temporary lookup failure') } }), /temporary lookup failure/)
      assert.equal(values.get('dsh-superagent:selection:chat-a'), saved, 'a failed lookup must not delete a recoverable selection')
    }
  } finally {
    if (originalStorage === undefined) delete globalThis.sessionStorage
    else globalThis.sessionStorage = originalStorage
  }
})

test('null sessions share the default selection key without crossing named sessions or legacy formats', async () => {
  const { exports } = await materialize()
  const originalStorage = globalThis.sessionStorage
  const values = new Map()
  globalThis.sessionStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
  }
  try {
    values.set('dsh-superagent:selection:chat-b', JSON.stringify({ kind: 'run', id: 'run-b', owner: 'owner-b' }))
    exports.rememberSelection(null, 'run-default', { kind: 'run', owner: 'global-owner' })
    assert.deepEqual(JSON.parse(values.get('dsh-superagent:selection:default')),
      { kind: 'run', id: 'run-default', owner: 'global-owner' })
    assert.deepEqual(exports.recallSelection(null), { kind: 'run', id: 'run-default', owner: 'global-owner' })
    assert.deepEqual(exports.recallSelection(undefined), exports.recallSelection(null), 'missing and null sessions use one default key')
    assert.equal(values.has('dsh-superagent:selection:null'), false)
    assert.equal(values.has('dsh-superagent:selection:undefined'), false)
    assert.deepEqual(exports.recallSelection('chat-b'), { kind: 'run', id: 'run-b', owner: 'owner-b' })

    values.set('dsh-superagent:selection:default', 'legacy-default')
    assert.deepEqual(exports.recallSelection(null), { kind: null, id: 'legacy-default', owner: null })
    assert.deepEqual(exports.recallSelection('chat-b'), { kind: 'run', id: 'run-b', owner: 'owner-b' },
      'reading the legacy default selection preserves named sessions')
  } finally {
    if (originalStorage === undefined) delete globalThis.sessionStorage
    else globalThis.sessionStorage = originalStorage
  }
})

test('auto-open cannot cancel an explicitly opening run after the previous selection is cleared', async () => {
  const originalFetch = globalThis.fetch
  const originalStorage = globalThis.sessionStorage
  const values = new Map()
  const response = deferred()
  const goal = { id: 'g-attention', goal: '待处理目标', status: 'needs-decision', ownerSessionId: 'chat-a', phases: [] }
  const run = { id: 'run-explicit', goal: '显式任务', status: 'completed', parentSessionId: 'chat-a' }
  globalThis.sessionStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
  }
  globalThis.fetch = async url => String(url).includes('/runs/run-explicit?') ? response.promise : jsonResponse({})
  try {
    const card = await panelHarness({ selectedGoalId: goal.id,
      workbench: { goals: [goal], runs: [run], inbox: [] } }, { effects: true, defaultRailOpen: true })
    await openSearch(card)
    await card.dispatch({ type: 'closeRun' })
    assert.equal(values.has('dsh-superagent:selection:chat-a'), false, 'closing the prior detail clears its saved selection')

    const opening = card.dispatch({ type: 'openRun', runId: run.id, owner: run.parentSessionId })
    await settle()
    assert.equal(card.model().detailBusy, true)
    assert.equal(card.model().selectedGoalId, null)
    card.render()
    const autoOpen = card.effects.findLast(entry => entry.dependencies?.length === 3
      && entry.dependencies[0] === '' && entry.dependencies[1] === `attention:${goal.id}` && entry.dependencies[2] === null)
    assert.ok(autoOpen, 'the pending attention candidate effect runs after explicit opening clears goal selection')
    autoOpen.run()
    await settle()
    assert.equal(card.model().selectedGoalId, null, 'auto-open must not replace an explicit pending run with the attention goal')
    assert.equal(card.model().detailBusy, true, 'auto-open must not invalidate the explicit detail request')
    assert.equal(card.model().detailTarget?.runId, run.id)

    response.resolve(jsonResponse(run))
    await opening
    await settle()
    assert.equal(card.model().detail?.id, run.id)
    assert.deepEqual(JSON.parse(values.get('dsh-superagent:selection:chat-a')),
      { kind: 'run', id: run.id, owner: run.parentSessionId })
  } finally {
    globalThis.fetch = originalFetch
    if (originalStorage === undefined) delete globalThis.sessionStorage
    else globalThis.sessionStorage = originalStorage
  }
})

test('a null-session selection still restores after an initially empty global workbench', async () => {
  const originalFetch = globalThis.fetch
  const originalStorage = globalThis.sessionStorage
  const values = new Map()
  const run = { id: 'run-default', goal: '默认会话任务', status: 'completed', parentSessionId: 'global-owner' }
  const requests = []
  globalThis.sessionStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
  }
  globalThis.fetch = async url => {
    requests.push(String(url))
    return jsonResponse(run)
  }
  values.set('dsh-superagent:selection:default', JSON.stringify({ kind: 'run', id: run.id, owner: run.parentSessionId }))
  try {
    const empty = { sessionId: null, goals: [], runs: [], inbox: [] }
    const card = await panelHarness({ sessionId: null, workbench: empty }, { effects: true })
    card.render()
    card.restoreEffect(empty)
    await settle()
    assert.equal(card.model().detail ?? null, null, 'an empty snapshot has nothing to open yet')

    const loaded = { ...empty, runs: [run] }
    card.setModel({ ...card.model(), workbench: loaded })
    card.restoreEffect(loaded)
    await settle()
    await settle()
    assert.equal(requests.filter(url => url.includes('/runs/run-default?')).length, 1,
      'the later populated snapshot must retry the default selection instead of treating null as already restored')
    assert.equal(card.model().detail?.id, run.id)
    assert.deepEqual(JSON.parse(values.get('dsh-superagent:selection:default')),
      { kind: 'run', id: run.id, owner: run.parentSessionId })
  } finally {
    globalThis.fetch = originalFetch
    if (originalStorage === undefined) delete globalThis.sessionStorage
    else globalThis.sessionStorage = originalStorage
  }
})

test('a stale default selection response cannot complete or overwrite another session restoration', async () => {
  const originalFetch = globalThis.fetch
  const originalStorage = globalThis.sessionStorage
  const values = new Map()
  const firstA = deferred()
  const secondA = deferred()
  const runA = { id: 'run-a', goal: 'A', status: 'completed', parentSessionId: 'owner-a' }
  const runB = { id: 'run-b', goal: 'B', status: 'completed', parentSessionId: 'owner-b' }
  let aRequests = 0
  globalThis.sessionStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
  }
  globalThis.fetch = async url => {
    if (url.includes('/runs/run-a?')) return (++aRequests === 1 ? firstA : secondA).promise
    return jsonResponse(runB)
  }
  values.set('dsh-superagent:selection:chat-a', JSON.stringify({ kind: 'run', id: runA.id, owner: runA.parentSessionId }))
  values.set('dsh-superagent:selection:chat-b', JSON.stringify({ kind: 'run', id: runB.id, owner: runB.parentSessionId }))
  try {
    const workbenchA = { sessionId: 'chat-a', goals: [], runs: [runA], inbox: [] }
    const workbenchB = { sessionId: 'chat-b', goals: [], runs: [runB], inbox: [] }
    const card = await panelHarness({ sessionId: 'chat-a', workbench: workbenchA }, { effects: true })
    card.render()
    card.restoreEffect(workbenchA)
    card.setModel({ ...card.model(), sessionId: 'chat-b', workbench: workbenchB })
    card.restoreEffect(workbenchB)
    await settle()
    assert.equal(card.model().detail?.id, runB.id)

    card.setModel({ ...card.model(), sessionId: 'chat-a', workbench: workbenchA })
    card.restoreEffect(workbenchA)
    assert.equal(aRequests, 2, 'switching back starts a fresh generation despite the earlier pending restore')
    firstA.resolve(jsonResponse({ ...runA, goal: 'stale A' }))
    await settle()
    assert.equal(card.model().detail, null, 'the stale A response cannot replace the reset A detail')
    assert.equal(JSON.parse(values.get('dsh-superagent:selection:chat-a')).id, runA.id)
    assert.equal(JSON.parse(values.get('dsh-superagent:selection:chat-b')).id, runB.id)

    secondA.resolve(jsonResponse(runA))
    await settle()
    await settle()
    assert.equal(card.model().detail?.id, runA.id, 'the current A generation can still complete after the stale response')
    assert.equal(JSON.parse(values.get('dsh-superagent:selection:chat-b')).id, runB.id)
  } finally {
    globalThis.fetch = originalFetch
    if (originalStorage === undefined) delete globalThis.sessionStorage
    else globalThis.sessionStorage = originalStorage
  }
})

test('drawer Tab and Shift+Tab wrap inside its visible controls, never at the shell root', async () => {
  const { exports } = await materialize()
  const document = { activeElement: null }
  const focus = function () { document.activeElement = this }
  const first = { getClientRects: () => [{}], focus }
  const middle = { getClientRects: () => [{}], focus }
  const last = { getClientRects: () => [{}], focus }
  const hidden = { getClientRects: () => [], focus }
  const drawer = {
    ownerDocument: document,
    querySelectorAll: () => [first, middle, last, hidden],
    contains: node => [first, middle, last].includes(node),
  }
  document.activeElement = last
  let prevented = false
  assert.equal(exports.trapDrawerFocus({ key: 'Tab', preventDefault: () => { prevented = true } }, drawer), true)
  assert.equal(prevented, true)
  assert.equal(document.activeElement, first)
  prevented = false
  assert.equal(exports.trapDrawerFocus({ key: 'Tab', shiftKey: true, preventDefault: () => { prevented = true } }, drawer), true)
  assert.equal(prevented, true)
  assert.equal(document.activeElement, last)
  document.activeElement = middle
  assert.equal(exports.trapDrawerFocus({ key: 'Tab', preventDefault: () => {} }, drawer), false)
  document.activeElement = null
  assert.equal(exports.trapDrawerFocus({ key: 'Tab', preventDefault: () => {} }, drawer), true)
  assert.equal(document.activeElement, first)
})

test('Escape closes the inline task detail, then closes the rail', async () => {
  const originalFetch = globalThis.fetch
  const originalDocument = globalThis.document
  const { document, attach } = keyboardDocument()
  globalThis.document = document
  const run = { id: 'run-sidebar', goal: '侧栏任务', status: 'completed', parentSessionId: 'chat-a' }
  globalThis.fetch = async url => String(url).includes('/runs/run-sidebar?') ? jsonResponse(run) : jsonResponse({})
  try {
    const card = await panelHarness({ workbench: { goals: [], runs: [run], inbox: [] } },
      { attach, windowWidth: 700, defaultRailOpen: false })
    let nodes = card.render()
    const railTrigger = nodes.find(node => node.props?.['aria-label'] === '展开右侧栏')
    railTrigger.focus()
    railTrigger.props.onClick()
    nodes = card.render()
    const searchTrigger = nodes.find(node => node.props?.['data-rail-search'] === 'true')
    searchTrigger.focus()
    searchTrigger.props.onClick()
    nodes = card.render()
    const task = nodes.find(node => String(node.props?.className ?? '').includes('dsa-task-row')
      && node.props.title === '侧栏任务')
    assert.ok(task)
    task.focus()
    await task.props.onClick()
    nodes = card.render()
    assert.equal(card.model().detail?.id, run.id)
    const detail = nodes.find(node => node.props?.['aria-label'] === '任务详情')
    assert.ok(detail, 'the task detail opens inline in the conversation flow')
    assert.equal(nodes.some(node => node.props?.className === 'dsa-inspector-drawer'), false,
      'no drawer is used for task details')
    assertRemovedMenuControls(nodes)

    nodes.find(node => node.props?.className === 'dsa-root').props.onKeyDown(escapeEvent())
    nodes = card.render()
    await flushFocus()
    assert.equal(card.model().detail, null)
    assert.equal(nodes.some(node => node.props?.['aria-label'] === '任务详情'), false)
    assert.ok(nodes.some(node => node.props?.id === 'dsa-workbench'), 'the rail stays open after the detail closes')
    assert.equal(document.activeElement?.props?.['aria-label'], '收起右侧栏',
      'closing the detail returns focus to the workbench toggle')
    nodes.find(node => node.props?.className === 'dsa-root').props.onKeyDown(escapeEvent())
    nodes = card.render()
    await flushFocus()
    assert.equal(nodes.some(node => node.type === 'aside'), false)
    assert.equal(document.activeElement, railTrigger, 'closing the workbench returns focus to the main toggle')
  } finally {
    globalThis.fetch = originalFetch
    if (originalDocument === undefined) delete globalThis.document
    else globalThis.document = originalDocument
  }
})

test('closing a drawer returns focus to the open-workbench trigger; root is only fallback', async () => {
  const { exports } = await materialize()
  const calls = []
  const trigger = { isConnected: true, focus: options => calls.push(['trigger', options]) }
  const root = { focus: options => calls.push(['root', options]) }
  assert.equal(exports.restoreDrawerFocus(trigger, root), trigger)
  assert.deepEqual(calls, [['trigger', { preventScroll: true }]])
  assert.equal(exports.restoreDrawerFocus({ isConnected: false }, root), root)
  assert.deepEqual(calls.at(-1), ['root', { preventScroll: true }])
})

test('focus restoration stays in a visible dialog and returns the real trigger after all dialogs close', async () => {
  const { exports } = await materialize()
  const document = { activeElement: null, defaultView: { innerWidth: 700, innerHeight: 900 } }
  const focus = function () { document.activeElement = this }
  const inside = { ownerDocument: document, getClientRects: () => [{}], focus }
  const drawer = {
    ownerDocument: document, getAttribute: name => name === 'role' ? 'dialog' : null, getClientRects: () => [{}],
    getBoundingClientRect: () => ({ left: 325, right: 700, top: 92, bottom: 900, width: 375, height: 808 }),
    querySelectorAll: () => [inside], contains: node => node === inside, focus,
  }
  const root = { ownerDocument: document, querySelectorAll: () => [drawer], focus }
  const offscreenTrigger = {
    ownerDocument: document, getClientRects: () => [{}],
    getBoundingClientRect: () => ({ left: -224, right: -2, top: 92, bottom: 900, width: 222, height: 808 }),
    focus,
  }

  assert.equal(exports.restoreDrawerFocus(offscreenTrigger, root), inside,
    'an offscreen sidebar button is not a visible restore target')
  assert.equal(drawer.contains(document.activeElement), true, 'focus remains inside the still-open dialog')
  assert.equal(exports.restoreDrawerFocus(inside, root), inside,
    'a visible control inside the same dialog remains the preferred restore target')

  root.querySelectorAll = () => []
  assert.equal(exports.restoreDrawerFocus(offscreenTrigger, root), offscreenTrigger,
    'after every dialog closes focus returns to the real trigger even though its sidebar is offscreen')
})

test('Escape closes inline task, worker and preview details without a drawer', async () => {
  const originalFetch = globalThis.fetch
  const originalDocument = globalThis.document
  const { document, attach } = keyboardDocument()
  globalThis.document = document
  const run = {
    id: 'run-focus', title: '焦点任务', status: 'completed', parentSessionId: 'chat-a',
    subtasks: [{ childId: 'child-focus', title: '焦点子任务', status: 'completed' }],
    artifacts: [{ name: '报告.md', href: '/work/a/report.md' }],
  }
  globalThis.fetch = async url => {
    const route = String(url)
    if (route.includes('/runs/run-focus?')) return jsonResponse(run)
    if (route.includes('/worker/child-focus?')) return jsonResponse({ title: '焦点子任务', records: [] })
    if (route.includes('/artifact?')) return { ok: true, text: async () => '# 报告' }
    if (route.includes('/artifacts?')) return jsonResponse({ artifacts: [] })
    return jsonResponse({})
  }
  try {
    const card = await panelHarness({ workbench: { goals: [], runs: [run], inbox: [] } }, { attach })
    let nodes = card.render()
    nodes = await openSearch(card)
    const root = () => nodes.find(node => node.props?.className === 'dsa-root')
    const taskRow = () => nodes.find(node => String(node.props?.className ?? '').includes('dsa-task-row'))
    const detailCard = () => nodes.find(node => node.props?.['aria-label'] === '任务详情')
    const openRow = async () => {
      const row = taskRow()
      assert.ok(row, 'the opt-in workbench renders the task row')
      attach(row)
      row.focus()
      await row.props.onClick()
      nodes = card.render()
    }

    await openRow()
    assert.ok(detailCard(), 'the task detail expands in the conversation flow')
    assert.ok(taskRow(), 'search results stay in the rail while the detail opens inline')
    root().props.onKeyDown(escapeEvent())
    await flushFocus()
    nodes = card.render()
    assert.equal(card.model().detail, null)
    assert.equal(detailCard(), undefined)
    assert.equal(nodes.some(node => node.props?.className === 'dsa-inspector-drawer'), false)
    assert.equal(document.activeElement?.props?.['aria-label'], '收起右侧栏',
      'closing the detail returns focus to the workbench toggle')

    nodes = await openSearch(card)
    await openRow()
    const workerButton = [...walkTree(detailCard())].find(node => node.type === 'button' && textOf(node).includes('焦点子任务'))
    attach(workerButton)
    workerButton.focus()
    await workerButton.props.onClick()
    nodes = card.render()
    assert.equal(card.model().workerSession.id, 'child-focus')
    root().props.onKeyDown(escapeEvent())
    await flushFocus()
    nodes = card.render()
    assert.equal(card.model().workerSession, null)
    assert.equal(card.model().detail, null)
    assert.equal(nodes.some(node => node.props?.className === 'dsa-inspector-drawer'), false)

    nodes = await openSearch(card)
    await openRow()
    const artifactButton = [...walkTree(detailCard())].find(node => node.props?.['aria-label'] === '预览 报告.md')
    attach(artifactButton)
    artifactButton.focus()
    await artifactButton.props.onClick()
    nodes = card.render()
    assert.equal(card.model().preview.kind, 'md')
    root().props.onKeyDown(escapeEvent())
    await flushFocus()
    nodes = card.render()
    assert.equal(card.model().preview, null)
    assert.equal(card.model().detail, null)
    assert.equal(nodes.some(node => node.props?.className === 'dsa-inspector-drawer'), false)
    assertRemovedMenuControls(nodes)
  } finally {
    globalThis.fetch = originalFetch
    if (originalDocument === undefined) delete globalThis.document
    else globalThis.document = originalDocument
  }
})

test('narrow Escape closes detail and inspector to Rail search, then closes the workbench', async () => {
  const originalFetch = globalThis.fetch
  const originalDocument = globalThis.document
  const { document, attach } = keyboardDocument()
  globalThis.document = document
  const run = { id: 'run-narrow', title: '窄屏任务', status: 'completed', parentSessionId: 'chat-a' }
  globalThis.fetch = async url => String(url).includes('/runs/run-narrow?')
    ? jsonResponse(run)
    : jsonResponse({ artifacts: [] })
  try {
    const card = await panelHarness({ workbench: { goals: [], runs: [run], inbox: [] } }, {
      attach, defaultRailOpen: false, windowWidth: 640,
    })
    let nodes = card.render()
    const root = () => nodes.find(node => node.props?.className === 'dsa-root')
    const railTrigger = nodes.find(node => node.props?.['aria-label'] === '展开右侧栏')
    railTrigger.focus()
    railTrigger.props.onClick()
    nodes = card.render()
    const openTrigger = nodes.find(node => node.props?.['data-rail-search'] === 'true')
    openTrigger.focus()
    openTrigger.props.onClick()
    nodes = card.render()
    const taskRow = nodes.find(node => String(node.props?.className ?? '').includes('dsa-task-row'))
    taskRow.focus()
    await taskRow.props.onClick()
    nodes = card.render()
    assert.ok(nodes.some(node => node.props?.['aria-label'] === '任务详情'),
      `the detail opens inline: ${textOf(nodes).slice(-400)}`)
    assert.equal(nodes.some(node => node.props?.className === 'dsa-inspector-drawer'), false,
      'the narrow view uses no detail drawer')
    root().props.onKeyDown(escapeEvent())
    nodes = card.render()
    await flushFocus()
    assert.equal(card.model().detail, null)
    assert.equal(nodes.some(node => node.props?.['aria-label'] === '任务详情'), false)
    assert.equal(nodes.some(node => node.props?.className === 'dsa-inspector-drawer'), false)
    assert.equal(document.activeElement?.props?.['aria-label'], '收起右侧栏',
      'detail Escape returns focus to the workbench toggle')

    root().props.onKeyDown(escapeEvent())
    nodes = card.render()
    await flushFocus()
    assert.equal(nodes.some(node => node.type === 'aside'), false, 'the second Escape closes the narrow workbench')
    assert.ok(railTrigger, 'the real workbench toggle remains available')
    await flushFocus()
    assert.equal(document.activeElement?.props?.['aria-label'], '展开右侧栏',
      'after every layer closes focus returns to the main workbench trigger')
    assert.equal(railTrigger.isConnected, true, 'the restored trigger is attached to the document')
  } finally {
    globalThis.fetch = originalFetch
    if (originalDocument === undefined) delete globalThis.document
    else globalThis.document = originalDocument
  }
})

test('Rail search and the task rail open on demand without a menu or default raw task list', async () => {
  const card = await panelHarness({}, { defaultRailOpen: false })
  let nodes = card.render()
  assert.equal(nodes.some(node => node.type === 'aside'), false, 'the default view keeps only conversation and composer')
  assert.equal(nodes.filter(node => node.props?.id === 'decisionSummary').length, 0,
    'the decision summary is not mounted in the default DOM')
  assert.equal(nodes.some(node => node.props?.['aria-label'] === '任务列表'), false)
  assertRemovedMenuControls(nodes)

  nodes.find(node => node.props?.['aria-label'] === '展开右侧栏').props.onClick()
  nodes = card.render()
  assert.ok(nodes.some(node => node.props?.className === 'dsa-workbench'))
  assert.equal(nodes.some(node => node.props?.['aria-label'] === '任务列表'), false,
    'the right rail starts with recent work, not the raw task list')
  assertRemovedMenuControls(nodes)
  nodes = await openSearch(card)
  assert.equal(nodes.some(node => node.props?.className === 'dsa-inspector-drawer'), false,
    'search becomes an inline rail input instead of a drawer')
  assert.ok(nodes.some(node => node.props?.['aria-label'] === '任务列表'))
  assert.equal(nodes.filter(node => node.props?.id === 'decisionSummary').length, 0,
    'search does not mount the removed current-task menu summary')
  assert.equal(nodes.some(node => node.props?.role === 'tab'), false, 'the rail is not the old tabbed rail')
  assertRemovedMenuControls(nodes)
  nodes.find(node => node.props?.['aria-label'] === '退出搜索').props.onClick()
  nodes = card.render()
  assert.equal(nodes.some(node => node.props?.['aria-label'] === '任务列表'), false,
    'leaving search restores the recent-work lists')
  assert.ok(nodes.some(node => node.props?.id === 'dsa-workbench'), 'the resident rail stays open')
  nodes.find(node => node.props?.['aria-label'] === '收起右侧栏').props.onClick()
  nodes = card.render()
  assert.equal(nodes.some(node => node.type === 'aside'), false)
})

test('a workspace suggestion offers one recommended choice without a workspace switcher', async () => {
  const card = await panelHarness({
    messages: [{ id: 'workspace-user', role: 'user', text: '继续处理', at: Date.now() }],
    workspaceSuggestion: { cwd: '/work/b', name: '项目 B', reason: '当前任务引用这个目录。' },
  }, { homeVisible: false })
  let nodes = card.render()
  const suggestion = nodes.find(node => node.props?.['aria-label'] === '工作区建议')
  assert.ok(suggestion)
  assert.ok(textOf(suggestion).includes('项目 B'))
  assert.ok(textOf(suggestion).includes('当前任务引用这个目录。'))
  await buttonIn(suggestion, '使用推荐').props.onClick()
  assert.equal(card.model().project.cwd, '/work/b')
  nodes = card.render()
  assert.equal(buttonIn(nodes.find(node => node.props?.['aria-label'] === '工作区建议'), '更改'), undefined,
    'the removed workspace entry has no replacement change control')

  const plain = await panelHarness()
  assert.equal(plain.render().some(node => node.props?.['aria-label'] === '工作区建议'), false)
})

test('the empty composer exposes direct file attachment and the Rail exposes only search', async () => {
  const originalDocument = globalThis.document
  const clicks = []
  globalThis.document = {
    getElementById: () => null,
    head: { appendChild() {} },
    createElement: () => ({ click: () => clicks.push('file-picker') }),
  }
  try {
    const card = await panelHarness({
      project: { cwd: null, name: '默认工作区' },
      workbench: { name: '测试工作台', projects: [], runs: [], goals: [], inbox: [{ id: 'new', read: false }, { id: 'old', read: true }] },
    }, { defaultRailOpen: false, attach: node => {
      if (typeof node.props?.ref === 'function') node.props.ref(node)
      else if (node.props?.ref) node.props.ref.current = node
      node.querySelector = () => null
      node.querySelectorAll = () => []
      if (node.type === 'input' && node.props?.type === 'file') node.click = () => clicks.push('file-picker')
    } })
    let nodes = card.render()
    assert.equal(nodes.some(node => node.type === 'aside'), false)
    assert.equal(nodes.filter(node => node.props?.id === 'decisionSummary').length, 0,
      'the default composer does not mount a decision summary')
    assert.ok(nodes.some(node => node.type === 'textarea' && node.props.placeholder === '想做什么，直接跟我说…'))
    assert.ok(nodes.some(node => node.props?.['aria-label'] === '发送给超级智能体'))
    const attach = nodes.find(node => node.type === 'button' && node.props?.['aria-label'] === '添加文件')
    assert.ok(attach, 'the plus button is the direct file attachment action')
    assert.equal(attach.props.className, 'dsa-add')
    assert.equal(attach.props['aria-expanded'], undefined, 'attachment does not toggle a menu')
    attach.props.onClick()
    assert.deepEqual(clicks, ['file-picker'], 'one click opens the native file picker directly')
    assert.ok(nodes.some(node => node.props?.['aria-label'] === '语音输入'))
    assertRemovedMenuControls(nodes)

    nodes.find(node => node.props?.['aria-label'] === '展开右侧栏').props.onClick()
    nodes = card.render()
    const head = nodes.find(node => node.props?.className === 'dsa-side-head')
    assert.equal(textOf([...walkTree(head)].find(node => node.type === 'h2')), '超级智能体的工作台')
    assert.deepEqual([...walkTree(head)].filter(node => node.props?.['data-rail-search'] === 'true')
      .map(node => [node.props['aria-label'], node.props.title]), [['搜索任务与交付', '搜索任务与交付']])
    assertRemovedMenuControls(nodes)
    nodes = await openSearch(card)
    assertRemovedMenuControls(nodes)
  } finally {
    if (originalDocument === undefined) delete globalThis.document
    else globalThis.document = originalDocument
  }
})

test('today summary remains deterministic and the merged task view makes no model request', async () => {
  const { exports } = await materialize()
  const now = new Date(2026, 10, 25, 12)
  const iso = (year, month, day) => new Date(year, month, day, 9).toISOString()
  const model = {
    sessionId: 'chat-a',
    workbench: {
      goals: [
        { id: 'new', status: 'running', createdAt: iso(2026, 10, 25), phases: [] },
        { id: 'done', status: 'completed', createdAt: iso(2026, 10, 24), finishedAt: iso(2026, 10, 25), phases: [] },
        { id: 'failed', status: 'failed', createdAt: iso(2026, 10, 25), finishedAt: iso(2026, 10, 25), phases: [] },
        { id: 'decision', status: 'needs-decision', createdAt: iso(2026, 10, 25), phases: [] },
      ],
      runs: [{ id: 'run-old', goalId: 'done', status: 'completed', createdAt: iso(2026, 10, 20),
        finishedAt: iso(2026, 10, 25), artifacts: [{ name: '报告.md', href: 'report.md' }] }],
      inbox: [],
    },
  }
  assert.deepEqual(exports.todaySummary(model, now), {
    added: 3, active: 1, completed: 1, failed: 1, decisions: 1, artifacts: 1,
  })
  const originalFetch = globalThis.fetch
  let calls = 0
  globalThis.fetch = async () => { calls += 1; throw new Error('task view must not fetch a model') }
  try {
    const card = await panelHarness({ workbench: model.workbench })
    let nodes = card.render()
    assert.equal(nodes.some(node => node.props?.['aria-label'] === '任务列表'), false,
      'the raw merged task view is not mounted by default')
    nodes = await openSearch(card)
    assert.ok(nodes.some(node => node.props?.['aria-label'] === '任务列表'))
    assert.equal(nodes.some(node => node.props?.['aria-label'] === '概览'), false)
    assert.equal(nodes.some(node => node.props?.role === 'tab' && node.children.includes('概览')), false)
    assert.equal(calls, 0)
  } finally {
    if (originalFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = originalFetch
  }
})

test('the merged task view has no overview launcher or duplicate action', async () => {
  const card = await panelHarness()
  let nodes = card.render()
  nodes = await openSearch(card)
  assert.ok(nodes.some(node => node.props?.['aria-label'] === '任务列表'))
  assert.equal(nodes.some(node => node.props?.['aria-label'] === '概览'), false)
  assert.equal(nodes.some(node => node.props?.role === 'tab' && node.children.includes('概览')), false)
  assert.equal(buttonIn(nodes, '发起任务'), undefined)
})

test('task titles summarize long prompts instead of copying instructions', async () => {
  const { exports } = await materialize()
  const prompt = '这是一个 Worker 工具链继承验收。请只在 D:/Codex/dsh-superagent/release-closeout/worker-inheritance-smoke 操作：1. 实际调用文件工具读取 input.txt；2. 不得修改其它文件。'
  assert.equal(exports.summarizeRunTitle(prompt), 'Worker 工具链继承验收')
  assert.equal(exports.summarizeRunTitle('处理学习作业、修改塔防镜头并构建 EXE、检查 trpc PR'), '处理学习作业、修改塔防镜头并构建 EXE、检查 trpc PR')
  assert.equal(exports.summarizeRunTitle('这是一个很长的任务名称，需要保留主题但去掉后续说明和操作步骤').length <= 33, true)
})

test('task rows hide English workspace slugs but keep friendly Chinese labels', async () => {
  const goal = { id: 'goal-slug', goal: '工具链验收', status: 'partial', ownerSessionId: 'chat-a', phases: [] }
  const card = await panelHarness({ selectedGoalId: goal.id, workbench: {
    goals: [goal], runs: [], inbox: [], sessionProjects: { 'chat-a': { name: 'worker-inheritance-smoke', cwd: '/work/smoke' } },
  } }, { defaultRailOpen: true })
  const row = (await openSearch(card)).find(node => node.props?.className === 'dsa-rowitem dsa-task-row')
  assert.ok(row)
  assert.equal(textOf(row).includes('worker-inheritance-smoke'), false)
})

test('task detail merges phases, concise reasons, and inline artifacts', async () => {
  const at = minutes => new Date(Date.now() - minutes * 60_000).toISOString()
  const goal = {
    id: 'goal-1', goal: '处理学习作业、修改塔防镜头并构建 EXE、检查 trpc PR',
    status: 'partial', createdAt: at(60), phases: [
      { id: 'p1', title: '完成学习通新作业', status: 'skipped', outcome: 'not started because w1 was blocked by a missing capability; not started because w1 was blocked by a missing capability' },
      { id: 'p2', title: '核查 trpc/trpc 的 PR 待办', status: 'completed', runId: 'run-1' },
      { id: 'p3', title: '改造塔防镜头并交付 Windows 试玩版', status: 'skipped', outcome: 'token budget exceeded (2062501/2000000 tokens)' },
    ],
  }
  const run = { id: 'run-1', goal: '核查 trpc/trpc 的 PR 待办', status: 'completed', parentSessionId: 'chat-a',
    artifacts: [{ name: 'Phase objective: 从现有 GitHub 会话或报告生成验收结论', href: 'report.md' }] }
  const card = await panelHarness({ selectedGoalId: goal.id, workbench: { goals: [goal], runs: [run], inbox: [] } },
    { defaultRailOpen: true })
  let nodes = await openSearch(card)
  await card.dispatch({ type: 'focusGoal', goalId: goal.id })
  nodes = card.render()
  const detail = nodes.find(node => node.props?.className === 'dsa-task-stages')
  assert.ok(detail)
  const preview = [...walkTree(detail)]
  const text = textOf(detail)
  assert.equal(preview.filter(node => node.props?.className === 'dsa-phase-row').length, 3)
  assert.equal(nodes.filter(node => String(node.props?.className ?? '').includes('dsa-task-row')).length, 1,
    'a phase run does not compete with its parent goal')
  assert.ok(text.includes('缺少所需能力'))
  assert.ok(text.includes('Token 预算已用尽'))
  assert.equal(text.includes('not started because'), false)
  assert.equal(text.includes('2062501/2000000'), false)
  assert.equal(text.includes('w1'), false)
  assert.ok(text.includes('查看产物'))
  assert.equal(text.includes('补充阶段要求'), false)
})

test('goal detail resolves the owning session workspace instead of the active workspace', async () => {
  const goal = { id: 'goal-b', title: '工作区 B 目标', goal: '工作区 B 目标', status: 'running', ownerSessionId: 'chat-b', phases: [] }
  const card = await panelHarness({
    project: { cwd: '/work/a', name: '工作区 A' },
    contextFacts: [
      { id: 'fact-a', taskId: goal.id, project: '/work/a', kind: 'alias', value: 'A 别名' },
      { id: 'fact-b', taskId: goal.id, project: '/work/b', kind: 'alias', value: 'B 别名' },
    ],
    workbench: { goals: [goal], runs: [], inbox: [], sessionProjects: {
      'chat-b': { cwd: '/work/b', name: '工作区 B' },
    } },
  })
  let nodes = await openSearch(card)
  const row = nodes.find(node => node.props?.className === 'dsa-rowitem dsa-task-row' && node.props.title === goal.title)
  assert.ok(row)
  await row.props.onClick()
  nodes = card.render()
  assert.match(textOf(nodes), /B 别名/u)
  assert.doesNotMatch(textOf(nodes), /A 别名/u)
})

test('run detail keeps internal ids and token counts out of primary copy', async () => {
  const run = { id: 'run-1', goal: '清理运行摘要', status: 'completed', parentSessionId: 'chat-a',
    output: 'w1 completed the work with 4000 tokens and produced a report\n下一步 p1 需要 2000 tokens 复核结果' }
  const card = await panelHarness({ detail: run, workbench: { runs: [run], goals: [], inbox: [] } })
  const nodes = card.render()
  const detail = nodes.find(node => node.props?.className === 'dsa-workbench-scroll dsa-run-detail')
  assert.ok(detail)
  const preview = [...walkTree(detail)]
  const summary = preview.find(node => node.props?.className === 'dsa-run-section dsa-run-summary')
  const actions = preview.find(node => node.props?.className === 'dsa-run-action-list')
  assert.ok(summary)
  assert.ok(actions)
  assert.equal(/w1|p1|4000|2000/.test(textOf(summary)), false)
  assert.equal(/w1|p1|4000|2000/.test(textOf(actions)), false)
})

test('long-goal phase runs do not duplicate the goal task card', async () => {
  const { exports } = await materialize()
  const goal = { id: 'goal-1', goal: '发布插件', status: 'running' }
  const tasks = exports.workbenchTasks({ workbench: {
    goals: [goal],
    runs: [
      { id: 'phase-1', goalId: null, origin: { kind: 'long-goal', goalId: 'goal-1' }, goal: '发布插件' },
      { id: 'phase-2', goalId: null, origin: { kind: 'long-goal', goalId: 'goal-1' }, goal: '发布插件' },
      { id: 'standalone', goalId: null, origin: { kind: 'scheduled' }, goal: '每日检查' },
    ],
  } })
  assert.deepEqual(tasks.map(task => task.id), ['goal-1', 'standalone'])
})

/** Mount the panel and open one task card with an empty 工作上下文. */
async function taskCardHarness(goalPatch = {}, modelPatch = {}, benchPatch = {}) {
  const cache = hookCache()
  const { exports } = await materialize(null, cache.hooks)
  let panel
  exports.apply({
    slots: {
      inject: (name, callback) => callback(),
      register: (props, component) => { if (props.name === 'main') panel = component },
    },
  })
  const panelTree = panel()
  const shell = panelTree.type({ ...panelTree.props, children: panelTree.children })
  const actions = []
  const goal = {
    id: 'goal-empty', goal: '空任务', title: '空任务', ownerSessionId: 'chat-a',
    status: 'completed', decisions: [], phases: [], ...goalPatch,
  }
  const model = {
    ...shell.props.model, phase: 'ready', sessionId: 'chat-a', selectedGoalId: goal.id, inboxOpen: true,
    messages: [{ id: 'harness-placeholder', role: 'assistant', text: '', at: 0 }],
    workbench: { sessionId: 'chat-a', runs: [], goals: [goal], ...benchPatch },
    ...modelPatch,
  }
  const render = extra => {
    cache.begin()
    const seat = { ...shell, props: { ...shell.props, model: { ...model, ...extra }, dispatch: action => actions.push(action) } }
    const nodes = [...walkTree(seat)]
    cache.end()
    return nodes
  }
  const openRail = async () => {
    let nodes = render()
    if (nodes.some(node => node.props?.className === 'dsa-task-list')) return nodes
    if (!nodes.some(node => node.props?.id === 'dsa-workbench')) {
      nodes.find(node => node.props?.['aria-label'] === '展开右侧栏').props.onClick()
      nodes = render()
    }
    const search = nodes.find(node => node.type === 'button' && node.props?.['data-rail-search'] === 'true')
    assert.ok(search, `the Rail head offers direct search: ${textOf(nodes).slice(-500)}`)
    search.props.onClick()
    nodes = render()
    actions.length = 0
    assertRemovedMenuControls(nodes)
    return nodes
  }
  const button = (nodes, label) => nodes.find(node => node.type === 'button' && (node.children ?? []).includes(label))
  const composer = nodes => nodes.find(node => node.type === 'textarea')
  const hint = (nodes, name) => nodes.find(node => String(node.props?.className ?? '').includes(name))?.children?.[0]
  const openVoice = async () => {
    let nodes = render()
    const voice = nodes.find(node => node.type === 'button' && node.props?.['aria-label'] === '语音输入')
    assert.ok(voice, 'voice remains a direct composer control')
    voice.props.onClick({ detail: 0 })
    await flushFocus()
    await settle()
    return render()
  }
  return { render, openRail, openVoice, actions, goal, model, button, composer, hint }
}

test('a phase decision shows one conclusion and hides raw failure detail by default', async () => {
  const decision = {
    id: 'd1', kind: 'phase-exhausted', phaseId: 'p3',
    question: '阶段 p3「实现结算后再来一局」失败：已用尽 2 次尝试。下游阶段 p4 依赖它。可以换一种做法重试、跳过该阶段，或停止整个目标。',
    summary: '阶段 p3「实现结算后再来一局」自动重试已结束，仍未通过验收。',
    impact: '下游阶段 p4 正在等待；已经完成的部分会保留。',
    reason: '已用尽 2 次尝试',
    detail: '# Goal not reached — stopped: no progress: the same acceptance condition failed again',
    options: ['retry', 'skip', 'stop'], source: { runId: 'run-1', failed: ['a1'] },
  }
  const card = await taskCardHarness({}, {}, {
    inbox: [{ id: 'goal:goal-empty:d1', kind: 'decision', title: '阶段失败', goalId: 'goal-empty',
      sessionId: 'chat-a', project: null, read: false, item: decision }],
  })
  let nodes = await card.openRail()
  nodes = card.render({ more: { ...card.model.more, panel: 'inbox', loading: false } })
  const attention = nodes.find(node => node.props?.className === 'dsa-attention-card')
  assert.ok(attention, 'the decision card is present in the inbox')
  const inner = [...walkTree(attention)]
  assert.ok(inner.some(node => (node.children ?? []).includes('阶段「实现结算后再来一局」自动重试已结束，仍未通过验收。')))
  assert.ok(inner.some(node => (node.children ?? []).includes('下游阶段正在等待；已经完成的部分会保留。')))
  assert.equal(inner.some(node => node.type === 'input'), false, 'retry/skip/stop must not show a note field')
  const details = inner.find(node => node.type === 'details')
  assert.ok(details, 'technical detail is available on demand')
  assert.notEqual(details.props.open, true, 'technical detail starts collapsed')
  assert.ok(inner.some(node => node.type === 'button' && (node.children ?? []).includes('换做法重试')))
  card.button(inner, '换做法重试').props.onClick()
  assert.deepEqual(card.actions.at(-1), {
    type: 'goalAction', goalId: 'goal-empty', action: 'answer', owner: 'chat-a',
    body: { decisionId: 'd1', answer: 'retry', note: '' },
  })
})

test('a router upload inserts its path when the default project has no cwd', async () => {
  const originalFetch = globalThis.fetch
  const requests = []
  globalThis.fetch = async (route, options) => {
    requests.push({ route, options })
    return jsonResponse({ path: '/work/.superagent/uploads/session/context.md' })
  }
  try {
    const card = await panelHarness({ project: { cwd: null, name: '默认工作区' } })
    await card.dispatch({ type: 'upload', file: { name: 'context.md', data: 'Y29udGV4dA==' }, project: undefined })
    assert.equal(requests.length, 1, JSON.stringify(requests))
    assert.equal(card.model().uploadInsert, '/work/.superagent/uploads/session/context.md', JSON.stringify(card.model()))
    assert.equal(card.model().uploading, false)
  } finally {
    if (originalFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = originalFetch
  }
})

test('the embedded composer uploads pasted images and dropped files in order', async () => {
  const originalReader = globalThis.FileReader
  globalThis.FileReader = class {
    readAsDataURL(file) {
      this.result = `data:${file.type || 'application/octet-stream'};base64,${file.data || 'ZGF0YQ=='}`
      this.onload?.()
    }
  }
  try {
    const card = await taskCardHarness()
    const nodes = card.render()
    const composer = nodes.find(node => node.props?.className === 'dsa-composer')
    const input = nodes.find(node => node.type === 'textarea')
    assert.ok(composer?.props.onDrop, 'the composer accepts file drops')
    assert.ok(input?.props.onPaste, 'the textarea accepts clipboard files')
    let prevented = false
    input.props.onPaste({
      clipboardData: { files: [{ name: '', type: 'image/png', data: 'aW1hZ2U=' }] },
      preventDefault: () => { prevented = true },
    })
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(prevented, true)
    assert.match(card.actions[0].file.name, /^pasted-image-\d+-\d+\.png$/)
    assert.equal(card.actions[0].file.data, 'aW1hZ2U=')

    input.props.onPaste({
      clipboardData: { files: [], items: [{ kind: 'file', getAsFile: () => ({ name: '', type: 'image/jpeg', data: 'anBlZw==' }) }] },
      preventDefault() {},
    })
    await new Promise(resolve => setImmediate(resolve))
    assert.match(card.actions[1].file.name, /^pasted-image-\d+-\d+\.jpg$/)
    assert.equal(card.actions[1].file.data, 'anBlZw==')

    composer.props.onDrop({
      dataTransfer: { files: [
        { name: 'notes.txt', type: 'text/plain', data: 'bm90ZXM=' },
        { name: 'data.json', type: 'application/json', data: 'anNvbg==' },
      ], types: ['Files'] },
      preventDefault() {}, stopPropagation() {},
    })
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(card.actions.slice(2).map(action => action.file.name), ['notes.txt', 'data.json'])
    assert.deepEqual(card.actions.slice(2).map(action => action.file.data), ['bm90ZXM=', 'anNvbg=='])
  } finally {
    if (originalReader === undefined) delete globalThis.FileReader
    else globalThis.FileReader = originalReader
  }
})

test('a pending send stays editable and can stop waiting without losing the draft', async () => {
  const originalFetch = globalThis.fetch
  let signal
  globalThis.fetch = (route, options = {}) => {
    signal = options.signal
    return new Promise((resolve, reject) => {
      signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
    })
  }
  try {
    const card = await panelHarness()
    let nodes = card.render()
    nodes.find(node => node.type === 'textarea').props.onInput({ target: { value: '保留这段草稿' } })
    nodes = card.render()
    const pending = nodes.find(node => node.props?.['aria-label'] === '发送给超级智能体').props.onClick()
    await new Promise(resolve => setImmediate(resolve))
    nodes = card.render()
    assert.equal(nodes.find(node => node.type === 'textarea').props.disabled, false)
    const stop = nodes.find(node => node.props?.['aria-label'] === '停止等待发送结果')
    assert.ok(stop)
    await stop.props.onClick()
    await pending
    assert.equal(signal.aborted, true)
    nodes = card.render()
    assert.equal(nodes.find(node => node.type === 'textarea').props.value, '保留这段草稿')
    assert.equal(card.model().sending, false)
    assert.match(card.model().toast.text, /已停止等待发送结果/)
  } finally {
    if (originalFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = originalFetch
  }
})

test('queued composer uploads keep their enqueue-time workspace and disabled state', async () => {
  const originalReader = globalThis.FileReader
  globalThis.FileReader = class {
    readAsDataURL(file) {
      this.result = `data:${file.type || 'application/octet-stream'};base64,${file.data || 'ZGF0YQ=='}`
      this.onload?.()
    }
  }
  const drop = (composer, name) => composer.props.onDrop({
    dataTransfer: { files: [{ name, type: 'text/plain', data: 'ZGF0YQ==' }], types: ['Files'] },
    preventDefault() {}, stopPropagation() {},
  })
  try {
    const card = await taskCardHarness()
    const first = card.render({ project: { cwd: '/work/a', name: 'A' } })
    drop(first.find(node => node.props?.className === 'dsa-composer'), 'a.txt')
    const second = card.render({ project: { cwd: '/work/b', name: 'B' } })
    drop(second.find(node => node.props?.className === 'dsa-composer'), 'b.txt')
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(card.actions.map(action => [action.file.name, action.project]), [
      ['a.txt', '/work/a'], ['b.txt', '/work/b'],
    ], 'switching workspaces must not redirect either queued batch')

    const blocked = await taskCardHarness({}, { project: { cwd: '/work/a' }, sending: true })
    drop(blocked.render().find(node => node.props?.className === 'dsa-composer'), 'blocked.txt')
    blocked.render({ project: { cwd: '/work/b' }, sending: false })
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(blocked.actions, [], 'a batch accepted while disabled must stay disabled')
  } finally {
    if (originalReader === undefined) delete globalThis.FileReader
    else globalThis.FileReader = originalReader
  }
})

test('the upload request keeps the workspace captured before a project switch', async () => {
  const originalReader = globalThis.FileReader
  const originalFetch = globalThis.fetch
  const requests = []
  globalThis.FileReader = class {
    readAsDataURL(file) {
      this.result = `data:${file.type || 'application/octet-stream'};base64,${file.data || 'ZGF0YQ=='}`
      this.onload?.()
    }
  }
  globalThis.fetch = async (route, options) => {
    requests.push({ route, body: JSON.parse(options.body) })
    return { ok: true, status: 200, json: async () => ({ ok: true, data: { path: '/work/a/upload.txt' } }) }
  }
  try {
    const card = await panelHarness({ project: { cwd: '/work/a', name: 'A' } }, { defaultRailOpen: false })
    const composer = card.render().find(node => node.props?.className === 'dsa-composer')
    assert.ok(composer)
    composer.props.onDrop({
      dataTransfer: { files: [{ name: 'upload.txt', type: 'text/plain', data: 'ZGF0YQ==' }], types: ['Files'] },
      preventDefault() {}, stopPropagation() {},
    })
    await card.dispatch({ type: 'selectProject', project: { cwd: '/work/b', name: 'B' } })
    card.render()
    await new Promise(resolve => setImmediate(resolve))

    assert.equal(requests.length, 1)
    assert.equal(requests[0].route, '/superagent/api/console/upload')
    assert.equal(requests[0].body.project, '/work/a', 'the request must not use the newly selected workspace')
    assert.equal(card.model().uploadInsert, '', 'an A upload must not be inserted into the B draft')
  } finally {
    if (originalReader === undefined) delete globalThis.FileReader
    else globalThis.FileReader = originalReader
    if (originalFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = originalFetch
  }
})

test('global artifacts keep console filters, descriptor ownership, visible errors, and clean inspector close', async () => {
  const originalFetch = globalThis.fetch
  const requests = []
  let failArtifacts = false
  const artifact = {
    id: 'artifact-1', runId: 'run-1', ownerSessionId: 'owner-1', project: { name: '工作区 A', cwd: '/work/a' },
    goal: '发布检查', runStatus: 'completed', name: '报告.md', kind: 'markdown', source: 'run',
    href: '/work/a/报告.md', path: '/work/a/报告.md', bytes: 2048, at: new Date().toISOString(),
  }
  globalThis.fetch = async route => {
    requests.push(route)
    if (route.startsWith('/superagent/api/console/artifacts?')) {
      return failArtifacts
        ? { ok: false, status: 503, json: async () => ({ message: '产物服务暂不可用' }) }
        : { ok: true, status: 200, json: async () => ({ ok: true, data: { artifacts: [artifact], nextCursor: null } }) }
    }
    if (route.includes('/runs/run-1?')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, data: {
        id: 'run-1', goal: '发布检查', status: 'completed', parentSessionId: 'owner-1', artifacts: [],
      } }) }
    }
    if (route.startsWith('/superagent/api/console/artifact?')) {
      return { ok: false, status: 500, text: async () => '读取失败', json: async () => ({ message: '读取失败' }) }
    }
    throw new Error(`unexpected route ${route}`)
  }
  try {
    const card = await panelHarness()
    let nodes = await openInspectorPanel(card, 'artifacts')
    assert.equal(new URL(requests[0], 'http://local').searchParams.get('limit'), '50')
    assert.match(requests[0], /[?&]q=&kind=&project=&from=&to=&limit=50$/)
    assert.equal(new URL(requests[0], 'http://local').searchParams.get('from'), '')
    assert.equal(new URL(requests[0], 'http://local').searchParams.get('to'), '')
    assert.equal(card.model().more.panel, 'artifacts')

    const artifactCard = nodes.find(node => node.props?.className === 'dsa-artifact-card')
    assert.ok(artifactCard, 'the API descriptor is a clickable card')
    assert.ok([...walkTree(artifactCard)].some(node => (node.children ?? []).includes('工作区 A')),
      'an object project descriptor renders its name, not the raw object')
    await artifactCard.props.onClick()
    nodes = card.render()
    const runUrl = new URL(requests.find(route => route.includes('/runs/run-1?')), 'http://local')
    assert.equal(runUrl.searchParams.get('owner'), 'owner-1')
    const previewUrl = new URL(requests.find(route => route.startsWith('/superagent/api/console/artifact?')), 'http://local')
    assert.equal(previewUrl.searchParams.get('path'), '/work/a/报告.md')
    assert.equal(previewUrl.searchParams.get('runId'), 'run-1')
    assert.equal(previewUrl.searchParams.get('owner'), 'owner-1')
    assert.match(card.model().previewError, /读取失败/)
    assert.equal(card.model().toast.kind, 'err', 'a failed preview is not silent')

    nodes.find(node => node.props?.className === 'dsa-root').props.onKeyDown(escapeEvent())
    nodes = card.render()
    assert.equal(card.model().preview, null)
    assert.equal(card.model().detail, null, 'closing the inspector clears the cached detail selection')
    assert.equal(nodes.some(node => node.props?.className === 'dsa-inspector-drawer'), false,
      'Escape closes the inspector without a menu layer')
    nodes = await openInspectorPanel(card, 'artifacts')
    assert.equal(card.model().more.panel, 'artifacts', 'the direct panel API remains available to tests')

    const searchArtifacts = nodes.find(node => node.props?.['aria-label'] === '搜索产物')
    assert.ok(searchArtifacts, `artifact search returns after detail: ${textOf(nodes).slice(-800)}`)
    searchArtifacts.props.onChange({ target: { value: '发布' } })
    nodes = card.render()
    nodes.find(node => node.type === 'form' && node.props?.className === 'dsa-answer-row').props.onSubmit({ preventDefault() {} })
    await new Promise(resolve => setImmediate(resolve))
    nodes = card.render()
    assert.equal(new URL(requests.at(-1), 'http://local').searchParams.get('q'), '发布')
    await nodes.find(node => node.props?.['aria-label'] === '产物类型').props.onChange({ target: { value: 'markdown' } })
    nodes = card.render()
    assert.equal(new URL(requests.at(-1), 'http://local').searchParams.get('kind'), 'markdown')
    await nodes.find(node => node.props?.['aria-label'] === '产物开始日期').props.onChange({ target: { value: '2026-11-01' } })
    await new Promise(resolve => setImmediate(resolve))
    nodes = card.render()
    assert.equal(new URL(requests.at(-1), 'http://local').searchParams.get('from'), '2026-11-01')
    await nodes.find(node => node.props?.['aria-label'] === '产物结束日期').props.onChange({ target: { value: '2026-11-25' } })
    await new Promise(resolve => setImmediate(resolve))
    nodes = card.render()
    assert.equal(new URL(requests.at(-1), 'http://local').searchParams.get('to'), '2026-11-25T23:59:59.999Z')
    await nodes.find(node => node.type === 'button' && (node.children ?? []).includes('列表')).props.onClick()
    nodes = card.render()
    assert.ok(nodes.some(node => node.props?.className === 'dsa-artifact-grid dsa-artifact-list'))

    failArtifacts = true
    await nodes.find(node => node.props?.['aria-label'] === '产物工作区').props.onChange({ target: { value: '/work/a' } })
    nodes = card.render()
    const filterUrl = new URL(requests.at(-1), 'http://local')
    assert.equal(filterUrl.searchParams.get('project'), '/work/a')
    assert.ok(nodes.some(node => node.props?.role === 'alert' && (node.children ?? []).includes('产物读取失败：产物服务暂不可用')))
    assert.equal(card.model().toast.kind, 'err')
    assert.equal(card.model().artifactsLoading, false)
  } finally {
    if (originalFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = originalFetch
  }
})

test('run history and automation are not separate Rail destinations', async () => {
  const card = await panelHarness()
  const nodes = await openSearch(card)
  assert.equal(nodes.some(node => node.props?.['aria-label'] === '运行记录'), false)
  assert.equal(nodes.some(node => node.props?.['aria-label'] === '自动化规则'), false)
  assertRemovedMenuControls(nodes)
})

test('an empty task offers 加别名 and 记决定, and 加别名 only prefills the composer', async () => {
  const card = await taskCardHarness()
  const nodes = await card.openRail()
  assert.ok(nodes.some(node => (node.children ?? []).includes('还没有别名或已确认的决定。')),
    'the empty context section still renders')
  const alias = card.button(nodes, '加别名')
  const decision = card.button(nodes, '记决定')
  assert.ok(alias && decision, 'both record entries sit in the expanded card')
  assert.equal(alias.props['aria-label'], '给「空任务」加别名')

  alias.props.onClick()
  assert.deepEqual(card.actions, [], 'a prefill never sends by itself')
  card.render()
  await flushFocus()
  const after = card.render()
  assert.equal(card.composer(after).props.value, '/别名 goal-empty | ')
  assert.equal(card.composer(after).props['aria-label'], '给超级智能体发消息',
    'the command goes through the plain message entry, not a task follow-up')
})

test('记决定 prefills the decision template for the opened task', async () => {
  const card = await taskCardHarness()
  const nodes = await card.openRail()
  card.button(nodes, '记决定').props.onClick()
  card.render()
  await flushFocus()
  assert.deepEqual(card.actions, [])
  assert.equal(card.composer(card.render()).props.value, '/决定 goal-empty | ')
})

test('an existing draft is kept intact when a record entry is used', async () => {
  const card = await taskCardHarness()
  let nodes = await card.openRail()
  card.composer(nodes).props.onInput({ target: { value: '已经写了一半' } })
  nodes = card.render()
  assert.equal(card.composer(nodes).props.value, '已经写了一半')

  card.button(nodes, '加别名').props.onClick()
  card.render()
  await flushFocus()
  nodes = card.render()
  assert.equal(card.composer(nodes).props.value, '已经写了一半', 'the draft is not replaced')
  assert.match(card.hint(nodes, 'dsa-composer-hint'), /已原样保留/)
  assert.deepEqual(card.actions, [])
})

test('a task follow-up context is kept and the record entry asks to leave it first', async () => {
  const card = await taskCardHarness({}, {
    reply: { id: 'goal-empty', taskId: 'goal-empty', text: '补充给 空任务' },
  })
  let nodes = await card.openRail()
  assert.equal(card.composer(nodes).props['aria-label'], '任务补充要求')
  card.button(nodes, '记决定').props.onClick()
  card.render()
  await flushFocus()
  nodes = card.render()
  assert.equal(card.composer(nodes).props.value, '', 'the follow-up mode keeps its empty draft')
  assert.match(card.hint(nodes, 'dsa-composer-hint'), /取消追加/)
  assert.deepEqual(card.actions, [])
})

test('a task outside the selected workspace is not written blind: the card asks to switch first', async () => {
  const card = await taskCardHarness({}, {
    project: { cwd: '/work/one', name: '工作区一' },
  }, {
    sessionProjects: { 'chat-a': { cwd: '/work/two', name: '工作区二' } },
  })
  const nodes = await card.openRail()
  card.button(nodes, '加别名').props.onClick()
  const after = card.render()
  assert.equal(card.composer(after).props.value, '')
  assert.match(card.hint(after, 'dsa-record-hint'), /其他工作区/)
  assert.match(card.hint(after, 'dsa-record-hint'), /无法记录/)
  assert.deepEqual(card.actions, [])
})

test('a default workspace task requires switching back before recording from a named workspace', async () => {
  const card = await taskCardHarness({}, { project: { cwd: '/work/one', name: '工作区一' } })
  card.button(await card.openRail(), '记决定').props.onClick()
  const after = card.render()
  assert.equal(card.composer(after).props.value, '')
  assert.match(card.hint(after, 'dsa-record-hint'), /其他工作区/)
  assert.match(card.hint(after, 'dsa-record-hint'), /无法记录/)
})

test('the task card separates current decisions from sources and evidence, and labels a receipt', async () => {  const at = Date.now()
  const card = await taskCardHarness({}, {
    contextFacts: [
      { id: 'f-alias', taskId: 'goal-empty', kind: 'alias', value: '发版', confirmedAt: at, origin: 'user' },
      { id: 'f-decision', taskId: 'goal-empty', kind: 'decision', subject: '兼容性', value: '先查旧版',
        confirmedAt: at, phaseId: null, origin: 'user', source: 'user-message' },
      { id: 'f-source', taskId: 'goal-empty', kind: 'source', subject: 'issues.opened', value: 'Issue #7',
        source: 'github', origin: 'external', validFrom: at },
      { id: 'f-evidence', taskId: 'goal-empty', kind: 'evidence', subject: '交付结论', value: '已完成',
        source: 'run', origin: 'run', observedAt: at },
    ],
    messages: [{ id: 'receipt-1', role: 'assistant', text: '已把补充要求写入执行记录。', receipt: 'delivered', at }],
  })
  const nodes = await card.openRail()
  const textOf = node => (node.children ?? []).filter(child => typeof child === 'string').join('')
  assert.ok(nodes.some(node => textOf(node).includes('别名 · 发版')))
  assert.ok(nodes.some(node => textOf(node).includes('兼容性 · 先查旧版')))
  assert.ok(nodes.some(node => textOf(node).includes('来源 · issues.opened')), 'an external source is shown as data')
  assert.ok(nodes.some(node => textOf(node).includes('证据 · 已完成')), 'run evidence is shown next to decisions')
  assert.equal(nodes.some(node => (node.children ?? []).includes('已送达')), false, 'assistant messages never show a user delivery receipt')
})

test('the task card binds and unbinds a source without calling the API by hand', async () => {
  const card = await taskCardHarness({ phases: [{ id: 'p1', title: '准备发布说明', status: 'running' }] }, {
    project: { cwd: '/work/one', name: '工作区一' },
    sourceBindings: [{
      id: 'binding-1', source: 'github', objectId: 'github:1:issue:7',
      project: '/work/one', taskId: 'goal-empty', phaseId: 'p1', autoStart: false,
    }],
    sourceState: {
      instances: { feishu: { enabled: true, instanceId: 'fs' } },
      recent: [{ source: 'feishu', instanceId: 'fs', objectId: 'feishu:t1:message:om_1',
        status: 'unbound', data: { subject: { text: '发布检查清单' } } }],
      deliveries: { 'binding-1': [{ key: 'e1', status: 'failed', at: Date.now(), reason: 'Router 无法接收' }] },
    },
  }, { sessionProjects: { 'chat-a': { cwd: '/work/one', name: '工作区一' } } })
  const nodes = await card.openRail()
  assert.ok(nodes.some(node => (node.children ?? []).join('').includes('github:1:issue:7')),
    'an existing binding is visible on the task card')
  assert.ok(nodes.some(node => (node.children ?? []).includes('Router 无法接收')))
  card.button(nodes, '撤销').props.onClick()
  assert.deepEqual(card.actions.at(-1), { type: 'sourceUnbind', id: 'binding-1' })

  card.button(nodes, '绑定来源').props.onClick()
  const form = card.render()
  const object = form.find(node => node.props?.['aria-label'] === '选择收到的来源')
  assert.ok(object, 'the card offers observed objects')
  assert.ok(form.some(node => node.type === 'option' && (node.children ?? []).includes('发布检查清单')))
  object.props.onChange({ target: { value: 'feishu:t1:message:om_1' } })
  const phase = card.render().find(node => node.props?.['aria-label'] === '归到哪个阶段')
  phase.props.onChange({ target: { value: 'p1' } })
  const bind = card.button(card.render(), '绑定')
  await bind.props.onClick()
  const action = card.actions.at(-1)
  assert.equal(action.type, 'sourceBind')
  assert.equal(action.objectId, 'feishu:t1:message:om_1')
  assert.equal(action.taskId, 'goal-empty')
  assert.equal(action.phaseId, 'p1')
  assert.equal(action.project, '/work/one')
})

test('a phase receipt click opens that phase run, and an expired run falls back to the task', async () => {
  const { exports } = await materialize()
  const runs = []
  const tasks = []
  const notes = []
  const openRun = async runId => {
    if (runId === 'run-gone') return false
    runs.push(runId)
    return true
  }
  const openTask = async taskId => { tasks.push(taskId) }
  const notify = text => notes.push(text)

  const first = await exports.openReceiptTarget({
    message: { taskId: 'g1', phaseId: 'p1', runId: 'run-1' }, openRun, openTask, notify,
  })
  const second = await exports.openReceiptTarget({
    message: { taskId: 'g1', phaseId: 'p2', runId: 'run-2' }, openRun, openTask, notify,
  })
  assert.deepEqual(runs, ['run-1', 'run-2'], 'each receipt opens its own phase run')
  assert.deepEqual(tasks, [])
  assert.equal(first.opened, 'phase')
  assert.equal(second.phaseId, 'p2')

  const whole = await exports.openReceiptTarget({
    message: { taskId: 'g1' }, openRun, openTask, notify,
  })
  assert.equal(whole.opened, 'task')
  assert.deepEqual(tasks, ['g1'], 'a whole-task receipt opens the task page')

  const expired = await exports.openReceiptTarget({
    message: { taskId: 'g1', phaseId: 'p1', runId: 'run-gone' }, openRun, openTask, notify,
  })
  assert.equal(expired.opened, 'task')
  assert.equal(expired.fellBack, true)
  assert.deepEqual(tasks, ['g1', 'g1'], 'an expired phase still lands on its task')
  assert.match(notes.join(' '), /阶段执行记录已失效/)
})

test('composer padding stays inside the responsive grid column', async () => {
  const { exports } = await materialize()
  const style = { id: 'dsh-superagent-native-style', textContent: '' }
  const originalDocument = globalThis.document
  globalThis.document = {
    getElementById: requested => (requested === style.id ? style : null),
    head: { appendChild: () => {} },
    createElement: () => ({}),
  }
  try {
    exports.apply({ slots: { inject() {} } })
    const css = style.textContent
    const tablet = [...css.matchAll(/@container dsa-shell \(max-width:960px\)\{([\s\S]*?)\n\}/g)].at(-1)?.[1]
    const mobile = [...css.matchAll(/@container dsa-shell \(max-width:560px\)\{([\s\S]*?)\n\}/g)].at(-1)?.[1]
    const mobileLayout = [...css.matchAll(/@container dsa-shell \(max-width:560px\)\{([\s\S]*?)\n\}/g)]
      .map(match => match[1]).find(block => block.includes('.dsa-main{display:flex;grid-column:1;grid-row:1}'))
    assert.match(css, /\.dsa-compose-area\{[^}]*box-sizing:border-box/u,
      'responsive padding must be included in the compose row width')
    assert.match(css, /\.dsa-main \.dsa-composer\{[^}]*width:min\(100%,var\(--dsh-composer-card-max-width,902px\)\)[^}]*margin:0 auto/u)
    assert.match(css, /\.dsa-card\{[^}]*width:100%[^}]*max-width:none/u)
    assert.match(css, /\.dsa-body\[data-rail=open\]\{grid-template-columns:minmax\(0,1fr\) 420px\}/u)
    assert.match(tablet, /\.dsa-body,\.dsa-body\[data-rail=closed\]\{[^}]*grid-template-columns:minmax\(0,1fr\)/u)
    assert.match(tablet, /\.dsa-body\[data-rail=open\]\{[^}]*grid-template-columns:minmax\(0,1fr\) 240px/u,
      '700px expanded rightbar keeps main chat in its own column')
    assert.match(tablet, /\.dsa-body\[data-rail=open\] \.dsa-workbench\{grid-column:2\}/u,
      'expanded tablet workbench occupies the second column, separate from main chat')
    assert.match(tablet, /\.dsa-compose-area\{[^}]*padding:8px 16px 14px/u)
    assert.match(mobile, /\.dsa-body,\.dsa-body\[data-rail=closed\]\{[^}]*grid-template-columns:minmax\(0,1fr\)/u)
    assert.match(mobileLayout, /\.dsa-main\{display:flex;grid-column:1;grid-row:1\}/u,
      '375px main chat remains one flex region above the independent rightbar row')
    assert.match(mobileLayout, /\.dsa-body\[data-rail=open\] \.dsa-workbench\{grid-column:1;grid-row:2;width:100%/u,
      '375px expanded rightbar returns to the first column instead of covering main chat')
    assert.match(mobile, /\.dsa-main \.dsa-compose-area\{[^}]*padding:6px 0 22px/u)
    assert.match(mobile, /\.dsa-main \.dsa-composer\{left:0;width:100%\}/u)
    assert.match(mobile, /\.dsa-main \.dsa-chat-home,\.dsa-main \.dsa-send-recovery\{left:0;width:min\(902px,calc\(100% - 24px\)\)\}/u)

    for (const [viewport, mainWidth] of [[375, 375], [700, 460], [1280, 836]]) {
      const composerWidth = Math.min(mainWidth, 902)
      assert.ok(composerWidth > 100 && composerWidth <= mainWidth,
        `${viewport}px composer must remain complete inside the main column`)
    }
  } finally {
    if (originalDocument === undefined) delete globalThis.document
    else globalThis.document = originalDocument
  }
})

test('todo and phase-receipt controls stay inside a narrow, 200%-zoomed panel', async () => {
  const { exports } = await materialize()
  const style = { id: 'dsh-superagent-native-style', textContent: '' }
  const originalDocument = globalThis.document
  globalThis.document = {
    getElementById: requested => (requested === style.id ? style : null),
    head: { appendChild: () => {} },
    createElement: () => ({}),
  }
  try {
    const ctx = { slots: { inject() {} } }
    exports.apply(ctx)
    const css = style.textContent

    // A 320px sidebar at 200% zoom still has 160 layout pixels. Everything that
    // carries a todo or a receipt must shrink to its container and wrap, never
    // spill out or be hidden.
    assert.match(css, /\.dsa-task-receipt[^}]*width:min\(100%,460px\)/u,
      'the task receipt must be capped by its container')
    assert.match(css, /\.dsa-task-receipt[^}]*min-width:0/u)
    assert.match(css, /\.dsa-receipt-copy\{[^}]*min-width:0/u)
    assert.match(css, /\.dsa-receipt-heading strong\{[^}]*overflow-wrap:anywhere/u)
    assert.match(css, /\.dsa-answer-row\{[^}]*flex-wrap:wrap/u,
      'todo buttons and the answer field must wrap instead of overflowing')
    assert.match(css, /\.dsa-answer-row > button\{[^}]*max-width:100%[^}]*min-width:0/u)
    assert.match(css, /\.dsa-answer-input\{[^}]*box-sizing:border-box/u)
    assert.doesNotMatch(css, /\.dsa-task-receipt[^}]*display:none/u,
      'a narrow panel must not hide the receipt')
    assert.doesNotMatch(css, /\.dsa-answer-row > button[^}]*display:none/u,
      'a narrow panel must not hide a todo action')
    assert.match(css, /\.dsa-workbench\{[^}]*box-sizing:border-box/u, 'the drawer border stays inside its viewport width')
    assert.match(css, /@container dsa-shell \(max-width:1180px\)\{[\s\S]*?\.dsa-body\[data-rail=open\]\{[^}]*grid-template-columns:minmax\(0,1fr\) minmax\(300px,34%\)/u,
      'restored desktop windows keep conversation and workbench in separate resident columns')
    assert.doesNotMatch(css, /@container dsa-shell \(max-width:1180px\)\{[\s\S]*?\.dsa-workbench\{grid-column:1\}/u,
      'the workbench must not overlap the conversation between 821px and 1180px')
    assert.match(css, /@container dsa-shell \(max-width:820px\)\{[^}]*\.dsa-body\[data-rail=open\][^}]*grid-template-columns:minmax\(0,1fr\)/u,
      'the resident rail becomes an overlay at the shell container breakpoint')
    assert.match(css, /@container dsa-shell \(max-width:820px\)\{[\s\S]*?\.dsa-workbench\{[^}]*grid-column:1[^}]*position:absolute/u,
      'the drawer returns to the single narrow grid column instead of collapsing into an implicit zero-width column')
    assert.match(css, /@container dsa-shell \(max-width:820px\)\{[\s\S]*?\.dsa-rail-scrim\{[^}]*display:block/u)
    assert.doesNotMatch(css, /@container dsa-rail \(min-width:360px\)\{\.dsa-artifact-grid\{[^}]*repeat\(2,/u,
      'artifact cards stay single-column in the narrow rail')
    assert.match(css, /@container dsa-shell \(max-width:480px\)\{[\s\S]*?\.dsa-workbench\{[^}]*width:min\(375px,100%\)/u,
      'the narrow drawer is capped at 375px')
    assert.doesNotMatch(css, /\.dsa-hero/u, 'the empty state has no duplicate brand block')
    assert.match(css, /@media \(prefers-reduced-motion:reduce\)/u, 'motion respects the OS preference')
  } finally {
    if (originalDocument === undefined) delete globalThis.document
    else globalThis.document = originalDocument
  }
})

const jsonResponse = (data, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => status >= 200 && status < 300 ? { ok: true, data } : { ok: false, error: { summary: data?.message ?? `HTTP ${status}` }, data },
})
const settle = () => new Promise(resolve => setImmediate(resolve))

async function openWorkbench(card) {
  let nodes = card.render()
  if (!nodes.some(node => node.type === 'aside' && node.props?.id === 'dsa-workbench')) {
    const trigger = nodes.find(node => node.type === 'button' && node.props?.['aria-label'] === '展开右侧栏')
    assert.ok(trigger, 'the main header offers the workbench toggle')
    trigger.props.onClick()
    await settle()
    nodes = card.render()
  }
  return nodes
}

const ADVANCED_PANEL_IDS = {
  '通知设置': 'notifications', '记忆中心': 'memory', '能力与连接': 'capabilities',
  '屏幕与控制': 'runtime', '费用': 'cost', '智能体设置': 'profiles', '设备': 'device',
}
async function openAdvancedPanel(card, label) {
  const panel = ADVANCED_PANEL_IDS[label]
  assert.ok(panel, `advanced panel id is declared for ${label}`)
  const nodes = await openInspectorPanel(card, panel)
  assert.equal(card.model().more.panel, panel)
  return nodes
}

async function openPlanForTest(card) {
  await openSearch(card)
  card.model().more = { ...card.model().more, panel: 'plan', loading: false, error: '', busy: {}, confirming: {},
    planDraft: { goal: '', constraints: '', tasks: '', allow: 'read, write', deny: 'shell.execute, network', isolation: 'workspace', budget: '' } }
  return card.render()
}

function field(nodes, label) {
  const direct = nodes.find(node => ['input', 'select', 'textarea'].includes(node.type) && node.props?.['aria-label'] === label)
  if (direct) return direct
  const owner = nodes.find(node => node.type === 'label' && (node.children ?? []).includes(label))
  assert.ok(owner, `the panel has a ${label} field`)
  return [...walkTree(owner)].find(node => ['input', 'select', 'textarea'].includes(node.type))
}

test('notification settings render brief and save dailyBrief/quietHours through PATCH', async () => {
  const originalFetch = globalThis.fetch
  const requests = []
  let preferences = {
    events: { added: 'inbox', completed: 'both', failed: 'both', decision: 'both', approval: 'both', artifact: 'inbox' },
    channels: ['inbox', 'push'], maxPushPerHour: 3,
    dailyBrief: { enabled: true, time: '09:00', timeZone: 'UTC', channels: ['inbox'] },
    quietHours: { enabled: false, start: '22:00', end: '08:00', timeZone: 'UTC', except: [] },
  }
  const center = () => ({
    inbox: [{ id: 'n1', event: 'completed', title: '发布完成', body: '报告已就绪', read: false, at: new Date().toISOString() }],
    brief: { date: '2026-11-26', text: 'Daily brief — 1 completed', nextAt: null },
    unreadCount: 1, preferences, revision: 'rev-2',
  })
  globalThis.fetch = async (route, options = {}) => {
    requests.push({ route, method: options.method ?? 'GET', body: options.body ? JSON.parse(options.body) : null })
    if (route.endsWith('/notifications/preferences') && options.method === 'PATCH') {
      preferences = {
        ...preferences,
        dailyBrief: { ...preferences.dailyBrief, ...options.body && JSON.parse(options.body).dailyBrief },
        quietHours: { ...preferences.quietHours, ...options.body && JSON.parse(options.body).quietHours },
      }
      return jsonResponse({ preferences, revision: 'rev-2' })
    }
    if (route.endsWith('/notifications/preferences')) return jsonResponse({ preferences, revision: 'rev-1' })
    if (route.endsWith('/notices/read')) return jsonResponse({ read: JSON.parse(options.body).ids.length, added: 1 })
    if (route.endsWith('/notifications')) return jsonResponse(center())
    throw new Error(`unexpected route ${route}`)
  }
  try {
    const card = await panelHarness()
    let nodes = await openAdvancedPanel(card, '通知设置')
    assert.equal(nodes.some(node => (node.children ?? []).includes('发布完成')), false, 'notification settings do not duplicate the inbox queue')
    assert.ok(nodes.some(node => (node.children ?? []).includes('Daily brief — 1 completed')))
    field(nodes, '完成').props.onChange({ target: { value: 'inbox' } })
    field(nodes, '启用每日简报').props.onChange({ target: { checked: false } })
    field(card.render(), '简报时间').props.onChange({ target: { value: '08:30' } })
    field(card.render(), '启用免打扰').props.onChange({ target: { checked: true } })
    field(card.render(), '免打扰开始').props.onChange({ target: { value: '23:00' } })
    field(card.render(), '免打扰结束').props.onChange({ target: { value: '07:30' } })
    nodes = card.render()
    const form = nodes.find(node => node.type === 'form' && String(node.props.className).includes('dsa-more-form'))
    await form.props.onSubmit({ preventDefault() {} })
    const saved = requests.find(request => request.method === 'PATCH')
    assert.equal(saved.route, '/superagent/api/console/notifications/preferences')
    assert.equal(saved.body.dailyBrief.enabled, false)
    assert.equal(saved.body.dailyBrief.time, '08:30')
    assert.equal(saved.body.quietHours.enabled, true)
    assert.equal(saved.body.quietHours.start, '23:00')
    assert.equal(saved.body.quietHours.end, '07:30')
    assert.equal(saved.body.events.completed, 'inbox')
    assert.equal(saved.body.maxPushPerHour, 3)
    assert.equal(card.model().more.notifications.revision, 'rev-2')
    assert.equal(card.model().more.error, '')
  } finally {
    if (originalFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = originalFetch
  }
})

test('memory search edits and forgets writable records while read-only and denied writes stay visible', async () => {
  const originalFetch = globalThis.fetch
  const requests = []
  let denyWrite = true
  let entries = [
    { id: 'editable', title: '简洁偏好', type: 'user-preference', body: 'concise', editable: true, forgettable: true, revision: 1 },
    { id: 'readonly', title: '项目规则', type: 'project-rule', body: 'rule', editable: false, forgettable: false, revision: 1 },
  ]
  globalThis.fetch = async (route, options = {}) => {
    requests.push({ route, method: options.method ?? 'GET', body: options.body ? JSON.parse(options.body) : null })
    if (route.startsWith('/superagent/api/console/memory?') && !options.method) {
      const query = new URL(route, 'http://local').searchParams.get('search')?.toLowerCase() ?? ''
      return jsonResponse({ enabled: true, entries: entries.filter(entry => `${entry.title} ${entry.body}`.toLowerCase().includes(query)) })
    }
    if (route.endsWith('/memory') && options.method === 'POST') {
      const body = JSON.parse(options.body)
      if (denyWrite) return jsonResponse({ message: 'memory.write forbidden' }, 403)
      if (body.action === 'update') {
        entries = entries.map(entry => entry.id === body.id ? { ...entry, ...body.patch, revision: entry.revision + 1 } : entry)
        return jsonResponse(entries.find(entry => entry.id === body.id))
      }
      entries = entries.filter(entry => entry.id !== body.id)
      return jsonResponse({ id: body.id, forgotten: true })
    }
    throw new Error(`unexpected route ${route}`)
  }
  try {
    const card = await panelHarness()
    let nodes = await openAdvancedPanel(card, '记忆中心')
    assert.equal(nodes.filter(node => node.type === 'button' && (node.children ?? []).includes('编辑')).length, 1,
      'read-only records do not offer edit')
    assert.equal(nodes.filter(node => node.type === 'button' && (node.children ?? []).includes('遗忘')).length, 1,
      'read-only records do not offer forget')
    nodes.find(node => node.type === 'button' && (node.children ?? []).includes('编辑')).props.onClick()
    nodes = card.render()
    const editor = nodes.find(node => node.type === 'textarea' && node.props?.['aria-label']?.startsWith('编辑记忆'))
    editor.props.onChange({ target: { value: 'changed' } })
    nodes = card.render()
    const editForm = nodes.find(node => node.type === 'form' && [...walkTree(node)].some(child => child.type === 'textarea'))
    assert.equal(await editForm.props.onSubmit({ preventDefault() {} }), false)
    nodes = card.render()
    assert.ok(nodes.some(node => node.props?.role === 'alert' && (node.children ?? []).includes('没有权限完成此操作')),
      'a denied memory write remains on screen without leaking the raw server error')
    assert.equal(card.model().more.busy['memory:editable'], undefined)

    denyWrite = false
    nodes = card.render()
    const retry = nodes.find(node => node.type === 'form' && [...walkTree(node)].some(child => child.type === 'textarea'))
    assert.equal(await retry.props.onSubmit({ preventDefault() {} }), true)
    const update = requests.find(request => request.method === 'POST')
    assert.deepEqual(update.body, { action: 'update', id: 'editable', expectedRevision: 1, patch: { body: 'changed' } })

    nodes = card.render()
    nodes.find(node => node.type === 'button' && (node.children ?? []).includes('遗忘')).props.onClick()
    nodes = card.render()
    await nodes.find(node => node.type === 'button' && (node.children ?? []).includes('确认遗忘')).props.onClick()
    const forget = requests.filter(request => request.method === 'POST').at(-1)
    assert.deepEqual(forget.body, { action: 'forget', id: 'editable', expectedRevision: 2 })

    nodes = card.render()
    const search = nodes.find(node => node.props?.['aria-label'] === '搜索记忆')
    search.props.onChange({ target: { value: 'rule' } })
    nodes = card.render()
    const searchForm = nodes.find(node => node.type === 'form' && ![...walkTree(node)].some(child => child.type === 'textarea'))
    await searchForm.props.onSubmit({ preventDefault() {} })
    assert.equal(new URL(requests.at(-1).route, 'http://local').searchParams.get('search'), 'rule')
  } finally {
    if (originalFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = originalFetch
  }
})

test('capability center lists skills/mcp/grants and sends probe/restart/setEnabled with settingsRevision', async () => {
  const originalFetch = globalThis.fetch
  const requests = []
  let revision = 7
  const snapshot = () => ({
    schemaVersion: 1, available: true, settingsRevision: revision,
    skills: { supported: true, items: [{ name: 'release-review', description: '检查发布', enabled: true, status: 'ready' },
      { name: 'local-review', description: '本地复核', enabled: true, status: 'imported', imported: true }] },
    mcp: { supported: true, servers: [{ name: 'docs', enabled: true, manageable: true, status: 'registered' }] },
    grants: { supported: true, items: [{ id: 'grant-1', provider: 'github', scopes: ['repo.read'], status: 'active' }] },
  })
  globalThis.fetch = async (route, options = {}) => {
    requests.push({ route, method: options.method ?? 'GET', body: options.body ? JSON.parse(options.body) : null })
    if (route.endsWith('/capabilities') && options.method === 'POST') {
      const body = JSON.parse(options.body)
      if (body.action === 'setEnabled') {
        assert.equal(body.expectedSettingsRevision, 7)
        revision = 8
        return jsonResponse({ ok: true, name: body.name, enabled: body.enabled, settingsRevision: revision })
      }
      if (body.action === 'loadSkill') return jsonResponse({ name: body.name, content: '# Local review', provider: 'dsh-superagent-imported' })
      if (body.action === 'setSkillEnabled') return jsonResponse({ ok: true, name: body.name, enabled: body.enabled })
      return jsonResponse({ ok: true, name: body.name, action: body.action, latencyMs: 12 })
    }
    if (route.endsWith('/capabilities')) return jsonResponse(snapshot())
    throw new Error(`unexpected route ${route}`)
  }
  try {
    const card = await panelHarness()
    let nodes = await openAdvancedPanel(card, '能力与连接')
    assert.ok(nodes.some(node => (node.children ?? []).includes('release-review')))
    assert.ok(nodes.some(node => (node.children ?? []).includes('docs')))
    assert.ok(nodes.some(node => (node.children ?? []).includes('repo.read')))
    await nodes.find(node => node.type === 'button' && (node.children ?? []).includes('探测')).props.onClick()
    nodes = card.render()
    await nodes.find(node => node.type === 'button' && (node.children ?? []).includes('重启')).props.onClick()
    nodes = card.render()
    await nodes.find(node => node.type === 'button' && (node.children ?? []).includes('停用')).props.onClick()
    const posts = requests.filter(request => request.method === 'POST')
    assert.deepEqual(posts.map(request => request.body.action), ['probe', 'restart', 'setEnabled'])
    assert.deepEqual(posts[0].body, { action: 'probe', name: 'docs' })
    assert.deepEqual(posts[1].body, { action: 'restart', name: 'docs' })
    assert.deepEqual(posts[2].body, { action: 'setEnabled', name: 'docs', enabled: false, expectedSettingsRevision: 7 })
    assert.equal(card.model().more.capabilities.settingsRevision, 8)
    nodes = card.render()
    await nodes.find(node => node.props?.['aria-label'] === 'MCP 名称').props.onChange({ target: { value: 'local-review' } })
    nodes = card.render()
    await nodes.find(node => node.props?.['aria-label'] === 'MCP 参数').props.onChange({ target: { value: 'server.js\n--read-only' } })
    nodes = card.render()
    await nodes.find(node => node.props?.['aria-label'] === 'MCP 环境变量引用').props.onChange({ target: { value: 'TOKEN=${MCP_TOKEN}' } })
    nodes = card.render()
    await nodes.find(node => node.type === 'button' && (node.children ?? []).includes('添加 MCP')).props.onClick()
    nodes = card.render()
    await nodes.find(node => node.type === 'button' && (node.children ?? []).includes('确认添加')).props.onClick()
    const add = requests.filter(request => request.method === 'POST').at(-1)
    assert.deepEqual(add.body, { action: 'add', name: 'local-review', expectedSettingsRevision: 8,
      server: { transport: 'stdio', enabled: true, command: 'node', args: ['server.js', '--read-only'], env: { TOKEN: '${MCP_TOKEN}' } } })
    nodes = card.render()
    await nodes.find(node => node.props?.['aria-label'] === 'MCP 环境变量引用').props.onChange({ target: { value: 'TOKEN=secret' } })
    nodes = card.render()
    assert.equal(nodes.find(node => node.type === 'button' && (node.children ?? []).includes('添加 MCP')).props.disabled, true)
    assert.ok(textOf(nodes).includes('请移除明文凭据'))
    nodes = card.render()
    const skillRow = rowNamed(nodes, '本地复核')
    await buttonIn(skillRow, '按需加载').props.onClick()
    assert.equal(requests.filter(request => request.method === 'POST').at(-1).body.action, 'loadSkill')
    assert.ok(textOf(card.render()).includes('# Local review'))
    nodes = card.render()
    await buttonIn(rowNamed(nodes, '本地复核'), '停用 Skill').props.onClick()
    assert.deepEqual(requests.filter(request => request.method === 'POST').at(-1).body,
      { action: 'setSkillEnabled', name: 'local-review', enabled: false })
  } finally {
    if (originalFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = originalFetch
  }
})

test('runtime view captures, takes over, releases and confirms emergency stop', async () => {
  const originalFetch = globalThis.fetch
  const requests = []
  let snapshot = { available: true, services: { browser: true, desktop: false, runtime: true }, control: { mode: 'auto', automaticActions: 'running' }, actions: [] }
  globalThis.fetch = async (route, options = {}) => {
    requests.push({ route, method: options.method ?? 'GET', body: options.body ? JSON.parse(options.body) : null })
    if (route.endsWith('/runtime-view') && options.method === 'POST') {
      const body = JSON.parse(options.body)
      if (body.action === 'capture') return jsonResponse({ path: '/shots/view.png', source: body.payload.source, capturedAt: Date.now() })
      if (body.action === 'stop') return jsonResponse({ stopped: true, cancelled: true, runId: body.payload.runId })
      snapshot = { ...snapshot, control: { mode: body.action === 'takeover' ? 'manual' : 'auto', automaticActions: body.action === 'takeover' ? 'paused' : 'running' } }
      return jsonResponse(snapshot)
    }
    if (route.endsWith('/runtime-view')) return jsonResponse(snapshot)
    throw new Error(`unexpected route ${route}`)
  }
  try {
    const card = await panelHarness({ detail: { id: 'run-1', goal: '检查', status: 'running' } })
    let nodes = await openAdvancedPanel(card, '屏幕与控制')
    for (const label of ['截图', '接管', '释放']) {
      await nodes.find(node => node.type === 'button' && (node.children ?? []).includes(label)).props.onClick()
      nodes = card.render()
    }
    await nodes.find(node => node.type === 'button' && (node.children ?? []).includes('停止')).props.onClick()
    nodes = card.render()
    await nodes.find(node => node.type === 'button' && (node.children ?? []).includes('确认停止')).props.onClick()
    const posts = requests.filter(request => request.method === 'POST')
    assert.deepEqual(posts.map(request => request.body.action), ['capture', 'takeover', 'release', 'stop'])
    assert.deepEqual(posts[0].body.payload, { source: 'auto' })
    assert.deepEqual(posts[3].body.payload, { runId: null }, 'the advanced panel closes task detail before runtime stop')
    assert.equal(card.model().more.runtimeActionResult.stopped, true)
  } finally {
    if (originalFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = originalFetch
  }
})

test('cost, profiles and device pairing load through advanced settings', async () => {
  const originalFetch = globalThis.fetch
  const requests = []
  let profiles = [{ id: 'agent-1', name: '研究员', role: 'researcher', model: 'test/model', enabled: true, revision: 1, tools: ['read_file'], permissions: ['workspace.read'] }]
  let devices = [{ id: 'device-1', name: '旧手机', status: 'active', scopes: ['chat'], expiresAt: '2027-01-01T00:00:00.000Z' }]
  globalThis.fetch = async (route, options = {}) => {
    requests.push({ route, method: options.method ?? 'GET', body: options.body ? JSON.parse(options.body) : null })
    if (route.includes('/runs/run-1/evidence?')) return jsonResponse({ runId: 'run-1', cards: [{ id: 'e1', title: '机器校验', category: 'machine', status: 'passed', basis: { summary: '退出码 0' }, confidence: { level: 'verified' } }], summary: { total: 1, byStatus: { passed: 1, failed: 0, unverified: 0 } } })
    if (route.endsWith('/cost') && options.method === 'POST') {
      const body = JSON.parse(options.body)
      if (body.action === 'budget') return jsonResponse({ budgets: body.budgets })
      return jsonResponse({ ok: true, status: 'selected', provider: 'test', model: 'model-v1', route: 'test/model-v1', role: 'worker', estimatedMicros: 10, currency: 'CNY' })
    }
    if (route.endsWith('/cost')) return jsonResponse({ runs: 1, records: 1, complete: false, byCurrency: { CNY: 100_000 }, byModel: { 'test/model': { calls: 1, totalTokens: 10, priced: true, amountMicros: 100_000 } }, unpricedItems: [{ model: 'unpriced/model', runId: 'run-1', reason: 'no usable price' }] })
    if (route.endsWith('/profiles?includeDisabled=true')) return jsonResponse(profiles)
    if (route.endsWith('/profiles') && options.method === 'POST') {
      const body = JSON.parse(options.body)
      profiles = profiles.map(profile => profile.id === body.id ? { ...profile, enabled: body.enabled, revision: profile.revision + 1 } : profile)
      return jsonResponse(profiles[0])
    }
    if (route.endsWith('/device/status')) return jsonResponse(devices)
    if (route.endsWith('/device/pair')) {
      const body = JSON.parse(options.body)
      const device = { id: 'device-2', name: body.name, status: 'active', scopes: body.scopes, expiresAt: '2026-11-27T00:00:00.000Z', token: 'dsm_test_token' }
      devices = [...devices, device]
      return jsonResponse(device)
    }
    throw new Error(`unexpected route ${route}`)
  }
  try {
    const card = await panelHarness({ workbench: { runs: [{ id: 'run-1', goal: '最近任务', status: 'completed', parentSessionId: 'chat-a' }], goals: [], inbox: [] } })
    let nodes = await openAdvancedPanel(card, '费用')
    assert.ok(nodes.some(node => (node.children ?? []).includes('CNY 0.1')))
    assert.ok(nodes.some(node => (node.children ?? []).includes('unpriced/model')))
    assert.ok(nodes.some(node => (node.children ?? []).includes('no usable price')))
    field(nodes, '预算金额').props.onChange({ target: { value: '2.5' } })
    nodes = card.render()
    await nodes.find(node => node.type === 'button' && (node.children ?? []).includes('保存预算')).props.onClick()
    assert.deepEqual(requests.filter(request => request.method === 'POST').at(-1).body,
      { action: 'budget', budgets: { USD: 2_500_000 } })
    await nodes.find(node => node.type === 'button' && (node.children ?? []).includes('获取路由建议')).props.onClick()
    assert.deepEqual(requests.filter(request => request.method === 'POST').at(-1).body,
      { action: 'route', role: 'worker', complexity: 'medium', inputTokens: 4000 })
    assert.ok(textOf(card.render()).includes('model-v1'))

    await card.dispatch({ type: 'closeMore' })
    nodes = await openAdvancedPanel(card, '智能体设置')
    await nodes.find(node => node.type === 'button' && (node.children ?? []).includes('停用')).props.onClick()
    await card.render().find(node => node.type === 'button' && (node.children ?? []).includes('确认停用')).props.onClick()
    assert.deepEqual(requests.filter(request => request.method === 'POST').at(-1).body, { action: 'toggle', id: 'agent-1', enabled: false })

    await card.dispatch({ type: 'closeMore' })
    nodes = await openAdvancedPanel(card, '设备')
    assert.ok(nodes.some(node => (node.children ?? []).includes('旧手机')))
    field(nodes, '设备名称').props.onChange({ target: { value: '新手机' } })
    nodes = card.render()
    const pairForm = nodes.find(node => node.type === 'form')
    await pairForm.props.onSubmit({ preventDefault() {} })
    const pair = requests.find(request => request.route.endsWith('/device/pair'))
    assert.equal(pair.body.name, '新手机')
    assert.deepEqual(pair.body.scopes, ['chat', 'tasks'])
    nodes = card.render()
    assert.ok(nodes.some(node => (node.children ?? []).includes('dsm_test_token')), 'pairing token is shown once')
    await card.dispatch({ type: 'closeMore' })
    assert.equal(card.model().more.pairing, null, 'closing the panel clears the one-time token')
  } finally {
    if (originalFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = originalFetch
  }
})

test('the global assistant editor saves every editable field through the profile revision contract', async () => {
  const originalFetch = globalThis.fetch
  const requests = []
  let assistant = { id: 'global-assistant', name: 'Global Assistant', avatar: 'assistant', role: 'assistant',
    provider: null, model: null, tools: ['read_file'], permissions: ['workspace.read', 'memory.global'],
    memoryScope: 'global', workspaceScope: 'global', enabled: true, revision: 4 }
  globalThis.fetch = async (route, options = {}) => {
    const method = options.method ?? 'GET'
    const body = options.body ? JSON.parse(options.body) : null
    requests.push({ route, method, body })
    if (route.endsWith('/profiles?includeDisabled=true')) return jsonResponse([assistant])
    if (route.endsWith('/profiles') && method === 'POST' && body.action === 'update') {
      assert.equal(body.expectedRevision, assistant.revision)
      assistant = { ...assistant, ...body.patch, revision: assistant.revision + 1 }
      return jsonResponse(assistant)
    }
    if (route.endsWith('/profiles') && method === 'POST' && body.action === 'toggle') {
      assistant = { ...assistant, enabled: body.enabled, revision: assistant.revision + 1 }
      return jsonResponse(assistant)
    }
    throw new Error(`unexpected route ${route}`)
  }
  try {
    const card = await panelHarness()
    let nodes = await openAdvancedPanel(card, '智能体设置')
    assert.ok(textOf(nodes).includes('智能体设置'))
    assert.equal(nodes.some(node => node.type === 'h3' && node.children.includes('超级智能体设置')), false)
    assert.ok(nodes.some(node => node.type === 'details' && (node.children ?? []).some(child => child.type === 'summary' && child.children.includes('高级选项'))))
    assert.equal(textOf(nodes).includes('角色：assistant'), false)
    for (const [label, value] of [
      ['超级智能体名称', 'Release Assistant'], ['超级智能体头像', 'bot'], ['超级智能体 Provider', 'local'],
      ['超级智能体模型', 'test/model'], ['超级智能体工具', 'read_file, write_file'],
      ['超级智能体权限', 'workspace.read, workspace.write, memory.global'],
    ]) {
      await nodes.find(node => node.props?.['aria-label'] === label).props.onChange({ target: { value } })
      nodes = card.render()
    }
    await nodes.find(node => node.type === 'form').props.onSubmit({ preventDefault() {} })
    const saved = requests.find(request => request.method === 'POST')
    assert.deepEqual(saved.body, { action: 'update', id: 'global-assistant', expectedRevision: 4, patch: {
      name: 'Release Assistant', avatar: 'bot', provider: 'local', model: 'test/model',
      tools: ['read_file', 'write_file'], permissions: ['workspace.read', 'workspace.write', 'memory.global'],
      memoryScope: 'global', workspaceScope: 'global',
    } })
    assert.equal(card.model().more.profileDraft.expectedRevision, 5)
    assert.equal(card.model().more.profileDraft.dirty, false)
    await card.render().find(node => node.props?.['aria-label'] === '超级智能体模型').props.onChange({ target: { value: 'test/model-v2' } })
    await card.render().find(node => node.type === 'form').props.onSubmit({ preventDefault() {} })
    assert.equal(requests.filter(request => request.method === 'POST').at(-1).body.expectedRevision, 5)
    await buttonIn(card.render(), '停用超级智能体').props.onClick()
    assert.equal(requests.some(request => request.body?.action === 'toggle'), false)
    await buttonIn(card.render(), '确认停用').props.onClick()
    assert.deepEqual(requests.filter(request => request.body?.action === 'toggle').at(-1),
      { route: '/superagent/api/console/profiles', method: 'POST', body: { action: 'toggle', id: 'global-assistant', enabled: false } })
  } finally {
    if (originalFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = originalFetch
  }
})

class VoiceTrack {
  readyState = 'live'
  stops = 0
  stop() { this.stops += 1; this.readyState = 'ended' }
}

class VoiceRecorder {
  static instances = []
  static isTypeSupported() { return true }
  constructor(stream, options) {
    this.stream = stream
    this.options = options
    this.state = 'inactive'
    this.listeners = new Map()
    VoiceRecorder.instances.push(this)
  }
  addEventListener(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set())
    this.listeners.get(type).add(listener)
  }
  removeEventListener(type, listener) { this.listeners.get(type)?.delete(listener) }
  emit(type, event = {}) { for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event) }
  start() { this.state = 'recording' }
  data() { this.emit('dataavailable', { data: new Blob([Uint8Array.from([1, 2, 3, 4])], { type: this.options.mimeType }) }) }
  stop() {
    this.state = 'inactive'
    this.data()
    this.emit('stop')
  }
}

function deferred() {
  let resolve
  let reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

const voicePointer = () => ({ button: 0, pointerId: 1, preventDefault() {},
  currentTarget: { setPointerCapture() {}, releasePointerCapture() {} } })

async function stopVoiceWithPointer(nodes) {
  const control = nodes.find(node => node.props?.['aria-label'] === '停止录音')
  assert.ok(control, `the recording control is mounted: ${textOf(nodes)}`)
  const pointer = voicePointer()
  await control.props.onPointerDown(pointer)
  return control.props.onPointerUp(pointer)
}

test('composer voice stub records PCM16 WAV, inserts a draft, and discards a late cancelled result', async () => {
  const originalFetch = globalThis.fetch
  const originalRecorder = globalThis.MediaRecorder
  const originalContext = globalThis.AudioContext
  const originalWindow = globalThis.window
  const track = new VoiceTrack()
  const requests = []
  const closes = []
  let pending = null
  class Context {
    async decodeAudioData() {
      return { sampleRate: 16_000, length: 4, numberOfChannels: 1, getChannelData: () => Float32Array.from([0.25, -0.25, 0.5, -0.5]) }
    }
    async close() { closes.push('closed') }
  }
  globalThis.MediaRecorder = VoiceRecorder
  globalThis.AudioContext = Context
  globalThis.fetch = async (route, options = {}) => {
    requests.push({ route, body: JSON.parse(options.body) })
    if (pending) return pending.promise
    return jsonResponse({ text: '识别文本' })
  }
  VoiceRecorder.instances = []
  try {
    const card = await taskCardHarness()
    globalThis.window.navigator = { mediaDevices: { getUserMedia: async constraints => {
      assert.equal(constraints.audio.channelCount, 1)
      track.readyState = 'live'
      return { getTracks: () => [track], getAudioTracks: () => [track] }
    } } }
    globalThis.window.MediaRecorder = VoiceRecorder
    let nodes = await card.openVoice()
    assert.equal(VoiceRecorder.instances.length, 1)
    assert.equal(nodes.filter(node => node.props?.['aria-label'] === '停止录音').length, 1,
      'the voice control stays mounted through state changes')
    await stopVoiceWithPointer(nodes)
    nodes = card.render()
    assert.equal(card.composer(nodes).props.value, '识别文本')
    assert.deepEqual(card.actions, [], 'transcription inserts text but never sends it')
    assert.equal(requests[0].route, '/superagent/api/console/voice/transcribe')
    const wav = Buffer.from(requests[0].body.audio, 'base64')
    assert.equal(wav.subarray(0, 4).toString(), 'RIFF')
    assert.equal(wav.readUInt16LE(22), 1)
    assert.equal(wav.readUInt32LE(24), 16_000)
    assert.equal(wav.readUInt16LE(34), 16)
    assert.equal(track.stops, 1)
    assert.deepEqual(closes, ['closed'])
    pending = deferred()
    nodes = await card.openVoice()
    const stopping = stopVoiceWithPointer(nodes)
    for (let attempt = 0; attempt < 8; attempt += 1) {
      await settle()
      nodes = card.render()
      if (nodes.some(node => node.props?.['aria-label'] === '取消语音输入')) break
    }
    const cancel = nodes.find(node => node.props?.['aria-label'] === '取消语音输入')
    assert.ok(cancel, textOf(nodes))
    const pointer = voicePointer()
    await cancel.props.onPointerDown(pointer)
    await cancel.props.onPointerUp(pointer)
    pending.resolve(jsonResponse({ text: '迟到的文本' }))
    assert.equal(await stopping, null)
    nodes = card.render()
    assert.equal(card.composer(nodes).props.value, '识别文本', 'a cancelled late result cannot alter the draft')
    assert.equal(track.stops, 2)
  } finally {
    if (originalFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = originalFetch
    if (originalRecorder === undefined) delete globalThis.MediaRecorder
    else globalThis.MediaRecorder = originalRecorder
    if (originalContext === undefined) delete globalThis.AudioContext
    else globalThis.AudioContext = originalContext
    globalThis.window = originalWindow
  }
})

test('composer voice explains denied permission, missing devices and unavailable transcription', async () => {
  const originalFetch = globalThis.fetch
  const originalRecorder = globalThis.MediaRecorder
  const originalContext = globalThis.AudioContext
  const originalWindow = globalThis.window
  class Context {
    async decodeAudioData() { return { sampleRate: 16_000, length: 1, numberOfChannels: 1, getChannelData: () => Float32Array.from([0]) } }
    async close() {}
  }
  globalThis.MediaRecorder = VoiceRecorder
  globalThis.AudioContext = Context
  VoiceRecorder.instances = []
  try {
    const card = await taskCardHarness()
    let denial = 'NotAllowedError'
    globalThis.window.navigator = { mediaDevices: { getUserMedia: async () => { throw Object.assign(new Error('denied'), { name: denial, code: 8 }) } } }
    globalThis.window.MediaRecorder = VoiceRecorder
    let nodes = await card.openVoice()
    assert.ok(nodes.some(node => node.props?.className?.includes('dsa-voice-status') && (node.children ?? []).join('').includes('麦克风权限被拒绝')))

    denial = 'NotFoundError'
    nodes = await card.openVoice()
    assert.ok(nodes.some(node => node.props?.className?.includes('dsa-voice-status') && (node.children ?? []).join('').includes('未检测到可用的麦克风')))

    globalThis.window.navigator.mediaDevices.getUserMedia = async () => ({ getTracks: () => [new VoiceTrack()] })
    globalThis.fetch = async () => jsonResponse({ message: 'remote.speech is unavailable' }, 503)
    nodes = await card.openVoice()
    await stopVoiceWithPointer(nodes).catch(() => {})
    nodes = card.render()
    assert.ok(nodes.some(node => node.props?.className?.includes('dsa-voice-status') && (node.children ?? []).join('').includes('语音转写服务暂不可用')))
    assert.equal(card.composer(nodes).props.value, '')
    assert.deepEqual(card.actions, [])
  } finally {
    if (originalFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = originalFetch
    if (originalRecorder === undefined) delete globalThis.MediaRecorder
    else globalThis.MediaRecorder = originalRecorder
    if (originalContext === undefined) delete globalThis.AudioContext
    else globalThis.AudioContext = originalContext
    globalThis.window = originalWindow
  }
})

test('artifact preview shares an explicit artifact id through POST /shares', async () => {
  const originalFetch = globalThis.fetch
  const requests = []
  globalThis.fetch = async (route, options = {}) => {
    requests.push({ route, method: options.method, body: JSON.parse(options.body) })
    return jsonResponse({ share: { id: 'share-1' }, token: 'shr_test', url: 'https://example.test/s/shr_test' })
  }
  try {
    const card = await panelHarness({
      detail: { id: 'run-1', goal: '发布', status: 'completed', parentSessionId: 'chat-a' },
      preview: { name: 'report.md', kind: 'md', url: '/superagent/api/console/artifact?path=report.md', item: { id: 'artifact-1', href: 'report.md', runId: 'run-1' } },
      previewText: '# 报告',
    })
    let nodes = card.render()
    const share = [...walkTree({ props: {}, children: nodes })].find(node => node.type === 'button' && node.props?.['aria-label'] === '分享 report.md')
    assert.ok(share, 'artifact preview has a share button inside the inspector')
    await share.props.onClick()
    assert.equal(requests.length, 0, 'sharing a bearer token requires confirmation')
    nodes = card.render()
    const confirm = [...walkTree({ props: {}, children: nodes })].find(node => node.type === 'button' && (node.children ?? []).includes('确认分享'))
    assert.ok(confirm, 'the preview offers an explicit share confirmation')
    await confirm.props.onClick()
    assert.deepEqual(requests, [{ route: '/superagent/api/console/shares', method: 'POST',
      body: { action: 'create', share: { artifactIds: ['artifact-1'], role: 'viewer' } } }])
    nodes = card.render()
    assert.ok(nodes.some(node => node.props?.role === 'status' && (node.children ?? []).join('').includes('https://example.test/s/shr_test')))
  } finally {
    if (originalFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = originalFetch
  }
})

test('artifact preview opens the original run or continues in a new conversation', async () => {
  const originalFetch = globalThis.fetch
  const requests = []
  globalThis.fetch = async (route, options = {}) => {
    requests.push({ route, method: options.method ?? 'GET' })
    if (route === '/superagent/api/console/session' && options.method === 'POST') return jsonResponse({ sessionId: 'chat-b', capabilities: { chat: true } })
    if (route.startsWith('/superagent/api/console/runs/run-1?')) return jsonResponse({ id: 'run-1', goal: '发布', status: 'completed', parentSessionId: 'chat-a' })
    if (route.startsWith('/superagent/api/console/workbench')) return jsonResponse({ sessionId: 'chat-b', name: '测试工作台', projects: [], runs: [], goals: [], inbox: [] })
    if (route === '/superagent/api/console/sources') return jsonResponse({ bindings: [], recent: [] })
    throw new Error(`unexpected route ${route}`)
  }
  try {
    const card = await panelHarness({
      detail: { id: 'run-1', goal: '发布', status: 'completed', parentSessionId: 'chat-a' },
      preview: { name: 'report.md', kind: 'md', url: '/superagent/api/console/artifact?path=report.md',
        item: { id: 'artifact-1', href: 'report.md', runId: 'run-1', ownerSessionId: 'chat-a' } },
      previewText: '# 报告',
    })
    let nodes = card.render()
    await nodes.find(node => node.type === 'button' && (node.children ?? []).includes('在原任务打开')).props.onClick()
    assert.equal(card.model().detail.id, 'run-1')
    assert.ok(requests.some(request => request.route.includes('/runs/run-1?') && request.route.includes('owner=chat-a')))
    const continued = await panelHarness({
      routerRevision: -1,
      detail: { id: 'run-1', goal: '发布', status: 'completed', parentSessionId: 'chat-a' },
      preview: { name: 'report.md', kind: 'md', url: '/superagent/api/console/artifact?path=report.md',
        item: { id: 'artifact-1', href: 'report.md', runId: 'run-1', ownerSessionId: 'chat-a' } },
      previewText: '# 报告',
    })
    nodes = continued.render()
    await nodes.find(node => node.type === 'button' && (node.children ?? []).includes('新对话继续')).props.onClick()
    assert.equal(continued.model().sessionId, 'chat-b')
    assert.match(continued.model().uploadInsert, /请基于产物「report.md」继续/)
    assert.ok(requests.some(request => request.route === '/superagent/api/console/session' && request.method === 'POST'))
  } finally {
    if (originalFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = originalFetch
  }
})

test('continueArtifact ignores a delayed session success without cancelling a newer task request', async () => {
  const originalFetch = globalThis.fetch
  const sessionResponse = deferred()
  const runResponse = deferred()
  globalThis.fetch = async route => {
    if (String(route) === '/superagent/api/console/session') return sessionResponse.promise
    if (String(route).startsWith('/superagent/api/console/runs/run-b?')) return runResponse.promise
    return jsonResponse({})
  }
  try {
    const card = await panelHarness({ routerRevision: -1,
      detail: { id: 'run-a', goal: '原任务', status: 'completed', parentSessionId: 'chat-a' } })
    const continuing = card.dispatch({ type: 'continueArtifact', item: { name: 'report.md', href: 'report.md' } })
    const openingB = card.dispatch({ type: 'openRun', runId: 'run-b', owner: 'chat-a' })

    sessionResponse.resolve(jsonResponse({ sessionId: 'chat-new', capabilities: { chat: true } }))
    assert.equal(await continuing, true, 'a superseded session creation is discarded')
    assert.equal(card.model().sessionId, 'chat-a', 'the late session must not replace the current conversation')
    assert.equal(card.model().detail, null)
    assert.equal(card.model().detailBusy, true, 'the newer task request remains in flight')
    assert.equal(card.model().detailTarget.runId, 'run-b')
    assert.equal(card.model().uploadInsert ?? '', '')
    assert.equal(card.model().toast ?? null, null)

    runResponse.resolve(jsonResponse({ id: 'run-b', goal: '当前任务 B', status: 'running', parentSessionId: 'chat-a' }))
    await openingB
    assert.equal(card.model().detail.id, 'run-b', 'the newer task response is not dropped')
    assert.equal(card.model().detailBusy, false)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('continueArtifact ignores a delayed session success after a session switch and worker selection', async () => {
  const originalFetch = globalThis.fetch
  const sessionResponse = deferred()
  const runB = { id: 'run-b', goal: '当前任务 B', status: 'running', parentSessionId: 'chat-b' }
  globalThis.fetch = async route => {
    const url = String(route)
    if (url === '/superagent/api/console/session') return sessionResponse.promise
    if (url.startsWith('/superagent/api/console/runs/run-b/worker/child-b?')) return jsonResponse({ title: 'Worker B', records: [] })
    if (url.startsWith('/superagent/api/console/runs/run-b?')) return jsonResponse(runB)
    return jsonResponse({})
  }
  try {
    const card = await panelHarness({ routerRevision: -1,
      detail: { id: 'run-a', goal: '原任务', status: 'completed', parentSessionId: 'chat-a' } })
    const continuing = card.dispatch({ type: 'continueArtifact', item: { name: 'report.md', href: 'report.md' } })
    card.setSession('chat-b')
    await card.dispatch({ type: 'openWorker', runId: 'run-b', childId: 'child-b', owner: 'chat-b' })
    const selected = card.model()

    sessionResponse.resolve(jsonResponse({ sessionId: 'chat-new', capabilities: { chat: true } }))
    assert.equal(await continuing, true)
    assert.equal(card.model().sessionId, 'chat-b')
    assert.equal(card.model().detail, selected.detail, 'the late success must preserve worker B parent detail')
    assert.equal(card.model().workerSession, selected.workerSession, 'the late success must preserve worker B')
    assert.equal(card.model().selectedGoalId, selected.selectedGoalId)
    assert.equal(card.model().uploadInsert ?? '', '')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('continueArtifact ignores a delayed session failure without overwriting the current worker selection', async () => {
  const originalFetch = globalThis.fetch
  const sessionResponse = deferred()
  const runB = { id: 'run-b', goal: '当前任务 B', status: 'running', parentSessionId: 'chat-a' }
  globalThis.fetch = async route => {
    const url = String(route)
    if (url === '/superagent/api/console/session') return sessionResponse.promise
    if (url.startsWith('/superagent/api/console/runs/run-b/worker/child-b?')) return jsonResponse({ title: 'Worker B', records: [] })
    if (url.startsWith('/superagent/api/console/runs/run-b?')) return jsonResponse(runB)
    return jsonResponse({})
  }
  try {
    const card = await panelHarness({ routerRevision: -1,
      detail: { id: 'run-a', goal: '原任务', status: 'completed', parentSessionId: 'chat-a' } })
    const continuing = card.dispatch({ type: 'continueArtifact', item: { name: 'report.md', href: 'report.md' } })
    await card.dispatch({ type: 'openWorker', runId: 'run-b', childId: 'child-b', owner: 'chat-a' })
    const selected = card.model()

    sessionResponse.reject(Object.assign(new Error('stale session creation failed'), { status: 503 }))
    assert.equal(await continuing, true, 'a superseded failure is discarded instead of failing the action')
    assert.equal(card.model().detail, selected.detail)
    assert.equal(card.model().workerSession, selected.workerSession)
    assert.equal(card.model().selectedGoalId, selected.selectedGoalId)
    assert.equal(card.model().uploadInsert ?? '', '')
    assert.equal(card.model().phase, 'ready')
    assert.doesNotMatch(card.model().reason ?? '', /stale session creation failed/u)
    assert.equal(card.model().toast ?? null, null)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('candidate plans auto-generate from goal and optional constraints while manual inputs stay advanced', async () => {
  const originalFetch = globalThis.fetch
  const requests = []
  globalThis.fetch = async (route, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : null
    requests.push({ route, method: options.method ?? 'GET', body })
    if (route.endsWith('/plan-preview') && body.action === 'auto') return jsonResponse({
      kind: 'candidate-plan-preview', status: 'ready', canApprove: true, planDigest: `sha256:${'d'.repeat(64)}`,
      goal: { title: body.goal }, inputSnapshot: { goal: body.goal, project: body.project, subtasks: [{ id: 'one' }],
        permissionScope: { allow: ['read'] }, runtime: { cwd: body.project } },
      issues: [], blocks: [], estimate: { cost: {} }, dag: { tasks: [{ id: 'one', title: '自动任务' }] }, executionStarted: false,
    })
    throw new Error(`unexpected route ${route}`)
  }
  try {
    const card = await panelHarness()
    let nodes = await openPlanForTest(card)
    const mainForm = nodes.find(node => node.type === 'form' && textOf(node).includes('自动生成计划'))
    assert.ok(mainForm)
    assert.equal(textOf(mainForm).includes('子任务'), false)
    assert.equal(textOf(mainForm).includes('允许工具'), false)
    assert.ok(nodes.some(node => node.type === 'details' && textOf(node).includes('高级设置')))
    await field(nodes, '候选计划目标').props.onChange({ target: { value: '整理发布说明' } })
    nodes = card.render()
    await field(nodes, '候选计划约束').props.onChange({ target: { value: '只读代码' } })
    nodes = card.render()
    await nodes.find(node => node.type === 'form' && textOf(node).includes('自动生成计划')).props.onSubmit({ preventDefault() {} })
    assert.deepEqual(requests[0].body, { action: 'auto', goal: '整理发布说明', project: '/work/a', constraints: '只读代码' })
    assert.equal(card.model().more.planPreview.kind, 'candidate-plan-preview')
    assert.ok(textOf(card.render()).includes('自动任务'))
  } finally {
    if (originalFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = originalFetch
  }
})

test('candidate plan approval does not submit a blind message when Router support is absent', async () => {
  const originalFetch = globalThis.fetch
  const requests = []
  const planDigest = `sha256:${'a'.repeat(64)}`
  const inputSnapshot = { version: 1, kind: 'candidate-plan-input', goal: '候选发布', project: '/work/a',
    subtasks: [{ id: 'candidate-1', title: '起草', prompt: '写报告', capabilities: ['analysis'] }],
    capabilities: ['analysis'], model: 'default', budget: null,
    permissionScope: { tools: ['read', 'write'], allow: ['read', 'write'], deny: ['shell.execute', 'network'], approvalMode: 'policy' },
    runtime: { cwd: '/work/a', isolation: 'workspace', provider: 'local', mode: 'execute', platform: 'host', shell: 'host' } }
  const preview = { kind: 'candidate-plan-preview', status: 'ready', goal: { title: '候选发布' }, planDigest, inputSnapshot,
    sideEffects: 'none', executionStarted: false, canApprove: true, estimate: { modelCalls: 2, tokens: { total: 100 }, cost: { totalMicros: 0, complete: true } },
    issues: [], pendingConfirmations: [], dag: { tasks: [{ id: 'candidate-1', title: '起草' }] },
    permissionScope: inputSnapshot.permissionScope, runtime: inputSnapshot.runtime }
  globalThis.fetch = async (route, options = {}) => {
    const method = options.method ?? 'GET'
    const body = options.body ? JSON.parse(options.body) : null
    requests.push({ route, method, body })
    if (route.endsWith('/plan-preview') && body.action === 'candidate') return jsonResponse(preview)
    if (route.endsWith('/plan-preview') && body.action === 'approve') return jsonResponse({ kind: 'plan-approval-credential',
      state: 'approved', planDigest, goal: preview.goal, project: inputSnapshot.project,
      permissionScope: inputSnapshot.permissionScope, runtime: inputSnapshot.runtime, approval: { confirmations: [] }, executionStarted: false })
    if (route.endsWith('/router')) return jsonResponse({ revision: 1, messages: [], facts: [], pending: 0 })
    throw new Error(`unexpected route ${route}`)
  }
  try {
    const card = await panelHarness()
    let nodes = await openPlanForTest(card)
    const goalField = nodes.find(node => node.props?.['aria-label'] === '候选计划目标')
    assert.ok(goalField, `candidate goal field missing: ${textOf(nodes).slice(-1200)}`)
    await goalField.props.onChange({ target: { value: '候选发布' } })
    nodes = card.render()
    await field(nodes, '子任务（每行一个）').props.onChange({ target: { value: '起草：写报告' } })
    nodes = card.render()
    await nodes.find(node => node.type === 'form' && textOf(node).includes('手工预览候选计划')).props.onSubmit({ preventDefault() {} })
    assert.equal(requests[0].body.action, 'candidate')
    assert.equal(requests[0].body.subtasks[0].title, '起草')
    assert.deepEqual(requests[0].body.permissionScope.deny, ['shell.execute', 'network'])
    assert.equal(requests[0].body.runtime.cwd, '/work/a')
    assert.ok(textOf(card.render()).includes('权限范围'))
    assert.ok(textOf(card.render()).includes('运行环境'))
    assert.equal(card.model().more.planPreview.executionStarted, false)
    await buttonIn(card.render(), '批准并运行').props.onClick()
    assert.deepEqual(requests.filter(request => request.route.endsWith('/plan-preview')).map(request => request.body.action), ['candidate', 'approve'])
    assert.equal(requests.some(request => request.route.endsWith('/message')), false)
    assert.equal(card.model().more.planHandoff.state, 'awaiting-router')
    assert.ok(textOf(card.render()).includes('计划已批准，但系统尚未确认执行方式；没有启动任务。'))
  } finally {
    if (originalFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = originalFetch
  }
})

test('an approved candidate plan is bound to the next Router submission', async () => {
  const originalFetch = globalThis.fetch
  const requests = []
  const planDigest = `sha256:${'b'.repeat(64)}`
  let inputSnapshot
  let approval
  globalThis.fetch = async (route, options = {}) => {
    const method = options.method ?? 'GET'
    const body = options.body ? JSON.parse(options.body) : null
    requests.push({ route, method, body })
    if (route.endsWith('/plan-preview') && body.action === 'candidate') {
      inputSnapshot = { version: 1, kind: 'candidate-plan-input', goal: body.goal, project: body.project,
        subtasks: body.subtasks, capabilities: body.capabilities, model: body.model ?? null, budget: body.budget ?? null,
        permissionScope: body.permissionScope, runtime: body.runtime }
      return jsonResponse({ kind: 'candidate-plan-preview', status: 'ready', goal: { title: body.goal }, planDigest,
        inputSnapshot, canApprove: true, issues: [], blocks: [], pendingConfirmations: [], executionStarted: false,
        estimate: { modelCalls: 1, tokens: { total: 10 }, cost: { totalMicros: 0, complete: true } },
        dag: { tasks: body.subtasks }, permissionScope: body.permissionScope, runtime: body.runtime })
    }
    if (route.endsWith('/plan-preview') && body.action === 'approve') {
      assert.equal(body.planDigest, planDigest)
      approval = { kind: 'plan-approval-credential', state: 'approved', planDigest, goal: { title: body.preview.goal.title },
        project: inputSnapshot.project, permissionScope: inputSnapshot.permissionScope, runtime: inputSnapshot.runtime,
        approval: { confirmations: [] }, executionStarted: false }
      return jsonResponse(approval)
    }
    if (route.endsWith('/router')) return jsonResponse({ revision: 1, messages: [], facts: [], pending: 0,
      planExecution: 'candidate-plan-v1' })
    if (route.endsWith('/message') && method === 'POST') {
      assert.deepEqual(body.planApproval, approval)
      assert.deepEqual(body.candidatePlan, inputSnapshot)
      return jsonResponse({ accepted: true, id: body.id, planDigest: body.planApproval.planDigest })
    }
    throw new Error(`unexpected route ${route}`)
  }
  try {
    const card = await panelHarness()
    let nodes = await openPlanForTest(card)
    await nodes.find(node => node.props?.['aria-label'] === '候选计划目标').props.onChange({ target: { value: '发布候选' } })
    nodes = card.render()
    await nodes.find(node => node.props?.['aria-label'] === '候选计划子任务').props.onChange({ target: { value: '起草：写报告\n复核：检查证据' } })
    nodes = card.render()
    await nodes.find(node => node.type === 'form' && textOf(node).includes('手工预览候选计划')).props.onSubmit({ preventDefault() {} })
    await buttonIn(card.render(), '批准并运行').props.onClick()
    const approveIndex = requests.findIndex(request => request.body?.action === 'approve')
    const messageIndex = requests.findIndex(request => request.route.endsWith('/message'))
    assert.ok(approveIndex >= 0 && messageIndex > approveIndex, 'Router receives the plan only after approval')
    const message = requests[messageIndex]
    assert.equal(message.body.text, '发布候选')
    assert.equal(message.body.project, '/work/a')
    assert.equal(message.body.intent, 'task')
    assert.deepEqual(message.body.candidatePlan.subtasks.map(task => task.id), ['candidate-1', 'candidate-2'])
    assert.equal(message.body.planApproval.planDigest, planDigest)
    assert.equal(card.model().more.planHandoff.state, 'submitted', card.model().more.error)
    assert.equal(card.model().more.planHandoff.planDigest, planDigest)
  } finally {
    if (originalFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = originalFetch
  }
})

test('blocked candidate plans expose no runnable approval control', async () => {
  const originalFetch = globalThis.fetch
  const requests = []
  globalThis.fetch = async (route, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : null
    requests.push({ route, body })
    return jsonResponse({ kind: 'candidate-plan-preview', status: 'blocked', canApprove: false, planDigest: `sha256:${'c'.repeat(64)}`,
      inputSnapshot: { goal: '阻塞发布', project: '/work/a', subtasks: [{ id: 'one' }], permissionScope: {}, runtime: {} },
      issues: [{ severity: 'block', code: 'permission_not_allowed', message: '权限不足' }], blocks: [{ code: 'permission_not_allowed' }],
      estimate: { cost: {} }, dag: { tasks: [{ id: 'one' }] }, executionStarted: false })
  }
  try {
    const card = await panelHarness()
    let nodes = await openPlanForTest(card)
    await nodes.find(node => node.props?.['aria-label'] === '候选计划目标').props.onChange({ target: { value: '阻塞发布' } })
    nodes = card.render()
    await nodes.find(node => node.props?.['aria-label'] === '候选计划子任务').props.onChange({ target: { value: '执行：发布' } })
    nodes = card.render()
    await nodes.find(node => node.type === 'form' && textOf(node).includes('手工预览候选计划')).props.onSubmit({ preventDefault() {} })
    assert.equal(buttonIn(card.render(), '批准并运行'), undefined)
    assert.ok(textOf(card.render()).includes('暂时不能运行：权限不足'))
    assert.equal(requests.filter(request => request.body?.action === 'approve').length, 0)
    assert.equal(requests.some(request => request.route.endsWith('/message')), false)
  } finally {
    if (originalFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = originalFetch
  }
})

function textOf(tree) {
  if (Array.isArray(tree)) return tree.map(textOf).filter(Boolean).join(' ')
  if (typeof tree === 'string') return tree
  if (!tree || typeof tree !== 'object') return ''
  if (typeof tree.type === 'function') return textOf(tree.type({ ...tree.props, children: tree.children }))
  return textOf(tree.children ?? tree.props?.children)
}

/** Text a person can read without first opening collapsed disclosures. */
function disclosedTextOf(tree) {
  if (Array.isArray(tree)) return tree.map(disclosedTextOf).filter(Boolean).join(' ')
  if (typeof tree === 'string') return tree
  if (!tree || typeof tree !== 'object') return ''
  if (typeof tree.type === 'function') return disclosedTextOf(tree.type({ ...tree.props, children: tree.children }))
  if (tree.type === 'details' && tree.props?.open !== true) return ''
  return disclosedTextOf(tree.children ?? tree.props?.children)
}

function buttonIn(tree, label) {
  return [...walkTree(tree)].find(node => node.type === 'button'
    && ((node.children ?? []).includes(label) || node.props?.children === label
      || (Array.isArray(node.props?.children) && node.props.children.includes(label))))
}

function assertRemovedMenuControls(nodes) {
  const all = [...walkTree(nodes)]
  const forbiddenClasses = ['.dsa-more-menu', '.dsa-more-menu-item', '.dsa-compose-menu', '.dsa-project-chip', '.dsa-side-new']
  for (const className of forbiddenClasses) {
    assert.equal(all.some(node => String(node.props?.className ?? '').split(/\s+/u).includes(className.slice(1))), false,
      `${className} must be absent from the plugin vnode`)
  }
  const forbiddenNames = /^(?:更多|新建任务|项目\s*\/\s*工作区|项目|工作区|切换工作区|自动化|设置)$/u
  const controls = all.filter(node => ['button', 'a', 'input', 'textarea', 'select'].includes(node.type)
    || ['button', 'menuitem', 'menu', 'link'].includes(node.props?.role))
  for (const control of controls) {
    const name = String(control.props?.['aria-label'] || control.props?.title || textOf(control) || '').trim()
    assert.equal(forbiddenNames.test(name) || /^工作区[，,]/u.test(name), false,
      `removed menu/workspace control must not be mounted: ${name}`)
  }
}

async function openSearch(card) {
  let nodes = card.render()
  if (nodes.some(node => node.props?.className === 'dsa-inspector-drawer')) {
    const close = nodes.find(node => node.type === 'button' && node.props?.['aria-label'] === '关闭面板')
    assert.ok(close, 'a contextual panel exposes its real close control')
    close.props.onClick()
    await settle()
    nodes = card.render()
  }
  if (!nodes.some(node => node.props?.id === 'dsa-workbench')) {
    nodes = await openWorkbench(card)
  }
  if (!nodes.some(node => node.props?.['data-rail-search-input'] === 'true')) {
    const trigger = nodes.find(node => node.type === 'button' && node.props?.['data-rail-search'] === 'true')
    assert.ok(trigger, 'the rail head exposes one direct search trigger')
    assert.equal(trigger.props['aria-label'], '搜索任务与交付')
    assert.equal(trigger.props.title, '搜索任务与交付')
    trigger.focus?.()
    trigger.props.onClick()
    await settle()
    nodes = card.render()
  }
  assert.ok(nodes.some(node => node.type === 'input' && node.props?.type === 'search'
    && node.props['aria-label'] === '搜索任务与交付' && node.props['data-rail-search-input'] === 'true'),
  'the top rail row becomes the task/artifact search input')
  assert.ok(nodes.some(node => node.props?.['aria-label'] === '任务列表'), 'search results render inside the rail')
  assert.equal(nodes.some(node => node.props?.className === 'dsa-inspector-drawer'), false,
    'task search never opens a drawer')
  return nodes
}

async function openInspectorPanel(card, panel) {
  await openSearch(card)
  await card.dispatch({ type: 'openMore', panel })
  await settle()
  return card.render()
}

function rowNamed(nodes, name) {
  const row = nodes.find(node => node.props?.className === 'dsa-more-row' && textOf(node).includes(name))
  assert.ok(row, `the panel has a row for ${name}; rendered: ${textOf(nodes).slice(-900)}`)
  return row
}

async function clickConfirmed(card, label, confirmLabel, scope = null) {
  const trigger = buttonIn(scope ?? card.render(), label)
  assert.ok(trigger, `the panel offers ${label}`)
  await trigger.props.onClick()
  const confirm = buttonIn(card.render(), confirmLabel)
  assert.ok(confirm, `${label} asks for ${confirmLabel}; rendered: ${textOf(card.render()).slice(-1200)}`)
  await confirm.props.onClick()
  return card.render()
}

test('task-context evidence remains reachable without a global menu entry', async () => {
  const card = await panelHarness()
  await card.dispatch({ type: 'openMore', panel: 'evidence' })
  assert.equal(card.model().more.panel, 'evidence')
})

test('manual automation setup is not exposed in the Rail or inspector search', async () => {
  const card = await panelHarness()
  const nodes = await openSearch(card)
  assert.equal(nodes.some(node => node.props?.['aria-label'] === '自动化规则'), false)
  assertRemovedMenuControls(nodes)
  await card.dispatch({ type: 'openMore', panel: 'automations' })
  assert.equal(card.model().more?.panel ?? null, null)
})

test('task detail leads with a plain conclusion, actions and deliverables', async () => {
  const run = {
    id: 'run-plain', title: 'This run is phase 2 of 3: 核查 trpc/trpc 的 PR 待办 Phase objective: 从现有 GitHub 会话确认账号',
    goal: 'This run is phase 2 of 3: 核查 trpc/trpc 的 PR 待办 Phase objective',
    status: 'completed', phaseIndex: 1,
    phases: [{ id: 'p1', status: 'completed' }, { id: 'p2', status: 'completed' }, { id: 'p3', status: 'completed' }],
    subtasks: Array.from({ length: 6 }, (_, index) => ({ id: `s${index}`, title: `工作线 ${index + 1}`, status: 'completed' })),
    output: '# trpc/trpc PR 待核查\n\n**优先处理 [PR #8204](https://github.com/trpc/trpc/pull/8204) 的 CI 失败。**\n\n### 需要处理的事项\n- 登录 GitHub 后重跑 CI\n- 下一步：回复评审意见\n',
    artifacts: [{ name: '这是一个 Worker 工具链继承验收。请只在指定目录读取输入并生成报告。', href: '/work/a/report.md' }],
  }
  const card = await panelHarness({ detail: run, workbench: { runs: [run], goals: [], inbox: [], projects: [] } })
  const nodes = card.render()
  const detailHead = nodes.find(node => node.props?.className === 'dsa-run-detail-head')
  const detailCard = nodes.find(node => node.props?.['data-flow-detail'] === 'run')
  assert.ok(detailCard, 'the run detail renders as an inline conversation card')
  const heading = [...walkTree(detailCard)].find(node => node.props?.className === 'dsa-flow-detail-copy')
  assert.ok(heading)
  assert.ok(textOf(heading).includes('核查 trpc/trpc 的 PR 待办'))
  assert.equal(textOf(heading).includes('Phase objective'), false)
  assert.equal([...walkTree(detailHead)].some(node => node.type === 'h2'), false, 'the detail body does not repeat the rail title')
  assert.ok(textOf(nodes).includes('第 1 步 · 已完成'), 'phase status stays visible in the detail body')
  assert.ok(textOf(nodes).includes('当前第 2 阶段，共 3 阶段；已完成 3 阶段'))
  assert.ok(textOf(nodes).includes('结论'))
  assert.ok(textOf(nodes).includes('优先处理：') && textOf(nodes).includes('PR #8204') && textOf(nodes).includes('CI 失败'))
  assert.ok(nodes.some(node => node.type === 'a' && node.props?.href === 'https://github.com/trpc/trpc/pull/8204'))
  assert.ok(textOf(nodes).includes('下一步'))
  const actionList = nodes.find(node => node.props?.className === 'dsa-run-action-list')
  assert.equal([...walkTree(actionList)].filter(node => node.type === 'li').length, 2, 'distinct next steps are kept without repeating the conclusion')
  assert.ok(textOf(nodes).includes('登录 GitHub 后重跑 CI'))
  assert.ok(textOf(nodes).includes('下一步：回复评审意见'))
  assert.ok(textOf(nodes).includes('交付文件'))
  assert.ok(textOf(nodes).includes('核查 trpc/trpc 的 PR 待办报告'))
  assert.equal(textOf(nodes).includes('这是一个 Worker 工具链继承验收'), false, 'artifact labels summarize prompt-like names')
  const technical = nodes.find(node => node.props?.className === 'dsa-run-technical')
  assert.ok(technical)
  assert.equal(technical.props.open, undefined, 'technical details start collapsed')
  assert.ok(nodes.some(node => node.type === 'button' && (node.children ?? []).includes('查看任务拆解')))
})

test('failed runs never claim completion when no report exists', async () => {
  const card = await panelHarness({ detail: { id: 'run-failed', goal: '失败任务', status: 'failed' }, workbench: { runs: [], goals: [], inbox: [] } })
  const text = textOf(card.render())
  assert.ok(text.includes('任务未完成，请查看技术详情。'))
  assert.equal(text.includes('任务已完成'), false)
})

test('task detail builds plan preview from run.subtasks and shows blockers, warnings and cost', async () => {
  const originalFetch = globalThis.fetch
  const requests = []
  const run = {
    id: 'run-1', goal: '准备发布', status: 'completed', parentSessionId: 'chat-a', project: '/work/a',
    subtasks: [
      { id: 'draft', title: '起草', model: 'test/model', inputTokens: 100, outputTokens: 50, capabilities: ['analysis'] },
      { id: 'review', title: '复核', model: 'test/model', dependsOn: ['draft'], inputTokens: 80, outputTokens: 40 },
    ],
  }
  globalThis.fetch = async (route, options = {}) => {
    requests.push({ route, body: JSON.parse(options.body) })
    return jsonResponse({
      status: 'blocked', sideEffects: 'none', executionStarted: false,
      issues: [
        { severity: 'block', code: 'pricing_missing', message: '缺少模型价格' },
        { severity: 'warning', code: 'budget_unverified', message: '预算尚未核验' },
      ],
      estimate: { modelCalls: 2, tokens: { total: 270 }, cost: { complete: false, totalMicros: null, currency: 'CNY', unpriced: ['test/model'] } },
      dag: { tasks: [{ id: 'draft', title: '起草' }, { id: 'review', title: '复核', dependsOn: ['draft'] }] },
    })
  }
  try {
    const card = await panelHarness({ detail: run, workbench: { runs: [run], goals: [], inbox: [] } })
    let nodes = card.render()
    const preview = nodes.find(node => node.type === 'button' && (node.children ?? []).includes('查看任务拆解'))
    assert.ok(preview, 'current task detail offers plan preview')
    await preview.props.onClick()
    assert.equal(requests[0].route, '/superagent/api/console/plan-preview')
    assert.equal(requests[0].body.action, 'preview')
    assert.equal(requests[0].body.workspace, '/work/a')
    assert.deepEqual(requests[0].body.plan.subtasks.map(task => task.id), ['draft', 'review'])
    assert.deepEqual(requests[0].body.plan.subtasks[1].dependsOn, ['draft'])
    assert.equal(requests[0].body.plan.subtasks[0].inputTokens, 100)
    assert.ok(requests[0].body.capabilities.includes('model.test/model'))
    nodes = card.render()
    assert.ok(nodes.some(node => (node.children ?? []).includes('阻塞：缺少模型价格')))
    assert.ok(nodes.some(node => (node.children ?? []).includes('警告：预算尚未核验')))
    assert.ok(nodes.some(node => (node.children ?? []).includes('未定价模型：test/model')))
    assert.ok(nodes.some(node => (node.children ?? []).includes('预计：2 次模型调用 · 270 tokens')))
    assert.ok(nodes.some(node => (node.children ?? []).includes('状态：blocked')))
  } finally {
    if (originalFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = originalFetch
  }
})

test('attention contract: task groups are ordered, accessible, and ungrouped stays collapsed with compact badges', async () => {
  const waiting = {
    id: 'goal-waiting', goal: '确认发布范围', title: '确认发布范围', status: 'needs-decision',
    ownerSessionId: 'chat-a', createdAt: '2026-11-28T01:00:00.000Z', phases: [],
    attention: [{ id: 'scope', question: '是否包含移动端？', options: ['包含', '不包含'] }],
  }
  const running = {
    id: 'goal-running', goal: '生成发布包', title: '生成发布包', status: 'running',
    ownerSessionId: 'chat-a', createdAt: '2026-11-28T02:00:00.000Z', phases: [],
  }
  const recent = {
    id: 'goal-recent', goal: '上周发布复盘', title: '上周发布复盘', status: 'completed', pinned: true,
    ownerSessionId: 'chat-a', createdAt: '2026-11-27T03:00:00.000Z', phases: [],
  }
  const ungrouped = {
    id: 'run-ungrouped', goal: '临时检查构建日志', status: 'paused', parentSessionId: 'chat-a',
    createdAt: '2026-11-28T04:00:00.000Z', phases: [],
  }
  const failed = {
    id: 'run-failed-badge', goal: '检查模型端点', status: 'failed', parentSessionId: 'chat-a',
    createdAt: '2026-11-28T05:00:00.000Z', phases: [], error: 'ECONNREFUSED 127.0.0.1:8080',
  }
  const card = await panelHarness({
    selectedGoalId: waiting.id,
    workbench: {
      projects: [{ cwd: '/work/a', name: '工作区 A' }],
      goals: [recent, running, waiting], runs: [ungrouped, failed],
      inbox: [{ id: 'inbox-unread', kind: 'decision', read: false, item: { id: 'scope', source: { runId: recent.id } } }],
    },
  }, { defaultRailOpen: true })
  const nodes = await openSearch(card)
  const group = label => nodes.find(node => (node.type === 'section' || node.props?.role === 'region')
    && node.props?.['aria-label'] === label)
  const labels = ['待我处理', '后台运行', '全部任务']
  const groups = labels.map(label => group(label))
  for (const [index, label] of labels.entries()) {
    assert.ok(groups[index], `the task list exposes an accessible ${label} group`)
  }
  assert.ok(groups[0] && groups[1] && groups[2]
    && nodes.indexOf(groups[0]) < nodes.indexOf(groups[1]) && nodes.indexOf(groups[1]) < nodes.indexOf(groups[2]),
  'attention, background work, and recent conversations render in priority order')
  assert.ok(textOf(groups[0]).includes('上周发布复盘'), 'a completed task with a pending inbox decision is classified as attention')

  const ungroupedDetails = nodes.find(node => node.type === 'details'
    && [...walkTree(node)].some(child => child.type === 'summary' && textOf(child).includes('未分组')))
  assert.ok(ungroupedDetails, 'older ungrouped work is available behind a 未分组 disclosure')
  assert.notEqual(ungroupedDetails.props.open, true, '未分组 starts collapsed')
  assert.ok(textOf(ungroupedDetails).includes('临时检查构建日志'))

  for (const label of ['置顶', '未读', '错误']) {
    assert.ok(nodes.some(node => node.props?.['aria-label'] === label), `the list renders a compact ${label} badge`)
  }
})

test('attention contract: task rows lead with one next step and one primary action', async () => {
  const run = {
    id: 'run-next-step', goal: '生成发布包', status: 'running', parentSessionId: 'chat-a',
    output: '下一步：核对发布清单。',
    phases: [
      { id: 'p1', title: '准备', status: 'completed' },
      { id: 'p2', title: '打包', status: 'completed' },
      { id: 'p3', title: '验证', status: 'running' },
      { id: 'p4', title: '交付', status: 'pending' },
    ],
  }
  const card = await panelHarness({ workbench: {
    projects: [{ cwd: '/work/a', name: '工作区 A' }], goals: [], runs: [run], inbox: [],
  } }, { defaultRailOpen: true })
  const nodes = await openSearch(card)
  const row = nodes.find(node => node.props?.className === 'dsa-rowitem dsa-task-row' && textOf(node).includes('生成发布包'))
  assert.ok(row)
  assert.match(textOf(row), /下一步：核对发布清单。/, 'the row states one concrete next step before status detail')
  const actions = [...walkTree(row)].filter(node => node.type === 'button' || node.props?.role === 'button')
  assert.equal(actions.length, 1, 'a collapsed task row has one primary action')
  assert.ok(textOf(actions[0]).includes('生成发布包') || actions[0].props?.['aria-label'], 'the primary action has an accessible name')
  const progress = [...walkTree(row)].find(node => node.props?.['aria-label'] === '2/4 个阶段已完成')
  assert.ok(progress, 'phase progress remains available as secondary metadata')
  assert.ok(textOf(row).indexOf('下一步：核对发布清单。') < textOf(row).indexOf('2/4'),
    'phase progress follows the next-step sentence')
})

test('attention contract: failed phases offer recovery and loaded-run recheck reloads the bound run', async () => {
  const failed = {
    id: 'run-recovery', goal: '修复失败阶段', status: 'failed', parentSessionId: 'chat-a',
    phases: [{ id: 'p1', title: '失败的验证阶段', status: 'failed' }],
  }
  const listCard = await panelHarness({ workbench: { goals: [], runs: [failed], inbox: [] } },
    { defaultRailOpen: true })
  const row = (await openSearch(listCard)).find(node => node.props?.className === 'dsa-rowitem dsa-task-row')
  assert.match(textOf(row), /下一步：处理失败阶段/)
  assert.match(textOf(row), /去处理/)

  const originalFetch = globalThis.fetch
  const requests = []
  globalThis.fetch = async route => {
    requests.push(String(route))
    return jsonResponse(failed)
  }
  try {
    const detailCard = await panelHarness({ detail: failed, workbench: { goals: [], runs: [failed], inbox: [] } })
    const alert = detailCard.render().find(node => node.props?.role === 'alert' && node.props?.['data-run-id'] === failed.id)
    const recheck = [...walkTree(alert)].find(node => node.type === 'button' && textOf(node) === '重新检查')
    assert.ok(recheck)
    await recheck.props.onClick()
    assert.ok(requests.some(route => route.includes('/runs/run-recovery')))
    assert.equal(detailCard.model().detail.id, failed.id)
  } finally {
    if (originalFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = originalFetch
  }
})

test('attention contract: default Home defers task lists to Rail search and never mounts a menu summary', async () => {
  const waiting = {
    id: 'goal-home-waiting', goal: '确认发布范围', title: '确认发布范围', status: 'needs-decision',
    ownerSessionId: 'chat-a', phases: [], attention: [{ id: 'scope', question: '是否包含移动端？', options: ['包含'] }],
  }
  const delivered = {
    id: 'run-home-delivery', goal: '生成发布包', status: 'completed', parentSessionId: 'chat-a', phases: [],
    artifacts: [{ name: '发布报告', href: '/work/a/release.md' }],
  }
  const card = await panelHarness({ workbench: {
    projects: [{ cwd: '/work/a', name: '工作区 A' }], goals: [waiting], runs: [delivered],
    inbox: [{ id: 'orphan-decision', kind: 'decision', title: '孤等待办需要确认', item: { id: 'd-orphan', question: '是否继续？' } }],
  } }, { defaultRailOpen: false })
  let nodes = card.render()
  assert.equal(nodes.filter(node => node.props?.id === 'decisionSummary').length, 0)
  assert.equal(nodes.filter(node => node?.type === 'button' && node.props?.className === 'dsa-task-title').length, 0)
  assert.equal(nodes.some(node => node.props?.['aria-label'] === '任务列表'), false)
  assert.equal(nodes.some(node => node.props?.className === 'dsa-task-home'), false)
  assert.equal(nodes.some(node => node.props?.className === 'dsa-dispatch-strip'), false)
  assert.equal(nodes.some(node => node.props?.className === 'dsa-phase-row'), false)
  assert.equal(nodes.some(node => String(node.props?.className ?? '').includes('dsa-task-receipt-card')), false)
  assert.equal(nodes.some(node => String(node.props?.className ?? '').includes('dsa-brandmark')), false)
  assert.equal(textOf(nodes).includes('确认发布范围'), false,
    'task copy waits behind Rail search')
  assert.equal(nodes.some(node => node.type === 'button' && node.children.includes('发布报告')), false,
    'another task’s artifact waits behind search')
  assert.equal(textOf(nodes).includes('孤等待办需要确认'), false, 'other tasks wait behind search')

  const advanced = ['产物库', '仓库知识', '待办中心', '通知设置', '能力与连接', '记忆中心',
    '屏幕与控制', '费用', '智能体设置', '设备', '分享', '市场', '云端 Worker']
  for (const label of advanced) assert.equal(nodes.some(node => node.props?.['aria-label'] === label), false)
  nodes.find(node => node.props?.['aria-label'] === '展开右侧栏').props.onClick()
  nodes = card.render()
  assert.ok(nodes.some(node => String(node.props?.className ?? '').includes('dsa-artifact-item')),
    'the latest artifact is available in the opt-in workbench, not Home')
  nodes = await openSearch(card)
  assert.equal(nodes.filter(node => node.props?.id === 'decisionSummary').length, 0,
    'search never mounts the removed current-task menu summary')
  assert.ok(textOf(nodes).includes('确认发布范围'))
  assert.ok(nodes.some(node => node.props?.['aria-label'] === '任务列表'))
  assertRemovedMenuControls(nodes)
})

test('attention contract: default home defers the latest artifact and loads all artifacts on demand', async () => {
  const runs = Array.from({ length: 8 }, (_, index) => ({
    id: `run-home-${index}`, goal: `交付任务 ${index + 1}`, status: 'completed', parentSessionId: 'chat-a',
    artifacts: [{ name: `报告 ${index + 1}.md`, href: `report-${index + 1}.md` }],
  }))
  const card = await panelHarness({ workbench: { goals: [], runs, inbox: [] } }, { defaultRailOpen: false })
  let nodes = card.render()
  assert.equal(nodes.filter(node => node.type === 'button' && node.props.className === 'dsa-decision-artifact-name').length, 0)
  nodes.find(node => node.props?.['aria-label'] === '展开右侧栏').props.onClick()
  nodes = card.render()
  const artifacts = nodes.filter(node => String(node.props?.className ?? '').includes('dsa-artifact-item'))
  assert.equal(artifacts.length, 6, 'the workbench initially shows six latest artifacts')
  const expand = nodes.find(node => node.type === 'button' && node.children.includes('展开全部'))
  assert.ok(expand, 'more than six artifacts can be expanded')
  expand.props.onClick()
  nodes = card.render()
  assert.equal(nodes.filter(node => String(node.props?.className ?? '').includes('dsa-artifact-item')).length, 8)
  nodes = await openSearch(card)
  assert.ok(nodes.some(node => node.props?.['aria-label'] === '任务列表'),
    'all artifacts remain reachable through search results and task details')
  assert.equal(nodes.filter(node => node.type === 'button' && node.props.className === 'dsa-decision-artifact-name').length, 0,
    'search does not mount the removed current-task artifact menu')
  assertRemovedMenuControls(nodes)
})

test('attention contract: run detail exposes selection and breadcrumb metadata with collapsed technical info', async () => {
  const run = {
    id: 'run-detail-context', title: '生成发布包', goal: '生成发布包', status: 'completed', parentSessionId: 'chat-a',
    phaseIndex: 1, project: '/work/a',
    phases: [
      { id: 'p1', title: '准备发布材料', status: 'completed' },
      { id: 'p2', title: '打包并验证', status: 'completed' },
      { id: 'p3', title: '交付发布包', status: 'completed' },
    ],
    output: '发布包已生成，验收证据已记录。',
  }
  const card = await panelHarness({ detail: run, workbench: {
    projects: [{ cwd: '/work/a', name: '工作区 A' }], goals: [], runs: [run], inbox: [],
  } })
  const nodes = card.render()
  const detail = nodes.find(node => node.props?.className === 'dsa-workbench-scroll dsa-run-detail')
  assert.ok(detail)
  const selected = [...walkTree(detail)].find(node => (node.props?.['aria-current'] === 'page'
    || node.props?.['data-current'] === true) && textOf(node).includes('生成发布包'))
  assert.ok(selected, 'the open run is marked as the selected task')

  const breadcrumb = [...walkTree(detail)].find(node => node.type === 'nav'
    && /面包屑|位置/.test(node.props?.['aria-label'] ?? '')
    && textOf(node).includes('生成发布包') && textOf(node).includes('打包并验证'))
  assert.ok(breadcrumb, 'the detail identifies the owning goal and current phase in breadcrumb metadata')

  const technical = [...walkTree(detail)].find(node => node.type === 'details'
    && [...walkTree(node)].some(child => child.type === 'summary' && /技术详情|运行信息/.test(textOf(child))))
  assert.ok(technical, 'run detail keeps technical information available')
  assert.notEqual(technical.props.open, true, 'technical information starts collapsed')
  assert.ok(textOf(technical).includes('原始目标'))
})

test('attention contract: run detail keeps acceptance evidence and phase-level recovery outside technical details', async () => {
  const run = {
    id: 'run-acceptance', goal: '生成发布包', status: 'partial', parentSessionId: 'chat-a',
    phases: [{ id: 'p1', title: '打包并验证', status: 'completed' }],
    artifacts: [{ name: '发布包.zip', href: '/work/a/release.zip' }, { name: '验收记录.md', href: '/work/a/acceptance.md' }],
    acceptance: { checks: [
      { id: 'check-1', text: '发布包可以解压', source: 'machine', ok: false, detail: '压缩包校验失败' },
      { id: 'check-2', text: '验收记录完整', source: 'machine', ok: true, detail: '退出码 0' },
    ] },
    attention: [{ id: 'review-package', question: '请验收这份发布包。', options: ['accept', 'retry', 'stop'] }],
  }
  const card = await panelHarness({ detail: run, workbench: {
    projects: [{ cwd: '/work/a', name: '工作区 A' }], goals: [], runs: [run], inbox: [],
  } })
  const nodes = card.render()
  const detail = nodes.find(node => node.props?.className === 'dsa-workbench-scroll dsa-run-detail')
  assert.ok(detail)
  const table = [...walkTree(detail)].find(node => node.type === 'table')
  assert.ok(table, 'acceptance is presented as a table rather than hidden technical records')
  assert.ok([...walkTree(table)].some(node => node.type === 'caption' && textOf(node) === '目标—产物—验收证据'))
  const headers = [...walkTree(table)].filter(node => node.type === 'th').map(textOf)
  for (const label of ['目标', '产物', '验收证据']) assert.ok(headers.includes(label), `the acceptance table has a ${label} column`)
  assert.equal([...walkTree(table)].filter(node => node.type === 'tbody').length, 1)
  assert.equal([...walkTree(table)].filter(node => node.type === 'tr').length, 3, 'each acceptance check gets one row')

  const accept = [...walkTree(detail)].find(node => node.type === 'button'
    && /(接受.*(整包|全部)|(整包|全部).*接受)/.test(`${node.props?.['aria-label'] ?? ''} ${textOf(node)}`))
  assert.ok(accept, 'the package can be accepted as a whole when review attention is open')
  const retries = [...walkTree(table)].filter(node => node.type === 'button'
    && textOf(node) === '重试本阶段')
  assert.equal(retries.length, run.acceptance.checks.length, 'each acceptance row exposes the same phase-level recovery')
  assert.equal(retries.some(node => /重试此项/.test(textOf(node))), false, 'the UI never promises an unsupported item-level retry')
  assert.match(textOf(detail), /重试会重新执行本阶段，并保留其他阶段的进度/u, 'the phase-level impact is disclosed before action')

  const technical = [...walkTree(detail)].find(node => node.type === 'details'
    && [...walkTree(node)].some(child => child.type === 'summary' && /技术详情|运行信息/.test(textOf(child))))
  assert.ok(technical)
  assert.equal([...walkTree(technical)].includes(table), false, 'acceptance evidence is not buried in technical details')

  const originalFetch = globalThis.fetch
  const requests = []
  globalThis.fetch = async (route, options = {}) => {
    requests.push({ route: String(route), body: options.body ? JSON.parse(options.body) : null })
    if (String(route).endsWith('/answer')) return jsonResponse({})
    if (String(route).includes('/workbench')) return jsonResponse({ sessionId: 'chat-a', runs: [], goals: [], inbox: [] })
    return jsonResponse({})
  }
  try {
    await retries[0].props.onClick()
    const answer = requests.find(request => request.route.endsWith('/answer'))
    assert.equal(answer.body.answer, 'retry')
    assert.match(answer.body.note, /发布包可以解压/u, 'the selected check is included as retry context')
    assert.equal(Object.hasOwn(answer.body, 'checkId'), false, 'the phase-level answer contract does not claim a checkId parameter')
  } finally {
    if (originalFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = originalFetch
  }
  const busyCard = await panelHarness({ detail: run, goalBusy: true, workbench: {
    projects: [{ cwd: '/work/a', name: '工作区 A' }], goals: [], runs: [run], inbox: [],
  } })
  const busyDetail = busyCard.render().find(node => node.props?.className === 'dsa-workbench-scroll dsa-run-detail')
  const busyTable = [...walkTree(busyDetail)].find(node => node.type === 'table')
  assert.ok([...walkTree(busyTable)].filter(node => node.type === 'button').every(node => node.props.disabled === true),
    'acceptance actions must be disabled while an answer request is in flight')
})

test('attention contract: run errors are bound alerts with plain-language recovery and deduplicated explanations', async () => {
  const modelError = 'ECONNREFUSED 127.0.0.1:8080'
  const sandboxError = 'spawn EPERM'
  const run = {
    id: 'run-error-contract', goal: '检查模型端点', status: 'failed', parentSessionId: 'chat-a', error: modelError,
    subtasks: [
      { index: 1, title: '连接模型', status: 'failed', error: modelError },
      { index: 2, title: '重试连接', status: 'failed', error: modelError },
      { index: 3, title: '启动校验进程', status: 'failed', error: sandboxError },
    ],
  }
  const card = await panelHarness({ detail: run, workbench: {
    projects: [{ cwd: '/work/a', name: '工作区 A' }], goals: [], runs: [run], inbox: [],
  } })
  const nodes = card.render()
  const alert = nodes.find(node => node.props?.role === 'alert' && node.props?.['data-run-id'] === run.id)
  assert.ok(alert, 'a failed run exposes a role=alert bound to its run id')
  const primary = disclosedTextOf(alert)
  assert.match(primary, /模型|接口/, 'the alert explains the failure in user language')
  assert.match(primary, /未创建任务|未开始|暂时/, 'the alert says what work was not completed')
  assert.doesNotMatch(primary, /ECONNREFUSED|127\.0\.0\.1|spawn EPERM/, 'raw diagnostics are not the primary explanation')

  const retry = [...walkTree(alert)].find(node => node.type === 'button' && /重新检查|重试|重新运行/.test(textOf(node)))
  const checkModel = [...walkTree(alert)].find(node => node.type === 'button' && /检查模型/.test(`${node.props?.['aria-label'] ?? ''} ${textOf(node)}`))
  assert.ok(retry, 'the alert offers retry')
  assert.equal(checkModel, undefined, 'model settings stay in the Host settings panel instead of a duplicate plugin action')

  const technical = [...walkTree(alert)].find(node => node.type === 'details'
    && [...walkTree(node)].some(child => child.type === 'summary' && /技术详情|错误详情/.test(textOf(child))))
  assert.ok(technical, 'raw error details remain available')
  assert.notEqual(technical.props.open, true, 'error technical details start collapsed')
  const allText = textOf(alert)
  assert.equal(allText.split(modelError).length - 1, 1, 'consecutive identical model explanations are deduplicated')
  assert.equal(allText.split(sandboxError).length - 1, 1, 'a distinct consecutive failure is retained')
})

test('attention contract: send failures stay bound to one message and merge consecutive retries', async () => {
  const originalFetch = globalThis.fetch
  let messageCalls = 0
  const messageBodies = []
  globalThis.fetch = async (route, options = {}) => {
    if (String(route).endsWith('/message')) {
      messageCalls += 1
      messageBodies.push(JSON.parse(options.body))
      throw Object.assign(new Error('ECONNREFUSED 127.0.0.1:8080'), { status: 502 })
    }
    return jsonResponse({})
  }
  try {
    const card = await panelHarness({}, { defaultRailOpen: false })
    await card.dispatch({ type: 'send', text: '整理发布材料' })
    let nodes = card.render()
    let alerts = nodes.filter(node => node.props?.role === 'alert' && node.props?.['data-message-id'])
    assert.equal(alerts.length, 1)
    const id = alerts[0].props['data-message-id']
    const compose = nodes.find(node => node.props?.className === 'dsa-compose-area')
    assert.ok(nodes.indexOf(alerts[0]) < nodes.findIndex(node => node.props?.className === 'dsa-composer'),
      'the recovery alert is inline above the composer, not behind a drawer')
    assert.match(textOf(compose), /消息暂未确认处理|暂时连不上超级智能体/u)
    assert.equal(nodes.some(node => node.props?.className === 'dsa-inspector-drawer'), false)
    assert.match(disclosedTextOf(alerts[0]), /消息暂未确认处理|暂时连不上超级智能体/)
    assert.match(disclosedTextOf(alerts[0]), /重试不会重复创建任务|请确认 DSH 已启动，然后重试/)
    assert.doesNotMatch(disclosedTextOf(alerts[0]), /ECONNREFUSED|127\.0\.0\.1/)
    assert.equal([...walkTree(alerts[0])].some(node => node.type === 'details'), false, 'technical errors are not mounted by default')
    assert.equal([...walkTree(alerts[0])].filter(node => node.type === 'button').length, 1,
      'the compact alert has exactly one action')

    await card.dispatch({ type: 'send', text: '整理发布材料' })
    nodes = card.render()
    alerts = nodes.filter(node => node.props?.role === 'alert' && node.props?.['data-message-id'])
    assert.equal(alerts.length, 1, 'consecutive identical send errors merge into one summary')
    assert.equal(alerts[0].props['data-message-id'], id, 'retry keeps the same idempotency identity')
    nodes = await openSearch(card)
    assert.equal(nodes.filter(node => node.props?.role === 'alert' && node.props?.['data-message-id']).length, 1,
      'opening search does not duplicate the send alert')
    assert.equal(nodes.some(node => node.props?.id === 'decisionSummary'), false,
      'the rail has no current-task summary that could repeat the send error')
    assert.equal(nodes.filter(node => node.type === 'button' && textOf(node) === '重试').length, 1,
      'there is one authoritative retry action')
    nodes.find(node => node.props?.['aria-label'] === '退出搜索').props.onClick()
    nodes = card.render()
    alerts = nodes.filter(node => node.props?.role === 'alert' && node.props?.['data-message-id'])
    const retry = [...walkTree(alerts[0])].find(node => node.type === 'button' && textOf(node) === '重试')
    assert.ok(retry)
    await retry.props.onClick()
    assert.equal(messageCalls, 3)
    assert.ok(messageBodies.every(body => body.id === id), 'all retries keep the original idempotency id')
    assert.ok(messageBodies.every(body => body.project === '/work/a'), 'retry keeps the original workspace payload')
    await card.dispatch({ type: 'selectProject', project: { cwd: '/work/b', name: '工作区 B' } })
    nodes = card.render()
    assert.equal(nodes.some(node => node.props?.role === 'alert' && node.props?.['data-message-id']), false,
      'changing workspace invalidates the old send-error context')
  } finally {
    if (originalFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = originalFetch
  }
})

test('attention contract: send recovery has no duplicate toast and successful retry removes the alert', async () => {
  const originalFetch = globalThis.fetch
  let messageCalls = 0
  globalThis.fetch = async route => {
    if (String(route).endsWith('/message')) {
      messageCalls += 1
      if (messageCalls !== 2) throw Object.assign(new Error('ECONNREFUSED 127.0.0.1:8080'), { status: 502 })
    }
    return jsonResponse({})
  }
  try {
    const card = await panelHarness({}, { defaultRailOpen: false })
    await card.dispatch({ type: 'send', text: '整理发布材料' })
    let nodes = card.render()
    let alerts = nodes.filter(node => node.props?.role === 'alert' && node.props?.['data-message-id'])
    assert.equal(alerts.length, 1, 'a failed send has one message-bound recovery alert')
    assert.equal([...walkTree(alerts[0])].filter(node => node.type === 'button' && textOf(node) === '重试').length, 1,
      'the alert exposes exactly one retry button')
    assert.equal(card.model().toast ?? null, null, 'the send failure does not create toast state')
    assert.equal(nodes.filter(node => node.props?.className === 'dsa-toast' && node.props?.role === 'status').length, 0,
      'the send failure does not render a duplicate toast')

    const retry = [...walkTree(alerts[0])].find(node => node.type === 'button' && textOf(node) === '重试')
    await retry.props.onClick()
    assert.equal(messageCalls, 2)
    nodes = card.render()
    alerts = nodes.filter(node => node.props?.role === 'alert' && node.props?.['data-message-id'])
    assert.equal(alerts.length, 0, 'a successful retry removes the recovery alert')
    assert.equal(nodes.filter(node => node.props?.className === 'dsa-toast' && node.props?.role === 'status').length, 0,
      'a successful retry leaves no toast')

    await card.dispatch({ type: 'toast', kind: 'ok', text: '非发送通知' })
    await card.dispatch({ type: 'send', text: '再次发送' })
    nodes = card.render()
    assert.equal(card.model().toast.text, '非发送通知', 'a send failure preserves unrelated toast state')
    assert.deepEqual(nodes.filter(node => node.props?.className === 'dsa-toast' && node.props?.role === 'status').map(textOf),
      ['非发送通知'], 'non-send toasts keep their normal rendering behavior')
  } finally {
    if (originalFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = originalFetch
  }
})

test('typing-only snapshots tolerate missing run and task data', async () => {
  const { exports } = await materialize()
  assert.deepEqual(exports.runActionItems(null), [])
  assert.deepEqual(exports.runActionItems(undefined), [])
  const snapshot = exports.currentTaskSnapshot({
    typing: true, messages: [], runs: [], goals: [],
    workbench: { runs: [], goals: [], inbox: [] },
  })
  assert.equal(snapshot.run, null)
  assert.equal(snapshot.task, null)
  assert.equal(snapshot.nextStep, '正在执行，有结果会通知你。')
  assert.equal(snapshot.status, '无需处理 · 执行中')
})

test('retry keeps the plugin mounted when typing arrives before the workbench run', async () => {
  const originalFetch = globalThis.fetch
  const retryResponse = deferred()
  let messageCalls = 0
  const bodies = []
  globalThis.fetch = async (route, options = {}) => {
    const url = String(route)
    if (url.endsWith('/message')) {
      messageCalls += 1
      bodies.push(JSON.parse(options.body))
      if (messageCalls === 1) throw Object.assign(new Error('ECONNREFUSED 127.0.0.1:8080'), { status: 502 })
      if (messageCalls === 2) return retryResponse.promise
      return jsonResponse({})
    }
    if (url.endsWith('/router')) return jsonResponse({ revision: 0, messages: [], facts: [], pending: 1 })
    if (url.includes('/workbench')) return jsonResponse({ sessionId: 'chat-a', runs: [], goals: [], inbox: [] })
    return jsonResponse({})
  }
  try {
    const { exports } = await materialize()
    const card = await panelHarness({}, { defaultRailOpen: false })
    await card.dispatch({ type: 'send', text: '整理发布材料' })
    let nodes = card.render()
    const retry = [...walkTree(nodes)].find(node => node.type === 'button' && textOf(node) === '重试')
    assert.ok(retry)
    const retrying = retry.props.onClick()
    assert.equal(card.model().sending, true)

    // Host session frames can settle before the independent workbench refresh.
    const typingModel = exports.applySessionEvent(card.model(), { type: 'turn/start' })
    assert.doesNotThrow(() => card.setModel(typingModel), 'typing without a run must not crash the plugin root')
    nodes = card.render()
    assert.ok(nodes.some(node => node.props?.className === 'dsa-root'))
    assert.equal(exports.currentTaskSnapshot(card.model()).nextStep, '正在执行，有结果会通知你。')

    retryResponse.resolve({ ok: true, status: 200, json: async () => ({}) })
    await retrying
    assert.equal(messageCalls, 2)
    assert.equal(bodies[0].id, bodies[1].id, 'retry preserves the message identity')
    assert.equal(card.model().sendError, null)

    const run = { id: 'run-late', goal: '整理发布材料', status: 'running', parentSessionId: 'chat-a',
      output: '下一步：核对最终交付物' }
    assert.doesNotThrow(() => card.setModel({ ...card.model(), typing: true,
      workbench: { ...card.model().workbench, runs: [run] } }), 'a late run must render on the same mounted panel')
    nodes = card.render()
    assert.ok(nodes.some(node => node.props?.className === 'dsa-root'))
    const lateSnapshot = exports.currentTaskSnapshot(card.model())
    assert.equal(lateSnapshot.run.id, 'run-late')
    assert.equal(lateSnapshot.nextStep, '下一步：核对最终交付物')
    assert.doesNotThrow(() => card.setModel({ ...card.model(), typing: false }))
    assert.ok(card.render().some(node => node.props?.className === 'dsa-root'),
      'the retry and out-of-order updates leave the plugin mounted')
  } finally {
    if (originalFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = originalFetch
  }
})

test('attention contract: a stale send failure cannot repopulate the error card after workspace change', async () => {
  const originalFetch = globalThis.fetch
  const pending = deferred()
  globalThis.fetch = async route => String(route).endsWith('/message') ? pending.promise : jsonResponse({})
  try {
    const card = await panelHarness({ project: { cwd: '/work/a', name: '工作区 A' } }, { defaultRailOpen: false })
    const sending = card.dispatch({ type: 'send', text: '旧工作区消息' })
    await card.dispatch({ type: 'selectProject', project: { cwd: '/work/b', name: '工作区 B' } })
    assert.equal(card.model().sending, false, 'leaving a send context clears its pending indicator')
    await card.dispatch({ type: 'selectProject', project: { cwd: '/work/a', name: '工作区 A' } })
    pending.reject(Object.assign(new Error('ECONNREFUSED 127.0.0.1:8080'), { status: 502 }))
    await sending
    assert.equal(card.render().some(node => node.props?.role === 'alert' && node.props?.['data-message-id']), false,
      'an obsolete failure stays bound to its original workspace')
  } finally {
    if (originalFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = originalFetch
  }
})

test('attention contract: worker breadcrumb uses the worker phase and recovered errors stay out of alerts', async () => {
  const run = {
    id: 'run-worker-phase', goal: '阶段目标', status: 'running', parentSessionId: 'chat-a', phaseIndex: 1,
    phases: [{ id: 'p1', title: '第一阶段', status: 'completed' }, { id: 'p2', title: '第二阶段', status: 'running' }],
    subtasks: [{ childId: 'child-1', phaseId: 'p1', title: '第一阶段子任务', status: 'completed', error: 'old recovered error' }],
  }
  const card = await panelHarness({
    detail: run,
    workerSession: { id: 'child-1', runId: run.id, title: '第一阶段子任务', transcript: { messages: [] } },
    workbench: { goals: [], runs: [run], inbox: [] },
  })
  const detail = card.render().find(node => node.props?.className === 'dsa-workbench-scroll dsa-run-detail')
  assert.ok(detail)
  const breadcrumb = [...walkTree(detail)].find(node => node.type === 'nav' && node.props?.['aria-label'] === '面包屑')
  assert.ok(textOf(breadcrumb).includes('第一阶段'))
  assert.equal(textOf(breadcrumb).includes('第二阶段'), false)
  assert.equal([...walkTree(detail)].some(node => node.props?.role === 'alert'), false, 'recovered subtask errors do not raise a current alert')
  const completedCard = await panelHarness({
    detail: { ...run, status: 'completed', subtasks: [{ ...run.subtasks[0], status: 'failed', error: 'historical failed subtask' }] },
    workbench: { goals: [], runs: [run], inbox: [] },
  })
  assert.equal(completedCard.render().some(node => node.props?.role === 'alert' && node.props?.['data-run-id'] === run.id), false,
    'completed runs keep historical subtask errors out of the current alert surface')
})

test('attention contract: visible task terminology uses the conversation goal phase subtask and delivery vocabulary', async () => {
  const goal = {
    id: 'goal-terms', goal: '发布目标', title: '发布目标', status: 'running', ownerSessionId: 'chat-a',
    phases: [{ id: 'p1', title: '准备阶段', status: 'completed' }],
  }
  const listCard = await panelHarness({ selectedGoalId: goal.id, workbench: {
    projects: [{ cwd: '/work/a', name: '工作区 A' }], goals: [goal], runs: [], inbox: [],
  } })
  const listNodes = listCard.render()
  assert.equal(disclosedTextOf(listNodes).includes('工作线'), false, 'the task list does not call work 工作线')

  const run = {
    id: 'run-terms', goal: '发布目标', status: 'running', parentSessionId: 'chat-a',
    phases: [{ id: 'p1', title: '准备阶段', status: 'completed' }, { id: 'p2', title: '交付阶段', status: 'running' }],
    subtasks: [{ index: 1, title: '生成交付文件', status: 'running', childId: 'child-1' }],
    artifacts: [{ name: '发布报告.md', href: '/work/a/report.md' }],
  }
  const detailCard = await panelHarness({ detail: run, workbench: {
    projects: [{ cwd: '/work/a', name: '工作区 A' }], goals: [], runs: [run], inbox: [],
  } })
  const detailNodes = detailCard.render()
  const detail = detailNodes.find(node => node.props?.className === 'dsa-workbench-scroll dsa-run-detail')
  assert.ok(detail)
  const technical = [...walkTree(detail)].find(node => node.type === 'details'
    && [...walkTree(node)].some(child => child.type === 'summary' && /技术详情|运行信息/.test(textOf(child))))
  assert.ok(technical)
  assert.doesNotMatch(textOf(technical), /工作线/, 'expanded technical copy uses the same user-facing hierarchy')
  assert.equal(disclosedTextOf(detailNodes).includes('工作线'), false)

  const vocabulary = `${disclosedTextOf(listNodes)} ${textOf(detail)}`
  for (const term of ['对话', '目标', '阶段', '子任务', '交付文件']) {
    assert.ok(vocabulary.includes(term), `task UI uses the term ${term}`)
  }
})

test('UI assembly: phase runs do not duplicate the goal in navigation or task groups', async () => {
  const goal = {
    id: 'goal-one', title: '统一发布目标', goal: '统一发布目标', status: 'running', ownerSessionId: 'chat-a',
    phases: [{ id: 'p1', title: '准备', status: 'completed', runId: 'run-phase' }],
  }
  const run = { id: 'run-phase', goalId: goal.id, goal: '阶段执行', status: 'completed', parentSessionId: 'chat-a' }
  const card = await panelHarness({ workbench: { goals: [goal], runs: [run], inbox: [] } },
    { defaultRailOpen: true })
  let nodes = card.render()
  assert.equal(nodes.filter(node => String(node.props?.className ?? '').includes('dsa-recent-item')).length, 1,
    `the rail has one entry for the goal and its phase run: ${nodes.filter(node => String(node.props?.className ?? '').includes('dsa-recent-item')).map(textOf).join(' | ')}`)
  nodes = await openSearch(card)
  assert.equal(nodes.filter(node => String(node.props?.className ?? '').includes('dsa-task-row')).length, 1,
    'the task list has one row for the goal and its phase run')
})

test('UI assembly: completed tasks stay in recent navigation while task sessions stay out of SessionHome', async () => {
  const completedRun = { id: 'run-completed', goal: '已完成发布', status: 'completed', parentSessionId: 'chat-a', createdAt: '2026-11-28T08:00:00.000Z' }
  const unrelatedSession = { sessionId: 'chat-other', title: '独立对话', updatedAt: '2026-11-28T09:00:00.000Z' }
  const card = await panelHarness({ workbench: {
    goals: [], runs: [completedRun], sessions: [unrelatedSession, { sessionId: 'chat-a', title: '已完成发布' }], inbox: [],
  } }, { defaultRailOpen: true })
  const nodes = card.render()
  const recentTasks = nodes.find(node => node.type === 'section' && node.props?.['aria-label'] === '最近任务')
  const recentSessions = nodes.find(node => node.props?.className === 'dsa-session-grid')
  assert.ok(recentTasks, 'completed tasks have their own navigation bucket')
  assert.equal([...walkTree(recentTasks)].filter(node => String(node.props?.className ?? '').includes('dsa-recent-item')).length, 1)
  assert.match(textOf(recentTasks), /已完成发布/u)
  assert.ok(recentSessions, 'independent sessions remain available')
  assert.match(textOf(recentSessions), /独立对话/u)
  assert.doesNotMatch(textOf(recentSessions), /已完成发布/u, 'the task-owned session is available only in task navigation')

  card.setModel({ ...card.model(), messages: [{ id: 'owned-active', role: 'assistant', text: '已完成发布' }] })
  const activeRecentSessions = card.render().find(node => node.props?.className === 'dsa-session-grid')
  assert.match(textOf(activeRecentSessions), /独立对话/u)
  assert.equal([...walkTree(activeRecentSessions)].filter(node => node.props?.['data-session-id'] === 'chat-a').length, 0,
    'the active task transcript cannot be re-added to SessionHome')
})

test('UI assembly: empty attention records do not create a false waiting state', async () => {
  const goal = {
    id: 'goal-quiet', title: '后台整理', goal: '后台整理', status: 'running', ownerSessionId: 'chat-a', phases: [],
    attention: [{ id: 'quiet', question: '', options: [] }],
  }
  const card = await panelHarness({ workbench: { goals: [goal], runs: [], inbox: [] } },
    { defaultRailOpen: true })
  const nodes = await openSearch(card)
  assert.equal(textOf(nodes).includes('需要处理'), false, 'an empty attention record is not a decision')
  assert.equal(textOf(nodes).includes('进行中'), true, 'the real running state remains visible')
})

test('UI assembly: goal acceptance decisions enable the run acceptance actions', async () => {
  const goal = {
    id: 'goal-accept', title: '发布包验收', goal: '发布包验收', status: 'needs-decision', ownerSessionId: 'chat-a',
    phases: [{ id: 'p1', title: '打包', status: 'completed', runId: 'run-accept' }],
    decisions: [{ id: 'd-accept', kind: 'verification-conflict', phaseId: 'p1', question: '是否接受发布包？', options: ['accept', 'retry'] }],
  }
  const run = {
    id: 'run-accept', goalId: goal.id, goal: '发布包验收', status: 'partial', parentSessionId: 'chat-a', phaseId: 'p1',
    artifacts: [{ name: '发布包.zip', href: '/work/a/release.zip' }],
    acceptance: { checks: [{ id: 'c1', text: '压缩包完整', ok: true }] },
  }
  const card = await panelHarness({ detail: run, workbench: { goals: [goal], runs: [run], inbox: [] } })
  const accept = [...walkTree(card.render())].find(node => node.type === 'button' && textOf(node) === '接受整包')
  assert.ok(accept)
  assert.notEqual(accept.props.disabled, true, 'a real goal decision keeps acceptance enabled')
  const originalFetch = globalThis.fetch
  const requests = []
  globalThis.fetch = async (route, options = {}) => {
    requests.push({ route: String(route), body: options.body ? JSON.parse(options.body) : null })
    if (String(route).includes('/workbench')) return jsonResponse({ sessionId: 'chat-a', goals: [goal], runs: [run], inbox: [] })
    return jsonResponse({})
  }
  try {
    await accept.props.onClick()
    const answer = requests.find(request => request.route.includes('/goals/goal-accept/answer'))
    assert.ok(answer, 'acceptance submits through the existing goal decision API')
    assert.equal(answer.body.answer, 'accept')
    assert.equal(answer.body.decisionId, 'd-accept')
  } finally {
    if (originalFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = originalFetch
  }
})

test('UI assembly: planner failures use Chinese recovery copy', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async route => {
    if (String(route).endsWith('/message')) throw new Error('planner request failed: model timeout')
    return jsonResponse({})
  }
  try {
    const card = await panelHarness({}, { defaultRailOpen: false })
    await card.dispatch({ type: 'send', text: '生成发布计划' })
    const nodes = card.render()
    const alert = nodes.find(node => node.props?.role === 'alert' && node.props?.['data-message-id'])
    assert.ok(alert)
    assert.ok(nodes.indexOf(alert) < nodes.findIndex(node => node.props?.className === 'dsa-composer'),
      'planner recovery stays next to the composer')
    assert.match(disclosedTextOf(alert), /任务规划暂时失败/)
    assert.match(disclosedTextOf(alert), /重试不会重复创建任务|尚未创建新的执行任务/)
    assert.doesNotMatch(disclosedTextOf(alert), /planner request failed/)
  } finally {
    if (originalFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = originalFetch
  }
})

test('UI assembly: long task titles keep a two-line visual contract', async () => {
  const source = await readFile(clientPath, 'utf8')
  assert.match(source, /\.dsa-sidebar-task span\{[^}]*-webkit-line-clamp:2/u)
  assert.match(source, /\.dsa-overview-task-title\{[^}]*-webkit-line-clamp:2/u)
  assert.match(source, /\.dsa-task-label > span\{[^}]*-webkit-line-clamp:2/u)
  assert.equal(source.includes('text.length > 72'), true, 'title summarization no longer cuts at 32 characters')
})
