# Maintaining the component library

The marketing page at `/` and the handbook at `/docs/` share the Aiur theme. Build the site first because it clears the output directory. VitePress then writes to `website/dist/docs`. The interactive [research workspace](../docs/research/2026-12-15-aiur-v1-component-review/README.md) runs separately.

## Which page to edit

| Path under /docs/ | Owner |
| --- | --- |
| `/`, `components/` | [All components](docs-app/components/Directory.vue). One page expands the chosen card among the other groups. |
| `donate` | [Donate](docs-app/donate.md) opens its card in the same directory. Keep the setup prompt in the initial HTML for agents and direct links. |
| `v1/legacy`, `v1/quick-start` | [V0 overview](docs-app/v1/legacy.md) and [V1 availability](docs-app/v1/quick-start.md) use the same heading as All skills and All components. |
| `v1/overview` | [How Aiur works](#v1-overview) follows a game build, a bug fix and a read-only question. Share individual steps by their anchors. |
| `v1/skills` | [All skills](docs-app/components/SkillDirectory.vue) follows the same [pinned hierarchy](docs-app/scripts/skills.ts) as the authoring guide. Render responsive, searchable family branches. Keep a direct GitHub source per action, conditional links and separate draft status. |
| `v0/` | [V0 landing page](docs-app/v0/index.md). Legacy guides and API references keep their original paths. |
| `guide/`, `reference/`, `concepts/`, `apis/` | Shipped behavior. Keep the current command and installation caveats here. |
| `reference/components` | Existing product registry and release details. Preserve the route and its fragments. |
| `components/matrix`, `components/graph?focus=request` | V1 proposals. [Directory](docs-app/components/Directory.vue) and [graph](docs-app/components/Graph.vue) consume the same projection. Keep query parameters shareable. |
| `components/request` and peers | [Dynamic paths](docs-app/components/%5Bcomponent%5D.paths.ts) generate a static guide for every component slug. Label proposed bindings explicitly. |
| `components.json` | Machine-readable [usage guides](docs-app/scripts/usage.ts) built by the [site config](docs-app/.vitepress/config.ts). The earlier registry stays at `directory.json`. |
| `v1/` | Older [design references](docs-app/v1/) remain available at their original URLs and through relevant components. Keep them off the main reading path and search results. |

### Opening a guide

[Guide navigation](docs-app/components/guide-navigation.ts) keeps the selection in the URL and restores focus and scroll on close. Keep a stable key on each category heading and card so [the transition](docs-app/components/guide-motion.ts) can move the visible neighbors. A second selection starts at the current position. Honor reduced motion and keep the directory usable without animations.

### Guide header

Lead with the description, three features and a [component architecture](#handbook-diagrams). Keep the header independent of release tooling. Show [Donate’s setup prompt](docs-app/components/DonatePrompt.vue) below its diagram. The live local helper uses Aiur’s copy control, with the same text at both entry points. Omit unavailable installers. Verify package identity, ownership and publication before adding an install action.

Below the header, align short skills, settings and both connection lists on one row when they fit. Let long configuration examples use the available width. Keep the full function and command references after the compact overview.

### Present a component

Use one factory scene. A gateway represents a computer. A crane represents an agent. The model can change while work moves through the factory. Keep the original ten stories as examples. Use the guide’s icons in the scene and the directory. Show all component names on the stack. The circle and filters emphasize matching items in place. Keep both diagrams available while an individual card is open. Keep text search in the guide.

The [unfiltered stack](src/home/atlas.js) highlights one example per category. Pick a component whose purpose a new visitor can recognize. Keep every icon in place. Clear the suggestions during inspection so dependency highlights have one meaning. The choices have no effect on build order or release status. Reserve red through indigo for categories and violet for the five levels of determinism. The [circle and menu](HOMEPAGE.md#browse-and-select) share one filter. In light mode use the same sand background as the guide.

Order the sidebar, filters and component directory from Plan through Integrate. The homepage uses one rounded mean per group while individual tools retain their own ratings. Keep a low-count level intact when the work supports it.

Write one sentence naming the main things a person can do with the component. Use the spec’s `presentation.summary` for the individual guide. For a group with multiple tools, share the summary and features between the homepage and guide. A [compact card](HOMEPAGE.md#browse-and-select) can split the same scope across a short sentence and a few features. Distinguish optional features. Put internal safeguards in the detailed behavior and tests. For Dashboard, describe following work and talking to agents. Test GitHub call counts separately.

Keep three compact features per component in the [V1 guides](../docs/research/2026-12-15-aiur-v1-component-review/implementation/guides/). The homepage uses the labels. The guide expands each one to a practical explanation. Use the [compact diagram](src/home/component-diagram.js) on the homepage. Put inputs on the left, the main action in the center, work below and up to three results on the right. Reserve the top for an actual signal to a named recipient.

Give each group one [worked example](diagrams/walkthroughs/). The [walkthrough](docs-app/components/Walkthrough.vue) shows who takes each step, what can change the outcome and who keeps the result. On a tool page, show its own steps and link to the full example, function or data reference and recovery.

Keep the source in its category file. Name each participant with a reviewed tool ID, `Caller` or `Host`. Use `aside` for an alternative and `route` for an independent entry without an incoming arrow. A `back` step number must lead to an earlier action by the original owner. The [build check](docs-app/scripts/walkthroughs.ts) resolves public names and rejects missing owners.

Choose one primary operation per component and at most one complementary action, such as recovering a run. Models has three distinct decisions to explain. Keep route registration, version resolution and account selection separate. [Field notes](docs-app/components/signatures/) explain the most useful inputs and results. Match the exact sketch name and field types in the component spec. If a type is unclear, clarify the sketch on `v1` before adding that field here. Keep provider-specific formats with the provider and explain the purpose of the value. [The loader](docs-app/scripts/signatures.ts) checks the fields and takes the full signature, including failure variants, from the pinned V1 source. Keep skill and native workflows labeled as data examples. A sketch does not promise an SDK export.

Link to `/docs/components/group-runner#signatures` for the field tables or `#signature-recoverAttempt` for a particular call. Human mode starts with the signature folded. Agent mode includes every signature. Keep the full public data available at `/docs/components.json` under `calls`. Use each entry’s `anchor` for search and the matching section so a reader can find a field inside a folded signature.

Keep tickets, specifications and test plans in the repository. Link an overview action directly to its command, skill, source or issue so readers can inspect the proposed operation without a separate list. Use the [usage projection](docs-app/scripts/usage.ts) to select the fields that belong in the guide, JSON and search index. Keep V1 readiness visible in both modes. Human mode shows actions, proposed keys and results. Agent mode adds operating details, permissions, recovery and ownership boundaries.

Review the [options](../docs/research/2026-12-17-reuse-options/REPORT.md) against the linked specification before implementation. Keep each ticket focused on its assigned work. Reading a proposal grants no permission to run an experiment.

### Review order

The [order selector](docs-app/components/ReviewNav.vue) steps through individual tools in the [reviewed order](../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/order.json). The specification owns any conditional prerequisites. Reading a page never activates work.

Keep the original 78 proposals, 113 capabilities and 285 filed tickets together in the dated audit. The [catalog](../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md) has 48 guides. Of these, 44 group 76 tools. Aiur, Donate, Updates and Verify compose existing capabilities. Only Donate offers a [local helper](https://github.com/aiur-team/aiur/tree/v1/components/donate) in the guide. The matrix and full guides still describe one tool at a time. The [publication rule](../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/presentation.mjs) keeps BO-70 and BO-71 out of navigation, diagrams and public builds until the owner requests each client. [Model Registry](../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/MODEL-REGISTRY.md) owns the optional account capability, bringing the total to 114.

Read the [account actions](../docs/research/2026-12-15-aiur-v1-component-review/implementation/additions/login-profiles/component.json) into its existing guide and [homepage card](scripts/check-homepage.mjs). Keep local bindings out of project YAML. Preserve old account links and add matching [signature notes](docs-app/components/signatures/) for public operations.

The [sidebar](docs-app/components/GuideSidebar.vue) starts with the V0 overview. V1 has Overview, Getting started and All skills, followed by Components. All opens the full directory. The six categories use the homepage icons. Open a card from either location to expand it in place. Keep other components in order and let Close or Escape restore the previous search. Keep Archon bookmarks accessible outside the Aiur and Khala menu.

A [group guide](docs-app/components/GroupBrief.vue) such as `/docs/?group=voice#component-detail` opens from the sidebar, search or a grouped homepage card. The diagram links each member to its guide. The function reference shows its level and links directly to the proposed signatures. The [catalog source](../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/groups.json) is shared with the homepage. Export only user-facing fields in `components.json`. Resolve a group’s `members` against the individual tool slugs. Keep package decisions and ticket details in the repository.

Use the homepage `productLinks` for the guide and index connections. Each link names a consumer, provider and reason. The group view combines links between their components. Build prerequisites stay in the implementation plan. Keep `cliProposals` separate from planned commands in the index and in Agent view. Link each proposal to the CLI reference and leave it out of runnable examples.

Share a review position with `/docs/?component=group-runner#component-detail`. Individual pages such as `/docs/components/group-runner` also work without a visit to the index. Human is the default. [Reading mode](docs-app/components/reading-mode.ts) remembers explicit choices for the tab. Show the main sections together. Expand a signature or command namespace on demand. Agent mode or `?view=agent` exposes the detailed notes and signatures. Switch back to Human to restore the previous selection. A link such as `/docs/components/group-runner#interfaces` goes to the corresponding topic without changing the reading preference. The directory loads the selected Markdown page on demand through the [guide loader](docs-app/.vitepress/config.ts), so inline and direct views share one source. Keep the complete reference in the original HTML and provide the machine-readable index at `/docs/components.json`.

### Route compatibility

The landing heading retains `/docs/#overview`. Six bookmarks into sections of the former home page redirect to the same fragments at `/docs/v0/` on page load. The [site config](docs-app/.vitepress/config.ts) handles those fragments because browsers omit them from HTTP requests. Keep the V1 and V0 navigation links on both versions. The previous `concepts/what-is-aiur` redirect now points to the V0 overview.

## Publish a V1 change

The [V1 specifications](https://github.com/aiur-team/aiur/blob/v1/V1.md) own the design. A website PR carries a snapshot so the site can build offline at a reviewed revision. The branches have separate histories. Never merge them into each other.

1. Land the spec and its acceptance examples on `v1`. Reconcile each affected live issue with its reviewed brief, including dependencies and decisions made after filing. Preserve assignments, scope and any operator edits. For a full read-only comparison, use `node docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/receipt.mts --live` in an authenticated checkout. Investigate differences before editing a ticket.
2. In a **clean publishing branch based on main**, fetch the reviewed sources. Confirm the commit is the intended merged result. Stop if the revision or any file differs unexpectedly.

```sh
git fetch origin refs/heads/v1:refs/remotes/origin/v1
git log -1 --oneline origin/v1
git restore --source=origin/v1 -- docs/api.json
R=docs/research/2026-12-15-aiur-v1-component-review
git restore --source=origin/v1 -- V1.md docs/v1.mts docs/spec/volunteer-agents.md docs/spec/updates.md docs/spec/aiur.md docs/spec/verify.md \
  "$R" ":(exclude)$R/library" docs/research/2026-12-17-reuse-options \
  docs/research/2026-12-17-volunteer-agents docs/research/2026-12-23-coordination-overhead docs/research/2026-12-27-v0-outcomes
git restore --source=origin/v1 -- "$R/library/src/catalog.json" \
  "$R/library/src/policies.json" "$R/library/src/home/trials.js" \
  "$R/library/src/home/factories.js" "$R/library/src/factory-trial.js"
git restore --source=origin/v1 -- components/dashboard/pulls.ts components/documentation-site/src/publication.ts
git restore --source=origin/v1 -- components/verify/src/page.ts components/verify/src/view.ts \
  components/verify/src/page.css components/verify/examples/public.json
# Import only the Dashboard inputs. Never pass git archive an empty path list.
paths=$(node website/scripts/dashboard-source.mjs) && test -n "$paths" &&
  mapfile -t dashboard <<< "$paths" && mkdir -p components/vendor/v1 &&
  git archive origin/v1 -- "${dashboard[@]}" | tar -x --strip-components=1 -C components/vendor/v1
node website/scripts/check-v1-source.mjs --pin
(cd website && npx --no-install tsx scripts/build-order.mts --plan)
node website/scripts/check-homepage.mjs --write
git status --short
```

3. Review the generated directory, guide text, examples, illustrations and skill links for any changed responsibility. Keep old URLs working for renamed or consolidated proposals. Review the public page and the homepage example together. The research UI stays separate.
4. [Check the site](#check-a-change). Link the spec PR, example issues and published revision in the companion PR targeting `main`. A merge verifies the repository snapshot. Check production separately if a deployment is requested.

[`v1-source.json`](v1-source.json) records the revision, file count and digest. The pin command compares every shared file with the fetched Git tree, including new files. `npm run assert` checks the local snapshot without access to GitHub or V1 tools. A new shared directory requires updating the file selection and workflow paths together. V1 runtime packages and checks stay on `v1`.

### Release builds

Install the docs dependencies in the release checkout. From `website/docs-app`, check
`test "$(realpath node_modules/vitepress)" = "$(pwd -P)/node_modules/vitepress"`.
A shared dependency symlink changes Vue scope identifiers and page hashes even with the same source.
Build the approved commit with the locked dependencies used by `website.yml`. Keep the full hash check in
[the manual publication steps](netlify.toml). The build records the website checkout’s commit in each page.
For an archive without Git metadata, supply its full commit as `COMMIT_REF` at build time. The V1 source pin
has a separate revision. Run `node scripts/test-published-docs.mjs` from `website` to check the release gate offline.
The [production check](scripts/check-publication.mts) requires that exact website commit and every VitePress page
hash on aiur.team. A preview, a missing stamp or an incomplete response leaves publication unverified.

### V1 overview

[How Aiur works](docs-app/v1/overview.md) uses the reviewed [request routes](../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/journeys.json).
Keep the three examples and component names in the pinned source. [FactoryOverview](docs-app/components/FactoryOverview.vue)
links to the same guides as the directory. [JourneyProtocol](docs-app/components/JourneyProtocol.vue) draws an activity
diagram with expandable stages, inline decisions and parallel work. On narrow screens, paths stack under the same decision.
Edit [actions](docs-app/components/activities.json) for a change to an example. The [build check](docs-app/scripts/activities.ts)
matches each action to its owner and checks the planned skills and CLI commands. Full factory uses 46 of 48 groups.
SDK and MCP have separate guides. This example needs neither a custom client nor a tool server.

Use the [factory handoffs](../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/FACTORY-REFERENCE.md)
to compare a later build with the example. Check what the next component received and how it recovered. Agents can choose
a different sequence. Mark optional actions inline. Put each [recovery](docs-app/components/recoveries.json) at its trigger.

Use `across` for one action repeated by many workers. Use parallel lanes for distinct responsibilities. In
[Start the workers](docs-app/components/activities.json), `classifyRead` decides which GitHub reads can share a refresh.
Keep that step distinct from checkout reuse. Follow the [GitHub diagram](diagrams/guides/github.architecture.json)
to check invalidation on edit and the separate live read required for a claim or merge.

For [#9066](../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-02.md#v1-02-b), repeat the
[shared read test](../packages/gh-access/test/standalone_test.py) with the clock fixed during a completed edit.
[V0](../src/priv/github_guard/gh/35-state-cache-store.sh) can fetch twice in that second. For V1, count one refresh for
two matching readers in the confirmed new generation. Check that a late response from the old generation cannot replace it.

[Local search](docs-app/scripts/journeys.ts) uses the same route data as the diagram. Keep each step ID unique across
all three examples. A search result such as `#reproduce` opens the matching example and expands one step.
Test with both the pointer and Enter while another example is open.

Use `?route=simple#explain` to share one step. Check that the overview opens with every step closed, optional components
are marked inside steps and the simpler routes omit work they do not require. [Scope examples](../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/scopes.json)
describe possible factory and product uses. They do not enable any integration.

## Updating the evidence

Follow the [audit instructions](../docs/research/2026-12-15-aiur-v1-component-review/audit/README.md). The [projection](docs-app/scripts/audit.ts) joins the stable plan and catalog to the findings. Change estimates there by editing the corresponding JSON finding. The generated [report](../docs/research/2026-12-15-aiur-v1-component-review/audit/REPORT.md) must match that join. The VitePress local search splitter indexes dynamic routes explicitly. Review field selection in the splitter, the component template and the JSON export before adding data. Keep private notes and browser state out of all three.

Check the homepage introduction, features and diagram against the guide and [the reviewed plan](../docs/research/2026-12-15-aiur-v1-component-review/implementation/sources/). Show the input and result together under **Capabilities** or **Example**. Keep the longer explanation in Agent mode.

[Guide records](docs-app/components/profiles/) own the expanded value statement, walkthrough, rationale, dashboard example, data, suggested measurement and sequence labels for each stable identifier. [The join](docs-app/scripts/profiles.ts) validates the records against the implementation plan, capability owners and pinned sources. Edit the plan for a change in scope, interfaces or decision authority. Keep observed measurements separate from proposed ones.

Check the [walkthroughs](docs-app/tests/walkthroughs.spec.ts) after editing. Trace both ends of every connector with fonts loaded at phone and desktop widths. Check the keyboard route from a lost reply back to the original Runner attempt, then open the tool reference and return to the same group.

## Handbook diagrams

Use [the component diagram](src/home/component-diagram.js) to explain inputs, work and outputs. Use the [Runner architecture](docs-app/components/RunnerDiagrams.vue) for its optional connections. The [website diagram skill](skills/aiur-diagram/SKILL.md) uses a pinned Archify renderer. Keep diagrams legible inline. Give links and connections accessible names and retain static exports for offline reading. Check the generated examples offline with `node skills/aiur-diagram/examples.mjs --check` from `website/`.

| Page | Editable source | What to preserve |
| --- | --- | --- |
| [Guide header](docs-app/components/GuideDiagram.vue) | [Archify architecture per group](diagrams/guides/) | Highlight each tool in its parent architecture. Keep the visible path, text alternative and source action aligned. |
| [Directory](docs-app/components/Directory.vue) | [Six stations](src/home/stations.js) | Use the matching category icon on the homepage, in the guide and in the sidebar. The [earlier five-phase drawing](diagrams/intake/prompt.workflow.json) remains a design reference. |
| [Archived sequences](public/diagrams/examples/) | [Guide records](docs-app/components/profiles/) → [Archify exporter](skills/aiur-diagram/examples.mjs) | The caller reaches the component, the component reaches a peer, then both answers return. Keep the four steps readable on a phone and check arrow ends against the participant lifelines. |
| [Agent Runner](docs-app/components/RunnerDiagrams.vue) | [Architecture](diagrams/group-runner/group-runner.architecture.json) and [sequence](diagrams/group-runner/group-runner.sequence.json) | Keep eight nodes and nine directed handoffs in the responsive architecture. Link to the relevant guides. Preserve old sequence URLs separately for bookmarks. |

The [guide loader](docs-app/scripts/architectures.ts) checks node identity, connections and order. Show a concrete handoff from the overview where it applies. Keep SDK and MCP independent. Each title links to the relevant example only when that group participates. Rows use real text, with connectors in the gaps. Hover or focus replays the short direction cues. With reduced motion, rely on arrowheads alone.

Keep the JSON outside the public tree. For archived diagrams and Runner’s separate reference, regenerate the corresponding [static SVGs](public/diagrams/) in the same change. Leave standalone HTML and tool receipts in scratch. Check the captions, keyboard links and phone layout in light and dark themes. The handbook builds offline from these files.

## Source API

[Source API](docs-app/components/SourceApi.vue) shows documented declarations from `docs/api.json` on V1. The [source loader](docs-app/scripts/source-api.mjs) sends counts with the guide and loads declaration files for the selected owners when the reader opens the reference. Keep experimental source and proposed interfaces separate. Link each declaration to its file and line on the exact reviewed revision. The maintainer regenerates the index on V1 before refreshing the site. The pin check compares the API fingerprint with Git blobs without running component code. Keep relative guide links inside the snapshot. Link to the V1 branch for files outside it.

## Build dashboard

Each ratio counts completed tickets across the entire plan. Select **Contracts**, **Operations** or **Caller checks** to narrow any view. Combine that choice with status or search. `/docs/v1/build-order#list?kind=consumer` lists tickets that exercise a component from another tool, project or example. Some use a documented rehearsal. Check the linked evidence for live use.

Open a waiting ticket to see its unfinished prerequisites first. **Waiting only on** lists tickets with this one direct prerequisite left. Closing it still leaves triage and review rules in effect. Completed handoffs stay in **Recheck** until their missing inputs are complete.

`/docs/v1/build-order#activity` shows 72 hours of merged and open pull requests targeting `v1`, including drafts and fixes outside the ticket plan. The tab displays its own snapshot time. The links open GitHub for the current lists.

To refresh the chart, follow [the Dashboard example](https://github.com/aiur-team/aiur/tree/v1/components/dashboard/examples) in the trusted V1 checkout at the website pin. Check each hour against the public timelines. Copy only the reviewed `activity.json` to `website/docs-app/components/v1-activity.json`. The website validates its scope, shape and totals offline. The mirrored panel has type-only imports checked in V1. Its data reader is local to this view.

`/docs/v1/build-order#verify` opens [Verify](docs-app/components/VerifyDashboard.vue) on a saved PR review. Share a selected rule and path with a fragment like `#verify?rule=runner&path=challenge`. Mirror only the read-only view, its stylesheet and the public examples from the same pinned tree. [Validate saved history](docs-app/components/verify-history.data.ts) before bundling. Publish reviewed summaries and traces only. Keep checker code on V1 and current PR status in Tests.

The homepage and [Dashboard view](https://aiur.team/docs/v1/build-order#dashboard) embed the same [browser host](dashboard/main.ts) at `/dashboard/`. Publish it with the root site. The [allowlist](scripts/dashboard-source.mjs) pins the V1 Dashboard and its browser dependencies. Keep the imported files in `components/vendor/v1` byte-identical to V1. Edit the originals on V1. Remove retired paths from the import when the allowlist changes. The site rejects extra files, missing sources and changed bytes. The host projects the saved public plan, using true issue closure times. A merged PR alone cannot complete a ticket. Agents, conversations, commands, progress and quota readings are examples in memory. Never include private messages or service connections. To check the integrated paths, build both apps and run `npm run preview` in `website`.

Use the case identifiers in the four V0 reports to connect the original result, replay and owning V1 issue. [PortChecks](docs-app/components/PortChecks.vue) reads the reviewed inputs locally. Its ten follow-ups link to the later PRs and describe the remaining limits. Search for a workflow, case, component, issue or PR. Two cases can point to the same change.

Use [V0 and V1 compared](docs-app/v1/legacy.md#comparison) to audit a port. Keep the [original 200 scenarios](../docs/research/2026-12-27-v0-outcomes/README.md#what-the-checks-prove) fixed. Add dated follow-ups with the ticket, tested revision, control and remaining gap. Recheck the [same tickets on both readers](../docs/research/2026-12-27-v0-outcomes/2026-12-28.md#same-queue-two-readers) before claiming a match. The screenshot uses a different project.

1. Check the [saved plan](public/build/snapshot.json) with `npm run check:build-order`. The browser expects the ordered issue IDs and V1 revision from the build. Publish both together.
2. Build the site and docs. Run `npm run test:brand -- -g "public Dashboard"` in `website` and `bun run test:responsive tests/build-order.spec.ts` in `website/docs-app`.
3. Compare the five views, ticket links, chat position and mobile usage panels. Verify the actual host separately before marking delivery, access changes or speed improvements as proven.

[Build order](docs-app/v1/build-order.md) doubles as a Dashboard example and the progress view for Aiur itself. The [TypeScript modules](src/build-order/) compile into [public/build](public/build/) before the website build. Run `npm run compile:build-order` after editing them during development. Publish the built `dist/build` folder alongside the shared `aiur-style` assets. The docs and the standalone page use the same browser modules.

- **To recheck** filters completed tickets with unfinished prerequisites, including indirect ones. Open a ticket for the first unfinished input on each path. This subset preserves the GitHub totals. Share the view with `#list?status=recheck`.
- The board reads V1 holds (`aiur:blocked`, `aiur:paused`) and the older `agent:` equivalents. When holds overlap, **On hold** counts distinct tickets. The **Blocked** and **Paused** filters each include tickets with both holds. Clearing either leaves the other in effect.
- The reviewed graph, tracker and launch order own the ticket identities, edges and priorities. A new plan pin requires `--plan`. Run `npm run check:build-order` from `website` to detect drift offline.
- GitHub owns progress. The browser reads public updates on open, on return after five minutes and every five minutes in a visible tab. Readers can also refresh immediately. A failing or incomplete page preserves the last timestamped result. A browser can reuse its validated status for the same plan. If the saved read is over three days old, fetch the filed issue range by creation order and all V1 PRs. Accept a refreshed plan only when all expected issue numbers are present. A short update checks other PR bases as well, so retargeted changes lose their old links.
- For each implementation PR targeting `v1`, use a ticket branch such as `build/9064-provider` or a standalone `Refs #9064` line. For a grouped change on `build/9062-session` or `components/9062-session`, write `Resolves #9061 and #9062`. Include the branch ticket in the list. A numbered donation branch links only its own ticket. Research and spec cross-references alone do not signal implementation. A merged PR and a completed issue are separate states. Paused work, review, rework and landing take precedence over an old contribution label. An unmet dependency appears as Waiting even if the ticket still needs triage. Once the dependency clears, triage keeps the ticket Planned. The denominator includes deferred tickets. Show a per-ticket percentage only from an explicit `progress:60%` label.
- To refresh the shipped fallback before publication, use `npx --no-install tsx scripts/build-order.mts --refresh` in `website`. The two public feeds are paginated. No tokens or author details are stored. Keep the previous file if GitHub is unavailable. A fresh build does not need network access.
- For newly filed ticket IDs or a changed issue range, use `--from /path/to/observations.json`. Supply an ISO `checked` timestamp from before collection, all tracked GitHub issue rows in `issues`, and related PR rows in `pulls`. Leave the raw export outside the checkout. Only normalized states and links ship.

## Verified

[Verified](docs-app/v1/verified.md) reports one dated run. Each component row joins the public directory to the rules of its models. A green count is a number of named model checks. It does not certify an implementation. The separate code count adds only the cases in the selected comparison fixtures. The Dashboard replay has its own saved evidence.

1. Review a merged V1 commit. Read the changed contracts, limits, examples and negative controls. Update [short summaries](docs-app/components/verified/claims.json) and [code cases](docs-app/components/verified/code.json) on the publishing branch. Pin the full V1 commit in `code.json`. Each case points at its test declaration and counts the independent inputs exercised by the real function. Exclude failed, skipped, unavailable and illustrative checks. Pause publication if a required check is missing.
2. From a clean, isolated checkout of that **trusted V1 commit**, run the following with Node 24 and the website dependencies installed in a separate, reviewed publishing checkout. Never run incoming PR content. The command uses the existing V1 checker in batches and runs only the named comparison tests. It saves public rules, model digests, source lines, counts and the date. It never runs from the website build.

```sh
publisher=/path/to/main/website/docs-app/scripts/capture-verified.mjs
revision=$(git rev-parse HEAD)
node "$publisher" "$revision" --write
node "$publisher" "$revision"
```

3. Review the change to [run.json](docs-app/components/verified/run.json). Inspect every new public rule and source link. Read the counts independently of the examples. Keep the old dated result if checks fail. Run the [website checks](#check-a-change) and try a component, a supporting rule and a handoff in the preview. The docs build stays offline.

## Check a change

After installing the style package, website and docs dependencies as in [website CI](../.github/workflows/website.yml), use the following from the repository root with Node 24, Bun and Playwright Chromium available.

```sh
node website/docs-app/scripts/audit-report.mts
cd website
npm run typecheck && npm run assert && npm run build
cd docs-app
bun run build && bun run test:components && bun run test:responsive
cd ..
npm run test:brand
npm run test:visual:docker
```

Check the [desktop](tests/visual.spec.ts-snapshots/linux/visual.spec.ts-docs-index-dark-desktop.png) and [phone](tests/visual.spec.ts-snapshots/linux/visual.spec.ts-docs-index-light-mobile.png) views. Test a current guide, a proposed operation, a filtered matrix URL and a focused graph after reloading. The browser suite checks generated pages, search, local links, keyboard navigation and reduced motion. Keep marketing screenshots unchanged for a docs-only update.

For rollback, restore the previous docs sources, projection and matching visual baselines as one change. Rebuild both sites in order. The independent research records remain available for review.
