/**
 * A stand-in for an installed agent CLI.
 *
 * Reads the prompt from stdin, answers the planner with a one-subtask plan and
 * everything else with a short report, then prints the same JSON envelope
 * `claude -p --output-format json` prints. Tests use it so the standalone
 * runtime can be exercised end to end without a model call.
 */
const chunks = []
for await (const chunk of process.stdin) chunks.push(chunk)
const prompt = Buffer.concat(chunks).toString('utf8')

if (process.env.FAKE_AGENT_HANG === '1') {
  await new Promise(resolve => setTimeout(resolve, 60_000))
}

const isPlanner = prompt.includes('规划模型')
const result = isPlanner
  ? JSON.stringify({
    ambiguities: [],
    subtasks: [{
      id: 'w1',
      title: '写一句说明',
      prompt: '只回复一行：子任务已经执行。',
      dependsOn: [],
      assumptions: [],
    }],
    needsInput: [],
  })
  : '合并结果：子任务已经执行。'

process.stdout.write(JSON.stringify({
  type: 'result',
  is_error: false,
  result,
  usage: { input_tokens: 10, cache_read_input_tokens: 2, output_tokens: 5 },
}))
