import assert from 'node:assert/strict'
import { PassThrough } from 'node:stream'
import test from 'node:test'

import {
  MCP_PROTOCOL_VERSIONS,
  MCP_TOOL_NAMES,
  createMcpServer,
  renderRunText,
  serveStdio,
} from '../lib/mcp-server.js'

/**
 * A runtime with the same five methods the standalone runtime exposes. The
 * protocol tests only care about the shapes it returns, so no orchestrator,
 * store, or child process is involved.
 */
function fakeRuntime({ report = '合并报告正文' } = {}) {
  const calls = []
  const run = {
    id: 'run-1',
    status: 'completed',
    goal: '把反馈归成三类',
    createdAt: '2026-12-03T10:00:00.000Z',
    finishedAt: '2026-12-03T10:01:00.000Z',
    error: null,
    subtasks: [
      { index: 1, title: '读取反馈', status: 'completed' },
      { index: 2, title: '归类', status: 'failed', error: '缺少输入' },
    ],
  }
  return {
    calls,
    async start(goal, extra = {}) {
      calls.push(['start', goal, extra])
      return { id: 'run-1', status: 'queued', goal, subtasks: [] }
    },
    async status(runId, waitSeconds = 0) {
      calls.push(['status', runId, waitSeconds])
      if (runId !== 'run-1') throw new Error(`unknown run ${runId}`)
      return run
    },
    async list() {
      calls.push(['list'])
      return [run]
    },
    async resume(runId) {
      calls.push(['resume', runId])
      if (runId !== 'run-1') throw new Error(`unknown run ${runId}`)
      return { ...run, status: 'running' }
    },
    async cancel(runId) {
      calls.push(['cancel', runId])
      return { ...run, status: 'cancelled' }
    },
    async report(runId) {
      calls.push(['report', runId])
      return runId === 'run-1' ? report : null
    },
  }
}

function rpc(method, params = {}, id = 1) {
  return { jsonrpc: '2.0', id, method, params }
}

test('initialize echoes a supported protocol version and advertises tools', async () => {
  const server = createMcpServer({
    runtime: fakeRuntime(),
    serverInfo: { name: 'teamlead', version: '9.9.9' },
  })
  const response = await server.handle(rpc('initialize', {
    protocolVersion: MCP_PROTOCOL_VERSIONS[1],
    capabilities: {},
    clientInfo: { name: 'test', version: '0' },
  }))
  assert.equal(response.result.protocolVersion, MCP_PROTOCOL_VERSIONS[1])
  assert.deepEqual(response.result.serverInfo, { name: 'teamlead', version: '9.9.9' })
  assert.ok(response.result.capabilities.tools)
  assert.match(response.result.instructions, /teamlead_run/u)

  const unknown = await server.handle(rpc('initialize', { protocolVersion: '1999-01-01' }))
  assert.equal(unknown.result.protocolVersion, MCP_PROTOCOL_VERSIONS[0])
})

test('tools/list names every runtime tool and every schema says it takes an object', async () => {
  const server = createMcpServer({ runtime: fakeRuntime() })
  const response = await server.handle(rpc('tools/list'))
  assert.deepEqual(response.result.tools.map(tool => tool.name), [...MCP_TOOL_NAMES])
  for (const tool of response.result.tools) {
    assert.ok(tool.description, `${tool.name} needs a description`)
    assert.equal(tool.inputSchema.type, 'object')
  }
  const runTool = response.result.tools.find(tool => tool.name === 'teamlead_run')
  assert.deepEqual(runTool.inputSchema.required, ['goal'])
})

test('teamlead_run starts a run and returns the report when it is already finished', async () => {
  const runtime = fakeRuntime()
  const server = createMcpServer({ runtime })
  const response = await server.handle(rpc('tools/call', {
    name: 'teamlead_run',
    arguments: { goal: '把反馈归成三类', maxSubtasks: 3 },
  }))
  assert.equal(response.result.isError, undefined)
  assert.match(response.result.content[0].text, /run run-1  completed/u)
  assert.match(response.result.content[0].text, /合并报告正文/u)
  assert.equal(response.result.structuredContent.run.status, 'completed')
  assert.deepEqual(runtime.calls[0], ['start', '把反馈归成三类', { overrides: { maxSubtasks: 3 } }])
})

test('teamlead_run waits only when waitSeconds is a positive number', async () => {
  const runtime = fakeRuntime()
  const server = createMcpServer({ runtime })
  await server.handle(rpc('tools/call', {
    name: 'teamlead_run',
    arguments: { goal: '等一会儿', waitSeconds: 30 },
  }))
  assert.deepEqual(runtime.calls.filter(call => call[0] === 'status')[0], ['status', 'run-1', 30])
})

test('teamlead_status passes the wait and renders subtask failures', async () => {
  const runtime = fakeRuntime()
  const server = createMcpServer({ runtime })
  const response = await server.handle(rpc('tools/call', {
    name: 'teamlead_status',
    arguments: { runId: 'run-1', waitSeconds: 5 },
  }))
  assert.deepEqual(runtime.calls[0], ['status', 'run-1', 5])
  assert.match(response.result.content[0].text, /1\/2 完成/u)
  assert.match(response.result.content[0].text, /缺少输入/u)
})

test('teamlead_resume adopts an interrupted run and can wait for it', async () => {
  const runtime = fakeRuntime()
  const server = createMcpServer({ runtime })
  const response = await server.handle(rpc('tools/call', {
    name: 'teamlead_resume',
    arguments: { runId: 'run-1', waitSeconds: 60 },
  }))
  assert.deepEqual(runtime.calls[0], ['resume', 'run-1'])
  assert.deepEqual(runtime.calls[1], ['status', 'run-1', 60])
  assert.equal(response.result.structuredContent.run.status, 'completed')
})

test('teamlead_list counts finished subtasks per run', async () => {
  const server = createMcpServer({ runtime: fakeRuntime() })
  const response = await server.handle(rpc('tools/call', {
    name: 'teamlead_list',
    arguments: { limit: 5 },
  }))
  assert.match(response.result.content[0].text, /run-1  completed  1\/2 子任务完成/u)
  assert.equal(response.result.structuredContent.runs.length, 1)
})

test('teamlead_report returns the merged report or says there is none', async () => {
  const server = createMcpServer({ runtime: fakeRuntime({ report: null }) })
  const response = await server.handle(rpc('tools/call', {
    name: 'teamlead_report',
    arguments: { runId: 'run-1' },
  }))
  assert.match(response.result.content[0].text, /还没有合并报告/u)
})

test('an unknown tool is a protocol error, not a tool result', async () => {
  const server = createMcpServer({ runtime: fakeRuntime() })
  const response = await server.handle(rpc('tools/call', { name: 'teamlead_nope', arguments: {} }))
  assert.equal(response.error.code, -32602)
  assert.match(response.error.message, /teamlead_nope/u)
})

test('a runtime failure becomes a tool result with isError, so the caller can read it', async () => {
  const server = createMcpServer({ runtime: fakeRuntime() })
  const missing = await server.handle(rpc('tools/call', {
    name: 'teamlead_status',
    arguments: { runId: 'run-missing' },
  }))
  assert.equal(missing.result.isError, true)
  assert.match(missing.result.content[0].text, /unknown run run-missing/u)

  const noGoal = await server.handle(rpc('tools/call', { name: 'teamlead_run', arguments: {} }))
  assert.equal(noGoal.result.isError, true)
  assert.match(noGoal.result.content[0].text, /goal/u)
})

test('notifications get no response, and unknown methods are reported', async () => {
  const server = createMcpServer({ runtime: fakeRuntime() })
  assert.equal(await server.handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), null)
  assert.equal(await server.handle({ jsonrpc: '2.0', method: 'notifications/whatever' }), null)
  const ping = await server.handle(rpc('ping'))
  assert.deepEqual(ping.result, {})
  const unknown = await server.handle(rpc('resources/list'))
  assert.equal(unknown.error.code, -32601)
})

test('serveStdio answers newline-delimited requests and survives a broken line', async () => {
  const input = new PassThrough()
  const output = new PassThrough()
  const chunks = []
  output.on('data', chunk => chunks.push(chunk.toString('utf8')))
  const server = serveStdio({ runtime: fakeRuntime(), input, output })

  input.write(`${JSON.stringify(rpc('initialize', { protocolVersion: MCP_PROTOCOL_VERSIONS[0] }))}\n`)
  input.write('this is not json\n')
  input.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`)
  input.write(`${JSON.stringify(rpc('tools/call', { name: 'teamlead_list', arguments: {} }, 2))}\n`)

  const lines = () => chunks.join('').split('\n').filter(Boolean)
  const deadline = Date.now() + 3000
  while (lines().length < 3 && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  await server.quiesce()
  server.close()

  const messages = lines().map(line => JSON.parse(line))
  assert.equal(messages.length, 3, `expected three answers, got ${lines().join(' | ')}`)
  // Answers are matched by id, not by arrival order: a long run may still be
  // waiting while a later request is already answered.
  const initialized = messages.find(message => message.id === 1)
  assert.ok(initialized?.result?.protocolVersion)
  const broken = messages.find(message => message.id === null)
  assert.deepEqual(broken, {
    jsonrpc: '2.0',
    id: null,
    error: { code: -32700, message: '这一行不是合法的 JSON' },
  })
  const listed = messages.find(message => message.id === 2)
  assert.match(listed.result.content[0].text, /run-1/u)
})

test('renderRunText tells a caller how to keep waiting for an active run', () => {
  const text = renderRunText({ id: 'run-9', status: 'running', goal: '跑测试', subtasks: [] })
  assert.match(text, /run run-9  running/u)
  assert.match(text, /teamlead_status/u)
  assert.match(text, /runId=run-9/u)
})
