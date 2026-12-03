import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { parseClaudeJson } from '../lib/agent-cli.js'
import { resolveConfig } from '../lib/index.js'
import { createStandaloneRuntime, resolveStandaloneStateDir } from '../lib/standalone.js'

const fixture = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'fake-agent-cli.mjs')

function fakePreset() {
  return {
    name: 'fake',
    command: process.execPath,
    args: [fixture],
    stdin: true,
    shellOnWindows: false,
    parse: parseClaudeJson,
  }
}

test('a goal runs to a report without a host', async () => {
  const stateDir = await mkdtemp(path.join(os.tmpdir(), 'teamlead-state-'))
  const workspace = await mkdtemp(path.join(os.tmpdir(), 'teamlead-work-'))
  try {
    const runtime = await createStandaloneRuntime({
      config: resolveConfig({}),
      stateDir,
      cwd: workspace,
      preset: fakePreset(),
    }).init()
    const started = await runtime.start('写一份说明')
    const finished = await runtime.status(started.id, 60)
    assert.equal(finished.status, 'completed', finished.error ?? '')
    const report = await runtime.report(started.id)
    assert.match(report ?? '', /子任务/)
  } finally {
    await rm(stateDir, { recursive: true, force: true })
    await rm(workspace, { recursive: true, force: true })
  }
})

test('the state directory defaults under the user home, not the host', () => {
  assert.ok(resolveStandaloneStateDir('', { TEAMLEAD_STATE_DIR: '' }).endsWith(path.join('.teamlead', 'state')))
  assert.equal(resolveStandaloneStateDir('D:/tmp/x', {}), path.resolve('D:/tmp/x'))
})
