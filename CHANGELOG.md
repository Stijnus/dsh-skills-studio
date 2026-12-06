# Changelog

Entries for releases before 0.2.3 are on the
[GitHub Releases](https://github.com/Stijnus/dsh-skills-studio/releases) page.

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
