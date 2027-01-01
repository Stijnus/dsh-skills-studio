/**
 * Hidden trash store under the writable root: snapshots of deleted or replaced
 * skill entries so the UI can offer restore/undo. Every path stays inside the
 * writable root; `.skills-studio` is a dot directory and remains invisible to
 * the skill scanner.
 *
 * @module dsh-skills-studio/trash
 */

import { randomBytes } from 'node:crypto'
import { copyFile, cp, lstat, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { isSafeRelPath, resolveInside } from './roots.js'

const TRASH_DIR = '.skills-studio'
const TRASH_SUBDIR = 'trash'
const TRASH_ID_RE = /^\d+-[0-9a-f]{8}$/
/** Maximum retained trash entries before the oldest are pruned. */
export const MAX_TRASH_ENTRIES = 50

/** @param {unknown} error @returns {string | undefined} */
function errorCode(error) {
  return /** @type {{ code?: string }} */ (error)?.code
}

/** @param {string} writableRoot @returns {string} */
export function trashRootFor(writableRoot) {
  return join(writableRoot, TRASH_DIR, TRASH_SUBDIR)
}

/**
 * Target paths for one manifest.
 * @param {string} rootPath
 * @param {{ relPath: string, kind: 'bundle'|'flat' }} manifest
 * @returns {{ instructionPath: string, targetPath: string }}
 */
export function trashTargetPaths(rootPath, manifest) {
  const instructionPath = resolveInside(rootPath, manifest.relPath)
  if (manifest.kind === 'bundle') {
    return { instructionPath, targetPath: dirname(instructionPath) }
  }
  return { instructionPath, targetPath: instructionPath }
}

/**
 * Check a bundle tree for symlinks/special files before copying it into trash.
 * @param {string} dir
 * @param {number} [depth]
 * @returns {Promise<void>}
 */
async function assertCopyableBundle(dir, depth = 0) {
  if (depth > 8) throw new Error('bundle is nested too deeply to archive')
  const dirents = await readdir(dir, { withFileTypes: true })
  for (const dirent of dirents) {
    const child = join(dir, dirent.name)
    const info = await lstat(child)
    if (info.isSymbolicLink()) throw new Error(`bundle contains a symlink (${dirent.name}); refusing to archive it`)
    if (info.isDirectory()) await assertCopyableBundle(child, depth + 1)
    else if (!info.isFile()) throw new Error(`bundle contains a special file (${dirent.name}); refusing to archive it`)
  }
}

/**
 * Copy/move one entry into a new trash entry. `mode: 'move'` is used by delete;
 * `mode: 'copy'` leaves the original in place for an in-place update.
 * @param {object} input
 * @param {import('./roots.js').SkillRoot} input.root writable root
 * @param {{ name: string, relPath: string, kind: 'bundle'|'flat', sha256?: string }} input.entry
 * @param {'update'|'delete'|'install-update'} input.reason
 * @param {'move'|'copy'} input.mode
 * @returns {Promise<{ id: string, entryDir: string, manifest: Record<string, unknown> }>}
 */
async function archiveEntry({ root, entry, reason, mode }) {
  const trashRoot = trashRootFor(root.path)
  await mkdir(trashRoot, { recursive: true })
  const { instructionPath, targetPath } = trashTargetPaths(root.path, entry)
  const sourcePath = entry.kind === 'bundle' ? targetPath : instructionPath
  const info = await lstat(sourcePath)
  if (entry.kind === 'bundle') {
    if (!info.isDirectory()) throw new Error('the bundle directory is missing or not a directory')
    await assertCopyableBundle(sourcePath)
  } else if (!info.isFile()) {
    throw new Error('the skill file is missing or not a regular file')
  }
  let id = `${Date.now()}-${randomBytes(4).toString('hex')}`
  let entryDir = join(trashRoot, id)
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      await mkdir(entryDir)
      break
    } catch (error) {
      if (errorCode(error) !== 'EEXIST' || attempt === 4) throw error
      id = `${Date.now()}-${randomBytes(4).toString('hex')}`
      entryDir = join(trashRoot, id)
    }
  }
  const payloadName = 'payload'
  const payloadPath = join(entryDir, payloadName)
  const manifest = {
    id,
    rootId: root.id,
    rootLabel: root.label,
    name: entry.name,
    relPath: entry.relPath,
    kind: entry.kind,
    sha256: entry.sha256 ?? '',
    reason,
    createdAt: new Date().toISOString(),
    payload: payloadName,
  }
  try {
    if (mode === 'move') {
      await rename(sourcePath, payloadPath)
    } else if (entry.kind === 'bundle') {
      await cp(sourcePath, payloadPath, { recursive: true, dereference: false, force: false, errorOnExist: true })
    } else {
      await copyFile(sourcePath, payloadPath)
    }
    await writeFile(join(entryDir, 'manifest.json'), JSON.stringify(manifest, null, 2), { mode: 0o644 })
  } catch (error) {
    await rm(entryDir, { recursive: true, force: true }).catch(() => {})
    throw error
  }
  await pruneTrash(root.path)
  return { id, entryDir, manifest }
}

/** Snapshot a live entry before an in-place update. */
export function snapshotInstalledEntry({ root, entry, reason }) {
  return archiveEntry({ root, entry, reason, mode: 'copy' })
}

/** Move a deleted entry into trash. */
export function moveInstalledEntryToTrash({ root, entry, reason }) {
  return archiveEntry({ root, entry, reason, mode: 'move' })
}

/**
 * Remove one trash entry. No-op when it is already gone.
 * @param {string} rootPath
 * @param {string} id
 * @returns {Promise<void>}
 */
export async function removeTrashEntry(rootPath, id) {
  if (typeof id !== 'string' || !TRASH_ID_RE.test(id)) return
  await rm(join(trashRootFor(rootPath), id), { recursive: true, force: true })
}

/**
 * List trash manifests, newest first. Missing/garbage entries are skipped.
 * @param {string} rootPath
 * @returns {Promise<Record<string, unknown>[]>}
 */
export async function listTrash(rootPath) {
  let dirents
  try {
    dirents = await readdir(trashRootFor(rootPath), { withFileTypes: true })
  } catch {
    return []
  }
  const entries = []
  for (const dirent of dirents) {
    if (!dirent.isDirectory() || !TRASH_ID_RE.test(dirent.name)) continue
    const entryDir = join(trashRootFor(rootPath), dirent.name)
    let manifest
    try {
      manifest = JSON.parse(await readFile(join(entryDir, 'manifest.json'), 'utf8'))
    } catch {
      continue
    }
    if (manifest === null || typeof manifest !== 'object' || manifest.id !== dirent.name) continue
    if (manifest.kind !== 'bundle' && manifest.kind !== 'flat') continue
    if (typeof manifest.relPath !== 'string' || !isSafeRelPath(manifest.relPath)) continue
    let payloadInfo
    try {
      payloadInfo = await lstat(join(entryDir, String(manifest.payload || 'payload')))
    } catch {
      continue
    }
    if (manifest.kind === 'bundle' && !payloadInfo.isDirectory()) continue
    if (manifest.kind === 'flat' && !payloadInfo.isFile()) continue
    entries.push(manifest)
  }
  entries.sort((left, right) => String(right.createdAt).localeCompare(String(left.createdAt)) || String(right.id).localeCompare(String(left.id)))
  return entries
}

/**
 * Read one trash entry for restore.
 * @param {string} rootPath
 * @param {string} id
 * @returns {Promise<{ entryDir: string, manifest: Record<string, any>, payloadPath: string } | undefined>}
 */
export async function readTrashEntry(rootPath, id) {
  if (typeof id !== 'string' || !TRASH_ID_RE.test(id)) return undefined
  const entryDir = join(trashRootFor(rootPath), id)
  let manifest
  try {
    manifest = JSON.parse(await readFile(join(entryDir, 'manifest.json'), 'utf8'))
  } catch {
    return undefined
  }
  if (manifest === null || typeof manifest !== 'object' || manifest.id !== id) return undefined
  if (manifest.kind !== 'bundle' && manifest.kind !== 'flat') return undefined
  if (typeof manifest.relPath !== 'string' || !isSafeRelPath(manifest.relPath)) return undefined
  const payloadPath = join(entryDir, String(manifest.payload || 'payload'))
  try {
    await lstat(payloadPath)
  } catch {
    return undefined
  }
  return { entryDir, manifest, payloadPath }
}

/**
 * Keep at most `maxEntries` trash entries; remove the oldest by timestamp/id.
 * @param {string} rootPath
 * @param {number} [maxEntries]
 * @returns {Promise<number>} removed count
 */
export async function pruneTrash(rootPath, maxEntries = MAX_TRASH_ENTRIES) {
  let dirents
  try {
    dirents = await readdir(trashRootFor(rootPath), { withFileTypes: true })
  } catch {
    return 0
  }
  const names = dirents.filter(dirent => dirent.isDirectory() && TRASH_ID_RE.test(dirent.name)).map(dirent => dirent.name)
  if (names.length <= maxEntries) return 0
  names.sort()
  let removed = 0
  for (const name of names.slice(0, names.length - maxEntries)) {
    await rm(join(trashRootFor(rootPath), name), { recursive: true, force: true }).catch(() => {})
    removed += 1
  }
  return removed
}
