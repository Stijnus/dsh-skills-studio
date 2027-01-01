/**
 * Mutations: atomic create/update/delete/install with path and symlink
 * containment.
 *
 * Every write funnels through here. The contract is: only the configured
 * writable root, never through a symlink, never outside the root lexically or
 * physically. File writes land via a same-directory temp file + rename so a
 * crash leaves either the old or the new file. Replacing a bundle stages the
 * complete new directory and swaps it in with two renames (old -> hidden
 * backup, temp -> target); a crash between those renames can leave the
 * canonical path missing until the hidden backup is restored, and a concurrent
 * reader can observe that window. All functions throw a `MutationError` with a
 * stable `code` that the HTTP layer maps to a status.
 *
 * @module dsh-skills-studio/mutate
 */

import { randomBytes } from 'node:crypto'
import { chmod, link, lstat, mkdir, readFile, readdir, rename, rm, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'

import { serializeSkillFile } from './frontmatter.js'
import { recoverInterruptedSwaps } from './recovery.js'
import { isSafeRelPath, resolveInside } from './roots.js'
import { hashInstructionFile, sha256 } from './scan.js'
import {
  moveInstalledEntryToTrash,
  readTrashEntry,
  removeTrashEntry,
  snapshotInstalledEntry,
  trashTargetPaths,
} from './trash.js'

/** Raised when a mutation is refused or fails. `code` is a stable API error code. */
export class MutationError extends Error {
  /**
   * @param {string} code stable API error code
   * @param {string} message human-readable diagnostic
   * @param {Record<string, unknown>} [details] optional structured context
   */
  constructor(code, message, details) {
    super(message)
    this.name = 'MutationError'
    this.code = code
    this.details = details
  }
}

/** Upper bound while copying a library bundle into the writable root. */
const MAX_BUNDLE_FILES = 512
/** Byte bound while copying a library bundle into the writable root. */
const MAX_BUNDLE_BYTES = 16 * 1024 * 1024
/** Maximum directory nesting inside a bundle (resources only). */
const MAX_BUNDLE_DEPTH = 8

/** @typedef {object} BundleSource
 * @property {'bundle'|'flat'} kind
 * @property {string} name validated kebab-case name
 * @property {Buffer} content instruction-file bytes
 * @property {string} [bundleDir] absolute source bundle directory, for `bundle` sources
 */

/**
 * Build the exact bytes written for a draft.
 * @param {object} fields validated draft fields
 * @returns {string} markdown instruction file
 */
export function buildSkillFile(fields) {
  return serializeSkillFile({
    name: fields.name,
    description: fields.description,
    whenToUse: fields.whenToUse,
    modelInvocable: fields.modelInvocable,
    userInvocable: fields.userInvocable,
    body: fields.body,
  })
}

/**
 * Whether a filesystem error means "not there".
 * @param {unknown} error
 * @returns {boolean}
 */
function isAbsent(error) {
  const code = /** @type {{ code?: string }} */ (error)?.code
  return code === 'ENOENT' || code === 'ENOTDIR'
}

/**
 * @param {unknown} error
 * @param {string} context
 * @returns {MutationError}
 */
function wrapFsError(error, context) {
  if (error instanceof MutationError) return error
  const code = /** @type {{ code?: string }} */ (error)?.code
  if (code === 'EACCES' || code === 'EPERM') {
    return new MutationError('permission-denied', `${context}: permission denied`, { cause: String(error) })
  }
  if (code === 'ENOSPC' || code === 'EROFS') {
    return new MutationError('filesystem-unavailable', `${context}: ${code}`, { cause: String(error) })
  }
  return new MutationError('internal', `${context}: ${error instanceof Error ? error.message : String(error)}`)
}

/**
 * `lstat` that returns `undefined` for absent paths and rejects symlinks.
 * @param {string} path
 * @param {string} context
 * @returns {Promise<import('node:fs').Stats | undefined>}
 */
async function lstatExisting(path, context) {
  let info
  try {
    info = await lstat(path)
  } catch (error) {
    if (isAbsent(error)) return undefined
    throw wrapFsError(error, context)
  }
  if (info.isSymbolicLink()) {
    throw new MutationError('symlink-target', `Refusing to operate through a symbolic link: ${path}`)
  }
  return info
}

/**
 * Reject symlinks anywhere between the root and `targetPath`. Used before
 * writing resources into an existing bundle, where a pre-existing symlinked
 * subdirectory could otherwise redirect the copy outside the root.
 * @param {string} rootPath
 * @param {string} targetPath absolute path inside the root
 * @returns {Promise<void>}
 */
async function assertContainedPath(rootPath, targetPath) {
  const rel = relative(rootPath, targetPath)
  if (rel === '') return
  if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new MutationError('invalid-path', 'Refusing to write outside the writable root.')
  }
  let current = rootPath
  for (const segment of rel.split(sep)) {
    current = join(current, segment)
    let info
    try {
      info = await lstat(current)
    } catch (error) {
      if (isAbsent(error)) return
      throw wrapFsError(error, 'stat destination directory')
    }
    if (info.isSymbolicLink()) {
      throw new MutationError('symlink-target', `Refusing to write through a symbolic link: ${current}`)
    }
    if (!info.isDirectory()) {
      throw new MutationError('invalid-path', `A non-directory occupies the path: ${current}`)
    }
  }
}

/**
 * Ensure the configured writable root exists as a directory.
 * @param {import('./roots.js').SkillRoot} root
 * @returns {Promise<void>}
 */
async function ensureRootDir(root) {
  if (root.writable !== true) {
    throw new MutationError('read-only', `Root "${root.label}" is not writable.`)
  }
  try {
    await mkdir(root.path, { recursive: true })
  } catch (error) {
    throw wrapFsError(error, 'create root directory')
  }
  const info = await lstatExisting(root.path, 'stat root directory')
  if (info === undefined || !info.isDirectory()) {
    throw new MutationError('invalid-path', `Writable root is not a directory: ${root.path}`)
  }
  await recoverInterruptedSwaps(root.path)
}

/**
 * Create (or verify) every component of a directory chain under the root,
 * refusing symlinks so `mkdir -p` can never be tricked into writing outside.
 * @param {string} rootPath
 * @param {string[]} segments directory segments below the root
 * @returns {Promise<void>}
 */
async function ensureDirectoryChain(rootPath, segments) {
  let current = rootPath
  for (const segment of segments) {
    current = join(current, segment)
    let info
    try {
      info = await lstat(current)
    } catch (error) {
      if (!isAbsent(error)) throw wrapFsError(error, 'stat directory')
      try {
        await mkdir(current)
      } catch (mkdirError) {
        if (/** @type {{ code?: string }} */ (mkdirError)?.code !== 'EEXIST') {
          throw wrapFsError(mkdirError, 'create directory')
        }
      }
      try {
        info = await lstat(current)
      } catch (statError) {
        throw wrapFsError(statError, 'stat directory')
      }
    }
    if (info.isSymbolicLink()) {
      throw new MutationError('symlink-target', `Refusing to write through a symbolic link: ${current}`)
    }
    if (!info.isDirectory()) {
      throw new MutationError('invalid-path', `A non-directory occupies the path: ${current}`)
    }
  }
}

/**
 * Atomically write one file: temp sibling with `wx`, `rename` over the target,
 * mode 0644, temp removed on failure.
 * @param {string} targetPath
 * @param {string|Buffer} content
 * @returns {Promise<void>}
 */
export async function atomicWriteFile(targetPath, content) {
  const tempPath = `${targetPath}.tmp-${randomBytes(6).toString('hex')}`
  try {
    await writeFile(tempPath, content, { mode: 0o644, flag: 'wx' })
    await rename(tempPath, targetPath)
    await chmod(targetPath, 0o644)
  } catch (error) {
    await unlink(tempPath).catch(() => {})
    throw wrapFsError(error, `write ${basename(targetPath)}`)
  }
}

/**
 * Create one file without ever replacing an existing target: write a temp
 * sibling with `wx`, hard-link it into place (link fails EEXIST instead of
 * clobbering), then remove the temp. The target and temp stay in one directory
 * so linking cannot cross filesystems.
 * @param {string} targetPath
 * @param {string|Buffer} content
 * @returns {Promise<void>}
 */
export async function atomicCreateFile(targetPath, content) {
  const tempPath = `${targetPath}.tmp-${randomBytes(6).toString('hex')}`
  try {
    await writeFile(tempPath, content, { mode: 0o644, flag: 'wx' })
    await chmod(tempPath, 0o644)
    try {
      await link(tempPath, targetPath)
    } catch (error) {
      if (/** @type {{ code?: string }} */ (error)?.code === 'EEXIST') {
        throw new MutationError('target-exists', 'A skill already exists at this path; edit it instead.')
      }
      throw wrapFsError(error, `create ${basename(targetPath)}`)
    }
  } catch (error) {
    throw error instanceof MutationError ? error : wrapFsError(error, `write ${basename(targetPath)}`)
  } finally {
    await unlink(tempPath).catch(() => {})
  }
}

/**
 * Split a safe relative instruction path into its directory segments and file.
 * @param {string} relPath
 * @returns {{ segments: string[], fileName: string }}
 */
function splitRelPath(relPath) {
  if (!isSafeRelPath(relPath)) {
    throw new MutationError('invalid-path', `Unsafe relative path: ${JSON.stringify(relPath)}`)
  }
  const parts = relPath.split('/')
  const fileName = /** @type {string} */ (parts.pop())
  return { segments: parts, fileName }
}

/**
 * Create a new skill file. `relPath` was computed and validated by
 * `validateDraft`; this side re-checks existence and containment.
 * @param {object} input
 * @param {import('./roots.js').SkillRoot} input.root writable root
 * @param {string} input.relPath `name/SKILL.md` or `name.md`
 * @param {string} input.markdown serialized instruction file
 * @returns {Promise<{ path: string, relPath: string }>}
 */
export async function createSkill({ root, relPath, markdown }) {
  const { segments } = splitRelPath(relPath)
  await ensureRootDir(root)
  const targetPath = resolveInside(root.path, relPath)
  if (await lstatExisting(targetPath, 'stat target') !== undefined) {
    throw new MutationError('target-exists', 'A skill already exists at this path; edit it instead.')
  }
  if (segments.length > 0) {
    const occupiedDir = await lstatExisting(resolveInside(root.path, segments.join('/')), 'stat bundle directory')
    if (occupiedDir !== undefined) {
      throw new MutationError('target-exists', 'A file or directory already occupies this skill path.')
    }
    await ensureDirectoryChain(root.path, segments)
  }
  await atomicCreateFile(targetPath, markdown)
  return { path: targetPath, relPath }
}

/**
 * Overwrite an existing skill file after verifying the optimistic sha.
 * @param {object} input
 * @param {import('./roots.js').SkillRoot} input.root writable root
 * @param {string} input.relPath path relative to the root
 * @param {string} input.markdown new serialized instruction file
 * @param {string} input.expectedSha256 sha the caller read
 * @returns {Promise<{ path: string, relPath: string }>}
 */
export async function updateSkill({ root, relPath, markdown, expectedSha256 }) {
  const { segments, fileName } = splitRelPath(relPath)
  await ensureRootDir(root)
  const targetPath = resolveInside(root.path, relPath)
  const info = await lstatExisting(targetPath, 'stat target')
  if (info === undefined) throw new MutationError('not-found', 'This skill no longer exists on disk.')
  if (!info.isFile()) throw new MutationError('not-found', 'This skill target is not a regular file.')
  if (typeof expectedSha256 !== 'string' || expectedSha256 === '') {
    throw new MutationError('stale', 'expectedSha256 is required to update a skill.')
  }
  let currentSha
  try {
    currentSha = await hashInstructionFile(targetPath)
  } catch (error) {
    if (isAbsent(error)) throw new MutationError('not-found', 'This skill no longer exists on disk.')
    throw wrapFsError(error, 'read target')
  }
  if (currentSha !== expectedSha256) {
    throw new MutationError('stale', 'The file changed on disk since it was loaded; reload the skill and try again.', {
      expected: expectedSha256,
      actual: currentSha,
    })
  }
  await ensureDirectoryChain(root.path, segments)
  const isBundle = segments.length === 1 && fileName === 'SKILL.md'
  const kind = isBundle ? 'bundle' : 'flat'
  const name = isBundle ? segments[0] : basename(relPath, '.md')
  let archived
  try {
    archived = await snapshotInstalledEntry({
      root,
      entry: { name, relPath, kind, sha256: currentSha },
      reason: 'update',
    })
  } catch (error) {
    throw wrapFsError(error, 'archive previous skill version')
  }
  try {
    await atomicWriteFile(targetPath, markdown)
  } catch (error) {
    await removeTrashEntry(root.path, archived.id).catch(() => {})
    throw error
  }
  return { path: targetPath, relPath }
}

/**
 * Refuse to recursively delete a bundle that contains symlinks (which could
 * point outside) or special files.
 * @param {string} dir
 * @param {number} [depth]
 * @returns {Promise<void>}
 */
async function assertSafeBundleTree(dir, depth = 0) {
  if (depth > MAX_BUNDLE_DEPTH) {
    throw new MutationError('invalid-path', 'Bundle directory is nested too deeply to delete safely.')
  }
  let dirents
  try {
    dirents = await readdir(dir, { withFileTypes: true })
  } catch (error) {
    throw wrapFsError(error, 'read bundle directory')
  }
  for (const dirent of dirents) {
    const child = join(dir, dirent.name)
    let info
    try {
      info = await lstat(child)
    } catch (error) {
      throw wrapFsError(error, 'stat bundle entry')
    }
    if (info.isSymbolicLink()) {
      throw new MutationError('symlink-target', `Bundle contains a symbolic link (${dirent.name}); refusing to delete it.`)
    }
    if (info.isDirectory()) {
      await assertSafeBundleTree(child, depth + 1)
    } else if (!info.isFile()) {
      throw new MutationError('invalid-path', `Bundle contains a special file (${dirent.name}); refusing to delete it.`)
    }
  }
}

/**
 * Delete one skill entry after verifying the optimistic sha. A bundle removes
 * its own directory; a flat skill removes one file.
 * @param {object} input
 * @param {import('./roots.js').SkillRoot} input.root writable root
 * @param {string} input.relPath path relative to the root
 * @param {string} input.expectedSha256 sha the caller read
 * @returns {Promise<{ relPath: string, name: string }>}
 */
export async function deleteSkill({ root, relPath, expectedSha256 }) {
  const { segments, fileName } = splitRelPath(relPath)
  await ensureRootDir(root)
  const targetPath = resolveInside(root.path, relPath)
  await assertContainedPath(root.path, dirname(targetPath))
  const info = await lstatExisting(targetPath, 'stat target')
  if (info === undefined || !info.isFile()) {
    throw new MutationError('not-found', 'This skill no longer exists on disk.')
  }
  if (typeof expectedSha256 !== 'string' || expectedSha256 === '') {
    throw new MutationError('stale', 'expectedSha256 is required to delete a skill.')
  }
  let currentSha
  try {
    currentSha = await hashInstructionFile(targetPath)
  } catch (error) {
    if (isAbsent(error)) throw new MutationError('not-found', 'This skill no longer exists on disk.')
    throw wrapFsError(error, 'read target')
  }
  if (currentSha !== expectedSha256) {
    throw new MutationError('stale', 'The file changed on disk since it was loaded; reload the skill and try again.', {
      expected: expectedSha256,
      actual: currentSha,
    })
  }
  const isBundle = segments.length === 1 && fileName === 'SKILL.md'
  if (isBundle) {
    const bundleDir = dirname(targetPath)
    if (bundleDir === root.path) {
      throw new MutationError('invalid-path', 'Refusing to delete the writable root itself.')
    }
    const bundleInfo = await lstatExisting(bundleDir, 'stat bundle directory')
    if (bundleInfo === undefined || !bundleInfo.isDirectory()) {
      throw new MutationError('invalid-path', 'Bundle directory is missing or not a directory.')
    }
    await assertSafeBundleTree(bundleDir)
    try {
      await moveInstalledEntryToTrash({
        root,
        entry: { name: segments[0], relPath, kind: 'bundle', sha256: currentSha },
        reason: 'delete',
      })
    } catch (error) {
      throw wrapFsError(error, 'archive deleted bundle')
    }
    return { relPath, name: segments[0] }
  }
  const flatName = fileName.endsWith('.md') ? basename(fileName, '.md') : basename(fileName)
  try {
    await moveInstalledEntryToTrash({
      root,
      entry: { name: flatName, relPath, kind: 'flat', sha256: currentSha },
      reason: 'delete',
    })
  } catch (error) {
    throw wrapFsError(error, 'archive deleted skill')
  }
  return { relPath, name: flatName }
}

/**
 * Resolve one bundle resource path under an existing bundle entry.
 * @param {import('./roots.js').SkillRoot} root
 * @param {string} relPath instruction relPath of a bundle
 * @param {string} file bundle-relative resource path
 * @returns {{ bundleDir: string, targetPath: string, segments: string[] }}
 */
function bundleResourceTarget(root, relPath, file) {
  const { segments, fileName } = splitRelPath(relPath)
  if (segments.length !== 1 || fileName !== 'SKILL.md') {
    throw new MutationError('invalid-path', 'Bundle resources belong to a bundle skill entry.')
  }
  if (!isSafeRelPath(file)) {
    throw new MutationError('invalid-path', 'The resource path must be a safe relative path inside the bundle.')
  }
  const parts = file.split('/')
  if (parts.some(part => part.startsWith('.'))) {
    throw new MutationError('invalid-path', 'The resource path must not contain hidden segments.')
  }
  if (parts.length === 1 && parts[0].toLowerCase() === 'skill.md') {
    throw new MutationError('invalid-path', 'SKILL.md is edited through the instruction editor, not as a resource.')
  }
  const bundleDir = resolveInside(root.path, segments[0])
  const targetPath = resolveInside(bundleDir, file)
  return { bundleDir, targetPath, segments }
}

/**
 * Confirm an existing bundle directory under the root without following symlinks.
 * @param {string} rootPath
 * @param {string} bundleDir
 * @returns {Promise<void>}
 */
async function assertExistingBundleDir(rootPath, bundleDir) {
  await assertContainedPath(rootPath, bundleDir)
  const info = await lstatExisting(bundleDir, 'stat bundle directory')
  if (info === undefined || !info.isDirectory()) {
    throw new MutationError('not-found', 'The bundle directory no longer exists.')
  }
}

/**
 * Read one text resource from a bundle. Refuses binary or too-large files.
 * @param {{ root: import('./roots.js').SkillRoot, relPath: string, file: string, maxBytes: number }} input
 * @returns {Promise<{ path: string, size: number, sha256: string, content: string }>}
 */
export async function readBundleResource({ root, relPath, file, maxBytes }) {
  const { bundleDir, targetPath } = bundleResourceTarget(root, relPath, file)
  await assertExistingBundleDir(root.path, bundleDir)
  await assertContainedPath(root.path, dirname(targetPath))
  const info = await lstatExisting(targetPath, 'stat resource')
  if (info === undefined) throw new MutationError('not-found', 'No bundle resource exists at this path.')
  if (!info.isFile()) throw new MutationError('invalid-path', 'The bundle resource is not a regular file.')
  if (info.size > maxBytes) {
    throw new MutationError('resource-too-large', `Resource is ${info.size} bytes; the limit is ${maxBytes} bytes.`)
  }
  let buffer
  try {
    buffer = await readFile(targetPath)
  } catch (error) {
    if (isAbsent(error)) throw new MutationError('not-found', 'The bundle resource no longer exists.')
    throw wrapFsError(error, 'read resource')
  }
  if (buffer.includes(0)) throw new MutationError('not-text', 'Resource is not UTF-8 text.')
  return { path: file, size: buffer.length, sha256: sha256(buffer), content: buffer.toString('utf8') }
}

/**
 * Create or overwrite one text resource in an existing bundle. Overwrites
 * require the current file's sha256; creates never clobber.
 * @param {{ root: import('./roots.js').SkillRoot, relPath: string, file: string, content: string, expectedSha256?: string, maxBytes: number }} input
 * @returns {Promise<{ path: string, size: number, sha256: string, created: boolean }>}
 */
export async function writeBundleResource({ root, relPath, file, content, expectedSha256, maxBytes }) {
  if (typeof content !== 'string') throw new MutationError('invalid-path', 'Resource content must be a string.')
  const { bundleDir, targetPath, segments } = bundleResourceTarget(root, relPath, file)
  const buffer = Buffer.from(content, 'utf8')
  if (buffer.length > maxBytes) {
    throw new MutationError('resource-too-large', `Resource is ${buffer.length} bytes; the limit is ${maxBytes} bytes.`)
  }
  await ensureRootDir(root)
  await assertExistingBundleDir(root.path, bundleDir)
  const fileParts = file.split('/')
  await ensureDirectoryChain(root.path, [...segments, ...fileParts.slice(0, -1)])
  const info = await lstatExisting(targetPath, 'stat resource')
  if (info !== undefined) {
    if (!info.isFile()) throw new MutationError('invalid-path', 'A non-file occupies this resource path.')
    if (typeof expectedSha256 !== 'string' || expectedSha256 === '') {
      throw new MutationError('stale', 'expectedSha256 is required to replace an existing resource.')
    }
    let bufferNow
    try {
      bufferNow = await readFile(targetPath)
    } catch (error) {
      if (isAbsent(error)) throw new MutationError('not-found', 'The bundle resource no longer exists.')
      throw wrapFsError(error, 'read resource')
    }
    if (sha256(bufferNow) !== expectedSha256) {
      throw new MutationError('stale', 'The resource changed on disk since it was loaded; reload it and try again.', {
        expected: expectedSha256,
        actual: sha256(bufferNow),
      })
    }
    await atomicWriteFile(targetPath, buffer)
    return { path: file, size: buffer.length, sha256: sha256(buffer), created: false }
  }
  await atomicCreateFile(targetPath, buffer)
  return { path: file, size: buffer.length, sha256: sha256(buffer), created: true }
}

/**
 * Delete one text resource from a bundle after checking its sha256.
 * @param {{ root: import('./roots.js').SkillRoot, relPath: string, file: string, expectedSha256?: string }} input
 * @returns {Promise<{ path: string }>}
 */
export async function deleteBundleResource({ root, relPath, file, expectedSha256 }) {
  const { bundleDir, targetPath } = bundleResourceTarget(root, relPath, file)
  await ensureRootDir(root)
  await assertExistingBundleDir(root.path, bundleDir)
  await assertContainedPath(root.path, dirname(targetPath))
  const info = await lstatExisting(targetPath, 'stat resource')
  if (info === undefined || !info.isFile()) throw new MutationError('not-found', 'No bundle resource exists at this path.')
  if (typeof expectedSha256 !== 'string' || expectedSha256 === '') {
    throw new MutationError('stale', 'expectedSha256 is required to delete a resource.')
  }
  let currentSha
  try {
    currentSha = await hashInstructionFile(targetPath)
  } catch (error) {
    if (isAbsent(error)) throw new MutationError('not-found', 'The bundle resource no longer exists.')
    throw wrapFsError(error, 'read resource')
  }
  if (currentSha !== expectedSha256) {
    throw new MutationError('stale', 'The resource changed on disk since it was loaded; reload it and try again.', {
      expected: expectedSha256,
      actual: currentSha,
    })
  }
  try {
    await unlink(targetPath)
  } catch (error) {
    if (isAbsent(error)) throw new MutationError('not-found', 'The bundle resource no longer exists.')
    throw wrapFsError(error, 'delete resource')
  }
  return { path: file }
}
/**
 * Copy a library bundle's resource files into a destination directory, bounded
 * in file count and bytes. The top-level `SKILL.md` is handled by the caller so
 * the validated bytes are the ones written.
 * @param {string} sourceDir
 * @param {string} destinationDir
 * @returns {Promise<void>}
 */
async function copyBundleResources(sourceDir, destinationDir, rootPath) {
  const budget = { files: 0, bytes: 0 }
  await copyBundleLevel(sourceDir, destinationDir, rootPath, 0, budget)
}

/**
 * @param {string} sourceDir
 * @param {string} destinationDir
 * @param {string} rootPath writable root; every destination component is checked for symlinks
 * @param {number} depth
 * @param {{ files: number, bytes: number }} budget
 */
async function copyBundleLevel(sourceDir, destinationDir, rootPath, depth, budget) {
  if (depth >= MAX_BUNDLE_DEPTH) {
    throw new MutationError('library-too-large', 'Library bundle is nested too deeply.')
  }
  let dirents
  try {
    dirents = await readdir(sourceDir, { withFileTypes: true })
  } catch (error) {
    if (isAbsent(error)) return
    throw wrapFsError(error, 'read library bundle')
  }
  dirents.sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0))
  for (const dirent of dirents) {
    if (dirent.name.startsWith('.')) continue
    if (depth === 0 && dirent.name === 'SKILL.md') continue
    const sourcePath = join(sourceDir, dirent.name)
    const destinationPath = join(destinationDir, dirent.name)
    let info
    try {
      info = await lstat(sourcePath)
    } catch (error) {
      throw wrapFsError(error, 'stat library entry')
    }
    if (info.isSymbolicLink()) {
      throw new MutationError('symlink-source', `Library bundle contains a symbolic link (${dirent.name}); refusing to copy it.`)
    }
    if (info.isDirectory()) {
      await assertContainedPath(rootPath, destinationPath)
      try {
        await mkdir(destinationPath, { recursive: true })
      } catch (error) {
        throw wrapFsError(error, 'create resource directory')
      }
      await copyBundleLevel(sourcePath, destinationPath, rootPath, depth + 1, budget)
      continue
    }
    if (!info.isFile()) {
      throw new MutationError('invalid-library-skill', `Library bundle contains a special file (${dirent.name}).`)
    }
    budget.files += 1
    if (budget.files > MAX_BUNDLE_FILES) {
      throw new MutationError('library-too-large', `Library bundle has more than ${MAX_BUNDLE_FILES} files.`)
    }
    budget.bytes += info.size
    if (budget.bytes > MAX_BUNDLE_BYTES) {
      throw new MutationError('library-too-large', `Library bundle exceeds ${MAX_BUNDLE_BYTES} bytes.`)
    }
    await assertContainedPath(rootPath, dirname(destinationPath))
    let content
    try {
      content = await readFile(sourcePath)
    } catch (error) {
      throw wrapFsError(error, 'read library resource')
    }
    await atomicWriteFile(destinationPath, content)
  }
}

/**
 * Derive the filesystem entry name for an installed scan entry. Scan entries
 * normally carry `entryName`; older/synthetic entries fall back to `relPath`.
 * @param {{ relPath: string, kind: 'bundle'|'flat', entryName?: string }} installed
 * @returns {string}
 */
function installedEntryName(installed) {
  if (typeof installed.entryName === 'string' && installed.entryName !== '') return installed.entryName
  if (installed.kind === 'bundle') {
    const slash = installed.relPath.indexOf('/')
    return slash > 0 ? installed.relPath.slice(0, slash) : basename(installed.relPath)
  }
  return basename(installed.relPath, '.md')
}

/**
 * Build one fresh bundle directory in a hidden sibling temp path under the
 * destination's parent. Returns the temp directory; the caller renames it into
 * place or removes it on failure.
 * @param {string} targetDir final bundle directory
 * @param {BundleSource} source validated library entry
 * @param {string} rootPath writable root
 * @returns {Promise<string>} temp directory path
 */
async function writeTempBundle(targetDir, source, rootPath) {
  const tempDir = join(dirname(targetDir), `.${basename(targetDir)}.tmp-${randomBytes(6).toString('hex')}`)
  try {
    try {
      await mkdir(tempDir)
    } catch (error) {
      throw wrapFsError(error, 'create temporary bundle directory')
    }
    if (source.bundleDir !== undefined) await copyBundleResources(source.bundleDir, tempDir, rootPath)
    try {
      await writeFile(join(tempDir, 'SKILL.md'), source.content, { mode: 0o644, flag: 'wx' })
      await chmod(join(tempDir, 'SKILL.md'), 0o644)
    } catch (error) {
      throw wrapFsError(error, 'write temporary SKILL.md')
    }
  } catch (error) {
    await rm(tempDir, { recursive: true, force: true }).catch(() => {})
    throw error
  }
  return tempDir
}

/**
 * Write instruction-file bytes to a hidden temp sibling of `targetPath`.
 * @param {string} targetPath final instruction-file path
 * @param {Buffer} content validated instruction-file bytes
 * @returns {Promise<string>} temp file path
 */
async function writeTempFileBeside(targetPath, content) {
  const tempPath = `${targetPath}.tmp-${randomBytes(6).toString('hex')}`
  try {
    await writeFile(tempPath, content, { mode: 0o644, flag: 'wx' })
    await chmod(tempPath, 0o644)
  } catch (error) {
    await unlink(tempPath).catch(() => {})
    throw wrapFsError(error, `write ${basename(targetPath)}`)
  }
  return tempPath
}

/**
 * Move the installed entry aside, move the prepared temp entry into its place,
 * and remove the old entry. Restores the old entry when the second rename fails.
 * A process crash between the two renames leaves only the hidden old backup
 * (the canonical path is then missing); serialized mutations avoid this within
 * one process, but external readers can still observe the swap window.
 * @param {{ oldPath: string, newPath: string, tempPath: string }} input
 * @returns {Promise<void>}
 */
async function swapInstalledPath({ oldPath, newPath, tempPath }) {
  const backupPath = join(dirname(oldPath), `.${basename(oldPath)}.old-${randomBytes(6).toString('hex')}`)
  try {
    await rename(oldPath, backupPath)
  } catch (error) {
    throw wrapFsError(error, 'replace installed skill')
  }
  try {
    await rename(tempPath, newPath)
  } catch (error) {
    await rename(backupPath, oldPath).catch(() => {})
    throw wrapFsError(error, 'replace installed skill')
  }
  await rm(backupPath, { recursive: true, force: true }).catch(() => {})
}

/**
 * Replace an installed copy with a library entry. Same-kind bundle updates
 * rebuild the whole directory (resources included, so removed library files do
 * not linger); a library entry that changed between flat and bundle moves to
 * the new shape instead of silently keeping its old kind.
 * @param {{ root: import('./roots.js').SkillRoot, source: BundleSource, installed: import('./scan.js').SkillEntry }} input
 * @returns {Promise<{ relPath: string, kind: 'bundle'|'flat', path: string }>}
 */
async function replaceInstalledSkill({ root, source, installed, expectedSha256 }) {
  const oldTargetPath = resolveInside(root.path, installed.relPath)
  const oldIsBundle = installed.kind === 'bundle'
  const oldPath = oldIsBundle ? dirname(oldTargetPath) : oldTargetPath
  const oldSegments = splitRelPath(installed.relPath).segments
  if (oldSegments.length > 0) await ensureDirectoryChain(root.path, oldSegments)
  const oldInfo = await lstatExisting(oldPath, 'stat installed skill')
  if (oldInfo === undefined) throw new MutationError('not-found', 'The installed copy no longer exists on disk.')
  if (oldIsBundle) {
    if (!oldInfo.isDirectory()) throw new MutationError('invalid-path', 'Installed bundle directory is missing.')
    await assertSafeBundleTree(oldPath)
  } else if (!oldInfo.isFile()) {
    throw new MutationError('not-found', 'Installed skill target is not a regular file.')
  }

  const instructionInfo = await lstatExisting(oldTargetPath, 'stat installed instruction file')
  if (instructionInfo === undefined || !instructionInfo.isFile()) {
    throw new MutationError('not-found', 'The installed instruction file no longer exists on disk.')
  }
  let currentSha
  try {
    currentSha = await hashInstructionFile(oldTargetPath)
  } catch (error) {
    if (isAbsent(error)) throw new MutationError('not-found', 'The installed instruction file no longer exists on disk.')
    throw wrapFsError(error, 'read installed instruction file')
  }
  if (typeof expectedSha256 !== 'string' || expectedSha256 === '' || currentSha !== expectedSha256) {
    throw new MutationError('stale', 'The installed copy changed on disk since it was read; refresh and try again.', {
      expected: expectedSha256,
      actual: currentSha,
    })
  }

  const sameKind = installed.kind === source.kind
  const entryName = sameKind ? '' : installedEntryName(installed)
  const newRelPath = sameKind
    ? installed.relPath
    : source.kind === 'bundle' ? `${entryName}/SKILL.md` : `${entryName}.md`
  const newTargetPath = resolveInside(root.path, newRelPath)
  const newIsBundle = source.kind === 'bundle'
  const newPath = newIsBundle ? dirname(newTargetPath) : newTargetPath

  if (!sameKind && newPath !== oldPath) {
    const occupied = await lstatExisting(newPath, 'stat converted skill path')
    if (occupied !== undefined) {
      throw new MutationError('target-exists', 'A file or directory already occupies the converted skill path.')
    }
  }

  const archive = async () => {
    try {
      return await snapshotInstalledEntry({ root, entry: installed, reason: 'install-update' })
    } catch (error) {
      throw wrapFsError(error, 'archive previous skill version')
    }
  }

  if (!newIsBundle) {
    if (sameKind) {
      const archived = await archive()
      try {
        await atomicWriteFile(newTargetPath, source.content)
      } catch (error) {
        await removeTrashEntry(root.path, archived.id).catch(() => {})
        throw error
      }
      return { relPath: newRelPath, kind: 'flat', path: newTargetPath }
    }
    const archived = await archive()
    let tempFile
    try {
      tempFile = await writeTempFileBeside(newTargetPath, source.content)
      await swapInstalledPath({ oldPath, newPath, tempPath: tempFile })
    } catch (error) {
      if (tempFile !== undefined) await unlink(tempFile).catch(() => {})
      await removeTrashEntry(root.path, archived.id).catch(() => {})
      throw error
    }
    return { relPath: newRelPath, kind: 'flat', path: newTargetPath }
  }

  const archived = await archive()
  let tempDir
  try {
    tempDir = await writeTempBundle(newPath, source, root.path)
    await swapInstalledPath({ oldPath, newPath, tempPath: tempDir })
  } catch (error) {
    if (tempDir !== undefined) await rm(tempDir, { recursive: true, force: true }).catch(() => {})
    await removeTrashEntry(root.path, archived.id).catch(() => {})
    throw error
  }
  return { relPath: newRelPath, kind: 'bundle', path: newTargetPath }
}
/**
 * Restore one trashed skill entry. Restores only when the target is absent,
 * unless `overwrite` is true and the current instruction file still has the
 * caller's expected sha256.
 * @param {object} input
 * @param {import('./roots.js').SkillRoot} input.root writable root
 * @param {string} input.id trash entry id
 * @param {boolean} [input.overwrite] allow replacing an existing target
 * @param {string} [input.expectedSha256] sha of the current target when overwriting
 * @returns {Promise<{ relPath: string, name: string, kind: 'bundle'|'flat' }>}
 */
export async function restoreSkill({ root, id, overwrite = false, expectedSha256 }) {
  await ensureRootDir(root)
  const found = await readTrashEntry(root.path, id)
  if (found === undefined) throw new MutationError('not-found', 'No trash entry exists for this id.')
  const { manifest, payloadPath } = found
  if (typeof manifest.relPath !== 'string' || !isSafeRelPath(manifest.relPath)) {
    throw new MutationError('invalid-path', 'The trash entry has an unsafe relPath.')
  }
  const manifestKind = manifest.kind === 'bundle' ? 'bundle' : 'flat'
  const { instructionPath, targetPath } = trashTargetPaths(root.path, { relPath: manifest.relPath, kind: manifestKind })
  const targetInfo = await lstatExisting(targetPath, 'stat restore target')
  let displacedPath
  if (targetInfo !== undefined) {
    if (overwrite !== true) {
      throw new MutationError('target-exists', `A skill already exists at "${manifest.relPath}"; replace it to restore this copy.`)
    }
    if (typeof expectedSha256 !== 'string' || expectedSha256 === '') {
      throw new MutationError('stale', 'expectedSha256 is required to overwrite a skill during restore.')
    }
    if (manifestKind === 'bundle') {
      if (!targetInfo.isDirectory()) throw new MutationError('target-exists', 'The current target is not a bundle directory.')
      await assertSafeBundleTree(targetPath)
    } else if (!targetInfo.isFile()) {
      throw new MutationError('target-exists', 'The current target is not a regular file.')
    }
    const instructionInfo = await lstatExisting(instructionPath, 'stat current instruction')
    if (instructionInfo === undefined || !instructionInfo.isFile()) {
      throw new MutationError('not-found', 'The current skill instruction file is missing.')
    }
    let currentSha
    try {
      currentSha = await hashInstructionFile(instructionPath)
    } catch (error) {
      if (isAbsent(error)) throw new MutationError('not-found', 'The current skill instruction file is missing.')
      throw wrapFsError(error, 'read current instruction file')
    }
    if (currentSha !== expectedSha256) {
      throw new MutationError('stale', 'The current skill changed on disk since it was read; refresh and try again.', {
        expected: expectedSha256,
        actual: currentSha,
      })
    }
    // Keep the copy being replaced recoverable: snapshot it into the trash so
    // a restore that overwrites can itself be undone.
    try {
      await snapshotInstalledEntry({
        root,
        entry: {
          name: String(manifest.name || basename(instructionPath, '.md')),
          relPath: manifest.relPath,
          kind: manifestKind,
          sha256: currentSha,
        },
        reason: 'update',
      })
    } catch (error) {
      throw wrapFsError(error, 'archive current skill before restore')
    }
    displacedPath = join(dirname(targetPath), `.${basename(targetPath)}.restore-old-${randomBytes(6).toString('hex')}`)
    try {
      await rename(targetPath, displacedPath)
    } catch (error) {
      throw wrapFsError(error, 'replace skill for restore')
    }
  }
  try {
    const payloadInfo = await lstat(payloadPath)
    if (manifestKind === 'bundle' && !payloadInfo.isDirectory()) {
      throw new MutationError('invalid-path', 'Trash payload is not a bundle directory.')
    }
    if (manifestKind === 'flat' && !payloadInfo.isFile()) {
      throw new MutationError('invalid-path', 'Trash payload is not a regular file.')
    }
    if (manifestKind === 'bundle') await assertSafeBundleTree(payloadPath)
    await rename(payloadPath, targetPath)
  } catch (error) {
    if (displacedPath !== undefined) await rename(displacedPath, targetPath).catch(() => {})
    throw error instanceof MutationError ? error : wrapFsError(error, 'restore skill')
  }
  if (displacedPath !== undefined) await rm(displacedPath, { recursive: true, force: true }).catch(() => {})
  await removeTrashEntry(root.path, id).catch(() => {})
  return { relPath: manifest.relPath, name: String(manifest.name || ''), kind: manifestKind }
}
/**
 * Install (or update) one library skill into the writable root.
 *
 * Status decisions (already installed / needs overwrite / stale) are made by
 * the caller against a fresh scan; this function only enforces the write
 * contract and copies bundle resources.
 *
 * @param {object} input
 * @param {import('./roots.js').SkillRoot} input.root writable root
 * @param {BundleSource} input.source validated library entry
 * @param {import('./scan.js').SkillEntry} [input.installed] current writable copy, when updating
 * @param {boolean} [input.overwrite] required to replace an installed copy
 * @param {string} [input.expectedSha256] sha of the installed copy the caller read
 * @returns {Promise<{ relPath: string, kind: 'bundle'|'flat', path: string }>}
 */
export async function installSkill({ root, source, installed, overwrite = false, expectedSha256 }) {
  await ensureRootDir(root)
  if (installed !== undefined) {
    if (overwrite !== true) {
      throw new MutationError('overwrite-required', 'Replacing an installed skill requires overwrite: true.')
    }
    if (typeof expectedSha256 !== 'string' || expectedSha256 === '') {
      throw new MutationError('stale', 'expectedSha256 is required to update an installed skill.')
    }
    if (expectedSha256 !== installed.sha256) {
      throw new MutationError('stale', 'The installed copy changed on disk since it was read; refresh and try again.')
    }
    return replaceInstalledSkill({ root, source, installed, expectedSha256 })
  }

  if (source.kind === 'bundle') {
    const relPath = `${source.name}/SKILL.md`
    const targetDir = resolveInside(root.path, source.name)
    const targetPath = resolveInside(root.path, relPath)
    if (await lstatExisting(targetDir, 'stat bundle directory') !== undefined) {
      throw new MutationError('target-exists', 'A skill directory already occupies this name.')
    }
    const tempDir = join(root.path, `.${source.name}.tmp-${randomBytes(6).toString('hex')}`)
    try {
      try {
        await mkdir(tempDir)
      } catch (error) {
        throw wrapFsError(error, 'create temporary bundle directory')
      }
      if (source.bundleDir !== undefined) await copyBundleResources(source.bundleDir, tempDir, root.path)
      try {
        await writeFile(join(tempDir, 'SKILL.md'), source.content, { mode: 0o644, flag: 'wx' })
        await chmod(join(tempDir, 'SKILL.md'), 0o644)
      } catch (error) {
        throw wrapFsError(error, 'write temporary SKILL.md')
      }
      try {
        await rename(tempDir, targetDir)
      } catch (error) {
        throw wrapFsError(error, 'install bundle')
      }
    } catch (error) {
      await rm(tempDir, { recursive: true, force: true }).catch(() => {})
      throw error
    }
    return { relPath, kind: 'bundle', path: targetPath }
  }

  const relPath = `${source.name}.md`
  const targetPath = resolveInside(root.path, relPath)
  if (await lstatExisting(targetPath, 'stat target') !== undefined) {
    throw new MutationError('target-exists', 'A skill file already occupies this name.')
  }
  await atomicCreateFile(targetPath, source.content)
  return { relPath, kind: 'flat', path: targetPath }
}
