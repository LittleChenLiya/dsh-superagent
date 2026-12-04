/**
 * Read the prompt file named on argv and echo back what it held.
 *
 * `{prompt_file}` exists for CLIs that take a message path instead of stdin;
 * this fixture is how a test proves the file was written, readable, and gone
 * once the child finished.
 */
import { readFile } from 'node:fs/promises'

const [file] = process.argv.slice(2)
const text = await readFile(file, 'utf8')
process.stdout.write(JSON.stringify({ file, text }))
