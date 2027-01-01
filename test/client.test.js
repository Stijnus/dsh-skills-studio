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

test('client diffLines marks additions, removals, and unchanged lines', async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  const diffLines = new Function('return (' + extractFunction(source, 'diffLines') + ')')()
  const same = diffLines('a\nb\n', 'a\nb\n')
  assert.equal(same.identical, true)
  assert.equal(same.added, 0)
  assert.equal(same.removed, 0)
  const changed = diffLines('a\nold\nc\n', 'a\nnew\nc\n')
  assert.equal(changed.identical, false)
  assert.equal(changed.added, 1)
  assert.equal(changed.removed, 1)
  const kinds = changed.lines.map(line => line.kind).join(',')
  assert.equal(kinds, 'same,del,add,same')
  assert.equal(changed.lines[1].text, 'old')
  assert.equal(changed.lines[2].text, 'new')
  const fallback = diffLines(Array.from({ length: 1600 }, (_, i) => 'a' + i).join('\n'), Array.from({ length: 1600 }, (_, i) => 'b' + i).join('\n'))
  assert.equal(fallback.truncated, true)
})

test('client resolution maps winners, shadowed copies, and unknown served coverage', async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  const helpers = new Function('hasOwn', 'isArray', 'arr', 'str', [
    extractFunction(source, 'resolutionMaps'),
    extractFunction(source, 'skillResolutionFlags'),
    extractFunction(source, 'skillMatchesFilter'),
    'return { resolutionMaps, skillResolutionFlags, skillMatchesFilter }',
  ].join('\n'))(
    (obj, key) => Object.prototype.hasOwnProperty.call(obj, key),
    value => Array.isArray(value),
    value => Array.isArray(value) ? value : [],
    value => typeof value === 'string' ? value : '',
  )
  const unknown = helpers.resolutionMaps({ duplicates: [], aliasGroups: [], servedIds: null })
  assert.equal(unknown.served, null)
  assert.deepEqual(helpers.skillResolutionFlags({ id: 'a' }, unknown), { shadowed: false, winner: false, aliased: false, served: null })
  const known = helpers.resolutionMaps({
    servedIds: ['x:one'],
    duplicates: [{ name: 'one', winnerId: 'x:one', winner: { id: 'x:one' }, entries: [{ id: 'x:one' }, { id: 'y:one' }] }],
    aliasGroups: [{ rootId: 'x', entryName: 'one', entries: [{ id: 'x:one' }, { id: 'x:one.md' }] }],
  })
  assert.deepEqual(helpers.skillResolutionFlags({ id: 'y:one' }, known), { shadowed: true, winner: false, aliased: false, served: false })
  assert.deepEqual(helpers.skillResolutionFlags({ id: 'x:one' }, known), { shadowed: false, winner: true, aliased: true, served: true })
  assert.equal(helpers.skillMatchesFilter({ id: 'y:one', valid: true }, 'shadowed', known), true)
  assert.equal(helpers.skillMatchesFilter({ id: 'x:one', valid: true }, 'served', known), true)
  assert.equal(helpers.skillMatchesFilter({ id: 'y:one', valid: true }, 'served', known), false)
  assert.equal(helpers.skillMatchesFilter({ id: 'y:one', valid: false }, 'invalid', known), true)
  assert.equal(helpers.skillMatchesFilter({ id: 'y:one', writable: true }, 'writable', known), true)
})

test('client search includes whenToUse and root labels; sort copies the list', async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  const helpers = new Function('arr', 'str', [
    extractFunction(source, 'skillMatchesQuery'),
    extractFunction(source, 'sortSkillList'),
    'return { skillMatchesQuery, sortSkillList }',
  ].join('\n'))(
    value => Array.isArray(value) ? value : [],
    value => typeof value === 'string' ? value : '',
  )
  const skill = { name: 'alpha', description: 'desc', whenToUse: 'when shipping releases', rootId: 'user-agents', relPath: 'alpha/SKILL.md', updatedAt: '2027-01-01T00:00:00.000Z' }
  assert.equal(helpers.skillMatchesQuery(skill, 'shipping', { 'user-agents': 'User (.agents)' }), true)
  assert.equal(helpers.skillMatchesQuery(skill, 'User (.agents)', { 'user-agents': 'User (.agents)' }), true)
  assert.equal(helpers.skillMatchesQuery(skill, 'missing', {}), false)
  const list = [
    { name: 'beta', updatedAt: '2027-01-02T00:00:00.000Z' },
    { name: 'alpha', updatedAt: '2027-01-03T00:00:00.000Z' },
  ]
  const byName = helpers.sortSkillList(list, 'name')
  assert.equal(byName[0].name, 'alpha')
  assert.equal(list[0].name, 'beta', 'the input list is not mutated')
  const byDate = helpers.sortSkillList(list, 'updated')
  assert.equal(byDate[0].name, 'alpha')
  assert.equal(byDate[1].name, 'beta')
})

test('client availableCount skips invalid library rows and formatSize is readable', async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  const availableCount = new Function('arr', 'hasOwn', 'str', 'return (' + extractFunction(source, 'availableCount') + ')')(
    value => Array.isArray(value) ? value : [],
    (obj, key) => Object.prototype.hasOwnProperty.call(obj, key),
    value => typeof value === 'string' ? value : '',
  )
  const count = availableCount({
    skills: [],
    libraries: [{ skills: [{ status: 'available' }, { status: 'invalid' }, { status: 'update' }] }],
    catalog: { entries: [] },
  })
  assert.equal(count, 2)
  const formatSize = new Function('return (' + extractFunction(source, 'formatSize') + ')')()
  assert.equal(formatSize(512), '512 B')
  assert.equal(formatSize(2048), '2.0 KB')
  assert.equal(formatSize(1024 * 1024 * 3), '3.0 MB')
  const libraryItemMatchesFilter = new Function('str', 'return (' + extractFunction(source, 'libraryItemMatchesFilter') + ')')(
    value => typeof value === 'string' ? value : '',
  )
  assert.equal(libraryItemMatchesFilter({ status: 'update' }, 'updates'), true)
  assert.equal(libraryItemMatchesFilter({ status: 'invalid' }, 'updates'), false)
  assert.equal(libraryItemMatchesFilter({ status: 'conflict' }, 'installable'), true)
  assert.equal(libraryItemMatchesFilter({ status: 'installed' }, 'installable'), false)
})

test('client wires the new host routes for viewer, resources, trash, diff, and batch install', async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  for (const route of ['/api/library/skill', '/api/resource-save', '/api/resource-delete', '/api/restore', '/api/install-batch']) {
    assert.ok(source.includes(route), 'client.js should reference ' + route)
  }
  assert.ok(source.includes("'data-dsm': 'skill-viewer'"), 'viewer is rendered')
  assert.ok(source.includes("'data-dsm': 'resources-panel'"), 'resources panel is rendered')
  assert.ok(source.includes("'data-dsm': 'trash-card'"), 'trash card is rendered')
  assert.ok(source.includes("'data-dsm': 'update-diff'"), 'update diff is rendered')
})

test('client resourceChanges lists added, removed, and changed bundle files', async () => {
  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  const resourceChanges = new Function('arr', 'str', 'hasOwn', 'return (' + extractFunction(source, 'resourceChanges') + ')')(
    value => Array.isArray(value) ? value : [],
    value => typeof value === 'string' ? value : '',
    (obj, key) => Object.prototype.hasOwnProperty.call(obj, key),
  )
  const before = [
    { path: 'references/keep.md', size: 10, sha256: 'a' },
    { path: 'references/change.md', size: 10, sha256: 'b' },
    { path: 'references/gone.md', size: 10, sha256: 'c' },
  ]
  const after = [
    { path: 'references/keep.md', size: 10, sha256: 'a' },
    { path: 'references/change.md', size: 12, sha256: 'd' },
    { path: 'scripts/new.sh', size: 5, sha256: 'e' },
  ]
  assert.deepEqual(resourceChanges(before, after), [
    { path: 'references/change.md', kind: 'changed', size: 12 },
    { path: 'references/gone.md', kind: 'removed', size: 10 },
    { path: 'scripts/new.sh', kind: 'added', size: 5 },
  ])
  assert.deepEqual(resourceChanges([], []), [])
})
