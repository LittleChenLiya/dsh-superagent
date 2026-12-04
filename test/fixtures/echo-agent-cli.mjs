/**
 * Echo what the wrapper actually passed: argv and the stdin prompt.
 *
 * A custom `--agent-command` must receive its prompt on stdin and no extra
 * argument, which is easy to break by appending the preset's `-` placeholder.
 */
const chunks = []
for await (const chunk of process.stdin) chunks.push(chunk)
process.stdout.write(JSON.stringify({
  args: process.argv.slice(2),
  prompt: Buffer.concat(chunks).toString('utf8'),
  env: process.env.TEAMLEAD_TEST_ENV ?? null,
}))
