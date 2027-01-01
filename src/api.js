/**
 * HTTP API for the Skills manager: JSON envelope, route dispatch, body cap,
 * optimistic-sha mutations, and the post-write registry visibility probe.
 *
 * Routes are mounted under the `/skills-studio` prefix registered by
 * `index.js`; the paths below are absolute so the handler can also be driven
 * directly in tests. Every route that reads or writes skill data — the GET
 * routes that return the inventory and the instruction file contents included —
 * is served only to an authenticated Harness session: DSH 0.3+ admits the named
 * route at the carrier and passes the signed-in Peer to the handler, while older
 * hosts are checked through the Connection service. A profile that cannot
 * authenticate a request is refused instead of serving skill data. `/api/health`
 * is included too, because it resolves and returns the profile paths; the plugin
 * serves no unauthenticated endpoint. The handler never throws: every failure
 * becomes an `{ ok:false, error:{ code, message } }` envelope.
 *
 * @module dsh-skills-studio/api
 */

import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { isAbsolute, resolve, sep } from 'node:path'

import {
  MutationError,
  buildSkillFile,
  createSkill,
  deleteBundleResource,
  deleteSkill,
  installSkill,
  readBundleResource,
  restoreSkill,
  updateSkill,
  writeBundleResource,
} from './mutate.js'
import { resolveRoots } from './roots.js'
import { listTrash } from './trash.js'
import { createVersionProbe } from '../lib/version-check.js'
import {
  STATE_VERSION,
  loadLibraryEntry,
  scanLibraries,
  scanSkills,
  sortSkills,
} from './scan.js'
import {
  FORCE_BYPASSABLE_CODES,
  computeLibraryConflict,
  computeResolution,
  conflictEntry,
  detectConflicts,
  overlapWarningsForCandidate,
  validateDraft,
} from './validate.js'

/** URL prefix owned by this plugin (registered through `ctx.webServer`). */
export const API_PREFIX = '/skills-studio'

/** Repository linked from the Plugin page version card (My Plugins -> Skills). */
const REPOSITORY_URL = 'https://github.com/Stijnus/dsh-skills-studio'

/** Request body cap; also the largest JSON body the handler will buffer. */
export const BODY_LIMIT_BYTES = 1024 * 1024

/**
 * Header every mutating request must carry. A custom header is not settable by
 * a cross-site form post or `sendBeacon`, so requiring it forces a CORS
 * preflight that this handler never answers.
 */
export const CLIENT_MARKER_HEADER = 'x-dsh-skills-studio'

/** The single accepted marker value. */
export const CLIENT_MARKER_VALUE = '1'

/**
 * Every route this plugin serves. The mutations change skill files; `/state`
 * and `/skill` return the inventory and instruction file contents; `/health`
 * returns the resolved profile paths. All of them require an authenticated
 * Harness session. On the mutations the session sits on top of the client
 * marker: the marker only proves the caller could set a custom header, while
 * admission proves a live signed browser (or `/connect`) credential. Reads carry
 * no marker, so the session is their whole fence — without it a rebound origin
 * could list and dump every installed skill and map the user's skill directories.
 */
const SESSION_REQUIRED_PATHS = new Set([
  `${API_PREFIX}/api/state`,
  `${API_PREFIX}/api/skill`,
  `${API_PREFIX}/api/health`,
  `${API_PREFIX}/api/validate`,
  `${API_PREFIX}/api/save`,
  `${API_PREFIX}/api/delete`,
  `${API_PREFIX}/api/install`,
  `${API_PREFIX}/api/install-batch`,
  `${API_PREFIX}/api/library/skill`,
  `${API_PREFIX}/api/resource`,
  `${API_PREFIX}/api/resource-save`,
  `${API_PREFIX}/api/resource-delete`,
  `${API_PREFIX}/api/trash`,
  `${API_PREFIX}/api/restore`,
  `${API_PREFIX}/version`,
])

/** Default registry visibility deadline, per CONTRACT (2000 ms, polled every 50 ms). */
const DEFAULT_REGISTRY_TIMEOUT_MS = 2000
const DEFAULT_REGISTRY_POLL_MS = 50

/** Hard ceiling for `/api/skill` content reads; scan already skips bigger files. */
const SKILL_CONTENT_LIMIT = 16 * 1024 * 1024

/**
 * Reason reported when the host-scope registry view cannot see the providers
 * that serve the scanned roots (the filesystem provider runs in the agent
 * preset's scope in the desktop composition). Reporting `visible:false` from
 * such a view would be a false negative, so the probe reports `checked:false`.
 */
const UNOBSERVABLE_SCOPE_REASON = 'The host-scope registry view does not include the session-scoped skill providers that serve these roots; the filesystem provider watches the written root and will surface the change to agents on the next step.'

/**
 * Create the API surface for one plugin instance.
 * @param {object} options
 * @param {import('./config.js').SkillsManagerConfig} options.config normalized plugin config
 * @param {object} [options.ctx] host context (used only for optional `ctx.get('skills')`)
 * @param {number} [options.registryTimeoutMs] injectable probe deadline (tests shorten it)
 * @param {number} [options.registryPollMs] injectable probe poll interval
 * @param {{ name?: string, current?: string | (() => string), repository?: string }} [options.versionInfo] package identity reported by the version check
 * @param {(refresh?: boolean) => Promise<object>} [options.versionProbe] injectable npm probe (tests stub the registry)
 * @returns {{ handler: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => Promise<void>, handle: (request: { method?: string, url?: string, body?: unknown }) => Promise<{ status: number, headers: Record<string, string>, payload: object }>, prefix: string }}
 */
export function createApi(options) {
  if (options === undefined || options.config === undefined) {
    throw new TypeError('createApi requires a normalized config')
  }
  const config = options.config
  const ctx = options.ctx
  const registryTimeoutMs = Math.max(0, Number(options.registryTimeoutMs ?? DEFAULT_REGISTRY_TIMEOUT_MS))
  const registryPollMs = Math.max(1, Number(options.registryPollMs ?? DEFAULT_REGISTRY_POLL_MS))
  const versionInfo = resolveVersionInfo(options.versionInfo)
  const versionProbe = typeof options.versionProbe === 'function'
    ? options.versionProbe
    : createVersionProbe(versionInfo)

  /**
   * Route table, built per instance so handlers close over this config/context.
   * @type {Map<string, { methods: string[], run: (request: { url: URL, body: unknown }) => Promise<{ status: number, headers?: Record<string, string>, payload: object }> }>}
   */
  const knownRoutes = new Map([
    [`${API_PREFIX}/api/state`, { methods: ['GET'], run: stateRoute }],
    [`${API_PREFIX}/api/skill`, { methods: ['GET'], run: skillRoute }],
    [`${API_PREFIX}/api/validate`, { methods: ['POST'], run: validateRoute }],
    [`${API_PREFIX}/api/save`, { methods: ['POST'], run: saveRoute }],
    [`${API_PREFIX}/api/delete`, { methods: ['POST'], run: deleteRoute }],
    [`${API_PREFIX}/api/install`, { methods: ['POST'], run: installRoute }],
    [`${API_PREFIX}/api/install-batch`, { methods: ['POST'], run: installBatchRoute }],
    [`${API_PREFIX}/api/library/skill`, { methods: ['GET'], run: librarySkillRoute }],
    [`${API_PREFIX}/api/resource`, { methods: ['GET'], run: resourceRoute }],
    [`${API_PREFIX}/api/resource-save`, { methods: ['POST'], run: resourceSaveRoute }],
    [`${API_PREFIX}/api/resource-delete`, { methods: ['POST'], run: resourceDeleteRoute }],
    [`${API_PREFIX}/api/trash`, { methods: ['GET'], run: trashRoute }],
    [`${API_PREFIX}/api/restore`, { methods: ['POST'], run: restoreRoute }],
    [`${API_PREFIX}/api/health`, { methods: ['GET'], run: healthRoute }],
    [`${API_PREFIX}/version`, { methods: ['GET'], run: versionRoute }],
  ])

  /** Serialized mutation chain: one in-flight file mutation per host process. */
  let mutationChain = Promise.resolve()

  /**
   * @template T
   * @param {() => Promise<T>} task
   * @returns {Promise<T>}
   */
  function serializeMutation(task) {
    const run = mutationChain.then(task, task)
    mutationChain = run.then(() => undefined, () => undefined)
    return run
  }

  /**
   * Read the optional skills registry. Cordis throws when a non-injected
   * service is read directly, so `ctx.get` is the primary path and everything
   * is wrapped: this must never fail a request.
   * @returns {{ list?: (options: object) => Promise<unknown> } | undefined}
   */
  function getSkillsService() {
    if (ctx !== undefined && ctx !== null && typeof ctx.get === 'function') {
      try {
        const service = ctx.get('skills')
        if (service !== undefined && service !== null) return service
      } catch {
        // fall through to the direct read
      }
    }
    try {
      const service = /** @type {{ skills?: unknown }} */ (ctx)?.skills
      if (service !== undefined && service !== null) return /** @type {{ list?: Function }} */ (service)
    } catch {
      // Cordis proxy rejects uninjected property reads; stay optional.
    }
    return undefined
  }

  /**
   * Read the optional web-client Connection service. It owns browser
   * authentication (the signed session cookie) and the Host/Origin fence;
   * `requestRejection()` is the public protocol for another Web route to adopt
   * both. Plugins load in profiles without a web client, so this stays
   * optional — but a mutation route refuses to run without it.
   * @returns {{ requestRejection?: (request: { headers: unknown }) => 401 | 403 | undefined } | undefined}
   */
  function getConnectionService() {
    if (ctx !== undefined && ctx !== null && typeof ctx.get === 'function') {
      try {
        const service = ctx.get('connection')
        if (service !== undefined && service !== null) return service
      } catch {
        // No Connection in this context; mutations fail closed below.
      }
    }
    return undefined
  }

  /**
   * Require a live authenticated Harness session for one request that reads or
   * writes skill data.
   *
   * DSH 0.3+ authenticates at the carrier: a named Web route defaults to
   * `auth: 'required'`, the Web server admits the request through Connection,
   * and the handler receives the admitted `Peer`. A request that reaches this
   * handler with a Peer has already passed the Host/Origin fence and the signed
   * browser (or `/connect`) credential, so there is nothing left to check.
   *
   * Older hosts do not hand a Peer to route handlers; they expose Connection's
   * `requestRejection()` instead, which is used below with the same fail-closed
   * behavior. A host that offers neither cannot authenticate anything, so the
   * request is refused rather than serving skill data unauthenticated.
   * @param {import('node:http').IncomingMessage} req
   * @param {string} pathname
   * @param {object} [peer] the admitted Peer the Web server handed to the route
   * @returns {{ status: number, headers: Record<string, string>, payload: object } | undefined}
   */
  function requireSession(req, pathname, peer) {
    if (!SESSION_REQUIRED_PATHS.has(pathname)) return undefined
    // Carrier-admitted request (DSH 0.3+): the credential is verified, but a
    // non-owner principal (for example a share viewer) must not reach skill data.
    if (peer !== undefined && peer !== null) {
      const principal = /** @type {{ principal?: { kind?: unknown } }} */ (peer).principal
      if (principal === undefined || principal.kind !== 'owner') {
        return failure(403, 'forbidden', 'Request rejected: this route is limited to the owner principal.')
      }
      const signal = /** @type {{ signal?: { aborted?: boolean } }} */ (peer).signal
      if (signal !== undefined && signal.aborted === true) {
        return failure(
          401,
          'session-required',
          'Skill data requires an authenticated Harness session. Reload the Harness window so it re-authenticates, then try again.',
        )
      }
      return undefined
    }
    const connection = getConnectionService()
    if (connection === undefined) {
      return failure(
        503,
        'session-unavailable',
        'This host profile mounts no Harness web client, so an authenticated session cannot be checked; skill data is disabled here.',
      )
    }
    if (typeof connection.requestRejection === 'function') {
      /** @type {401 | 403 | undefined} */
      let rejection
      try {
        rejection = connection.requestRejection(req)
      } catch (error) {
        return failure(503, 'session-unavailable', `The Harness session could not be checked: ${errorMessage(error)}`)
      }
      if (rejection === undefined) return undefined
      if (rejection === 401) {
        return failure(
          401,
          'session-required',
          'Skill data requires an authenticated Harness session. Reload the Harness window so it re-authenticates, then try again.',
        )
      }
      return failure(
        403,
        'forbidden',
        'Request rejected: it did not pass the Harness Host/Origin trust check.',
      )
    }
    // A 0.3+ Host reaches a `required` route only after admission, so a missing
    // Peer means this request bypassed the carrier fence. Never serve it.
    return failure(
      401,
      'session-required',
      'Skill data requires an authenticated Harness session. Reload the Harness window so it re-authenticates, then try again.',
    )
  }

  /**
   * Names of the valid, installed skills in a scan. Used to prove the registry
   * view actually covers the roots this request scanned.
   * @param {import('./scan.js').SkillEntry[]} skills
   * @param {{ rootId: string, relPath: string }} [exclude] entry to leave out (delete)
   * @returns {Set<string>}
   */
  function scannedNameSet(skills, exclude) {
    const names = new Set()
    for (const skill of skills) {
      if (skill === null || typeof skill !== 'object' || skill.valid !== true) continue
      if (exclude !== undefined && skill.rootId === exclude.rootId && skill.relPath === exclude.relPath) continue
      names.add(skill.name)
    }
    return names
  }

  /**
   * Whether the registry listing this host context can observe actually serves
   * the local roots this plugin scans. A name overlap alone is not enough: a
   * plugin-provided skill can share a name with a file on disk (for example
   * `reverse-engineer-anything` exists both in a bundle provider and in the
   * user root) without the listing covering the filesystem providers that
   * serve those roots. Prefer the instruction-file `path` the listing exposes
   * and require it to live inside a scanned root; only when a provider
   * publishes no path do we fall back to a name overlap restricted to the
   * shipped `filesystem` provider. With no scanned skills there is nothing to
   * compare, so coverage stays unknown and is treated as covered.
   * @param {unknown[]} entries
   * @param {Set<string>} scannedNames
   * @param {{ path?: string }[]} [roots] scanned roots (absolute paths)
   * @returns {boolean}
   */
  function listingCoversLocalRoots(entries, scannedNames, roots = []) {
    if (scannedNames.size === 0) return true
    if (entries.length === 0) return false
    const rootPaths = roots
      .map(root => (root !== null && typeof root === 'object' ? root.path : undefined))
      .filter(path => typeof path === 'string' && path.length > 0)
    const insideRoot = (candidate) => rootPaths.some(rootPath => (
      candidate === rootPath || candidate.startsWith(rootPath.endsWith(sep) ? rootPath : rootPath + sep)
    ))
    for (const entry of entries) {
      if (entry === null || typeof entry !== 'object') continue
      const { name, provider, path } = /** @type {{ name?: unknown, provider?: unknown, path?: unknown }} */ (entry)
      if (typeof path === 'string' && path.length > 0) {
        if (insideRoot(path)) return true
        continue
      }
      if (provider === 'filesystem' && typeof name === 'string' && scannedNames.has(name)) return true
    }
    return false
  }

  /**
   * IDs of scanned valid skills whose exact instruction path the live catalog
   * serves, when the listing is known to cover the local roots. Returns null when
   * coverage is unknown so callers never report a false 'not served'.
   * @param {import('./scan.js').SkillEntry[]} skills
   * @param {{ available?: boolean, coversLocalRoots?: boolean, entries?: { path?: string }[] } | undefined} catalog
   * @returns {string[] | null}
   */
  function servedSkillIds(skills, catalog) {
    if (catalog === undefined || catalog === null || catalog.coversLocalRoots !== true) return null
    const byPath = new Map()
    for (const skill of skills) {
      if (skill.valid !== true || typeof skill.path !== 'string') continue
      const ids = byPath.get(skill.path)
      if (ids === undefined) byPath.set(skill.path, [skill.id])
      else ids.push(skill.id)
    }
    const served = new Set()
    for (const entry of catalog.entries ?? []) {
      if (entry === null || typeof entry !== 'object' || typeof entry.path !== 'string') continue
      for (const id of byPath.get(entry.path) ?? []) served.add(id)
    }
    return [...served].sort()
  }

  /**
   * Project the live registry catalog defensively.
   * @param {string | undefined} cwd
   * @param {Set<string>} scannedNames
   * @param {{ path?: string }[]} [roots] scanned roots (absolute paths)
   * @returns {Promise<{ available: boolean, error: string | null, entries: { name: string, description: string, provider: string, path?: string }[], coversLocalRoots: boolean }>}
   */
  async function readCatalog(cwd, scannedNames, roots = []) {
    const service = getSkillsService()
    if (service === undefined || typeof service.list !== 'function') {
      return {
        available: false,
        error: 'The skills registry is not available in this host profile.',
        entries: [],
        coversLocalRoots: false,
      }
    }
    try {
      const listed = await service.list(cwd === undefined ? {} : { cwd })
      if (!Array.isArray(listed)) throw new Error('skills.list() did not return an array')
      const entries = []
      for (const entry of listed) {
        if (entry === null || typeof entry !== 'object') continue
        const { name, description, provider, path } = /** @type {Record<string, unknown>} */ (entry)
        if (typeof name !== 'string' || typeof description !== 'string' || typeof provider !== 'string') continue
        entries.push({ name, description, provider, ...typeof path === 'string' ? { path } : {} })
      }
      return {
        available: true,
        error: null,
        entries,
        coversLocalRoots: listingCoversLocalRoots(entries, scannedNames, roots),
      }
    } catch (error) {
      return { available: false, error: errorMessage(error), entries: [], coversLocalRoots: false }
    }
  }

  /**
   * Poll the registry until `name` appears (or disappears) or the deadline
   * passes. Unavailable services report `checked:false`; a slow refresh reports
   * `visible:false` instead of failing the mutation.
   * @param {object} input
   * @param {string} input.name skill name to look for
   * @param {boolean} input.expectVisible true after create/update/install, false after delete
   * @param {string | undefined} input.cwd
   * @param {Set<string>} input.scannedNames names of valid installed skills from the route's scan
   * @param {{ path?: string }[]} [input.roots] scanned roots (absolute paths)
   * @returns {Promise<object>}
   */
  async function probeRegistry({ name, expectVisible, cwd, scannedNames, roots = [] }) {
    const service = getSkillsService()
    if (service === undefined || typeof service.list !== 'function') {
      return {
        checked: false,
        reason: 'The skills registry is not available in this host profile; the catalog was not probed.',
        visible: false,
        provider: null,
        path: null,
        catalogCount: null,
        waitedMs: 0,
      }
    }
    const started = Date.now()
    const deadline = started + registryTimeoutMs
    const listOptions = cwd === undefined ? {} : { cwd }
    /** @type {unknown[]} */
    let entries = []
    /** @type {Error | undefined} */
    let listError
    while (true) {
      try {
        const listed = await service.list(listOptions)
        if (!Array.isArray(listed)) throw new Error('skills.list() did not return an array')
        entries = listed
        listError = undefined
      } catch (error) {
        listError = error instanceof Error ? error : new Error(String(error))
      }
      const match = entries.find(entry => (
        entry !== null && typeof entry === 'object' && /** @type {{ name?: unknown }} */ (entry).name === name
      ))
      const visible = match !== undefined
      if (listError === undefined && !listingCoversLocalRoots(entries, scannedNames, roots)) {
        // The catalog we can see does not include this installation at all:
        // the providers serving these roots are scoped elsewhere, so any
        // `visible:false` here would be a false negative. Report unobservable.
        return {
          checked: false,
          visible: false,
          provider: null,
          path: null,
          catalogCount: entries.length,
          waitedMs: Date.now() - started,
          reason: UNOBSERVABLE_SCOPE_REASON,
        }
      }
      if (listError === undefined && (expectVisible ? visible : !visible)) {
        return registryResult({ entries, match, visible, checked: true, waitedMs: Date.now() - started })
      }
      const remaining = deadline - Date.now()
      if (remaining <= 0) break
      await sleep(Math.min(registryPollMs, remaining))
    }
    if (listError !== undefined) {
      return {
        checked: false,
        reason: `The skills registry probe failed: ${errorMessage(listError)}`,
        visible: false,
        provider: null,
        path: null,
        catalogCount: null,
        waitedMs: Date.now() - started,
      }
    }
    const match = entries.find(entry => (
      entry !== null && typeof entry === 'object' && /** @type {{ name?: unknown }} */ (entry).name === name
    ))
    return registryResult({
      entries,
      match,
      visible: match !== undefined,
      checked: true,
      waitedMs: Date.now() - started,
    })
  }

  /** @param {object} input */
  function registryResult({ entries, match, visible, checked, waitedMs }) {
    const record = match !== null && typeof match === 'object'
      ? /** @type {{ provider?: unknown, path?: unknown }} */ (match)
      : {}
    return {
      checked,
      visible,
      provider: typeof record.provider === 'string' ? record.provider : null,
      path: typeof record.path === 'string' ? record.path : null,
      catalogCount: entries.length,
      waitedMs,
    }
  }

  /**
   * Resolve the optional `cwd` selector from a query string and/or body.
   * @param {URL} url
   * @param {unknown} [body]
   * @returns {{ value: string | undefined, error?: string }}
   */
  function readCwd(url, body) {
    let raw = url.searchParams.get('cwd')
    if ((raw === null || raw === '') && body !== null && typeof body === 'object') {
      const fromBody = /** @type {{ cwd?: unknown }} */ (body).cwd
      if (typeof fromBody === 'string' && fromBody !== '') raw = fromBody
    }
    if (raw === null || raw === undefined || raw === '') return { value: undefined }
    if (!isAbsolute(raw)) return { value: undefined, error: 'cwd must be an absolute path.' }
    return { value: resolve(raw) }
  }

  // ------------------------------------------------------------------------
  // Route implementations
  // ------------------------------------------------------------------------

  /** @param {{ url: URL }} request */
  async function stateRoute({ url }) {
    const cwd = readCwd(url)
    if (cwd.error !== undefined) return failure(400, 'bad-request', cwd.error)
    const { roots, skills } = await scanSkills({ config, cwd: cwd.value })
    const libraries = await scanLibraries({ config, skills })
    const trash = await listTrash(config.writableRoot)
    const conflicts = detectConflicts(skills)
    const catalog = await readCatalog(cwd.value, scannedNameSet(skills), roots)
    const resolution = { ...computeResolution(skills), servedIds: servedSkillIds(skills, catalog) }
    const ordered = sortSkills(skills)
    return {
      status: 200,
      payload: {
        ok: true,
        version: STATE_VERSION,
        generatedAt: new Date().toISOString(),
        cwd: cwd.value ?? null,
        roots,
        skills: ordered,
        libraries,
        catalog,
        conflicts,
        resolution,
        trash,
        stats: {
          skills: ordered.length,
          editable: ordered.filter(skill => skill.writable === true).length,
          libraries: libraries.length,
          catalog: catalog.entries.length,
          conflicts: conflicts.length,
        },
      },
    }
  }

  /** @param {{ url: URL }} request */
  async function skillRoute({ url }) {
    const rootId = url.searchParams.get('rootId')
    const relPath = url.searchParams.get('relPath')
    if (rootId === null || rootId === '' || relPath === null || relPath === '') {
      return failure(400, 'bad-request', 'rootId and relPath are required query parameters.')
    }
    const cwd = readCwd(url)
    if (cwd.error !== undefined) return failure(400, 'bad-request', cwd.error)
    const { roots, skills } = await scanSkills({ config, cwd: cwd.value })
    const root = roots.find(candidate => candidate.id === rootId)
    if (root === undefined) return failure(404, 'not-found', `Unknown root "${rootId}".`)
    const entry = skills.find(candidate => candidate.rootId === rootId && candidate.relPath === relPath)
    if (entry === undefined) return failure(404, 'not-found', 'No skill exists at this rootId and relPath.')
    if (entry.size > SKILL_CONTENT_LIMIT) {
      return failure(413, 'payload-too-large', 'This instruction file is too large to return as JSON.')
    }
    let content
    try {
      content = await readFile(entry.path, 'utf8')
    } catch {
      return failure(404, 'not-found', 'The instruction file disappeared from disk.')
    }
    return { status: 200, payload: { ok: true, root, skill: { ...entry, content } } }
  }

  /** @param {{ url: URL, body: unknown }} request */
  async function validateRoute({ url, body }) {
    if (!isPlainObject(body)) return failure(400, 'bad-request', 'A JSON object body is required.')
    if (body.action !== 'create' && body.action !== 'update') {
      return failure(400, 'bad-request', 'action must be "create" or "update".')
    }
    if (body.force !== undefined && typeof body.force !== 'boolean') {
      return failure(400, 'bad-request', 'force must be a boolean.')
    }
    const cwd = readCwd(url, body)
    if (cwd.error !== undefined) return failure(400, 'bad-request', cwd.error)
    const { roots, skills } = await scanSkills({ config, cwd: cwd.value })
    const draft = await validateDraft({ config, roots, skills, body })
    // Validation is a query, not a mutation: a well-formed request always gets
    // HTTP 200 and the outcome lives in the body. Only malformed requests
    // (bad JSON, missing action, invalid cwd, oversized body) are HTTP errors.
    return { status: 200, payload: validateOutcome(draft) }
  }

  /** @param {{ url: URL, body: unknown }} request */
  async function saveRoute({ url, body }) {
    if (!isPlainObject(body)) return failure(400, 'bad-request', 'A JSON object body is required.')
    if (body.action !== 'create' && body.action !== 'update') {
      return failure(400, 'bad-request', 'action must be "create" or "update".')
    }
    if (body.force !== undefined && typeof body.force !== 'boolean') {
      return failure(400, 'bad-request', 'force must be a boolean.')
    }
    const cwd = readCwd(url, body)
    if (cwd.error !== undefined) return failure(400, 'bad-request', cwd.error)
    const result = await serializeMutation(async () => {
      const { roots, skills } = await scanSkills({ config, cwd: cwd.value })
      const draft = await validateDraft({ config, roots, skills, body })
      const decision = validationResult(draft, body.force === true)
      if (decision.status !== 200) return { response: decision }
      if (draft.root === undefined || draft.relPath === undefined) {
        return { response: failure(500, 'internal', 'Validated draft is missing its target root or relPath.') }
      }
      const markdown = buildSkillFile(draft)
      let written
      try {
        written = draft.action === 'create'
          ? await createSkill({ root: draft.root, relPath: /** @type {string} */ (draft.relPath), markdown })
          : await updateSkill({
            root: draft.root,
            relPath: /** @type {string} */ (draft.relPath),
            markdown,
            expectedSha256: /** @type {string} */ (body.expectedSha256),
          })
      } catch (error) {
        return { response: mutationFailure(error) }
      }
      const fresh = await scanSkills({ config, cwd: cwd.value })
      const entry = fresh.skills.find(candidate => (
        candidate.rootId === draft.root?.id && candidate.relPath === written.relPath
      ))
      if (entry === undefined) {
        return { response: failure(500, 'internal', 'The skill was written but could not be re-read from disk.') }
      }
      return { response: null, draft, entry, fresh }
    })
    if (result.response !== null) return result.response
    const { draft, entry, fresh } = result
    const registry = await probeRegistry({
      name: entry.name,
      expectVisible: true,
      cwd: cwd.value,
      scannedNames: scannedNameSet(fresh.skills),
      roots: fresh.roots,
    })
    const warnings = [...draft.warnings, ...draft.conflicts.filter(conflict => conflict.severity === 'error')]
    return { status: 200, payload: { ok: true, skill: entry, registry, warnings } }
  }

  /** @param {{ url: URL, body: unknown }} request */
  async function deleteRoute({ url, body }) {
    if (!isPlainObject(body)) return failure(400, 'bad-request', 'A JSON object body is required.')
    const rootId = body.rootId
    const relPath = body.relPath
    const expectedSha256 = body.expectedSha256
    if (typeof rootId !== 'string' || rootId === '' || typeof relPath !== 'string' || relPath === '') {
      return failure(400, 'bad-request', 'rootId and relPath are required.')
    }
    const cwd = readCwd(url, body)
    if (cwd.error !== undefined) return failure(400, 'bad-request', cwd.error)
    const { roots, skills } = await scanSkills({ config, cwd: cwd.value })
    const root = roots.find(candidate => candidate.id === rootId)
    if (root === undefined) return failure(404, 'not-found', `Unknown root "${rootId}".`)
    if (!root.writable) return failure(422, 'root-not-writable', `Root "${root.label}" is read-only.`)
    const entry = skills.find(candidate => candidate.rootId === rootId && candidate.relPath === relPath)
    if (entry === undefined) {
      return failure(404, 'not-found', 'No scanned skill exists at this rootId and relPath.')
    }
    let removed
    try {
      removed = await serializeMutation(() => deleteSkill({
        root,
        relPath,
        expectedSha256: typeof expectedSha256 === 'string' ? expectedSha256 : '',
      }))
    } catch (error) {
      return mutationFailure(error)
    }
    const name = entry.name
    const registry = await probeRegistry({
      name,
      expectVisible: false,
      cwd: cwd.value,
      scannedNames: scannedNameSet(skills, { rootId: entry.rootId, relPath: entry.relPath }),
      roots,
    })
    return {
      status: 200,
      payload: {
        ok: true,
        removed: { rootId, relPath, name },
        registry,
      },
    }
  }

  /**
   * Core of one library install, run inside the caller's serialized mutation.
   * @param {{ body: Record<string, any>, cwdValue: string | undefined }} input
   * @returns {Promise<Record<string, any>>}
   */
  async function performInstall({ body, cwdValue }) {
    const library = config.libraries.find(candidate => candidate.id === body.libraryId)
    if (library === undefined) {
      return failure(404, 'library-not-found', `Unknown library "${body.libraryId}".`)
    }
    const loaded = await loadLibraryEntry({
      library,
      relPath: body.relPath,
      maxSkillBytes: config.maxSkillBytes,
    })
    if (!loaded.ok) {
      if (loaded.code === 'invalid-library-skill') {
        return {
          status: 422,
          payload: {
            ok: false,
            error: { code: loaded.code, message: loaded.message },
            errors: loaded.errors ?? [],
          },
        }
      }
      const status = loaded.code === 'not-found' ? 404
        : loaded.code === 'library-too-large' ? 413
          : 400
      return failure(status, loaded.code, loaded.message)
    }
    const source = loaded.entry
    const { roots, skills } = await scanSkills({ config, cwd: cwdValue })
    const root = roots.find(candidate => candidate.writable === true)
    if (root === undefined) return failure(500, 'internal', 'No writable root is configured.')

    const sameName = skills.filter(skill => skill.valid === true && skill.name === source.name)
    const installed = sameName.find(skill => skill.writable === true)
    const shadowing = sameName.filter(skill => skill.writable !== true)
    const identicalReadOnly = installed === undefined
      ? shadowing.find(skill => (
        skill.kind === source.kind
        && skill.sha256 === source.sha256
        && (skill.resourcesDigest ?? undefined) === (source.resourcesDigest ?? undefined)
      ))
      : undefined
    if (identicalReadOnly !== undefined) {
      return mutationFailure(new MutationError(
        'already-installed',
        `This library skill is already available read-only from ${identicalReadOnly.rootLabel}.`,
        { rootId: identicalReadOnly.rootId, relPath: identicalReadOnly.relPath },
      ))
    }
    const overwrite = body.overwrite === true
    const force = body.force === true
    const expectedSha256 = typeof body.expectedSha256 === 'string' ? body.expectedSha256 : undefined
    /** @type {import('./validate.js').Conflict[]} */
    const warnings = [...(loaded.warnings ?? [])]

    if (installed !== undefined) {
      if (installed.kind === source.kind
        && installed.sha256 === source.sha256
        && (installed.resourcesDigest ?? undefined) === (source.resourcesDigest ?? undefined)) {
        return mutationFailure(new MutationError('already-installed', 'This library skill is already installed.'))
      }
      if (!overwrite) {
        return mutationFailure(new MutationError(
          'overwrite-required',
          'Replacing an installed skill requires overwrite: true and its expected sha256.',
        ))
      }
      if (expectedSha256 === undefined || expectedSha256 === '') {
        return mutationFailure(new MutationError('stale', 'expectedSha256 is required to update an installed skill.'))
      }
      if (expectedSha256 !== installed.sha256) {
        return mutationFailure(new MutationError('stale', 'The installed copy changed on disk since it was read; refresh and try again.'))
      }
    }

    if (shadowing.length > 0) {
      const conflict = computeLibraryConflict(
        source.name,
        [...shadowing]
          .sort((left, right) => left.rank - right.rank)
          .map(conflictEntry),
      )
      if (!force) {
        return {
          status: 409,
          payload: {
            ok: false,
            error: { code: 'duplicate-name', message: conflict.message, details: { conflicts: [conflict] } },
            conflicts: [conflict],
          },
        }
      }
      warnings.push(conflict)
    }

    if (installed === undefined) {
      const alias = skills.find(skill => (
        skill.writable === true
        && skill.entryName === source.name
        && skill.kind !== source.kind
      ))
      if (alias !== undefined) {
        const conflict = /** @type {import('./validate.js').Conflict} */ ({
          code: 'alias-collision',
          severity: 'error',
          name: source.name,
          message: `A ${alias.kind} entry "${alias.relPath}" already claims this skill name in the writable root.`,
          entries: [conflictEntry(alias)],
        })
        if (!force) {
          return {
            status: 409,
            payload: {
              ok: false,
              error: { code: 'alias-collision', message: conflict.message, details: { conflicts: [conflict] } },
              conflicts: [conflict],
            },
          }
        }
        warnings.push(conflict)
      }
    }

    const others = skills.filter(skill => (
      skill.name !== source.name
      && (installed === undefined || !(skill.rootId === installed.rootId && skill.relPath === installed.relPath))
    ))
    warnings.push(...overlapWarningsForCandidate({
      name: source.name,
      description: source.description,
      entry: undefined,
      skills: others,
    }))

    let installedResult
    try {
      installedResult = await installSkill({
        root,
        source: {
          kind: source.kind,
          name: source.name,
          content: source.content,
          ...source.bundleDir === undefined ? {} : { bundleDir: source.bundleDir },
        },
        installed,
        overwrite,
        expectedSha256,
      })
    } catch (error) {
      return mutationFailure(error)
    }
    const fresh = await scanSkills({ config, cwd: cwdValue })
    const entry = fresh.skills.find(candidate => (
      candidate.rootId === root.id && candidate.relPath === installedResult.relPath
    ))
    if (entry === undefined) {
      return failure(500, 'internal', 'The skill was installed but could not be re-read from disk.')
    }
    return {
      __success: true,
      entry,
      libraryId: library.id,
      libraryRelPath: source.relPath,
      warnings,
      scannedNames: scannedNameSet(fresh.skills),
      roots: fresh.roots,
    }
  }

  /** @param {{ url: URL, body: unknown }} request */
  async function installRoute({ url, body }) {
    if (!isPlainObject(body)) return failure(400, 'bad-request', 'A JSON object body is required.')
    if (typeof body.libraryId !== 'string' || body.libraryId === '') {
      return failure(400, 'bad-request', 'libraryId is required.')
    }
    if (typeof body.relPath !== 'string' || body.relPath === '') {
      return failure(400, 'bad-request', 'relPath is required.')
    }
    for (const field of ['overwrite', 'force']) {
      if (body[field] !== undefined && typeof body[field] !== 'boolean') {
        return failure(400, 'bad-request', `${field} must be a boolean.`)
      }
    }
    if (body.expectedSha256 !== undefined && typeof body.expectedSha256 !== 'string') {
      return failure(400, 'bad-request', 'expectedSha256 must be a string.')
    }
    const cwd = readCwd(url, body)
    if (cwd.error !== undefined) return failure(400, 'bad-request', cwd.error)
    const result = await serializeMutation(async () => {
      return performInstall({ body, cwdValue: cwd.value })
    })
    if (result.__success !== true) return result
    const registry = await probeRegistry({
      name: result.entry.name,
      expectVisible: true,
      cwd: cwd.value,
      scannedNames: result.scannedNames,
      roots: result.roots,
    })
    return {
      status: 200,
      payload: {
        ok: true,
        skill: result.entry,
        library: { id: result.libraryId, relPath: result.libraryRelPath },
        registry,
        warnings: result.warnings,
      },
    }
  }

  /** @param {{ url: URL, body: unknown }} request */
  async function installBatchRoute({ url, body }) {
    if (!isPlainObject(body)) return failure(400, 'bad-request', 'A JSON object body is required.')
    if (typeof body.libraryId !== 'string' || body.libraryId === '') return failure(400, 'bad-request', 'libraryId is required.')
    if (!Array.isArray(body.items) || body.items.length === 0) return failure(400, 'bad-request', 'items must be a non-empty array.')
    if (body.items.length > 100) return failure(400, 'bad-request', 'items must contain at most 100 entries.')
    for (const [index, item] of body.items.entries()) {
      if (!isPlainObject(item)) return failure(400, 'bad-request', `items[${index}] must be an object.`)
      if (typeof item.relPath !== 'string' || item.relPath === '') return failure(400, 'bad-request', `items[${index}].relPath is required.`)
      for (const field of ['overwrite', 'force']) {
        if (item[field] !== undefined && typeof item[field] !== 'boolean') {
          return failure(400, 'bad-request', `items[${index}].${field} must be a boolean.`)
        }
      }
      if (item.expectedSha256 !== undefined && typeof item.expectedSha256 !== 'string') {
        return failure(400, 'bad-request', `items[${index}].expectedSha256 must be a string.`)
      }
    }
    const cwd = readCwd(url, body)
    if (cwd.error !== undefined) return failure(400, 'bad-request', cwd.error)
    const library = config.libraries.find(candidate => candidate.id === body.libraryId)
    if (library === undefined) return failure(404, 'library-not-found', `Unknown library "${body.libraryId}".`)
    const outcome = await serializeMutation(async () => {
      const results = []
      let lastSuccess
      for (const item of body.items) {
        const itemBody = {
          libraryId: body.libraryId,
          relPath: item.relPath,
          ...item.overwrite === undefined ? {} : { overwrite: item.overwrite },
          ...item.force === undefined ? {} : { force: item.force },
          ...item.expectedSha256 === undefined ? {} : { expectedSha256: item.expectedSha256 },
        }
        const result = await performInstall({ body: itemBody, cwdValue: cwd.value })
        if (result.__success === true) {
          lastSuccess = result
          results.push({ relPath: item.relPath, ok: true, skill: result.entry, warnings: result.warnings })
        } else {
          results.push({
            relPath: item.relPath,
            ok: false,
            status: result.status,
            error: result.payload?.error ?? { code: 'failed', message: 'Install failed.' },
            ...result.payload?.conflicts === undefined ? {} : { conflicts: result.payload.conflicts },
            ...result.payload?.warnings === undefined ? {} : { warnings: result.payload.warnings },
          })
        }
      }
      return { results, lastSuccess }
    })
    const registry = outcome.lastSuccess === undefined
      ? null
      : await probeRegistry({
          name: outcome.lastSuccess.entry.name,
          expectVisible: true,
          cwd: cwd.value,
          scannedNames: outcome.lastSuccess.scannedNames,
          roots: outcome.lastSuccess.roots,
        })
    return {
      status: 200,
      payload: {
        ok: true,
        library: { id: library.id, label: library.label },
        results: outcome.results,
        registry,
      },
    }
  }
  /**
   * Find one scanned root and entry for a resource request.
   * @param {string} rootId
   * @param {string} relPath
   * @param {string | undefined} cwdValue
   * @returns {Promise<{ root: import('./roots.js').SkillRoot, entry: import('./scan.js').SkillEntry } | { error: ReturnType<typeof failure> }>}
   */
  async function findScannedEntry(rootId, relPath, cwdValue) {
    const { roots, skills } = await scanSkills({ config, cwd: cwdValue })
    const root = roots.find(candidate => candidate.id === rootId)
    if (root === undefined) return { error: failure(404, 'not-found', `Unknown root "${rootId}".`) }
    const entry = skills.find(candidate => candidate.rootId === rootId && candidate.relPath === relPath)
    if (entry === undefined) return { error: failure(404, 'not-found', 'No scanned skill exists at this rootId and relPath.') }
    return { root, entry }
  }

  /** @param {{ url: URL }} request */
  async function resourceRoute({ url }) {
    const rootId = url.searchParams.get('rootId')
    const relPath = url.searchParams.get('relPath')
    const file = url.searchParams.get('file')
    if (rootId === null || rootId === '' || relPath === null || relPath === '' || file === null || file === '') {
      return failure(400, 'bad-request', 'rootId, relPath, and file are required query parameters.')
    }
    const cwd = readCwd(url)
    if (cwd.error !== undefined) return failure(400, 'bad-request', cwd.error)
    const located = await findScannedEntry(rootId, relPath, cwd.value)
    if ('error' in located) return located.error
    if (located.entry.kind !== 'bundle') return failure(422, 'invalid-path', 'Only bundle skills have resources.')
    try {
      const resource = await readBundleResource({
        root: located.root,
        relPath,
        file,
        maxBytes: config.maxSkillBytes,
      })
      return { status: 200, payload: { ok: true, resource } }
    } catch (error) {
      return mutationFailure(error)
    }
  }

  /** @param {{ url: URL, body: unknown }} request */
  async function resourceSaveRoute({ url, body }) {
    if (!isPlainObject(body)) return failure(400, 'bad-request', 'A JSON object body is required.')
    if (typeof body.rootId !== 'string' || body.rootId === '') return failure(400, 'bad-request', 'rootId is required.')
    if (typeof body.relPath !== 'string' || body.relPath === '') return failure(400, 'bad-request', 'relPath is required.')
    if (typeof body.file !== 'string' || body.file === '') return failure(400, 'bad-request', 'file is required.')
    if (typeof body.content !== 'string') return failure(400, 'bad-request', 'content must be a string.')
    if (body.expectedSha256 !== undefined && typeof body.expectedSha256 !== 'string') {
      return failure(400, 'bad-request', 'expectedSha256 must be a string.')
    }
    const cwd = readCwd(url, body)
    if (cwd.error !== undefined) return failure(400, 'bad-request', cwd.error)
    return serializeMutation(async () => {
      const located = await findScannedEntry(body.rootId, body.relPath, cwd.value)
      if ('error' in located) return located.error
      if (!located.root.writable) return failure(422, 'root-not-writable', `Root "${located.root.label}" is read-only.`)
      if (located.entry.kind !== 'bundle') return failure(422, 'invalid-path', 'Only bundle skills have resources.')
      try {
        const resource = await writeBundleResource({
          root: located.root,
          relPath: body.relPath,
          file: body.file,
          content: body.content,
          expectedSha256: typeof body.expectedSha256 === 'string' ? body.expectedSha256 : undefined,
          maxBytes: config.maxSkillBytes,
        })
        return { status: 200, payload: { ok: true, resource } }
      } catch (error) {
        return mutationFailure(error)
      }
    })
  }

  /** @param {{ url: URL, body: unknown }} request */
  async function resourceDeleteRoute({ url, body }) {
    if (!isPlainObject(body)) return failure(400, 'bad-request', 'A JSON object body is required.')
    if (typeof body.rootId !== 'string' || body.rootId === '') return failure(400, 'bad-request', 'rootId is required.')
    if (typeof body.relPath !== 'string' || body.relPath === '') return failure(400, 'bad-request', 'relPath is required.')
    if (typeof body.file !== 'string' || body.file === '') return failure(400, 'bad-request', 'file is required.')
    if (body.expectedSha256 !== undefined && typeof body.expectedSha256 !== 'string') {
      return failure(400, 'bad-request', 'expectedSha256 must be a string.')
    }
    const cwd = readCwd(url, body)
    if (cwd.error !== undefined) return failure(400, 'bad-request', cwd.error)
    return serializeMutation(async () => {
      const located = await findScannedEntry(body.rootId, body.relPath, cwd.value)
      if ('error' in located) return located.error
      if (!located.root.writable) return failure(422, 'root-not-writable', `Root "${located.root.label}" is read-only.`)
      if (located.entry.kind !== 'bundle') return failure(422, 'invalid-path', 'Only bundle skills have resources.')
      try {
        const removed = await deleteBundleResource({
          root: located.root,
          relPath: body.relPath,
          file: body.file,
          expectedSha256: typeof body.expectedSha256 === 'string' ? body.expectedSha256 : undefined,
        })
        return { status: 200, payload: { ok: true, removed } }
      } catch (error) {
        return mutationFailure(error)
      }
    })
  }
  /** @param {{ url: URL }} request */
  async function librarySkillRoute({ url }) {
    const libraryId = url.searchParams.get('libraryId')
    const relPath = url.searchParams.get('relPath')
    if (libraryId === null || libraryId === '' || relPath === null || relPath === '') {
      return failure(400, 'bad-request', 'libraryId and relPath are required query parameters.')
    }
    const cwd = readCwd(url)
    if (cwd.error !== undefined) return failure(400, 'bad-request', cwd.error)
    const library = config.libraries.find(candidate => candidate.id === libraryId)
    if (library === undefined) return failure(404, 'library-not-found', `Unknown library "${libraryId}".`)
    const loaded = await loadLibraryEntry({
      library,
      relPath,
      maxSkillBytes: config.maxSkillBytes,
    })
    if (!loaded.ok) {
      if (loaded.code === 'invalid-library-skill') {
        return {
          status: 422,
          payload: {
            ok: false,
            error: { code: loaded.code, message: loaded.message },
            errors: loaded.errors ?? [],
          },
        }
      }
      const status = loaded.code === 'not-found' ? 404
        : loaded.code === 'library-too-large' ? 413
          : 400
      return failure(status, loaded.code, loaded.message)
    }
    const entry = loaded.entry
    return {
      status: 200,
      payload: {
        ok: true,
        library: { id: library.id, label: library.label, relPath },
        entry: {
          name: entry.name,
          description: entry.description,
          ...entry.whenToUse === undefined ? {} : { whenToUse: entry.whenToUse },
          modelInvocable: entry.modelInvocable,
          userInvocable: entry.userInvocable,
          kind: entry.kind,
          relPath: entry.relPath,
          sha256: entry.sha256,
          ...entry.resourcesDigest === undefined ? {} : { resourcesDigest: entry.resourcesDigest },
          ...entry.bundle === undefined ? {} : { bundle: entry.bundle },
          content: entry.content.toString('utf8'),
        },
      },
    }
  }
  /** @param {{ url: URL }} request */
  async function trashRoute({ url }) {
    const cwd = readCwd(url)
    if (cwd.error !== undefined) return failure(400, 'bad-request', cwd.error)
    return { status: 200, payload: { ok: true, entries: await listTrash(config.writableRoot) } }
  }

  /** @param {{ url: URL, body: unknown }} request */
  async function restoreRoute({ url, body }) {
    if (!isPlainObject(body)) return failure(400, 'bad-request', 'A JSON object body is required.')
    if (typeof body.id !== 'string' || body.id === '') return failure(400, 'bad-request', 'id is required.')
    if (body.overwrite !== undefined && typeof body.overwrite !== 'boolean') {
      return failure(400, 'bad-request', 'overwrite must be a boolean.')
    }
    if (body.expectedSha256 !== undefined && typeof body.expectedSha256 !== 'string') {
      return failure(400, 'bad-request', 'expectedSha256 must be a string.')
    }
    const cwd = readCwd(url, body)
    if (cwd.error !== undefined) return failure(400, 'bad-request', cwd.error)
    const roots = await resolveRoots(config, cwd.value)
    const root = roots.find(candidate => candidate.writable === true)
    if (root === undefined) return failure(500, 'internal', 'No writable root is configured.')
    let restored
    try {
      restored = await serializeMutation(() => restoreSkill({
        root,
        id: body.id,
        overwrite: body.overwrite === true,
        expectedSha256: typeof body.expectedSha256 === 'string' ? body.expectedSha256 : '',
      }))
    } catch (error) {
      return mutationFailure(error)
    }
    return { status: 200, payload: { ok: true, restored } }
  }
  /**
   * Report the latest published npm release beside the running package for the
   * My Plugins version card. The probe caches a successful answer for five
   * minutes; `?refresh=1` (Check again) asks the registry again. Registry
   * failures become a status value so the Plugin page shows a retryable
   * message instead of an HTTP error.
   * @param {{ url: URL }} request
   */
  async function versionRoute({ url }) {
    try {
      const result = await versionProbe(url.searchParams.get('refresh') === '1')
      return { status: 200, payload: { ok: true, ...result } }
    } catch {
      return {
        status: 200,
        payload: {
          ok: true,
          name: versionInfo.name,
          current: typeof versionInfo.current === 'function' ? versionInfo.current() : versionInfo.current,
          latest: null,
          status: 'unreachable',
          registry: null,
          npmUrl: `https://www.npmjs.com/package/${versionInfo.name}`,
          releaseUrl: `${versionInfo.repository}/releases/latest`,
          checkedAt: Date.now(),
        },
      }
    }
  }
  /** @param {{ url: URL }} request */
  async function healthRoute({ url }) {
    const cwd = readCwd(url)
    const roots = await resolveRoots(config, cwd.error === undefined ? cwd.value : undefined)
    return {
      status: 200,
      payload: {
        ok: true,
        name: 'dsh-skills-studio',
        version: STATE_VERSION,
        generatedAt: new Date().toISOString(),
        writableRoot: config.writableRoot,
        agentsHome: config.agentsHome,
        dshHome: config.dshHome,
        roots,
        libraries: config.libraries.map(library => ({
          id: library.id,
          label: library.label,
          path: library.path,
        })),
      },
    }
  }

  /**
   * The structural part of a validation outcome: where the draft would land.
   * @param {Awaited<ReturnType<typeof validateDraft>>} draft
   */
  function draftPayload(draft) {
    return {
      action: draft.action,
      root: draft.root === undefined ? null : {
        id: draft.root.id,
        label: draft.root.label,
        path: draft.root.path,
        scope: draft.root.scope,
        rank: draft.root.rank,
        writable: draft.root.writable,
        exists: draft.root.exists,
      },
      kind: draft.kind ?? null,
      relPath: draft.relPath ?? null,
      targetPath: draft.targetPath ?? null,
      name: draft.name,
      modelInvocable: draft.modelInvocable,
      userInvocable: draft.userInvocable,
      bodyBytes: Buffer.byteLength(draft.body, 'utf8'),
    }
  }

  /**
   * Shape a validation-only response: always HTTP 200 for a well-formed
   * request; `ok` tells the caller whether the draft could be saved without
   * forcing, while the arrays carry the detail.
   * @param {Awaited<ReturnType<typeof validateDraft>>} draft
   */
  function validateOutcome(draft) {
    const blocking = draft.conflicts.filter(conflict => conflict.severity === 'error')
    const clean = draft.errors.length === 0 && blocking.length === 0
    return {
      ok: clean,
      valid: clean,
      ...draftPayload(draft),
      errors: draft.errors,
      conflicts: blocking,
      warnings: draft.warnings,
    }
  }

  /**
   * Turn a validated draft into either the success decision or the failure
   * response for `/save`. Success is a 200 carrying the arrays the client
   * renders from.
   * @param {Awaited<ReturnType<typeof validateDraft>>} draft
   * @param {boolean} force
   */
  function validationResult(draft, force) {
    const blocking = draft.conflicts.filter(conflict => conflict.severity === 'error')
    if (draft.errors.length > 0) {
      return {
        status: 422,
        payload: {
          ok: false,
          error: {
            code: 'validation-failed',
            message: `${draft.errors.length} validation error${draft.errors.length === 1 ? '' : 's'}.`,
          },
          errors: draft.errors,
          conflicts: blocking,
          warnings: draft.warnings,
        },
      }
    }
    const nonBypassable = blocking.filter(conflict => !FORCE_BYPASSABLE_CODES.has(conflict.code))
    if ((blocking.length > 0 && !force) || nonBypassable.length > 0) {
      return {
        status: 409,
        payload: {
          ok: false,
          error: {
            code: 'conflict',
            message: (blocking.length > 0 ? blocking : nonBypassable)[0]?.message ?? 'Saving would create a conflicting skill.',
          },
          errors: [],
          conflicts: blocking,
          warnings: draft.warnings,
        },
      }
    }
    return {
      status: 200,
      payload: {
        ok: true,
        valid: true,
        ...draftPayload(draft),
        errors: [],
        conflicts: blocking,
        warnings: draft.warnings,
      },
    }
  }

  // ------------------------------------------------------------------------
  // Dispatch and transport
  // ------------------------------------------------------------------------

  /**
   * Route one already-parsed request. This is the in-process surface the HTTP
   * handler and the tests drive; it performs no transport or session checks,
   * because it has no socket, headers, or cookie. Every request that arrives
   * over HTTP passes `handler` first, which is where both guards live.
   * @param {{ method?: string, url?: string, body?: unknown }} request
   * @returns {Promise<{ status: number, headers: Record<string, string>, payload: object }>}
   */
  async function handle(request) {
    const method = String(request?.method ?? 'GET').toUpperCase()
    let url
    try {
      url = new URL(request?.url ?? '/', 'http://localhost')
    } catch {
      return failure(400, 'bad-request', 'Malformed request URL.')
    }
    const route = knownRoutes.get(url.pathname)
    if (route === undefined) {
      return failure(404, 'not-found', `Unknown endpoint "${url.pathname}".`)
    }
    if (!route.methods.includes(method)) {
      return {
        ...failure(405, 'method-not-allowed', `${method} is not allowed for ${url.pathname}.`),
        headers: { allow: route.methods.join(', ') },
      }
    }
    let body = request?.body
    if (method === 'POST') {
      if (typeof body === 'string' || Buffer.isBuffer(body)) {
        try {
          body = JSON.parse(body.toString())
        } catch {
          return failure(400, 'bad-request', 'Request body must be valid JSON.')
        }
      }
    }
    try {
      const result = await /** @type {(request: { url: URL, body: unknown }) => Promise<{ status: number, headers?: Record<string, string>, payload: object }>} */ (route.run)({ url, body })
      return { ...result, headers: result.headers ?? {} }
    } catch (error) {
      if (error instanceof MutationError) return mutationFailure(error)
      return failure(500, 'internal', errorMessage(error))
    }
  }

  /**
   * Node HTTP handler. Owns the full response lifecycle and never rejects.
   * @param {import('node:http').IncomingMessage} req
   * @param {import('node:http').ServerResponse} res
   * @param {object} [peer] the Peer the Web server admitted for this route
   * @returns {Promise<void>}
   */
  async function handler(req, res, peer) {
    let result
    try {
      const method = String(req.method ?? 'GET').toUpperCase()
      let url
      try {
        url = new URL(String(req.url ?? '/'), 'http://localhost')
      } catch {
        result = failure(400, 'bad-request', 'Malformed request URL.')
      }
      if (result === undefined) {
        const route = knownRoutes.get(url.pathname)
        if (route === undefined) {
          result = failure(404, 'not-found', `Unknown endpoint "${url.pathname}".`)
        } else if (!route.methods.includes(method)) {
          result = {
            ...failure(405, 'method-not-allowed', `${method} is not allowed for ${url.pathname}.`),
            headers: { allow: route.methods.join(', ') },
          }
        } else if (method === 'POST') {
          // Transport-level guards: reject a cross-site or unauthenticated
          // mutation before reading (or buffering) its body. Authorization
          // (session + trust) comes from the carrier's admission on DSH 0.3+
          // or the Connection service on older hosts; `handle()` stays
          // transport-agnostic.
          const denied = validateMutationRequest(req)
            ?? requireSession(req, url.pathname, peer)
          if (denied !== undefined) {
            result = denied
          } else {
            const read = await readJsonBody(req, BODY_LIMIT_BYTES)
            if (read.ok) {
              result = await handle({ method, url: url.pathname + url.search, body: read.value })
            } else {
              result = read.result
            }
          }
        } else {
          // Reads carry no client marker, so the session is their whole fence:
          // an unauthenticated or rebound caller must not reach the inventory
          // or the instruction file contents.
          const denied = requireSession(req, url.pathname, peer)
          result = denied === undefined
            ? await handle({ method, url: url.pathname + url.search })
            : denied
        }
      }
    } catch (error) {
      result = error instanceof MutationError
        ? mutationFailure(error)
        : failure(500, 'internal', errorMessage(error))
    }
    writeResponse(res, /** @type {{ status: number, headers?: Record<string, string>, payload: object }} */ (result))
  }

  return { handler, handle, prefix: API_PREFIX }
}

/**
 * Own package identity for the plugin-page version check. Values supplied by
 * the host entry (`index.js`) win; otherwise they are read from this package's
 * manifest so a direct `createApi` test still reports the real version.
 * @param {{ name?: unknown, current?: unknown, repository?: unknown } | undefined} supplied
 * @returns {{ name: string, current: string | (() => string), repository: string }}
 */
function resolveVersionInfo(supplied) {
  let fallback = { name: 'dsh-skills-studio', version: '0.0.0' }
  try {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
    if (typeof pkg.name === 'string' && pkg.name !== '') fallback = { ...fallback, name: pkg.name }
    if (typeof pkg.version === 'string' && pkg.version !== '') fallback = { ...fallback, version: pkg.version }
  } catch {
    // A missing manifest still leaves a usable identity for the status card.
  }
  const pick = (value, other) => typeof value === 'string' && value !== '' ? value : other
  const pickCurrent = (value, other) => typeof value === 'string' && value !== ''
    ? value
    : typeof value === 'function' ? value : other
  return {
    name: pick(supplied?.name, fallback.name),
    current: pickCurrent(supplied?.current, fallback.version),
    repository: pick(supplied?.repository, REPOSITORY_URL).replace(/\/+$/, ''),
  }
}

/**
 * Read one request header from a Node header bag or a `Headers` object.
 * @param {{ headers?: unknown }} req
 * @param {string} name lower-case header name
 * @returns {string | undefined}
 */
function headerValue(req, name) {
  const headers = req?.headers
  if (headers === undefined || headers === null) return undefined
  /** @type {unknown} */
  let raw
  if (typeof (/** @type {{ get?: unknown }} */ (headers).get) === 'function') {
    raw = /** @type {{ get: (name: string) => string | null }} */ (headers).get(name)
  } else if (typeof headers === 'object') {
    raw = /** @type {Record<string, unknown>} */ (headers)[name]
  }
  if (typeof raw === 'string') return raw
  if (Array.isArray(raw) && raw.length > 0) return String(raw[0])
  return undefined
}

/**
 * Transport guard for mutating routes: require the plugin's client marker and
 * a JSON content type, and reject an Origin that does not match the request
 * Host. Together with the session admission in `requireSession`, this keeps a
 * cross-site page from driving the API; the marker alone only proves a caller
 * could set a custom header, which is why carrier admission (DSH 0.3+) or the
 * Connection service — not this guard — is the load-bearing identity check.
 * @param {import('node:http').IncomingMessage} req
 * @returns {{ status: number, headers: Record<string, string>, payload: object } | undefined}
 */
function validateMutationRequest(req) {
  if (headerValue(req, CLIENT_MARKER_HEADER) !== CLIENT_MARKER_VALUE) {
    return failure(
      403,
      'forbidden',
      `Mutating requests must carry "${CLIENT_MARKER_HEADER}: ${CLIENT_MARKER_VALUE}".`,
    )
  }
  const origin = headerValue(req, 'origin')
  if (origin !== undefined && origin !== '') {
    /** @type {string} */
    let originHost
    try {
      originHost = new URL(origin).host.toLowerCase()
    } catch {
      return failure(403, 'forbidden', 'Mutating request rejected: malformed Origin header.')
    }
    const host = headerValue(req, 'host')
    if (host === undefined || host.toLowerCase() !== originHost) {
      return failure(403, 'forbidden', 'Mutating request rejected: cross-origin request.')
    }
  }
  const contentType = (headerValue(req, 'content-type') ?? '').split(';', 1)[0].trim().toLowerCase()
  if (contentType !== 'application/json') {
    return failure(
      415,
      'unsupported-media-type',
      'Mutating requests must use content-type application/json.',
    )
  }
  return undefined
}

/**
 * Read and JSON-parse a request body with a hard byte cap.
 * @param {import('node:http').IncomingMessage | AsyncIterable<Buffer|string>} req
 * @param {number} limit
 * @returns {Promise<{ ok: true, value: unknown } | { ok: false, result: { status: number, headers: Record<string, string>, payload: object } }>}
 */
async function readJsonBody(req, limit) {
  const chunks = []
  let total = 0
  try {
    for await (const chunk of /** @type {AsyncIterable<Buffer|string>} */ (req)) {
      const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
      total += buffer.length
      if (total > limit) {
        return {
          ok: false,
          result: failure(413, 'body-too-large', `Request body exceeds the ${limit}-byte limit.`),
        }
      }
      chunks.push(buffer)
    }
  } catch {
    return { ok: false, result: failure(400, 'bad-request', 'Could not read the request body.') }
  }
  const text = Buffer.concat(chunks).toString('utf8').trim()
  if (text === '') {
    return { ok: false, result: failure(400, 'bad-request', 'A JSON object body is required.') }
  }
  try {
    return { ok: true, value: JSON.parse(text) }
  } catch {
    return { ok: false, result: failure(400, 'bad-request', 'Request body must be valid JSON.') }
  }
}

/**
 * Write one JSON response with the plugin's fixed headers.
 * @param {import('node:http').ServerResponse} res
 * @param {{ status: number, headers?: Record<string, string>, payload: object }} result
 */
function writeResponse(res, result) {
  const headers = {
    'cache-control': 'no-store',
    'content-type': 'application/json; charset=utf-8',
    'x-content-type-options': 'nosniff',
    ...result.headers,
  }
  let body
  try {
    body = JSON.stringify(result.payload)
  } catch (error) {
    body = JSON.stringify({
      ok: false,
      error: { code: 'internal', message: `Could not serialize the response: ${errorMessage(error)}` },
    })
  }
  try {
    res.writeHead(result.status, headers)
    res.end(body)
  } catch {
    try {
      res.destroy()
    } catch {
      // The socket is already gone; nothing else to do.
    }
  }
}

/**
 * @param {number} status
 * @param {string} code
 * @param {string} message
 * @returns {{ status: number, headers: Record<string, string>, payload: { ok: false, error: { code: string, message: string } } }}
 */
function failure(status, code, message) {
  return { status, headers: {}, payload: { ok: false, error: { code, message } } }
}

/** @type {Record<string, number>} */
const MUTATION_STATUS = {
  'not-found': 404,
  'library-not-found': 404,
  stale: 409,
  'target-exists': 409,
  'already-installed': 409,
  'overwrite-required': 409,
  'duplicate-name': 409,
  'alias-collision': 409,
  'invalid-path': 400,
  'symlink-target': 400,
  'read-only': 422,
  'sha-required': 422,
  'invalid-library-skill': 422,
  'symlink-source': 422,
  'resource-too-large': 413,
  'not-text': 422,
  'body-too-large': 413,
  'library-too-large': 413,
  'permission-denied': 500,
  'filesystem-unavailable': 500,
  internal: 500,
}

/**
 * @param {unknown} error
 * @returns {{ status: number, headers: Record<string, string>, payload: object }}
 */
function mutationFailure(error) {
  const known = error instanceof MutationError ? error : new MutationError('internal', errorMessage(error))
  const status = MUTATION_STATUS[known.code] ?? 500
  return {
    status,
    headers: {},
    payload: {
      ok: false,
      error: {
        code: known.code,
        message: known.message,
        ...known.details === undefined ? {} : { details: known.details },
      },
    },
  }
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** @param {unknown} error @returns {string} */
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

/** @param {number} ms @returns {Promise<void>} */
function sleep(ms) {
  return new Promise(resolvePromise => setTimeout(resolvePromise, ms))
}
