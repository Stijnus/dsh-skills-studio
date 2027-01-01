# Changelog

Entries for releases before 0.2.3 are on the
[GitHub Releases](https://github.com/Stijnus/dsh-skills-studio/releases) page.

## Unreleased

## 0.3.2 — 2027-01-01

### Fixed

- **My Plugins → Latest release:** the Host version route now reads the installed
  `package.json` version on every request instead of the version captured when the
  Host module loaded, and a cached npm answer re-evaluates the status when that
  version changes. A version bump in a linked checkout — or a release published
  without reloading the plugin — no longer shows **Update available** for a copy
  that is already current.

## 0.3.1 — 2027-01-01

### Added

- **My Plugins page**: the existing Skills settings component is now also
  registered as `plugins.bundle.config` for `dsh-skills-studio`, so **My Plugins →
  Skills → Settings** shows the real settings page instead of no tab.
- **Version rail card**: `plugins.bundle.settings` portals a **Latest release**
  card into the right-hand `[data-package-info]` rail below the native Current
  version / Code source / Package name facts. It shows the npm status (up to
  date / update available / ahead / not published / unreachable), last checked
  time and latest version, with **Check again** and no duplicate version card in
  the main column. Copy added to both the en and zh dictionaries.
- **Host version check**: `GET /skills-studio/version` (owner/session required)
  backed by the dependency-free `lib/version-check.js` helper; npm registry with
  npmmirror fallback, 8 s timeout, five-minute cache and `?refresh=1` bypass.
  `lib` is now included in the published `files`.
- Tests for version compare / probe / route, slot registration, the right-rail
  portal and every version state.

## 0.3.0 — 2027-01-01

### Added

- **Read-only viewer**: every scanned skill (read-only roots and invalid entries
  included) opens a **View** card with frontmatter chips, `whenToUse`, all
  validation errors, path, size, mtime and SHA-256. Oversized reads keep the
  explicit 413 message.
- **Effective load resolution**: `/state.resolution` reports duplicate winners,
  shadowed copies, alias groups, and `servedIds` when the catalog covers the
  local roots (`null` when coverage is unknown). Rows show Served/Winner/
  Shadowed/Alias badges, shadowed writable copies get **Delete shadowed copy**,
  and unknown coverage shows a single host-scope note.
- **Trash and restore**: deletes, in-place updates, install replacements and
  restores archive the previous bytes under `<writableRoot>/.skills-studio/trash/`
  with a manifest and a 50-entry retention cap. New `GET /api/trash` and
  `POST /api/restore`; restoring over an existing copy needs its expected sha and
  archives that copy too. The Installed tab adds a **Trash and previous versions**
  card with conflict confirmation.
- **Update preview**: new read-only `GET /api/library/skill`; the Update
  confirmation renders a bounded line diff, flat↔bundle format changes and the
  list of added/removed/changed resource files before replacing the copy.
- **Invalid library rows**: `scanLibraries` now emits invalid entries with
  `status:"invalid"`, `valid:false` and their errors; they are excluded from
  stats counts and can never be installed. Installed rows render every error.
- **Bundle metadata and preflight**: scanned bundle entries carry `bundle`
  `{files, bytes, truncated, skipped:{symlinks,special,hidden}}`; the Available
  tab shows resource badges and a **Bundle contents** disclosure listing files,
  sizes, skipped entries and truncation.
- **Bulk installs**: new `POST /api/install-batch` reuses the per-item install
  contract inside one serialized mutation (up to 100 items, per-item
  overwrite/force/expectedSha256) and returns per-item results plus one registry
  probe. The Available tab adds checkboxes, **Install selected**, **Update all**,
  and a per-item failure summary.
- **Toolbar filters and search**: installed and available tabs filter by
  shadowed/served/invalid/writable, root, library and update status; sort by name
  or last-modified; search now covers `whenToUse` and root labels; the query
  persists across tabs. Strings added to both dictionaries.
- **Bundle resource authoring**: new `GET /api/resource`, `POST /api/resource-save`
  and `POST /api/resource-delete` read/create/update/delete UTF-8 resources under
  `references/`, `scripts/`, and `assets/` with containment, symlink, size and
  binary checks, per-file SHA checks, and `SKILL.md` excluded. The editor adds a
  **Bundle resources** panel.
- **Deterministic quality lints**: `validateDraft` adds non-blocking warnings for
  `empty-body`, `all-invocation-disabled`, `missing-resource` and
  `unused-resources`, surfaced through `/api/validate` and the editor.

### Fixed

- Library install/update now compares the bundle shape and a deterministic
  `resourcesDigest` (resources besides `SKILL.md`), so resource-only changes show
  as **Update** and are copied. Bundle updates are staged in a fresh directory and
  swapped in, removing stale resources and converting between flat and bundle when
  a library entry changes shape.
- Install updates re-read the installed `SKILL.md` inside the serialized mutation
  and refuse stale or vanished copies; save and install now keep scan,
  validation, and write in one serialized task so concurrent requests cannot
  create duplicate/alias conflicts.
- Install conflict checks include invalid local alias entries and apply the
  duplicate-name gate to updates. Carrier-admitted requests now require the owner
  principal, and an aborted Peer is refused.
- `deleteSkill` rejects symlinked intermediate directories for nested relPaths;
  skill creation uses a no-clobber link instead of a replacing rename; environment
  path fallbacks are trimmed.
- Frontmatter parsing decodes the full JSON escape set (including control
  characters), body line endings are normalized to LF, and the editor strips
  BOM/`...`-closed frontmatter correctly. The copied parser in `dsh-claude-skills`
  received the same fix.
- Interrupted bundle swaps now leave a recoverable hidden `.name.old-<hex>`
  backup that startup and every mutation restore when the canonical path is
  missing. Oversized instruction files hash at most `HARD_READ_LIMIT` bytes plus
  size/mtime, and delete/update/install verify the same bounded digest instead of
  reading the whole file.
- The editor offers **Reload from disk** after a stale save, and cancelling an
  inline delete/update confirmation returns focus to its trigger button.
- The Skills page no longer blanks the Available tab on a no-match search when the
  host-scope catalog cannot cover local roots, no longer reopens an editor cancelled
  during loading, blocks Escape during in-flight saves/deletes, clears stale row
  errors and confirmations after reload, resets force-save consent on edits,
  excludes invalid entries from installed/plugin filters, surfaces forced-conflict
  warnings after save/install, retries a forced update with its overwrite + expected
  sha, and follows the main-view session's working-directory projection (with cwd
  fallback and subscription-driven refresh).

### Changed

- Root resolution prefers the canonical project/user row when a custom directory
  points at the same path, so a duplicate custom entry no longer replaces
  `user-agents` metadata and rank.
- Scanning reads roots and entries with bounded parallelism (8 at a time) while
  preserving sorted output, keeping state scans fast with the new resource digest.

## 0.2.9 — 2026-12-29

### Changed

- Support DeepSeek Harness 0.4.0-rc.1: `engines.dsh` now accepts
  `>=0.4.0-rc.1 <0.5.0-0`; the plugin loads on 0.4.0-rc.1.

## 0.2.8 — 2026-12-13

### Fixed

- The Skills page no longer fails with **Could not load skills** on DSH 0.3.
  The 0.3 Web server admits every named route and hands the handler the
  signed-in Peer, replacing the older `Connection.requestRejection()` API the
  plugin called. That call no longer existed, so every route answered
  `503 session-unavailable` and the page showed the error instead of the skill
  list. The handler now accepts the admitted Peer (older hosts keep the
  Connection check), and an unadmitted request still fails closed.

## 0.2.7 — 2026-12-10

### Security

- `GET /health` now requires the same authenticated Harness session as every
  other route. It answered unauthenticated callers with `writableRoot`,
  `agentsHome`, `dshHome`, the resolved root paths and the configured library
  paths; those were the last data the plugin served without a session. The
  plugin now has no unauthenticated endpoint.

## 0.2.6 — 2026-12-10

### Security

- `GET /state` and `GET /skill` now require an **authenticated Harness session**,
  matching the mutation routes since 0.2.4. Both served the full skill inventory
  (names, descriptions, absolute paths) and the text of any instruction file to
  a caller that never passed the Host/Origin fence, so a rebound origin could
  list and dump every installed skill. A refused read gets `401 session-required`,
  `403 forbidden`, or `503 session-unavailable` before a root is scanned or a
  file is opened.
- `/api/health` remains open by design: it returns no skill data.

## 0.2.5 — 2026-12-07

### Changed

- Documentation only; no runtime change. The README "Desktop app" section no
  longer says the profile leaves the package undeclared. It records the actual
  install: a `link:` dependency plus a `dsh.profile.bundles` entry, so the
  plugin market reports it as installed, and a `- id: skills-studio` override
  row that supplies the config without duplicating the bundle's row. It also
  states the rule the mismatch exposed: the market reads the profile
  manifest's `dependencies`, not `node_modules`, so a manually linked plugin
  still shows **Install** until it is declared.

## 0.2.4 — 2026-12-07

### Security

- Skill mutations (`/validate`, `/save`, `/delete`, `/install`) now also require
  an **authenticated Harness session**. The handler asks the web client's
  Connection service (`ctx.connection.requestRejection()`) to apply its
  Host/Origin fence and verify the signed browser cookie (or `/connect` API
  credential) before the body is read. A caller that can forge the client marker
  but holds no session is refused with `401 session-required`; an untrusted
  request gets `403 forbidden`; a profile that mounts no web client answers
  `503 session-unavailable` for mutations instead of writing unauthenticated.
- Verified end to end against a scratch `dsh web` instance: an unauthenticated
  POST is refused with no file written, a token-exchanged browser cookie makes
  save and delete succeed, a cookie bound to another authority is refused, and
  reads stay available.

### Changed

- `README.md` and `CONTRACT.md` document the session requirement, the new error
  codes, and the client's reload hint; the transport guard is now described as
  defence in depth rather than the only boundary.

## 0.2.3 — 2026-12-06

### Security

- Mutating routes (`/validate`, `/save`, `/delete`, `/install`) now require
  `x-dsh-skills-studio: 1` and `content-type: application/json`, and reject an
  `Origin` whose host differs from the request `Host` (`403`/`415`) before the
  body is read. The shipped client sends the marker.

### Changed

- `dsh.compatibility.dsh` and `engines.dsh` now accept `0.2.1-rc.5` through
  `0.2.2.x` under strict semver; 0.2.3 alphas are deliberately excluded until
  the plugin has been verified against one.
- The README name note now names `@michengai/dsh-skills-manager` explicitly as
  a separate, popular third-party plugin, alongside the unrelated unscoped
  `dsh-skills-manager` package.
- `CONTRACT.md` documents the mutation transport guard and the new status
  codes; `SKILLS-VERIFICATION.md` records the hardening evidence.
