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

### Installation controls

Use [InstallBox](docs-app/components/InstallBox.vue) for every expanded group and tool. It reuses [Aiur’s command tabs](../packages/aiur-style/markup/command-tabs.html). Every tab supports touch and arrow keys. A dark blur covers just the proposed package name. Only Donate’s prompt enables copying, with instructions for the reviewed local helper. Keep unreleased commands out of markup and the clipboard.

Use the lead tool’s planning name for a group. Retain existing names where the package matches. Other labels use `@aiur/<tool>` without the internal `group-` or `aiur-` prefix. The language plan adds Cargo for Rust. These labels reserve no registry names. Verify publication and ownership before enabling any install.

### Present a component

Use one factory scene. A gateway represents a computer. A crane represents an agent. The model can change while work moves through the factory. Keep the original ten stories as examples. Use the guide’s icons in the scene and the directory. Show all component names on the stack. The circle and filters emphasize matching items in place. Keep both diagrams available while an individual card is open. Keep text search in the guide.

The [unfiltered stack](src/home/atlas.js) highlights one example per category. Pick a component whose purpose a new visitor can recognize. Keep every icon in place. Clear the suggestions during inspection so dependency highlights have one meaning. The choices have no effect on build order or release status. Reserve red through indigo for categories and violet for the five levels of determinism. The [circle and menu](HOMEPAGE.md#browse-and-select) share one filter. In light mode use the same sand background as the guide.

Order the sidebar, filters and component directory from Plan through Integrate. The homepage uses one rounded mean per group while individual tools retain their own ratings. Keep a low-count level intact when the work supports it.

Write one sentence naming the main things a person can do with the component. Use the spec’s `presentation.summary` for the individual guide. For a group with multiple tools, share the summary and features between the homepage and guide. A [compact card](HOMEPAGE.md#browse-and-select) can split the same scope across a short sentence and a few features. Distinguish optional features. Put internal safeguards in the detailed behavior and tests. For Dashboard, describe following work and talking to agents. Test GitHub call counts separately.

Keep three compact features per component in the [V1 guides](../docs/research/2026-12-15-aiur-v1-component-review/implementation/guides/). The homepage uses the labels. The guide expands each one to a practical explanation. Use the [compact diagram](src/home/component-diagram.js) on the homepage. Put inputs on the left, the main action in the center, work below and up to three results on the right. Reserve the top for an actual signal to a named recipient.

Give each group one [worked example](diagrams/walkthroughs/). The [walkthrough](docs-app/components/Walkthrough.vue) shows who takes each step, what can change the outcome and who keeps the result. On a tool page, show its own steps and link to the full example, function or data reference and recovery.

Keep the source in its category file. Name each participant with a reviewed tool ID, `Caller` or `Host`. Use `aside` for an alternative and `route` for an independent entry without an incoming arrow. A `back` step number must lead to an earlier action by the original owner. The [build check](docs-app/scripts/walkthroughs.ts) resolves public names and rejects missing owners.

Choose one primary operation per component and at most one complementary action, such as recovering a run. [Field notes](docs-app/components/signatures/) explain the most useful inputs and results. Match the exact sketch name and field types in the component spec. If a type is unclear, clarify the sketch on `v1` before adding that field here. Keep provider-specific formats with the provider and explain the purpose of the value. [The loader](docs-app/scripts/signatures.ts) checks the fields and takes the full signature, including failure variants, from the pinned V1 source. Keep skill and native workflows labeled as data examples. A sketch does not promise an SDK export.

Link to `/docs/components/group-runner#signatures` for the field tables or `#signature-recoverAttempt` for a particular call. Human mode starts with the signature folded. Agent mode includes every signature. Keep the full public data available at `/docs/components.json` under `calls`. Use each entry’s `anchor` for search and the matching section so a reader can find a field inside a folded signature.

Put each tool’s GitHub tickets and current V1 specification in [Tickets & specs](docs-app/components/GuideTickets.vue). List tickets in build order within each tool. Keep estimates, test plans and other research in the repository. Use the [usage projection](docs-app/scripts/usage.ts) to select the fields that belong in the guide, JSON and search index. Keep V1 readiness visible in both modes. Human mode shows actions, proposed keys and results. Agent mode adds operating details, permissions, recovery and ownership boundaries.

Review the [options](../docs/research/2026-12-17-reuse-options/REPORT.md) against the linked specification before implementation. Keep each ticket focused on its assigned work. Reading a proposal grants no permission to run an experiment.

### Review order

The [order selector](docs-app/components/ReviewNav.vue) lists each planned group once, at its first ticket in the [reviewed order](../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/order.json). The specification owns any conditional prerequisites. Reading a page never activates work.

Keep the original 78 proposals, 113 capabilities and 285 filed tickets together in the dated audit. The [public catalog](docs-app/scripts/usage.ts) groups 76 tools under 44 names. Donate is the 45th component. Its guide links directly to the standalone [local helper](https://github.com/aiur-team/aiur/tree/v1/components/donate), with no duplicate tool ownership. The matrix and full guides still describe one tool at a time. The [publication rule](../docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/presentation.mjs) keeps BO-70 and BO-71 out of navigation, diagrams and public builds until the owner requests each client. [Model Registry](../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/MODEL-REGISTRY.md) owns the optional account capability, bringing the total to 114.

Read the [account actions](../docs/research/2026-12-15-aiur-v1-component-review/implementation/additions/login-profiles/component.json) into its existing guide and [homepage card](scripts/check-homepage.mjs). Keep local bindings out of project YAML. Preserve old account links and add matching [signature notes](docs-app/components/signatures/) for public operations.

The [sidebar](docs-app/components/GuideSidebar.vue) starts with the V0 overview. V1 has Overview, Getting started and All skills, followed by Components. All opens the full directory. The six categories use the homepage icons. Open a card from either location to expand it in place. Keep other components in order and let Close or Escape restore the previous search. Keep Archon bookmarks accessible outside the Aiur and Khala menu.

A [group guide](docs-app/components/GroupBrief.vue) such as `/docs/?group=voice#component-detail` opens from the sidebar, search or a grouped homepage card. Each tool expands in place to show its own level, skill and interfaces. Follow the tool link for its complete guide. The [catalog source](../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/groups.json) is shared with the homepage. Export only user-facing fields in `components.json`. Resolve a group’s `members` against the individual tool slugs. Keep package decisions and ticket details in the repository.

Share a review position with `/docs/?component=group-runner#component-detail`. Individual pages such as `/docs/components/group-runner` also work without a visit to the index. Human is the default. [Reading mode](docs-app/components/reading-mode.ts) remembers explicit choices for the tab. Open a section to read only that topic. Agent mode or `?view=agent` opens every section with extra details for agents. Switch back to Human to restore the topics you had open. A bookmark such as `/docs/components/group-runner#interfaces` opens just the relevant topic without changing the reading preference. The directory loads the selected Markdown page on demand through the [guide loader](docs-app/.vitepress/config.ts), so inline and direct views share one source. Keep the complete reference in the original HTML and provide the machine-readable index at `/docs/components.json`.

### Route compatibility

The landing heading retains `/docs/#overview`. Six bookmarks into sections of the former home page redirect to the same fragments at `/docs/v0/` on page load. The [site config](docs-app/.vitepress/config.ts) handles those fragments because browsers omit them from HTTP requests. Keep the V1 and V0 navigation links on both versions. The previous `concepts/what-is-aiur` redirect now points to the V0 overview.

## Publish a V1 change

The [V1 specifications](https://github.com/aiur-team/aiur/blob/v1/V1.md) own the design. A website PR carries a snapshot so the site can build offline at a reviewed revision. The branches have separate histories. Never merge them into each other.

1. Land the spec and its acceptance examples on `v1`. Reconcile each affected live issue with its reviewed brief, including dependencies and decisions made after filing. Preserve assignments, scope and any operator edits. For a full read-only comparison, use `node docs/research/2026-12-15-aiur-v1-component-review/implementation/tools/receipt.mts --live` in an authenticated checkout. Investigate differences before editing a ticket.
2. In a **clean publishing branch based on main**, fetch the reviewed sources. Confirm the commit is the intended merged result. Stop if the revision or any file differs unexpectedly.

```sh
git fetch origin refs/heads/v1:refs/remotes/origin/v1
git log -1 --oneline origin/v1
R=docs/research/2026-12-15-aiur-v1-component-review
git restore --source=origin/v1 -- V1.md docs/v1.mts docs/spec/volunteer-agents.md docs/spec/updates.md \
  "$R" ":(exclude)$R/library" docs/research/2026-12-17-reuse-options \
  docs/research/2026-12-17-volunteer-agents
git restore --source=origin/v1 -- "$R/library/src/catalog.json" \
  "$R/library/src/policies.json" "$R/library/src/home/trials.js" \
  "$R/library/src/home/factories.js" "$R/library/src/factory-trial.js"
node website/scripts/check-v1-source.mjs --pin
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
[the manual publication steps](netlify.toml). Compare the local and hosted builds before requesting a new release.

### V1 overview

[How Aiur works](docs-app/v1/overview.md) uses the reviewed [request routes](../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/journeys.json).
Keep the three examples and component names in the pinned source. [FactoryOverview](docs-app/components/FactoryOverview.vue)
links to the same guides as the directory. [JourneyProtocol](docs-app/components/JourneyProtocol.vue) draws an activity
diagram with expandable actions, decisions and parallel work. On narrow screens, paths stack under the same decision.
Edit [actions](docs-app/components/activities.json) for a change to an example. The [build check](docs-app/scripts/activities.ts)
matches each action to its component and subcomponent, checks the planned skills and CLI commands, and requires full catalog
coverage in the first example. Keep optional markers beside the individual actions.

[Local search](docs-app/scripts/journeys.ts) uses the same route data as the diagram. Keep each step ID unique across
all three examples. A search result such as `#reproduce` opens the matching example and expands one step.
Test with both the pointer and Enter while another example is open.

Use `?route=simple#explain` to share one step. Check that the overview opens with every step closed, optional components
are marked inside steps and the simpler routes omit work they do not require. [Scope examples](../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/scopes.json)
describe possible factory and product uses. They do not enable any integration.

## Updating the evidence

Follow the [audit instructions](../docs/research/2026-12-15-aiur-v1-component-review/audit/README.md). The [projection](docs-app/scripts/audit.ts) joins the stable plan and catalog to the findings. Change estimates there by editing the corresponding JSON finding. The generated [report](../docs/research/2026-12-15-aiur-v1-component-review/audit/REPORT.md) must match that join. The VitePress local search splitter indexes dynamic routes explicitly. Review field selection in the splitter, the component template and the JSON export before adding data. Keep private notes and browser state out of all three.

Check the homepage introduction, features and diagram against the guide and [the reviewed plan](../docs/research/2026-12-15-aiur-v1-component-review/implementation/sources/). A reader can expand **Capabilities** or **Example** to see an input and a result.

[Guide records](docs-app/components/profiles/) own the expanded value statement, walkthrough, rationale, dashboard example, data, suggested measurement and sequence labels for each stable identifier. [The join](docs-app/scripts/profiles.ts) validates the records against the implementation plan, capability owners and pinned sources. Edit the plan for a change in scope, interfaces or decision authority. Keep observed measurements separate from proposed ones.

Check the [walkthroughs](docs-app/tests/walkthroughs.spec.ts) after editing. Trace both ends of every connector with fonts loaded at phone and desktop widths. Check the keyboard route from a lost reply back to the original Runner attempt, then open the tool reference and return to the same group.

## Handbook diagrams

Use [the component diagram](src/home/component-diagram.js) to explain inputs, work and outputs. Use the [Runner architecture](docs-app/components/RunnerDiagrams.vue) for its optional connections. The [website diagram skill](skills/aiur-diagram/SKILL.md) uses a pinned Archify renderer. Keep diagrams legible inline. Give links and connections accessible names and retain static exports for offline reading. Check the generated examples offline with `node skills/aiur-diagram/examples.mjs --check` from `website/`.

| Page | Editable source | What to preserve |
| --- | --- | --- |
| [Directory](docs-app/components/Directory.vue) | [Six stations](src/home/stations.js) | Use the matching category icon on the homepage, in the guide and in the sidebar. The [earlier five-phase drawing](diagrams/intake/prompt.workflow.json) remains a design reference. |
| [Archived sequences](public/diagrams/examples/) | [Guide records](docs-app/components/profiles/) → [Archify exporter](skills/aiur-diagram/examples.mjs) | The caller reaches the component, the component reaches a peer, then both answers return. Keep the four steps readable on a phone and check arrow ends against the participant lifelines. |
| [Agent Runner](docs-app/components/RunnerDiagrams.vue) | [Architecture](diagrams/group-runner/group-runner.architecture.json) and [sequence](diagrams/group-runner/group-runner.sequence.json) | Keep eight nodes and nine directed handoffs in the responsive architecture. Link to the relevant guides. Preserve old sequence URLs separately for bookmarks. |

Keep the JSON outside the public tree. Regenerate the corresponding [static SVGs](public/diagrams/) in the same change. Leave standalone HTML and tool receipts in scratch. Check the captions, keyboard links and phone layout in light and dark themes. The handbook builds offline from these files.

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
