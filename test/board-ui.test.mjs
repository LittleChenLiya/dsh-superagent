import assert from 'node:assert/strict'
import fsp from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'

const boardHtml = await fsp.readFile(new URL('../public/board.html', import.meta.url), 'utf8')
const clientSource = await fsp.readFile(new URL('../lib/client.js', import.meta.url), 'utf8')
const boardStyle = boardHtml.match(/<style>([\s\S]*?)<\/style>/u)?.[1] ?? ''
const clientStyle = clientSource.match(/const CSS\s*=\s*`([\s\S]*?)`/u)?.[1] ?? ''
const inlineScripts = [...boardHtml.matchAll(/<script>([\s\S]*?)<\/script>/gu)]
assert.ok(inlineScripts.length > 0, 'board.html must contain its inline UI script')
const boardScript = inlineScripts.at(-1)[1]

class ClassList {
  constructor() { this.values = new Set() }
  add(...names) { for (const name of names) this.values.add(name) }
  remove(...names) { for (const name of names) this.values.delete(name) }
  contains(name) { return this.values.has(name) }
  toggle(name, force) {
    const on = force === undefined ? !this.values.has(name) : Boolean(force)
    if (on) this.values.add(name)
    else this.values.delete(name)
    return on
  }
}

class Element {
  constructor(tag = 'div', document = null) {
    this.tagName = tag.toUpperCase()
    this.document = document
    this.children = []
    this.dataset = {}
    this.style = {}
    this.classList = new ClassList()
    this.listeners = new Map()
    this.attributes = new Map()
    this.value = ''
    this.textContent = ''
    this.hidden = false
    this.disabled = false
    this.className = ''
    this._html = ''
    this.innerHTMLWrites = 0
  }
  get innerHTML() { return this._html }
  set innerHTML(value) {
    this._html = String(value)
    this.innerHTMLWrites += 1
  }
  addEventListener(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, [])
    this.listeners.get(type).push(listener)
  }
  append(...nodes) { this.children.push(...nodes) }
  appendChild(node) { this.children.push(node); return node }
  setAttribute(name, value) { this.attributes.set(name, String(value)) }
  getAttribute(name) { return this.attributes.get(name) ?? null }
  querySelector() { return null }
  querySelectorAll() { return [] }
  focus() { if (this.document) this.document.activeElement = this }
  blur() { if (this.document?.activeElement === this) this.document.activeElement = null }
  scrollIntoView() {}
  contains(node) { return node === this || this.children.includes(node) }
}

function fakeDocument(ids = []) {
  const elements = new Map()
  const document = {
    activeElement: null,
    body: new Element('body'),
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, new Element('div', document))
      return elements.get(id)
    },
    createElement(tag) { return new Element(tag, document) },
    querySelector() { return null },
    querySelectorAll() { return [] },
    addEventListener() {},
  }
  for (const id of ids) document.getElementById(id)
  return document
}

function storage(initial = {}) {
  const values = new Map(Object.entries(initial))
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
  }
}

class FakeEventSource {
  static CLOSED = 2
  constructor(url) {
    this.url = url
    this.readyState = 1
    this.listeners = new Map()
  }
  addEventListener(type, listener) { this.listeners.set(type, listener) }
  close() { this.readyState = FakeEventSource.CLOSED }
}

function loadBoard() {
  const bootAt = boardScript.lastIndexOf('\n  boot();')
  const closeAt = boardScript.lastIndexOf('})();')
  assert.ok(bootAt > 0 && closeAt > bootAt, 'board.html must keep boot() inside its IIFE')
  const exported = [
    'state', 'renderRunList', 'renderDetailIfNeeded', 'renderDetail', 'cardHtml',
    'errorBlock', 'actionButton', 'applySnapshot', 'renderInbox',
  ].join(', ')
  const testableScript = `${boardScript.slice(0, bootAt)}
  globalThis.__boardUI = { ${exported} };
${boardScript.slice(closeAt)}`

  const document = fakeDocument([
    'gate', 'shell', 'gate-err', 'gate-token', 'toast', 'inbox', 'tpl-grid',
    'tpl-form-panel', 'tpl-form-title', 'tpl-purpose', 'tpl-fields', 'tpl-start',
    'tpl-note', 'modal-title', 'modal-body', 'modal', 'run-list', 'run-count',
    'detail', 'inbox-count', 'conn', 'conn-text',
  ])
  const location = { href: 'http://127.0.0.1/', search: '', pathname: '/' }
  const context = {
    document,
    window: { location, innerWidth: 1280 },
    location,
    history: { replaceState() {} },
    URL,
    URLSearchParams,
    CSS: { escape: value => String(value).replace(/["\\]/g, '\\$&') },
    sessionStorage: storage(),
    localStorage: storage(),
    navigator: {},
    console,
    EventSource: FakeEventSource,
    fetch: () => new Promise(() => {}),
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
    confirm: () => true,
  }
  vm.createContext(context)
  vm.runInContext(testableScript, context, { filename: 'public/board.html' })
  return { ui: context.__boardUI, document, context }
}

function runFixture(overrides = {}) {
  return {
    id: 'run-1',
    goal: '整理发布材料',
    status: 'failed',
    statusLabel: '失败',
    active: false,
    createdAt: '2026-11-28T08:00:00.000Z',
    finishedAt: '2026-11-28T08:10:00.000Z',
    elapsedMs: 600_000,
    tokens: 1200,
    cost: { text: '¥0.12' },
    counts: { completed: 1, total: 3 },
    attentionCount: 0,
    subtasks: [],
    ...overrides,
  }
}

function subtaskFixture(overrides = {}) {
  return {
    key: 'w1',
    index: 1,
    title: '生成发布说明',
    status: 'completed',
    statusLabel: '已完成',
    dependsOn: [],
    waitingOn: [],
    ...overrides,
  }
}

function cssRules(css) {
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/gu)].map(match => ({
    selector: match[1].trim(),
    body: match[2],
  }))
}

function undersizedStatusMetadata(css) {
  const found = []
  for (const rule of cssRules(css)) {
    if (!/(?:status|meta|time|badge|receipt|count)/iu.test(rule.selector)) continue
    for (const match of rule.body.matchAll(/font-size:\s*([\d.]+)px/giu)) {
      if (Number(match[1]) < 11) found.push(`${rule.selector} -> ${match[1]}px`)
    }
  }
  return found
}

function collapsedDetails(html) {
  return [...html.matchAll(/<details\b([^>]*)>/giu)].every(match => !/\bopen(?:\s|=|>)/iu.test(match[0]))
}

test('sidebar groups 待我处理, 后台运行 and 最近会话 in order with 未分组 collapsed', () => {
  const { ui, document } = loadBoard()
  const runs = [
    runFixture({ id: 'recent', goal: '最近完成', status: 'completed', counts: { completed: 3, total: 3 } }),
    runFixture({ id: 'ungrouped', goal: '没有归属的会话', sessionId: null, group: null }),
    runFixture({ id: 'background', goal: '后台执行', status: 'running', active: true }),
    runFixture({ id: 'attention', goal: '等待决策', attentionCount: 1 }),
  ]
  ui.state.snapshot = { runs, capabilities: { answer: true } }
  ui.state.selectedRunId = 'attention'
  ui.renderRunList()

  const html = document.getElementById('run-list').innerHTML
  const attentionAt = html.indexOf('待我处理')
  const backgroundAt = html.indexOf('后台运行')
  const recentAt = html.indexOf('最近会话')
  assert.ok(attentionAt >= 0, 'the sidebar must expose a 待我处理 group')
  assert.ok(backgroundAt > attentionAt, '后台运行 must follow 待我处理')
  assert.ok(recentAt > backgroundAt, '最近会话 must follow 后台运行')

  const ungroupedAt = html.indexOf('未分组')
  assert.ok(ungroupedAt >= 0, 'the sidebar must keep uncategorised sessions in 未分组')
  const ungroupedCardAt = html.indexOf('data-run="ungrouped"')
  const detailsAt = html.lastIndexOf('<details', ungroupedCardAt)
  const detailsEnd = html.indexOf('</details>', ungroupedCardAt)
  assert.ok(detailsAt >= 0 && detailsEnd > detailsAt, '未分组 must be a disclosure section')
  const openTag = html.slice(detailsAt, html.indexOf('>', detailsAt) + 1)
  assert.doesNotMatch(openTag, /\bopen(?:\s|=|>)/iu, '未分组 must start collapsed')
  assert.match(html.slice(detailsAt, detailsEnd), /data-run="ungrouped"/u)
  assert.equal((html.match(/data-run="ungrouped"/gu) ?? []).length, 1, 'an ungrouped run must not be duplicated')
})

test('production runs without grouping fields still appear in the priority buckets', () => {
  const { ui, document } = loadBoard()
  const runs = [
    runFixture({ id: 'recent', goal: '最近完成', status: 'completed', counts: { completed: 3, total: 3 } }),
    runFixture({ id: 'background', goal: '后台执行', status: 'running', active: true }),
    runFixture({ id: 'attention', goal: '等待决策', attentionCount: 1 }),
  ]
  ui.state.snapshot = { runs, capabilities: { answer: true } }
  ui.state.selectedRunId = 'attention'
  ui.renderRunList()
  const html = document.getElementById('run-list').innerHTML
  assert.ok(html.indexOf('待我处理') < html.indexOf('后台运行'))
  assert.ok(html.indexOf('后台运行') < html.indexOf('最近会话'))
  assert.match(html, /data-run="attention"/u)
  assert.match(html, /data-run="background"/u)
  assert.match(html, /data-run="recent"/u)
  assert.match(html, /<details class="ungrouped"(?:\s[^>]*)?>/u, 'missing optional grouping metadata stays available behind 未分组')
  for (const id of ['attention', 'background', 'recent']) {
    assert.equal((html.match(new RegExp(`data-run="${id}"`, 'gu')) ?? []).length, 1, `${id} is rendered once`)
  }
})

test('completed runs with historical failed-subtask explanations are not current attention', () => {
  const { ui, document } = loadBoard()
  const completed = runFixture({
    id: 'completed-historical-failure', goal: '已完成但留有历史失败说明', status: 'completed',
    explanation: { code: 'failed', title: '历史子任务失败', what: '这条说明已经处理完成。' },
  })
  ui.state.snapshot = { runs: [completed], capabilities: { answer: true } }
  ui.state.selectedRunId = completed.id
  ui.renderRunList()
  const html = document.getElementById('run-list').innerHTML
  assert.match(html, /最近会话/u)
  assert.doesNotMatch(html, /待我处理/u)
  ui.applySnapshot(ui.state.snapshot)
  assert.match(document.getElementById('home-attention').innerHTML, /现在没有待你处理的事/u)
})

test('board home leads with attention and recent report previews', async () => {
  const { ui, document } = loadBoard()
  const runs = [
    runFixture({ id: 'attention', goal: '等待决策', attentionCount: 1 }),
    runFixture({ id: 'done', goal: '已完成发布', status: 'completed', finishedAt: '2026-11-28T08:10:00.000Z' }),
  ]
  ui.state.snapshot = { runs, capabilities: { answer: true } }
  ui.state.selectedRunId = 'attention'
  ui.applySnapshot(ui.state.snapshot)
  assert.match(document.getElementById('home-attention').innerHTML, /等待决策/u)
  assert.match(document.getElementById('home-delivery').innerHTML, /预览报告/u)
  assert.match(document.getElementById('home-delivery').innerHTML, /已完成发布/u)
})

test('conversation home and resident rightbar use the TRAE column contract', () => {
  assert.match(clientStyle, /\.dsa-body\[data-rail=open\]\{[^}]*grid-template-columns:minmax\(0,1fr\) (?:420px|clamp\(300px,32%,420px\))/u)
  assert.match(clientStyle, /\.dsa-main \.dsa-flow\{[^}]*width:min\(760px,calc\(100% - 32px\)\)/u)
  assert.match(clientStyle, /\.dsa-main \.dsa-chat-home\{[^}]*width:min\(760px,calc\(100% - 32px\)\)/u)
  assert.doesNotMatch(clientStyle, /176px/u, 'no empty inner rightbar column remains')
  assert.match(clientSource, /超级智能体的工作台/u)
})

test('run cards lead with one next step and primary action while phase progress stays secondary', () => {
  const { ui, document } = loadBoard()
  const run = runFixture({
    attentionCount: 1,
    explanation: {
      code: 'failed',
      title: '发布说明还未生成',
      what: '先补全版本号，再继续发布。',
      why: '版本号缺失。',
      action: { kind: 'retry', label: '重试失败步骤' },
    },
    subtasks: [
      subtaskFixture({ key: 'w1', status: 'completed' }),
      subtaskFixture({ key: 'w2', index: 2, status: 'failed' }),
      subtaskFixture({ key: 'w3', index: 3, status: 'waiting' }),
    ],
  })
  ui.state.snapshot = { runs: [run], capabilities: { answer: true } }
  ui.state.selectedRunId = run.id
  ui.renderRunList()

  const html = document.getElementById('run-list').innerHTML
  const nextStepAt = html.indexOf('下一步')
  const actionAt = html.indexOf('重试失败步骤')
  const progressAt = html.indexOf('阶段')
  assert.ok(nextStepAt >= 0, 'a blocked run card must state its next step')
  assert.ok(actionAt > nextStepAt, 'the next step must expose its primary action')
  assert.ok(progressAt > actionAt, 'phase progress must remain secondary to the action')
  assert.match(html, /阶段[^<]*1\s*\/\s*3/u)

  const buttonTags = [...html.matchAll(/<button\b[^>]*>/giu)].map(match => match[0])
  const primary = buttonTags.find(tag => /data-act="retry"/u.test(tag) && /\bprimary\b/u.test(tag))
  assert.ok(primary, 'the next-step action must be the primary button')
  assert.match(primary, /data-run-id="run-1"/u)
  assert.doesNotMatch(primary, /阶段|1\s*\/\s*3/u, 'progress must not be folded into the primary action')
})

test('compact error cards show a user summary, retry or model check, run id and collapsed raw details', () => {
  const { ui } = loadBoard()
  const run = runFixture()
  const explanation = {
    code: 'model-unavailable',
    title: '模型暂时不可用',
    what: '这一步没有执行，已保留当前进度。',
    why: '模型服务暂时没有响应。',
    detail: 'RAW_TECHNICAL_DETAIL',
  }

  const retryHtml = ui.errorBlock({ ...explanation, action: { kind: 'retry' } }, run, null)
  assert.match(retryHtml, /class="[^"]*\berror-card\b/u, 'errors must use the compact error-card treatment')
  assert.match(retryHtml, /data-run-id="run-1"/u)
  assert.match(retryHtml, />重试</u)
  assert.ok(collapsedDetails(retryHtml), 'technical details must start collapsed')
  const retryDetailsAt = retryHtml.indexOf('<details')
  assert.ok(retryHtml.indexOf(explanation.what) < retryDetailsAt, 'the user summary must precede technical details')
  assert.doesNotMatch(retryHtml.slice(0, retryDetailsAt), /RAW_TECHNICAL_DETAIL/u)

  const modelHtml = ui.errorBlock({ ...explanation, action: { kind: 'model' } }, run, null)
  assert.match(modelHtml, /data-run-id="run-1"/u)
  assert.match(modelHtml, />检查模型配置</u)
  assert.ok(collapsedDetails(modelHtml))
})

test('consecutive identical run and subtask errors are rendered once', () => {
  const { ui, document } = loadBoard()
  const repeated = {
    code: 'failed',
    title: '同一个失败原因',
    what: '用户可读的失败摘要',
    why: '相同原因',
    detail: 'RAW_DUPLICATE',
    action: { kind: 'retry' },
  }
  const different = {
    code: 'blocked',
    title: '另一个不同问题',
    what: '这条需要单独处理',
    why: '原因不同',
    detail: 'RAW_DIFFERENT',
  }
  const run = runFixture({
    explanation: repeated,
    subtasks: [
      subtaskFixture({ key: 'w1', status: 'failed', explanation: repeated }),
      subtaskFixture({ key: 'w2', index: 2, status: 'blocked', explanation: different }),
    ],
  })
  ui.state.snapshot = { runs: [run], capabilities: { answer: true } }
  ui.state.selectedRunId = run.id
  ui.state.detail = { run, subtasks: run.subtasks }
  ui.renderDetail(run)

  const html = document.getElementById('detail').innerHTML
  assert.equal(html.split('同一个失败原因').length - 1, 1, 'identical consecutive errors must not be repeated')
  assert.equal(html.split('RAW_DUPLICATE').length - 1, 1, 'the retained error must expose raw details only once')
  assert.match(html, /另一个不同问题/u, 'a genuinely different error must remain visible')
})

test('selected run exposes aria-current and detail keeps breadcrumb plus a two-line title contract', () => {
  const { ui, document } = loadBoard()
  const selected = runFixture({ id: 'selected', goal: '被选中的运行' })
  const other = runFixture({ id: 'other', goal: '另一个运行' })
  ui.state.snapshot = { runs: [other, selected], capabilities: { answer: true } }
  ui.state.selectedRunId = selected.id
  ui.renderRunList()
  const listHtml = document.getElementById('run-list').innerHTML
  assert.match(listHtml, /<button[^>]*aria-current="true"[^>]*data-run="selected"/u)
  assert.match(listHtml, /<button[^>]*aria-current="false"[^>]*data-run="other"/u)

  ui.state.detail = { run: selected, subtasks: [] }
  ui.renderDetail(selected)
  const detailHtml = document.getElementById('detail').innerHTML
  assert.match(detailHtml, /class="[^"]*\bbreadcrumb\b|aria-label="面包屑"/u)
  assert.match(detailHtml, /任务看板/u)

  const listTitleRule = boardStyle.match(/\.run-item \.goal\s*\{([^}]*)\}/u)?.[1] ?? ''
  const detailTitleRule = boardStyle.match(/\.detail-head \.goal\s*\{([^}]*)\}/u)?.[1] ?? ''
  assert.match(listTitleRule, /-webkit-line-clamp:\s*2/u)
  assert.match(detailTitleRule, /-webkit-line-clamp:\s*2/u, 'the detail title must also be limited to two lines')
})

test('right detail stays compact, collapses technical material and gives an actionable empty state', () => {
  const { ui, document } = loadBoard()
  ui.state.snapshot = { runs: [], capabilities: { answer: true } }
  ui.state.selectedRunId = null
  ui.renderDetailIfNeeded()
  const emptyHtml = document.getElementById('detail').innerHTML
  assert.match(emptyHtml, /选择|左侧|会话/u, 'the empty state must say how to populate the detail pane')
  assert.match(emptyHtml, /待我处理|进度|详情/u, 'the empty state must explain what the pane is for')

  const run = runFixture({ subtasks: [] })
  ui.state.snapshot = { runs: [run], capabilities: { answer: true } }
  ui.state.selectedRunId = run.id
  ui.state.detail = { run, subtasks: [] }
  ui.renderDetail(run)
  assert.match(document.getElementById('detail').innerHTML, /还没有拆出子任务|规划/u)
  assert.match(boardHtml, /class="[^"]*\bdetail\b[^"]*\bdetail-compact\b|detail-compact/u,
    'the right detail pane needs an explicit compact styling hook')
  assert.ok(collapsedDetails(document.getElementById('detail').innerHTML))
})

test('goal-artifact acceptance table appears only with data and offers accept-all plus return-one', () => {
  const { ui, document } = loadBoard()
  const run = runFixture({
    status: 'partial',
    subtasks: [subtaskFixture({
      status: 'unverified',
      deliverables: [{ path: 'reports/release.md', status: 'verified' }],
      deliverableCheck: { checked: 1, verified: 1, failed: 0, unverified: 0 },
    })],
  })
  ui.state.snapshot = { runs: [run], capabilities: { answer: true } }
  ui.state.selectedRunId = run.id
  ui.state.detail = { run, subtasks: run.subtasks }
  ui.renderDetail(run)

  const html = document.getElementById('detail').innerHTML
  assert.match(html, /<table\b/u, 'reviewable artifacts must be presented as a goal/artifact/acceptance table')
  assert.match(html, /<th[^>]*>目标<\/th>/u)
  assert.match(html, /<th[^>]*>产物<\/th>/u)
  assert.match(html, /<th[^>]*>验收<\/th>/u)
  assert.match(html, /reports\/release\.md/u)
  assert.match(html, /data-act="accept-all"/u)
  assert.match(html, /全部接受/u)
  assert.match(html, /data-act="return-one"/u)
  assert.match(html, /data-run-id="run-1"/u)
  assert.match(html, /data-sub="w1"/u)
  assert.match(html, /退回这一条|要求重做/u)

  ui.state.detail = null
  ui.renderDetail(runFixture({ subtasks: [] }))
  assert.doesNotMatch(document.getElementById('detail').innerHTML, /data-act="accept-all"|data-act="return-one"/u,
    'acceptance controls must not be offered without reviewable data')
})

test('UI terminology excludes 工作线', () => {
  assert.doesNotMatch(boardHtml, /工作线/u, 'board UI must use 子任务 or 会话')
  assert.doesNotMatch(clientSource, /工作线/u, 'client UI must use 子任务 or 会话')
})

test('board and client CSS expose a visible keyboard focus style', () => {
  assert.match(boardStyle, /:focus-visible/u, 'board controls need a keyboard-visible focus ring')
  assert.match(clientStyle, /:focus-visible/u)
})

test('board and client CSS respect reduced-motion preferences', () => {
  assert.match(boardStyle, /@media\s*\(prefers-reduced-motion:\s*reduce\)/u)
  assert.match(clientStyle, /@media\s*\(prefers-reduced-motion:\s*reduce\)/u)
})

test('status metadata never drops below 11px', () => {
  assert.deepEqual(undersizedStatusMetadata(boardStyle), [], 'board status metadata must be at least 11px')
  assert.deepEqual(undersizedStatusMetadata(clientStyle), [], 'client status metadata must be at least 11px')
})

test('CSS has no decorative gradient orb or ball', async () => {
  const consoleHtml = await fsp.readFile(new URL('../public/console.html', import.meta.url), 'utf8')
  const workbenchHtml = await fsp.readFile(new URL('../public/workbench.html', import.meta.url), 'utf8')
  const styleOf = html => [...html.matchAll(/<style>([\s\S]*?)<\/style>/gu)].map(match => match[1]).join('\n')
  const decorative = cssRules(`${boardStyle}\n${clientStyle}\n${styleOf(consoleHtml)}\n${styleOf(workbenchHtml)}`).filter(rule =>
    /(?:orb|ball)/iu.test(rule.selector) && /gradient\(/iu.test(rule.body))
  assert.deepEqual(decorative, [], 'decorative gradient balls add attention cost without conveying state')
})
