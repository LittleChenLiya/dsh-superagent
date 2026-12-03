import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const source = await readFile(path.join(root, 'lib', 'client.js'), 'utf8')

/**
 * Phase 1 acceptance: every console capability the panel promises must be
 * reached by the panel itself, not left to a second page.
 */
test('the panel sends through one router and keeps file attachment in the composer', () => {
  assert.ok(source.includes("call('/message',"))
  assert.ok(source.includes("call('/router')"))
  assert.ok(source.includes("call('/projects',"))
  assert.equal((source.match(/call\('\/sessions'\)/g) ?? []).length, 1, 'recent sessions use the existing read-only endpoint once')
  assert.ok(!source.includes("call('/session/switch'"), 'Host navigation is never emulated through the console switch endpoint')
  assert.ok(source.includes("exports.inject = ['slots', 'uiWorkspace']"), 'the client receives the Host workspace API')
  assert.ok(!source.includes('编辑助理名称'))
  assert.ok(source.includes("const PANEL_LABEL = '超级智能体'"))
  assert.ok(source.includes("'aria-label': '添加文件'"))
  assert.ok(!source.includes('项目助理'))
  assert.ok(!source.includes('项目专属助理'))
  assert.ok(!source.includes('项目文件夹'))
})

test('the client exposes only DSH 超级智能体 branding', () => {
  assert.doesNotMatch(source, /trae/iu, 'no legacy brand name remains in the client')
  assert.ok(source.includes("const PANEL_LABEL = '超级智能体'"), 'the panel keeps the current product label without a duplicate badge')
  assert.ok(source.includes("const PANEL_ID = 'superagent'"), 'the native panel keeps its stable entry id')
})

test('the client uses Host icons and the native composer geometry only', () => {
  assert.match(source, /const ENTRY_ICON = 'data:image\/png;base64,[A-Za-z0-9+/=]+'/u,
    'the sidebar entry inlines the product artwork')
  assert.equal(source.includes('IconPluginPinwheelOutlineRegular'), false,
    'the entry no longer falls back to a Host lookalike glyph')
  assert.ok(source.includes('IconSearchOutlineRegular'), 'search uses the Host default icon')
  assert.equal(source.includes('function Glyph'), false, 'no custom SVG glyph factory remains')
  assert.doesNotMatch(source, /h\('svg'|<svg/iu, 'the client draws no custom SVG icons')
  assert.ok(source.includes('.dsa-main .dsa-composer .dsa-card'), 'the composer uses the native card layer')
  assert.ok(source.includes('width:28px;height:28px'), 'the native tool control is 28px')
  assert.ok(source.includes('width:34px;height:34px'), 'the native send control is 34px')
  assert.ok(source.includes('var(--dsw-alias-button-info-fill)'), 'the native send control uses the Host info-fill token')
  assert.ok(source.includes('.dsa-workbench{animation:dsa-rail-in'), 'opening the rail animates its own column')
  assert.ok(source.includes('@keyframes dsa-rail-in{0%{opacity:0;transform:translate(49px)}}'),
    'the rail-in keyframes match the DSH conversation sidebar')
  assert.doesNotMatch(source, /\.dsa-root:has\(\.dsa-body\[data-rail=open\]\) \.dsa-header\{min-height:44px;height:44px\}/u,
    'opening the rail no longer squeezes the main header to 44px')
})

test('every public page uses DSH 超级智能体 for visible branding and titles', async () => {
  const publicRoot = path.join(root, 'public')
  for (const name of await readdir(publicRoot)) {
    if (!name.endsWith('.html')) continue
    const html = await readFile(path.join(publicRoot, name), 'utf8')
    const visible = html.replace(/<script\b[\s\S]*?<\/script>/giu, '').replace(/<style\b[\s\S]*?<\/style>/giu, '')
      .replace(/<!--[\s\S]*?-->/gu, '').replace(/<[^>]*>/gu, ' ')
    assert.doesNotMatch(visible, /dsh-superagent|trae/iu, `${name} has no legacy visible brand`)
    assert.doesNotMatch(visible.replace(/DSH\s+超级智能体/gu, ''), /dsh/iu, `${name} has no shortened visible brand`)
    assert.match(visible, /DSH\s+超级智能体/u, `${name} names the product`)
  }
})

test('page titles, metadata and dynamic script labels use the current product brand', async () => {
  for (const name of ['console.html', 'mobile.html']) {
    const html = await readFile(path.join(root, 'public', name), 'utf8')
    const title = html.match(/<title>([\s\S]*?)<\/title>/iu)?.[1] ?? ''
    assert.match(title, /超级智能体/u, `${name} title names the current product`)
    assert.doesNotMatch(title, /superagent|trae/iu, `${name} title has no legacy brand`)
    for (const match of html.matchAll(/<meta\b[^>]*\bcontent="([^"]*)"[^>]*>/giu)) {
      assert.doesNotMatch(match[1], /superagent|trae/iu, `${name} metadata has no legacy brand`)
    }
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/giu)].map(match => match[1]).join('\n')
    assert.doesNotMatch(scripts, /['"`](?:DSH\s+)?Superagent(?:\s+(?:控制台|回复))?['"`]/iu,
      `${name} dynamic display strings have no legacy brand`)
  }
  const consoleHtml = await readFile(path.join(root, 'public', 'console.html'), 'utf8')
  assert.ok(consoleHtml.includes('<h1>超级智能体</h1>'))
  assert.ok(consoleHtml.includes('<h1>连接 超级智能体 控制台</h1>'))
  assert.ok(consoleHtml.includes("message.role === 'user' ? '你' : '超级智能体'"))
  assert.ok(consoleHtml.includes("const base = '超级智能体 控制台'"))
  const mobileHtml = await readFile(path.join(root, 'public', 'mobile.html'), 'utf8')
  assert.ok(mobileHtml.includes('name="apple-mobile-web-app-title" content="超级智能体"'))
  assert.ok(mobileHtml.includes("message.role === 'assistant' ? '超级智能体' : '你'"))
})

test('the compact rail removes duplicate actions and global directories', () => {
  assert.ok(source.includes('call(`/artifacts?${artifactQuery(query)}`)'))
  assert.ok(source.includes("call('/schedules')"))
  assert.ok(source.includes("'data-rail-search': 'true'"))
  assert.equal(source.includes("label: '更多'"), false)
  assert.equal(source.includes("label: '概览'"), false)
  assert.equal(source.includes("label: '运行记录'"), false)
  assert.equal(source.includes("label: '任务拆解'"), false)
  assert.equal(source.includes("label: '自动化规则'"), false)
  assert.ok(source.includes('dsa-workbench-head') === false, 'the rail has no duplicate close header')
  assert.ok(source.includes('grid-template-columns:repeat(2,minmax(0,1fr))'), 'two tabs share the rail width')
  assert.ok(source.includes('tasks.length === 1 ? tasks[0]'), 'a single current task expands without a click')
  assert.ok(source.includes("const projectLabel = project && !/^[\\x00-\\x7f]+$/u.test(project) ? project : ''"), 'English workspace slugs stay out of task rows')
  assert.ok(source.includes('function DispatchStrip') && source.includes('.dsa-dispatch-strip{display:flex'), 'multiple dispatched sessions use a card strip')
  assert.ok(source.includes('flex-wrap:wrap') && source.includes('overflow:visible') && source.includes('flex:0 1 236px'), 'narrow dispatch cards wrap instead of scrolling')
  assert.ok(source.includes('.dsa-workbench-tab[aria-selected=true]{border-bottom-color:'), 'the active tab indicator stays at the bottom')
  assert.equal(source.includes('.dsa-root:has(.dsa-body[data-rail=open]) .dsa-header{min-height:44px;height:44px}'), false,
    'opening the rail leaves the main header height untouched')
  assert.ok(source.includes('grid-template-columns:224px minmax(0,1fr) clamp(300px,32%,420px)'), 'the desktop workbench sizes its third column by container percentage')
  assert.ok(source.includes('.dsa-workbench{grid-column:3;grid-row:1;border-left:1px solid var(--dsh-ws-line-soft)'), 'one workbench divider separates the third column')
  assert.ok(source.includes('dsh-resource://subagentchat/session/'), 'worker rows hand off to the native subagent chat address')
  assert.ok(source.includes("ctx.get('sidebarRight')"), 'the rail resolves the right Sidebar navigation service lazily')
  assert.ok(source.includes("'data-child-session': session.childId"), 'worker rows expose their child session id')
  assert.doesNotMatch(source, /\.dsa-root:has\(\.dsa-body\[data-rail=open\]\)::after/u, 'the rail does not draw a second root divider')
  assert.ok(!source.includes('querySelector(\'[aria-label="关闭侧栏"]\')'), 'drawer focus never targets the removed close button')
  assert.ok(source.includes("tabIndex: -1, ref: rootRef"), 'the shell root remains the last-resort focus fallback')
  assert.ok(source.includes("id: 'decisionSummary'"), 'the default view mounts one authoritative decision summary')
  assert.ok(source.includes('function TaskList') && source.includes('dsa-rail-search-input'), 'task history opens from the inline rail search')
  assert.ok(source.includes("querySelector('.dsa-main')?.focus?.({ preventScroll: true })"), 'closing the inspector returns focus to the conversation')
  assert.doesNotMatch(source, /if \(event\.key === 'Escape'\) \{\s*event\.preventDefault\(\)\s*props\.onClose\(\)/u,
    'the narrow Rail lets Escape reach the layered close handler')
  assert.ok(source.includes("event.key === 'Tab' && drawer"), 'drawer keyboard focus is trapped while open')
  assert.ok(!source.includes('dsa-hero'))
  assert.ok(source.includes("'aria-label': '添加文件'"))
  assert.equal(source.includes("'aria-label': '切换工作区'"), false)
  assert.equal(source.includes('更多输入选项'), false)
  assert.ok(source.includes('dsa-empty-title'))
  assert.ok(!source.includes('沿用最近对话'))
  assert.ok(!source.includes('插入批量清单'))
  assert.ok(!source.includes('contextMode'))
  assert.ok(source.includes('.dsa-composer .dsa-input:focus-visible{outline:none}'), 'the composer overrides the host focus box')
  assert.equal(source.includes("className: 'dsa-read-receipt'"), false, 'user messages no longer expose a read receipt')
  assert.equal(source.includes('已送达'), false, 'assistant messages never show a delivery receipt')
  assert.match(source, /\.dsa-msg\{padding:0\}/)
  assert.match(source, /\.dsa-user\{[^}]*margin-bottom:8px/)
  assert.match(source, /\.dsa-assistant\{[^}]*margin-bottom:8px/)
  assert.match(source, /\.dsa-task-receipt\{[^}]*margin:0 0 6px/)
  assert.match(source, /\.dsa-phase-row\{[^}]*grid-template-columns:minmax\(0,1fr\) auto/)
  assert.ok(source.includes('function conciseReason'))
  assert.equal(source.includes('function MoreMenu'), false)
  assert.equal(source.includes('function MoreHub'), false)
  assert.equal(source.includes("'aria-label': '高级设置'"), false)
  assert.equal(source.includes('发起任务'), false)
  assert.equal(source.includes("h('h2', null, PANEL_LABEL)"), false)
  assert.ok(source.includes('暂无自动化执行记录'))
  assert.ok(source.includes('ownerSessionId ?? descriptor.owner'))
})

test('the panel reaches upload, answers and run-level cancel', () => {
  assert.ok(source.includes("call('/upload'"), 'upload comes from POST /upload')
  assert.ok(source.includes('type: \'file\''), 'the composer carries a file picker')
  assert.ok(source.includes("call('/answer'"), 'answers come from POST /answer')
  assert.ok(source.includes('/cancel`'), 'run-level cancel targets POST /runs/:id/cancel')
})

test('the panel previews artifacts and renders attention', () => {
  assert.ok(source.includes('${API}/artifact?path='), 'artifacts open through the console artifact route')
  assert.ok(source.includes('/artifact/reveal'), 'artifacts can be shown in the file manager')
  assert.ok(source.includes('download=1'), 'artifacts can be downloaded')
  assert.ok(source.includes('artifactsOf'), 'run reports are parsed into artifact rows')
  assert.ok(source.includes('run.attention'), 'runs expose the questions waiting for a person')
  assert.ok(source.includes('openWorkbenchArtifact') && source.includes('previewBusy'), 'clicking an artifact previews it in place')
  assert.ok(source.includes("sandbox: ''"), 'HTML previews run inside a sandboxed frame')
})

test('questions and plans are answerable from the shared inbox', () => {
  assert.ok(source.includes("call('/answer'"), 'the answer path is wired')
  assert.ok(source.includes('item.options'), 'plan confirmations render one-tap options')
  assert.ok(source.includes("item.source === 'plan'"), 'plan confirmations say so')
  assert.ok(source.includes("call('/notices/read'"), 'pending inbox items can be marked read')
  assert.ok(source.includes("frame.action === 'expired'"), 'an expired approval explains itself instead of vanishing')
})

test('the run list is clickable instead of a dead list', () => {
  assert.ok(source.includes('onClick: () => onOpen(task.id, task.parentSessionId ?? task.ownerSessionId)'), 'each run row opens its detail in the correct scope')
  assert.ok(source.includes("className: 'dsa-rowitem'") && source.includes("type: 'button'"), 'run rows are buttons')
  assert.ok(source.includes("waiting ? 'waiting' : task.status"), 'a run waiting on a person turns amber')
  assert.ok(source.includes("'需要处理'"), 'the waiting row says what it is waiting for')
})

test('the backend retains first-batch integration contracts without a More menu', () => {
  for (const route of ['/notifications/preferences', '/notifications', '/capabilities', '/memory', '/repo-wiki', '/runtime-view',
    '/evidence?limit=100', '/cost', '/profiles?includeDisabled=true', '/device/status', '/plan-preview',
    '/voice/transcribe', '/shares', '/automations', '/market', '/cloud-worker']) {
    assert.ok(source.includes(route), `the client reaches ${route}`)
  }
  assert.ok(source.includes("method: 'PATCH'"), 'notification preferences save through PATCH')
  assert.ok(source.includes('expectedSettingsRevision'), 'MCP changes carry optimistic settings revisions')
  assert.ok(source.includes("action: 'update'") && source.includes("action: 'forget'"), 'memory writes use the console action contract')
  assert.ok(source.includes("action: 'capture'") && source.includes("action: 'takeover'")
    && source.includes("action: 'release'") && source.includes("action: 'stop'"), 'runtime controls are wired')
  assert.ok(source.includes('planFromRun(current, run)'), 'plan preview is built from run subtasks')
  assert.ok(source.includes('artifactIds: [artifactId]'), 'artifact sharing names explicit artifact ids')
})

test('the backend retains second-batch actions, confirmations and safe handoffs', () => {
  for (const action of ['previewAutomation', 'saveAutomation', 'createAutomationFromText', 'automationAction', 'loadAutomationExecutions',
    'shareArtifact', 'removeShare', 'searchMarket', 'marketDetail', 'marketHandoff', 'importMarketSkill',
    'refreshCloudWorker', 'submitCloudWorker', 'cloudWorkerAction', 'openOriginalArtifact', 'continueArtifact',
    'previewCandidatePlan', 'autoCandidatePlan', 'suggestRoute', 'updateRuntimePanel', 'updateMcpDraft', 'updatePlanDraft', 'updateRouteDraft',
    'generateRepoWiki', 'searchRepoWiki', 'readRepoWiki', 'linkRepoWiki']) {
    assert.ok(source.includes(`${action}:`), `${action} has a client action`)
  }
  for (const action of ['create', 'update', 'remove', 'toggle', 'preview', 'run-now']) {
    assert.ok(source.includes(`action: '${action}'`) || source.includes(`action, id`), `automation action ${action} is wired`)
  }
  assert.ok(source.includes("action: 'install-handoff'"), 'market installation stays a handoff')
  assert.ok(source.includes("action: 'from-text', text: description"), 'natural-language automation uses the from-text contract')
  assert.ok(source.includes("action: 'auto', goal: normalizedGoal, project: project ?? null, constraints:"), 'candidate plans use the auto contract')
  assert.ok(source.includes('workspaceSuggestion') && source.includes('使用推荐'), 'workspace suggestions remain usable without a workspace entry')
  assert.ok(source.includes('approvalRiskView') && source.includes('messageStatusRows'), 'approval and message status translations are wired')
  assert.ok(source.includes('已执行：'), 'handoff results expose whether anything executed')
  assert.doesNotMatch(source, /marketInstallCommand\([^)]*\)[\s\S]{0,200}(exec|spawn|fetch)\(/, 'the displayed install command is never executed')
  assert.ok(source.includes('expectedRevision'), 'automation writes carry revisions')
  assert.ok(source.includes('idempotencyKey'), 'manual runs and Worker writes carry idempotency keys')
  assert.ok(source.includes("confirmLabel: '确认分享'") && source.includes("confirmLabel: '确认删除'")
    && source.includes("confirmLabel: '确认导入'") && source.includes("confirmLabel: '确认提交'"), 'mutations ask for confirmation')
  assert.ok(!source.includes('第二批服务尚未接入'), 'the second batch is no longer a placeholder')
  for (const label of ['产物开始日期', '产物结束日期', '在原任务打开', '新对话继续', '可用权限',
    '实时画面', 'runtime-view/events', '执行前候选计划', '权限范围', '运行环境', '模型路由建议', '按需加载', '停用 Skill']) {
    assert.ok(source.includes(label), `${label} is wired`)
  }
})

test('voice capture is browser-native PCM16 WAV and never sends a message', () => {
  assert.ok(source.includes('navigator.mediaDevices.getUserMedia'))
  assert.ok(source.includes('recorder.start(250)'))
  assert.ok(source.includes('context.decodeAudioData'))
  assert.ok(source.includes('view.setUint32(24, 16_000, true)'), 'WAV samples are 16kHz')
  assert.ok(source.includes('view.setUint16(22, 1, true)'), 'WAV is mono')
  assert.ok(source.includes('view.setUint16(34, 16, true)'), 'WAV is PCM16')
  assert.ok(source.includes('releaseVoiceStream(session.stream)'), 'recording always releases microphone tracks')
  assert.ok(source.includes('if (!current(session)) return null'), 'late transcription results are discarded')
  assert.doesNotMatch(source, /voice\/transcribe[\s\S]{0,400}call\('\/message'/, 'voice transcription cannot submit chat')
})
