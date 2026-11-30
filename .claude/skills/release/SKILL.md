---
name: release
description: "Release a new version of Aiur: bump version in mix.exs, create git tag, push to origin, create GitHub Release, and trigger Homebrew formula auto-update. Use when the user says /release, 'release a new version', 'bump version', 'create a release', or 'tag a new version'."
---

# Release Workflow

Tag, release, and publish a new version of Aiur via npm (the `release-npm` workflow publishes the launcher + platform packages on a `v*` tag).

> **Homebrew auto-update is currently disabled.** The `bump-homebrew` workflow's tap repo (`its-everdred/homebrew-aiur`) and `HOMEBREW_TAP_TOKEN` secret aren't set up, so releases are **npm-only**. Re-enable the tag trigger in `.github/workflows/bump-homebrew.yml` once the tap + token exist.

With automatic experiments enabled, the release tag or version upgrade creates one before/after experiment and freezes its baseline at the detected line.

## Procedure

### 1. Pre-flight Checks

Run these checks and stop if any fail:

```bash
git rev-parse --is-inside-work-tree
git status --porcelain
git branch --show-current
git describe --tags --abbrev=0 2>/dev/null
git log $(git describe --tags --abbrev=0 2>/dev/null)..HEAD --oneline 2>/dev/null || git log --oneline -10
```

Display to the user:
- Current branch (use an up-to-date `main` checkout)
- Latest existing tag
- Commits since last tag
- Any uncommitted changes (block if dirty)

### 2. Ask for Version

Suggest the next logical version based on the latest tag. Version must match `v\d+\.\d+\.\d+`.

Set `VERSION` to the full tag name, such as `v0.0.9`. Verify the tag
doesn't already exist:
```bash
git tag -l "$VERSION"
```

### 3. Prepare the Stable Version

Check that `main` has the requested version (without the `v` prefix) in
`src/mix.exs`. If it needs a bump, edit `src/mix.exs`, run
`node packaging/scripts/stamp-versions.mjs <version>`, and merge both changes
through a PR before tagging. The tag must match the version in its own commit.

From the stable checkout, verify the Mix and npm versions match the tag:
```bash
test "$(node packaging/scripts/resolve-version.mjs --channel stable --tag "refs/tags/$VERSION" --format plain)" = "${VERSION#v}" &&
  test "$(node -p "require('./packaging/npm/aiur-cli/package.json').version")" = "${VERSION#v}" &&
  node packaging/scripts/check-platform-drift.mjs
```

### 4. Tag the Stable Commit Locally

From the stable commit on `main`, create the annotated tag locally.

```bash
git tag -a "$VERSION" -m "Release $VERSION"
```

### 5. Advance Main to the Next Patch

Immediately after tagging, prepare a follow-up PR against `main`. Increment
the patch component of the tagged version (for example, `v0.0.9` becomes
`0.0.10`) and set `src/mix.exs` to that value. From the repository root, set
`NEXT_VERSION` to that bare version and run:

```bash
node packaging/scripts/stamp-versions.mjs "$NEXT_VERSION"
node packaging/scripts/check-platform-drift.mjs
```

Commit `src/mix.exs` and the stamped manifests together. Merge the bump PR
and confirm `main` has the next version before pushing the stable tag. This
keeps nightly builds on an unreleased version once stable publishes. The
local tag stays on the stable commit.

### 6. Push the Tag and Create the GitHub Release

```bash
git push origin "refs/tags/$VERSION"
gh release create "$VERSION" --verify-tag --generate-notes --title "$VERSION" --repo aiur-team/aiur
```

Note: pass `--repo aiur-team/aiur` explicitly so the release lands on the canonical repo even when the local remote is a fork or workspace clone.

### 7. Summary

After completion, show:
- Tag pushed: `VERSION`
- GitHub Release URL
- Next version on `main`
- npm: report the `release-npm` workflow status for `aiur-cli` and the platform packages
- Homebrew: **not** auto-updated (the `bump-homebrew` tag trigger is disabled until the tap + token are set up)

### Re-release (same version)

If a tag already exists and needs to be recreated:
```bash
gh release delete VERSION --repo aiur-team/aiur --yes
git tag -d VERSION
git push origin :refs/tags/VERSION
```

Recreate the tag at the original stable commit. If `main` already has the
next unreleased version, keep it and proceed to step 6.

## Edge Cases

- **Uncommitted changes**: Block release. Tell user to commit or stash first.
- **Not on main**: Switch to an up-to-date `main` checkout before preparing the release.
- **Tag exists**: Offer to delete and recreate, or suggest a different version.
- **No `gh` CLI**: Fall back to manual instructions for GitHub Release creation.
