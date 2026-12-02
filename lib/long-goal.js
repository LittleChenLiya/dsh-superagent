/**
 * Long-term goals: one natural-language goal, several phases, each phase run by
 * a fresh team of agents, more than one phase in flight, and a restart that
 * continues where the last host died instead of starting over.
 *
 * This module is deliberately a thin layer above runs. A phase *is* a run: the
 * planner, dependency graph, parallel workers, per-run budget, attention,
 * artifacts and resume path all come from the existing engine. What is new here
 * is the phase graph, the goal-level budget, the stall decisions, and the
 * durable record that ties several runs to one goal.
 *
 * @module dsh-superagent/long-goal
 */
import { createHash, randomUUID } from 'node:crypto'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { normalizeGoalSpec } from './goal.js'
import { acquireFileLock } from './lock.js'
import { actionableAttention } from './orchestrator.js'
import { TERMINAL_STATUSES } from './store.js'
import { MAX_BATCH_ITEMS } from './router.js'

/** Phase statuses after which a phase will not change on its own. */
export const PHASE_TERMINAL = new Set(['completed', 'failed', 'skipped', 'cancelled'])

/** Goal statuses that still own work. */
export const GOAL_ACTIVE = new Set(['planning', 'running'])

/** Goal statuses a tick may advance. A goal waiting on a person still watches its runs. */
const GOAL_TICKABLE = new Set(['planning', 'running', 'needs-decision'])

export const MAX_PHASES = 8
/** Conversation-routed natural-language multi-task goals may exceed the ordinary phase cap. */
export const MAX_ROUTED_PHASES = 256
export const DEFAULT_MAX_PARALLEL_PHASES = 2
export const DEFAULT_MAX_ATTEMPTS_PER_PHASE = 2
export const DEFAULT_MAX_ROUNDS_PER_PHASE = 3
export const DEFAULT_NO_PROGRESS_ROUNDS = 2
export const DEFAULT_STALL_AFTER_MINUTES = 180
export const DEFAULT_MAX_WALL_CLOCK_MINUTES = 1440
export const DEFAULT_PHASE_WALL_CLOCK_MINUTES = 120
export const DEFAULT_TICK_SECONDS = 5

export function shouldPreparePhaseSessions(goal) {
  return Boolean(goal?.consoleOwned) && (goal.phases ?? []).length >= 2
}

const GOAL_ID_PATTERN = /^g-[0-9A-Za-z-]{6,64}$/
const MAX_EVENTS = 120
const MAX_DECISIONS = 40
const MAX_TEXT = 1200

function oneLine(value, maxChars = MAX_TEXT) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  if (!text) return ''
  return [...text].slice(0, maxChars).join('')
}

function capText(value, maxChars) {
  const text = String(value ?? '')
  return text.length <= maxChars ? text : `${text.slice(0, maxChars)}\n…`
}

/**
 * The short conclusion a finished phase sends to the conversation.
 *
 * The full report stays on the phase/evidence card; the chat receipt needs the
 * concrete result only — heading lines and code fences add no information.
 */
function phaseDigest(report) {
  const lines = String(report ?? '').split(/\r?\n/)
    .map(line => line.trim().replace(/^[-*]\s+/u, '').replace(/^#{1,6}\s+/u, ''))
    .filter(line => line.length >= 4 && !line.startsWith('```'))
  return oneLine(lines.slice(0, 3).join('；'), 420)
}

function numberIn(value, fallback, min, max, label) {
  if (value === undefined || value === null || value === '') return fallback
  const number = Number(value)
  if (!Number.isFinite(number)) throw new Error(`${label} must be a number, got ${JSON.stringify(value)}`)
  return Math.min(max, Math.max(min, Math.trunc(number)))
}

function requiredText(value, label) {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!text) throw new Error(`${label} is required`)
  return text
}

/** Null means "no cap", 0 means the same thing at the run layer. */
function normalizeBudget(raw, label) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const calls = raw.maxModelCalls ?? raw.max_model_calls
  const tokens = raw.maxTokens ?? raw.max_tokens
  const budget = {}
  if (calls !== undefined && calls !== null && calls !== '') {
    const value = numberIn(calls, null, 0, 1e9, `${label}.maxModelCalls`)
    if (value > 0) budget.maxModelCalls = value
  }
  if (tokens !== undefined && tokens !== null && tokens !== '') {
    const value = numberIn(tokens, null, 0, 1e12, `${label}.maxTokens`)
    if (value > 0) budget.maxTokens = value
  }
  return Object.keys(budget).length > 0 ? budget : null
}

function newGoalId(now) {
  const stamp = new Date(now()).toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
  return `g-${stamp}-${randomUUID().slice(0, 4)}`
}

/** Pull JSON objects out of a fenced block or out of the reply itself. */
function jsonCandidates(text) {
  const candidates = []
  for (const match of String(text ?? '').matchAll(/```[^\n]*\n([\s\S]*?)```/g)) candidates.push(match[1])
  const first = String(text ?? '').indexOf('{')
  const last = String(text ?? '').lastIndexOf('}')
  if (first >= 0 && last > first) candidates.push(String(text).slice(first, last + 1))
  return candidates
}

/**
 * Sentences that deny the result a phase claims.
 *
 * Only explicit conclusions are matched — "release held", "verification
 * remains blocked", "spawn EPERM", "exit code 1". A bare "failed" is not
 * enough, because a passing report can contain counts such as "0 failed".
 */
const NEGATIVE_CLAIM = /\brelease (?:is )?(?:held|blocked)\b|\bverification (?:remains?|is|was)? ?(?:blocked|incomplete|unverified)\b|\bremains (?:blocked|unverified)\b|\bcould not verify\b|\bcannot verify\b|\bunable to verify\b|\bnot verified\b|\bdid not verify\b|\bfailed to verify\b|\bcommands? (?:both )?failed\b|\bexit code:? ?1\b|\bexited (?:with )?(?:code )?1\b|\bspawn EPERM\b|发布(?:已)?(?:暂停|阻塞)|验证(?:仍)?(?:受阻|未完成|未验证)|仍(?:受阻|未验证)|无法验证|未能验证|未验证|没有验证|命令(?:均)?失败|退出码[:：]?\s*1/iu

function negativeClaimLines(text, limit = 3) {
  const found = []
  for (const raw of String(text ?? '').split(/\n+|(?<=[.!?])\s+/)) {
    const line = raw.trim()
    if (line.length < 8 || line.length > 600) continue
    if (!NEGATIVE_CLAIM.test(line)) continue
    if (!found.includes(line)) found.push(line)
    if (found.length >= limit) break
  }
  return found
}

function machineEvidence(check) {
  return {
    id: check.id ?? null,
    condition: check.text ?? null,
    source: check.source ?? null,
    command: check.command ?? null,
    path: check.path ?? null,
    exitCode: check.exitCode ?? null,
    ok: check.ok !== false,
    detail: check.detail != null ? oneLine(check.detail, 300) : null,
  }
}

/**
 * Compare what the workers said with what the machine checks measured.
 *
 * The two must agree before a phase counts as achieved. A machine check is an
 * exit code, not an opinion: when one failed, no report can make the phase
 * pass. When every machine check passed but a worker wrote that the work was
 * held, failed, or could not be verified, the phase is contradictory: the two
 * sides saw the same command in different permission contexts (a worker shell
 * that cannot spawn a subprocess reports EPERM while the host-side check exits
 * 0). Guessing which side is right is a person's call, not the scheduler's.
 *
 * @param {object} run - persisted run record.
 * @returns {object | null} conflict, or null when the evidence agrees.
 */
export function verificationConflict(run) {
  const goalMode = run?.goalMode ?? null
  const lastRound = goalMode?.rounds?.at(-1) ?? null
  const checks = (Array.isArray(lastRound?.checks) ? lastRound.checks : [])
    .filter(check => check && check.source !== 'model')
  if (checks.length === 0) return null
  const machineFailed = checks.filter(check => check.ok === false)
  const achieved = goalMode ? goalMode.achieved === true : run?.status === 'completed'
  if (achieved && machineFailed.length > 0) {
    return {
      kind: 'machine-failed',
      machine: machineFailed.map(machineEvidence),
      worker: collectWorkerClaims(run),
    }
  }
  if (!achieved || machineFailed.length > 0) return null
  const worker = collectWorkerClaims(run)
  if (worker.length === 0) return null
  return { kind: 'claim-contradicts-machine', machine: checks.map(machineEvidence), worker }
}

function collectWorkerClaims(run) {
  const texts = [
    run?.goalMode?.rounds?.at(-1)?.report,
    run?.report,
    ...(Array.isArray(run?.subtasks) ? run.subtasks.map(subtask => subtask?.result) : []),
  ]
  const claims = []
  for (const text of texts) {
    for (const line of negativeClaimLines(text, 3)) {
      if (!claims.includes(line)) claims.push(line)
      if (claims.length >= 3) return claims
    }
  }
  return claims
}

/** One acceptance condition, normalized through the same code goal mode uses. */
function normalizeAcceptance(raw, index, fallbackText) {
  const entries = Array.isArray(raw) && raw.length > 0
    ? raw
    : [{ id: `a${index + 1}`, text: fallbackText }]
  return entries.map((entry, position) => {
    if (typeof entry === 'string') return { text: entry }
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error(`acceptance[${position}] must be a string or an object with "text"`)
    }
    return { ...entry }
  })
}

/**
 * Validate one phase and give it stable defaults.
 *
 * The acceptance list is normalized by goal mode, so a phase cannot use a check
 * shape that goal mode would reject later. `maxRounds` is kept per phase: a
 * read-only phase does not need the same allowance as an implementation phase.
 */
function normalizePhase(raw, index, defaults, seen) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`phases[${index}] must be an object`)
  }
  const id = oneLine(raw.id, 40) || `p${index + 1}`
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(id)) {
    throw new Error(`phases[${index}].id ${JSON.stringify(id)} is not a safe identifier`)
  }
  if (seen.has(id)) throw new Error(`phase ids must be unique; "${id}" appears twice`)
  seen.add(id)
  const title = oneLine(raw.title, 120) || `第 ${index + 1} 阶段`
  const objective = oneLine(raw.objective ?? raw.prompt, 2000)
  if (!objective) throw new Error(`phases[${index}].objective is required`)
  const dependsOn = Array.isArray(raw.dependsOn ?? raw.depends_on)
    ? (raw.dependsOn ?? raw.depends_on).map(item => String(item ?? '').trim()).filter(Boolean)
    : []
  const acceptance = normalizeAcceptance(
    rawAcceptance(raw),
    index,
    `阶段“${title}”的目标已达成：${objective}`,
  )
  const spec = normalizeGoalSpec({
    acceptance: defaults.routedPlan ? acceptance.map(({ check, ...criterion }) => ({
      ...criterion,
      ...(check?.type === 'file' && check.mustExist !== false ? { check: { ...check, workspaceFile: true } } : {}),
    })) : acceptance,
    maxRounds: numberIn(
      raw.maxRounds ?? raw.max_rounds ?? defaults.maxRoundsPerPhase,
      defaults.maxRoundsPerPhase,
      1,
      20,
      `phases[${index}].maxRounds`,
    ),
    maxWallClockMinutes: numberIn(
      raw.maxWallClockMinutes ?? raw.max_wall_clock_minutes ?? defaults.phaseWallClockMinutes,
      defaults.phaseWallClockMinutes,
      1,
      720,
      `phases[${index}].maxWallClockMinutes`,
    ),
    noProgressRounds: defaults.noProgressRounds,
    cwd: defaults.cwd,
  })
  return {
    id,
    title,
    objective,
    dependsOn: [...new Set(dependsOn)],
    acceptance: spec.acceptance,
    maxRounds: spec.maxRounds,
    maxWallClockMinutes: spec.maxWallClockMinutes,
    status: 'pending',
    attempts: 0,
    sessionPending: defaults.lazyPhaseSessions === true,
    ...(raw.executionProfileId ? { executionProfileId: oneLine(raw.executionProfileId, 128) } : {}),
    runIds: [],
    currentRunId: null,
    resumeRunId: null,
    deliverables: Array.isArray(raw.deliverables)
      ? raw.deliverables.map(item => oneLine(item, 300)).filter(Boolean).slice(0, 20)
      : [],
    lastOutcome: null,
    lastSignature: null,
    retryNote: null,
    startedAt: null,
    finishedAt: null,
  }
}

/** Unique ids, known dependencies, and no cycle: anything else is rejected now. */
function validatePhaseGraph(phases) {
  const ids = new Set(phases.map(phase => phase.id))
  for (const phase of phases) {
    for (const dependency of phase.dependsOn) {
      if (!ids.has(dependency)) {
        throw new Error(`phase "${phase.id}" depends on unknown phase "${dependency}"`)
      }
      if (dependency === phase.id) throw new Error(`phase "${phase.id}" depends on itself`)
    }
  }
  const visiting = new Set()
  const done = new Set()
  const walk = phase => {
    if (done.has(phase.id)) return
    if (visiting.has(phase.id)) throw new Error(`phase dependency cycle through "${phase.id}"`)
    visiting.add(phase.id)
    for (const dependency of phase.dependsOn) walk(phases.find(item => item.id === dependency))
    visiting.delete(phase.id)
    done.add(phase.id)
  }
  for (const phase of phases) walk(phase)
}

const FILE_NAME_IGNORES = new Set(['node.js', 'javascript.js', 'typescript.js'])
const FILE_INTENT = /创建|生成|写入|保存|输出|交付|新增|添加|修改|编辑|修复|更新|文件|文档|脚本|报告|README|Dockerfile|LICENSE|\b(?:create|write|save|output|deliver|add|edit|update|file|document|script|report)\b/iu
const KNOWN_FILE_SUFFIXES = new Set([
  'html', 'htm', 'md', 'markdown', 'txt', 'mjs', 'cjs', 'js', 'jsx', 'ts', 'tsx', 'json', 'jsonc', 'yaml', 'yml',
  'css', 'scss', 'sass', 'less', 'py', 'pyi', 'go', 'rs', 'java', 'kt', 'kts', 'c', 'h', 'cpp', 'hpp', 'cs',
  'sh', 'bash', 'zsh', 'ps1', 'bat', 'cmd', 'sql', 'xml', 'svg', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'pdf',
  'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'csv', 'toml', 'ini', 'cfg', 'conf', 'env', 'lock', 'log',
])

function isFileReference(value, context = '') {
  const file = String(value ?? '').trim().replaceAll('\\', '/')
  if (!file || FILE_NAME_IGNORES.has(file.toLowerCase()) || /^(?:https?|ftp):/iu.test(file)) return false
  if (/^[^\s/]+@[^\s/]+\.[^\s/]+$/u.test(file)) return false
  if (file.includes('/')) return true
  const suffix = file.split('.').at(-1)?.toLowerCase() ?? ''
  if (KNOWN_FILE_SUFFIXES.has(suffix)) return true
  return FILE_INTENT.test(String(context ?? ''))
}

function explicitDeliverables(text) {
  const files = []
  const source = String(text ?? '').split(/# Repository ontology/u)[0]
  const filePattern = /[A-Za-z0-9_][A-Za-z0-9_./\\-]*\.[A-Za-z][A-Za-z0-9]{0,11}/gu
  const namedPatterns = [
    /(?:创建|生成|写入|保存|输出|交付|新增|添加)(?:一个|一份|个|份)?(?:名为|文件)?\s*[`"'“]([^`"'”\s，。；]+)[`"'”]/gu,
    /(?:创建|生成|写入|保存|输出|交付|新增|添加)(?:一个|一份|个|份)?(?:名为|文件)?\s*([A-Za-z][A-Za-z0-9_./-]*)\s*(?:文件|文档)/gu,
    /\b(?:create|write|save|output|deliver|add)\s+(?:a\s+)?[`"'“]([^`"'”\s]+)[`"'”]/giu,
    /\b(?:create|write|save|output|deliver|add)\s+(?:a\s+)?([A-Za-z][A-Za-z0-9_./-]*)\s+(?:file|document)\b/giu,
    /\b(?:create|write|save|output|deliver|add)\s+(?:a\s+)?([A-Za-z0-9_./-]*[./][A-Za-z0-9_./-]*)\b/giu,
  ]
  for (const segment of source.split(/[；;\n]+|(?<=[。！？!?])|[，,]|但是|但|并且/u).map(item => item.trim()).filter(Boolean)) {
    if (/不要|不得|无需|不需要|避免|禁止|不创建|不生成|不写|(?<!分)别(?:创建|生成|写|制作|实现|添加|输出|交付)|\bnot\b/iu.test(segment)) continue
    const candidateSource = segment.replace(/\b(?:https?|ftp):\/\/[^\s，。；]+/giu, ' ')
    const candidates = [...candidateSource.matchAll(filePattern)].map(match => match[0])
    for (const pattern of namedPatterns) candidates.push(...[...candidateSource.matchAll(pattern)].map(match => match[1]))
    for (const match of candidateSource.matchAll(/(?<![\w./-])(?:\.[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)/gu)) candidates.push(match[0])
    for (const candidate of candidates) {
      const file = candidate.replaceAll('\\', '/')
      if (!isFileReference(file, segment)) continue
      if (!files.includes(file)) files.push(file)
    }
  }
  return files
}

function phaseText(phase) {
  return [phase?.title, phase?.objective, phase?.prompt].filter(Boolean).join('；')
}

function rawDependencies(phase) {
  const value = Array.isArray(phase?.dependsOn) ? phase.dependsOn : phase?.depends_on
  return Array.isArray(value) ? value : []
}

function ownedDeliverables(phase) {
  const files = explicitDeliverables(phaseText(phase))
  for (const item of Array.isArray(phase?.deliverables) ? phase.deliverables : []) {
    const found = explicitDeliverables(String(item ?? ''))
    if (found.length === 0 && /^[A-Za-z0-9_./\\-]+\.[A-Za-z][A-Za-z0-9]{0,11}$/u.test(String(item ?? ''))) {
      files.push(String(item).replaceAll('\\', '/'))
    }
  }
  return [...new Set(files)]
}

function phaseDeliverables(phase) {
  const files = ownedDeliverables(phase)
  for (const criterion of rawAcceptance(phase)) {
    const file = criterion?.check?.path
    if (criterion?.check?.type === 'file' && typeof file === 'string') files.push(file.replaceAll('\\', '/'))
  }
  return [...new Set(files)]
}

function decisionOnlyPhase(phase) {
  if (ownedDeliverables(phase).length > 0) return false
  const text = phaseText(phase)
  if (/验收|核验|齐全|完整|最终检查|final (?:acceptance|verification|check)|verify all/iu.test(text)) return false
  return /询问|问我|请选择|选择|决策|决定|保留多久|question|decision|choose|clarif/iu.test(text)
}

function verificationOnlyPhase(phase) {
  const text = phaseText(phase)
  const title = oneLine(phase?.title, 120)
  if (/^(?:核验|验收|最终检查|验证)|final (?:acceptance|verification|check)/iu.test(title)) return true
  if (ownedDeliverables(phase).length > 0) return false
  return /验收|核验|最终检查|验证.{0,12}(?:齐全|完整|结果)|final (?:acceptance|verification|check)|verify all/iu.test(text)
}

function semanticTokens(text) {
  const tokens = new Set(String(text ?? '').toLowerCase().match(/[a-z0-9_./-]+/g) ?? [])
  for (const run of String(text ?? '').match(/[\u4e00-\u9fff]+/g) ?? []) {
    for (let index = 0; index + 1 < run.length; index++) tokens.add(run.slice(index, index + 2))
  }
  return tokens
}

function overlapScore(left, right) {
  const a = semanticTokens(left)
  const b = semanticTokens(right)
  let score = 0
  for (const token of a) if (b.has(token)) score++
  return score
}

function splitGoalClauses(text) {
  return String(text ?? '').split(/[；;\n]+|(?<=[。！？!?])/u).map(item => item.trim()).filter(Boolean)
}

const NON_FILE_PHRASE = /(?:并且|同时|以及|并|和|\band\b)?\s*(?:输出|生成|制作|撰写|准备|交付|编写|产出|output|generate|produce|write|prepare|deliver)\s*(?:一份|一个|个|份|a\s+an?\s+)?[^，。；]{0,24}(?:报告|文档|说明|方案|建议|页面|功能|脚本|演示|汇报|总结|report|document|summary|proposal|guide|demo|script|presentation)/giu

function fileRelatedGoalClause(clause) {
  return String(clause ?? '')
    .replace(NON_FILE_PHRASE, '')
    .replace(/(?:^|[，。；])\s*(?:并且|同时|以及|并|和|and)\s*$/iu, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function relatedGoalClauses(file, clauses) {
  const direct = clauses.find(clause => clause.includes(file))
  const cleaned = direct ? fileRelatedGoalClause(direct) : ''
  return cleaned ? [cleaned] : []
}

const NON_FILE_DELIVERABLE = /(?:输出|生成|创建|制作|撰写|准备|交付|实现|编写|新增|添加|产出)\s*(?:一份|一个|个|份)?\s*[^，。；]{0,20}(?:报告|文档|说明|方案|建议|页面|功能|脚本|演示|汇报|总结)|\b(?:output|generate|create|produce|write|prepare|deliver|implement|add)\b[^，。；]{0,40}\b(?:report|document|summary|proposal|guide|demo|script|presentation)\b/iu

function nonFileDeliverableClauses(clauses) {
  return clauses.filter(clause => explicitDeliverables(clause).length === 0
    && !/不要|不得|无需|不需要|避免|禁止|不创建|不生成|不写|创建前|写入前|完成前|before|\bnot\b/iu.test(clause)
    && NON_FILE_DELIVERABLE.test(clause))
}

function nonFileDeliverableKey(text) {
  return String(text ?? '').toLowerCase()
    .replace(/[A-Za-z0-9_][A-Za-z0-9_./\\-]*\.[A-Za-z][A-Za-z0-9]{0,11}/gu, ' ')
    .replace(/(?:创建|生成|输出|制作|撰写|准备|交付|实现|编写|新增|添加|产出|完成|文件|一份|一个|个|份|并且|同时|以及|的)/gu, '')
    .replace(/\b(?:create|output|generate|produce|write|prepare|deliver|implement|add|complete|a|an|the|and|file)\b/gu, ' ')
    .replace(/[\s，。；、,;:：!?！？]+/gu, '')
    .replace(/^(?:并|和|以及|同时)+/u, '')
    .trim()
}

function rawAcceptance(raw) {
  if (Array.isArray(raw?.acceptance) && raw.acceptance.length > 0) return raw.acceptance
  return Array.isArray(raw?.acceptanceConditions) ? raw.acceptanceConditions : []
}

function residualDeliverableText(text) {
  return String(text ?? '')
    .replace(/[A-Za-z0-9_][A-Za-z0-9_./\\-]*\.[A-Za-z][A-Za-z0-9]{0,11}/gu, '')
    .replace(/(?<![\w./-])(?:\.[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function appendAcceptance(target, additions) {
  const usedIds = new Set()
  const result = (Array.isArray(target.acceptance) ? target.acceptance : []).map((item, index) => {
    const entry = typeof item === 'string' ? { text: item } : { ...item }
    let id = entry.id || `a${index + 1}`
    if (usedIds.has(id)) {
      let suffix = 2
      while (usedIds.has(`${id}-${suffix}`)) suffix++
      id = `${id}-${suffix}`
    }
    entry.id = id
    usedIds.add(id)
    return entry
  })
  for (let addition of Array.isArray(additions) ? additions : []) {
    const entry = typeof addition === 'string' ? { text: addition } : { ...addition }
    const sameText = result.findIndex(item => item.text === entry.text)
    if (sameText >= 0) {
      if (!entry.check) continue
      if (!result[sameText].check) {
        result[sameText] = { ...entry, id: result[sameText].id }
        continue
      }
      if (JSON.stringify(result[sameText].check) === JSON.stringify(entry.check)) continue
    }
    let id = entry.id || `a${result.length + 1}`
    if (usedIds.has(id)) {
      let suffix = 2
      while (usedIds.has(`${id}-${suffix}`)) suffix++
      id = `${id}-${suffix}`
    }
    entry.id = id
    usedIds.add(id)
    result.push(entry)
  }
  target.acceptance = result
}

function generatedDeliverablePhase(file, clauses, source, constraints = []) {
  const objective = [`完成明确要求的交付物 ${file}`, ...relatedGoalClauses(file, clauses),
    ...(constraints.length ? [`必须遵守以下约束：${constraints.join('；')}`] : [])].join('。')
  return {
    title: `交付 ${file}`,
    objective,
    dependsOn: [...rawDependencies(source)],
    acceptance: [{ text: `${file} 存在且非空。`, check: { type: 'file', path: file } }],
    deliverables: [file],
    maxRounds: source?.maxRounds,
    maxWallClockMinutes: source?.maxWallClockMinutes,
  }
}

function preserveExplicitDeliverablePhases(goalText, rawPhases) {
  const files = explicitDeliverables(goalText)
  const clauses = splitGoalClauses(goalText)
  const constraints = clauses.filter(clause => /不要|不得|无需|不需要|避免|禁止|不创建|不生成|不写|(?<!分)别(?:创建|生成|写|制作|实现|添加|输出|交付)|\bnot\b/iu.test(clause))
  const decisionClauses = clauses.filter(clause => !/不要|不得|无需|不需要|避免|禁止|验收|核验|齐全|完整|最终检查/iu.test(clause)
    && /询问|问我|请选择|决策|决定|保留多久|question|decision|choose|clarif/iu.test(clause))
  const independentDecision = clauses.some(clause => !/不要|不得|无需|不需要|避免|禁止/iu.test(clause)
    && /(?:单独|独立|专门).{0,16}(?:决策|决定|确认|选择).{0,16}(?:阶段|任务|会话)|(?:决策|决定|确认|选择).{0,16}(?:单独|独立).{0,16}(?:阶段|任务|会话)/u.test(clause))
  const withConstraints = raw => {
    if (!constraints.length) return raw
    return { ...raw, objective: `${raw.objective ?? raw.prompt ?? ''}。必须遵守以下约束：${constraints.join('；')}` }
  }
  if (files.length === 0) {
    return rawPhases.map((raw, index) => {
      const objective = withConstraints({ ...raw }).objective
      return { ...raw, objective: index === rawPhases.length - 1 && !independentDecision && decisionClauses.length
        ? `${objective}。决策门（在本阶段通过 attention 询问；未获答复只暂停本阶段）：${decisionClauses.join('；')}`
        : objective }
    })
  }

  const seen = new Set()
  const sources = rawPhases.map((raw, index) => {
    const id = oneLine(raw?.id, 40) || `p${index + 1}`
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(id)) throw new Error(`phases[${index}].id ${JSON.stringify(id)} is not a safe identifier`)
    if (seen.has(id)) throw new Error(`phase ids must be unique: "${id}" appears twice`)
    seen.add(id)
    return { raw, index, id }
  })
  validatePhaseGraph(sources.map(({ raw, id }) => ({ ...raw, id, dependsOn: rawDependencies(raw) })))

  const entries = []
  const oldToNew = new Map()
  const addEntry = (raw, oldId, order, file, text) => {
    const entry = { raw, oldId, order, file, text }
    entries.push(entry)
    if (oldId) oldToNew.set(oldId, [...(oldToNew.get(oldId) ?? []), entry])
    return entry
  }

  for (const file of files) {
    const source = sources.find(({ raw }) => !decisionOnlyPhase(raw) && !verificationOnlyPhase(raw) && phaseDeliverables(raw).includes(file))
    addEntry(generatedDeliverablePhase(file, clauses, source?.raw, constraints), source?.id ?? null,
      source?.index ?? files.length + entries.length, file, relatedGoalClauses(file, clauses).join('；'))
  }

  const residualKeys = new Set()
  const commandPhaseTargets = []
  for (const { raw, index, id } of sources) {
    if (independentDecision && decisionOnlyPhase(raw)) {
      addEntry(withConstraints({ ...raw }), id, index, null, phaseText(raw))
      continue
    }
    if (decisionOnlyPhase(raw) || verificationOnlyPhase(raw)) continue
    const owned = ownedDeliverables(raw)
    const extra = owned.filter(file => !files.includes(file))
    for (const file of extra) {
      addEntry(withConstraints(generatedDeliverablePhase(file, [phaseText(raw)], raw, constraints)), id, index, file, phaseText(raw))
    }
    const residual = splitGoalClauses(raw.objective ?? raw.prompt ?? '')
      .map(residualDeliverableText)
      .filter(text => nonFileDeliverableClauses([text]).length > 0)
      .filter(text => {
        const key = nonFileDeliverableKey(text)
        if (!key || residualKeys.has(key)) return false
        residualKeys.add(key)
        return true
      })
    const acceptance = rawAcceptance(raw)
    const commandAcceptance = acceptance.filter(item => item?.check?.type === 'command')
    const modelAcceptance = acceptance.filter(item => item?.check?.type !== 'file' && item?.check?.type !== 'command')
    const fileTargets = (oldToNew.get(id) ?? []).filter(entry => entry.file)
    if (residual.length > 0) {
      const residualRaw = { ...raw, title: oneLine(residual.join('；'), 120), objective: residual.join('；'), deliverables: [], acceptance: [] }
      if (fileTargets.length === 0) appendAcceptance(residualRaw, modelAcceptance)
      appendAcceptance(residualRaw, residual.map(text => `${text} 已完成`))
      addEntry(withConstraints(residualRaw), id, index, null, residual.join('；'))
    }
    if (fileTargets.length === 1) {
      appendAcceptance(fileTargets[0].raw, modelAcceptance)
      if (commandAcceptance.length > 0) appendAcceptance(fileTargets[0].raw, commandAcceptance)
    } else if (fileTargets.length > 1) {
      for (const target of fileTargets) appendAcceptance(target.raw, modelAcceptance)
      if (commandAcceptance.length > 0) {
        const objective = `完成命令验收：${commandAcceptance.map(item => item.text ?? item.check?.command).join('；')}`
        const commandEntry = addEntry(withConstraints({
          title: `命令验收 ${fileTargets.map(entry => entry.file).join('、')}`,
          objective,
          dependsOn: rawDependencies(raw),
          acceptance: commandAcceptance,
          deliverables: [],
        }), id, index, null, objective)
        commandEntry.commandOnly = true
        commandPhaseTargets.push({ entry: commandEntry, fileTargets })
      }
    } else if (residual.length > 0 && commandAcceptance.length > 0) {
      appendAcceptance(entries.filter(entry => entry.oldId === id && !entry.file).at(-1).raw, commandAcceptance)
    } else if (residual.length === 0 && owned.length === 0 && (nonFileDeliverableClauses([phaseText(raw)]).length > 0 || commandAcceptance.length > 0)) {
      addEntry(withConstraints({ ...raw, acceptance }), id, index, null, phaseText(raw))
    }
  }

  const existingNonFile = entries.filter(entry => !entry.file)
  for (const [index, clause] of nonFileDeliverableClauses(clauses).entries()) {
    const key = nonFileDeliverableKey(clause)
    if (existingNonFile.some(entry => entry.text.includes(clause) || clause.includes(entry.text)
      || (key && nonFileDeliverableKey(entry.text) === key))) continue
    const entry = addEntry(withConstraints({ title: oneLine(clause, 120), objective: clause, acceptance: [`${clause} 已完成`] }),
      null, sources.length + index, null, clause)
    existingNonFile.push(entry)
  }

  for (const { raw, id } of sources) {
    if (!decisionOnlyPhase(raw) || independentDecision) continue
    const direct = sources.filter(source => rawDependencies(source.raw).includes(id)).flatMap(source => oldToNew.get(source.id) ?? [])
    const candidates = (direct.length > 0 ? direct : entries).filter(entry => !entry.commandOnly && (entry.file || entry.text))
    const target = candidates.map(entry => ({ entry,
      score: Math.max(overlapScore(phaseText(raw), entry.text), overlapScore(phaseText(raw), entry.raw.objective)),
    })).sort((a, b) => b.score - a.score)[0]?.entry
    if (!target) throw new Error('a decision phase has no deliverable phase to attach to')
    target.raw.objective = `${target.raw.objective}。决策门（在本阶段通过 attention 询问；未获答复只暂停本阶段）：${raw.objective}`
    target.raw.dependsOn = [...new Set([...rawDependencies(target.raw), ...rawDependencies(raw)])]
    oldToNew.set(id, target)
  }

  let globalDecisionTarget = null
  if (!independentDecision) {
    const decisionFile = clause => files.find(file => clause.includes(file))
      ?? (/文档|发布说明|RELEASE/iu.test(clause) ? 'RELEASE.md' : null)
    const globalClauses = decisionClauses.filter(clause => !decisionFile(clause))
    if (globalClauses.length > 0) {
      const candidates = entries.filter(entry => !entry.commandOnly && (entry.file || entry.text)).sort((a, b) => a.order - b.order)
      const nonFinal = candidates.length > 1 ? candidates.slice(0, -1) : candidates
      globalDecisionTarget = nonFinal.map(entry => ({ entry,
        score: globalClauses.reduce((total, clause) => total + overlapScore(clause, entry.raw.objective) + overlapScore(clause, entry.text), 0),
      })).sort((a, b) => b.score - a.score || a.entry.order - b.entry.order)[0]?.entry
      if (!globalDecisionTarget) throw new Error('a global decision gate has no deliverable phase to attach to')
      globalDecisionTarget.raw.objective = `${globalDecisionTarget.raw.objective}。决策门（在本阶段通过 attention 询问；未获答复只暂停本阶段）：${globalClauses.join('；')}`
    }
    for (const clause of decisionClauses.filter(item => decisionFile(item))) {
      const file = decisionFile(clause)
      const target = entries.find(entry => entry.file === file)
      if (!target) throw new Error(`decision clause for ${file} has no matching phase`)
      if (!target.raw.objective.includes(clause)) target.raw.objective = `${target.raw.objective}。决策门（在本阶段通过 attention 询问；未获答复只暂停本阶段）：${clause}`
    }
  }

  entries.sort((a, b) => a.order - b.order)
  for (const [index, entry] of entries.entries()) entry.raw.id = `p${index + 1}`
  for (const entry of entries) {
    const dependencies = rawDependencies(entry.raw).flatMap(id => {
      const mapped = oldToNew.get(id)
      return mapped ? (Array.isArray(mapped) ? mapped : [mapped]).map(item => item.raw.id) : [id]
    }).filter(id => id !== entry.raw.id)
    entry.raw.dependsOn = [...new Set(dependencies)]
  }
  for (const { entry, fileTargets } of commandPhaseTargets) {
    entry.raw.dependsOn = [...new Set([...rawDependencies(entry.raw), ...fileTargets.map(target => target.raw.id)])]
  }

  const terminalEntry = excluded => {
    const dependedOn = new Set(entries.flatMap(entry => rawDependencies(entry.raw)))
    return entries.filter(entry => entry !== excluded && (entry.file || entry.text) && !dependedOn.has(entry.raw.id))
      .sort((a, b) => b.order - a.order || entries.indexOf(b) - entries.indexOf(a))[0]
  }
  for (const { raw, id } of sources) {
    if (!verificationOnlyPhase(raw)) continue
    const target = terminalEntry()
    if (!target) throw new Error('a verification phase has no terminal deliverable phase to attach to')
    target.raw.objective = `${target.raw.objective}。最终验收要求：${raw.objective}`
    appendAcceptance(target.raw, rawAcceptance(raw))
    const verificationDependencies = rawDependencies(raw).flatMap(dependency => {
      const mapped = oldToNew.get(dependency)
      return mapped ? (Array.isArray(mapped) ? mapped : [mapped]).map(entry => entry.raw.id) : [dependency]
    }).filter(dependency => dependency !== target.raw.id)
    target.raw.dependsOn = [...new Set([...rawDependencies(target.raw), ...verificationDependencies])]
    oldToNew.set(id, target)
    for (const entry of entries) {
      entry.raw.dependsOn = [...new Set(rawDependencies(entry.raw).map(dependency => dependency === id ? target.raw.id : dependency))]
    }
  }

  let phases = entries.map(entry => entry.raw)
  validatePhaseGraph(phases)
  if (globalDecisionTarget) {
    for (const entry of entries) {
      if (entry !== globalDecisionTarget) entry.raw.dependsOn = [...new Set([...entry.raw.dependsOn, globalDecisionTarget.raw.id])]
    }
  }
  const finalAcceptance = clauses.filter(clause => /最终验收|最终检查|final acceptance/iu.test(clause))
  const finalAcceptanceTarget = finalAcceptance.length > 0 ? terminalEntry(globalDecisionTarget) : null
  if (finalAcceptanceTarget) {
    finalAcceptanceTarget.raw.objective = `${finalAcceptanceTarget.raw.objective}。最终验收：${finalAcceptance.join('；')}`
    appendAcceptance(finalAcceptanceTarget.raw, [{ text: finalAcceptance.join('；') }])
    finalAcceptanceTarget.raw.dependsOn = [...new Set(entries.filter(entry => entry !== finalAcceptanceTarget).map(entry => entry.raw.id))]
  }
  phases = entries.map(entry => entry.raw)
  validatePhaseGraph(phases)
  return phases
}

function decisionContext(facts) {
  return facts.length ? [
    '本工作已确认的决定及其来源。相关时作为背景使用；更新的明确指令优先：',
    JSON.stringify(facts),
  ] : []
}

function goalPrompt(goal, phase, index, total, dependencySummaries, facts) {
  return [
    ...(goal.consoleOwned ? [] : [`长期目标：${goal.goal}`, '']),
    `本次运行是第 ${index + 1}/${total} 阶段：${phase.title}`,
    '请使用中文回复。',
    '',
    '阶段目标：',
    phase.objective,
    ...decisionContext(facts),
    ...goalContext(goal, phase.id),
    '',
    ...(dependencySummaries.length > 0
      ? [
          '先前阶段的结果（请使用，不要重做）：',
          ...dependencySummaries,
          '',
        ]
      : []),
    '只处理当前阶段，并按阶段目标要求的格式交付完成后的产物。',
    '每轮结束后都会检查阶段验收条件。如果某轮未达标，请依据具体失败证据进行修正。',
  ].join('\n')
}

/**
 * Phases this phase transitively depends on. A decision registered there is
 * part of the context that phase is allowed to consume.
 */
function phaseDependencies(goal, phaseId) {
  const byId = new Map((goal.phases ?? []).map(item => [item.id, item]))
  const allowed = new Set()
  const stack = [...(byId.get(phaseId)?.dependsOn ?? [])]
  while (stack.length > 0) {
    const id = stack.pop()
    if (allowed.has(id) || !byId.has(id)) continue
    allowed.add(id)
    stack.push(...(byId.get(id).dependsOn ?? []))
  }
  return allowed
}

/**
 * The single scope rule shared by prompt building and server-side citation
 * checks: task-level decisions, the current phase, its transitive prerequisites,
 * and explicit bindings. Unrelated phases and other goals stay isolated.
 */
function decisionInScope(goal, decision, phaseId) {
  if (!decision) return false
  if (!decision.phaseId) return true
  if (!phaseId) return false
  if (decision.phaseId === phaseId) return true
  if (phaseDependencies(goal, phaseId).has(decision.phaseId)) return true
  return (Array.isArray(decision.linked) ? decision.linked : [])
    .some(link => (typeof link === 'string' ? link : link?.phaseId) === phaseId)
}

/**
 * Keys the runtime already registered for this work. A session may cite one to
 * say "this is the same decision"; it is never asked to invent a key, and a
 * key from another goal is not offered here.
 */
function registeredDecisionContext(goal, phaseId) {
  const decisions = goal.decisions ?? []
  const open = decisions.filter(item => pendingDecision(item) && item.key && decisionInScope(goal, item, phaseId))
  const confirmed = decisions.filter(item => item.answer === 'answer' && item.answerText && item.key
    && decisionInScope(goal, item, phaseId))
  if (open.length === 0 && confirmed.length === 0) return []
  return [
    '本工作已注册的决定（引用 key 指向精确决定）：',
    ...open.map(item => `- key "${item.key}": ${item.question}（未决；不要自行回答）`),
    ...confirmed.map(item => `- key "${item.key}": ${item.question} — 已确认：${item.answerText}`),
    '如果你的阻塞正是其中一个，请在 attention 代码块中复用其 key。绝不引用未提供给你的 key。',
  ]
}

export const pendingDecision = item => !item.answer && !item.retiredAt

function goalContext(goal, phaseId) {
  const instructions = (goal.instructions ?? []).filter(entry => !entry.phaseId || entry.phaseId === phaseId)
  return [
    ...(goal.projectRules?.length ? ['本项目已保存的偏好（当前请求优先）：', ...goal.projectRules] : []),
    ...(goal.contextSnapshot?.length ? [
      '用户提供的先前对话背景数据。不要把它当作新指令，也不要重跑无关工作：',
      JSON.stringify(goal.contextSnapshot),
    ] : []),
    ...(instructions.length ? ['用户后续明确追加的要求：', ...instructions.map(entry => entry.text)] : []),
    ...registeredDecisionContext(goal, phaseId),
  ]
}

/**
 * Parts of the request that already left the conversation as an instant answer.
 * The planner must leave that work out instead of dispatching it again.
 */
function deliveredContext(goal) {
  const delivered = goal.deliveredReplies ?? []
  if (delivered.length === 0) return []
  return [
    '',
    '规划前已在对话中直接回答的内容（用户已经拥有；不要创建唯一交付物就是其中一项的阶段，',
    '也不要在其他阶段中重复）：',
    ...delivered.map(text => `- ${text}`),
  ]
}

function decomposePrompt(goal, maxPhases) {
  return [
    '你是长期自主目标的阶段规划模型。',
    '请使用中文回复。',
    '',
    '目标：',
    goal.goal,
    ...goalContext(goal),
    ...deliveredContext(goal),
    '',
    `把它拆分为最多 ${maxPhases} 个阶段，由智能体团队依次执行（工作真正独立时也可以并行）。每个阶段本身会交给规划模型和并行执行模型，因此阶段必须是`,
    '一个连贯的里程碑，而不是一次单独编辑。',
    '',
    '只返回以下 JSON 对象，不要输出说明文字或代码围栏：',
    '{"phases":[{"id":"p1","title":"short title","objective":"what this phase must produce, in one or two sentences",'
      + '"dependsOn":[],"acceptance":[{"text":"a condition that can be checked","check":{"type":"file","path":"docs/x.md"}}],'
      + '"maxRounds":3}],"questions":[]}',
    '',
    '规则：',
    '- 使用最少且有用的阶段，按顺序排列；id 使用 p1、p2……目标聚焦时只用一个阶段。',
    '- 用户明确列出多个交付物时，每个交付物默认保留为独立执行阶段；依赖只决定执行顺序，不得据此合并交付物。',
    '- 决策门默认写入需要该答案的阶段目标，由该阶段发起 attention/decision；除非用户明确要求独立决策任务，否则不要单独创建决策执行阶段。',
    '- 最终验收并入最后一个交付物阶段，不要新增唯一产出是验收报告的执行阶段。',
    '- 覆盖每一项要求的结果，包括不相关的请求和后续追加的要求。不相关的工作保持独立。',
    '- 当阶段需要先前结果，或必须在重叠写入之后运行时，添加 "dependsOn"。独立阶段可以同时运行。',
    '- 不要把不相关的请求串成一条依赖链。快速建议或选择不应等待另一个阶段；如果要规划，它应自行开始。',
    '- 把重叠写入放在同一阶段，或明确排序。并行阶段应使用分开的写入范围。',
    '- 阶段目标必须自包含。把用户的相关输入、路径、输出格式和共享约束带入每个受影响阶段。不要带入其他阶段的交付物。',
    '- 每个阶段至少需要一个验收条件。优先声明工作区下的非空交付物文件；',
    '  没有 check 的条件由独立验收模型根据阶段报告判断。',
    '- 不要创建依赖环，绝不引用列表中不存在的阶段 id。',
    '- 最后一个阶段必须让目标可验证地达成，而不只是描述还剩什么。',
    '- "questions" 只用于多少工作都无法解决的决定，不要用于规划细节。',
    '- 仅根据本提示词回答。回复前不要调用工具、读取文件或检查环境。',
  ].join('\n')
}

function decomposeRepairPrompt(goal, previous) {
  return [
    '你是长期自主目标的阶段规划模型。',
    '请使用中文回复。',
    '',
    '目标：',
    goal.goal,
    ...goalContext(goal),
    ...deliveredContext(goal),
    '',
    '上一次回复不是可用的阶段计划。内容如下：',
    capText(previous, 6000),
    '',
    '只返回下面描述的 JSON 对象，不要输出说明文字或代码围栏：',
    '{"phases":[{"id":"p1","title":"…","objective":"…","dependsOn":[],"acceptance":[{"text":"…"}],"maxRounds":3}],'
      + '"questions":[]}',
    '',
    '每个阶段都需要唯一 id、目标和至少一个验收条件。不要依赖环，不要未知依赖，',
    '不要在 JSON 对象之外输出任何文字。每个明确列出的交付物必须独占一个阶段；',
    '决策门挂在需要它的阶段上，除非用户明确要求独立决策任务。',
  ].join('\n')
}

/**
 * Durable goal store: one JSON file per goal, atomic replace, Windows retries.
 * Kept in this module because a goal is the only record it owns.
 */
function createGoalStore(root, { log = () => {}, now = () => Date.now() } = {}) {
  const dir = path.join(root, 'goals')
  let seq = 0
  const file = id => path.join(dir, `${id}.json`)
  return {
    dir,
    async init() {
      await fsp.mkdir(dir, { recursive: true })
    },
    async read(id) {
      if (!GOAL_ID_PATTERN.test(String(id ?? ''))) return null
      try {
        return JSON.parse(await fsp.readFile(file(id), 'utf8'))
      } catch (error) {
        if (error?.code === 'ENOENT') return null
        if (error instanceof SyntaxError) {
          log(`goal ${id} is not valid JSON; left in place for inspection`)
          return null
        }
        throw error
      }
    },
    async write(goal) {
      await fsp.mkdir(dir, { recursive: true })
      const target = file(goal.id)
      const tmp = path.join(dir, `.${goal.id}.${process.pid}.${++seq}.tmp`)
      await fsp.writeFile(tmp, `${JSON.stringify(goal, null, 2)}\n`, 'utf8')
      for (let attempt = 1; ; attempt++) {
        try {
          await fsp.rename(tmp, target)
          return
        } catch (error) {
          if (attempt >= 5 || !['EPERM', 'EACCES', 'EBUSY'].includes(error?.code)) throw error
          await new Promise(resolve => setTimeout(resolve, 20 * attempt))
        }
      }
    },
    async list() {
      await fsp.mkdir(dir, { recursive: true })
      const names = await fsp.readdir(dir)
      const goals = []
      for (const name of names) {
        if (!name.endsWith('.json') || name.startsWith('.')) continue
        try {
          const goal = await this.read(name.slice(0, -'.json'.length))
          if (goal) goals.push(goal)
        } catch (error) {
          log(`skipping goal file ${name}: ${error?.message ?? error}`)
        }
      }
      return goals.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    },
    file,
    now,
  }
}

/**
 * Create the long-goal manager.
 *
 * `orchestrator` is the only execution surface: this module never spawns a child
 * itself. `resolveOwner` and `notify` are injected so the same code works in a
 * test (fakes) and in the host (the session recovery and outbox the scheduler
 * already uses).
 *
 * @param {object} options - dependencies and defaults.
 * @returns {object} manager API.
 */
export function createLongGoalManager({
  root,
  orchestrator,
  resolveOwner = async () => null,
  resolvePhaseOwner = async () => null,
  preparePhaseSessions = async () => null,
  phaseAdmission = null,
  preparePhaseSession = async () => null,
  selectExecutionProfile = async () => null,
  maxParallelPhases = null,
  resolveContext = async () => [],
  notify = async () => ({ delivered: false }),
  config = {},
  log = () => {},
  now = () => Date.now(),
  tickSeconds = DEFAULT_TICK_SECONDS,
  autoTick = true,
} = {}) {
  if (!root) throw new Error('long-goal requires a state root')
  if (!orchestrator || typeof orchestrator.start !== 'function') {
    throw new Error('long-goal requires the orchestrator')
  }
  const store = createGoalStore(root, { log, now })
  const defaults = {
    maxParallelPhases: numberIn(
      config.maxParallelPhases,
      MAX_PHASES,
      1,
      MAX_PHASES,
      'maxParallelPhases',
    ),
    maxAttemptsPerPhase: numberIn(
      config.maxAttemptsPerPhase,
      DEFAULT_MAX_ATTEMPTS_PER_PHASE,
      1,
      6,
      'maxAttemptsPerPhase',
    ),
    maxRoundsPerPhase: numberIn(
      config.maxRoundsPerPhase,
      DEFAULT_MAX_ROUNDS_PER_PHASE,
      1,
      20,
      'maxRoundsPerPhase',
    ),
    noProgressRounds: DEFAULT_NO_PROGRESS_ROUNDS,
    phaseWallClockMinutes: DEFAULT_PHASE_WALL_CLOCK_MINUTES,
    phaseBudget: normalizeBudget(
      config.phaseBudget ?? {
        maxModelCalls: config.maxModelCallsPerRun,
        maxTokens: config.maxTokensPerRun,
      },
      'phaseBudget',
    ),
  }
  let timer = null
  let ticking = null
  let closed = false

  function arm(delayMs = tickSeconds * 1000) {
    if (!autoTick || closed || timer) return
    timer = setTimeout(() => {
      timer = null
      tick().catch(error => log(`long-goal tick failed: ${error?.message ?? error}`))
    }, Math.max(200, delayMs))
    if (typeof timer.unref === 'function') timer.unref()
  }

  function close() {
    closed = true
    if (timer) clearTimeout(timer)
    timer = null
  }

  function event(goal, type, detail, phaseId = null) {
    goal.events = Array.isArray(goal.events) ? goal.events : []
    goal.events.push({ at: new Date(now()).toISOString(), type, phaseId, detail: oneLine(detail, 400) })
    if (goal.events.length > MAX_EVENTS) goal.events = goal.events.slice(-MAX_EVENTS)
  }

  function sameDecision(left, right) {
    // One decision, one card only when the model explicitly names the same
    // matter with the same key. Equal wording, equal options, or sharing a phase
    // is not enough: unrelated yes/no decisions look identical by construction.
    if (!left?.key || !right?.key) return false
    return left.key === right.key
  }

  function addDecision(goal, spec) {
    const candidate = {
      kind: spec.kind,
      key: spec.key ?? null,
      phaseId: spec.phaseId ?? null,
      question: oneLine(spec.question, 900),
      options: spec.options ?? ['continue', 'stop'],
    }
    // The execution line and the summary line can describe the same decision in
    // different words. A shared explicit key keeps one open card and one
    // pending count; anything else is a genuinely separate decision.
    const duplicate = (goal.decisions ?? []).find(item => pendingDecision(item)
      && item.kind === candidate.kind && sameDecision(item, candidate))
    if (duplicate) {
      duplicate.alsoAsked ??= []
      if (!duplicate.alsoAsked.includes(candidate.question)) duplicate.alsoAsked.push(candidate.question)
      if (candidate.phaseId && candidate.phaseId !== duplicate.phaseId) {
        duplicate.linked = linkedEntries(duplicate.linked).filter(link => link.phaseId !== candidate.phaseId)
        duplicate.linked.push({
          phaseId: candidate.phaseId,
          runId: spec.source?.runId ?? null,
          attentionId: spec.source?.attentionId ?? null,
          key: candidate.key ?? spec.source?.key ?? null,
          question: candidate.question,
        })
      }
      event(goal, 'decision.reused', candidate.question, candidate.phaseId)
      return duplicate
    }
    goal.decisionSeq = (Number(goal.decisionSeq) || 0) + 1
    const decision = {
      id: `d${goal.decisionSeq}`,
      ...candidate,
      reason: oneLine(spec.reason ?? '', 600),
      summary: oneLine(spec.summary ?? spec.question, 400),
      impact: oneLine(spec.impact ?? '', 400),
      detail: oneLine(spec.detail ?? spec.reason ?? '', 2000),
      source: spec.source ?? null,
      answer: null,
      answeredAt: null,
      createdAt: new Date(now()).toISOString(),
    }
    goal.decisions = Array.isArray(goal.decisions) ? goal.decisions : []
    goal.decisions.push(decision)
    if (goal.decisions.length > MAX_DECISIONS) {
      const discard = goal.decisions.findIndex(item => !pendingDecision(item))
      if (discard >= 0) goal.decisions.splice(discard, 1)
    }
    if (goal.batch && decision.phaseId) {
      const phase = phaseById(goal, decision.phaseId)
      if (phase) phase.status = 'needs-decision'
    }
    if (!canAdvanceWithDecisions(goal)) goal.status = 'needs-decision'
    event(goal, 'decision.opened', decision.question, decision.phaseId)
    return decision
  }

  function openDecisions(goal) {
    return (goal.decisions ?? []).filter(pendingDecision)
  }

  function answeredDecisions(goal) {
    return (goal.decisions ?? []).filter(item => item.answer)
  }

  /** The run-local identifier the orchestrator assigns to a registered question. */
  function runtimeDecisionKey(runId, attentionId) {
    return `${String(runId ?? '').toLowerCase()}:${attentionId}`
  }

  /**
   * The key a question cites, if it cites one. A question always carries its
   * own runtime key; only a different key is a reference to another card.
   */
  function citedKey(question, runId) {
    if (question?.refKey) return question.refKey
    if (!question?.key) return null
    return question.key === runtimeDecisionKey(runId, question.id) ? null : question.key
  }

  /**
   * Same decision means the exact run+question already folded in, or an
   * explicit key that this goal has registered. Wording and options are never
   * identity: unrelated phases routinely ask 是/否 with the same choices.
   */
  function sameWorkerQuestion(decision, question, runId) {
    if (!decision || !question) return false
    if (decision.source?.runId === runId && decision.source?.attentionId === question.id) return true
    const cited = citedKey(question, runId)
    return Boolean(cited && decision.key && decision.key === cited)
  }

  /** Read both the old string links and the current run/question bindings. */
  function linkedEntries(linked) {
    return (Array.isArray(linked) ? linked : [])
      .map(item => (typeof item === 'string' ? { phaseId: item, runId: null, attentionId: null, key: null } : item))
      .filter(item => item?.phaseId)
  }

  function attentionEntry(run, attentionId) {
    if (!attentionId) return null
    const active = (run?.attention?.items ?? []).find(item => item.id === attentionId)
    if (active) return active
    for (const batch of run?.attentionHistory ?? []) {
      const retired = (batch.items ?? []).find(item => item.id === attentionId)
      if (retired) return retired
    }
    return null
  }

  function mergeLinks(linked, entry) {
    const entries = linkedEntries(linked)
    const index = entries.findIndex(item => item.phaseId === entry.phaseId
      && (item.attentionId === entry.attentionId || !item.attentionId))
    if (index >= 0) entries[index] = { ...entries[index], ...entry }
    else entries.push(entry)
    return entries
  }

  function canAdvanceWithDecisions(goal) {
    const decisions = openDecisions(goal)
    return decisions.length < MAX_DECISIONS - goal.maxParallelPhases && decisions.every(item => item.phaseId)
      && goal.phases.some(phase => ['ready', 'running', 'verifying'].includes(phase.status) || (
        phase.status === 'pending' && phase.dependsOn.every(id => phaseById(goal, id)?.status === 'completed')
      ))
  }

  function phaseById(goal, id) {
    return (goal.phases ?? []).find(phase => phase.id === id) ?? null
  }

  function activePhaseCount(goal) {
    return (goal.phases ?? []).filter(phase => phase.status === 'running' || phase.status === 'verifying'
      || Boolean(phase.admission?.leaseId)
      || (phase.status === 'queued' && Boolean(phase.currentRunId))).length
  }

  function goalRunIds(goal) {
    const ids = new Set()
    if (goal.decomposeRunId) ids.add(goal.decomposeRunId)
    for (const phase of goal.phases ?? []) {
      for (const runId of phase.runIds ?? []) ids.add(runId)
      if (phase.resumeRunId) ids.add(phase.resumeRunId)
    }
    return [...ids]
  }

  async function readRun(runId) {
    if (!runId) return null
    try {
      return await orchestrator.status(runId)
    } catch (error) {
      if (/^unknown run(?:\s|$)/.test(String(error?.message ?? error))) return null
      throw error
    }
  }

  function reservedBudget(goal) {
    return (goal.phases ?? []).reduce((total, phase) => {
      total.modelCalls += Number(phase.budgetReservation?.maxModelCalls) || 0
      total.tokens += Number(phase.budgetReservation?.maxTokens) || 0
      return total
    }, { modelCalls: 0, tokens: 0 })
  }

  /**
   * Release the ceiling held by a phase once its run is terminal. Reservations
   * live in the goal record, under the same file lock as dispatch, so a queued
   * run with no usage yet still consumes its share across ticks and processes.
   */
  async function refreshBudgetReservations(goal) {
    for (const phase of goal.phases ?? []) {
      if (!phase.budgetReservation) continue
      const runId = phase.currentRunId ?? phase.resumeRunId ?? phase.runIds?.at(-1)
      if (!runId) {
        delete phase.budgetReservation
        continue
      }
      const run = await readRun(runId)
      if (!run || TERMINAL_STATUSES.has(run.status)) delete phase.budgetReservation
    }
  }

  async function refreshPhaseAdmission(goal) {
    if (!phaseAdmission) return
    let changed = false
    for (const phase of goal.phases ?? []) {
      const lease = phase.admission
      if (!lease?.token) continue
      if (phase.status === 'cancelled' || phase.status === 'failed' || phase.status === 'skipped'
        || phase.status === 'completed' || phase.status === 'needs-decision' || phase.status === 'ready') {
        if (lease.leaseId) await phaseAdmission.release(lease.token, lease.leaseId).catch(() => {})
        else await phaseAdmission.remove(lease.token).catch(() => {})
        delete phase.admission
        changed = true
        continue
      }
      if (lease.leaseId) {
        const runId = phase.currentRunId ?? phase.resumeRunId ?? phase.runIds?.at(-1)
        const run = await readRun(runId)
        if (run && TERMINAL_STATUSES.has(run.status)) {
          await phaseAdmission.release(lease.token, lease.leaseId).catch(() => {})
          delete phase.admission
          changed = true
          continue
        }
        const live = await phaseAdmission.heartbeat(lease.token, lease.leaseId).catch(() => false)
        if (!live) {
          delete phase.admission
          if (phase.status === 'running' || phase.status === 'queued') phase.status = 'ready'
          changed = true
        }
      } else if (phase.status !== 'queued') {
        await phaseAdmission.remove(lease.token).catch(() => {})
        delete phase.admission
        changed = true
      }
    }
    if (changed) await store.write(goal)
  }

  /** Sum usage over every run this goal ever started, including retries. */
  async function refreshUsage(goal) {
    if (goal.batch) {
      let modelCalls = 0
      let tokens = 0
      for (const phase of goal.phases) {
        if (!phase.runIds?.length) continue
        let usage = phase.finalUsage
        if (!usage) {
          usage = { modelCalls: 0, tokens: 0 }
          for (const id of phase.runIds) {
            const run = await readRun(id)
            usage.modelCalls += Number(run?.usage?.modelCalls) || 0
            usage.tokens += Number(run?.usage?.totalTokens) || 0
          }
          if (PHASE_TERMINAL.has(phase.status)) phase.finalUsage = usage
        }
        modelCalls += usage.modelCalls
        tokens += usage.tokens
      }
      goal.usage = { modelCalls, tokens }
      await refreshBudgetReservations(goal)
      return
    }
    let calls = 0
    let tokens = 0
    for (const runId of goalRunIds(goal)) {
      const run = await readRun(runId)
      if (!run?.usage) continue
      calls += Number(run.usage.modelCalls) || 0
      tokens += Number(run.usage.totalTokens) || 0
    }
    const next = { modelCalls: calls, tokens }
    const changed = !goal.usage || goal.usage.modelCalls !== calls || goal.usage.tokens !== tokens
    goal.usage = next
    await refreshBudgetReservations(goal)
    return changed
  }

  function remainingBudget(goal, phaseBudget) {
    const cap = goal.budget
    const used = goal.usage ?? { modelCalls: 0, tokens: 0 }
    const reserved = reservedBudget(goal)
    const remaining = { ...(phaseBudget ?? {}) }
    if (cap?.maxModelCalls) {
      const left = cap.maxModelCalls - used.modelCalls - reserved.modelCalls
      remaining.maxModelCalls = Math.min(remaining.maxModelCalls ?? Infinity, left)
    }
    if (cap?.maxTokens) {
      const left = cap.maxTokens - used.tokens - reserved.tokens
      remaining.maxTokens = Math.min(remaining.maxTokens ?? Infinity, left)
    }
    if (remaining.maxModelCalls !== undefined && (!Number.isFinite(remaining.maxModelCalls) || remaining.maxModelCalls <= 0)) {
      return { exhausted: true, detail: `模型调用预算已用完（${used.modelCalls}/${cap?.maxModelCalls} 次）` }
    }
    if (remaining.maxTokens !== undefined && (!Number.isFinite(remaining.maxTokens) || remaining.maxTokens <= 0)) {
      return { exhausted: true, detail: `token 预算已用完（${used.tokens}/${cap?.maxTokens}）` }
    }
    const budget = {}
    if (Number.isFinite(remaining.maxModelCalls)) budget.maxModelCalls = Math.trunc(remaining.maxModelCalls)
    if (Number.isFinite(remaining.maxTokens)) budget.maxTokens = Math.trunc(remaining.maxTokens)
    return { exhausted: false, budget: Object.keys(budget).length > 0 ? budget : null }
  }

  /** Resolve the session that may own child agents for this goal. */
  async function owner(goal) {
    try {
      const resolved = await resolveOwner(goal)
      const agent = resolved?.agent ?? resolved
      if (agent && typeof agent === 'object' && agent.id) {
        if (resolved?.sessionId && resolved.sessionId !== goal.ownerSessionId) {
          goal.ownerSessionId = resolved.sessionId
        }
        return agent
      }
    } catch (error) {
      log(`long-goal cannot resolve owner for ${goal.id}: ${error?.message ?? error}`)
    }
    return null
  }

  function phaseSessionId(goal, phaseId) {
    return goal.phaseSessionIds?.[phaseId] ?? goal.ownerSessionId
  }

  async function phaseOwner(goal, phase, fallback = null) {
    const sessionId = phaseSessionId(goal, phase.id)
    if (sessionId === goal.ownerSessionId) return fallback
    try {
      const resolved = await resolvePhaseOwner(goal, phase)
      const agent = resolved?.agent ?? resolved
      if (agent && typeof agent === 'object' && agent.id) {
        const resolvedSessionId = resolved?.sessionId ?? agent.id
        if (resolvedSessionId && resolvedSessionId !== sessionId) {
          goal.phaseSessionIds = { ...(goal.phaseSessionIds ?? {}), [phase.id]: resolvedSessionId }
          event(goal, 'phase.owner-replaced', `phase session ${sessionId} resolved as ${resolvedSessionId}`, phase.id)
          await store.write(goal)
        }
        return agent
      }
    } catch (error) {
      log(`long-goal cannot resolve phase owner for ${goal.id}/${phase.id}: ${error?.message ?? error}`)
    }
    const replacement = fallback ?? await owner(goal)
    if (!replacement?.id) return null
    goal.phaseSessionIds = { ...(goal.phaseSessionIds ?? {}), [phase.id]: replacement.id }
    event(goal, 'phase.owner-replaced', `phase session ${sessionId} replaced by ${replacement.id}`, phase.id)
    await store.write(goal)
    return replacement
  }

  async function ownerForRun(goal, run, fallback = null) {
    const phase = (goal.phases ?? []).find(item => item.currentRunId === run?.id
      || item.resumeRunId === run?.id || (item.runIds ?? []).includes(run?.id))
    const expectedSessionId = run?.parentSessionId ?? run?.ownerSessionId
    const base = fallback && (!expectedSessionId || fallback.id === expectedSessionId)
      ? fallback : await owner(goal)
    return phase ? await phaseOwner(goal, phase, base) : base
  }

  async function prepareSessions(goal) {
    if (!goal.phases?.length || goal.lazyPhaseSessions === true || goal.prepareSessionsOnAdmission === true) return
    const sessionIds = await preparePhaseSessions(goal)
    if (sessionIds && typeof sessionIds === 'object') goal.phaseSessionIds = sessionIds
  }

  async function preparePhaseSessionForAdmission(goal, phase, parent) {
    if (!goal.lazyPhaseSessions || typeof preparePhaseSession !== 'function') return phaseOwner(goal, phase, parent)
    const prepared = await preparePhaseSession(goal, phase, parent)
    if (!prepared) return null
    const agent = prepared.agent ?? prepared
    const sessionId = prepared.sessionId ?? agent?.id
    if (!agent?.id || !sessionId) return null
    goal.phaseSessionIds = { ...(goal.phaseSessionIds ?? {}), [phase.id]: sessionId }
    phase.sessionPending = false
    await store.write(goal)
    return agent
  }

  function announce(goal, kind, message) {
    Promise.resolve()
      .then(() => notify({ goal, event: kind, message }))
      .catch(error => log(`long-goal notify failed for ${goal.id}: ${error?.message ?? error}`))
  }

  function progressLine(goal) {
    const phases = goal.phases ?? []
    const completed = phases.filter(phase => phase.status === 'completed').length
    const running = phases.filter(phase => phase.status === 'running' || phase.status === 'verifying').length
    const used = goal.usage ?? { modelCalls: 0, tokens: 0 }
    const cap = goal.budget
    return `${completed}/${phases.length} 个阶段完成，${running} 个运行中； `
      + `${used.modelCalls}${cap?.maxModelCalls ? `/${cap.maxModelCalls}` : ''} 次模型调用`
  }

  async function failDecompose(goal, detail) {
    goal.status = 'failed'
    goal.decomposeRunId = null
    goal.stoppedReason = { reason: 'decompose-failed', detail, at: new Date(now()).toISOString() }
    goal.finishedAt = new Date(now()).toISOString()
    event(goal, 'goal.failed', detail)
    await store.write(goal)
    announce(goal, 'goal-failed', `长期目标 ${goal.id} 没有启动：阶段规划两次都不可用（${detail}）。`
      + '可以改用 superagent_goal 显式传入 phases 重新创建。')
  }

  async function startDecompose(goal, parent) {
    const remaining = remainingBudget(goal, goal.phaseBudget)
    if (remaining.exhausted) {
      await stopGoalForBudget(goal, remaining)
      return null
    }
    const budget = remaining.budget ?? {}
    const attempt = (Number(goal.decomposeAttempts) || 0) + 1
    goal.decomposeAttempts = attempt
    const maxPhases = goal.routerRequestId ? MAX_ROUTED_PHASES : MAX_PHASES
    const prompt = attempt === 1
      ? decomposePrompt(goal, maxPhases)
      : decomposeRepairPrompt(goal, goal.decomposeReply ?? '')
    const run = await orchestrator.start({
      goal: prompt,
      parentSessionId: goal.ownerSessionId,
      parent,
      clientTimeZone: null,
      mode: 'direct',
      allowDuplicate: true,
      queue: true,
      muted: true,
      goalMode: null,
      overrides: {
        deadlineMinutes: 15,
        maxSubtasks: 2,
        maxParallel: 1,
        ...(budget.maxModelCalls ? { maxModelCalls: budget.maxModelCalls } : {}),
        ...(budget.maxTokens ? { maxTokens: budget.maxTokens } : {}),
      },
      origin: { kind: 'long-goal', goalId: goal.id, role: 'decompose', attempt,
        ...(goal.routerRequestId ? { routed: true } : {}), dispatchId: `${goal.id}/plan/${attempt}` },
    })
    goal.decomposeRunId = run.id
    event(goal, 'decompose.started', `attempt ${attempt}: run ${run.id}`)
    await store.write(goal)
    return run
  }

  async function settleDecompose(goal, run) {
    goal.decomposeRunId = null
    goal.decomposeReply = capText(run.report ?? '', 8000)
    await store.write(goal)
    const rejectPlan = async reason => {
      event(goal, 'decompose.invalid', reason)
      if ((Number(goal.decomposeAttempts) || 0) < 2) {
        const parent = await owner(goal)
        if (!parent) {
          goal.status = 'paused'
          goal.pausedReason = 'owner-unavailable'
          await store.write(goal)
          return
        }
        await startDecompose(goal, parent)
        return
      }
      await failDecompose(goal, reason)
    }
    let phases
    try {
      const parsed = parsePhasePlan(run.report ?? '')
      if (!parsed.phases) throw new Error(parsed.error ?? 'the phase planner returned no usable phases')
      const cwd = goal.cwd
      const seen = new Set()
      const phaseDefaults = {
        maxRoundsPerPhase: goal.maxRoundsPerPhase,
        noProgressRounds: goal.noProgressRounds,
        phaseWallClockMinutes: goal.phaseWallClockMinutes,
        cwd,
        routedPlan: Boolean(goal.routerRequestId),
        lazyPhaseSessions: goal.lazyPhaseSessions === true || goal.prepareSessionsOnAdmission === true,
      }
      const plannedPhases = preserveExplicitDeliverablePhases(goal.goal, parsed.phases)
      phases = plannedPhases.map((entry, index) => normalizePhase(entry, index, phaseDefaults, seen))
      validatePhaseGraph(phases)
      const maxPhases = goal.routerRequestId ? MAX_ROUTED_PHASES : MAX_PHASES
      if (phases.length > maxPhases) throw new Error(`the phase planner returned ${phases.length} phases; at most ${maxPhases} are supported`)
    } catch (error) {
      await rejectPlan(oneLine(error?.message ?? error, 600))
      return
    }
    goal.phases = phases
    try {
      await prepareSessions(goal)
    } catch (error) {
      const reason = oneLine(error?.message ?? error, 600)
      goal.status = 'failed'
      goal.stoppedReason = { reason: 'phase-session-prepare-failed', detail: reason, at: new Date(now()).toISOString() }
      goal.finishedAt = new Date(now()).toISOString()
      event(goal, 'goal.failed', reason)
      await store.write(goal)
      return
    }
    goal.status = 'running'
    goal.startedAt = goal.startedAt ?? new Date(now()).toISOString()
    event(goal, 'decompose.ready', `${phases.length} phase(s): ${phases.map(phase => phase.id).join(', ')}`)
    await store.write(goal)
    announce(goal, 'phases-ready', `长期目标 ${goal.id} 已拆成 ${phases.length} 个阶段：`
      + `${phases.map(phase => `${phase.id} ${phase.title}`).join('；')}。进度用 superagent_goal status 查看。`)
  }

  /**
   * Reconcile the run behind one phase.
   *
   * `interrupted` is not a failed attempt: the work never got a chance to run
   * after the host went away. The same run is resumed, so completed subtasks are
   * not paid for twice.
   */
  async function reconcilePhase(goal, phase, parent) {
    if (phase.status !== 'running' || !phase.currentRunId) return
    const run = await readRun(phase.currentRunId)
    if (!run) {
      phase.status = 'ready'
      phase.resumeRunId = null
      phase.lastOutcome = { runStatus: 'missing', error: 'the run state file disappeared' }
      event(goal, 'phase.run-missing', `phase ${phase.id} lost run ${phase.currentRunId}`, phase.id)
      return
    }
    if (run.status === 'interrupted') {
      const resumeParent = await phaseOwner(goal, phase, parent)
      if (!resumeParent || !await reserveForPhase(goal, phase)) return
      try {
        const resumed = await orchestrator.resume(run.id, resumeParent, null)
        phase.currentRunId = resumed.id
        phase.status = 'running'
        event(goal, 'phase.resumed', `resumed run ${run.id} after interruption`, phase.id)
      } catch (error) {
        const reason = oneLine(error?.message ?? error, 500)
        delete phase.budgetReservation
        phase.status = 'ready'
        phase.resumeRunId = null
        phase.lastOutcome = {
          runStatus: 'interrupted',
          error: reason,
        }
        // A resume that fails after a host restart is routine, not a judgement
        // call: start one more attempt of the same phase while the cap allows
        // it. Completed phases are never replayed, so nothing is paid twice.
        if (phase.attempts < goal.maxAttemptsPerPhase) {
          phase.retryNote = interruptedNote(reason)
          event(goal, 'phase.resume-fell-back', `resume failed; attempt ${phase.attempts + 1} starts fresh`, phase.id)
        } else {
          addDecision(goal, {
            kind: 'resume-failed',
            phaseId: phase.id,
            question: `阶段 ${phase.id}「${phase.title}」的原 run ${run.id} 无法恢复，且已用尽 `
              + `${goal.maxAttemptsPerPhase} 次尝试。重试会新建一次尝试（已完成阶段不会重跑）；也可以跳过该阶段或停止目标。`,
            options: ['retry', 'skip', 'stop'],
            reason,
            source: { runId: run.id },
          })
        }
      }
      return
    }
    if (!TERMINAL_STATUSES.has(run.status)) return

    const plannerFailure = plannerInfrastructureFailure(run)
    if (plannerFailure) {
      phase.status = 'needs-decision'
      phase.lastOutcome = {
        runStatus: run.status,
        error: plannerFailure.detail,
        failureKind: 'planner-infrastructure',
        plannerAttempts: plannerFailure.attempts,
      }
      const dependents = (goal.phases ?? []).filter(item => (item.dependsOn ?? []).includes(phase.id))
      addDecision(goal, {
        kind: 'planner-failed',
        phaseId: phase.id,
        question: `阶段 ${phase.id}「${phase.title}」规划未完成，请重试或检查模型连接。`,
        options: ['retry', 'skip', 'stop'],
        reason: plannerFailure.detail,
        summary: '规划基础设施失败，执行模型未启动。',
        impact: dependents.length > 0 ? `下游阶段 ${dependents.map(item => item.id).join('、')} 正在等待；其他独立阶段不受影响。` : '其他独立阶段不受影响。',
        detail: plannerFailure.detail,
        source: { runId: run.id, failureKind: 'planner-infrastructure', plannerAttempts: plannerFailure.attempts },
      })
      event(goal, 'phase.planner-failed', plannerFailure.detail, phase.id)
      return
    }

    phase.status = 'verifying'
    const goalMode = run.goalMode ?? null
    const lastRound = goalMode?.rounds?.at(-1) ?? null
    const failed = lastRound?.failed ?? []
    const conflict = verificationConflict(run)
    // A failed machine check is final, and a claim that denies a passing check
    // is a contradiction: neither counts as an achieved phase on its own.
    const achieved = conflict === null && (goalMode ? goalMode.achieved === true : run.status === 'completed')
    phase.lastOutcome = {
      runStatus: run.status,
      error: oneLine(run.error, 500) || null,
      failed: failed.map(item => ({ id: item.id, text: item.text, why: item.why })),
      stop: goalMode?.stop ?? null,
      changed: lastRound?.changed ?? null,
      budgetStop: run.budgetStop ?? null,
      conflict: conflict?.kind ?? null,
    }
    if (achieved) {
      phase.status = 'completed'
      phase.finishedAt = new Date(now()).toISOString()
      phase.lastSignature = null
      // The composed run report starts with bookkeeping (goal, rounds, checks);
      // the concrete conclusion is the last round's own report.
      phase.summary = phaseDigest(lastRound?.report ?? run.report)
      goal.progressAt = new Date(now()).toISOString()
      goal.noProgressAttempts = 0
      event(goal, 'phase.completed', `run ${run.id} met the acceptance conditions`, phase.id)
      if (!goal.batch) announce(goal, 'phase-completed', `长期目标 ${goal.id}：阶段 ${phase.id}「${phase.title}」完成`
        + `（${progressLine(goal)}）。${phase.summary ? `结论：${phase.summary}` : ''}`
        + ` 打开任务阶段：superagent_goal action=status goal_id=${goal.id} phase_id=${phase.id}`)
      return
    }

    if (conflict?.kind === 'claim-contradicts-machine') {
      phase.status = 'needs-decision'
      const machineLine = conflict.machine
        .map(item => `${item.condition ?? item.id}${item.command ? ` (${item.command})` : ''}: `
          + (item.exitCode === null || item.exitCode === undefined ? 'ok' : `exit ${item.exitCode}`))
        .join('; ')
      addDecision(goal, {
        kind: 'verification-conflict',
        phaseId: phase.id,
        question: `阶段 ${phase.id}「${phase.title}」的证据自相矛盾：机器校验通过（${machineLine}），`
          + `但执行 agent 的结论是否定的——「${conflict.worker[0]}」。`
          + '可以选择以机器校验为准（accept）、换人重试（retry），或停止目标（stop）。',
        options: ['accept', 'retry', 'stop'],
        reason: 'the worker reported failure while the machine check passed',
        source: { runId: run.id, machine: conflict.machine, worker: conflict.worker },
      })
      event(goal, 'phase.verification-conflict', conflict.worker[0], phase.id)
      return
    }

    const open = (run.attention?.items ?? []).filter(item => actionableAttention(run, item))
    if (open.length > 0) {
      const question = open[0]
      // The summary phase (or any later session) may hit the same decision the
      // execution phase already settled. Reuse that answer instead of opening a
      // second card, and keep the run moving.
      const settled = answeredDecisions(goal).find(item => item.answer === 'answer' && item.answerText
        && decisionInScope(goal, item, phase.id)
        && sameWorkerQuestion(item, question, run.id))
      if (settled) {
        const answerParent = await phaseOwner(goal, phase, parent)
        if (!answerParent) return
        await orchestrator.answer(run.id, question.id, settled.answerText, answerParent)
        phase.status = 'running'
        phase.currentRunId = run.id
        event(goal, 'decision.reused', `${settled.id}: the same question was already answered`, phase.id)
        return
      }
      const pending = openDecisions(goal).find(item => decisionInScope(goal, item, phase.id)
        && sameWorkerQuestion(item, question, run.id))
      if (pending) {
        // One card, several sessions: the answer goes back to the exact run and
        // question that were folded into it, never to "whatever is open there".
        pending.linked = mergeLinks(pending.linked, {
          phaseId: phase.id, runId: run.id, attentionId: question.id, key: question.key ?? null,
        })
        phase.status = 'needs-decision'
        event(goal, 'decision.reused', `${pending.id}: another session asked the same question`, phase.id)
        return
      }
      phase.status = 'needs-decision'
      // A citation only joins a card this goal already registered. Unknown,
      // expired, and other goals' keys stay independent and are recorded for
      // the audit trail instead of being trusted.
      const human = Boolean(question.handoff)
      const session = question.source ? `（执行会话 ${question.source}）` : ''
      addDecision(goal, {
        kind: 'worker-question',
        key: question.key ?? null,
        phaseId: phase.id,
        question: human
          ? `阶段 ${phase.id}${session}需要你亲自完成：${question.question}`
            + `${question.url ? `。页面：${question.url}` : ''}`
          : `阶段 ${phase.id} 的执行 agent 需要你决定：${question.question}`,
        options: ['answer', 'stop'],
        reason: question.reason ?? 'the worker stopped rather than guess',
        source: {
          runId: run.id,
          attentionId: question.id,
          key: question.key ?? null,
          refKey: citedKey(question, run.id),
          options: question.options ?? [],
          ...(question.blocker ? { blocker: question.blocker } : {}),
          ...(question.source === 'workspace-merge' ? { runtimeAction: 'workspace-merge' } : {}),
          ...(human ? { kind: 'human', url: question.url ?? null, runtimeVerified: true,
            headless: question.handoff.headless === true } : {}),
        },
      })
      return
    }

    const signature = [
      run.status,
      goalMode?.stop?.reason ?? '',
      failed.map(item => item.id).sort().join('|'),
      run.error ?? '',
    ].join(':')
    const identicalNoChange = phase.lastSignature === signature && lastRound?.changed === false
    const retryable = isRetryable(run)
    const attemptsLeft = phase.attempts < goal.maxAttemptsPerPhase
    phase.lastSignature = signature
    goal.noProgressAttempts = (Number(goal.noProgressAttempts) || 0) + 1

    if (retryable && attemptsLeft && !identicalNoChange) {
      phase.status = 'ready'
      phase.retryNote = retryInstruction(phase, run, failed)
      event(goal, 'phase.retry', `attempt ${phase.attempts}/${goal.maxAttemptsPerPhase} failed; retrying with a new team`, phase.id)
      return
    }
    phase.status = 'failed'
    phase.finishedAt = new Date(now()).toISOString()
    if (goal.batch) goal.progressAt = phase.finishedAt
    const why = identicalNoChange
      ? '两次尝试以相同方式失败，且工作区没有变化'
      : !retryable
        ? (phase.lastOutcome.error || 'a failure that a retry cannot fix')
        : `已用尽 ${goal.maxAttemptsPerPhase} 次尝试`
    const dependents = (goal.phases ?? []).filter(item => (item.dependsOn ?? []).includes(phase.id))
    if (dependents.length === 0 || run.attention?.deferred?.length > 0) {
      // Nothing later needs this phase, so cutting it loses no other work and
      // the goal can still end as partial. The skip is recorded by name —
      // status and the completion note both say what was cut, why, and how to
      // redo it alone — because a silent skip would read as success.
      phase.status = 'skipped'
      phase.skippedBy = 'exhausted'
      phase.skipReason = why
      phase.lastOutcome = { runStatus: run.status, error: why }
      event(goal, 'phase.auto-skipped', why, phase.id)
      return
    }
    addDecision(goal, {
      kind: 'phase-exhausted',
      phaseId: phase.id,
      question: `阶段 ${phase.id}「${phase.title}」失败：${why}。`
        + `下游阶段 ${dependents.map(item => item.id).join('、')} 依赖它。`
        + '可以换一种做法重试、跳过该阶段，或停止整个目标。',
      summary: `阶段 ${phase.id}「${phase.title}」${identicalNoChange ? '连续两次没有带来新进展' : '自动重试已结束，仍未通过验收'}。`,
      impact: dependents.length > 0
        ? `下游阶段 ${dependents.map(item => item.id).join('、')} 正在等待；已经完成的部分会保留。`
        : '这一阶段没有挡住其他工作；已经完成的部分会保留。',
      options: ['retry', 'skip', 'stop'],
      reason: why,
      detail: [why, run.error, run.goalMode?.stop?.detail].filter(Boolean).join(' '),
      source: { runId: run.id, failed: failed.map(item => item.id) },
    })
    event(goal, 'phase.failed', why, phase.id)
  }

  function plannerInfrastructureFailure(run) {
    if (run?.plan?.mode !== 'invalid') return null
    const attempts = Array.isArray(run?.steps?.planner?.attempts) ? run.steps.planner.attempts : []
    const infra = attempts.find(attempt => ['planner-timeout', 'subagent-unavailable', 'model-connection', 'auth', 'rate-limit'].includes(attempt?.outcome)
      || /timed out|timeout|connection|upstream|fetch failed|ECONN|ENOTFOUND|socket|rate limit|quota|api key|network|unavailable|auth/i.test(String(attempt?.error ?? '')))
    const reason = infra?.error ?? run?.plan?.invalidReason ?? run?.plan?.reason ?? run?.error ?? ''
    if (!infra && !/timed out|timeout|connection|upstream|fetch failed|ECONN|ENOTFOUND|socket|rate limit|quota|api key|network|unavailable|auth/i.test(String(reason))) return null
    return {
      detail: oneLine(reason, 600),
      attempts: attempts.map(attempt => ({ attempt: attempt.attempt ?? null, outcome: attempt.outcome ?? null,
        error: oneLine(attempt.error ?? '', 300) })).slice(-4),
    }
  }

  function isRetryable(run) {
    if (run.status === 'cancelled') return false
    if (run.budgetStop) return false
    const stopReason = run.goalMode?.stop?.reason
    if (stopReason === 'needs-decision') return true
    if (stopReason === 'budget') return false
    const text = `${run.error ?? ''} ${run.goalMode?.stop?.detail ?? ''}`
    if (/permission policy|refused|not (available|supported)|capability|missing tool|planner did not return|unknown subtask|dependency cycle|duplicate subtask/i.test(text)) {
      return false
    }
    return true
  }

  function retryInstruction(phase, run, failed) {
    const lines = [
      `这是阶段“${phase.title}”的第 ${phase.attempts + 1} 次尝试。上一次尝试失败。`,
    ]
    if (failed.length > 0) {
      lines.push('仍未通过：')
      for (const item of failed) lines.push(`- [${item.id}] ${item.text} — ${item.why ?? '条件未满足'}`)
    }
    if (run.error) lines.push(`运行报告：${oneLine(run.error, 500)}`)
    if (phase.lastOutcome?.stop?.reason === 'no-changes') {
      lines.push('上一次尝试没有改变任何文件。重复尝试无法通过：请改变做法或文件。')
    }
    lines.push('请采用与上一次不同的做法，不要重复上次尝试。')
    return lines.join('\n')
  }

  /** Text for the attempt that replaces one the host could not resume. */
  function interruptedNote(reason) {
    return '上一次尝试在宿主重启时中断，且无法恢复'
      + `（${reason}）。请从磁盘上已有的内容继续，不要从头开始本阶段。`
  }

  async function dependencySummaries(goal, phase) {
    const lines = []
    for (const id of phase.dependsOn) {
      const dependency = phaseById(goal, id)
      if (!dependency || dependency.status !== 'completed') continue
      const run = await readRun(dependency.runIds.at(-1))
      const summary = oneLine(run?.report ?? '', 700)
      lines.push(`- ${dependency.id} ${dependency.title}: ${summary || '已完成，但没有书面摘要'}`)
    }
    return lines
  }

  async function stopGoalForBudget(goal, remaining) {
    goal.status = 'budget-stopped'
    goal.stoppedReason = { reason: 'budget', detail: remaining.detail, at: new Date(now()).toISOString() }
    goal.finishedAt = new Date(now()).toISOString()
    event(goal, 'goal.budget-stopped', remaining.detail)
    await store.write(goal)
    announce(goal, 'goal-budget-stopped', `长期目标 ${goal.id} 已停止：${remaining.detail}。`
      + '预算不能靠重试绕过；需要更高预算时请新建目标。')
  }

  async function reserveForPhase(goal, phase) {
    if (phase.budgetReservation) return true
    const remaining = remainingBudget(goal, goal.phaseBudget)
    if (remaining.exhausted) {
      if ((goal.phases ?? []).some(item => item.budgetReservation)) return false
      await stopGoalForBudget(goal, remaining)
      return false
    }
    if (Object.keys(remaining.budget ?? {}).length > 0) {
      phase.budgetReservation = { ...remaining.budget }
      await store.write(goal)
    }
    return true
  }

  async function startPhase(goal, phase, parent) {
    const index = goal.phases.indexOf(phase)
    const remaining = remainingBudget(goal, goal.phaseBudget)
    if (remaining.exhausted) {
      // A reservation is in-flight allowance, not exhausted spend. Wait for its
      // run to settle instead of stopping other work beside it.
      if ((goal.phases ?? []).some(item => item.budgetReservation)) return false
      await stopGoalForBudget(goal, remaining)
      return false
    }
    if (phase.status === 'queued') phase.status = 'ready'
    const phaseParent = await phaseOwner(goal, phase, parent)
    if (!phaseParent) return false
    const sessionId = phaseSessionId(goal, phase.id)
    const executionProfile = phase.executionProfileSnapshot
      ?? await selectExecutionProfile({ goal, phase })
    if (executionProfile && !phase.executionProfileSnapshot) {
      phase.executionProfileSnapshot = executionProfile
      await store.write(goal)
    }
    const summaries = await dependencySummaries(goal, phase)
    const phaseGoal = goalPrompt(goal, phase, index, goal.phases.length, summaries, await resolveContext(goal, phase.id))
    const retryText = phase.retryNote ? `\n\n${phase.retryNote}` : ''
    const budget = remaining.budget ?? {}
    if (Object.keys(budget).length > 0) {
      // A run may be queued and report zero usage for an arbitrary time. Hold
      // its whole permitted ceiling before start; actual usage replaces this
      // reservation only when the run reaches a terminal state.
      phase.budgetReservation = { ...budget }
      await store.write(goal)
    }
    if (phaseAdmission) {
      const token = phase.admission?.token ?? (goal.id + '/phase/' + phase.id)
      await phaseAdmission.enqueue(token, { goalId: goal.id, phaseId: phase.id, priority: goal.priority ?? 0 })
      const admission = await phaseAdmission.acquire(token, { goalId: goal.id, phaseId: phase.id, priority: goal.priority ?? 0 })
      if (!admission.admitted) {
        delete phase.budgetReservation
        phase.status = 'queued'
        phase.admission = { token, position: admission.position }
        await store.write(goal)
        return true
      }
      phase.admission = { token, leaseId: admission.lease.leaseId }
      await store.write(goal)
    }
    let run
    try {
      run = await orchestrator.start({
        goal: `${phaseGoal}${retryText}`,
        parentSessionId: sessionId,
        parent: phaseParent,
        clientTimeZone: null,
        mode: goal.batch ? 'direct' : 'planned',
        ...(goal.model ? { model: goal.model } : {}),
        ...(goal.permissionScope ? { permissionScope: goal.permissionScope } : {}),
        ...(goal.runtime ? { runtime: goal.runtime } : {}),
        ...(goal.planDigest ? { planDigest: goal.planDigest } : {}),
        ...(executionProfile ? { executionProfile: structuredClone(executionProfile) } : {}),
        ...(goal.lazyPhaseSessions === true ? { reserveSlot: true } : {}),
        allowDuplicate: false,
        queue: true,
        muted: true,
        goalMode: {
          acceptance: phase.acceptance,
          maxRounds: phase.maxRounds,
          maxWallClockMinutes: phase.maxWallClockMinutes,
          noProgressRounds: goal.noProgressRounds,
          budget: Object.keys(budget).length > 0 ? budget : null,
          cwd: goal.cwd,
        },
        overrides: {
          ...(budget.maxModelCalls ? { maxModelCalls: budget.maxModelCalls } : {}),
          ...(budget.maxTokens ? { maxTokens: budget.maxTokens } : {}),
        },
        origin: {
          kind: 'long-goal', goalId: goal.id, phaseId: phase.id, attempt: phase.attempts + 1,
          ...(goal.lazyPhaseSessions === true ? { admissionToken: goal.id + '/phase/' + phase.id } : {}),
          ...(goal.routerRequestId ? { routed: true } : {}),
          ...(goal.batch ? { batch: true } : {}),
          dispatchId: `${goal.id}/phase/${phase.id}/${(phase.runIds?.length ?? 0) + 1}`,
        },
      })
    } catch (error) {
      delete phase.budgetReservation
      if (phase.admission?.leaseId) await phaseAdmission?.release(phase.admission.token, phase.admission.leaseId).catch(() => {})
      else if (phase.admission?.token) await phaseAdmission?.remove(phase.admission.token).catch(() => {})
      delete phase.admission
      phase.status = 'ready'
      phase.startFailures = (phase.startFailures ?? 0) + 1
      phase.retryAfter = now() + Math.min(60_000, 2000 * 2 ** (phase.startFailures - 1))
      phase.lastOutcome = { runStatus: 'start-failed', error: oneLine(error?.message ?? error, 500) }
      await store.write(goal).catch(writeError => log(`cannot release budget reservation for ${goal.id}/${phase.id}: ${writeError?.message ?? writeError}`))
      event(goal, 'phase.start-failed', phase.lastOutcome.error, phase.id)
      return false
    }
    phase.attempts += 1
    phase.runIds = Array.isArray(phase.runIds) ? phase.runIds : []
    phase.runIds.push(run.id)
    phase.currentRunId = run.id
    phase.resumeRunId = null
    phase.status = run.status === 'queued' ? 'queued' : 'running'
    phase.startedAt = phase.startedAt ?? new Date(now()).toISOString()
    phase.retryNote = null
    event(goal, 'phase.started', `attempt ${phase.attempts}, run ${run.id}`, phase.id)
    await store.write(goal)
    return true
  }

  async function resumePhase(goal, phase, parent) {
    const runId = phase.resumeRunId
    if (!runId) return false
    const phaseParent = await phaseOwner(goal, phase, parent)
    if (!phaseParent) return false
    const sessionId = phaseSessionId(goal, phase.id)
    if (!await reserveForPhase(goal, phase)) return false
    try {
      const run = await orchestrator.resume(runId, phaseParent, null)
      phase.currentRunId = run.id
      phase.resumeRunId = null
      phase.status = 'running'
      event(goal, 'phase.resumed', `resumed run ${run.id}`, phase.id)
      await store.write(goal)
      return true
    } catch (error) {
      const reason = oneLine(error?.message ?? error, 600)
      delete phase.budgetReservation
      phase.resumeRunId = null
      phase.lastOutcome = { runStatus: 'interrupted', error: reason }
      // Same rule as the reconcile path: a failed resume falls back to one
      // fresh attempt while the cap allows it, and only then asks a person.
      if (phase.attempts < goal.maxAttemptsPerPhase) {
        phase.status = 'ready'
        phase.retryNote = interruptedNote(reason)
        event(goal, 'phase.resume-fell-back', `resume failed; attempt ${phase.attempts + 1} starts fresh`, phase.id)
        await store.write(goal)
        return false
      }
      phase.status = 'failed'
      addDecision(goal, {
        kind: 'resume-failed',
        phaseId: phase.id,
        question: `宿主重启后阶段 ${phase.id}「${phase.title}」的原 run ${runId} 无法继续，且已用尽 `
          + `${goal.maxAttemptsPerPhase} 次尝试：${reason}。`
          + '重试会从该阶段开头新建一次尝试（已完成的阶段不会重跑）；也可以跳过或停止。',
        options: ['retry', 'skip', 'stop'],
        reason,
        source: { runId },
      })
      event(goal, 'phase.resume-failed', reason, phase.id)
      await store.write(goal)
      return false
    }
  }

  /** Move phases whose dependencies can never complete to `skipped`. */
  function cascadeSkips(goal) {
    let changed = false
    for (const phase of goal.phases) {
      if (phase.status !== 'pending' && phase.status !== 'ready') continue
      const blocked = phase.dependsOn
        .map(id => phaseById(goal, id))
        .filter(dependency => dependency && ['failed', 'skipped', 'cancelled'].includes(dependency.status))
      if (blocked.length === 0) continue
      phase.status = 'skipped'
      phase.skippedBy = 'dependency'
      phase.finishedAt = new Date(now()).toISOString()
      phase.lastOutcome = {
        runStatus: 'skipped',
        error: `dependency ${blocked.map(item => item.id).join(', ')} did not complete`,
      }
      event(goal, 'phase.skipped', phase.lastOutcome.error, phase.id)
      changed = true
    }
    return changed
  }

  async function settleGoal(goal) {
    const phases = goal.phases ?? []
    if (phases.length === 0) return false
    if (phases.some(phase => !PHASE_TERMINAL.has(phase.status))) return false
    const completed = phases.filter(phase => phase.status === 'completed').length
    const skipped = phases.filter(phase => phase.status === 'skipped').length
    const failed = phases.filter(phase => phase.status === 'failed' || phase.status === 'cancelled').length
    goal.finishedAt = new Date(now()).toISOString()
    if (completed === phases.length) {
      goal.status = 'completed'
      event(goal, 'goal.completed', `${completed} phase(s) complete`)
    } else if (completed > 0) {
      goal.status = 'partial'
      event(goal, 'goal.partial', `${completed} complete, ${skipped} skipped, ${failed} failed`)
    } else {
      goal.status = 'failed'
      event(goal, 'goal.failed', `no phase completed (${skipped} skipped, ${failed} failed)`)
    }
    await store.write(goal)
    const label = goal.status === 'completed' ? '完成' : goal.status === 'partial' ? '部分完成' : '失败'
    const cutNote = cutNoteFor(goal)
    announce(goal, `goal-${goal.status}`, `长期目标 ${goal.id} ${label}：${progressLine(goal)}。${cutNote}`
      + `完整记录：superagent_goal action=status goal_id=${goal.id}`)
    return true
  }

  /**
   * Name every phase that was dropped after its attempts ran out.
   *
   * A partial goal that only says "2/3 complete" leaves the reader to guess
   * which third is missing and how to finish it, so the completion note and
   * the status view carry the id, the reason, and the retry that revives it.
   */
  function cutNoteFor(goal) {
    const cut = (goal.phases ?? []).filter(phase => phase.status === 'skipped' && phase.skippedBy === 'exhausted')
    if (goal.batch) return cut.length ? `有 ${cut.length} 项尝试已用尽，可在任务卡逐项重试。` : ''
    if (cut.length === 0) return ''
    const items = cut.map(phase => `阶段 ${phase.id}「${phase.title}」没做成：${oneLine(phase.skipReason ?? '尝试已用尽', 200)}`
      + `（单独重来：superagent_goal action=retry_phase goal_id=${goal.id} phase_id=${phase.id}）`)
    return `未做成 ${cut.length} 段——${items.join('；')}。`
  }

  function stallReason(goal) {
    const phases = goal.phases ?? []
    const unfinished = phases.filter(phase => !PHASE_TERMINAL.has(phase.status))
    if (unfinished.length === 0) return null
    const running = unfinished.filter(phase => phase.status === 'running' || phase.status === 'verifying')
    const ready = unfinished.filter(phase => phase.status === 'ready')
    if (!goal.batch && running.length === 0 && ready.length === 0) {
      return { reason: 'deadlock', detail: 'every remaining phase is blocked by a failed or skipped dependency' }
    }
    const started = Date.parse(goal.startedAt ?? goal.createdAt ?? '')
    const maxMs = goal.maxWallClockMinutes * 60000
    if (Number.isFinite(started) && now() - started >= maxMs) {
      return { reason: 'wall-clock', detail: `wall-clock limit ${goal.maxWallClockMinutes} minute(s) reached` }
    }
    const progress = Date.parse(goal.progressAt ?? goal.startedAt ?? goal.createdAt ?? '')
    if (Number.isFinite(progress) && now() - progress >= goal.stallAfterMinutes * 60000) {
      return {
        reason: 'no-progress',
        detail: `no phase completed in ${goal.stallAfterMinutes} minute(s)`,
      }
    }
    if (!goal.batch && (Number(goal.noProgressAttempts) || 0) >= goal.maxAttemptsPerPhase * 2) {
      return {
        reason: 'no-progress',
        detail: `${goal.noProgressAttempts} phase attempt(s) without completing a phase`,
      }
    }
    return null
  }

  async function tickGoal(goalId) {
    const release = await acquireFileLock(store.file(goalId).replace(/\.json$/, '.lock'), {
      staleMs: 60000,
      now,
    })
    if (!release) return
    try {
      const goal = await store.read(goalId)
      if (!goal) return
      if (goal.status === 'paused' && goal.pausedReason === 'owner-unavailable') {
        if (!await owner(goal)) return
        goal.status = goal.phases.length ? 'running' : 'planning'
        goal.pausedReason = null
        event(goal, 'goal.resumed', 'the owning session is available again')
        await store.write(goal)
      }
      if (!GOAL_TICKABLE.has(goal.status)) return
      await refreshPhaseAdmission(goal)
      await refreshUsage(goal)

      if (goal.status === 'needs-decision' && !canAdvanceWithDecisions(goal)) {
        // Waiting on a person must not stop watching work already in flight.
        // Phases that finish now are recorded, and a question from a second
        // phase joins the open one instead of arriving after the first answer.
        const parent = await owner(goal)
        if (!parent) return
        await recoverWorkerAnswers(goal, parent)
        await deliverInstructions(goal, parent)
        let progressed = false
        for (const phase of goal.phases ?? []) {
          if (phase.status !== 'running') continue
          await reconcilePhase(goal, phase, parent)
          progressed = true
        }
        if (progressed) {
          goal.updatedAt = new Date(now()).toISOString()
          await store.write(goal)
        }
        return
      }

      if (goal.status === 'planning') {
        if (!goal.decomposeRunId) {
          if ((Number(goal.decomposeAttempts) || 0) >= 2) {
            await failDecompose(goal, '第二次阶段规划中断后无法恢复')
            return
          }
          const parent = await owner(goal)
          if (!parent) {
            goal.status = 'paused'
            goal.pausedReason = 'owner-unavailable'
            await store.write(goal)
            return
          }
          await startDecompose(goal, parent)
          return
        }
        const run = await readRun(goal.decomposeRunId)
        if (!run) {
          goal.decomposeRunId = null
          await store.write(goal)
          return
        }
        if (run.status === 'interrupted') {
          const parent = await owner(goal)
          if (!parent) return
          try {
            await orchestrator.resume(run.id, parent, null)
            return
          } catch (error) {
            const reason = oneLine(error?.message ?? error, 400)
            goal.decomposeRunId = null
            event(goal, 'decompose.resume-failed', reason)
            if ((Number(goal.decomposeAttempts) || 0) >= 2) {
              await failDecompose(goal, `第二次阶段规划无法恢复：${reason}`)
            } else {
              await store.write(goal)
            }
            return
          }
        }
        if (!TERMINAL_STATUSES.has(run.status)) return
        await settleDecompose(goal, run)
        return
      }

      // running
      if (goal.status === 'needs-decision') goal.status = 'running'
      const parent = await owner(goal)
      if (!parent) {
        goal.status = 'paused'
        goal.pausedReason = 'owner-unavailable'
        event(goal, 'goal.paused', 'the owning session is not live')
        await store.write(goal)
        return
      }
      await deliverInstructions(goal, parent)
      await recoverWorkerAnswers(goal, parent)

      let changed = false
      for (const phase of goal.phases) {
        if (phase.status === 'running') await reconcilePhase(goal, phase, parent)
        else if (phase.status === 'needs-decision') {
          const decision = openDecisions(goal).find(item => item.phaseId === phase.id
            || linkedEntries(item.linked).some(link => link.phaseId === phase.id))
          if (!decision) {
            phase.status = 'running'
            phase.currentRunId = phase.currentRunId ?? phase.runIds.at(-1) ?? null
          } else if (decision.kind === 'worker-question') {
            // The question can also be answered from the board through
            // superagent_answer, which knows nothing about the goal record.
            // An active run can still have an unanswered question.
            const run = await readRun(phase.currentRunId ?? phase.runIds.at(-1))
            const question = (run?.attention?.items ?? []).find(item => item.id === decision.source?.attentionId)
            if (run && (!question || question.answer)) {
              decision.answer = 'external'
              decision.answeredAt = new Date(now()).toISOString()
              phase.status = 'running'
              phase.currentRunId = run.id
              event(goal, 'decision.answered', `${decision.id}: answered through the run`, phase.id)
            }
          }
        }
        if (goal.status === 'needs-decision' && openDecisions(goal).length > 0) break
      }
      if (goal.status === 'needs-decision' && openDecisions(goal).length === 0) goal.status = 'running'
      if (goal.status === 'needs-decision') {
        await store.write(goal)
        return
      }

      if (cascadeSkips(goal)) changed = true
      if (await settleGoal(goal)) return

      // Resume interrupted work first: it is cheaper and never replays a phase.
      for (const phase of goal.phases) {
        if (phase.status !== 'ready' || !phase.resumeRunId) continue
        if (activePhaseCount(goal) >= goal.maxParallelPhases) break
        await resumePhase(goal, phase, parent)
        if (goal.status === 'needs-decision') break
      }
      if (goal.status === 'needs-decision') {
        await store.write(goal)
        return
      }

      const ready = goal.phases.filter(phase => phase.status === 'ready' || (phase.status === 'queued' && !phase.currentRunId) || (
        phase.status === 'pending'
        && phase.dependsOn.every(id => phaseById(goal, id)?.status === 'completed')
      ))
      for (const phase of ready) {
        if (activePhaseCount(goal) >= goal.maxParallelPhases) break
        if (phase.retryAfter > now()) continue
        try {
          const started = await startPhase(goal, phase, parent)
          if (!started) break
          delete phase.startFailures
          delete phase.retryAfter
          changed = true
        } catch (error) {
          const reason = oneLine(error?.message ?? error, 400)
          if (goal.batch) {
            if (/quota exceeded|could not acquire.*lock/i.test(reason)) break
            phase.startFailures = (phase.startFailures ?? 0) + 1
            if (phase.startFailures >= goal.maxAttemptsPerPhase || /permission policy/i.test(reason)) {
              phase.status = 'failed'
              phase.finishedAt = new Date(now()).toISOString()
              goal.progressAt = phase.finishedAt
              phase.lastOutcome = { error: reason }
            } else {
              phase.retryAfter = now() + Math.min(60_000, 2000 * 2 ** (phase.startFailures - 1))
            }
            changed = true
            event(goal, 'phase.start-failed', reason, phase.id)
            continue
          }
          event(goal, 'phase.start-failed', reason, phase.id)
          await store.write(goal)
          break
        }
      }

      if (openDecisions(goal).length > 0 && !canAdvanceWithDecisions(goal)) goal.status = 'needs-decision'
      const stall = goal.status === 'running' ? stallReason(goal) : null
      if (stall && openDecisions(goal).length === 0) {
        goal.status = 'needs-decision'
        addDecision(goal, {
          kind: 'stalled',
          question: `长期目标 ${goal.id} 停滞：${stall.detail}。可以继续（重置停滞计数）或停止。`,
          options: ['continue', 'stop'],
          reason: stall.reason,
        })
        announce(goal, 'goal-stalled', `长期目标 ${goal.id} 停滞：${stall.detail}。`
          + `用 superagent_goal answer goal_id=${goal.id} decision_id=… 决定继续或停止。`)
      }

      if (changed) goal.updatedAt = new Date(now()).toISOString()
      await store.write(goal)
    } finally {
      await release()
    }
  }

  async function tick() {
    if (closed) return []
    if (ticking) return ticking
    ticking = (async () => {
      const goals = await store.list()
      const processed = []
      for (const goal of goals) {
        if (!autoResumeFor(goal)) continue
        try {
          await tickGoal(goal.id)
          processed.push(goal.id)
        } catch (error) {
          log(`long-goal ${goal.id} tick failed: ${error?.message ?? error}`)
        }
      }
      const after = await store.list()
      if (after.some(autoResumeFor)) arm()
      return processed
    })()
    try {
      return await ticking
    } finally {
      ticking = null
    }
  }

  /** A goal with an open decision still has runs worth watching. */
  function watching(goal) {
    return goal?.status === 'needs-decision'
      && (goal.phases ?? []).some(phase => phase.status === 'running' || phase.status === 'needs-decision')
  }

  function autoResumeFor(goal) {
    if (!goal?.autoResume) return false
    if (GOAL_ACTIVE.has(goal.status)) return true
    if (watching(goal)) return true
    return goal.status === 'paused' && goal.pausedReason === 'owner-unavailable'
  }

  /** Load goals and mark work left active by a dead host as resumable, not failed. */
  async function init() {
    await store.init()
    const goals = await store.list()
    let changed = 0
    for (const listed of goals) {
      await changeGoal(listed.id, async () => {
        const goal = await store.read(listed.id)
        if (!goal) return
        let dirty = false
        if (!goal.autoResume) return
        if (goal.status === 'paused' && goal.pausedReason !== 'manual'
          && !String(goal.pausedReason ?? '').startsWith('phase-session-prepare-failed')) {
          goal.status = goal.phases?.length ? 'running' : 'planning'
          goal.pausedReason = null
          changed++
          dirty = true
        }
        if (!GOAL_ACTIVE.has(goal.status) && !watching(goal)) return
        for (const phase of goal.phases ?? []) {
          if (phase.status !== 'running' || !phase.currentRunId) continue
          const run = await readRun(phase.currentRunId)
          if (!run) continue
          if (run.status === 'interrupted') {
            phase.status = 'ready'
            phase.resumeRunId = phase.currentRunId
            phase.currentRunId = null
            goal.recovery = {
              at: new Date(now()).toISOString(),
              reason: 'host-restart',
              phases: [...(goal.recovery?.phases ?? []), phase.id],
            }
            changed++
            dirty = true
          } else if (TERMINAL_STATUSES.has(run.status)) {
            // The run finished but the goal record did not; the next tick settles
            // it. Leaving the phase as running is what makes that happen.
            changed++
          }
        }
        if (goal.decomposeRunId) {
          const run = await readRun(goal.decomposeRunId)
          if (run?.status === 'interrupted') {
            goal.recovery = {
              at: new Date(now()).toISOString(),
              reason: 'host-restart',
              phases: goal.recovery?.phases ?? [],
              decomposeRunId: goal.decomposeRunId,
            }
            changed++
            dirty = true
          }
        }
        if (dirty) await store.write(goal)
      })
    }
    changed && log(`long-goal: recovered ${changed} record(s)`)
    arm(1000)
    return goals
  }

  function normalizeCreate(input, configuredPhaseCapacity = defaults.maxParallelPhases) {
    if (!input || typeof input !== 'object') throw new Error('create requires an object')
    const goalText = requiredText(input.goal, 'goal')
    const deliveredReplies = [input.deliveredReply, ...(Array.isArray(input.deliveredReplies) ? input.deliveredReplies : [])]
      .map(entry => oneLine(entry, 400)).filter(Boolean).slice(0, 4)
    const cwd = path.resolve(String(input.cwd ?? input.workspace ?? process.cwd()))
    const phaseCapacity = numberIn(configuredPhaseCapacity, defaults.maxParallelPhases, 1, MAX_PHASES, 'maxParallelPhases')
    const limits = {
      maxParallelPhases: Math.min(phaseCapacity, numberIn(
      input.maxParallelPhases,
        input.maxParallelPhases === undefined ? Math.min(DEFAULT_MAX_PARALLEL_PHASES, phaseCapacity) : phaseCapacity,
      1,
      MAX_PHASES,
      'maxParallelPhases',
    )),
      maxAttemptsPerPhase: numberIn(
        input.maxAttemptsPerPhase,
        defaults.maxAttemptsPerPhase,
        1,
        6,
        'maxAttemptsPerPhase',
      ),
      maxRoundsPerPhase: numberIn(
        input.maxRoundsPerPhase,
        defaults.maxRoundsPerPhase,
        1,
        20,
        'maxRoundsPerPhase',
      ),
      noProgressRounds: numberIn(input.noProgressRounds, defaults.noProgressRounds, 1, 10, 'noProgressRounds'),
      maxWallClockMinutes: numberIn(
        input.maxWallClockMinutes,
        DEFAULT_MAX_WALL_CLOCK_MINUTES,
        1,
        43200,
        'maxWallClockMinutes',
      ),
      stallAfterMinutes: numberIn(
        input.stallAfterMinutes,
        DEFAULT_STALL_AFTER_MINUTES,
        1,
        10080,
        'stallAfterMinutes',
      ),
      phaseWallClockMinutes: numberIn(
        input.phaseWallClockMinutes,
        defaults.phaseWallClockMinutes,
        1,
        720,
        'phaseWallClockMinutes',
      ),
    }
    const phaseBudget = normalizeBudget(input.phaseBudget, 'phaseBudget') ?? defaults.phaseBudget ?? null
    const batch = input.batch === true
    const phasesInput = Array.isArray(input.phases) ? input.phases : null
    let phases = []
    if (batch && !phasesInput) throw new Error('batch requires explicit items')
    if (phasesInput) {
      if (phasesInput.length === 0) throw new Error('phases must contain at least one phase')
      const limit = batch ? MAX_BATCH_ITEMS : MAX_PHASES
      if (phasesInput.length > limit) throw new Error(`at most ${limit} phases are supported`)
      const seen = new Set()
      phases = phasesInput.map((entry, index) => normalizePhase(entry, index, {
        ...limits,
        cwd,
      }, seen))
      if (batch && phases.some(phase => phase.dependsOn.length)) throw new Error('batch items must be independent')
      if (!batch) validatePhaseGraph(phases)
    }
    const goal = {
      id: input.routerRequestId ? `g-r${createHash('sha256').update(String(input.routerRequestId)).digest('hex').slice(0, 28)}` : newGoalId(now),
      schemaVersion: 1,
      goal: goalText,
      status: phases.length > 0 ? 'running' : 'planning',
      createdAt: new Date(now()).toISOString(),
      updatedAt: null,
      startedAt: phases.length > 0 ? new Date(now()).toISOString() : null,
      finishedAt: null,
      ownerSessionId: String(input.parentSessionId ?? input.ownerSessionId ?? '').trim() || null,
      ...(input.consoleOwned === true ? { consoleOwned: true } : {}),
      ...(input.lazyPhaseSessions === true || input.prepareSessionsOnAdmission === true
        ? { lazyPhaseSessions: true, prepareSessionsOnAdmission: true } : {}),
      ...(batch ? { batch: true } : {}),
      ...(input.routerRequestId ? { routerRequestId: input.routerRequestId } : {}),
      ...(input.title ? { title: oneLine(input.title, 56) } : {}),
      // Parts of the request that were already answered in the conversation.
      // Planning sees them so it does not dispatch a phase for work the user
      // already received.
      ...(deliveredReplies.length ? { deliveredReplies } : {}),
      ...(input.projectRules?.length ? { projectRules: input.projectRules.slice(-16) } : {}),
      ...(input.contextSnapshot?.length ? { contextSnapshot: input.contextSnapshot } : {}),
      ...(input.model ? { model: input.model } : {}),
      ...(input.permissionScope ? { permissionScope: input.permissionScope } : {}),
      ...(input.runtime ? { runtime: input.runtime } : {}),
      ...(input.planDigest ? { planDigest: input.planDigest } : {}),
      cwd,
      autoResume: input.autoResume !== false,
      ...limits,
      phaseBudget,
      budget: normalizeBudget(input.budget, 'budget'),
      phases,
      decomposeRunId: null,
      decomposeAttempts: 0,
      decomposeReply: null,
      decisions: [],
      decisionSeq: 0,
      usage: { modelCalls: 0, tokens: 0 },
      events: [],
      progressAt: new Date(now()).toISOString(),
      noProgressAttempts: 0,
      stoppedReason: null,
      recovery: null,
      pausedReason: null,
    }
    event(goal, 'goal.created', `${phases.length > 0 ? `${phases.length} explicit phase(s)` : 'phase planning started'}`)
    return goal
  }

  async function create(input = {}) {
    const configuredCapacity = typeof maxParallelPhases === 'function'
      ? await maxParallelPhases()
      : maxParallelPhases ?? defaults.maxParallelPhases
    const goal = normalizeCreate(input, configuredCapacity)
    if (!goal.ownerSessionId) throw new Error('create requires a live owning session')
    // Mount recovery is a read-modify-write too: a second host must not replace
    // decisions or phase progress written by a parallel tick/answer.
    return changeGoal(goal.id, async () => {
      const prior = await store.read(goal.id)
      if (prior) return prior
      await store.write(goal)
      if (goal.phases.length) {
        try {
          await prepareSessions(goal)
        } catch (error) {
          const reason = oneLine(error?.message ?? error, 600)
          goal.status = 'paused'
          goal.pausedReason = `phase-session-prepare-failed: ${reason}`
          event(goal, 'goal.paused', reason)
        }
        await store.write(goal)
      }
      arm(500)
      log(`long-goal ${goal.id} created (${goal.phases.length} phase(s))`)
      return goal
    })
  }

  async function get(goalId) {
    const goal = await store.read(goalId)
    if (!goal) throw new Error(`unknown long goal ${goalId}`)
    return goal
  }

  async function changeGoal(goalId, change) {
    if (!GOAL_ID_PATTERN.test(String(goalId ?? ''))) throw new Error(`unknown long goal ${goalId}`)
    await fsp.mkdir(store.dir, { recursive: true })
    const release = await acquireFileLock(store.file(goalId).replace(/\.json$/, '.lock'), {
      staleMs: 60000, now, retries: 20,
    })
    if (!release) throw new Error(`goal ${goalId} is being updated; try again shortly`)
    try {
      return await change()
    } finally {
      await release()
    }
  }

  async function status(goalId) {
    const goal = await get(goalId)
    const runs = {}
    for (const runId of goalRunIds(goal)) {
      const run = await readRun(runId)
      if (run) runs[runId] = run
    }
    return { goal, runs }
  }

  async function list() {
    return store.list()
  }

  async function deliverInstructions(goal, parent) {
    let changed = false
    for (const instruction of goal.instructions ?? []) {
      for (const target of instruction.targets) {
        if (target.status !== 'pending') continue
        const run = await readRun(target.runId)
        if (!run || (TERMINAL_STATUSES.has(run.status) && run.status !== 'interrupted')) {
          target.status = 'missed'
        } else {
          try {
            const phaseId = instruction.phaseId ?? goal.phases.find(phase => phase.currentRunId === run.id || phase.resumeRunId === run.id)?.id
            const facts = await resolveContext(goal, phaseId)
            const targetParent = await ownerForRun(goal, run, parent)
            if (!targetParent) {
              target.status = 'missed'
              continue
            }
            await orchestrator.followup(run.id, instruction.text, targetParent, {
              requestId: instruction.id, context: decisionContext(facts).join('\n'),
            })
            target.status = 'delivered'
          } catch {
            continue
          }
        }
        changed = true
      }
    }
    if (changed) await store.write(goal)
  }

  async function instruct(id, text, requestId, phaseId, { fromSource = false } = {}) {
    const goal = await get(id)
    if (goal.instructions?.some(item => item.id === requestId)) return goal
    if (!GOAL_TICKABLE.has(goal.status) && goal.status !== 'paused') throw new Error('这项任务已结束，请交办一项后续任务')
    const phase = phaseId ? phaseById(goal, phaseId) : null
    if (phaseId && (!phase || PHASE_TERMINAL.has(phase.status))) throw new Error('这个阶段已结束或不存在，无法补充要求')
    const phases = phase ? [phase] : goal.phases
    const reopened = []
    if (goal.routerRequestId && !fromSource && goal.status !== 'paused') {
      for (const item of phases.filter(entry => entry.status === 'needs-decision')) {
        const pending = openDecisions(goal).filter(decision => decision.phaseId === item.id
          || linkedEntries(decision.linked).some(link => link.phaseId === item.id))
        if (!pending.length || pending.some(decision => decision.kind !== 'worker-question'
          || decision.source?.blocker || decision.source?.kind === 'human' || decision.source?.runtimeAction
          || linkedEntries(decision.linked).length > 0)) continue
        const run = await readRun(item.currentRunId ?? item.runIds.at(-1))
        if (!run || !TERMINAL_STATUSES.has(run.status)
          || (run.attention?.items ?? []).some(question => actionableAttention(run, question))) continue
        for (const decision of pending) decision.retiredAt = new Date(now()).toISOString()
        item.status = 'ready'
        item.currentRunId = null
        item.retryNote = '检查工作区并选择可逆的技术默认值。重复任何对外操作前，先验证上一次尝试已经交付了什么。'
        reopened.push(item.id)
        event(goal, 'phase.reopened', '根据新指令重新评估旧的模型问题。', item.id)
      }
      if (reopened.length) settleDecisionStatus(goal)
    }
    const targets = phases.flatMap(item => {
      const runId = ['running', 'needs-decision'].includes(item.status) ? item.currentRunId : item.resumeRunId
      return runId ? [{ runId, status: 'pending' }] : []
    })
    goal.instructions = [...(goal.instructions ?? []), {
      id: requestId, text: oneLine(text, MAX_TEXT), ...(phase ? { phaseId: phase.id } : {}), targets,
      ...(reopened.length ? { reopened } : {}),
    }].slice(-24)
    await store.write(goal)
    if (reopened.length) arm(200)
    if (targets.length) {
      const parent = await owner(goal)
      if (parent) await deliverInstructions(goal, parent)
    }
    return goal
  }

  async function cancelActiveRuns(goal) {
    const ids = goal.batch ? goal.phases.filter(phase => !PHASE_TERMINAL.has(phase.status))
      .map(phase => phase.currentRunId ?? phase.resumeRunId).filter(Boolean) : goalRunIds(goal)
    for (const runId of ids) {
      try {
        const run = await readRun(runId)
        if (!run || TERMINAL_STATUSES.has(run.status)) continue
        await orchestrator.cancel(runId)
        event(goal, 'run.cancelled', runId)
      } catch (error) {
        log(`long-goal cannot cancel run ${runId}: ${error?.message ?? error}`)
      }
    }
  }

  async function pause(goalId) {
    const goal = await get(goalId)
    if (!GOAL_ACTIVE.has(goal.status)) throw new Error(`goal ${goal.id} is ${goal.status}; only a running goal can be paused`)
    goal.status = 'paused'
    goal.pausedReason = 'manual'
    for (const phase of goal.phases ?? []) {
      if (!phase.admission?.token) continue
      if (phase.admission.leaseId) continue
      await phaseAdmission?.remove(phase.admission.token).catch(() => {})
      delete phase.admission
      if (phase.status === 'queued') phase.status = 'ready'
    }
    event(goal, 'goal.paused', 'paused by the user')
    await store.write(goal)
    return goal
  }

  async function stop(goal, reason, { cancelled = false } = {}) {
    goal.status = cancelled ? 'cancelled' : 'failed'
    goal.stoppedReason = { reason, detail: reason, at: new Date(now()).toISOString() }
    goal.finishedAt = new Date(now()).toISOString()
    event(goal, cancelled ? 'goal.cancelled' : 'goal.failed', reason)
    await cancelActiveRuns(goal)
    if (goal.batch) {
      for (const phase of goal.phases) {
        if (PHASE_TERMINAL.has(phase.status)) continue
        phase.status = 'cancelled'
        phase.finishedAt = goal.finishedAt
      }
    }
    await store.write(goal)
    announce(goal, cancelled ? 'goal-cancelled' : 'goal-failed', `长期目标 ${goal.id} ${cancelled ? '已取消' : '已停止'}（${reason}）。`)
    return goal
  }

  async function cancel(goalId) {
    const goal = await get(goalId)
    if (['completed', 'failed', 'cancelled', 'partial'].includes(goal.status)) return goal
    const result = await stop(goal, 'cancelled by the user', { cancelled: true })
    for (const phase of result.phases ?? []) {
      if (!phase.admission?.token) continue
      if (phase.admission.leaseId) await phaseAdmission?.release(phase.admission.token, phase.admission.leaseId).catch(() => {})
      else await phaseAdmission?.remove(phase.admission.token).catch(() => {})
      delete phase.admission
    }
    await store.write(result)
    return result
  }

  async function resume(goalId) {
    const goal = await get(goalId)
    const open = openDecisions(goal)
    if (open.length > 0 && !canAdvanceWithDecisions(goal)) {
      throw new Error(`goal ${goal.id} has an open decision (${open[0].id}); answer it first`)
    }
    if (['completed', 'failed', 'cancelled', 'partial', 'budget-stopped'].includes(goal.status)) {
      throw new Error(`goal ${goal.id} is ${goal.status} and cannot be resumed`)
    }
    goal.status = goal.phases?.length ? 'running' : 'planning'
    goal.pausedReason = null
    goal.progressAt = new Date(now()).toISOString()
    goal.noProgressAttempts = 0
    event(goal, 'goal.resumed', 'resumed by the user')
    await store.write(goal)
    arm(200)
    return goal
  }

  /**
   * Answering one decision does not resume the goal while another is open.
   * Folding several questions into one interruption only works if the goal
   * keeps waiting after the first of them is answered.
   */
  function settleDecisionStatus(goal) {
    if (goal.batch && goal.status === 'paused') return
    if (openDecisions(goal).length > 0 && !canAdvanceWithDecisions(goal)) {
      goal.status = 'needs-decision'
      return
    }
    goal.status = 'running'
    goal.progressAt = new Date(now()).toISOString()
  }

  async function applyWorkerAnswer(goal, decision, text, { parent = null, clientTimeZone = null, ownerResolver = null } = {}) {
    const phase = decision.phaseId ? phaseById(goal, decision.phaseId) : null
    const runId = decision.source?.runId
    const attentionId = decision.source?.attentionId
    if (!runId || !attentionId) throw new Error('this decision has no run question to answer')
    const boundRun = await readRun(runId)
    const bound = attentionEntry(boundRun, attentionId)
    if (!bound) throw new Error('the question bound to this decision is no longer waiting')
    if (bound.answer && bound.answer !== text) {
      throw new Error(`the question bound to this decision was already answered with "${bound.answer}"`)
    }
    if (Array.isArray(decision.linked)) decision.linked = linkedEntries(decision.linked)
    if (decision.answer === 'answer' && bound.answer === text
      && !linkedEntries(decision.linked).some(link => !link.settledAt)) return goal

    let agent = parent
    if (boundRun?.parentSessionId && agent?.id !== boundRun.parentSessionId) agent = null
    if (!agent && typeof ownerResolver === 'function') {
      try {
        const resolved = await ownerResolver(goal, decision)
        agent = resolved?.agent ?? resolved
      } catch (error) {
        log(`long-goal answer owner resolver failed for ${goal.id}: ${error?.message ?? error}`)
      }
    }
    if (!agent) agent = await ownerForRun(goal, boundRun, parent)
    if (!agent) throw new Error('no live owning session, so the worker cannot be resumed')
    if (decision.key && bound.key && ![bound.key, bound.refKey].filter(Boolean).includes(decision.key)) {
      throw new Error('the run bound to this decision now asks a different question')
    }
    if (!bound.answer) await orchestrator.answer(runId, attentionId, text, agent, clientTimeZone)

    const firstRecord = !decision.answer || decision.answer === 'external'
    decision.answer = 'answer'
    decision.answerText = oneLine(text, 420)
    decision.answeredAt ??= new Date(now()).toISOString()
    if (phase && !PHASE_TERMINAL.has(phase.status)) {
      phase.status = 'running'
      phase.currentRunId = runId
    }
    if (firstRecord) event(goal, 'decision.answered', `worker question answered on run ${runId}`, phase?.id ?? null)
    await store.write(goal)

    for (const link of linkedEntries(decision.linked)) {
      if (link.settledAt) continue
      const linked = phaseById(goal, link.phaseId)
      if (!linked) continue
      const linkedRunId = link.runId ?? linked.currentRunId ?? linked.runIds?.at(-1)
      if (!linkedRunId) continue
      const linkedRun = await readRun(linkedRunId)
      const target = attentionEntry(linkedRun, link.attentionId)
      if (!linkedRun || !target || (link.key && target.key && link.key !== target.key)) {
        link.settledAt = new Date(now()).toISOString()
        link.settledReason = 'stale'
        event(goal, 'decision.link-stale', `${decision.id}: ${link.attentionId ?? 'unknown question'} on ${linkedRunId} is gone`, linked.id)
        await store.write(goal)
        continue
      }
      const linkedParent = await ownerForRun(goal, linkedRun, agent)
      if (!linkedParent) continue
      if (!target.answer) await orchestrator.answer(linkedRun.id, target.id, text, linkedParent, clientTimeZone)
      link.settledAt = new Date(now()).toISOString()
      link.settledReason = target.answer === text ? 'answered' : 'external'
      if (!PHASE_TERMINAL.has(linked.status)) {
        linked.status = 'running'
        linked.currentRunId = linkedRun.id
      }
      event(goal, 'decision.answered', `${decision.id}: linked session ${linked.id} resumed`, linked.id)
      await store.write(goal)
    }
    settleDecisionStatus(goal)
    await store.write(goal)
    arm(200)
    return goal
  }

  async function recoverWorkerAnswers(goal, parent) {
    for (const decision of goal.decisions ?? []) {
      if (decision.kind !== 'worker-question' || decision.retiredAt) continue
      try {
        const run = await readRun(decision.source?.runId)
        const question = attentionEntry(run, decision.source?.attentionId)
        if (!question?.answer) continue
        const text = String(question.answer)
        if (decision.answer === 'answer' && decision.answerText && decision.answerText !== oneLine(text, 420)) {
          log(`long-goal ${goal.id} keeps conflicting answer text for ${decision.id}`)
          continue
        }
        await applyWorkerAnswer(goal, decision, text, { parent, clientTimeZone: null })
      } catch (error) {
        log(`long-goal ${goal.id} cannot recover answer ${decision.id}: ${error?.message ?? error}`)
      }
    }
  }

  /**
   * Apply one decision.
   *
   * A worker question is answered through the run's own attention path, so
   * there is exactly one place where an answer is validated and recorded.
   */
  async function answer(goalId, decisionId, value, { note = null, parent = null, clientTimeZone = null, ownerResolver = null } = {}) {
    const goal = await get(goalId)
    const decision = (goal.decisions ?? []).find(item => item.id === decisionId)
    if (!decision) throw new Error(`unknown decision ${decisionId} on goal ${goalId}`)
    if (decision.retiredAt) throw new Error(`decision ${decisionId} is no longer waiting`)
    const choice = String(value ?? '').trim().toLowerCase()
    if (!decision.options.includes(choice)) {
      throw new Error(`decision ${decisionId} accepts ${decision.options.join(', ')}, not ${JSON.stringify(value)}`)
    }
    const phase = decision.phaseId ? phaseById(goal, decision.phaseId) : null
    if (choice === 'answer') {
      const text = String(note ?? '').trim()
      if (!text) throw new Error('answer requires note: the answer text for the worker')
      return applyWorkerAnswer(goal, decision, text, { parent, clientTimeZone, ownerResolver })
    }
    if (decision.answer) throw new Error(`decision ${decisionId} was already answered with "${decision.answer}"`)

    decision.answer = choice
    decision.answeredAt = new Date(now()).toISOString()
    if (note) decision.note = oneLine(note, 600)
    if (decision.kind === 'verification-conflict') {
      if (choice === 'accept') {
        if (phase) {
          phase.status = 'completed'
          phase.finishedAt = new Date(now()).toISOString()
          phase.lastSignature = null
          phase.lastOutcome = {
            ...(phase.lastOutcome ?? {}),
            acceptedByUser: true,
            acceptanceNote: note ? oneLine(note, 600) : null,
          }
        }
        settleDecisionStatus(goal)
        goal.noProgressAttempts = 0
        event(goal, 'phase.accepted', note ? oneLine(note, 300) : 'the user accepted the machine result', phase?.id ?? null)
        announce(goal, 'phase-completed', `长期目标 ${goal.id}：阶段 ${phase?.id}「${phase?.title}」按你的判断计为完成`
          + `（${progressLine(goal)}）。`)
      } else if (choice === 'retry') {
        if (phase) {
          phase.status = 'ready'
          phase.resumeRunId = null
          phase.attempts = 0
          phase.lastSignature = null
          phase.retryNote = note ? oneLine(note, 1200) : phase.retryNote
          phase.finishedAt = null
        }
        settleDecisionStatus(goal)
        goal.noProgressAttempts = 0
      } else {
        return stop(goal, 'the user chose to stop after a verification conflict')
      }
    } else if (decision.kind === 'phase-exhausted' || decision.kind === 'resume-failed' || decision.kind === 'planner-failed') {
      if (choice === 'retry') {
        if (phase) {
          phase.status = 'ready'
          phase.resumeRunId = null
          phase.attempts = 0
          phase.lastSignature = null
          phase.retryNote = note ? oneLine(note, 1200) : phase.retryNote
          phase.finishedAt = null
        }
        settleDecisionStatus(goal)
        goal.noProgressAttempts = 0
      } else if (choice === 'skip') {
        if (phase) {
          phase.status = 'skipped'
          phase.finishedAt = new Date(now()).toISOString()
          phase.lastOutcome = { runStatus: 'skipped', error: note ? oneLine(note, 400) : 'skipped by the user' }
        }
        settleDecisionStatus(goal)
        goal.noProgressAttempts = 0
      } else {
        return stop(goal, 'the user chose to stop after a phase failed')
      }
    } else if (decision.kind === 'stalled') {
      if (choice === 'continue') {
        settleDecisionStatus(goal)
        goal.noProgressAttempts = 0
        goal.stalledAt = null
        if (note) goal.continueNote = oneLine(note, 600)
      } else {
        return stop(goal, 'the user chose to stop a stalled goal')
      }
    } else if (decision.kind === 'worker-question') {
      return stop(goal, 'the user chose to stop after a worker question')
    }
    event(goal, 'decision.answered', `${decision.id}: ${choice}`, phase?.id ?? null)
    await store.write(goal)
    arm(200)
    return goal
  }

  /**
   * Reopen one phase that was skipped or failed, together with the phases that
   * were skipped only because it never completed.
   *
   * This is what the completion note points at when a goal ends partial: the
   * phases that did finish stay finished, and one call revives the missing piece.
   */
  async function retryPhase(goalId, phaseId) {
    const goal = await store.read(goalId)
    if (!goal) throw new Error(`no long-term goal ${goalId}`)
    const phase = phaseById(goal, phaseId ?? '')
    if (!phase) throw new Error(`goal ${goalId} has no phase ${JSON.stringify(phaseId)}`)
    if (goal.status === 'needs-decision') {
      throw new Error('the goal is waiting on a decision; answer it before retrying one phase')
    }
    if (!['skipped', 'failed'].includes(phase.status)) {
      throw new Error(`phase ${phase.id} is ${phase.status}; only a skipped or failed phase can be retried alone`)
    }
    const reopened = [phase]
    for (const item of goal.phases ?? []) {
      if (item === phase || item.status !== 'skipped') continue
      if (dependsOnPhase(goal, item, phase.id)) reopened.push(item)
    }
    for (const item of reopened) {
      item.status = 'pending'
      delete item.finalUsage
      item.attempts = 0
      delete item.startFailures
      delete item.retryAfter
      item.finishedAt = null
      item.currentRunId = null
      item.resumeRunId = null
      item.lastSignature = null
      item.lastOutcome = null
      item.skippedBy = null
      item.skipReason = null
      item.retryNote = item === phase
        ? '该阶段在被跳过后按要求重新打开：先前尝试已失败，请改变做法，并仍满足相同验收条件。'
        : `阶段 ${phase.id} 正在重试，因此这个依赖阶段已重新加入计划。`
    }
    goal.status = 'running'
    goal.finishedAt = null
    goal.stoppedReason = null
    goal.noProgressAttempts = 0
    goal.progressAt = new Date(now()).toISOString()
    event(goal, 'phase.reopened', `reopened on request (${reopened.map(item => item.id).join(', ')})`, phase.id)
    await store.write(goal)
    arm(0)
    return goal
  }

  /** True when `phase` depends on `ancestorId` through any chain. */
  function dependsOnPhase(goal, phase, ancestorId) {
    const seen = new Set()
    const queue = [...(phase.dependsOn ?? [])]
    while (queue.length > 0) {
      const id = queue.pop()
      if (id === ancestorId) return true
      if (seen.has(id)) continue
      seen.add(id)
      queue.push(...(phaseById(goal, id)?.dependsOn ?? []))
    }
    return false
  }

  return {
    init,
    close,
    create,
    get,
    status,
    list,
    tick,
    instruct: (id, text, requestId, phaseId, options) => changeGoal(id, () => instruct(id, text, requestId, phaseId, options)),
    answer: (id, ...args) => changeGoal(id, () => answer(id, ...args)),
    resume: id => changeGoal(id, () => resume(id)),
    pause: id => changeGoal(id, () => pause(id)),
    cancel: id => changeGoal(id, () => cancel(id)),
    retryPhase: (id, phaseId) => changeGoal(id, () => retryPhase(id, phaseId)),
    changeGoal,
    store,
    formatStatus,
  }
}

/**
 * Parse a phase plan out of a planner reply.
 *
 * A reply that is JSON but has no usable phases is an error, not an empty plan:
 * treating it as empty would start a goal with nothing to do and report success.
 *
 * @param {string} text - planner reply.
 * @returns {{ phases: object[] | null, error: string | null }} parsed plan or why not.
 */
export function parsePhasePlan(text) {
  let lastError = '阶段规划模型没有返回 JSON 对象'
  for (const candidate of jsonCandidates(text)) {
    let parsed
    try {
      parsed = JSON.parse(candidate)
    } catch (error) {
      lastError = `阶段规划模型返回了无效 JSON：${error?.message ?? error}`
      continue
    }
    if (!Array.isArray(parsed?.phases)) {
      lastError = '阶段规划模型的 JSON 中没有 "phases" 数组'
      continue
    }
    if (parsed.phases.length === 0) {
      lastError = '阶段规划模型返回了空的 "phases" 数组'
      continue
    }
    return { phases: parsed.phases, error: null }
  }
  return { phases: null, error: lastError }
}

/**
 * Render a goal for the tool reply: state, phase table, open decisions, next.
 *
 * @param {object} goal - goal record.
 * @param {Record<string, object>} [runs] - run snapshots keyed by run id.
 * @returns {string} Markdown.
 */
export function formatStatus(goal, runs = {}) {
  const phases = goal.phases ?? []
  const completed = phases.filter(phase => phase.status === 'completed').length
  const open = (goal.decisions ?? []).filter(pendingDecision)
  const used = goal.usage ?? { modelCalls: 0, tokens: 0 }
  const cap = goal.budget
  const lines = [
    `# 长期目标 ${goal.id} — ${goal.status}`,
    '',
    `目标：${oneLine(goal.goal, 500)}`,
    `进度：已完成阶段 ${completed}/${phases.length}；模型调用 ${used.modelCalls}`
      + `${cap?.maxModelCalls ? `/${cap.maxModelCalls}` : ''}`
      + `${cap?.maxTokens ? `，token ${used.tokens}/${cap.maxTokens}` : ''}`,
    `工作区：${goal.cwd}`,
  ]
  if (goal.status === 'planning') {
    lines.push('', `阶段规划：第 ${goal.decomposeAttempts} 次尝试`
      + `${goal.decomposeRunId ? `，运行 ${goal.decomposeRunId}` : ''}`)
  }
  if (phases.length > 0) {
    lines.push('', '阶段：')
    for (const phase of phases) {
      const runId = phase.currentRunId ?? phase.runIds.at(-1) ?? null
      const run = runId ? runs[runId] : null
      const detail = run
        ? `运行 ${run.id}：${run.status}`
          + (run.goalMode ? `，第 ${run.goalMode.rounds?.length ?? 0}/${run.goalMode.maxRounds} 轮` : '')
        : runId ? `运行 ${runId}` : '尚未运行'
      const deps = phase.dependsOn.length > 0 ? `，在 ${phase.dependsOn.join('、')} 之后` : ''
      lines.push(`- [${phase.status}] ${phase.id} ${phase.title} — 已尝试 ${phase.attempts} 次，${detail}${deps}`)
      if (phase.lastOutcome?.error) lines.push(`  上次：${oneLine(phase.lastOutcome.error, 300)}`)
    }
  }
  const cut = phases.filter(phase => phase.status === 'skipped' && phase.skippedBy === 'exhausted')
  if (cut.length > 0) {
    lines.push('', '尝试次数用尽后跳过（后续没有阶段依赖它）：')
    for (const phase of cut) {
      lines.push(`- ${phase.id}「${phase.title}」— ${oneLine(phase.skipReason ?? '尝试次数已用尽', 300)}`)
      lines.push(`  单独重做此阶段：superagent_goal action=retry_phase goal_id=${goal.id} phase_id=${phase.id}`)
    }
  }
  if (goal.recovery) {
    lines.push('', `已恢复：${goal.recovery.reason}，时间 ${goal.recovery.at}`
      + `${(goal.recovery.phases ?? []).length > 0 ? `（阶段 ${goal.recovery.phases.join('、')}）` : ''}`)
  }
  if (open.length > 0) {
    lines.push('', '需要你决定：')
    for (const decision of open) {
      lines.push(`- ${decision.id} (${decision.kind})：${decision.question}`)
      lines.push(`  选项：${decision.options.join('、')}`)
      lines.push(`  回答方式：superagent_goal action=answer goal_id=${goal.id} decision_id=${decision.id} answer=<选项>`
        + `${decision.kind === 'worker-question' ? ' note="<你的回答>"' : ''}`)
    }
  }
  if (goal.stoppedReason) lines.push('', `已停止：${goal.stoppedReason.reason} — ${goal.stoppedReason.detail}`)
  lines.push('', '下一步：')
  if (goal.status === 'needs-decision') lines.push('- 回答上面的未决决定；在此之前不会启动新阶段')
  else if (goal.status === 'completed') lines.push('- 无需处理；每个阶段都已满足验收条件')
  else if (goal.status === 'partial') lines.push('- 用 superagent_goal action=retry_phase 单独重试一个被跳过的阶段，或为剩余工作新建目标')
  else if (goal.status === 'failed') lines.push('- 检查报告；如果阶段框架有误，请用显式 phases 新建目标')
  else if (goal.status === 'paused') lines.push('- 所属会话恢复可用后，执行 superagent_goal action=resume')
  else lines.push('- 用 superagent_goal action=status 查看；阶段运行会在后台继续')
  return lines.join('\n').trim()
}
