import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

/**
 * Release-layout guards.
 *
 * `package.json` carries two hand-maintained lists: the `files` whitelist that
 * decides what npm ships, and the `test` script that decides what CI runs.
 * Both fail silently when they drift — a module missing from `files` ships a
 * tarball that cannot import itself, a test missing from the script is never
 * executed. These tests turn both mistakes into a red build.
 */

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(await readFile(path.join(packageRoot, 'package.json'), 'utf8'))
const toPosix = value => value.split(path.sep).join('/')

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) files.push(...await walk(full))
    else files.push(full)
  }
  return files
}

test('every lib module is listed in the files whitelist', async () => {
  const listed = new Set(pkg.files)
  const modules = (await walk(path.join(packageRoot, 'lib')))
    .map(file => toPosix(path.relative(packageRoot, file)))
  const missing = modules.filter(file => !listed.has(file))
  assert.deepEqual(missing, [],
    `these lib files are absent from package.json "files" and would be dropped from the tarball: ${missing.join(', ')}`)
})

test('the files whitelist has no entry that the package cannot find', () => {
  const vanished = pkg.files.filter(entry => !entry.includes('*') && !existsSync(path.join(packageRoot, entry)))
  assert.deepEqual(vanished, [],
    `these "files" entries do not exist on disk: ${vanished.join(', ')}`)
})

test('the bin map points at shipped files that exist', () => {
  const entries = Object.values(pkg.bin ?? {})
  assert.ok(entries.length > 0, 'the package must expose at least one bin')
  for (const entry of entries) {
    assert.ok(existsSync(path.join(packageRoot, entry)), `bin entry ${entry} is missing on disk`)
    assert.ok(pkg.files.includes(entry), `bin entry ${entry} must be listed in "files"`)
  }
})

test('npm test executes every test file in test/', async () => {
  const script = pkg.scripts?.test ?? ''
  assert.ok(script.includes('--test'), 'the test script must run the node test runner')
  const files = (await readdir(path.join(packageRoot, 'test'))).filter(name => name.endsWith('.test.mjs'))
  assert.ok(files.length > 0, 'test/ must contain test files')
  if (script.includes('*')) {
    assert.match(script, /(?:^|\s)['"]?test\/\*\.test\.mjs/u,
      'the test script must glob test/*.test.mjs so newly added tests run without editing the script')
    return
  }
  const missing = files.filter(name => !script.includes(`test/${name}`))
  assert.deepEqual(missing, [],
    `these test files exist but the explicit npm test list never runs them: ${missing.join(', ')}`)
})
