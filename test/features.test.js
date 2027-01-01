/**
 * Feature roadmap API coverage: trash/restore, resource authoring, library
 * detail, batch installs, effective resolution, bundle metadata, and lints.
 */

import assert from 'node:assert/strict'
import { mkdir, readFile, stat, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'

import { API_PREFIX, createApi } from '../src/api.js'
import { normalizeConfig } from '../src/config.js'
import { scanLibraries, scanSkills } from '../src/scan.js'
import { listTrash, pruneTrash, trashRootFor } from '../src/trash.js'
import { validateDraft } from '../src/validate.js'
import {
  fakeConnection,
  fakeCtx,
  fakeSkills,
  tempConfig,
  tempWorkspace,
  writeBundleSkill,
  writeFlatSkill,
  writeRaw,
} from './helpers.js'

/** @param {string} base @param {object} [options] */
async function fixture(base, options = {}) {
  const config = normalizeConfig({ ...tempConfig(base), ...(options.config ?? {}) })
  const api = createApi({
    config,
    ctx: options.ctx ?? fakeCtx({ connection: fakeConnection() }),
    registryTimeoutMs: options.registryTimeoutMs ?? 120,
    registryPollMs: options.registryPollMs ?? 5,
  })
  return { config, api, writable: config.writableRoot }
}

/** @param {object} api @param {string} rootId @param {string} relPath */
async function stateOf(api) {
  return api.handle({ method: 'GET', url: `${API_PREFIX}/api/state` })
}

test('delete moves a skill to trash and restore brings it back, archiving overwritten copies', async (t) => {
  const base = await tempWorkspace(t)
  const writable = join(base, 'agents', 'skills')
  await writeBundleSkill(writable, 'trashable', { description: 'Trash fixture.', body: '# original body\n' })
  const { api } = await fixture(base)
  const initial = await stateOf(api)
  const entry = initial.payload.skills.find(skill => skill.name === 'trashable')
  assert.ok(entry)

  const deleted = await api.handle({
    method: 'POST',
    url: `${API_PREFIX}/api/delete`,
    body: { rootId: entry.rootId, relPath: entry.relPath, expectedSha256: entry.sha256 },
  })
  assert.equal(deleted.status, 200)
  assert.equal(deleted.payload.ok, true)
  const stateAfterDelete = (await stateOf(api)).payload
  assert.equal(stateAfterDelete.skills.length, 0)
  assert.equal(stateAfterDelete.trash.length, 1)
  assert.equal(stateAfterDelete.trash[0].reason, 'delete')
  assert.equal(stateAfterDelete.trash[0].name, 'trashable')
  assert.equal(stateAfterDelete.trash[0].kind, 'bundle')
  const listed = await api.handle({ method: 'GET', url: `${API_PREFIX}/api/trash` })
  assert.equal(listed.status, 200)
  assert.equal(listed.payload.entries.length, 1)

  const firstId = stateAfterDelete.trash[0].id
  const restored = await api.handle({ method: 'POST', url: `${API_PREFIX}/api/restore`, body: { id: firstId } })
  assert.equal(restored.status, 200)
  assert.equal(restored.payload.restored.name, 'trashable')
  assert.match(await readFile(join(writable, 'trashable', 'SKILL.md'), 'utf8'), /# original body/)
  const stateAfterRestore = (await stateOf(api)).payload
  assert.equal(stateAfterRestore.skills.length, 1)
  assert.equal(stateAfterRestore.trash.length, 0)

  // Delete again, put a conflicting copy in place, then restore over it.
  const again = await api.handle({
    method: 'POST',
    url: `${API_PREFIX}/api/delete`,
    body: { rootId: 'user-agents', relPath: 'trashable/SKILL.md', expectedSha256: stateAfterRestore.skills[0].sha256 },
  })
  assert.equal(again.status, 200)
  const trashAfterSecondDelete = (await stateOf(api)).payload.trash
  assert.equal(trashAfterSecondDelete.length, 1)
  const secondId = trashAfterSecondDelete[0].id
  await writeBundleSkill(writable, 'trashable', { description: 'Conflicting copy.', body: '# conflicting body\n' })
  const conflictState = (await stateOf(api)).payload
  const conflicting = conflictState.skills.find(skill => skill.name === 'trashable')
  assert.ok(conflicting)

  const refused = await api.handle({ method: 'POST', url: `${API_PREFIX}/api/restore`, body: { id: secondId } })
  assert.equal(refused.status, 409)
  assert.equal(refused.payload.error.code, 'target-exists')
  const stale = await api.handle({
    method: 'POST',
    url: `${API_PREFIX}/api/restore`,
    body: { id: secondId, overwrite: true, expectedSha256: '0'.repeat(64) },
  })
  assert.equal(stale.status, 409)
  assert.equal(stale.payload.error.code, 'stale')
  const overwritten = await api.handle({
    method: 'POST',
    url: `${API_PREFIX}/api/restore`,
    body: { id: secondId, overwrite: true, expectedSha256: conflicting.sha256 },
  })
  assert.equal(overwritten.status, 200)
  assert.match(await readFile(join(writable, 'trashable', 'SKILL.md'), 'utf8'), /# original body/)
  const finalState = (await stateOf(api)).payload
  assert.equal(finalState.trash.length, 1, 'the replaced copy is archived for undo')
  assert.equal(finalState.trash[0].reason, 'update')
  assert.equal(finalState.trash[0].sha256, conflicting.sha256)
})

test('trash pruning keeps the newest entries', async (t) => {
  const base = await tempWorkspace(t)
  const root = join(base, 'root')
  await mkdir(root, { recursive: true })
  const trashRoot = trashRootFor(root)
  await mkdir(trashRoot, { recursive: true })
  for (let index = 0; index < 4; index += 1) {
    const id = `${2000 + index}-0000000${index}`
    const dir = join(trashRoot, id)
    await mkdir(dir)
    await writeFile(join(dir, 'payload'), 'x', 'utf8')
    await writeFile(join(dir, 'manifest.json'), JSON.stringify({
      id,
      rootId: 'user-agents',
      rootLabel: 'User (.agents)',
      name: `kept-${index}`,
      relPath: `kept-${index}/SKILL.md`,
      kind: 'flat',
      sha256: '',
      reason: 'delete',
      createdAt: new Date(Date.UTC(2027, 0, index + 1)).toISOString(),
      payload: 'payload',
    }), 'utf8')
  }
  const before = await listTrash(root)
  assert.equal(before.length, 4)
  await pruneTrash(root, 2)
  const after = await listTrash(root)
  assert.equal(after.length, 2)
  assert.deepEqual(after.map(entry => entry.name), ['kept-3', 'kept-2'])
})

test('save update snapshots the previous instruction version for restore', async (t) => {
  const base = await tempWorkspace(t)
  const writable = join(base, 'agents', 'skills')
  await writeBundleSkill(writable, 'editable', { description: 'Version one.', body: '# first version\n' })
  const { api } = await fixture(base)
  const before = (await stateOf(api)).payload
  const entry = before.skills.find(skill => skill.name === 'editable')
  const saved = await api.handle({
    method: 'POST',
    url: `${API_PREFIX}/api/save`,
    body: {
      action: 'update',
      rootId: 'user-agents',
      relPath: entry.relPath,
      name: 'editable',
      description: 'Version two.',
      body: '# second version\n',
      expectedSha256: entry.sha256,
    },
  })
  assert.equal(saved.status, 200)
  const afterSave = (await stateOf(api)).payload
  assert.equal(afterSave.trash.length, 1)
  assert.equal(afterSave.trash[0].reason, 'update')
  assert.equal(afterSave.trash[0].sha256, entry.sha256)
  assert.match(await readFile(join(writable, 'editable', 'SKILL.md'), 'utf8'), /# second version/)

  const current = afterSave.skills.find(skill => skill.name === 'editable')
  const restored = await api.handle({
    method: 'POST',
    url: `${API_PREFIX}/api/restore`,
    body: { id: afterSave.trash[0].id, overwrite: true, expectedSha256: current.sha256 },
  })
  assert.equal(restored.status, 200)
  assert.match(await readFile(join(writable, 'editable', 'SKILL.md'), 'utf8'), /# first version/)
  const afterRestore = (await stateOf(api)).payload
  assert.equal(afterRestore.trash.length, 1, 'the replaced newer version is kept')
  assert.equal(afterRestore.trash[0].sha256, current.sha256)
})

test('bundle resource endpoints read, create, save with sha checks, and delete', async (t) => {
  const base = await tempWorkspace(t)
  const { api, writable } = await fixture(base)
  const created = await api.handle({
    method: 'POST',
    url: `${API_PREFIX}/api/save`,
    body: {
      action: 'create',
      rootId: 'user-agents',
      name: 'resource-host',
      description: 'Hosts bundle resources.',
      body: 'See references/guide.md.',
      kind: 'bundle',
    },
  })
  assert.equal(created.status, 200)
  const relPath = 'resource-host/SKILL.md'
  const query = `rootId=user-agents&relPath=${encodeURIComponent(relPath)}`

  const writeFirst = await api.handle({
    method: 'POST',
    url: `${API_PREFIX}/api/resource-save`,
    body: { rootId: 'user-agents', relPath, file: 'references/guide.md', content: '# Guide\n' },
  })
  assert.equal(writeFirst.status, 200)
  assert.equal(writeFirst.payload.resource.created, true)
  assert.equal(await readFile(join(writable, 'resource-host', 'references', 'guide.md'), 'utf8'), '# Guide\n')
  const firstSha = writeFirst.payload.resource.sha256
  assert.match(firstSha, /^[0-9a-f]{64}$/)

  const read = await api.handle({ method: 'GET', url: `${API_PREFIX}/api/resource?${query}&file=${encodeURIComponent('references/guide.md')}` })
  assert.equal(read.status, 200)
  assert.equal(read.payload.resource.content, '# Guide\n')
  assert.equal(read.payload.resource.sha256, firstSha)

  const writeSecond = await api.handle({
    method: 'POST',
    url: `${API_PREFIX}/api/resource-save`,
    body: { rootId: 'user-agents', relPath, file: 'references/guide.md', content: '# Guide v2\n', expectedSha256: firstSha },
  })
  assert.equal(writeSecond.status, 200)
  assert.equal(writeSecond.payload.resource.created, false)
  assert.notEqual(writeSecond.payload.resource.sha256, firstSha)
  const secondSha = writeSecond.payload.resource.sha256

  const staleSave = await api.handle({
    method: 'POST',
    url: `${API_PREFIX}/api/resource-save`,
    body: { rootId: 'user-agents', relPath, file: 'references/guide.md', content: 'stale', expectedSha256: firstSha },
  })
  assert.equal(staleSave.status, 409)
  assert.equal(staleSave.payload.error.code, 'stale')

  const staleDelete = await api.handle({
    method: 'POST',
    url: `${API_PREFIX}/api/resource-delete`,
    body: { rootId: 'user-agents', relPath, file: 'references/guide.md', expectedSha256: firstSha },
  })
  assert.equal(staleDelete.status, 409)
  assert.equal(staleDelete.payload.error.code, 'stale')
  const removed = await api.handle({
    method: 'POST',
    url: `${API_PREFIX}/api/resource-delete`,
    body: { rootId: 'user-agents', relPath, file: 'references/guide.md', expectedSha256: secondSha },
  })
  assert.equal(removed.status, 200)
  await assert.rejects(() => stat(join(writable, 'resource-host', 'references', 'guide.md')), error => error.code === 'ENOENT')
  const missing = await api.handle({ method: 'GET', url: `${API_PREFIX}/api/resource?${query}&file=${encodeURIComponent('references/guide.md')}` })
  assert.equal(missing.status, 404)
})

test('bundle resource endpoints refuse SKILL.md, unsafe paths, binaries, and read-only roots', async (t) => {
  const base = await tempWorkspace(t)
  const writable = join(base, 'agents', 'skills')
  await writeBundleSkill(writable, 'guarded', { description: 'Resource guard.', body: 'Text.' })
  await mkdir(join(writable, 'guarded', 'assets'), { recursive: true })
  await writeFile(join(writable, 'guarded', 'assets', 'blob.bin'), Buffer.from([0, 1, 2, 3]))
  const { api } = await fixture(base)
  const relPath = 'guarded/SKILL.md'

  const editInstruction = await api.handle({
    method: 'POST',
    url: `${API_PREFIX}/api/resource-save`,
    body: { rootId: 'user-agents', relPath, file: 'SKILL.md', content: 'nope' },
  })
  assert.equal(editInstruction.status, 400)
  assert.equal(editInstruction.payload.error.code, 'invalid-path')
  const traversal = await api.handle({
    method: 'POST',
    url: `${API_PREFIX}/api/resource-save`,
    body: { rootId: 'user-agents', relPath, file: '../escape.md', content: 'nope' },
  })
  assert.equal(traversal.status, 400)
  assert.equal(traversal.payload.error.code, 'invalid-path')
  const binary = await api.handle({
    method: 'GET',
    url: `${API_PREFIX}/api/resource?rootId=user-agents&relPath=${encodeURIComponent(relPath)}&file=${encodeURIComponent('assets/blob.bin')}`,
  })
  assert.equal(binary.status, 422)
  assert.equal(binary.payload.error.code, 'not-text')

  // The write cap applies to resources too.
  const cappedBase = await tempWorkspace(t)
  await writeBundleSkill(join(cappedBase, 'agents', 'skills'), 'capped', { description: 'Capped.', body: 'Small.' })
  await mkdir(join(cappedBase, 'agents', 'skills', 'capped', 'assets'), { recursive: true })
  await writeFile(join(cappedBase, 'agents', 'skills', 'capped', 'assets', 'big.txt'), 'x'.repeat(4000), 'utf8')
  const capped = await fixture(cappedBase, { config: { maxSkillBytes: 2048 } })
  const tooLarge = await capped.api.handle({
    method: 'GET',
    url: `${API_PREFIX}/api/resource?rootId=user-agents&relPath=${encodeURIComponent('capped/SKILL.md')}&file=${encodeURIComponent('assets/big.txt')}`,
  })
  assert.equal(tooLarge.status, 413)
  assert.equal(tooLarge.payload.error.code, 'resource-too-large')

  // A read-only root refuses resource writes.
  const readOnlyBase = await tempWorkspace(t)
  await writeBundleSkill(join(readOnlyBase, 'agents', 'skills'), 'readonly-host', { description: 'Read only.', body: 'Text.' })
  const readOnly = await fixture(readOnlyBase, { config: { writableRoot: join(readOnlyBase, 'managed') } })
  const refused = await readOnly.api.handle({
    method: 'POST',
    url: `${API_PREFIX}/api/resource-save`,
    body: { rootId: 'user-agents', relPath: 'readonly-host/SKILL.md', file: 'references/new.md', content: 'nope' },
  })
  assert.equal(refused.status, 422)
  assert.equal(refused.payload.error.code, 'root-not-writable')
})

test('library detail serves valid entries and reports invalid ones; state lists invalid rows', async (t) => {
  const base = await tempWorkspace(t)
  const libraryPath = join(base, 'pack')
  await writeBundleSkill(libraryPath, 'pack-skill', { description: 'Pack skill.', body: 'Use references/doc.md.' })
  await mkdir(join(libraryPath, 'pack-skill', 'references'), { recursive: true })
  await writeFile(join(libraryPath, 'pack-skill', 'references', 'doc.md'), '# Doc\n', 'utf8')
  await mkdir(join(libraryPath, 'bad-skill'), { recursive: true })
  await writeRaw(join(libraryPath, 'bad-skill', 'SKILL.md'), '---\nname: Bad Name\ndescription:\n---\nBody\n')
  const { api } = await fixture(base, {
    config: { libraries: [{ id: 'pack', label: 'Pack', path: libraryPath }] },
  })
  const state = (await stateOf(api)).payload
  const skills = state.libraries[0].skills
  const bad = skills.find(skill => skill.relPath === 'bad-skill/SKILL.md')
  assert.ok(bad)
  assert.equal(bad.status, 'invalid')
  assert.equal(bad.valid, false)
  assert.ok(Array.isArray(bad.errors) && bad.errors.length > 0)

  const detail = await api.handle({
    method: 'GET',
    url: `${API_PREFIX}/api/library/skill?libraryId=pack&relPath=${encodeURIComponent('pack-skill/SKILL.md')}`,
  })
  assert.equal(detail.status, 200)
  assert.match(detail.payload.entry.content, /Pack skill\./)
  assert.match(detail.payload.entry.resourcesDigest, /^[0-9a-f]{64}$/)
  assert.deepEqual(detail.payload.entry.bundle.files.map(file => file.path), ['references/doc.md'])
  assert.equal(typeof detail.payload.entry.bundle.bytes, 'number')

  const invalidDetail = await api.handle({
    method: 'GET',
    url: `${API_PREFIX}/api/library/skill?libraryId=pack&relPath=${encodeURIComponent('bad-skill/SKILL.md')}`,
  })
  assert.equal(invalidDetail.status, 422)
  assert.equal(invalidDetail.payload.error.code, 'invalid-library-skill')
  assert.ok(invalidDetail.payload.errors.length > 0)
  const unknownLibrary = await api.handle({
    method: 'GET',
    url: `${API_PREFIX}/api/library/skill?libraryId=nope&relPath=${encodeURIComponent('pack-skill/SKILL.md')}`,
  })
  assert.equal(unknownLibrary.status, 404)
  assert.equal(unknownLibrary.payload.error.code, 'library-not-found')
  const unknownEntry = await api.handle({
    method: 'GET',
    url: `${API_PREFIX}/api/library/skill?libraryId=pack&relPath=${encodeURIComponent('missing/SKILL.md')}`,
  })
  assert.equal(unknownEntry.status, 404)
})

test('install-batch reports per-item outcomes and honors per-item force and overwrite', async (t) => {
  const base = await tempWorkspace(t)
  const libraryPath = join(base, 'pack')
  const writable = join(base, 'agents', 'skills')
  const readonlyPath = join(base, 'readonly')
  await writeBundleSkill(libraryPath, 'fresh-a', { description: 'Fresh A.' })
  await mkdir(join(libraryPath, 'bad-one'), { recursive: true })
  await writeRaw(join(libraryPath, 'bad-one', 'SKILL.md'), '---\nname: Bad Name\ndescription:\n---\n')
  await writeBundleSkill(libraryPath, 'taken', { description: 'Conflicts with readonly.' })
  await writeBundleSkill(readonlyPath, 'taken', { description: 'Readonly holder.' })
  await writeBundleSkill(libraryPath, 'lib-up', { description: 'New library copy.', body: '# new library body\n' })
  await writeBundleSkill(writable, 'lib-up', { description: 'Old installed copy.', body: '# old installed body\n' })
  const { api } = await fixture(base, {
    config: {
      writableRoot: writable,
      customSkillDirs: [readonlyPath],
      libraries: [{ id: 'pack', label: 'Pack', path: libraryPath }],
    },
  })
  const before = (await stateOf(api)).payload
  const libSkills = before.libraries[0].skills
  assert.equal(libSkills.find(skill => skill.name === 'taken')?.status, 'conflict')
  const updateItem = libSkills.find(skill => skill.name === 'lib-up')
  assert.equal(updateItem?.status, 'update')
  const installedSha = updateItem.installed.sha256

  const badRequest = await api.handle({ method: 'POST', url: `${API_PREFIX}/api/install-batch`, body: { libraryId: 'pack', items: [] } })
  assert.equal(badRequest.status, 400)
  const tooMany = await api.handle({
    method: 'POST',
    url: `${API_PREFIX}/api/install-batch`,
    body: { libraryId: 'pack', items: Array.from({ length: 101 }, (_, index) => ({ relPath: `x-${index}/SKILL.md` })) },
  })
  assert.equal(tooMany.status, 400)
  const unknownLibrary = await api.handle({
    method: 'POST',
    url: `${API_PREFIX}/api/install-batch`,
    body: { libraryId: 'nope', items: [{ relPath: 'fresh-a/SKILL.md' }] },
  })
  assert.equal(unknownLibrary.status, 404)

  const batch = await api.handle({
    method: 'POST',
    url: `${API_PREFIX}/api/install-batch`,
    body: {
      libraryId: 'pack',
      items: [
        { relPath: 'fresh-a/SKILL.md' },
        { relPath: 'bad-one/SKILL.md' },
        { relPath: 'missing/SKILL.md' },
        { relPath: 'taken/SKILL.md' },
        { relPath: 'taken/SKILL.md', force: true },
        { relPath: 'lib-up/SKILL.md' },
        { relPath: 'lib-up/SKILL.md', overwrite: true, expectedSha256: installedSha },
      ],
    },
  })
  assert.equal(batch.status, 200)
  assert.equal(batch.payload.ok, true)
  assert.equal(batch.payload.library.id, 'pack')
  const results = batch.payload.results
  assert.equal(results.length, 7)
  assert.deepEqual(results.map(result => result.ok), [true, false, false, false, true, false, true])
  assert.equal(results[1].error.code, 'invalid-library-skill')
  assert.equal(results[2].error.code, 'not-found')
  assert.equal(results[3].status, 409)
  assert.equal(results[5].error.code, 'overwrite-required')
  for (const result of results) assert.equal(typeof result.relPath, 'string')
  assert.equal(results[0].warnings.length >= 0, true)

  assert.equal((await stat(join(writable, 'fresh-a', 'SKILL.md'))).isFile(), true)
  assert.equal((await stat(join(writable, 'taken', 'SKILL.md'))).isFile(), true)
  assert.match(await readFile(join(writable, 'lib-up', 'SKILL.md'), 'utf8'), /# new library body/)
  const after = (await stateOf(api)).payload
  assert.equal(after.libraries[0].skills.find(skill => skill.name === 'fresh-a')?.status, 'installed')
})

test('state resolution reports winners, shadowed copies, alias groups, and served coverage', async (t) => {
  const base = await tempWorkspace(t)
  const writable = join(base, 'agents', 'skills')
  const readonlyPath = join(base, 'readonly')
  await writeBundleSkill(writable, 'dup', { description: 'Writable duplicate.' })
  await writeBundleSkill(readonlyPath, 'dup', { description: 'Readonly duplicate.' })
  await writeBundleSkill(writable, 'alias-skill', { description: 'Alias bundle.' })
  await writeFlatSkill(writable, 'alias-skill', { description: 'Alias flat.' })
  const { api } = await fixture(base, {
    config: { customSkillDirs: [readonlyPath] },
  })
  const state = (await stateOf(api)).payload
  const duplicates = state.resolution.duplicates
  const dup = duplicates.find(entry => entry.name === 'dup')
  assert.ok(dup)
  assert.equal(dup.winnerId, 'custom-1:dup/SKILL.md')
  assert.deepEqual(dup.shadowedIds, ['user-agents:dup/SKILL.md'])
  assert.equal(dup.entries.length, 2)
  const aliases = state.resolution.aliasGroups
  const alias = aliases.find(group => group.entryName === 'alias-skill')
  assert.ok(alias)
  assert.equal(alias.entries.length, 2)
  assert.equal(state.resolution.servedIds, null, 'unknown coverage is never reported as not served')

  // With a live catalog that covers the local root, served ids are projected.
  const writableDupPath = join(writable, 'dup', 'SKILL.md')
  const service = fakeSkills({
    catalog: [{ name: 'dup', description: 'Served.', provider: 'filesystem', path: writableDupPath }],
  })
  const covered = await fixture(base, {
    config: { customSkillDirs: [readonlyPath] },
    ctx: fakeCtx({ skills: service, connection: fakeConnection() }),
  })
  const coveredState = (await stateOf(covered.api)).payload
  assert.equal(coveredState.catalog.coversLocalRoots, true)
  assert.ok(coveredState.resolution.servedIds.includes('user-agents:dup/SKILL.md'))
})

test('scan exposes bundle metadata and skips symlinks, specials, and hidden files', async (t) => {
  const base = await tempWorkspace(t)
  const writable = join(base, 'agents', 'skills')
  await writeBundleSkill(writable, 'meta-skill', { description: 'Bundle metadata.', body: 'See references/doc.md.' })
  await mkdir(join(writable, 'meta-skill', 'references'), { recursive: true })
  await writeFile(join(writable, 'meta-skill', 'references', 'doc.md'), '# Doc\n', 'utf8')
  await writeFile(join(writable, 'meta-skill', '.hidden'), 'hidden', 'utf8')
  const outside = join(base, 'outside.txt')
  await writeFile(outside, 'outside', 'utf8')
  await symlink(outside, join(writable, 'meta-skill', 'linked.txt'))
  const { skills } = await scanSkills({ config: normalizeConfig(tempConfig(base)) })
  const entry = skills.find(skill => skill.name === 'meta-skill')
  assert.ok(entry)
  assert.ok(entry.bundle)
  assert.match(entry.resourcesDigest, /^[0-9a-f]{64}$/)
  assert.deepEqual(entry.bundle.files.map(file => file.path), ['references/doc.md'])
  assert.equal(typeof entry.bundle.bytes, 'number')
  assert.equal(entry.bundle.truncated, false)
  assert.equal(entry.bundle.skipped.symlinks, 1)
  assert.equal(entry.bundle.skipped.hidden, 1)

  // scanLibraries keeps invalid rows visible with their errors.
  const libraryPath = join(base, 'pack')
  await writeBundleSkill(libraryPath, 'good-pack', { description: 'Good pack.' })
  await mkdir(join(libraryPath, 'bad-pack'), { recursive: true })
  await writeRaw(join(libraryPath, 'bad-pack', 'SKILL.md'), '---\nname: Bad Name\ndescription:\n---\n')
  const config = normalizeConfig({
    ...tempConfig(base),
    libraries: [{ id: 'pack', label: 'Pack', path: libraryPath }],
  })
  const libraries = await scanLibraries({ config, skills: [] })
  const statuses = Object.fromEntries(libraries[0].skills.map(skill => [skill.relPath, skill.status]))
  assert.equal(statuses['good-pack/SKILL.md'], 'available')
  assert.equal(statuses['bad-pack/SKILL.md'], 'invalid')
  const bad = libraries[0].skills.find(skill => skill.relPath === 'bad-pack/SKILL.md')
  assert.equal(bad.valid, false)
  assert.ok(bad.errors.length > 0)
})

test('validateDraft adds quality lint warnings for empty bodies, disabled invocation, and resource mismatches', async (t) => {
  const base = await tempWorkspace(t)
  const managed = join(base, 'managed')
  await writeBundleSkill(managed, 'linted', { description: 'Lint fixture.', body: '# linted\n' })
  await mkdir(join(managed, 'linted', 'references'), { recursive: true })
  await writeFile(join(managed, 'linted', 'references', 'doc.md'), '# Doc\n', 'utf8')
  const config = normalizeConfig({
    ...tempConfig(base),
    writableRoot: managed,
    includeUserDshRoot: false,
  })
  const { roots, skills } = await scanSkills({ config })
  const entry = skills.find(skill => skill.name === 'linted')
  const draft = await validateDraft({
    config,
    roots,
    skills,
    body: {
      action: 'update',
      rootId: entry.rootId,
      relPath: entry.relPath,
      name: 'linted',
      description: 'Lint fixture.',
      body: 'Use references/missing.md for details.',
      expectedSha256: entry.sha256,
    },
  })
  const codes = draft.warnings.map(warning => warning.code)
  assert.ok(codes.includes('missing-resource'), `missing-resource in ${codes.join(',')}`)
  assert.ok(codes.includes('unused-resources'), `unused-resources in ${codes.join(',')}`)
  const missing = draft.warnings.find(warning => warning.code === 'missing-resource')
  assert.match(missing.message, /references\/missing\.md/)

  const empty = await validateDraft({
    config,
    roots,
    skills,
    body: {
      action: 'create',
      rootId: 'managed',
      name: 'empty-lint',
      description: 'Empty body skill.',
      body: '',
      modelInvocable: false,
      userInvocable: false,
    },
  })
  const emptyCodes = empty.warnings.map(warning => warning.code)
  assert.ok(emptyCodes.includes('empty-body'))
  assert.ok(emptyCodes.includes('all-invocation-disabled'))
})
