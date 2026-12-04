import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

/**
 * The published entry points, driven as a user or an editor would drive them.
 *
 * `lib/` is covered with injected fakes elsewhere; these tests start the real
 * `bin/` files, so the argument parsing, runtime wiring and stdio transport are
 * exercised too. The child backend is `test/fixtures/fake-agent-cli.mjs` passed
 * through `--agent-command`, which is the same path a real CLI takes.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const fixture = path.join(root, 'test', 'fixtures', 'fake-agent-cli.mjs')
const agentCommand = `"${process.execPath}" "${fixture}"`

function startBin(script, args, { input = null, timeoutMs = 90_000, env = process.env } = {}) {
  const child = spawn(process.execPath, [path.join(root, 'bin', script), ...args], {
    cwd: root,
    env,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  let stdout = ''
  let stderr = ''
  child.stdout.on('data', chunk => { stdout += chunk.toString('utf8') })
  child.stderr.on('data', chunk => { stderr += chunk.toString('utf8') })
  if (input !== null) child.stdin.end(input)
  const done = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      reject(new Error(`${script} did not finish in ${timeoutMs}ms\nstderr: ${stderr}`))
    }, timeoutMs)
    child.on('error', error => {
      clearTimeout(timer)
      reject(error)
    })
    child.on('close', code => {
      clearTimeout(timer)
      resolve({ code, stdout, stderr })
    })
  })
  return { child, done }
}

async function tempDirs(t) {
  const stateDir = await mkdtemp(path.join(os.tmpdir(), 'teamlead-bin-state-'))
  const workspace = await mkdtemp(path.join(os.tmpdir(), 'teamlead-bin-work-'))
  t.after(async () => {
    // A killed process can leave a grandchild holding the workspace as its
    // working directory; Windows refuses to remove a locked directory, so give
    // that child a moment to exit.
    for (let attempt = 0; attempt < 10; attempt += 1) {
      try {
        await rm(stateDir, { recursive: true, force: true })
        await rm(workspace, { recursive: true, force: true })
        return
      } catch {
        await new Promise(resolve => setTimeout(resolve, 300))
      }
    }
  })
  return { stateDir, workspace }
}

test('teamlead runs a goal and a second process reads the report back', async t => {
  const { stateDir, workspace } = await tempDirs(t)
  const first = startBin('teamlead.js', [
    'run', '写一份说明',
    '--agent-command', agentCommand,
    '--state-dir', stateDir,
    '--cwd', workspace,
    '--wait', '120',
    '--json',
  ])
  const { code, stdout, stderr } = await first.done
  assert.equal(code, 0, stderr)
  const run = JSON.parse(stdout)
  assert.equal(run.status, 'completed', run.error ?? '')
  assert.equal(run.goal, '写一份说明')

  // A fresh process reads the same state directory: this is the "kill it and
  // come back later" path in the README.
  const second = startBin('teamlead.js', ['report', run.id, '--state-dir', stateDir])
  const report = await second.done
  assert.equal(report.code, 0, report.stderr)
  assert.match(report.stdout, /子任务已经执行/u)
})

test('teamlead-mcp answers a session and finishes a run over stdio', async t => {
  const { stateDir, workspace } = await tempDirs(t)
  const input = [
    JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } },
    }),
    JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    JSON.stringify({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'teamlead_run', arguments: { goal: '写一份说明', waitSeconds: 120 } },
    }),
  ].join('\n') + '\n'

  const { done } = startBin('teamlead-mcp.js', [
    '--agent-command', agentCommand,
    '--state-dir', stateDir,
    '--cwd', workspace,
  ], { input })
  const { code, stdout, stderr } = await done
  assert.equal(code, 0, stderr)
  const messages = stdout.split('\n').filter(Boolean).map(line => JSON.parse(line))

  const initialized = messages.find(message => message.id === 1)
  assert.equal(initialized.result.serverInfo.name, 'teamlead')
  assert.deepEqual(messages.filter(message => message.id === null), [],
    'notifications must not be answered')

  const call = messages.find(message => message.id === 2)
  assert.ok(call?.result, `no tool result: ${stdout}\nstderr: ${stderr}`)
  assert.equal(call.result.isError, undefined)
  assert.match(call.result.content[0].text, /子任务已经执行/u)
  assert.equal(call.result.structuredContent.run.status, 'completed')
})

test('a run left behind by a dead process is adopted by resume', async t => {
  const { stateDir, workspace } = await tempDirs(t)
  // The first process gets a backend that never answers, so it is still
  // running when the process is killed.
  const first = startBin('teamlead.js', [
    'run', '写一份说明',
    '--agent-command', agentCommand,
    '--state-dir', stateDir,
    '--cwd', workspace,
    '--wait', '300',
    '--json',
  ], { env: { ...process.env, FAKE_AGENT_HANG_MS: '3000' } })
  await new Promise(resolve => setTimeout(resolve, 1500))
  first.child.kill()
  await first.done.catch(() => {})

  const listed = await startBin('teamlead.js', ['list', '--state-dir', stateDir, '--json']).done
  assert.equal(listed.code, 0, listed.stderr)
  const runs = JSON.parse(listed.stdout)
  assert.ok(runs.length > 0, 'the interrupted run must still be listed')
  const id = runs[0].id

  // A different pid, the same state directory: this is the "kill it and pick
  // it up tomorrow" path, and it needs the session id to be stable.
  const resumed = await startBin('teamlead.js', [
    'resume', id,
    '--agent-command', agentCommand,
    '--state-dir', stateDir,
    '--cwd', workspace,
    '--wait', '120',
    '--json',
  ]).done
  assert.equal(resumed.code, 0, resumed.stderr)
  const run = JSON.parse(resumed.stdout)
  assert.equal(run.status, 'completed', run.error ?? '')
})

test('--agent-env is collected, and a malformed pair stops the CLI with exit 2', async () => {
  const { parseArgs } = await import('../bin/teamlead.js')
  const options = parseArgs(['run', '目标', '--agent-env', 'A=1', '--agent-env', 'B=2'])
  assert.deepEqual(options.agentEnv, ['A=1', 'B=2'])

  const done = await startBin('teamlead.js', ['run', '目标', '--agent-env', 'BROKEN']).done
  assert.equal(done.code, 2, done.stderr)
  assert.match(done.stderr, /KEY=VALUE/u)
})

test('an unknown flag stops the MCP entry point with a usage message on stderr', async () => {
  const { done } = startBin('teamlead-mcp.js', ['--nope', 'x'], { input: '' })
  const { code, stdout, stderr } = await done
  assert.equal(code, 2)
  assert.equal(stdout, '', 'stdout belongs to JSON-RPC and must stay empty')
  assert.match(stderr, /未知参数/u)
})
