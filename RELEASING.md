# Releasing

> **Shared release pipeline (current).** `.github/workflows/release.yml` is a
> thin caller of the reusable workflow in
> [`Stijnus/dsh-plugin-workflows`](https://github.com/Stijnus/dsh-plugin-workflows).
> A `v*` tag validates the tag, installs, typechecks/builds/tests, publishes to
> npm with provenance, creates the GitHub Release with the exact npm tarball and
> SHA-256, records the publish time in `market-index.json` (this repository and
> the suite index) and purges jsDelivr. **The market-index update is automatic**
> — no manual edit or commit is needed after npm confirms the version.
> `workflow_dispatch` is a dry run; set `sync_index=true` to refresh the indexes
> for an already published version. Trusted-publishing setup and the release
> steps below remain valid unless they mention a separate `github-release.yml`
> or a manual market-index update.

Releases are tag-driven. Pushing a `vX.Y.Z` tag runs the shared release
workflow, which validates the tag, runs the tests and optional checks,
publishes to npm with provenance (skipping an already published version),
creates the GitHub Release with the verified npm tarball and checksum, and
updates the market indexes.

The workflow authenticates with npm **trusted publishing** (OIDC): no
`NPM_TOKEN` secret is stored in GitHub. The package must list repository
`Stijnus/dsh-skills-studio` and workflow `release.yml` as a trusted publisher on npm.

## Cut a release

```bash
# 1. Version and changelog
npm version patch --no-git-tag-version   # or minor / major
#    move the Unreleased entries in CHANGELOG.md under the new version heading

# 2. Commit and tag
release_version="$(node -p "require('./package.json').version")"
git add -A
git commit -m "${release_version}: <summary>"
git tag -a "v${release_version}" -m "${release_version}"

# 3. Push main, then the tag; the tag push is the release gate
git push origin main
git push origin "v${release_version}"
```

The publish job checks for an already-published version; if the version is already on npm the workflow verifies it and skips republishing.

## Verify

```bash
npm view dsh-skills-studio@${release_version} version
npm view "dsh-skills-studio@${release_version}" dist.attestations
gh run list -R Stijnus/dsh-skills-studio --workflow release.yml --limit 1
gh release view "v${release_version}" -R Stijnus/dsh-skills-studio
```

## Market index

`market-index.json` in this repository lists this package. The suite's
canonical format-1 index is
`Stijnus/dsh-composer-predictions/market-index.json`. The shared release
workflow records the new version, exact npm publish time and `engines.dsh` in
both entries automatically after npm confirms the version, and purges jsDelivr.
Do not edit it by hand; recover with a manual `sync_index=true` run if needed.

## Credentials

- Pushing `main` and the version tag needs maintainer GitHub credentials
  (the existing `gh` login or git credential helper).
- npm publication needs no local token once trusted publishing is configured;
  the tag workflow publishes via GitHub OIDC with provenance.
- One-time npm trusted-publisher setup requires an interactive npm login with
  account 2FA. Never commit a token.
