# Setup & integrations

[Review instructions](README.md) · [Common checks](DESIGN.md#common-checks) · [Registry map](REGISTRY.md)

These are draft boundaries. Evidence describes the cited revision. The checks are proposals for future verification.

- [BO-02 · GitHub Access](area-13.md#bo-02)
- [BO-07 · Issue Tracker](area-13.md#bo-07)
- [BO-21 · Configuration](area-13.md#bo-21)
- [BO-54 · Project Setup](area-13.md#bo-54)

## BO-02

**GitHub Access** · `github-access` · `/aiur-gh-access` · Wave 1 · Impact rank 9

Cache GitHub CLI reads and share an API budget across scripts and agents with gh-access.

**Integration prerequisites**  —
**Direct dependents**  [BO-07](area-13.md#bo-07), [BO-17](area-06.md#bo-17), [BO-06](area-06.md#bo-06), [BO-10](area-06.md#bo-10), [BO-34](area-06.md#bo-34)

Share cached reads and a request budget across tools. This cuts repeated GitHub calls before any more automation adds load.

Use gh-access directly from a shell or script. Keep caching, request limits and cost attribution behind one interface. The GitHub tracker translates issues, Repository Events handles webhooks and polling, and the dashboard reads shared observations. Each can use GitHub Access independently.

**Earlier evidence**  The standalone CLI ships in aiur-cli and builds from source using shared shell and Python files. It needs gh, Python 3 and a POSIX shell. No ticket, tracker or Aiur daemon is required. Separate npm and pip releases are deferred. The broader GitHub access library remains in the app.

**Example**  Several workers run the same issue lookup on one machine. One fetch can serve them all. When they ask whether a PR is ready to merge, each gets a fresh answer.

**Skill guidance**  Check the available budget and identify repeated reads. Use the wrapper for eligible requests. For time-sensitive decisions fetch current state and explain any budget hold.

C2 Mirror · github-access gh-access GitHub CLI wrapper API rate limits broker caching state cache throttle quota budget request coalescing ETag GHB GHC GHD GHR 3827 8125 6340 8650 · Registry [github-access](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/github-access.json)

[Standalone CLI](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/apis/gh-access.md#L3-L25) · [Cache eligibility](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/apis/github-agent-cache.md#L12-L42) · [Write invalidation](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/apis/github-agent-cache.md#L75-L89) · [Source build](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/packages/gh-access/build.py#L13-L55) · [Offline tests](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/packages/gh-access/test/standalone_test.py#L76-L150) · [Shared budget rules](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/apis/github-budgets.md#L3-L9) · [Resource cache](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/apis/github-webhooks.md#L48-L60) · [Wrapper PR #6340](https://github.com/aiur-team/aiur/pull/6340) · [Blocker reads #8458](https://github.com/aiur-team/aiur/pull/8458) · [Polling changes #8538](https://github.com/aiur-team/aiur/pull/8538) · [Dashboard snapshots #8650](https://github.com/aiur-team/aiur/pull/8650) · [Library extraction #8125](https://github.com/aiur-team/aiur/issues/8125)

**Judgment and code** · 5/5 · Code

- **Agent**  Use the skill to request the smallest relevant GitHub read and explain the age of the returned data.
- **Code**  Enforce cache eligibility, request budgets and invalidation centrally, keeping every decision-critical verdict live.
- **Proposed change**  Reuse the standalone client in scripts and tracker adapters so each caller avoids inventing its own freshness policy.
- **Native alternative**  Let a provider replace caching when it shares the same budget across callers, invalidates after writes and verifies fresh merge state.
- **MCP**  Keep GitHub caching and budget control behind existing readers. Prefer a connected GitHub tool for ordinary repository questions.
- **Risk**  A stale revision can appear ready to land or ship.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packages/gh-access/test/standalone_test.py#L102-L115)**  The standalone tests expect a write to invalidate an issue read and each status verdict to reach the client.

**Review checks**

- Compare plain gh and gh-access on the same workload. Measure GitHub calls and rate-limit points per completed job, cold and warm latency, p90 wait and stale responses. Keep CI, merge and review decisions live. Repeat on two hosts before assuming they share responses.
- Issue two live verdict checks and verify both reach GitHub while concurrent eligible reads share a request.

[Back to build order](README.md#build-order)

---

## BO-07

**Issue Tracker** · `group-tracker` · `/aiur-tracker issue` · Wave 2 · Impact rank 10

Read and update work through one tracker contract with optional GitHub and Linear adapters.

**Integration prerequisites**  [BO-02](area-13.md#bo-02)
**Direct dependents**  [BO-08](area-03.md#bo-08), [BO-09](area-03.md#bo-09), [BO-33](area-08.md#bo-33), [BO-59](area-10.md#bo-59)

Give ticket operations one path to GitHub with a shared read budget. A second tracker can implement the same contract independently.

**Why group these capabilities**  The shared contract and its adapters serve the same ticket operations. Declare which actions each provider supports and test the mapping once per adapter.

Use either provider by itself. Keep GitHub Access as a standalone CLI and library for rate limits and caching, including scripts that never touch a ticket. The tracker owns issue translation.

**Example**  Use the same intake tool on a GitHub issue and a Linear task. Report unsupported actions before attempting an update.

**Judgment and code** · 5/5 · Code

- **Agent**  Use the skill to name the target repository, tracker and exact issue operation before requesting a change.
- **Code**  Translate supported fields consistently, scope writes to the chosen target and return explicit errors for unsupported operations.
- **Proposed change**  Keep intent matching in Request Intake and caching in GitHub Access so adapters focus on provider-specific translation.
- **Native alternative**  Use the native tracker client for a single provider. Keep translation only for callers that must work across trackers.
- **MCP**  Reach the connected tracker directly when it can answer. Keep normalized tracker identity behind Ticket Handling.
- **Risk**  Two clients may act on different revisions of the same request.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/tracker.ex#L41-L55)**  The tracker checks for prerequisite support before dispatching that request to its configured adapter.

**Review checks**

- Run shared fixtures against one adapter at a time. Compare each with its direct client. Check for lost fields, unintended writes and unnecessary dependencies.
- Ask an adapter without prerequisite support for blocking issues and require an explicit unsupported result.

### Tracker Interface · `tracker-interface`

Define the ticket operations a project needs from any issue tracker.

Use a small common set of reads and updates to connect a new tracker to existing tools. Each integration declares the actions it supports, so a caller can tell when a ticket can be viewed but cannot be edited.

**Earlier evidence**  Aiur defines shared tracker types and callbacks.

**Example**  Test a planning tool against an in-memory list of issues before connecting GitHub.

**Check**  Start with the same installed components and settings. Verify the effective configuration and absence of unrelated changes.

**Skill guidance**  Inspect the provider’s supported operations. Reject unsupported writes explicitly.

C2 Mirror · Tracker contract · Registry [tracker](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/tracker.json)

[Source](https://github.com/aiur-team/aiur/blob/9ebb7c9c08d872c27281db10d98caa0212d76210/docs/research/2026-12-15-component-library-review.md)

### GitHub Tracker · `github-tracker`

Read and update GitHub issues and pull requests through a shared ticket format.

Supply a repository and issue number to retrieve a ticket with its labels, state and related pull requests. Translate an approved change into the corresponding GitHub update and return what GitHub recorded so the caller can verify the result.

**Earlier evidence**  Aiur includes a GitHub adapter with tracker policy.

**Example**  Show the pull request that implements a feature someone has requested again.

**Check**  Start with the same installed components and settings. Verify the effective configuration and absence of unrelated changes.

**Skill guidance**  Read GitHub ticket facts through GitHub Access and verify requested changes at the source.

C2 Mirror · Mirror / ingest · Registry [github](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/github.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/apis/github.md)

### Linear Tracker · `linear-tracker`

Connect a Linear team’s issues and workflow states to tools that use tickets.

Look up a Linear issue by its familiar team identifier and return the fields a shared ticket view needs. For updates, resolve the team’s workflow states and report an unclear mapping before changing the issue.

**Earlier evidence**  A Linear adapter exists in the backends package.

**Example**  Move an issue to a team’s custom Ready for QA state after review.

**Check**  Start with the same installed components and settings. Verify the effective configuration and absence of unrelated changes.

**Skill guidance**  Map Linear workflow names and IDs without assuming GitHub labels.

C2 Mirror · Linear adapter · Registry [linear](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/linear.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/guide/quick-start.md)

[Back to build order](README.md#build-order)

---

## BO-21

**Configuration** · `configuration` · `/aiur-config explain` · Wave 2 · Impact rank 26

Combine the settings shipped by selected components and show which value wins at each level.

**Integration prerequisites**  [BO-04](area-14.md#bo-04)
**Direct dependents**  [BO-54](area-13.md#bo-54), [BO-62](area-08.md#bo-62)

Combine settings published by just the selected components. Explain each override and let every component keep working with local defaults.

Every component ships its own settings, defaults, documentation and validation. It can take options directly with no central config dependency. Configuration is optional glue. It loads only selected components, applies the cascade, delegates validation and bundles the resolved settings with their sources. Show when each change applies. Compare desired settings with each target’s last confirmed revision and keep an inactive section intact.

**Earlier evidence**  39 registry entries require config. Its root schema embeds 38 default sections and reads a backend catalog. Move validation to the selected tools.

**Example**  Provider Selection supplies Smart defaults. A project adjusts the reset window. One run pins an account. Show the origin of each value and leave the project file unchanged.

**Skill guidance**  Inspect the active value and its source before writing a workaround. Preview what would change, where and when. Confirm the receiving worker applied it.

C12 Config · Config & policy schema MPG-002 #7604 #7582 MPG-310 #7662 #7623 cascade bundle socketed configuration precedence local defaults overrides · Registry [config](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/config.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/config/schema.ex#L112-L160) · [Typed settings and schemas](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/config.ex#L173-L178) · [Existing explain command](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/website/docs-app/reference/cli-operations.md#L76-L78)

**Judgment and code** · 5/5 · Code

- **Agent**  Use /aiur-config explain to inspect the winning value and its source. Ask Configuration Optimizer to suggest a change separately.
- **Code**  Resolve only enabled settings, validate at the owner, protect limits and record which version each worker actually applied.
- **Proposed change**  Replace the central list of defaults with component-owned settings. Keep suggestions separate from applying a change.
- **Native alternative**  Use a native settings resolver if it preserves component defaults, override provenance and enforced limits with missing packages.
- **MCP**  Explain one effective setting, its source and whether it took effect. Restrict fields and redact values as needed.
- **Risk**  A shared abstraction can become a mandatory installation.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/config/schema.ex#L112-L138)**  The root schema embedded default structures for the tracker, workspace, worker, agent, dashboard and several other features.

**Review checks**

- Save a project preference and a one-run override. Resume a worker on another machine, disconnect it mid-update and then reconnect. Verify its applied settings, caps, effort floor and the expiry of the temporary override.
- Change a model preference, resume one worker and leave another offline. Distinguish desired settings from each worker’s confirmed revision.
- Compose only installed settings. Show the effective allocation policy and source revision for each project. Lowering a global limit bounds all overrides. Keep operator intent in Build Queue.

[Back to build order](README.md#build-order)

---

## BO-54

**Project Setup** · `project-setup` · `/aiur-init` · Wave 3 · Impact rank 58

Prepare a repository with just the Aiur components the project chooses.

**Integration prerequisites**  [BO-21](area-13.md#bo-21), [BO-41](area-12.md#bo-41)
**Direct dependents**  [BO-77](area-14.md#bo-77)

Initialize a repository with just its selected tools, settings and skills. A second setup must leave local choices intact.

Select a repository, a set of tools and an optional starter workflow. Preview the files and settings that would change, preserve existing project choices, then verify that the selected tools can read the resulting configuration. Show the difference between a package, an enabled operation, a required dependency and an optional view before changing the project. Read native package declarations and use standard install commands. Surface any external service required for the selected action. Never resolve a second dependency graph.

**Earlier evidence**  Aiur already has an initialization command.

**Example**  Add workspace prewarming to a new project without choosing a ticket tracker.

**Skill guidance**  Set up only the selected features and show the resolved settings.

C11 Surfaces · Control CLI, launcher, init · Registry [init](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/init.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/guide/quick-start.md) · [aiur-init](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/skills.md#executor-skills)

**Judgment and code** · 4/5 · Code-led

- **Agent**  Inspect the project, recommend a minimal starting selection and ask which repository owns conflicting settings.
- **Code**  Preview scoped changes, delegate installation to native package managers, preserve user settings and verify an idempotent second run.
- **Proposed change**  Keep project-specific recommendations in the setup skill and reuse Configuration to explain resolved values.
- **Native alternative**  Prefer native project initialization and standard package commands. Keep a preview of consequential changes and avoid overwriting local choices.
- **MCP**  Inspect the project and propose the smallest install. Apply changes through existing local tooling with approval.
- **Risk**  A shared abstraction can become a mandatory installation.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/init.ex#L51-L76)**  The initializer asks which scope to use when it finds a global configuration but no repository-local one.

**Review checks**

- Start with the same installed components and settings. Verify the effective configuration and absence of unrelated changes.
- Select prewarming alone in a repository with another project’s global tracker settings and verify no tracker is activated.
- The native package manifest owns install dependencies, optional features and version ranges. Leave resolution to that ecosystem. Consumers pin working combinations with their usual lockfiles. A build-order edge, a test partner or an available skill is never evidence of an install dependency.
- Only add facts the native package cannot express. Identify which operation needs a tool, service or host feature, when it is needed, and what still works without it. Omit this metadata entirely when the package and its example are sufficient.

[Back to build order](README.md#build-order)
