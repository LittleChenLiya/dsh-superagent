import assert from 'node:assert/strict'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { createSchedulerSettingsStore } from '../lib/scheduler-settings.js'

test('scheduler settings persist with optimistic revisions and bounded concurrency', async t => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-scheduler-settings-'))
  t.after(() => fsp.rm(root, { recursive: true, force: true }))
  const file = path.join(root, 'settings.json')
  const store = createSchedulerSettingsStore({ file })
  assert.deepEqual(await store.read(), { maxActivePhases: 2, revision: 1, maxCapacity: 8 })
  const saved = await store.update({ maxActivePhases: 5, expectedRevision: 1 })
  assert.deepEqual(saved, { maxActivePhases: 5, revision: 2, maxCapacity: 8 })
  assert.deepEqual(await createSchedulerSettingsStore({ file }).read(), saved)
  await assert.rejects(store.update({ maxActivePhases: 3, expectedRevision: 1 }), { code: 'REVISION_CONFLICT' })
  await assert.rejects(store.update({ maxActivePhases: 9 }), { code: 'INVALID_SETTINGS' })
  assert.equal((await store.read()).maxActivePhases, 5)
})
