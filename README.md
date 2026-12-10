# dsh-skills-studio

[![tests](https://github.com/Stijnus/dsh-skills-studio/actions/workflows/test.yml/badge.svg)](https://github.com/Stijnus/dsh-skills-studio/actions/workflows/test.yml) [![npm version](https://img.shields.io/npm/v/dsh-skills-studio.svg)](https://www.npmjs.com/package/dsh-skills-studio)

A **Skills** page for DeepSeek Harness Settings (formerly known as `dsh-skills-manager`; GitHub redirects): see every installed agent skill, see what
the registry actually serves to agents, add or edit skills on disk, and block conflicting
saves before they happen.

![Skills settings page](verify/screenshots/ui-installed-light.png)

## What it adds

- **Installed** — every skill discovered in the local DSH skill roots, grouped per root:
  project `.dsh/skills` / `.agents/skills`, custom dirs, `~/.dsh/skills`, `~/.agents/skills`.
  Rows show name, description, bundle vs flat, invocation flags, rank and shadowing; entries
  in the writable root (`~/.agents/skills` by default) have **Edit** and **Delete**.
- **Available** — skills from configured skill-pack **libraries** (Install / Update /
  Installed), plus read-only skills that plugin bundles contribute to the live registry
  ("From plugins").
- **Add / Edit** — a real form (name, description, when-to-use, invocation flags, body) that
  writes `<root>/<name>/SKILL.md` or `<root>/<name>.md` atomically, with optimistic
  concurrency (`expectedSha256`) so an external edit is never silently overwritten.
- **Conflicts before save** — duplicate names across roots, flat-vs-bundle alias collisions
  and description-trigger overlap are detected *before* writing; blocking conflicts return
  409 and the UI explains why. "Force save" is offered only for name shadowing, never for
  invalid fields or stale files.
- **Live proof agents can see it** — after every mutation the host asks `ctx.skills` what the
  registry serves and reports a three-state result: `visible: true` ("Saved · agents can see
  it now"), `visible: false` while a polling deadline is missed, or `checked: false` when the
  host-scope registry view cannot see the per-session filesystem provider at all (the real
  desktop composition). In the last case the UI says the host cannot verify the session
  catalog from here instead of claiming a false negative; the shipped filesystem provider
  watches the written root and surfaces the change to agents on their next step.

No model calls, no network, no shell. File writes are restricted to the configured writable
root, with path/symlink containment and 256 KiB skill / 1 MiB request caps.

## Screenshots

All captures come from an isolated scratch DSH 0.2.1-rc.5 instance with a copy of the 49-entry
user skill root plus the deepseek-stack libraries; the app's theme is the only difference in
the dark frame. Image files live in [`verify/screenshots/`](verify/screenshots/).

| Light | Dark |
|---|---|
| ![Installed skills — light theme](verify/screenshots/ui-installed-light.png) | ![Installed skills — dark theme](verify/screenshots/ui-installed-dark.png) |

| Available tab (libraries + "From plugins") | Add / edit editor with live validation |
|---|---|
| ![Available tab: skill libraries and plugin-provided skills](verify/screenshots/ui-available-light.png) | ![Add skill form with live validation](verify/screenshots/ui-add-form-light.png) |

| Duplicate name blocked before saving | Host-scope catalog note (desktop topology) |
|---|---|
| ![Editor showing blocking duplicate-name conflict; Save disabled](verify/screenshots/ui-duplicate-blocked-light.png) | ![Available tab with plugin rows and the host-scope explanation note](verify/screenshots/ui-available-hostscope-light.png) |

More verification images (saved state, delete confirmation, dark Available tab) are in the same
directory; the raw evidence and harnesses are described in
[`SKILLS-VERIFICATION.md`](SKILLS-VERIFICATION.md).

## Install

### From npm (registry)

```bash
# latest release
dsh plugin --profile <profile> add dsh-skills-studio

# pin a version
dsh plugin --profile <profile> add dsh-skills-studio@0.2.3
```

The project and its npm package are both **`dsh-skills-studio`**. It is independent of the two
third-party plugins that share the older name: the scoped
[`@michengai/dsh-skills-manager`](https://github.com/MichengAI/dsh-skills-manager) and the
unrelated unscoped `dsh-skills-manager`; this project publishes under neither. The
`@stijnus/...` scope was retired before publication. GitHub and local-link installs remain
available below.

Compatibility: tested on DSH `0.2.1-rc.5` (the E2E captures) and running on `0.2.2-rc.5`.
`dsh.compatibility.dsh` accepts `0.2.1-rc.5` through `0.2.2.x`; **0.2.3 alphas are deliberately
not claimed** until the plugin has been exercised against one.

### Local development (web profile, isolated)

```bash
git clone https://github.com/Stijnus/dsh-skills-studio.git
cd dsh-skills-studio
DSH_HOME=/tmp/dsh-skills-dev dsh plugin --profile web add link:$PWD
DSH_HOME=/tmp/dsh-skills-dev dsh --profile web --port 53999 --no-open
```

Or install straight from this repository into an existing profile:

```bash
# latest main
dsh plugin --profile <profile> add github:Stijnus/dsh-skills-studio

# pin a released version (recommended for stable installs) — see the Releases page
dsh plugin --profile <profile> add github:Stijnus/dsh-skills-studio#v0.2.3
```

Releases are tagged `vX.Y.Z` ([Releases](https://github.com/Stijnus/dsh-skills-studio/releases)). Replacing a package with a new version needs a restart, not just a profile reload; see [Upgrading from 0.1.x](#upgrading-from-01x-and-dsh-skills-manager).

> **name note:** earlier releases of this project used the name `dsh-skills-manager`; it is now
> `dsh-skills-studio` and GitHub redirects the old URL. This project is **not** affiliated with
> [`@michengai/dsh-skills-manager`](https://github.com/MichengAI/dsh-skills-manager), a separate,
> popular third-party plugin with a much broader cross-agent feature set, nor with the unrelated
> unscoped `dsh-skills-manager` npm package. No `@stijnus/...` npm name was ever published.

Overlay config for an isolated run (agents home, writable root and libraries):

```yaml
# skills-studio.overlay.yml — pass with --patch
- id: skills-studio
  config:
    agentsHome: /tmp/dsh-skills-dev/agents
    writableRoot: /tmp/dsh-skills-dev/managed-skills
    libraries:
      - id: deepseek-stack
        label: deepseek-stack
        path: /absolute/path/to/ds-stack/skills
      - id: deepseek-stack-aliases
        label: deepseek-stack aliases
        path: /absolute/path/to/ds-stack/aliases
```

### Desktop app

Use **Settings → Plugins → install bundle** with this directory as the target (the Desktop
shell performs the package operation and recomposes the app). After installation the
**Skills** section appears in Settings immediately; a restart is only needed if the shell
reports `restart-required`.

The live install on this machine declares the bundle properly: `dsh-skills-studio` is a
`link:` dependency in the desktop profile's `package.json` and appears in
`dsh.profile.bundles`, so the plugin manager reports it as installed — Discover shows
**Installed** for it instead of an Install button — and pnpm keeps the symlink across
later installs. The profile patch supplies the row's config (`libraries`) as a
`- id: skills-studio` override of the bundle's own `insert` row, so the row is not
duplicated (see [SKILLS-VERIFICATION.md](SKILLS-VERIFICATION.md) §4 for the original
hand-managed history). DSH's profile HMR loads both halves into the running app without a
restart.

A hand-managed `node_modules` symlink alone does not count as installed: the market reads
`dependencies` from the profile manifest, not `node_modules`, so a plugin that is only
linked and inserted by a patch row still shows **Install** in Discover. Declare it with
`dsh plugin --profile desktop add link:<this directory>` to make it an owned install.

## Upgrading from 0.1.x (and `dsh-skills-manager`)

0.2.0 finishes the rename and is intentionally breaking. The bundle row id, the Cordis plugin
name, the HTTP prefix and the health name all changed:

| | 0.1.x | 0.2.0 |
|---|---|---|
| bundle row id | `skills-manager` | `skills-studio` |
| HTTP prefix | `/skills-manager/api` | `/skills-studio/api` |
| health name | `dsh-skills-manager` | `dsh-skills-studio` |
| client module id | `skills-manager-client` | `skills-studio-client` |

Profile patches are keyed by row id. An override written for the old row (for example
`- id: skills-manager` with `libraries` or `writableRoot`) is reported as
`patch: entry "skills-manager" not found` and dropped, so the plugin falls back to defaults.

1. Remove the old install (skip if you never installed it):
   `dsh plugin --profile <profile> remove @stijnus/dsh-skills-manager`, or whichever spec you
   used (`dsh-skills-manager`, `link:…`). For a hand-managed profile, delete the old
   `node_modules/dsh-skills-manager` link and its `- insert:` row.
2. Rename the row in every profile/overlay patch that configures this plugin: `id: skills-manager`
   → `id: skills-studio`, `name: 'dsh-skills-manager'` → `name: 'dsh-skills-studio'`, keeping
   the `config` block (`libraries`, `writableRoot`, `agentsHome`, `customSkillDirs`).
3. Install 0.2.0 and restart the app; a replaced JavaScript package is loaded fresh on restart.
4. Confirm the composed config: `dsh --profile <profile> --dump-config` should show exactly one
   `skills-studio` row with your libraries and writable root.
5. Update direct API consumers to `/skills-studio/api/...` and expect
   `name: "dsh-skills-studio"` from `/health`. Reload any Settings tab left open across the
   upgrade — its old client still calls the old prefix.

## Configuration

All fields optional. Config is validated at apply time; a malformed value throws instead of
silently defaulting.

| Field | Default | Meaning |
|---|---|---|
| `agentsHome` | `$DSH_AGENTS_HOME` or `~/.agents` | User agent config root; `skills/` is the writable root by default |
| `dshHome` | `$DSH_HOME` or `~/.dsh` | Harness config root; its `skills/` is scanned read-only |
| `writableRoot` | `<agentsHome>/skills` | The only root this plugin may write to |
| `includeUserDshRoot` | `true` | Scan `<dshHome>/skills` |
| `includeProjectRoots` | `true` | Scan project roots when the API call supplies `cwd` |
| `customSkillDirs` | `[]` | Extra read-only skill roots (rank 300) |
| `libraries` | `[]` | Installable skill packs: `{ id?, label?, path }` |
| `maxSkillBytes` | `262144` | Instruction-file / body size cap |

Deepseek-stack note: `libraries` pointing at `ds-stack/skills` and `ds-stack/aliases` makes
the 29 bundle skills and 6 gesture aliases visible in Available, with Installed/Update status
computed against the writable root. Because the aliases are flat files, install them as a
separate library entry.

## HTTP API (host half, same origin)

Prefix `/skills-studio/api`, JSON, `cache-control: no-store`. Breaking in 0.2.0: the prefix
moved from `/skills-manager/api` (see
[Upgrading from 0.1.x](#upgrading-from-01x-and-dsh-skills-manager)).

| Method + path | Purpose |
|---|---|
| `GET /state?cwd=` | roots, installed skills, libraries with installed/update/available status, live registry catalog, conflicts, stats |
| `GET /skill?rootId=&relPath=` | one skill with its full instruction text |
| `POST /validate` | dry-run field validation + conflicts/warnings for a create/update draft |
| `POST /save` | create/update (atomic write, optimistic sha, registry visibility probe) |
| `POST /delete` | remove an entry from a writable root (expected sha required) |
| `POST /install` | copy a library skill into the writable root (update requires overwrite + expected sha) |
| `GET /health` | liveness + resolved roots (session required) |

Mutating routes (`/validate`, `/save`, `/delete`, `/install`) are guarded twice,
before the body is read. They require the shipped client's
`x-dsh-skills-studio: 1` header and `content-type: application/json`, and reject
an `Origin` whose host differs from the request `Host` (`403`; `415` for a
non-JSON content type). They also require an **authenticated Harness session**:
the host asks the web client's Connection service (`ctx.connection.requestRejection`)
to verify the signed browser cookie or `/connect` credential behind the request.
A missing or expired credential answers `401 session-required`; a request that
fails the Host/Origin trust fence answers `403`; a profile that mounts no web
client cannot authenticate anything and answers `503 session-unavailable`
instead of accepting an unauthenticated write. The marker alone stops a
cross-site page (`fetch` with a custom header forces a CORS preflight the
handler never answers); the session is what proves the caller is the signed-in
Harness user.

The two GET routes that return skill data (`/state`, `/skill`) require the same
session. They carry no marker or content type, so the session is their whole
fence — without it a rebound origin could list every installed skill and dump
each instruction file. `/health` requires the same session too, because it
resolves and returns the profile paths. The plugin serves no unauthenticated
endpoint.

The full request/response contract, conflict rules and write format are in
[`CONTRACT.md`](CONTRACT.md).

## Verification

- Host logic: `node --test` → 109 tests, no dependencies, temp dirs only.
- Session authentication (0.2.4): verified against a real scratch `dsh web`
  instance and a real Chrome page — unauthenticated POST → `401 session-required`
  with no file written, token-exchanged browser cookie → save/delete succeed,
  cookie replayed against another authority → `401`; reads were still open in that
  build and now require the same session. Evidence:
  [`SKILLS-VERIFICATION.md`](SKILLS-VERIFICATION.md) (session-authentication addendum).
- Independent end-to-end verification (0.1.1 build, pre-rename): 61/61 host API assertions
  against a real scratch DSH instance, 28/28 real-browser GUI assertions
  (add/edit/delete/install, duplicate blocked before save, a11y, light+dark), desktop delivery
  proven live (HMR, no restart), and the 49-entry installed-skills invariant re-audited:
  [`SKILLS-VERIFICATION.md`](SKILLS-VERIFICATION.md). The 0.2.0 rename changes identifiers
  only; it was re-checked with unit and syntax tests (105/105), not re-run through the E2E
  harnesses.
- Baseline audit of the installed skill roots and the deepseek-stack pack:
  [`SKILLS-AUDIT.md`](SKILLS-AUDIT.md).

## Known limitations

- Discovery is one level deep per root, matching the shipped filesystem provider
  (`<root>/<name>/SKILL.md`, `<root>/<name>.md`); nested skill trees are not discovered.
- Project roots need a `cwd`: the page forwards one when the client's optional `sessions`
  service exposes a session workspace, and otherwise shows the user-scope roots it can resolve
  on its own. Root discovery itself is one level deep, matching the shipped provider.
- The registry visibility probe reports what the host-scope `ctx.skills` view serves. In the
  real desktop composition the local filesystem provider lives in the per-session agent preset
  layer, so the probe truthfully returns `checked:false` and the UI says the session catalog
  cannot be verified from here; the provider's watcher still surfaces the change to agents on
  their next step. A provider that never watches its root would need its own invalidation.
- The plugin never edits files it does not own: deletions are limited to scanned entries
  under the writable root and require the exact sha256 the UI read.
