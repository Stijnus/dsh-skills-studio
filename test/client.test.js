/**
 * Client/host contract: the browser half must send exactly the mutation marker
 * the host requires. Drift here turns every save into a 403.
 */

import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { CLIENT_MARKER_HEADER, CLIENT_MARKER_VALUE } from '../src/api.js'

test('client postJson sends the host mutation marker with a JSON content type', async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  const start = source.indexOf('function postJson(')
  assert.ok(start >= 0, 'client.js exposes postJson')
  const block = source.slice(start, start + 800)
  assert.ok(
    block.includes(`'${CLIENT_MARKER_HEADER}': '${CLIENT_MARKER_VALUE}'`),
    `postJson must send "${CLIENT_MARKER_HEADER}: ${CLIENT_MARKER_VALUE}"`,
  )
  assert.ok(
    block.includes("'content-type': 'application/json'"),
    'postJson must send content-type application/json',
  )
})

/** Extract one named function's source text from the module-loader-wrapped client. */
function extractFunction(source, name) {
  const start = source.indexOf('function ' + name + '(')
  assert.ok(start >= 0, 'client.js exposes ' + name)
  let depth = 0
  let seen = false
  for (let i = start; i < source.length; i += 1) {
    if (source[i] === '{') {
      depth += 1
      seen = true
    } else if (source[i] === '}') {
      depth -= 1
      if (seen && depth === 0) return source.slice(start, i + 1)
    }
  }
  throw new Error('could not extract ' + name)
}

test('client stripFrontmatter handles BOM, CRLF, and both closing delimiters', async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  const stripFrontmatter = new Function('return (' + extractFunction(source, 'stripFrontmatter') + ')')()
  const bom = String.fromCharCode(0xfeff)
  assert.equal(stripFrontmatter('---\nname: x\n---\nbody\n'), 'body\n')
  assert.equal(stripFrontmatter(bom + '---\nname: x\n...\nbody\n'), 'body\n')
  assert.equal(stripFrontmatter('---\r\nname: x\r\n---\r\nbody\r\n'), 'body\n')
  assert.equal(stripFrontmatter('no frontmatter'), 'no frontmatter')
  assert.equal(stripFrontmatter('# body\n---\nmore'), '# body\n---\nmore')
})

test('client getCwd trusts only the main-view retained session', async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  const makeGetCwd = snapshot => new Function('ctx', 'return (' + extractFunction(source, 'getCwd') + ')')(
    { get(name) { return name === 'sessions' ? { list: { getSnapshot: () => snapshot } } : undefined } },
  )
  assert.equal(makeGetCwd({
    ids: ['a', 'b'],
    byId: {
      a: { id: 'a', cwd: '/project-a', retainedBy: {} },
      b: { id: 'b', cwd: '/project-b', retainedBy: { mainView: 1 } },
    },
  })(), '/project-b')
  assert.equal(makeGetCwd({
    ids: ['a'],
    byId: { a: { id: 'a', cwd: '/project-a', retainedBy: {} } },
  })(), null, 'an unretained row is not the current session')
  assert.equal(makeGetCwd({
    ids: ['a'],
    byId: { a: { id: 'a', retainedBy: { mainView: 1 }, projectionValues: { workingDirectory: '/project-c' } } },
  })(), '/project-c')
  assert.equal(makeGetCwd({
    ids: ['a'],
    byId: { a: { id: 'a', cwd: '/stale', retainedBy: { mainView: 1 }, projectionValues: { workingDirectory: '/fresh' } } },
  })(), '/fresh', 'the working-directory projection wins over a stale cwd')
})

test('client installForceOptions keeps overwrite + expectedSha on update retries', async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  const installForceOptions = new Function('str', 'return (' + extractFunction(source, 'installForceOptions') + ')')(
    value => typeof value === 'string' ? value : '',
  )
  assert.deepEqual(installForceOptions({ status: 'conflict' }), { force: true })
  assert.deepEqual(
    installForceOptions({ status: 'update', installed: { sha256: 'installed-sha' } }),
    { force: true, overwrite: true, expectedSha256: 'installed-sha' },
  )
})

test('client forcedConflictMessage reports only severity-error warnings', async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  const forcedConflictMessage = new Function('arr', 'str', 'return (' + extractFunction(source, 'forcedConflictMessage') + ')')(
    value => Array.isArray(value) ? value : [],
    value => typeof value === 'string' ? value : '',
  )
  assert.equal(forcedConflictMessage({ warnings: [{ severity: 'warning', message: 'soft' }] }), '')
  assert.equal(forcedConflictMessage({ warnings: [{ severity: 'error', message: 'hard' }] }), 'hard')
})

test('client hasStaleError detects stale field errors', async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  const hasStaleError = new Function('arr', 'return (' + extractFunction(source, 'hasStaleError') + ')')(
    value => Array.isArray(value) ? value : [],
  )
  assert.equal(hasStaleError([{ code: 'invalid' }]), false)
  assert.equal(hasStaleError([{ code: 'stale' }]), true)
  assert.equal(hasStaleError(undefined), false)
})
