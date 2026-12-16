# Skills & tooling

[Review instructions](README.md) · [Common checks](DESIGN.md#common-checks) · [Registry map](REGISTRY.md)

These are draft boundaries. Evidence describes the cited revision. The checks are proposals for future verification.

- [BO-41 · Skill Manager](area-12.md#bo-41)
- [BO-42 · Skill Directory](area-12.md#bo-42)
- [BO-56 · Documentation Site](area-12.md#bo-56)
- [BO-55 · Research Spike](area-12.md#bo-55)
- [BO-63 · Artifact Bridge](area-12.md#bo-63)
- [BO-67 · MCP Builder](area-12.md#bo-67)

## BO-41

**Skill Manager** · `group-skills` · `/aiur-skill-sync` · Wave 2 · Impact rank 51

Package, install and update one skill with its instructions and scripts.

**Integration prerequisites**  [BO-04](area-14.md#bo-04)
**Direct dependents**  [BO-54](area-13.md#bo-54)

Install one skill and its scripts without pulling in the whole factory. Track exactly which version an agent used.

**Why group these capabilities**  The install and sync commands need the same versioned description of a skill’s files, clients and dependencies. Validate that description once per release.

Each individual skill is still independently publishable and usable. Installing a skill never installs the whole library. Release Automation decides when to publish. A standalone skill needs a working install and all referenced scripts. Provide a Node API only when there is an actual programmatic operation.

**Example**  Install Research Spike for one client and update only its changed files on another.

**Judgment and code** · 5/5 · Code

- **Agent**  /aiur-skill-sync previews the requested version, selected clients and affected files before installation and reports any local conflicts.
- **Code**  Install only declared files and dependencies, validate referenced scripts and preserve local edits through upgrades and rollback.
- **Proposed change**  Replace filename rules with explicit package declarations and keep version publishing in Release Automation.
- **Native alternative**  Prefer native skill installation. Retain packaging checks only for missing scripts, version mismatches and content shared across agent tools.
- **MCP**  Installing or updating a skill changes executable inputs. Run that only in the project’s authorized environment.
- **Risk**  A shared abstraction can become a mandatory installation.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packaging/npm/aiur-cli/scripts/bundle-skills.cjs#L6-L21)**  The CLI bundler selects directories starting with aiur- and requires four named skills before copying them.

**Review checks**

- Time a clean install and an update. Verify the intended version works and no unrelated skill or local customization changed.
- Install one declared /aiur- skill on each target client. Reject a missing prefix, a duplicate action or an update missing its helper.
- Test the /aiur-meta-improve workflow as an independent install in Claude and Codex. Preserve a project’s opt-out and do not install a listener.
- Install two components that share one skill. Install either alone, add the other, remove either and run offline. Resolve every required guide and shared reference from its authoritative source. Check aliases and changing versions.

### Agent Skills · `agent-skills`

Give agents practical instructions and examples for each installed component.

Package a short guide with the scripts, templates and references needed for a specific task. Describe when to use the component, which versions work and how to check the result. Test the example in a clean project so missing files surface before release. Expose the installed version and file digest to Agent Roles. Installation alone cannot prove that the worker received an instruction. Publish the procedure and only the references it needs. Generate each shared entry from installed capabilities. A second install must preserve existing routes, including offline use after removing either package.

**Earlier evidence**  Aiur has worker and Executor skills. Its CLI bundles selected skill folders. Full component coverage and independent versions are proposed.

**Example**  Teach a new agent to look for overlapping work before it starts editing.

**Check**  Start from the same clean project. Check the selected tool, prerequisites, result and unnecessary changes. Install two components sharing a skill, remove either and exercise the remaining route with no checkout or network. Verify every required reference resolves once.

**Skill guidance**  Install only selected skills, then verify discovery from a clean session.

C11 Surfaces · Docs and skills · Registry [skills](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/skills.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/packaging/npm/aiur-cli/scripts/bundle-skills.cjs#L5-L21) · [skill-sync](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/skill-sync/SKILL.md) · [OGM coverage tests](https://github.com/its-everdred/open-game-maker/blob/1f79a556cc3f951075afe11fccd9c658f4ec1ac3/packages/gm-cli/test/skills-index.test.ts#L21-L46)

### Skill Sync · `skill-sync`

Install and update selected skills together with their scripts and references.

Choose the projects and agent clients to update, then select a pinned version or release channel. The tool checks compatibility and reports the files it would change. It preserves local edits and verifies that installed instructions can find their supporting scripts.

**Earlier evidence**  The shared skill-sync tool links several agent clients and syncs shared sources. Published versions per skill and channel selection are proposed.

**Example**  Give two agent clients the same tested version of the research skill.

**Check**  Start from the same clean project. Check the selected tool, prerequisites, result and unnecessary changes.

**Skill guidance**  Compare installed skill versions and preview changes before syncing.

C11 Surfaces · Docs and skills · Registry [skills](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/skills.json)

[Source](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/skill-sync/SKILL.md)

[Back to build order](README.md#build-order)

---

## BO-42

**Skill Directory** · `group-discovery` · `/aiur-tools discover` · Wave 2 · Impact rank 52

Find tools for a task or inspect a project for recurring work worth simplifying.

**Integration prerequisites**  [BO-04](area-14.md#bo-04)
**Direct dependents**  [BO-56](area-12.md#bo-56)

**Suggested sequence**  Follow [BO-41](area-12.md#bo-41) when practical.

Let an agent start at aiur.team and find the smallest useful operation, including a native path when that is faster.

**Why group these capabilities**  A workflow audit is a way to query the same capability directory. A single index can answer both a direct lookup and a symptom-based query.

Allow plain-text lookup without repository access. The audit is opt-in and read-only. Prefer a suitable native tool, including when no Aiur install is useful. Link to the native install route, optional integrations and last tested consumer for the chosen operation.

**Example**  Inspect repeated build setup and compare existing caching with prewarming. Return an empty shortlist when the existing workflow wins.

**Judgment and code** · 2/5 · Skill-led

- **Agent**  /aiur-tools discover interprets the requested outcome, checks for existing native tools and recommends a small trial or no install.
- **Code**  Generate one searchable directory from component declarations and resolve exact operation IDs, installed versions and supported hosts.
- **Proposed change**  Reuse the directory for optional read-only workflow reviews and leave diagnosis to the agent instead of building a recommendation service.
- **Native alternative**  Prefer an agent’s tool search when it can find the smallest useful operation from the project URL, including a valid no-match result.
- **MCP**  Start with the published index and native tool discovery. Avoid a second catalog that drifts from the host.
- **Risk**  A shared abstraction can become a mandatory installation.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/website/docs-app/reference/components.data.ts#L42-L62)**  The documentation loader reads sorted component files from the registry and fingerprints their contents.

**Review checks**

- Test discovery by name, symptom and shared skill route. Use a namespaced operation ID to disambiguate. Adding another provider must leave existing scripts unchanged. Time the path from the URL to a verified result.
- Add a second tool under /aiur-usage and verify that a saved operation still resolves identically while recommendations can change.
- Route slowdown, experiment, canary and /aiur-meta-improve requests to the smallest usable tool or recipe. Distinguish review from permission to patch.
- The native package manifest owns install dependencies, optional features and version ranges. Leave resolution to that ecosystem. Consumers pin working combinations with their usual lockfiles. A build-order edge, a test partner or an available skill is never evidence of an install dependency.
- Only add facts the native package cannot express. Identify which operation needs a tool, service or host feature, when it is needed, and what still works without it. Omit this metadata entirely when the package and its example are sufficient.
- Require every Aiur skill to start with /aiur-. Keep earlier names searchable. Resolve the exact component, action and context. Preview bare or ambiguous requests. Check the rendered directory and skill index against the owned guides. Disallow competing routes and missing references.

### Skill Directory · `skill-directory`

Find the right installed skill for a task through a single /aiur-tools entry point.

Describe what you want to do and the directory returns matching skills, required inputs and a short example for each. It checks what is available locally and loads detailed instructions only for the chosen skill. Missing tools are identified before work starts. Generate the same routes for aiur.team, the public catalog and /aiur-tools. Include every package explicitly, even when its skill name lacks the aiur- prefix. When two components share a skill, use the selected component, action and task context to open one procedure. Resolve common rules by reference. An ambiguous request can preview options without writing anything.

**Earlier evidence**  aiur-about lists surfaces. A coverage script checks names. A task-based directory generated from component metadata is proposed.

**Example**  Ask how to find a duplicate ticket and get the relevant search instructions.

**Check**  Start from only the URL and a task. Test exact names, synonyms and tasks with no match. Time to a correct, usable result including every lookup and install. Follow /aiur-work-start through a ticket and then a claim. Check the selected procedure and the single ownership reference. Reject a broken alias or two owners for the same route.

**Skill guidance**  Route by the task and installed versions. Link to the smallest relevant skill and example.

C11 Surfaces · Docs and skills · Registry [skills](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/skills.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/.claude/skills/aiur-about/SKILL.md#L40-L67) · [aiur-about](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/.claude/skills/aiur-about/SKILL.md) · [Skill bundler](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/packaging/npm/aiur-cli/scripts/bundle-skills.cjs#L6-L21) · [OGM context router](https://github.com/its-everdred/open-game-maker/blob/1f79a556cc3f951075afe11fccd9c658f4ec1ac3/skills/gm-scope-options/SKILL.md#L6-L11) · [OGM shared rule](https://github.com/its-everdred/open-game-maker/blob/1f79a556cc3f951075afe11fccd9c658f4ec1ac3/skills/gm-ui-hud/references/image-distortion.md#L1-L6)

### Workflow Audit · `workflow-audit`

Find repetitive work in a project and recommend only tools that would help.

Read the developer’s goal, scripts, recent delays and existing tools within the allowed scope. Search by task and outcome, check installed options, then compare the smallest candidate against a direct agent. Return evidence, setup costs, missing capabilities and a reversible trial. An empty shortlist is useful.

**Earlier evidence**  The aiur.team guide helps an agent set up the factory. The current explainer describes components. A read-only workflow assessment and comparison against direct work are proposed.

**Example**  Repeated dependency installs slow down parallel runs. Check the existing cache and time setup across isolated workers before suggesting Workspace Prewarming.

**Check**  Give the same project to a direct agent and to one using the directory. Check relevant findings, bad recommendations, time spent searching and total time through the chosen task.

**Skill guidance**  Inspect within scope, cite the bottleneck, offer up to three candidates and explain when to skip each one.

C11 Surfaces · discovery aiur.team llms.txt workflow optimization workflow gaps search tools recommend · No direct registry match

[Agent entry point](https://aiur.team/llms.txt) · [Component index loader](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/reference/components.data.ts#L9-L45)

[Back to build order](README.md#build-order)

---

## BO-56

**Documentation Site** · `documentation-site` · `/aiur-tools docs` · Wave 3 · Impact rank 59

Publish aiur.team, its searchable component directory and the docs from the same release data.

**Integration prerequisites**  [BO-42](area-12.md#bo-42), [BO-47](area-10.md#bo-47)
**Direct dependents**  [BO-77](area-14.md#bo-77)

**Suggested sequence**  Follow [BO-43](area-06.md#bo-43) when practical.

Ship the single-page aiur.team homepage with Docs and the agent directory. Use one release catalog for search, icons, skill guidance and examples. Preserve existing links.

Give every component a page that uses the Aiur design system and shows how to install and use it alone. Include its skill, settings, supported clients, factory example and migration steps. Carry over existing links, product navigation and both color themes. Let an agent start at the root URL, find plain-text task routes and inspect benchmark evidence before choosing a tool. Generate the web page and machine-readable records together. Keep the public homepage to a single page. Include the interactive ticket lifecycle, the skill-to-code spectrum, a compact task directory and a path for agents. Give installation instructions for verified releases. Label proposals separately and explain what still needs to be built.

**Earlier evidence**  The VitePress site already consumes Aiur styles. Updating its structure, instructions, examples and screenshots is in scope. The live site has not been changed.

**Example**  Release a new Khala frontend, then verify the themed embed example on a phone and desktop from the published package.

**Skill guidance**  Test standalone examples and document compatibility, migrations and rollback before releasing a changed component.

C11 Surfaces · Docs and skills · Registry [docs-site](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/docs-site.json)

[Live Docs](https://aiur.team/docs/guide/quick-start) · [Docs theme](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/.vitepress/theme/index.ts) · [Design tokens](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/packages/aiur-style/src/tokens/tokens.json)

**Judgment and code** · 3/5 · Shared

- **Agent**  Write task-oriented examples and migration guidance, then test whether a fresh agent can discover the smallest useful tool.
- **Code**  Generate pages and machine records from the same declarations, run installation examples and check links and supported versions.
- **Proposed change**  Let authors explain tradeoffs while the release pipeline verifies capability claims and preserves existing product navigation.
- **Native alternative**  Generate reference material from package declarations with existing documentation tools. Keep curated onboarding and stable public links.
- **MCP**  Publish stable links, an agent index and verified examples. Basic discovery must work before connecting a server.
- **Risk**  A shared abstraction can become a mandatory installation.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/website/docs-app/.vitepress/config.ts#L19-L38)**  The existing documentation build switches products through VitePress and gives each product its own navigation and search index.

**Review checks**

- Hand a fresh agent only the root URL. Verify it can find, validate and use the smallest supported tool or correctly decline. Include all reading and setup time. Check that public search, component pages and the agent index all list the same supported releases and distinct icons. Test the interactive lifecycle and catalog on a phone, with the keyboard and with reduced motion. Check dashboard examples and screenshots against the approved board revision, including the current Build Order view.
- Rename an operation and require the old URL, updated skill instructions and generated index to resolve consistently.
- Use the approved canvas and current shipped Build Order view for desktop and phone documentation.
- Audit the comparison at release against versioned sources. Exclude unreleased features and keep documentation separate from measured results.
- Verify each public prompt in a Claude Artifact and Codex Site with a single component. Check that a meaningful interaction changes the result. Label simulation and show no fake live status.

[Back to build order](README.md#build-order)

---

## BO-55

**Research Spike** · `research-spike` · `/aiur-research-spike` · Wave 1 · Impact rank 62

Investigate open questions and turn the findings into an actionable plan.

**Integration prerequisites**  —
**Direct dependents**  [BO-77](area-14.md#bo-77)

Turn an open question into a reusable evidence trail. Search earlier findings before sending more agents to investigate.

Start with the existing request, decisions and evidence. Save new findings in ordinary GitHub Markdown. Link a correction to the claim it changes and cite the authoritative decision. A proposed Obsidian view can use the same files, without a second copy. Start with a skill over existing search, citation and versioning tools. Add a reusable helper only for a demonstrated repeatable gap.

**Earlier evidence**  The shared research-spike skill already accepts a request or existing tickets. Aiur delegates research to it.

**Example**  Check which parts of a proposed fork workflow already exist in Open Game Maker.

**Skill guidance**  Search existing answers before asking. Cite the current evidence and any superseded claim. Confirm a fresh checkout contains every required link.

C1 Intake & Planner · Intake & planner Obsidian vault Markdown backlinks graph notes knowledge retrieval decisions · Registry [skills](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/skills.json)

[Source](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/research-spike/SKILL.md)

**Judgment and code** · 1/5 · Skill only

- **Agent**  Investigate unresolved questions, challenge earlier findings and explain which evidence changes the proposed design.
- **Code**  Use Git for version history and existing Markdown link checks to keep corrections traceable to their sources.
- **Proposed change**  Ship the research skill and examples without a dedicated research service or a second document store.
- **Native alternative**  Use native research and citations by default. Add a script only for a repeated evidence check the model cannot perform reliably.
- **MCP**  Let the agent gather and weigh evidence with its available sources. The research method is portable guidance.
- **Risk**  Two clients may act on different revisions of the same request.

**[Audit finding](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/research-spike/SKILL.md#L15-L27)**  The existing research skill separates settled decisions from proposals and asks authors to link evidence to affected decisions.

**Review checks**

- Ask fresh agents to recover a corrected fact and its source. Compare direct search with linked notes, including time, errors and duplicate questions. Repeat without Obsidian.
- Give two fresh agents a superseded claim and require both to find the correction without Obsidian.

[Back to build order](README.md#build-order)

---

## BO-63

**Artifact Bridge** · `artifact-bridge` · `/aiur-artifact-bridge` · Wave 2 · Impact rank 64

Get an artifact through an authorized helper when your agent cannot access it directly.

**Integration prerequisites**  [BO-20](area-04.md#bo-20)
**Direct dependents**  [BO-77](area-14.md#bo-77)

Reach an existing artifact through an authorized session only when the original caller lacks a native route.

Use the current session’s own artifact tool when it has access. Otherwise, an eligible helper can perform a narrowly scoped operation under an authorized account and return its result. Check the artifact identity and version. Treat uncertain writes as unresolved until the actual version is checked.

**Earlier evidence**  The existing artifact-bridge skill supports list, read, create and update through a one-shot Claude helper. The common Aiur route is proposed. Cross-login synchronization is a separate operation.

**Example**  A coding agent asks a helper to read one approved design artifact and returns the version it reviewed.

**Skill guidance**  Check native access, the approved account and operation. Return the requested result and version without copying unrelated content.

C11 Surfaces · Claude artifacts cross login bridge Codex · No direct registry match

[Existing skill](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/artifact-bridge/SKILL.md#L1-L19) · [Helper](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/artifact-bridge/scripts/artifact-bridge.sh#L1-L17)

**Judgment and code** · 2/5 · Skill-led

- **Agent**  Identify the exact artifact and revision, prefer native access and request only the missing operation through an authorized helper.
- **Code**  Check target and revision, constrain the helper to the requested action and reconcile uncertain writes before allowing retries.
- **Proposed change**  Retain the one-shot helper but replace a retry warning with a required check of the actual artifact version.
- **Native alternative**  Bypass the bridge when the caller can access the exact artifact and revision directly. Never bridge around a refusal.
- **MCP**  Prefer direct artifact access. Use an authorized bridge only for a genuine gap and keep original access boundaries.
- **Risk**  A client may duplicate policy or show unconfirmed success.

**[Audit finding](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/artifact-bridge/scripts/artifact-bridge.sh#L181-L196)**  On timeout the bridge warns that an artifact may already have changed and advises checking before retrying.

**Review checks**

- Compare native read or an authorized manual relay with a bridged read. Verify the exact same artifact and revision. For writes, a lost reply must never produce two edits.
- Lose the reply after a successful update and verify a second helper cannot apply the same edit again.

[Back to build order](README.md#build-order)

---

## BO-67

**MCP Builder** · `mcp-builder` · `/aiur-mcp build` · Wave 1 · Impact rank 68

Help any project expose an existing operation and check that the MCP result matches direct use.

**Integration prerequisites**  —
**Direct dependents**  [BO-77](area-14.md#bo-77)

**Suggested sequence**  Follow [BO-53](area-01.md#bo-53) when practical.

Use existing SDKs to help any project expose and test one operation. Start with a skill and shared checks. The Aiur host is an optional integration target.

Start with a skill and the project’s existing SDK or native scaffolding. Select a narrow operation, provide a useful description and test discovery, input, scope, results and failure behavior. Reuse conformance checks from Component Tests. Add a code generator only for proven repetition. This authoring aid is independent of the running MCP Server.

**Earlier evidence**  Proposed for Aiur and other repositories. Existing MCP SDKs provide protocol support. Aiur would add reusable instructions, bindings and parity tests.

**Example**  Expose a game editor’s listScenes function to agents without giving them the full editor API.

**Skill guidance**  Choose Rust or TypeScript. Verify discovery, valid input, invalid input, denied calls and safe retries for writes.

C11 Surfaces · No direct registry match

[Official MCP SDKs](https://modelcontextprotocol.io/docs/sdk) · [MCP tool catalog](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/agent_tools/catalog.ex) · [Example skill](https://github.com/anthropics/skills/blob/main/skills/mcp-builder/SKILL.md) · [Claude Code connections](https://code.claude.com/docs/en/mcp) · [Khala tool registry](https://github.com/aiur-team/khala/blob/19421c70f4770fd5ea373e4329ddecb76449d12f/packages/agent/src/mcp/registry.ts#L12-L32)

**Judgment and code** · 2/5 · Skill-led

- **Agent**  Have the skill select useful operations, describe when to use them and identify which actions need confirmation.
- **Code**  Read the owner’s schemas, bind existing handlers with the chosen SDK and compare direct calls with MCP calls.
- **Proposed change**  Use the existing SDK and available native scaffolding. Keep the reusable skill and checks independent of the Aiur server.
- **Native alternative**  Use a native tool generator when its output passes the same schema, permission and behavior checks. Keep the recipe and contract examples.
- **MCP**  Use native scaffolding where it works. Reuse Aiur fixtures for equivalence checks and keep generation out of the runtime.
- **Risk**  A shared abstraction can become a mandatory installation.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/agent_tools/dispatch.ex#L19-L42)**  Aiur’s dispatcher already derives tool specifications and resolves calls using the same list of handler modules.

**Review checks**

- Expose one operation in an unrelated project using its preferred SDK. Compare the same result directly and through MCP. Repeat with the Aiur host as a separate integration check.
- Expose one read operation, verify the same direct and MCP results and confirm an unselected write remains unavailable.

[Back to build order](README.md#build-order)
