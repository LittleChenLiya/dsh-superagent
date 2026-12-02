import assert from 'node:assert/strict'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { createPhaseAdmission } from '../lib/phase-admission.js'

async function fixture(t, options = {}) {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'superagent-phase-admission-'))
  t.after(() => fsp.rm(root, { recursive: true, force: true }))
  return { root, gate: createPhaseAdmission({ file: path.join(root, 'phase-admission.json'), capacity: 1, ...options }) }
}

test('phase admission is FIFO, idempotent, and enforces the shared capacity', async t => {
  const { gate } = await fixture(t)
  await gate.enqueue('goal-a/phase-a', { goalId: 'goal-a', phaseId: 'phase-a' })
  await gate.enqueue('goal-b/phase-b', { goalId: 'goal-b', phaseId: 'phase-b' })
  assert.deepEqual(await gate.enqueue('goal-a/phase-a'), { admitted: false, position: 1 })
  const first = await gate.acquire('goal-a/phase-a')
  assert.equal(first.admitted, true)
  assert.deepEqual(await gate.acquire('goal-b/phase-b'), { admitted: false, position: 1, active: 1, capacity: 1 })
  assert.equal(await gate.release('goal-a/phase-a', first.lease.leaseId), true)
  const second = await gate.acquire('goal-b/phase-b')
  assert.equal(second.admitted, true)
  assert.equal((await gate.snapshot()).active, 1)
})

test('phase admission requeues a crashed local owner without losing its original FIFO age', async t => {
  const { root, gate } = await fixture(t, { staleAfterMs: 10_000 })
  await gate.enqueue('goal-a/phase-a', { goalId: 'goal-a', phaseId: 'phase-a' })
  const acquired = await gate.acquire('goal-a/phase-a')
  const file = path.join(root, 'phase-admission.json')
  const state = JSON.parse(await fsp.readFile(file, 'utf8'))
  state.leases[0].pid = 2_147_483_647
  state.leases[0].heartbeatAt = new Date(Date.now() - 60_000).toISOString()
  await fsp.writeFile(file, JSON.stringify(state))

  const snapshot = await gate.snapshot()
  assert.equal(snapshot.active, 0)
  assert.equal(snapshot.queued.length, 1)
  assert.equal(snapshot.queued[0].token, 'goal-a/phase-a')
  assert.equal(snapshot.queued[0].attempt, acquired.lease.attempt + 1)
  assert.equal((await gate.acquire('goal-a/phase-a')).admitted, true)
})

test('phase admission honors manual priority over scheduled work', async t => {
  const { gate } = await fixture(t)
  await gate.enqueue('automation/phase', { priority: 20 })
  await gate.enqueue('manual/phase', { priority: 0 })
  assert.equal((await gate.snapshot()).queued[0].token, 'manual/phase')
  assert.equal((await gate.acquire('manual/phase')).admitted, true)
  assert.equal((await gate.acquire('automation/phase')).admitted, false)
})
