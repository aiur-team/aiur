# Let the project build. Let Aiur tell the right worker.

1 January 2027 · Follow-up to the [independent comparison][comp] · [V1 at 047613f3][v1] · Research only

**Recommendation** · Keep setup guidance short. Let the project’s package manager and build tools select the work. Let Aiur route changes to affected assignments. A worker should be able to ask “what changed for me?” even with interruptions off.

The linked sources describe code or published behavior. The proposed experience below has not been implemented or tested.

## What the agent would see

One illustrative assignment to improve a game’s asset search.

| When | Private view | Interruption |
|---|---|---|
| Before starting | Another draft already adds the search index. Your request also needs keyboard navigation. Compare acceptance checks and contact its owner. | Show during pickup. Never infer duplicate intent from a filename. |
| A peer starts related work | Another worker plans to change the same catalogue. The assignments have different goals. | Optional advisory at the next checkpoint. Recheck any competing right to write separately. |
| Main advances elsewhere | The branch is behind. No known input changed. | Refresh silently. Missing coverage stays visible. |
| A dependency changes | The last test used the previous asset schema. Recheck the affected result. | Update the relevant item once. Keep unrelated work moving. |
| A landing causes a Git conflict | Your current head now conflicts with the new base. Inspect files or ask the other worker about order. | One notice according to listener preference. Replace stale details and clear on verified resolution. |

The [14 superseded drafts][checkedByClaude] illustrate the timing problem. A conflict warning would have arrived after the replacement landed. Early comparison can reveal an existing effort. Only the project can say whether replacement is intentional.

## What a setup guide can safely leave to existing tools

[Project Setup][projectsetup] already delegates resolution to the project manager and previews changes only. [Scheduler’s example][schedulerready] shares one preparation host across writers. The [skill plan][prewarmguide] has a prewarm action. Extend its [on-demand references][skills] only if the repository lacks instructions. Keep commands out of routine prompts.

| Repository already uses | Native behavior | Important limit |
|---|---|---|
| Bun 1.5 | [`bun ci`][buninstall] uses the lock. [`web...` selects prerequisites and `...ui` selects dependents][bunf]. Scripts respect [dependency order][buno]. | A [package cache][buncache] cannot establish that a built application is current. The selector still needs a starting package. |
| pnpm 10 | [Changes since a revision plus dependents][filter] and [bounded parallel execution in dependency order][recursive]. | Use the actual comparison base. Include shared inputs outside the package graph. |
| npm | [`npm ci`][npm] handles a clean, locked install. | It removes existing modules. Aiur V1’s own [check tools][installation] live outside the checkout. |
| Python with uv | [Workspace member selection][uv] and [`--locked`][uvlock] preserve the agreed resolution. | [Exact sync][uvsync] can remove extras. Use an isolated environment. |
| Rust with Cargo | [Build prerequisites][cargo], [select packages][cargopkg], [enforce the lock][cargolock] and use [native build output][cargocache]. | The project decides features, profiles and test coverage. |
| Turborepo already configured | [Affected tasks][turbo] and [restored outputs][toutputs] can avoid builds across [linked worktrees][sharedcache]. | Shallow history can select everything. Outputs tied to absolute paths may be invalid elsewhere. |

**OGM is a concrete example.** It [pins pnpm][ogmroot]. Its CI already [builds once and packs outputs][ogbuild], then [installs and restores][ogrestore] for consumers. Its [asset catalogue][ogasset] reads pack and collection data. A package graph alone cannot certify those inputs. Same-run reuse has no implied cross-revision guarantee.

Prefer the existing approved setup or explicit “none”. Keep the worker’s checkout private. [Donate currently disallows installs][consent]. Never switch managers, add dependencies or start background work based on a guide alone. If later authorized, measure time through the first passing test including refresh and contention against the [native baseline][bench]. Skip speculative warming when the benefit vanishes.

## What needs a running host

| Responsibility | Existing evidence | Remaining question |
|---|---|---|
| Identify related outcomes | [Intake compares acceptance checks][sheet] and offers [private path suggestions][inspect2]. [Work Claims][claim] controls ownership. | Can current assignments and intentional replacements be identified before a second start? |
| Observe relevant change | [Repo Events][observe] handles hooks and sweeps. [Journal watches][sw] already bind a ticket, PR or upstream reference to a claim and attempt. [Subscriptions][sub] support optional watches. | Which trusted host publishes current facts and recovers [gaps][er] after a disconnect? |
| Decide what changed | [Affected heads][affected] supply candidates. [Git][gitmerge] can evaluate committed revisions without changing the checkout. [Exit status][gitexit] distinguishes conflict from error in a single comparison. | Who joins the exact base, head, stack parent, assignment and dependency evidence? A clean merge can still break a test. |
| Show a private inbox | The [open-case list][inbox] accepts four source types. A separate [export][api], [`previewUnread`][ap], can combine [authorized unread references][ai] by proven origin without consuming them. | Where does the current finding live? Reading a message and resolving a conflict are different actions. A preview cannot supply the missing finding. |
| Control delivery | [Listener settings][ls] distinguish watch attention from chat. [Policy][notice] and [effective settings][show] expose what this gateway can do. | Can a real worker receive it once and [confirm reading][read] after a restart? [Review recovery][rhost] is a useful precedent. |
| Talk to a peer | [Khala][chat] can carry an authorized question and reply. | The host must resolve the right worker and [check the route][route]. An inbox item grants no right to post. |

**Recommended boundary** · One accepted change can feed both preparation and awareness. Coalesce by assignment. No event per file, no second queue and no shared inbox database. Keep a current scoped view even after an item has been read. An “immediate” preference can wake an eligible idle worker or reach an active worker at the next safe boundary. A pull-only client must read. The [five-minute owner rule][promise] still applies.

Do not start a new service. First establish whether one existing host can show the current finding, recover after a missed event, suppress a superseded notice and keep an unrelated worker moving. The code references establish available parts only. Any experiment or implementation awaits owner approval.

[comp]: https://github.com/aiur-team/aiur/blob/4ef9dccc40c0c9d25810c87156a30b32ad1fb4cf/docs/research/2027-01-01-collision-awareness/comparison.md
[v1]: https://github.com/aiur-team/aiur/tree/047613f328d4097976b95de754681cba31bbd785
[checkedByClaude]: https://github.com/aiur-team/aiur/issues/10447#issuecomment-8287908207
[projectsetup]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/project-setup/SKILL.md#L8-L22
[schedulerready]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-scheduler/examples/prepare.mts#L46-L65
[prewarmguide]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/SKILLS.md#L169-L173
[skills]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/SKILLS.md#L60-L63
[buninstall]: https://github.com/oven-sh/bun/blob/9749a871ac9f4fec0bc51eea60116890314e5e37/docs/pm/cli/install.mdx#L442-L448
[bunf]: https://github.com/oven-sh/bun/blob/9749a871ac9f4fec0bc51eea60116890314e5e37/docs/pm/filter.mdx#L28-L43
[buno]: https://github.com/oven-sh/bun/blob/9749a871ac9f4fec0bc51eea60116890314e5e37/docs/pm/filter.mdx#L168-L170
[buncache]: https://github.com/oven-sh/bun/blob/9749a871ac9f4fec0bc51eea60116890314e5e37/docs/pm/global-cache.mdx#L6-L29
[filter]: https://github.com/pnpm/pnpm.io/blob/0a48276144edbcd50873896288b285c9c537b55f/versioned_docs/version-10.x/filtering.md#L121-L132
[recursive]: https://github.com/pnpm/pnpm.io/blob/0a48276144edbcd50873896288b285c9c537b55f/versioned_docs/version-10.x/cli/recursive.md#L56-L88
[npm]: https://github.com/npm/cli/blob/7acc37758c66bd6c7fb04d80e21b61c2e886a71a/docs/lib/content/commands/npm-ci.md#L13-L23
[installation]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/TESTING.md#L23-L34
[uv]: https://github.com/astral-sh/uv/blob/5fa93ac02c84eea0a6dd6eb672562b94d79a75a6/docs/concepts/projects/workspaces.md#L11-L16
[uvlock]: https://github.com/astral-sh/uv/blob/5fa93ac02c84eea0a6dd6eb672562b94d79a75a6/docs/concepts/projects/sync.md#L14-L22
[uvsync]: https://github.com/astral-sh/uv/blob/5fa93ac02c84eea0a6dd6eb672562b94d79a75a6/docs/concepts/projects/sync.md#L93-L107
[cargo]: https://github.com/rust-lang/cargo/blob/f4ff71ccbdaaa1ab8c5f1c317ef29b2d4ce8a96b/doc/man/cargo-build.md#L10-L20
[cargopkg]: https://github.com/rust-lang/cargo/blob/f4ff71ccbdaaa1ab8c5f1c317ef29b2d4ce8a96b/doc/man/includes/section-package-selection.md#L16-L22
[cargolock]: https://github.com/rust-lang/cargo/blob/f4ff71ccbdaaa1ab8c5f1c317ef29b2d4ce8a96b/doc/man/includes/options-locked.md#L1-L8
[cargocache]: https://github.com/rust-lang/cargo/blob/f4ff71ccbdaaa1ab8c5f1c317ef29b2d4ce8a96b/doc/book/src/reference/build-cache.md#L3-L18
[turbo]: https://github.com/vercel/turborepo/blob/623bc66093ad70cf4b04da2e33785bbd82c5b111/apps/docs/content/docs/reference/run.mdx#L56-L95
[toutputs]: https://github.com/vercel/turborepo/blob/623bc66093ad70cf4b04da2e33785bbd82c5b111/apps/docs/content/docs/crafting-your-repository/caching.mdx#L212-L216
[sharedcache]: https://github.com/vercel/turborepo/blob/623bc66093ad70cf4b04da2e33785bbd82c5b111/apps/docs/content/docs/crafting-your-repository/caching.mdx#L158-L196
[ogmroot]: https://github.com/aiur-team/open-game-maker/blob/4bd50fb7a777367c25891c12d368bf5e68a56a2c/package.json#L5-L14
[ogbuild]: https://github.com/aiur-team/open-game-maker/blob/4bd50fb7a777367c25891c12d368bf5e68a56a2c/.github/workflows/ci.yml#L343-L374
[ogrestore]: https://github.com/aiur-team/open-game-maker/blob/4bd50fb7a777367c25891c12d368bf5e68a56a2c/.github/workflows/ci.yml#L401-L413
[ogasset]: https://github.com/aiur-team/open-game-maker/blob/4bd50fb7a777367c25891c12d368bf5e68a56a2c/scripts/assets/build_catalog.py#L1-L8
[consent]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/SKILL.md#L104-L107
[bench]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-27.md#L191-L213
[sheet]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-intake/SKILL.md#L12-L30
[inspect2]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-intake/examples/INSPECT.md#L77-L87
[claim]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/work-claims/src/claim.ts#L76-L114
[observe]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/repository-mirror/observe.ts#L40-L79
[sw]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/event-journal/watches.ts#L8-L28
[sub]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/event-journal/subscriptions.ts#L18-L37
[er]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/event-journal/eventRead.ts#L18-L41
[affected]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/repository-mirror/observe.ts#L81-L102
[gitmerge]: https://github.com/git/git/blob/b8df996a24bc06948c56486b388fbc1434fcb18b/Documentation/git-merge-tree.adoc#L19-L34
[gitexit]: https://github.com/git/git/blob/b8df996a24bc06948c56486b388fbc1434fcb18b/Documentation/git-merge-tree.adoc#L211-L220
[inbox]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/attention-inbox/src/inbox.ts#L1-L23
[api]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/attention-inbox/package.json#L13-L17
[ap]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/attention-inbox/src/preview.ts#L62-L96
[ai]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/attention-inbox/src/preview.ts#L3-L18
[ls]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/message-delivery/listenerSet.ts#L30-L47
[notice]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/message-delivery/policy.ts#L20-L38
[show]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/message-delivery/listenerShow.ts#L71-L87
[read]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/message-delivery/messageShow.ts#L24-L34
[rhost]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-triggers/examples/REVIEW.md#L23-L29
[chat]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-chat/SKILL.md#L12-L24
[route]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/capability-routing/SKILL.md#L14-L44
[promise]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/LANDING.md#L76-L80
