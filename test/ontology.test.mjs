import assert from 'node:assert/strict'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { createRepoWiki } from '../lib/repo-wiki.js'
import { createOntology, readSchema } from '../lib/ontology.js'
import { apply } from '../lib/index.js'

// Scratch state stays outside the repository; DSH_TEST_TMP_DIR only redirects it.
const TMP_ROOT = process.env.DSH_TEST_TMP_DIR ?? os.tmpdir()

async function fixture(label = 'ontology') {
  const base = await fsp.mkdtemp(path.join(TMP_ROOT, `${label}-`))
  const workspace = path.join(base, 'workspace')
  const stateDir = path.join(base, 'state')
  await fsp.mkdir(path.join(workspace, 'src'), { recursive: true })
  await fsp.mkdir(path.join(workspace, 'lib'), { recursive: true })
  await fsp.mkdir(stateDir, { recursive: true })
  await fsp.writeFile(path.join(workspace, 'package.json'), JSON.stringify({
    name: 'ontology-fixture',
    version: '1.0.0',
    scripts: { test: 'node --test' },
  }, null, 2))
  await fsp.writeFile(path.join(workspace, 'src', 'index.js'),
    "import { helper } from '../lib/helper.js'\nexport const value = helper()\n")
  await fsp.writeFile(path.join(workspace, 'lib', 'helper.js'), 'export function helper() {\n  return 1\n}\n')
  return {
    base,
    workspace,
    stateDir,
    cleanup: async () => {
      await fsp.rm(base, { recursive: true, force: true })
    },
  }
}

function runRecord(workspace, overrides = {}) {
  return {
    id: 'run-1',
    status: 'completed',
    goal: '准备发布说明',
    createdAt: '2026-12-01T00:00:00.000Z',
    finishedAt: '2026-12-01T00:05:00.000Z',
    subtasks: [{ status: 'completed' }, { status: 'completed' }],
    changes: { root: workspace, files: [{ path: 'src/index.js', change: 'modified' }] },
    artifacts: [{ kind: 'report', path: path.join(workspace, 'report.md'), bytes: 128 }],
    ...overrides,
  }
}

test('the shipped schema declares every entity, relation and constraint', async () => {
  const schema = await readSchema()
  assert.equal(schema.version, 1)
  assert.deepEqual(Object.keys(schema.entities).sort(),
    ['Artifact', 'Evidence', 'File', 'Module', 'Preference', 'Task'])
  assert.deepEqual(Object.keys(schema.relations).sort(),
    ['contains', 'decided_by', 'depends_on', 'evidences', 'produces', 'supersedes', 'touches'])
  assert.deepEqual(schema.constraints.map(item => item.id).sort(), [
    'artifact-owner',
    'completed-task-evidence',
    'module-dependency-acyclic',
    'preference-supersession',
  ])
})

test('build turns a RepoWiki snapshot into modules, files and dependency edges', async () => {
  const { workspace, stateDir, cleanup } = await fixture('ontology-build')
  try {
    const repoWiki = createRepoWiki({ stateDir })
    const ontology = createOntology({ stateDir, repoWiki })
    const built = await ontology.build(workspace)
    assert.ok(built.modules >= 2)
    assert.ok(built.files >= 2)
    const status = await ontology.status(workspace)
    assert.equal(status.enabled, true)
    assert.ok(status.byType.Module >= 2)
    assert.ok(status.byType.File >= 2)
    assert.ok(status.byPredicate.contains >= 2)
    assert.ok(status.byPredicate.depends_on >= 1)
    const query = await ontology.query(workspace, { node: 'module:/src', depth: 1 })
    assert.equal(query.seeds[0], 'module:/src')
    assert.ok(query.nodes.some(node => node.id === 'module:/lib'))
    assert.ok(query.edges.some(edge => edge.predicate === 'depends_on'
      && edge.source === 'module:/src' && edge.target === 'module:/lib'))
    const validation = await ontology.validate(workspace)
    assert.equal(validation.ok, true)
  } finally {
    await cleanup()
  }
})

test('a finished run records its task, touched files, artifacts and evidence once', async () => {
  const { workspace, stateDir, cleanup } = await fixture('ontology-run')
  try {
    const ontology = createOntology({ stateDir })
    const first = await ontology.recordRun(runRecord(workspace))
    assert.equal(first.taskId, 'task:run-1')
    const afterFirst = await ontology.status(workspace)
    const before = { nodes: afterFirst.nodes, edges: afterFirst.edges }
    await ontology.recordRun(runRecord(workspace))
    const afterSecond = await ontology.status(workspace)
    assert.deepEqual({ nodes: afterSecond.nodes, edges: afterSecond.edges }, before, 'a repeated write must not duplicate')

    const query = await ontology.query(workspace, { node: 'task:run-1', depth: 2 })
    assert.ok(query.nodes.some(node => node.id === 'file:src/index.js' && node.type === 'File'))
    assert.ok(query.nodes.some(node => node.type === 'Evidence'))
    assert.ok(query.nodes.some(node => node.type === 'Artifact'))
    assert.ok(query.edges.some(edge => edge.predicate === 'touches' && edge.target === 'file:src/index.js'))
    assert.ok(query.edges.some(edge => edge.predicate === 'produces'))
    assert.ok(query.edges.some(edge => edge.predicate === 'evidences' && edge.target === 'task:run-1'))
    assert.equal((await ontology.validate(workspace)).ok, true)
  } finally {
    await cleanup()
  }
})

test('non-terminal records and runs without a workspace are ignored', async () => {
  const { workspace, stateDir, cleanup } = await fixture('ontology-skip')
  try {
    const ontology = createOntology({ stateDir })
    assert.equal(await ontology.recordRun(runRecord(workspace, { status: 'running' })), null)
    assert.equal(await ontology.recordRun(runRecord(workspace, { changes: null, workspace: null, goalMode: null })), null)
    const status = await ontology.status(workspace)
    assert.equal(status.nodes, 0)
  } finally {
    await cleanup()
  }
})

test('a completed task without evidence and an ownerless artifact are rejected', async () => {
  const { workspace, stateDir, cleanup } = await fixture('ontology-evidence')
  try {
    const ontology = createOntology({ stateDir })
    await ontology.assert(workspace, {
      entity: { id: 'task:manual', type: 'Task', attributes: { status: 'completed' } },
    })
    await ontology.assert(workspace, {
      entity: { id: 'artifact:orphan', type: 'Artifact', attributes: { path: 'out/report.md' } },
    })
    const validation = await ontology.validate(workspace)
    assert.equal(validation.ok, false)
    const ids = validation.violations.map(item => item.constraint)
    assert.ok(ids.includes('completed-task-evidence'))
    assert.ok(ids.includes('artifact-owner'))
  } finally {
    await cleanup()
  }
})

test('module dependency cycles and unresolved preference conflicts are reported', async () => {
  const { workspace, stateDir, cleanup } = await fixture('ontology-cycle')
  try {
    const ontology = createOntology({ stateDir })
    for (const slug of ['/a', '/b']) {
      await ontology.assert(workspace, {
        entity: { id: `module:${slug}`, type: 'Module', attributes: { slug, title: slug.slice(1) } },
      })
    }
    await ontology.link(workspace, { kind: 'depends_on', source: 'module:/a', target: 'module:/b' })
    await ontology.link(workspace, { kind: 'depends_on', source: 'module:/b', target: 'module:/a' })
    for (const [id, value] of [['preference:p1', '先查旧版'], ['preference:p2', '直接升级']]) {
      await ontology.assert(workspace, {
        entity: {
          id, type: 'Preference', attributes: { scope: 'release', key: 'compat', value },
        },
      })
    }
    const validation = await ontology.validate(workspace)
    const constraints = validation.violations.map(item => item.constraint)
    assert.ok(constraints.includes('module-dependency-acyclic'))
    assert.ok(constraints.includes('preference-supersession'))

    await ontology.link(workspace, { kind: 'supersedes', source: 'preference:p2', target: 'preference:p1' })
    const after = await ontology.validate(workspace)
    assert.ok(!after.violations.some(item => item.constraint === 'preference-supersession'))
  } finally {
    await cleanup()
  }
})

test('query ranks text matches and export produces a JSON-LD graph', async () => {
  const { workspace, stateDir, cleanup } = await fixture('ontology-query')
  try {
    const ontology = createOntology({ stateDir })
    await ontology.recordRun(runRecord(workspace))
    const query = await ontology.query(workspace, { query: '发布说明', depth: 1, limit: 10 })
    assert.ok(query.seeds.includes('task:run-1'))
    assert.ok(query.nodes.length <= 10)
    const jsonld = await ontology.export(workspace)
    assert.equal(jsonld.format, 'jsonld')
    assert.equal(jsonld.document['@type'], 'Project')
    assert.ok(jsonld.document['@graph'].some(item => item['@id'].endsWith('task:run-1')))
    const raw = await ontology.export(workspace, { format: 'json' })
    assert.equal(raw.format, 'json')
    assert.ok(Array.isArray(raw.graph.nodes))
  } finally {
    await cleanup()
  }
})

test('the tool is absent by default and appears once ontology.enabled is set', async () => {
  const base = await fsp.mkdtemp(path.join(TMP_ROOT, 'ontology-mount-'))
  const workspace = path.join(base, 'workspace')
  await fsp.mkdir(workspace, { recursive: true })
  const mounts = []
  const mount = async (label, config) => {
    const stateDir = path.join(base, label)
    await fsp.mkdir(stateDir)
    const tools = new Map()
    const disposers = []
    apply({
      tools: { register: tool => tools.set(tool.name, tool) },
      get: () => undefined,
      on: (event, fn) => {
        if (event === 'dispose') disposers.push(fn)
      },
      effect: fn => {
        const disposer = fn()
        if (typeof disposer === 'function') disposers.push(disposer)
      },
    }, { stateDir, notifyOnComplete: false, runtime: { enabled: false }, ...config })
    const entry = {
      tools,
      dispose: async () => {
        for (const fn of disposers) await fn()
      },
    }
    mounts.push(entry)
    return entry
  }
  try {
    const off = await mount('off', {})
    assert.equal(off.tools.has('superagent_ontology'), false)
    const on = await mount('on', { ontology: { enabled: true } })
    assert.equal(on.tools.has('superagent_ontology'), true)
    const reply = await on.tools.get('superagent_ontology').execute(
      { action: 'status', project_path: workspace },
      { agent: { id: 'session-1', session: { cwd: workspace } } },
    )
    const parsed = JSON.parse(reply)
    assert.equal(parsed.enabled, true)
    assert.equal(parsed.projectPath, await fsp.realpath(workspace))
  } finally {
    for (const entry of mounts) await entry.dispose()
    await fsp.rm(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  }
})
