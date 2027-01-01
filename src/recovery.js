/**
 * Recover a bundle swap interrupted by a crash.
 *
 * `swapInstalledPath` moves the old entry to a hidden `.name.old-<hex>` sibling
 * before renaming the staged entry into place. A crash between those renames
 * leaves the canonical path missing and the backup hidden. Startup and every
 * mutation call this to restore such a backup to its canonical name. A backup
 * whose canonical path exists is left untouched; hidden temp entries never reach
 * the skill provider and are ignored here.
 *
 * @module dsh-skills-studio/recovery
 */

import { lstat, readdir, rename } from 'node:fs/promises'
import { join } from 'node:path'

const BACKUP_RE = /^\.(.+)\.old-([0-9a-f]{12})$/

/**
 * @param {string} rootPath writable root
 * @returns {Promise<number>} number of backups restored
 */
export async function recoverInterruptedSwaps(rootPath) {
  let dirents
  try {
    dirents = await readdir(rootPath, { withFileTypes: true })
  } catch {
    return 0
  }
  dirents.sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0))
  let restored = 0
  for (const dirent of dirents) {
    const match = BACKUP_RE.exec(dirent.name)
    if (match === null) continue
    const target = join(rootPath, match[1])
    let occupied = true
    try {
      await lstat(target)
    } catch (error) {
      const code = /** @type {{ code?: string }} */ (error)?.code
      if (code === 'ENOENT' || code === 'ENOTDIR') occupied = false
      else throw error
    }
    if (occupied) continue
    await rename(join(rootPath, dirent.name), target)
    restored += 1
  }
  return restored
}
