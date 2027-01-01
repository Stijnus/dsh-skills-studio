/**
 * dsh-skills-studio — host plugin entry.
 *
 * Registers one `webServer` prefix route (`/skills-studio`) that backs the
 * Skills settings page: scan the local skill roots, validate drafts, write
 * `SKILL.md` files atomically under the configured writable root, and report
 * whether the live registry now serves the skill. Every route is served only to
 * an authenticated Harness session: DSH 0.3+ admits the named route at the
 * carrier and hands the handler the signed-in Peer, while older hosts are checked
 * through the optional `connection` service (`ctx.get('connection')`). A profile
 * that can authenticate neither refuses the request instead of serving skill
 * data unauthenticated.
 *
 * `ctx.skills` is optional and read defensively through `ctx.get('skills')` at
 * request time, so the plugin also works in profiles without a skill registry
 * (the page then shows the catalog as unavailable instead of failing).
 *
 * @module dsh-skills-studio
 */

import { readFileSync } from 'node:fs'

import { createApi, API_PREFIX } from './src/api.js'
import { normalizeConfig } from './src/config.js'
import { createVersionProbe } from './lib/version-check.js'
import { recoverInterruptedSwaps } from './src/recovery.js'

/** Cordis plugin name. */
export const name = 'skills-studio'

/** The web server is the one required service; anything else is read optionally. */
export const inject = ['webServer']

/** Repository linked from the Plugin page version card (My Plugins -> Skills). */
const REPOSITORY_URL = 'https://github.com/Stijnus/dsh-skills-studio'

/** Own package identity for the version check, read once at module load. */
const packageJson = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))

/** Read the installed manifest on each request so a linked bump shows at once. */
function currentVersion() {
  try {
    const version = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version
    if (typeof version === 'string' && version !== '') return version
  } catch {
    // A missing or unreadable manifest leaves the loaded version.
  }
  return String(packageJson.version ?? '0.0.0')
}

/**
 * Register the `/skills-studio` route. Config is validated here, at load time,
 * so a malformed plugin row fails loudly instead of at the first request.
 *
 * @param {object} ctx host context exposing `webServer` (required) plus
 *   optional `logger` and optional `skills` (read via `ctx.get`)
 * @param {unknown} [config] plugin row config from `cordis.patch.yml`
 * @returns {void} Nothing: Cordis treats a plugin's return value as an effect and
 *   rejects a plain object (4.3.1-alpha.3 throws `TypeError: Invalid effect`),
 *   so the API instance stays private to this plugin.
 */
export function apply(ctx, config = {}) {
  const normalized = normalizeConfig(config)
  try {
    // Restore a bundle swap interrupted by a previous crash before requests are served.
    void recoverInterruptedSwaps(normalized.writableRoot).catch(() => {})
  } catch {
    // Startup recovery must never prevent the plugin from loading.
  }
  const versionInfo = {
    name: String(packageJson.name ?? 'dsh-skills-studio'),
    current: currentVersion,
    repository: REPOSITORY_URL,
  }
  const api = createApi({
    config: normalized,
    ctx,
    versionInfo,
    versionProbe: createVersionProbe(versionInfo),
  })

  if (ctx === undefined || ctx === null || ctx.webServer === undefined || typeof ctx.webServer.register !== 'function') {
    throw new TypeError(
      'skills-studio: ctx.webServer is unavailable; mount @deepseek-ai/dsh-host-webserver in this profile.',
    )
  }

  const register = () => ctx.webServer.register({
    kind: 'prefix',
    path: API_PREFIX,
    handler: api.handler,
  })
  if (typeof ctx.effect === 'function') {
    // Route ownership lives with this plugin's fiber: disposing the plugin
    // removes the route through the returned disposer.
    ctx.effect(register, 'skills-studio: /skills-studio routes')
  } else {
    register()
  }

  try {
    ctx.logger?.info?.(
      `skills-studio: /skills-studio routes registered; writable root ${normalized.writableRoot}`,
    )
  } catch {
    // A throwing logger must not take the plugin down.
  }
}

/** Cordis accepts a default export object carrying `inject` + `apply`. */
export default { name, inject, apply }
