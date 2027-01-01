# Feature ideas (prioritized)

Prioritized ideas for dsh-skills-studio, grounded in the current host/client
architecture (no server-side model calls, no shell, no network; only the
configured writable root is written; every route requires the owner Harness
session). Effort: S = small, M = medium, L = large.

## Status — all ten items implemented

Implemented in the 2026-01-01 feature pass, with host, client, and test coverage:

1. Read-only **View** opens every scanned skill (read-only roots and invalid
   entries included) in `SkillViewer` with frontmatter chips, `whenToUse`, all
   errors, path, size, mtime and sha; the 413 response stays explicit.
2. `/state.resolution` projects winners, shadowed copies and alias groups, plus
   `servedIds` when `coversLocalRoots` is true. Rows show Served/Winner/
   Shadowed/Alias badges; shadowed writable copies get **Delete shadowed copy**;
   unknown coverage shows one host-scope note.
3. Deletes, updates and replaced copies are archived under
   `.skills-studio/trash/` (50-entry cap); **Trash and previous versions**
   restores with conflict and stale-sha checks, and restores archive what they
   replace.
4. `GET /api/library/skill` and the **Update** confirmation show a bounded line
   diff, format changes, and resource file changes.
5. Invalid library entries ship as `status:"invalid"` with their errors,
   are excluded from counts and installs, and every installed error is rendered.
6. `bundle` metadata (files, bytes, skipped counts, truncated) powers a
   **Bundle contents** disclosure, resource badges and the update diff.
7. `POST /api/install-batch` returns per-item outcomes; the Available tab adds
   checkboxes, **Install selected**, **Update all**, and a failure summary.
8. Installed/Available toolbars add status, root and library filters, name/
   last-modified sort, and search across `whenToUse` and root labels; the query
   persists across tabs and en/zh strings cover every control.
9. The editor's **Bundle resources** panel lists, reads, edits, creates and
   deletes text resources through atomic, SHA-checked routes.
10. `validateDraft` adds deterministic warnings for empty bodies, disabled
    invocation, missing resource references and unused bundle resources.

See [CONTRACT.md](CONTRACT.md), [CHANGELOG.md](CHANGELOG.md) and
[SKILLS-VERIFICATION.md](SKILLS-VERIFICATION.md) for the exact surfaces and
evidence.

## 1. Read-only skill viewer — S

Let every scanned skill open in a read-only card, including skills in read-only
roots and invalid entries (today only writable rows have Edit). Reuse
`GET /api/skill`, which already serves any scanned root, and render frontmatter
chips, `whenToUse`, all errors, size, mtime, and sha. Risk: keep reads bounded to
scanned entries and make the 413 too-large message clear.

## 2. Effective load resolution — S/M

Show which copy of each name agents actually load: winner, shadowed copies,
alias groups, and registry-served status. Compute alongside `detectConflicts`
in `/state`; match catalog entries by path when `coversLocalRoots` is true, and
show one host-scope note otherwise (never claim 'not served' when coverage is
unknown). Add Served/Shadowed badges and a 'Delete shadowed copy' action. Risk:
minute rank parity with the shipped provider; destructive action needs confirm +
stale-sha + writable checks.

## 3. Trash and restore — M

Make deletes, overwrites, and updates reversible. Before remove/rename in the
mutation layer, move the old bytes into
`<writableRoot>/.skills-studio/trash/<ts>-<rand>/` with a manifest (rootId,
relPath, kind, name, sha, time). Add `GET /api/trash` and `POST /api/restore`
under `serializeMutation` with the same containment/symlink checks; restore only
when the target is absent or the sha confirms. Add a retention cap and a
'Recently deleted / previous versions' card. Risk: disk growth; hidden-dir
visibility; restore conflicts.

## 4. Update diff preview — M

Before replacing an installed copy, show exactly what changes: instruction text
and resource file list (including resource-only and flat↔bundle changes). Add a
read-only `GET /api/library/skill` using `loadLibraryEntry` plus the installed
scan; make the bounded digest walk return resource names. Client renders a
bounded line diff and resource list in the existing Update confirmation. Risk:
first HTTP exposure of library contents (owner-only), payload caps, accessible
diff rendering.

## 5. Surface invalid entries — S

Stop dropping invalid library entries: emit them with `status:"invalid"` and
their errors, excluded from counts and duplicate detection (already valid-only).
Render every installed-entry error instead of only `errors[0]`, and show invalid
library rows with Install disabled. Risk: public state enum/shape change; invalid
entries must never become installable.

## 6. Bundle contents + install preflight — S/M

Show what a bundle ships before install: file count, bytes, `references/`,
`scripts/`, `assets/`, skipped symlinks/hidden files, truncation flag. Extend the
existing bounded resource walk in `scan.js` to return metadata; expose a
pre-install file list; show resource badges and trust notes. Risk: payload/scan
cost; skipped vs empty must be explicit; align bounds with mutate copy limits.

## 7. Bulk review and apply updates — M

Let a library with many skills be reviewed and updated in one action with
per-item outcomes. Add `POST /api/install-batch` inside one `serializeMutation`
scan, reusing the per-item install decisions and honoring per-item
overwrite/sha/force; return per-item status/code/message/warnings and one registry
probe (or `checked:false`). Client adds selection checkboxes and Update all with
a partial-failure summary. Risk: partial failures, stale state mid-batch, force
scoping, request caps.

## 8. Filter and sort controls — S

Client-only toolbar additions: filter by shadowed, invalid, updatable, writable,
or root/library; sort by name or last-modified; extend search to `whenToUse` and
root labels; keep query across tabs. Add strings to both en and zh dictionaries.
Risk: toolbar crowding and a11y semantics; don't conflate shadowed with
registry-unknown.

## 9. Author bundle resources — L

Create and maintain bundle skills end to end: add/edit/delete files under
`references/`, `scripts/`, `assets/`, not just `SKILL.md`. New authenticated
resource routes reuse `isSafeRelPath`, `resolveInside`, symlink checks, and
atomic writes; text-only UTF-8 with the existing bundle caps; forbid writing
`SKILL.md` through resource paths; add a Resources panel and recompute
`resourcesDigest`. Risk: largest new attack surface (traversal/symlink races,
binary/large files), per-file stale checks, concurrent bundle swap/delete, many
tests/i18n.

## 10. Deterministic quality lints — M

Warn about objective authoring mistakes with no model call: empty body, both
invocation flags off, `SKILL.md` referencing files not shipped, unused bundle
resources. Pure checks in `validate.js` surfaced through `/api/validate`
warnings (the editor already renders them); optionally attach to scanned entries
using resource metadata from #6. Risk: false positives erode trust; warning
noise; shape change and localized messages.

## Deliberately excluded

- UI-driven library config persistence: the plugin cannot write profile config;
  only the writable root is safe.
- 'Revert installed copy': Available → Update already replaces a locally modified
  copy; diff preview (#4) adds the needed clarity.

Already present: resource-digest update detection, staged bundle replacement,
serialized save/install, conflict blocking and force rules, and the live registry
visibility probe.
