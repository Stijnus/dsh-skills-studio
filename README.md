# dsh-skills-studio

[![npm](https://img.shields.io/npm/v/dsh-skills-studio)](https://www.npmjs.com/package/dsh-skills-studio)
[![tests](https://github.com/Stijnus/dsh-skills-studio/actions/workflows/test.yml/badge.svg)](https://github.com/Stijnus/dsh-skills-studio/actions/workflows/test.yml)
[![license](https://img.shields.io/npm/l/dsh-skills-studio)](LICENSE)
[![topic](https://img.shields.io/badge/topic-dsh--plugin-blue)](https://github.com/topics/dsh-plugin)

A **Skills** page for DeepSeek Harness Settings: every installed agent skill per
discovery root, what the registry actually serves to agents, installs from skill
libraries, and an editor that writes real `SKILL.md` files on disk. Conflicting
saves are blocked before they touch the filesystem. Writes stay inside one
configured root; no model calls, no shell, and no network except the optional
npm version check on the plugin page.

**Current release: [latest on npm](https://www.npmjs.com/package/dsh-skills-studio)** · [Install](#install) · [Upgrade from 0.1.x](#upgrading-from-01x-and-dsh-skills-manager)

- **Installed** — every skill discovered in the local DSH skill roots, grouped
  per root and sorted by rank. Rows show name, description, bundle vs flat,
  invocation flags, rank, Served/Winner/Shadowed/Alias badges and every
  validation error. Every row opens a read-only **View**; writable rows get
  **Edit** and **Delete**, and shadowed writable copies get **Delete shadowed
  copy**. Toolbar controls filter by shadowed, served, invalid, writable or
  root, sort by name or last-modified, and search name, description,
  `whenToUse` and root labels.
- **Available** — skills from configured skill-pack **libraries** with
  **Install**, **Update**, **Installed** and **invalid** status, plus read-only
  skills that plugin bundles contribute to the live registry under **From
  plugins**. Invalid entries show their errors and cannot be installed.
  Checkboxes drive **Install selected** and **Update all** through one batch
  request with per-item results.
- **Update preview** — the Update confirmation shows a bounded line diff, flat/
  bundle format changes, and which resource files are added, removed or changed
  before the installed copy is replaced.
- **Reversible changes** — deletes, in-place updates, install replacements and
  restores archive the previous bytes under `.skills-studio/trash/` (50-entry
  cap). **Trash and previous versions** restores a copy when absent, or
  replaces the current copy after a sha check and archives that copy too.
- **Bundle contents** — a **Bundle contents** disclosure lists the files, byte
  size, skipped symlinks/hidden/special files and truncation flag of a bundle
  before install.
- **Bundle resources** — the edit form lists, reads, edits, creates and deletes
  text resources under `references/`, `scripts/` and `assets/` with per-file
  sha checks; `SKILL.md` stays exclusive to the instruction editor.
- **Quality lints** — deterministic warnings for empty bodies, disabled
  invocation, missing resource references and unused bundle resources.
- **Add / Edit** — a real form for name, description, when-to-use, invocation
  flags and body. It writes `<root>/<name>/SKILL.md` or `<root>/<name>.md`
  atomically with `expectedSha256`, so an external edit is never silently
  overwritten.
- **Conflicts before save** — duplicate names across roots, flat-vs-bundle
  alias collisions and description overlap are detected *before* writing.
  Blocking conflicts return 409 and the page explains why. **Force save** is
  offered only for name shadowing, never for invalid fields or stale files.
- **Live proof agents can see it** — after each mutation the host asks
  `ctx.skills` what the registry serves and reports `visible: true` ("Saved ·
  agents can see it now"), `visible: false` after a polling deadline, or
  `checked: false` when the host-scope view cannot see the per-session
  filesystem provider.
- **My Plugins page** — the same Skills page is also mounted on **My Plugins →
  Skills → Settings** (`plugins.bundle.config`), and the right-hand version
  rail adds a **Latest release** card below the native Current version / Code
  source / Package name facts. It compares the running `0.3.0` with the latest
  npm release, shows **Up to date** / update available / ahead / not published /
  unreachable, and **Check again** bypasses the five-minute cache.

## Demo

![Skills Studio: installed, available, add/edit, and conflict blocking](https://raw.githubusercontent.com/Stijnus/dsh-skills-studio/main/docs/demo.gif?v=0.2.7)

<sub>Captured UI states, animated · installed, available, add/edit, and conflict blocking.</sub>

[Install](#install) · [Usage](#usage) · [How it works](#how-it-works) · [Changelog](CHANGELOG.md)

## Quick start

```sh
dsh plugin --profile web add dsh-skills-studio
```

Restart the Harness (or refresh the Web UI). A **Skills** section appears in
Settings.

<sub>More from this suite: [Moodboard](https://github.com/Stijnus/dsh-moodboard) · [Composer Predictions](https://github.com/Stijnus/dsh-composer-predictions) · [Workspace Status](https://github.com/Stijnus/dsh-workspace-status) · [Workspace Studio](https://github.com/Stijnus/dsh-workspace-studio) · [Prompt Rewrite](https://github.com/Stijnus/dsh-prompt-rewrite) · [Snippets](https://github.com/Stijnus/dsh-composer-snippets) · [Rev Eng](https://github.com/Stijnus/dsh-rev-eng)</sub>

<sub>⭐ If this saves you a step, a star helps the next DSH user find it.</sub>

## Install

Requires Harness `>=0.4.0-rc.1 <0.5.0-0` and Node `>=22`. Verified on
`0.4.0-rc.1`.

### From npm

```bash
# latest release
dsh plugin --profile <profile> add dsh-skills-studio

# pin a version
dsh plugin --profile <profile> add dsh-skills-studio@0.3.0
```

The package is unscoped `dsh-skills-studio`. It is independent of the two
third-party packages that share the older name: the scoped
[`@michengai/dsh-skills-manager`](https://github.com/MichengAI/dsh-skills-manager)
and the unrelated unscoped `dsh-skills-manager`; it publishes under neither.

### From a local checkout

```bash
git clone https://github.com/Stijnus/dsh-skills-studio.git
cd dsh-skills-studio
DSH_HOME=/tmp/dsh-skills-dev dsh plugin --profile web add link:$PWD
DSH_HOME=/tmp/dsh-skills-dev dsh --profile web --port 53999 --no-open
```

A linked checkout is picked up when the profile recomposes. Replacing a
published package needs a restart, not just a profile reload; see
[Upgrading](#upgrading-from-01x-and-dsh-skills-manager).

### Desktop app

Use **Settings → Plugins → install bundle** with this directory as the target.
The shell performs the package operation and recomposes the app, so the
**Skills** section appears immediately; restart only when the shell reports
`restart-required`.

Declare a linked checkout with
`dsh plugin --profile desktop add link:<this directory>`. The market reads
`dependencies` from the profile manifest, not `node_modules`, so a hand-managed
symlink alone still shows **Install** in Discover. Supply `libraries` with an
`- id: skills-studio` patch override so the bundle's own row is not duplicated.

### From the market index

Add the suite index to Discover (**Plugins → Discover → Index sources**):

```
https://raw.githubusercontent.com/Stijnus/dsh-skills-studio/main/market-index.json
```

It pins `dsh-skills-studio` at 0.3.0 under **Skills**.

## Upgrading from 0.1.x (and `dsh-skills-manager`)

0.2.0 finished the rename and is intentionally breaking. The bundle row id, the
Cordis plugin name, the HTTP prefix and the health name all changed:

| | 0.1.x | 0.2.0 |
|---|---|---|
| bundle row id | `skills-manager` | `skills-studio` |
| HTTP prefix | `/skills-manager/api` | `/skills-studio/api` |
| health name | `dsh-skills-manager` | `dsh-skills-studio` |
| client module id | `skills-manager-client` | `skills-studio-client` |

Profile patches are keyed by row id. An override written for the old row (for
example `- id: skills-manager` with `libraries` or `writableRoot`) is reported
as `patch: entry "skills-manager" not found` and dropped, so the plugin falls
back to defaults.

1. Remove the old install (skip if you never installed it):
   `dsh plugin --profile <profile> remove @stijnus/dsh-skills-manager`, or
   whichever spec you used (`dsh-skills-manager`, `link:…`). For a hand-managed
   profile, delete the old `node_modules` link and its `- insert:` row.
2. Rename the row in every patch that configures this plugin:
   `id: skills-manager` → `id: skills-studio` and `name: 'dsh-skills-manager'` →
   `name: 'dsh-skills-studio'`, keeping the `config` block (`libraries`,
   `writableRoot`, `agentsHome`, `customSkillDirs`).
3. Install 0.3.0 and restart the app; a replaced JavaScript package is loaded
   fresh on restart.
4. Confirm the composed config: `dsh --profile <profile> --dump-config` should
   show exactly one `skills-studio` row with your libraries and writable root.
5. Update direct API consumers to `/skills-studio/api/...` and expect
   `name: "dsh-skills-studio"` from `/health`. Reload any Settings tab left open
   across the upgrade — its old client still calls the old prefix.

## Usage

1. Open **Settings → Skills**.
2. The stat strip counts **Installed**, **Available** and **Conflicts**. The
   search box matches name, description, `whenToUse` and root labels; the
   segmented control switches between **Installed** and **Available**. Each
   tab has its own filter and sort controls.
3. On **Installed**, **View** opens any skill read-only (including read-only
   roots and invalid entries). Use **Edit** or **Delete** on a writable row;
   **Delete** confirms in place before moving the entry to the trash.
4. Open **Trash and previous versions** to restore a deleted or replaced copy.
   If the same path still exists, the restore asks before replacing it and
   archives the current copy first.
5. On **Available**, use **Install** on a library skill, or **Update** to preview
   the diff and then replace the installed copy. Select checkboxes to **Install
   selected**, or use **Update all** to update every outdated entry in one
   batch.
6. In **Bundle contents**, review the files a bundle ships before installing.
7. Use **Add skill** to open the editor. Nothing is written until **Save**
   succeeds; validation runs as you type. On bundle edits, the **Bundle
   resources** panel edits resource files with the same sha protection.
8. **My Plugins → Skills → Settings** shows the same page, with a **Latest
   release** card in the right-hand rail. **Check again** asks the npm registry
   (five-minute cache) and never updates a linked local checkout.

The page is one settings section, not a dialog. Groups carry an eyebrow label
per root, and each row shows a monogram tile, a two-line description and small
`bundle`/`flat` and `model`/`user` badges. Conflicts appear in a banner above
the list; the editor adds a **Blocking conflicts** panel and keeps **Save**
disabled until the draft is valid. A successful save reports "Saved · agents can
see it now" or explains that the host cannot observe the session catalog.

## How it works

- **Host half** — `index.js` registers the `/skills-studio` prefix route and
  normalizes config at load time, so a malformed row fails loudly. `src/scan.js`
  discovers skills one level deep per root and computes library status;
  `src/validate.js` owns field and conflict rules; `src/mutate.js` writes
  atomically with path containment, symlink rejection and a serialized mutation
  chain. `src/api.js` serves the JSON routes, the registry probe and the
  `GET /skills-studio/version` check backed by `lib/version-check.js` (npm
  registry with npmmirror fallback, 8 s timeout, five-minute cache).
- **Client half** — `client.js` registers the `settings` section (id `skills`,
  order 40), fetches `/state` on mount and after every mutation, and debounces
  draft validation by 350 ms. Every POST sends `content-type: application/json`
  plus `x-dsh-skills-studio: 1` with same-origin credentials and rides the
  browser's signed Harness session cookie. An `error.code` of
  `session-required` tells the page to ask for a reload and sign-in. The same
  component is registered as `plugins.bundle.config`; `plugins.bundle.settings`
  mounts the **Latest release** card into the native
  `[data-plugin-detail="dsh-skills-studio"] [data-package-info]` rail through a
  react-dom portal, so no duplicate version card is added to the main column.
- **Registry probe** — after create, update, install or delete the host asks
  `ctx.skills.list({ cwd })` for up to 2 seconds (polling every 50 ms). It
  reports `{ checked, visible, ... }` and never fails the request over a missed
  visibility deadline. In the real desktop composition the local filesystem
  provider lives in the per-session agent preset layer, so the host-scope view
  truthfully returns `checked: false` instead of claiming a false negative.

### HTTP API

Prefix `/skills-studio/api`, JSON, `cache-control: no-store`, body cap 1 MiB.
The prefix moved from `/skills-manager/api` in 0.2.0, and there is no
unauthenticated endpoint.

| Method + path | Purpose |
|---|---|
| `GET /state?cwd=` | Roots, installed skills, libraries with installed/update/available/invalid status, live registry catalog, conflicts, effective resolution (`resolution`), trash (`trash`), stats |
| `GET /skill?rootId=&relPath=` | One skill with its full instruction text |
| `POST /validate` | Dry-run field validation plus conflicts and warnings for a create/update draft. A well-formed but invalid draft answers `200` with `ok:false` |
| `POST /save` | Create or update, with an atomic write, optimistic sha and the registry visibility probe |
| `POST /delete` | Remove an entry from a writable root (expected sha required) |
| `POST /install` | Copy a library skill into the writable root (update requires `overwrite` plus expected sha) |
| `POST /install-batch` | Install/update up to 100 library entries in one serialized mutation with per-item results |
| `GET /library/skill?libraryId=&relPath=` | Read-only library entry: content, bundle metadata and resource digest |
| `GET /trash` | Trash manifests for the writable root, newest first |
| `POST /restore` | Restore a trash entry; replacing an existing copy needs `overwrite` plus its expected sha |
| `GET /resource?rootId=&relPath=&file=` | Read one bundle resource (text only, bounded) |
| `POST /resource-save` | Create or update a bundle resource (existing files need `expectedSha256`) |
| `POST /resource-delete` | Delete a bundle resource after the expected sha matches |
| `GET /health` | Liveness, state version and resolved roots (session required) |

The plugin-page version check is served at `GET /skills-studio/version` (also
session/owner required; `?refresh=1` bypasses the cache). It answers with
`{ ok, name, current, latest, status, registry, npmUrl, releaseUrl, checkedAt }`
where `status` is `up-to-date`, `update-available`, `ahead`, `unpublished`,
`unreachable` or `unknown`. Registry failures still answer `200` with a status
instead of an HTTP error so the card can offer a retry.

Mutating routes are guarded before the body is read: they require the shipped
client's `x-dsh-skills-studio: 1` header and `content-type: application/json`,
and reject a cross-host `Origin` (`403`; `415` for a non-JSON type). They also
require an **authenticated Harness session**. On DSH 0.3+ the web server admits
the named route at the carrier and hands the handler the signed-in Peer, so the
plugin checks nothing further. On older hosts the plugin asks the web client's
Connection service (`ctx.connection.requestRejection`), which verifies the
signed browser cookie or `/connect` credential. A missing or expired credential
answers `401 session-required`; a failed trust fence answers `403`; a profile
that can authenticate neither answers `503 session-unavailable` instead of
accepting the write. `/state`, `/skill` (0.2.6) and `/health` (0.2.7) require the
same session.

The full request/response contract, conflict rules and write format are in
[`CONTRACT.md`](CONTRACT.md).

## Configuration

All fields are optional. Config is validated at apply time; a malformed value
throws instead of silently defaulting.

```yaml
- id: skills-studio
  name: dsh-skills-studio
  config:
    agentsHome: "~/.agents"           # default: $DSH_AGENTS_HOME or ~/.agents
    dshHome: "~/.dsh"                 # default: $DSH_HOME or ~/.dsh
    writableRoot: "~/.agents/skills"  # default: <agentsHome>/skills; only writable root
    includeUserDshRoot: true          # scan <dshHome>/skills read-only
    includeProjectRoots: true         # scan project roots when a cwd is supplied
    customSkillDirs: []               # extra read-only roots, rank 300
    libraries:
      - id: deepseek-stack
        label: deepseek-stack
        path: /absolute/path/to/ds-stack/skills
      - id: deepseek-stack-aliases
        label: deepseek-stack aliases
        path: /absolute/path/to/ds-stack/aliases
    maxSkillBytes: 262144             # instruction body cap
```

Only the writable root is ever written; pointing `writableRoot` elsewhere adds
a **My skills** root. `customSkillDirs` roots are read-only at rank 300. The
deepseek-stack example makes 29 bundle skills and 6 flat alias files visible in
**Available**, with installed/update status computed against the writable root;
being flat files, the aliases need their own library entry.

## Privacy and limits

- Everything runs locally: no model calls, no network connection, no shell
  command; the plugin only reads and writes skill files. The optional version
  check on the My Plugins page is the one outbound request: `GET` to the npm
  registry (npmmirror fallback) for `dsh-skills-studio/latest`, cached five
  minutes.
- Writes stay inside the configured writable root. Path traversal, absolute
  `relPath` values, backslashes, NUL bytes and symlinks are rejected; skill
  bodies are capped at 256 KiB and request bodies at 1 MiB.
- Deletions are limited to scanned entries under the writable root and require
  the exact sha256 the UI read, so an externally changed file is refused as
  `stale` instead of removed.
- Discovery is one level deep per root, matching the shipped filesystem
  provider; nested skill trees are not discovered. Project roots also need a
  `cwd`, forwarded from the optional `sessions` service when available; without
  one they are skipped.
- The visibility probe reports what the host-scope `ctx.skills` view serves. In
  the desktop composition it returns `checked: false` and the UI says the
  session catalog cannot be verified from here; the provider's watcher still
  surfaces the change on the agent's next step.
- The HTTP surface requires an authenticated Harness session. DSH 0.3+ enforces
  it at the carrier; older hosts check Connection, and a profile that can do
  neither refuses the request with `503 session-unavailable`.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `patch: entry "skills-manager" not found` | Profile patch still targets the 0.1.x row id | Rename the row to `skills-studio` and keep its `config` block |
| `401 session-required` | Expired or missing Harness session cookie | Reload the page and sign in again; the plugin never accepts unauthenticated writes |
| `503 session-unavailable` | The profile can authenticate neither at the carrier nor through Connection | Install the plugin in a profile with the web client, or use the desktop app |
| `409` with a duplicate-name or alias-collision conflict | The same skill name would shadow another root | Pick a unique name, or tick **force save** only to accept shadowing; field errors can never be forced |
| `409 stale` on save or delete | The file changed after the editor read it | Refresh, reopen the entry, and apply your edit to the current text |
| Discover shows **Install** for a linked checkout | The profile manifest does not declare the package | Run `dsh plugin --profile desktop add link:<directory>` |
| Save succeeds but the page says the catalog cannot be verified | The host-scope registry view cannot see the session's filesystem provider | Not an error; agents pick the change up on their next step |

## Verification

- Host and client logic: `node --test` → 168 tests, no dependencies, temp dirs only.
- Session authentication (0.2.4): verified on a scratch `dsh web` instance and
  a real Chrome page — an unauthenticated POST gets `401 session-required` with
  no file written, a token-exchanged cookie saves and deletes, and a cookie
  replayed against another authority gets `401`. Reads and `/health` require the
  same session since 0.2.6 and 0.2.7. Evidence:
  [SKILLS-VERIFICATION.md](https://github.com/Stijnus/dsh-skills-studio/blob/main/SKILLS-VERIFICATION.md).
- Independent end-to-end verification (0.1.1, pre-rename): 61/61 host API
  assertions against a scratch DSH instance, 28/28 browser GUI assertions
  (add/edit/delete/install, duplicate blocked before save, a11y, light and
  dark), and live desktop delivery with HMR and no restart. The 0.2.0 rename
  changes identifiers only and was re-checked with unit and syntax tests
  (105/105), not re-run through the E2E harnesses.
- Current browser regression (2027-01-01): `verify/e2e-ui-regression.cjs` → **22/22**
  assertions in real Chrome against scratch `dsh web` instances, covering the
  read-only/invalid viewer, resolution badges and filters, sort and search, bundle
  contents preflight, resource authoring, trash/restore, update diff preview,
  **Update all** and selected batch installs, stale-save **Reload from disk**,
  focus restoration, add/delete/update/install, search-empty with and without
  libraries, and clean console/page errors. Evidence:
  [`verify/raw/e2e-ui-regression-final.json`](verify/raw/e2e-ui-regression-final.json).
- Baseline audit: [SKILLS-AUDIT.md](https://github.com/Stijnus/dsh-skills-studio/blob/main/SKILLS-AUDIT.md).
- Feature proposals: [FEATURE-IDEAS.md](FEATURE-IDEAS.md).

## Development

```bash
node --test
npm run check
```

`npm run check` runs `node --check` on both halves, `lib/version-check.js` and
every file in `src/`. The tests cover config normalization, root resolution,
frontmatter round-trips, scanning, validation and conflicts, atomic mutations,
path traversal, API routing against fake registries, version compare / probe /
route, and the My Plugins slot plus right-rail portal; they write only under
`os.tmpdir()` and never touch `~/.agents` or a real profile. For an isolated
manual run, install the checkout with `link:$PWD` under a throwaway `DSH_HOME`
(see [From a local checkout](#from-a-local-checkout)) and pass the overlay config
with `--patch`. Releases are tagged `vX.Y.Z`; `prepublishOnly` checks both halves
and runs the tests before publishing.

## Feature ideas

The ten prioritized proposals in [FEATURE-IDEAS.md](FEATURE-IDEAS.md) are implemented; the document records the status of each.

## Uninstall

Remove the bundle and restart the Harness:

```bash
dsh plugin --profile <profile> remove dsh-skills-studio
```

Also drop any `- id: skills-studio` override from your profile patch. The plugin
ships no uninstall hook, so skill files it wrote stay in the writable root.

## Changelog

See [CHANGELOG.md](https://github.com/Stijnus/dsh-skills-studio/blob/main/CHANGELOG.md).

## Contributing

Issues and pull requests are welcome. For bug reports, include your Harness
version, plugin version, the Settings state you were looking at, and steps to
reproduce; omit private skill text and anything from your profile you do not
want to share.

## More DSH plugins by Stijnus

Install any of these the same way: `dsh plugin add <name>`.

| Plugin | What it does |
| --- | --- |
| [`dsh-composer-predictions`](https://github.com/Stijnus/dsh-composer-predictions) | Tab autocomplete in the composer: next-message ghost text, inline draft continuation, candidate cycling. |
| [`dsh-composer-snippets`](https://github.com/Stijnus/dsh-composer-snippets) | Reusable prompt, command and example snippets, inserted from the `/` menu or a trigger word. |
| [`dsh-prompt-rewrite`](https://github.com/Stijnus/dsh-prompt-rewrite) | Rewrites the composer draft into a structured prompt, with a preview before it replaces anything. |
| [`dsh-workspace-studio`](https://github.com/Stijnus/dsh-workspace-studio) | Collapsible sidebar sections, a background AI organizer, and conversation moves between workspaces. |
| [`dsh-workspace-status`](https://github.com/Stijnus/dsh-workspace-status) | Status marks on workspace rows, a pinned-conversation section, and pinned-only notifications. |
| [`dsh-skills-studio`](https://github.com/Stijnus/dsh-skills-studio) | A Skills page in Settings: inspect what the registry serves, install, edit and validate `SKILL.md` files. |
| [`dsh-rev-eng`](https://github.com/Stijnus/dsh-rev-eng) | The REA and BAMA agent skill packs for reverse engineering apps and building native Mac apps. |
| [`dsh-moodboard`](https://github.com/Stijnus/dsh-moodboard) | Visual reference boards and pinned style guides the agent reads before it generates or restyles UI. |
| [`dsh-ds-kanban`](https://github.com/Stijnus/dsh-ds-kanban) | A live Kanban board over the sessions, goals and subagents Harness already tracks. |
| [`dsh-local-router`](https://github.com/Stijnus/dsh-local-router) | Local-first provider routing: cloud by default, a local model only when a rule matches. |

## License

MIT
