import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { MCP_TOOL_NAMES } from '../lib/mcp-server.js'

/**
 * Guards for the Claude Code plugin wrapper.
 *
 * Nothing here checks Claude Code itself; it checks the three things that break
 * silently: a marketplace entry that cannot be installed by the name people
 * type, a plugin version drifting away from the npm version, and a slash
 * command naming a tool that the MCP server does not expose.
 */

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pluginRoot = path.join(packageRoot, 'plugins', 'teamlead')
const commandsDir = path.join(pluginRoot, 'commands')

const readJson = async file => JSON.parse(await readFile(file, 'utf8'))

async function marketplace() {
  return readJson(path.join(packageRoot, '.claude-plugin', 'marketplace.json'))
}

async function manifest() {
  return readJson(path.join(pluginRoot, '.claude-plugin', 'plugin.json'))
}

async function commandFiles() {
  const names = await readdir(commandsDir)
  return names.filter(name => name.endsWith('.md')).sort()
}

/** Read the frontmatter block off one command file. */
function frontmatter(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/u.exec(text)
  assert.ok(match, 'a command file needs a frontmatter block')
  const fields = {}
  for (const line of match[1].split(/\r?\n/u)) {
    const separator = line.indexOf(':')
    if (separator <= 0) continue
    fields[line.slice(0, separator).trim()] = line.slice(separator + 1).trim()
  }
  return fields
}

test('the marketplace entry installs under the name the manifest uses', async () => {
  const [catalog, plugin] = await Promise.all([marketplace(), manifest()])
  assert.equal(typeof catalog.name, 'string')
  assert.ok(catalog.owner?.name, 'a marketplace needs an owner')
  const entry = (catalog.plugins ?? []).find(item => item.name === plugin.name)
  assert.ok(entry, `no marketplace entry is named ${plugin.name}; install would fail`)
  // The source is written from the marketplace root, which is the repo root.
  assert.equal(entry.source, './plugins/teamlead')
})

test('the plugin version tracks package.json', async () => {
  const [plugin, pkg] = await Promise.all([
    manifest(),
    readJson(path.join(packageRoot, 'package.json')),
  ])
  assert.equal(plugin.version, pkg.version,
    'bump plugins/teamlead/.claude-plugin/plugin.json together with package.json')
})

test('the plugin mounts the same MCP server its commands call', async () => {
  const servers = (await readJson(path.join(pluginRoot, '.mcp.json'))).mcpServers ?? {}
  assert.ok(servers.teamlead, 'the commands call mcp__teamlead__*, so the server key must be teamlead')
  const { command, args } = servers.teamlead
  assert.equal(command, 'npx')
  assert.deepEqual(args, ['-y', '@xiangyixie/teamlead', 'mcp'])
})

test('every command names a tool the MCP server exposes', async () => {
  const names = await commandFiles()
  assert.ok(names.length > 0, 'the plugin ships no commands')
  for (const name of names) {
    const fields = frontmatter(await readFile(path.join(commandsDir, name), 'utf8'))
    assert.ok(fields.description, `${name} needs a description`)
    const tools = (fields['allowed-tools'] ?? '').split(',').map(item => item.trim()).filter(Boolean)
    assert.ok(tools.length > 0, `${name} should name the tool it calls`)
    for (const tool of tools) {
      const [, server, toolName] = /^mcp__([^_]+)__(.+)$/u.exec(tool) ?? []
      assert.ok(server === 'teamlead', `${name}: ${tool} must come from the teamlead server`)
      assert.ok(MCP_TOOL_NAMES.includes(toolName), `${name}: ${toolName} is not an MCP tool`)
    }
  }
})
