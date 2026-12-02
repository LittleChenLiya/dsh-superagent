/** Durable settings for the shared local task scheduler. */
import fsp from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { acquireFileLock } from './lock.js'

export const DEFAULT_SCHEDULER_SETTINGS = Object.freeze({ maxActivePhases: 2, revision: 1 })
export const MAX_ACTIVE_PHASES = 8

export class SchedulerSettingsError extends Error {
  constructor(code, message, status = 400) {
    super(message)
    this.name = 'SchedulerSettingsError'
    this.code = code
    this.status = status
  }
}

function invalid(message) { throw new SchedulerSettingsError('INVALID_SETTINGS', message) }

function normalizeSettings(value, maxActivePhases) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || value.version !== 1 || !value.settings || typeof value.settings !== 'object' || Array.isArray(value.settings)) {
    throw new SchedulerSettingsError('CORRUPT_SETTINGS', 'scheduler settings file has an invalid shape', 500)
  }
  const keys = Object.keys(value.settings)
  if (keys.some(key => key !== 'maxActivePhases' && key !== 'revision')) {
    throw new SchedulerSettingsError('CORRUPT_SETTINGS', 'scheduler settings contain unknown fields', 500)
  }
  const concurrency = value.settings.maxActivePhases
  const revision = value.settings.revision
  if (!Number.isSafeInteger(concurrency) || concurrency < 1 || concurrency > maxActivePhases
    || !Number.isSafeInteger(revision) || revision < 1) {
    throw new SchedulerSettingsError('CORRUPT_SETTINGS', 'scheduler settings are outside the supported bounds', 500)
  }
  return { maxActivePhases: concurrency, revision }
}

async function atomicReplace(file, value) {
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

export function createSchedulerSettingsStore({ file, maxActivePhases = MAX_ACTIVE_PHASES } = {}) {
  if (typeof file !== 'string' || !file.trim()) invalid('a scheduler settings file is required')
  if (!Number.isSafeInteger(maxActivePhases) || maxActivePhases < 1 || maxActivePhases > MAX_ACTIVE_PHASES) {
    invalid('maxActivePhases must be from 1 to ' + MAX_ACTIVE_PHASES)
  }
  const target = path.resolve(file)
  const lockOptions = { retries: 100, retryDelayMs: 10, staleMs: 30_000 }

  async function withLock(action) {
    await fsp.mkdir(path.dirname(target), { recursive: true })
    const release = await acquireFileLock(target + '.lock', lockOptions)
    if (!release) throw new SchedulerSettingsError('SETTINGS_BUSY', 'scheduler settings are being updated; retry shortly', 409)
    try { return await action() } finally { await release() }
  }

  async function readUnlocked() {
    let raw
    try { raw = await fsp.readFile(target, 'utf8') } catch (error) {
      if (error?.code !== 'ENOENT') throw error
      const initial = { version: 1, settings: { ...DEFAULT_SCHEDULER_SETTINGS, maxActivePhases: Math.min(2, maxActivePhases) } }
      await atomicReplace(target, initial)
      return initial.settings
    }
    let document
    try { document = JSON.parse(raw) } catch {
      throw new SchedulerSettingsError('CORRUPT_SETTINGS', 'scheduler settings file is not valid JSON', 500)
    }
    return normalizeSettings(document, maxActivePhases)
  }

  return Object.freeze({
    file: target,
    maxActivePhases,
    async read() { return withLock(async () => ({ ...(await readUnlocked()), maxCapacity: maxActivePhases })) },
    async update(patch = {}) {
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)
        || Object.keys(patch).some(key => !['maxActivePhases', 'expectedRevision'].includes(key))) {
        invalid('only maxActivePhases and expectedRevision can be updated')
      }
      return withLock(async () => {
        const current = await readUnlocked()
        if (patch.expectedRevision !== undefined && patch.expectedRevision !== current.revision) {
          throw new SchedulerSettingsError('REVISION_CONFLICT', 'scheduler settings changed; reload before saving', 409)
        }
        const value = patch.maxActivePhases ?? current.maxActivePhases
        if (!Number.isSafeInteger(value) || value < 1 || value > maxActivePhases) {
          invalid('maxActivePhases must be an integer from 1 to ' + maxActivePhases)
        }
        const next = { maxActivePhases: value, revision: current.revision + 1 }
        await atomicReplace(target, { version: 1, settings: next })
        return { ...next, maxCapacity: maxActivePhases }
      })
    },
  })
}
