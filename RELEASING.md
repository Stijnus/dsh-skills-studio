# Releasing

Releases are tag-driven. Pushing a `vX.Y.Z` tag runs `.github/workflows/release.yml`, which runs the tests and publishes to npm with provenance. `.github/workflows/github-release.yml` creates the GitHub Release for the tag when one does not exist yet.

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
`Stijnus/dsh-composer-predictions/market-index.json`. After npm confirms
the version, update both entries (version, exact publish time, engines):

```bash
npm view dsh-skills-studio time --json                  # exact publish time
node -p "Math.floor(Date.parse('<ISO>')/1000)"  # Unix seconds for publishTimestamp
```

Commit and push the index changes only after the published version is
visible on npm, as `market: record the <version> publish time`. Discover
compares the index version with the installed copy, so never advertise a
version npm does not serve.

## Credentials

- Pushing `main` and the version tag needs maintainer GitHub credentials
  (the existing `gh` login or git credential helper).
- npm publication needs no local token once trusted publishing is configured;
  the tag workflow publishes via GitHub OIDC with provenance.
- One-time npm trusted-publisher setup requires an interactive npm login with
  account 2FA. Never commit a token.
