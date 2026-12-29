# Changelog

Entries for releases before 0.2.3 are on the
[GitHub Releases](https://github.com/Stijnus/dsh-skills-studio/releases) page.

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
