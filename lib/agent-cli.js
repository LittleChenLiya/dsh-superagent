/**
 * Child agents that come from an already installed agent CLI.
 *
 * The standalone runtime has no host to spawn subagents, so a CLI becomes the
 * worker backend. The prompt is written to stdin whenever the CLI supports it:
 * argv then carries no user text, which keeps `shell: true` on Windows safe
 * (an npm global shim is a `.cmd`, and Node cannot spawn those directly).
 * A CLI that only takes a message path gets `{prompt_file}` substituted instead.
 *
 * @module teamlead/agent-cli
 */
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const MAX_OUTPUT_BYTES = 4 * 1024 * 1024
const DEFAULT_TIMEOUT_MS = 30 * 60 * 1000

/** Marker in a custom command line that means "read the prompt from this file". */
const PROMPT_FILE_PLACEHOLDER = '{prompt_file}'

/**
 * Built-in backends. `args` never contains the prompt when `stdin` is true.
 *
 * `claude` prints one JSON object with `result` and `usage`; `codex exec`
 * prints plain text, so its usage stays unreadable rather than guessed.
 */
export const AGENT_PRESETS = Object.freeze({
  claude: Object.freeze({
    name: 'claude',
    command: 'claude',
    args: Object.freeze(['-p', '--output-format', 'json']),
    stdin: true,
    shellOnWindows: true,
    parse: parseClaudeJson,
  }),
  codex: Object.freeze({
    name: 'codex',
    command: 'codex',
    // `-` reads the prompt from stdin; `--skip-git-repo-check` lets a run start
    // in a directory that is not a repository. The transcript is not the
    // answer, so `-o` writes the final message to a file that is read instead.
    args: Object.freeze(['exec', '--skip-git-repo-check']),
    stdin: true,
    shellOnWindows: false,
    finalMessageFile: true,
    parse: parsePlainText,
  }),
  opencode: Object.freeze({
    name: 'opencode',
    command: 'opencode',
    // `run` is the headless mode. `--auto` is what lets it edit files without
    // waiting on a permission prompt nobody can answer, and `--format json` is
    // the only output that carries usage. The prompt arrives on stdin with no
    // message argument, so nothing the user typed reaches the shell string.
    args: Object.freeze(['run', '--auto', '--format', 'json']),
    stdin: true,
    shellOnWindows: true,
    appendStdinArg: false,
    parse: parseOpencodeJson,
  }),
})

/**
 * Where a desktop app keeps the CLI it ships, used only when the command is not
 * on PATH. Only layouts actually seen are listed: a guessed path on another
 * platform would turn "command not found" into a confusing ENOENT.
 */
export function bundledCandidates(name, env = process.env) {
  if (name !== 'opencode' || process.platform !== 'win32') return []
  const local = typeof env.LOCALAPPDATA === 'string' ? env.LOCALAPPDATA.trim() : ''
  if (!local) return []
  return [path.join(local, 'Programs', 'ai.opencode.desktop', 'resources', 'opencode-cli.exe')]
}

/** Whether a bare command name resolves on PATH, without starting it. */
function onPath(command, env = process.env) {
  const extensions = process.platform === 'win32'
    ? `${env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD'}`.split(';').filter(Boolean)
    : ['']
  const dirs = `${env.PATH ?? env.Path ?? ''}`.split(path.delimiter).filter(Boolean)
  return dirs.some(dir => extensions.some(extension => existsSync(path.join(dir, `${command}${extension}`))))
}

/** Prefer the command on PATH; fall back to the copy a desktop app installed. */
function withBundledCommand(preset, env = process.env) {
  if (onPath(preset.command, env)) return preset
  const found = bundledCandidates(preset.name, env).find(candidate => existsSync(candidate))
  return found ? { ...preset, command: found } : preset
}

/** Turn one claude JSON payload into text, usage, and an error flag. */
export function parseClaudeJson(stdout, exitCode = 0) {
  const raw = typeof stdout === 'string' ? stdout.trim() : ''
  if (!raw) return { text: '', usage: null, isError: exitCode !== 0 }
  let payload
  try {
    payload = JSON.parse(raw)
  } catch {
    // A CLI that printed prose still produced an answer; keep it.
    return { text: raw, usage: null, isError: exitCode !== 0 }
  }
  if (Array.isArray(payload)) {
    const text = payload
      .map(part => (typeof part?.result === 'string' ? part.result : ''))
      .filter(Boolean)
      .join('\n')
      .trim()
    return { text, usage: usageOf(payload.at(-1)), isError: exitCode !== 0 }
  }
  const text = typeof payload?.result === 'string'
    ? payload.result
    : typeof payload?.text === 'string' ? payload.text : ''
  return { text: text.trim(), usage: usageOf(payload), isError: payload?.is_error === true || exitCode !== 0 }
}

/** Turn plain stdout into text; no usage is claimed because none is reported. */
export function parsePlainText(stdout, exitCode = 0) {
  return {
    text: typeof stdout === 'string' ? stdout.trim() : '',
    usage: null,
    isError: exitCode !== 0,
  }
}

/**
 * Read `opencode run --format json`: one JSON event per line.
 *
 * Only `text` parts are the answer; tool events and step markers are skipped.
 * Token counts live on `step_finish`, one event per step, so they are summed —
 * the CLI never reports a run total itself.
 */
export function parseOpencodeJson(stdout, exitCode = 0) {
  const lines = String(stdout ?? '').split(/\r?\n/u).filter(line => line.trim())
  const texts = []
  const totals = { input: 0, output: 0, cacheRead: 0, steps: 0 }
  let isError = exitCode !== 0
  let failure = ''
  for (const line of lines) {
    let event
    try {
      event = JSON.parse(line)
    } catch {
      // A stray log line is not an event; keeping it would corrupt the answer.
      continue
    }
    if (event?.type === 'text' && typeof event.part?.text === 'string') {
      texts.push(event.part.text)
      continue
    }
    if (event?.type === 'error') {
      isError = true
      if (typeof event.error?.message === 'string') failure = event.error.message
      continue
    }
    if (event?.type === 'step_finish') {
      const tokens = event.part?.tokens
      totals.steps += 1
      totals.input += count(tokens?.input)
      totals.output += count(tokens?.output)
      totals.cacheRead += count(tokens?.cache?.read)
    }
  }
  const usage = totals.input + totals.output + totals.cacheRead > 0
    ? {
        inputTokens: totals.input,
        outputTokens: totals.output,
        cacheReadTokens: totals.cacheRead,
        totalTokens: totals.input + totals.output + totals.cacheRead,
        modelCalls: totals.steps,
        models: {},
      }
    : null
  const text = texts.join('\n').trim()
  // An error event with no text would otherwise look like an empty answer.
  return { text: isError && !text ? failure : text, usage, isError }
}

/**
 * Parse a command we know nothing about: a claude-style JSON envelope is read
 * as one, anything else is the answer verbatim. Guessing an unknown JSON schema
 * would silently turn another tool's output into an empty answer.
 */
export function parseAgentOutput(stdout, exitCode = 0) {
  try {
    const payload = JSON.parse(String(stdout).trim())
    if (payload && typeof payload === 'object' && ('result' in payload || payload.type === 'result')) {
      return parseClaudeJson(stdout, exitCode)
    }
  } catch {
    // not JSON; the plain path below keeps it
  }
  return parsePlainText(stdout, exitCode)
}

/**
 * Describe a backend from a command line the user already knows how to run.
 * The whole string is the shell command; the prompt still travels on stdin, so
 * argv never carries user text.
 *
 * A CLI that only accepts a message path (`aider --message-file`) cannot read
 * stdin. Writing `{prompt_file}` in the command line switches to that shape:
 * the prompt goes to a temp file and its path is substituted. The path is
 * generated here, so no user text ever reaches the shell string.
 */
export function customAgentPreset(commandLine, name = 'custom') {
  const trimmed = typeof commandLine === 'string' ? commandLine.trim() : ''
  if (!trimmed) throw new Error('a custom agent command needs a non-empty command line')
  const promptFile = trimmed.includes(PROMPT_FILE_PLACEHOLDER)
  return {
    name,
    command: trimmed,
    args: [],
    stdin: !promptFile,
    shell: true,
    shellOnWindows: true,
    // The command line is the whole invocation; appending `-` would hand a
    // stray argument to a CLI that never asked for one.
    appendStdinArg: false,
    promptFile,
    parse: parseAgentOutput,
  }
}

/**
 * Turn repeated `KEY=VALUE` flags into an environment patch for every child.
 *
 * A duplicate key is rejected instead of letting the last one win: a stale
 * token quietly shadowing the one just typed is hard to notice from the output.
 *
 * @param {string[]} assignments - values exactly as the user typed them.
 * @returns {Record<string, string>} names to add or replace in the child env.
 */
export function parseEnvAssignments(assignments = []) {
  const list = Array.isArray(assignments) ? assignments : [assignments]
  const patch = {}
  for (const entry of list) {
    const text = typeof entry === 'string' ? entry.trim() : ''
    if (!text) continue
    const index = text.indexOf('=')
    if (index <= 0) throw new Error(`expected KEY=VALUE, got "${text}"`)
    const name = text.slice(0, index).trim()
    const value = text.slice(index + 1)
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
      throw new Error(`"${name}" is not a valid environment variable name`)
    }
    if (Object.hasOwn(patch, name)) throw new Error(`${name} was given more than once`)
    patch[name] = value
  }
  return patch
}

/** Map a claude `usage` block onto the orchestrator's token record. */
export function usageOf(payload, model = null) {  const usage = payload?.usage
  if (!usage || typeof usage !== 'object') return null
  const reported = [
    usage.input_tokens ?? usage.inputTokens,
    usage.output_tokens ?? usage.outputTokens,
    usage.cache_read_input_tokens ?? usage.cacheReadTokens,
  ].filter(value => Number.isFinite(Number(value)))
  // An empty block is not a measurement; claiming zero tokens would look like
  // a real reading and silently understate the run.
  if (reported.length === 0) return null
  const inputTokens = count(usage.input_tokens ?? usage.inputTokens)
  const outputTokens = count(usage.output_tokens ?? usage.outputTokens)
  const cacheReadTokens = count(usage.cache_read_input_tokens ?? usage.cacheReadTokens)
  const totalTokens = inputTokens + outputTokens + cacheReadTokens
  const models = model
    ? { [model]: { inputTokens, outputTokens, cacheReadTokens, calls: 1 } }
    : {}
  return { inputTokens, outputTokens, cacheReadTokens, totalTokens, modelCalls: 1, models }
}

function count(value) {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? number : 0
}

/** Pick a backend from an explicit name or the first command found on PATH. */
export function resolveAgentPreset(name = null, env = process.env) {
  if (name) {
    const preset = AGENT_PRESETS[name]
    if (!preset) {
      throw new Error(`unknown agent backend "${name}"; available: ${Object.keys(AGENT_PRESETS).join(', ')}`)
    }
    return withBundledCommand(preset, env)
  }
  const fromEnv = typeof env.TEAMLEAD_AGENT === 'string' ? env.TEAMLEAD_AGENT.trim() : ''
  if (fromEnv) return resolveAgentPreset(fromEnv, env)
  // An arbitrary agent CLI the user already has logged in. The command line is
  // run through a shell, so pipes and flags are written the way they would be
  // typed in a terminal.
  const custom = typeof env.TEAMLEAD_AGENT_COMMAND === 'string' ? env.TEAMLEAD_AGENT_COMMAND.trim() : ''
  if (custom) return customAgentPreset(custom)
  return withBundledCommand(AGENT_PRESETS.claude, env)
}

/**
 * Build one spawner shared by every child in a run.
 *
 * @param {object} options
 * @param {object} [options.preset] - backend descriptor; defaults to claude.
 * @param {string} [options.commandLine] - arbitrary command that reads the
 *   prompt on stdin; takes precedence when no preset is given.
 * @param {string} [options.model] - model name recorded with usage, not passed to the CLI.
 * @param {number} [options.timeoutMs] - hard kill for one child.
 * @param {(message: string) => void} [options.log]
 */
export function createAgentCli(options = {}) {
  const preset = options.preset
    ?? (options.commandLine
      ? customAgentPreset(options.commandLine)
      : resolveAgentPreset(options.backend ?? null, options.env ?? process.env))
  const model = typeof options.model === 'string' && options.model.trim() ? options.model.trim() : preset.name
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
    ? options.timeoutMs
    : DEFAULT_TIMEOUT_MS
  const log = options.log ?? (() => {})
  const env = { ...process.env, ...(options.env ?? {}) }
  /** childId -> usage, read by the orchestrator after a child finishes. */
  const usage = new Map()

  return {
    preset,
    /** Usage record for one child, or null when the CLI reported none. */
    async readUsage(childId) {
      return usage.get(childId) ?? null
    },
    /**
     * Start one child. The orchestrator awaits this call and then awaits the
     * returned `result`, which settles exactly once and never rejects: it
     * compares `stopReason` instead of catching.
     */
    async spawnChild(spec = {}) {
      const prompt = typeof spec.prompt === 'string' ? spec.prompt : ''
      const childId = `${spec.subtaskId ?? spec.label ?? 'child'}-${randomUUID().slice(0, 8)}`
      const cwd = spec.cwd ?? options.cwd ?? process.cwd()
      // A backend that prints a transcript writes the final message to a file;
      // options must precede the trailing `-` that means "read the prompt from
      // stdin".
      const finalFile = preset.finalMessageFile
        ? path.join(os.tmpdir(), `teamlead-${randomUUID()}.txt`)
        : null
      const promptFile = preset.promptFile
        ? path.join(os.tmpdir(), `teamlead-prompt-${randomUUID()}.txt`)
        : null
      const args = [...preset.args]
      if (finalFile) args.push('-o', finalFile)
      if (promptFile) await fsp.writeFile(promptFile, prompt, 'utf8')
      else if (!preset.stdin) args.push(prompt)
      else if (preset.appendStdinArg !== false) args.push('-')
      const useShell = preset.shell === true
        || (process.platform === 'win32' && preset.shellOnWindows === true)
      const command = promptFile
        ? preset.command.split(PROMPT_FILE_PLACEHOLDER).join(quoteShellPath(promptFile))
        : preset.command
      // A bundled CLI lives under a directory with spaces; only a preset needs
      // the quotes, because a custom command line is already written by hand.
      // The prompt is still on stdin rather than in this string.
      const launcher = useShell && preset.shell !== true && /\s/u.test(command)
        ? `"${command}"`
        : command
      const cleanupTempFiles = () => Promise.all([finalFile, promptFile]
        .filter(file => file)
        .map(file => fsp.rm(file, { force: true, maxRetries: 3 }).catch(() => {})))
      let child
      try {
        // On Windows an npm global shim is a `.cmd`, which Node cannot spawn
        // directly. A shell with one pre-joined command keeps the deprecation
        // warning away, and the prompt still travels on stdin rather than argv.
        const executable = useShell ? `${launcher} ${args.join(' ')}` : launcher
        child = spawn(useShell ? executable : launcher, useShell ? [] : args, {
          cwd,
          env,
          shell: useShell,
          windowsHide: true,
          stdio: [preset.stdin ? 'pipe' : 'ignore', 'pipe', 'pipe'],
        })
      } catch (error) {
        usage.delete(childId)
        return {
          childId,
          result: Promise.resolve(failed(`cannot start ${preset.command}: ${error?.message ?? error}`)),
          dispose: async () => {},
        }
      }
      const startedAt = Date.now()
      let settled = false
      let stopping = null
      let out = ''
      let err = ''
      const chunks = []

      if (preset.stdin && child.stdin) {
        child.stdin.on('error', () => {})
        child.stdin.end(prompt)
      }
      child.stdout?.on('data', chunk => {
        const text = chunk.toString('utf8')
        if (out.length < MAX_OUTPUT_BYTES) chunks.push(text)
        out += text
      })
      child.stderr?.on('data', chunk => {
        if (err.length < MAX_OUTPUT_BYTES) err += chunk.toString('utf8')
      })

      const onAbort = () => {
        stopping = 'cancelled'
        killTree(child)
      }
      if (spec.signal) {
        if (spec.signal.aborted) onAbort()
        else spec.signal.addEventListener('abort', onAbort, { once: true })
      }
      const timer = setTimeout(() => {
        if (settled) return
        stopping = 'timeout'
        killTree(child)
      }, timeoutMs)

      const result = new Promise(resolve => {
        const finish = async (code, signal) => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          spec.signal?.removeEventListener?.('abort', onAbort)
          // The transcript is not the answer for a backend that writes the
          // final message to a file; read that file before deciding anything.
          let finalText = null
          if (finalFile) {
            try {
              finalText = (await fsp.readFile(finalFile, 'utf8')).trim()
            } catch {
              finalText = null
            }
          }
          await cleanupTempFiles()
          const stdout = out || chunks.join('')
          if (stopping === 'cancelled') {
            resolve(failed('the child was cancelled', 'cancelled'))
            return
          }
          if (stopping === 'timeout') {
            resolve(failed(`the child did not finish within ${Math.round(timeoutMs / 1000)}s`, 'failed'))
            return
          }
          let parsed
          try {
            parsed = preset.parse(stdout, code ?? 0)
          } catch (error) {
            resolve(failed(`cannot read the child output: ${error?.message ?? error}`))
            return
          }
          if (finalText) parsed = { ...parsed, text: finalText }
          if (parsed.usage) usage.set(childId, parsed.usage)
          else usage.delete(childId)
          const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1)
          if (parsed.isError || code !== 0) {
            const detail = parsed.text || tail(err) || `exit code ${code ?? signal ?? 'unknown'}`
            log(`child ${spec.label ?? childId} failed after ${elapsed}s: ${tail(detail)}`)
            resolve(failed(detail))
            return
          }
          if (!parsed.text) {
            resolve(failed('the child produced no text'))
            return
          }
          resolve({
            output: [{ type: 'text', text: parsed.text }],
            stopReason: 'completed',
            diagnostic: null,
          })
        }
        child.on('error', error => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          cleanupTempFiles()
          spec.signal?.removeEventListener?.('abort', onAbort)
          resolve(failed(`cannot run ${preset.command}: ${error?.message ?? error}`))
        })
        child.on('close', finish)
      })

      return {
        childId,
        result,
        dispose: async () => {
          if (!settled) killTree(child)
          await cleanupTempFiles()
        },
      }
    },
  }
}

function failed(diagnostic, stopReason = 'failed') {
  return { output: [], stopReason, diagnostic }
}

/** Quote a path we generated ourselves for the shell the command runs through. */
function quoteShellPath(file) {
  if (process.platform === 'win32') return `"${file}"`
  return `'${file.split("'").join("'\\''")}'`
}

function tail(text, limit = 400) {
  const value = typeof text === 'string' ? text.trim() : ''
  return value.length <= limit ? value : `…${value.slice(-limit)}`
}

/** Kill the CLI and anything it started; a shell wrapper would survive a plain kill. */
function killTree(child) {
  if (!child || child.killed) return
  if (process.platform === 'win32' && child.pid) {
    try {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      })
    } catch {
      // The process may already be gone; nothing to report.
    }
    return
  }
  try {
    child.kill('SIGTERM')
  } catch {
    // Same as above.
  }
}
