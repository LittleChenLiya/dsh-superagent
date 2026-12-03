/**
 * Property graph over three things the plugin already knows: the repository
 * ontology, the runs it executed, and the files and artifacts those runs left
 * behind. RepoWiki answers "what is in this repository"; this layer answers
 * "which task changed which module, and what proves it".
 *
 * The graph is stored per project under `<stateDir>/ontology/<projectId>.json`
 * and stays opt-in (`ontology.enabled`). Entity ids are deterministic
 * (`module:/lib`, `file:lib/index.js`, `task:<runId>`), so a later run updates
 * the same node instead of appending a duplicate.
 *
 * @module dsh-superagent/ontology
 */
import { createHash } from 'node:crypto'
import fsp from 'node:fs/promises'
import path from 'node:path'

export const ONTOLOGY_SCHEMA_VERSION = 1

const TERMINAL_STATUSES = new Set([
  'completed', 'partial', 'failed', 'cancelled', 'stopped', 'interrupted', 'budget-stopped',
])
const SCHEMA_FILE = new URL('./ontology/schema.json', import.meta.url)

let schemaPromise = null

/** Read and cache the shipped schema; every mutating call validates against it. */
export function readSchema() {
  if (!schemaPromise) {
    schemaPromise = fsp.readFile(SCHEMA_FILE, 'utf8').then(text => JSON.parse(text)).catch(error => {
      // Do not cache a failure: a repaired install must work without a restart.
      schemaPromise = null
      throw error
    })
  }
  return schemaPromise
}

function fail(code, message) {
  const error = new Error(message)
  error.code = code
  throw error
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function slash(value) {
  return String(value ?? '').replaceAll('\\', '/').replace(/^\.\//, '')
}

function oneLine(value, max = 160) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
}

async function replaceFile(file, value) {
  await fsp.mkdir(path.dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`
  await fsp.writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  await fsp.rename(temporary, file)
}

/**
 * Create the ontology store.
 *
 * @param {object} options - dependencies.
 * @param {string} options.stateDir - plugin state directory.
 * @param {object} [options.repoWiki] - instance returned by `createRepoWiki`.
 * @param {number} [options.maxNodes] - entity cap for one project.
 * @param {(message: string) => void} [options.warn] - diagnostics sink.
 */
export function createOntology(options = {}) {
  if (!isRecord(options)) throw new TypeError('ontology options must be an object')
  if (!options.stateDir) throw new TypeError('ontology requires stateDir')
  const stateDir = path.resolve(String(options.stateDir))
  const directory = path.join(stateDir, 'ontology')
  const maxNodes = Math.max(100, Math.min(20_000, Number(options.maxNodes) || 5000))
  const maxEdges = maxNodes * 4
  const warn = typeof options.warn === 'function' ? options.warn : () => {}
  const repoWiki = options.repoWiki ?? null
  const now = () => new Date().toISOString()

  async function locate(projectPath) {
    if (typeof projectPath !== 'string' || !projectPath.trim()) {
      fail('INVALID_PROJECT', 'projectPath must be a nonempty path')
    }
    const requested = path.resolve(projectPath)
    let root = requested
    try {
      root = await fsp.realpath(requested)
    } catch {
      // A deleted workspace still owns the graph of runs that finished in it.
    }
    const projectId = createHash('sha256').update(root).digest('hex')
    return { root, projectId, file: path.join(directory, `${projectId}.json`) }
  }

  async function readGraph(projectPath) {
    const located = await locate(projectPath)
    let graph = null
    try {
      graph = JSON.parse(await fsp.readFile(located.file, 'utf8'))
    } catch (error) {
      if (error?.code !== 'ENOENT') fail('CORRUPT_STORE', `ontology store is not valid JSON: ${error.message}`)
    }
    if (graph) {
      if (graph.schemaVersion !== ONTOLOGY_SCHEMA_VERSION
        || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges)) {
        fail('CORRUPT_STORE', 'ontology store has an unsupported shape')
      }
    } else {
      graph = {
        schemaVersion: ONTOLOGY_SCHEMA_VERSION,
        projectPath: located.root,
        projectId: located.projectId,
        updatedAt: null,
        nodes: [],
        edges: [],
      }
    }
    return { ...located, graph }
  }

  function putNode(graph, node) {
    const index = graph.nodes.findIndex(item => item.id === node.id)
    if (index >= 0) {
      graph.nodes[index] = { ...node, updatedAt: now() }
      return graph.nodes[index]
    }
    if (graph.nodes.length >= maxNodes) {
      graph.truncated = true
      return null
    }
    const created = { ...node, updatedAt: now() }
    graph.nodes.push(created)
    return created
  }

  function putEdge(graph, edge) {
    if (!graph.nodes.some(node => node.id === edge.source)
      || !graph.nodes.some(node => node.id === edge.target)) return null
    const index = graph.edges.findIndex(item => item.source === edge.source
      && item.predicate === edge.predicate && item.target === edge.target)
    if (index >= 0) {
      graph.edges[index] = { ...edge, updatedAt: now() }
      return graph.edges[index]
    }
    if (graph.edges.length >= maxEdges) {
      graph.truncated = true
      return null
    }
    const created = { ...edge, updatedAt: now() }
    graph.edges.push(created)
    return created
  }

  function nodeOf(type, id, label, attributes, origin) {
    return { id, type, label: oneLine(label || id), attributes: { ...attributes }, origin }
  }

  function edgeOf(source, predicate, target, origin, attributes) {
    return { source, predicate, target, origin, ...(attributes ? { attributes } : {}) }
  }

  // One queue per project keeps two concurrent run writes from losing updates.
  const queues = new Map()

  function withGraph(projectPath, mutate) {
    const key = path.resolve(String(projectPath))
    const previous = queues.get(key) ?? Promise.resolve()
    const task = previous.catch(() => {}).then(async () => {
      const state = await readGraph(key)
      const result = await mutate(state)
      state.graph.updatedAt = now()
      await replaceFile(state.file, state.graph)
      return result
    })
    queues.set(key, task)
    const cleanup = () => {
      if (queues.get(key) === task) queues.delete(key)
    }
    task.then(cleanup, cleanup)
    return task
  }

  /** The workspace a run belongs to; the recorded change root wins. */
  function projectRootOf(run) {
    const candidates = [
      run?.changes?.root,
      run?.workspace?.base,
      run?.goalMode?.cwd,
      run?.projectPath,
      run?.origin?.cwd,
      run?.cwd,
    ]
    for (const candidate of candidates) {
      if (typeof candidate === 'string' && candidate.trim()) return candidate.trim()
    }
    return null
  }

  /**
   * Write one finished run into the graph: Task -> touches -> File,
   * Task -> produces -> Artifact, Evidence -> evidences -> Task/Artifact.
   * A non-terminal record, or one without a workspace, is ignored.
   */
  async function recordRun(run) {
    if (!run || typeof run.id !== 'string' || !run.id.trim() || !TERMINAL_STATUSES.has(run.status)) return null
    const projectPath = projectRootOf(run)
    if (!projectPath) return null
    return withGraph(projectPath, async state => {
      const graph = state.graph
      const taskId = `task:${run.id}`
      const subtasks = Array.isArray(run.subtasks) ? run.subtasks : []
      putNode(graph, nodeOf('Task', taskId, run.goal ?? run.id, {
        status: run.status,
        goal: oneLine(run.goal, 400),
        createdAt: run.createdAt ?? null,
        finishedAt: run.finishedAt ?? null,
        subtasks: subtasks.length,
        completedSubtasks: subtasks.filter(item => item.status === 'completed').length,
      }, 'run'))
      const artifacts = Array.isArray(run.artifacts) ? run.artifacts : []
      const reportPath = artifacts.find(item => item?.kind === 'report')?.path ?? null
      const evidenceId = `evidence:${run.id}`
      putNode(graph, nodeOf('Evidence', evidenceId, `run ${run.id}`, {
        kind: 'run',
        status: run.status,
        finishedAt: run.finishedAt ?? null,
        reportPath,
      }, 'run'))
      putEdge(graph, edgeOf(evidenceId, 'evidences', taskId, 'run'))
      let touched = 0
      for (const change of Array.isArray(run.changes?.files) ? run.changes.files : []) {
        const relative = slash(change?.path ?? '')
        if (!relative) continue
        const fileId = `file:${relative}`
        putNode(graph, nodeOf('File', fileId, relative, { path: relative }, 'run'))
        putEdge(graph, edgeOf(taskId, 'touches', fileId, 'run',
          change.change ? { change: change.change } : undefined))
        touched += 1
      }
      artifacts.forEach((artifact, index) => {
        if (!artifact?.path) return
        const artifactId = `artifact:${run.id}:${index}`
        putNode(graph, nodeOf('Artifact', artifactId, path.basename(String(artifact.path)), {
          path: String(artifact.path),
          kind: artifact.kind ?? 'file',
          bytes: artifact.bytes ?? null,
        }, 'run'))
        putEdge(graph, edgeOf(taskId, 'produces', artifactId, 'run'))
        putEdge(graph, edgeOf(evidenceId, 'evidences', artifactId, 'run'))
      })
      return { projectPath: state.root, taskId, evidenceId, files: touched, artifacts: artifacts.length }
    })
  }

  /**
   * Rebuild the repository part of the graph from a RepoWiki snapshot. Run and
   * manual nodes survive, because a rescan of the code must not erase what a
   * finished task did or what a person asserted.
   */
  async function build(projectPath, buildOptions = {}) {
    if (!repoWiki || typeof repoWiki.generate !== 'function') {
      fail('UNAVAILABLE', 'the repository layer is not available in this host')
    }
    const snapshot = await repoWiki.generate(projectPath, { force: buildOptions.force === true })
    if (!snapshot) fail('NOT_FOUND', 'repository ontology has not been generated')
    return withGraph(snapshot.projectPath ?? projectPath, async state => {
      const graph = state.graph
      const keptEdges = graph.edges.filter(edge => edge.origin !== 'repo')
      const referenced = new Set()
      for (const edge of keptEdges) {
        referenced.add(edge.source)
        referenced.add(edge.target)
      }
      graph.nodes = graph.nodes.filter(node => node.origin !== 'repo' || referenced.has(node.id))
      graph.edges = keptEdges
      graph.truncated = false
      const modules = [snapshot.repository, ...(snapshot.modules ?? [])].filter(Boolean)
      for (const module of modules) {
        const slug = String(module.slug ?? '/')
        putNode(graph, nodeOf('Module', `module:${slug}`, module.title ?? slug, {
          slug,
          title: module.title ?? slug,
          summary: oneLine(module.summary, 240),
          files: module.files ?? 0,
        }, 'repo'))
      }
      let files = 0
      for (const module of modules) {
        const slug = String(module.slug ?? '/')
        const moduleId = `module:${slug}`
        if (slug !== '/') putEdge(graph, edgeOf('module:/', 'contains', moduleId, 'repo'))
        for (const source of module.sources ?? []) {
          const relative = slash(source?.path ?? '')
          if (!relative) continue
          const fileId = `file:${relative}`
          putNode(graph, nodeOf('File', fileId, relative, { path: relative }, 'repo'))
          putEdge(graph, edgeOf(moduleId, 'contains', fileId, 'repo'))
          files += 1
        }
        for (const relation of module.depends_on ?? []) {
          const target = String(relation?.target ?? '')
          if (!target) continue
          putEdge(graph, edgeOf(moduleId, 'depends_on', `module:${target}`, 'repo',
            relation.reason ? { reason: oneLine(relation.reason) } : undefined))
        }
      }
      return {
        projectPath: state.root,
        modules: modules.length,
        files,
        nodes: graph.nodes.length,
        edges: graph.edges.length,
        truncated: graph.truncated === true,
      }
    })
  }

  /** Neighborhood around existing seeds, or the best text matches as seeds. */
  async function query(projectPath, queryOptions = {}) {
    const state = await readGraph(projectPath)
    const graph = state.graph
    const depth = Math.max(1, Math.min(3, Number(queryOptions.depth) || 2))
    const limit = Math.max(1, Math.min(200, Number(queryOptions.limit) || 50))
    const byId = new Map(graph.nodes.map(node => [node.id, node]))
    let seeds = []
    const requested = String(queryOptions.node ?? '').trim()
    if (requested) {
      seeds = [...new Set([
        byId.get(requested),
        byId.get(`module:${requested}`),
        byId.get(`file:${requested}`),
      ].filter(Boolean))]
    } else {
      const terms = String(queryOptions.query ?? '').toLowerCase().split(/\s+/)
        .map(term => term.trim()).filter(Boolean)
      const scored = []
      for (const node of graph.nodes) {
        const haystack = `${node.id} ${node.type} ${node.label} ${JSON.stringify(node.attributes ?? {})}`.toLowerCase()
        const score = terms.length
          ? terms.reduce((total, term) => total + (haystack.includes(term) ? 1 : 0), 0)
          : 1
        if (terms.length && score === 0) continue
        scored.push({ node, score })
      }
      scored.sort((a, b) => b.score - a.score || a.node.id.localeCompare(b.node.id))
      seeds = scored.slice(0, Math.min(limit, 8)).map(item => item.node)
    }
    if (seeds.length === 0) {
      return { projectPath: state.root, depth, seeds: [], nodes: [], edges: [], truncated: false }
    }
    const selected = new Map()
    let frontier = seeds.map(node => node.id)
    for (let step = 0; step <= depth && selected.size < limit; step++) {
      const next = []
      for (const id of frontier) {
        if (selected.has(id) || selected.size >= limit) continue
        const node = byId.get(id)
        if (!node) continue
        selected.set(id, node)
        if (step === depth) continue
        for (const edge of graph.edges) {
          if (edge.source === id && !selected.has(edge.target)) next.push(edge.target)
          else if (edge.target === id && !selected.has(edge.source)) next.push(edge.source)
        }
      }
      frontier = next
      if (frontier.length === 0) break
    }
    const nodes = [...selected.values()]
    const edges = graph.edges.filter(edge => selected.has(edge.source) && selected.has(edge.target))
    return {
      projectPath: state.root,
      depth,
      seeds: seeds.map(node => node.id),
      nodes,
      edges,
      truncated: nodes.length >= limit,
    }
  }

  /** Assert one entity. A bare id is prefixed with its lowercase type. */
  async function assertEntity(projectPath, input = {}) {
    const schema = await readSchema()
    const source = isRecord(input.entity) ? input.entity : input
    const type = String(source.type ?? source.entity_type ?? '').trim()
    const definition = schema.entities?.[type]
    if (!definition) fail('INVALID_ENTITY', `unknown entity type: ${type || '(missing)'}`)
    let id = String(source.id ?? source.entity_id ?? '').trim()
    if (!id) fail('INVALID_ENTITY', 'entity id is required')
    if (!id.includes(':')) id = `${type.toLowerCase()}:${id}`
    if (!id.startsWith(`${type.toLowerCase()}:`)) {
      fail('INVALID_ENTITY', `entity id must start with ${type.toLowerCase()}:`)
    }
    const attributes = isRecord(source.attributes) ? source.attributes : {}
    for (const key of definition.required ?? []) {
      const value = attributes[key]
      if (value === undefined || value === null || (typeof value === 'string' && !value.trim())) {
        fail('INVALID_ENTITY', `entity ${id} is missing required attribute "${key}"`)
      }
    }
    return withGraph(projectPath, async state => {
      const node = putNode(state.graph, nodeOf(type, id,
        source.label ?? attributes.title ?? attributes.path ?? attributes.key ?? id, attributes, 'manual'))
      if (!node) fail('CAPACITY', `ontology is full at ${maxNodes} entities`)
      return { projectPath: state.root, node }
    })
  }

  /** Add one schema-checked relation between two existing entities. */
  async function link(projectPath, input = {}) {
    const schema = await readSchema()
    const predicate = String(input.kind ?? input.predicate ?? '').trim()
    const definition = schema.relations?.[predicate]
    if (!definition) fail('INVALID_RELATION', `unknown relation: ${predicate || '(missing)'}`)
    const sourceId = String(input.source ?? input.source_id ?? '').trim()
    const targetId = String(input.target ?? input.target_id ?? '').trim()
    if (!sourceId || !targetId) fail('INVALID_RELATION', 'source and target are required')
    if (sourceId === targetId) fail('INVALID_RELATION', 'self-links are not allowed')
    return withGraph(projectPath, async state => {
      const graph = state.graph
      const source = graph.nodes.find(node => node.id === sourceId)
      const target = graph.nodes.find(node => node.id === targetId)
      if (!source) fail('NOT_FOUND', `unknown entity: ${sourceId}`)
      if (!target) fail('NOT_FOUND', `unknown entity: ${targetId}`)
      if (!definition.from.includes(source.type)) {
        fail('INVALID_RELATION', `${predicate} cannot start at ${source.type}`)
      }
      if (!definition.to.includes(target.type)) {
        fail('INVALID_RELATION', `${predicate} cannot end at ${target.type}`)
      }
      const edge = putEdge(graph, edgeOf(sourceId, predicate, targetId, 'manual',
        isRecord(input.attributes) ? input.attributes : undefined))
      if (!edge) fail('CAPACITY', `ontology is full at ${maxEdges} relations`)
      return { projectPath: state.root, edge }
    })
  }

  /** Check the four schema constraints plus every endpoint and attribute. */
  async function validate(projectPath) {
    const schema = await readSchema()
    const state = await readGraph(projectPath)
    const graph = state.graph
    const violations = []
    const byId = new Map(graph.nodes.map(node => [node.id, node]))
    for (const node of graph.nodes) {
      const definition = schema.entities?.[node.type]
      if (!definition) {
        violations.push({ constraint: 'schema', node: node.id, message: `unknown entity type ${node.type}` })
        continue
      }
      for (const key of definition.required ?? []) {
        const value = node.attributes?.[key]
        if (value === undefined || value === null || (typeof value === 'string' && !value.trim())) {
          violations.push({ constraint: 'schema', node: node.id, message: `missing required attribute ${key}` })
        }
      }
    }
    for (const edge of graph.edges) {
      const definition = schema.relations?.[edge.predicate]
      const source = byId.get(edge.source)
      const target = byId.get(edge.target)
      if (!definition) {
        violations.push({
          constraint: 'schema',
          edge: `${edge.source} ${edge.predicate} ${edge.target}`,
          message: `unknown relation ${edge.predicate}`,
        })
        continue
      }
      if (!source || !target) {
        violations.push({
          constraint: 'schema',
          edge: `${edge.source} ${edge.predicate} ${edge.target}`,
          message: 'edge endpoint does not exist',
        })
        continue
      }
      if (!definition.from.includes(source.type) || !definition.to.includes(target.type)) {
        violations.push({
          constraint: 'schema',
          edge: `${edge.source} ${edge.predicate} ${edge.target}`,
          message: `${edge.predicate} does not connect ${source.type} to ${target.type}`,
        })
      }
    }

    const evidenced = new Set(graph.edges
      .filter(edge => edge.predicate === 'evidences').map(edge => edge.target))
    for (const node of graph.nodes) {
      if (node.type === 'Task' && node.attributes?.status === 'completed' && !evidenced.has(node.id)) {
        violations.push({
          constraint: 'completed-task-evidence',
          node: node.id,
          message: 'a completed task needs at least one evidence',
        })
      }
    }

    const produced = new Set(graph.edges
      .filter(edge => edge.predicate === 'produces').map(edge => edge.target))
    for (const node of graph.nodes) {
      if (node.type === 'Artifact' && !produced.has(node.id)) {
        violations.push({ constraint: 'artifact-owner', node: node.id, message: 'artifact has no producing task' })
      }
    }

    const adjacency = new Map(graph.nodes
      .filter(node => node.type === 'Module').map(node => [node.id, []]))
    for (const edge of graph.edges) {
      if (edge.predicate !== 'depends_on') continue
      if (adjacency.has(edge.source) && adjacency.has(edge.target)) adjacency.get(edge.source).push(edge.target)
    }
    function cycleFrom(start) {
      const marks = new Map()
      const trail = []
      let cycle = null
      function visit(id) {
        if (marks.get(id) === 2) return false
        if (marks.get(id) === 1) {
          cycle = trail.slice(trail.indexOf(id)).concat(id)
          return true
        }
        marks.set(id, 1)
        trail.push(id)
        for (const next of adjacency.get(id) ?? []) {
          if (visit(next)) return true
        }
        marks.set(id, 2)
        trail.pop()
        return false
      }
      visit(start)
      return cycle
    }
    for (const id of adjacency.keys()) {
      const cycle = cycleFrom(id)
      if (cycle) {
        violations.push({
          constraint: 'module-dependency-acyclic',
          node: cycle[0],
          message: `dependency cycle: ${cycle.join(' -> ')}`,
        })
        break
      }
    }

    const superseded = new Set(graph.edges
      .filter(edge => edge.predicate === 'supersedes').map(edge => edge.target))
    const groups = new Map()
    for (const node of graph.nodes) {
      if (node.type !== 'Preference' || superseded.has(node.id)) continue
      const groupKey = `${node.attributes?.scope ?? ''}\u0000${node.attributes?.key ?? ''}`
      if (!groups.has(groupKey)) groups.set(groupKey, [])
      groups.get(groupKey).push(node)
    }
    for (const [groupKey, nodes] of groups) {
      const values = new Set(nodes.map(node => String(node.attributes?.value ?? '')))
      if (values.size > 1) {
        violations.push({
          constraint: 'preference-supersession',
          nodes: nodes.map(node => node.id),
          message: `${nodes.map(node => node.id).join(', ')} disagree on `
            + `${groupKey.split('\u0000').join('/')} without a supersedes edge`,
        })
      }
    }

    return {
      projectPath: state.root,
      ok: violations.length === 0,
      violations,
      checked: { nodes: graph.nodes.length, edges: graph.edges.length },
    }
  }

  async function status(projectPath) {
    const state = await readGraph(projectPath)
    const graph = state.graph
    const byType = {}
    for (const node of graph.nodes) byType[node.type] = (byType[node.type] ?? 0) + 1
    const byPredicate = {}
    for (const edge of graph.edges) byPredicate[edge.predicate] = (byPredicate[edge.predicate] ?? 0) + 1
    return {
      enabled: true,
      schemaVersion: graph.schemaVersion,
      projectPath: state.root,
      projectId: state.projectId,
      exists: graph.nodes.length > 0 || graph.edges.length > 0,
      updatedAt: graph.updatedAt,
      nodes: graph.nodes.length,
      edges: graph.edges.length,
      byType,
      byPredicate,
      truncated: graph.truncated === true,
    }
  }

  /** Raw JSON, or a JSON-LD document with one `@graph` for the whole project. */
  async function exportGraph(projectPath, exportOptions = {}) {
    const state = await readGraph(projectPath)
    const graph = state.graph
    const format = String(exportOptions.format ?? 'jsonld').trim().toLowerCase()
    if (format === 'json') return { format: 'json', projectPath: state.root, graph }
    const prefix = 'urn:dsh-superagent:'
    const document = {
      '@context': {
        '@vocab': 'https://dsh-superagent.local/ontology#',
        label: 'http://www.w3.org/2000/01/rdf-schema#label',
        attributes: '@nest',
      },
      '@id': `${prefix}project:${state.projectId}`,
      '@type': 'Project',
      projectPath: state.root,
      schemaVersion: graph.schemaVersion,
      generatedAt: now(),
      '@graph': [
        ...graph.nodes.map(node => ({
          '@id': `${prefix}${node.id}`,
          '@type': node.type,
          label: node.label,
          attributes: node.attributes ?? {},
        })),
        ...graph.edges.map(edge => ({
          '@id': `${prefix}${edge.source}|${edge.predicate}|${edge.target}`,
          '@type': edge.predicate,
          source: { '@id': `${prefix}${edge.source}` },
          target: { '@id': `${prefix}${edge.target}` },
        })),
      ],
    }
    return { format: 'jsonld', projectPath: state.root, document }
  }

  /**
   * Wrap a run store so every terminal write lands in the graph. Recording is
   * best-effort: a broken graph must never block a finished run from being
   * persisted, which is the record the user actually needs.
   */
  function wrapStore(store) {
    if (!store || typeof store.write !== 'function') return store
    return {
      ...store,
      async write(run) {
        try {
          await recordRun(run)
        } catch (error) {
          warn(`ontology: cannot record run ${run?.id ?? '?'}: ${error?.message ?? error}`)
        }
        return store.write(run)
      },
    }
  }

  return {
    schemaVersion: ONTOLOGY_SCHEMA_VERSION,
    directory,
    status,
    build,
    query,
    assert: assertEntity,
    link,
    validate,
    export: exportGraph,
    recordRun,
    wrapStore,
    dispose: async () => {},
  }
}
