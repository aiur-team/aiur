# Contributor release guide

## Releasing to npm

`src/mix.exs` `version:` is the single source of truth for the **next
unreleased** `aiur-cli` and platform package versions. The independent
`@aiur/contracts` and `@aiur/conversation` packages use their own
`package.json` versions. Stable releases publish the CLI and platform packages.
The independent packages are completely separate from CLI releases. The daily
`publish-packages.yml` schedule tests and reports package versions that are not
in npm, whose package directory differs from the latest published version's
`gitHead`, and that are outside the 24-hour per-package publish limit; it never
publishes. The Executor can publish eligible versions by dispatching the
workflow with `publish_packages=true`. A package version already in npm, an
unchanged package directory, or a package with a version published in the
previous 24 hours is skipped. Package publishing cannot delay or fail the CLI
release.

| Channel | Trigger | Version | dist-tag |
| --- | --- | --- | --- |
| stable | push a `v<mix.exs version>` tag, or `channel=stable` | `0.0.9` | `latest` |
| nightly | the 07:00 UTC schedule, or `channel=nightly` | `0.0.9-nightly.<short-sha>` | `nightly` |
| dry run | `workflow_dispatch` default | `0.0.9-dev.<run>` | none |

```bash
# Stable cut without pushing a tag.
gh workflow run release-npm.yml --ref main -f channel=stable

# Publish eligible independent package versions (Executor action).
gh workflow run publish-packages.yml --ref main -f publish_packages=true

# Prove the pipeline without touching the registry.
gh workflow run release-npm.yml --ref main -f channel=dry-run
```

Bump `src/mix.exs` and run `node packaging/scripts/stamp-versions.mjs <version>`
to keep the CLI manifests in sync. Bump each consumable's own `package.json`
version when its contents change. The workflow rejects CLI manifest drift and
an already-published CLI version.
Follow the [release skill](../.claude/skills/release/SKILL.md) to merge the next patch
into `main` before pushing the stable tag. For a manual stable dispatch, confirm
the run targets the intended commit before merging the same bump.

Nightlies sort below the release they lead to, so `npm install aiur-cli` never
picks one up. `nightly` is its own dist-tag: `next` already carries a different
meaning on this registry. The schedule is a no-op when nothing shipped has
changed: an existing version (the nightly version embeds the head sha) is
skipped, and so is a head whose diff from the last published nightly's commit
touches nothing under `src/` or `packaging/`. npm nightlies create no GitHub
release and no tag.

## Stream Deck nightly

The Stream Deck sidecar is a binary archive, not an npm package, so its nightly
is one rolling GitHub pre-release, `streamdeck-nightly`, cut by
`.github/workflows/streamdeck-package.yml` on the same 07:00 UTC schedule. Each
night that `packages/streamdeck` changed since the commit the tag points at,
the workflow moves the tag to the new commit and replaces the two fixed-name
assets (`aiur-streamdeck-nightly-linux-x64.tar.gz` and its `.json` manifest)
in place. Nothing else is created, so the Releases and Tags lists hold at most
one Stream Deck entry however many nights run, and an unchanged package skips
the night entirely.

```bash
# Request a build; the workflow skips it when the package is unchanged. Nothing
# is published unless publish=true.
gh workflow run streamdeck-package.yml --ref main

# Update the rolling pre-release now.
gh workflow run streamdeck-package.yml --ref main -f publish=true
```

### Authentication

Publishing uses [npm OIDC trusted publishing](https://docs.npmjs.com/trusted-publishers/),
not an npm token. Four constraints shape the workflow:

- **Each package needs its own trusted publisher** on npmjs.com. CLI packages
  point at this repo and `release-npm.yml`; independent packages point at this
  repo and `publish-packages.yml`.
- **Publishing must be triggered on the package's trusted workflow file.** npm
  validates the calling workflow, so a `workflow_call` indirection fails the
  match ([npm/documentation#1755](https://github.com/npm/documentation/issues/1755)).
- **npm must be 11.5.1 or newer.** Node 22 tops out at npm 10.9.8, so the publish
  job runs Node 24 and still reinstalls npm and asserts the version.
- **`npm dist-tag add` cannot run under OIDC**
  ([npm/cli#8547](https://github.com/npm/cli/issues/8547)); the exchanged
  credential only authorizes `npm publish`. CLI packages are published with
  their final dist-tag, launcher last, so `aiur-cli` only points at a version
  whose platform packages already exist. Independent packages use the `latest`
  tag directly in their separate workflow.

`actions/setup-node` must not set `registry-url` in the publish job: it writes an
empty `_authToken` line that makes npm skip the OIDC exchange
([actions/setup-node#1551](https://github.com/actions/setup-node/issues/1551)).
