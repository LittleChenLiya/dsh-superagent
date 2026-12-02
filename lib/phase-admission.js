/** Persistent cross-process FIFO leases for long-goal phase runs. */
import fsp from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { randomUUID } from 'node:crypto'
import { acquireFileLock } from './lock.js'

const VERSION = 1
const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,319}$/u
const hostname = os.hostname()
const isoAt = value => new Date(value).toISOString()
function processAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid < 1) return false
  try { process.kill(pid, 0); return true } catch (error) { return error?.code === 'EPERM' }
}

export class PhaseAdmissionError extends Error {
  constructor(code, message) { super(message); this.name = 'PhaseAdmissionError'; this.code = code }
}

function documentShape(value) {
  if (!value || typeof value !== 'object' || value.version !== VERSION || !Array.isArray(value.queue) || !Array.isArray(value.leases)) {
    throw new PhaseAdmissionError('CORRUPT_QUEUE', 'phase admission state has an invalid shape')
  }
  const ids = new Set()
  for (const entry of [...value.queue, ...value.leases]) {
    if (!entry || typeof entry !== 'object' || typeof entry.token !== 'string' || !TOKEN.test(entry.token)
      || ids.has(entry.token) || !Number.isFinite(Date.parse(entry.createdAt))) {
      throw new PhaseAdmissionError('CORRUPT_QUEUE', 'phase admission state contains an invalid entry')
    }
    ids.add(entry.token)
  }
  return value
}

async function replace(file, value) {
  const temporary = path.join(path.dirname(file), '.' + path.basename(file) + '.' + process.pid + '.' + randomUUID() + '.tmp')
  try {
    await fsp.writeFile(temporary, JSON.stringify(value, null, 2) + '\n', { encoding: 'utf8', flag: 'wx', mode: 0o600 })
    for (let attempt = 1; ; attempt++) {
      try { await fsp.rename(temporary, file); break } catch (error) {
        if (attempt >= 5 || !['EPERM', 'EACCES', 'EBUSY'].includes(error?.code)) throw error
        await new Promise(resolve => setTimeout(resolve, 20 * attempt))
      }
    }
  } catch (error) {
    await fsp.unlink(temporary).catch(() => {})
    throw error
  }
}

export function createPhaseAdmission({ file, capacity, staleAfterMs = 15 * 60_000, now = () => Date.now() } = {}) {
  if (typeof file !== 'string' || !file.trim()) throw new TypeError('phase admission requires a state file')
  if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > 8) throw new TypeError('phase admission capacity must be from 1 to 8')
  if (!Number.isSafeInteger(staleAfterMs) || staleAfterMs < 10_000) throw new TypeError('staleAfterMs must be at least 10000')
  if (typeof now !== 'function') throw new TypeError('now must be a function')
  const target = path.resolve(file)
  let currentCapacity = capacity

  async function withState(update) {
    await fsp.mkdir(path.dirname(target), { recursive: true })
    const release = await acquireFileLock(target + '.lock', { retries: 80, retryDelayMs: 10, staleMs: 30_000, now })
    if (!release) throw new PhaseAdmissionError('QUEUE_BUSY', 'phase admission queue is busy; retry shortly')
    try {
      let state
      try {
        state = documentShape(JSON.parse(await fsp.readFile(target, 'utf8')))
      } catch (error) {
        if (error?.code !== 'ENOENT') throw error instanceof PhaseAdmissionError ? error
          : new PhaseAdmissionError('CORRUPT_QUEUE', 'phase admission state is not valid JSON')
        state = { version: VERSION, revision: 0, queue: [], leases: [] }
      }
      const stamp = now()
      const before = JSON.stringify(state)
      const active = []
      for (const lease of state.leases) {
        const age = stamp - Date.parse(lease.heartbeatAt ?? lease.createdAt)
        const deadLocalOwner = lease.host === hostname && !processAlive(lease.pid)
        if (!deadLocalOwner && age <= staleAfterMs) { active.push(lease); continue }
        if (!state.queue.some(item => item.token === lease.token)) {
          state.queue.push({ token: lease.token, goalId: lease.goalId, phaseId: lease.phaseId,
            priority: lease.priority ?? 0, createdAt: lease.enqueuedAt ?? lease.createdAt, attempt: (lease.attempt ?? 1) + 1 })
        }
      }
      state.leases = active
      state.queue.sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0)
        || Date.parse(a.createdAt) - Date.parse(b.createdAt))
      const changed = await update(state, stamp)
      if (changed || before !== JSON.stringify(state)) {
        state.revision += 1
        await replace(target, state)
      }
      return changed?.result ?? changed
    } finally { await release() }
  }

  async function enqueue(token, metadata = {}) {
    if (typeof token !== 'string' || !TOKEN.test(token)) throw new TypeError('phase admission token is invalid')
    return withState(state => {
      if (state.leases.some(item => item.token === token)) return { result: { admitted: true, position: 0 }, changed: false }
      let entry = state.queue.find(item => item.token === token)
      let changed = false
      if (!entry) {
        entry = { token, goalId: String(metadata.goalId ?? ''), phaseId: String(metadata.phaseId ?? ''),
          priority: Number.isSafeInteger(metadata.priority) ? metadata.priority : 0, createdAt: isoAt(now()), attempt: 1 }
        state.queue.push(entry)
        changed = true
      }
      state.queue.sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0)
        || Date.parse(a.createdAt) - Date.parse(b.createdAt))
      const position = state.queue.findIndex(item => item.token === token) + 1
      return { result: { admitted: false, position }, changed }
    })
  }

  async function acquire(token, metadata = {}) {
    if (typeof token !== 'string' || !TOKEN.test(token)) throw new TypeError('phase admission token is invalid')
    return withState(state => {
      if (state.leases.some(item => item.token === token)) {
        const lease = state.leases.find(item => item.token === token)
        if (lease.pid !== process.pid || lease.host !== hostname) {
          return { result: { admitted: false, position: 0, active: state.leases.length, capacity: currentCapacity }, changed: false }
        }
        lease.heartbeatAt = isoAt(now())
        lease.pid = process.pid
        lease.host = hostname
        return { result: { admitted: true, lease: { ...lease } }, changed: true }
      }
      const index = state.queue.findIndex(item => item.token === token)
      if (index < 0) {
        state.queue.push({ token, goalId: String(metadata.goalId ?? ''), phaseId: String(metadata.phaseId ?? ''),
          priority: Number.isSafeInteger(metadata.priority) ? metadata.priority : 0, createdAt: isoAt(now()), attempt: 1 })
        state.queue.sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0)
          || Date.parse(a.createdAt) - Date.parse(b.createdAt))
        return { result: { admitted: false, position: state.queue.findIndex(item => item.token === token) + 1 }, changed: true }
      }
      if (index !== 0 || state.leases.length >= currentCapacity) {
        return { result: { admitted: false, position: index + 1, active: state.leases.length, capacity: currentCapacity }, changed: false }
      }
      const [entry] = state.queue.splice(index, 1)
      const lease = { ...entry, enqueuedAt: entry.createdAt, createdAt: isoAt(now()), heartbeatAt: isoAt(now()),
        leaseId: randomUUID(), pid: process.pid, host: hostname }
      state.leases.push(lease)
      return { result: { admitted: true, lease: { ...lease } }, changed: true }
    })
  }

  async function heartbeat(token, leaseId) {
    return withState(state => {
      const lease = state.leases.find(item => item.token === token && item.leaseId === leaseId)
      if (!lease) return { result: false, changed: false }
      if (lease.pid !== process.pid || lease.host !== hostname) return { result: false, changed: false }
      lease.heartbeatAt = isoAt(now())
      return { result: true, changed: true }
    })
  }

  async function release(token, leaseId, { retry = false, maxAttempts = 3 } = {}) {
    return withState(state => {
      const index = state.leases.findIndex(item => item.token === token && item.leaseId === leaseId)
      if (index < 0) return { result: false, changed: false }
      const [lease] = state.leases.splice(index, 1)
      if (retry && lease.attempt < maxAttempts) {
        const next = { token: lease.token, goalId: lease.goalId, phaseId: lease.phaseId, priority: lease.priority ?? 0,
          createdAt: isoAt(now()), attempt: lease.attempt + 1 }
        state.queue.push(next)
        state.queue.sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0)
          || Date.parse(a.createdAt) - Date.parse(b.createdAt))
      }
      return { result: true, changed: true }
    })
  }

  async function remove(token) {
    return withState(state => {
      const queue = state.queue.filter(item => item.token !== token)
      if (queue.length === state.queue.length) return { result: false, changed: false }
      state.queue = queue
      return { result: true, changed: true }
    })
  }

  async function snapshot() {
    return withState(state => ({
      result: { capacity: currentCapacity, active: state.leases.length, queued: state.queue.map((item, index) => ({ ...item, position: index + 1 })) },
      changed: false,
    }))
  }

  return Object.freeze({
    file: target, get capacity() { return currentCapacity }, enqueue, acquire, heartbeat, release, remove, snapshot,
    async setCapacity(value) {
      if (!Number.isSafeInteger(value) || value < 1 || value > capacity) throw new TypeError('capacity must be within the configured upper bound')
      currentCapacity = value
      return (await snapshot()).capacity
    },
  })
}
