# Agent Roles and starter profiles

[Build order](README.md#build-order) · [Agent Runner](area-04.md#bo-01) · [Build Order component](area-03.md#bo-40) · [PR Evidence Check](area-06.md#bo-10)

**Research proposal · 15 December 2026**. Ship a small role resolver with Agent Runner, plus an optional set of editable engineering profiles. Users can inspect a profile with a direct task and no ticket. Projects supply their own roles, skills and tool bindings. The nine profiles below are examples for review. No third-party skill has been bundled or approved.

[Provider routes and proof](implementation/launch/PROVIDERS.md) · Claude and Codex examples illustrate individual paths. For any harness, verify the required role on the receiving session. A successful Khala join, login or model lookup alone carries no role evidence.

[Immediate V1 instructions](implementation/launch/ROLES.md) · [Claude and Codex handoffs](implementation/launch/DELEGATION.md) · [Current OGM comparison](implementation/launch/DELEGATION.md#how-a-worker-gets-the-right-brief)

The nine profiles below explore the design. Use one short role for current work. The earlier 16-role OGM example is historical. The December 20 comparison finds 18 roles and 45 distinct required skill names, reinforcing the need to resolve by step and revision.

## One assignment from planning through verification

Suppose a team requests a searchable activity feed. Build Order breaks it into useful deliverables. A design step proposes the screen. Once the data contract is agreed, UI and API work can proceed in parallel against a shared fixture. QA exercises the combined result. The same worker can do several steps.

| Track or step | Suggested role | Required input for this step | Observable result |
|---|---|---|---|
| Define search terms | planning | Current request and existing tickets | Agreed examples, including no results |
| Define the query contract | architecture | Existing API and data owner | Sample request, response and fallback |
| Prototype the search box | design | Product decisions and existing interaction patterns | Approved reference if review is required |
| Implement filtering | backend | Contract and project test command | Tests for access, paging and empty results |
| Build the panel | frontend | Approved states and query fixture | Matched phone and desktop views |
| Verify the journey | qa | Built revision and seeded records | A repeatable end-to-end result |

A typo fix needs none of this process. No extra ticket, agent, review or dependency is implied by a role. The framework should also work with the single-agent version of mock, prototype and implementation. Use the design role for the mock, prototype-specific guidance while iterating and the frontend role with the approved reference for implementation.

An unexpected change of specialty can happen on the same ticket. [Check the next affected step](implementation/launch/DELEGATION.md#changing-roles) against the current grant and delivery receipts before taking action.

## Who owns what

A profile may reuse the same general skill or subskill as another role. Choose the [smallest relevant branch](implementation/integration/SKILLS.md) for the active step. A role may require an action or rule directly without loading any parent menus. [Sharing guidance](implementation/integration/INTERFACES.md#sharing-guidance) creates no prerequisite between the components. Required content still needs a delivery check even when the component that authored it is absent.

- **Build Order, BO-40** stores role IDs on an epic, track or step. A planner can propose tags using acceptance criteria. Project rules apply known mappings automatically. Show where each tag came from and allow corrections. Unknown mappings remain visible. Only a real input dependency creates a graph edge.
- **Agent Roles inside Agent Runner, BO-01** accepts explicit role inputs or the active ticket context. Preview the combined instructions and capabilities without starting an agent. Deduplicate shared content. Required wins over suggested. Project requirements survive ticket text overrides. Roles never grant permissions. An unprofiled direct call still needs only the normal runner inputs.
- **Skill Manager, BO-41** supplies the selected skill versions and content. Project settings can point at native skills, pinned packages or local instructions. Resolve only the current step. Skill availability, delivery and successful action have different meanings.
- **Agent Runner and provider adapters** check the actual target workspace and model before dispatch and on resume. Record the active role, step, session, skill digest and how each required instruction reached the context. A native load with a verifiable receipt is sufficient. Otherwise deliver the required content directly. Never mark a directory entry or an overflow index as delivered. Record unknown delivery honestly.
- **PR Evidence Check, BO-10** verifies required outcomes against the right revision. If the project specifically mandates a tool, verify its result too. Keep a receipt for the relevant action and inputs. A supplied prompt cannot establish that an agent followed it. Standalone callers can invoke the same check on a saved result.
- **Experiments, BO-05** compares profiles and model combinations. Skill selection can improve over time. A project owner controls mandatory policy and any exception.

## What already exists

[OGM’s role table](https://github.com/its-everdred/open-game-maker/blob/80bc211e56cde7135f37841b0d3b1a535f275ddc/skills/gm-core/references/roles.md#L3-L55) contains 16 roles and 34 distinct required skill names. It separates game context from task roles and optional guidance. Its [configuration generator](https://github.com/its-everdred/open-game-maker/blob/80bc211e56cde7135f37841b0d3b1a535f275ddc/packages/game-repo-template/src/roles.ts#L40-L62) already translates project roles, phases and lanes into Aiur mappings. Keep OGM as the owner of that vocabulary.

A design ticket requires gm-core, gm-design-implement, gm-design-loop, impeccable, gm-ui-hud and gm-verify. Adding UI brings in gm-input, for seven distinct requirements across the two roles. [Design instructions](https://github.com/its-everdred/open-game-maker/blob/80bc211e56cde7135f37841b0d3b1a535f275ddc/skills/gm-design-implement/SKILL.md#L26-L35) call for matched captures, visual comparison, parity checks and playtests where applicable. A generic role resolver should preserve those choices without building game-specific commands into Aiur.

| Failure to test | Source | Proposed behavior |
|---|---|---|
| An explicitly requested role disappears when any phase exceeds budget | [OGM role selection](https://github.com/its-everdred/open-game-maker/blob/80bc211e56cde7135f37841b0d3b1a535f275ddc/services/builder/src/intake/feature-role-routing.ts#L47-L69) | Preserve all requested roles. Size the active step using actual files and show any incompatible combination before a worker waits. |
| A human-readable skill list does not trigger mandatory loading | [OGM ticket rendering](https://github.com/its-everdred/open-game-maker/blob/80bc211e56cde7135f37841b0d3b1a535f275ddc/services/builder/src/intake/render.ts#L114-L122) and [Aiur parsing](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/src/lib/aiur/agent_skills/preload.ex#L224-L280) | Carry explicit role IDs through the plan. Generate readable instructions from the same requirements. Reuse the feature and epic mapping. |
| An unreachable remote file or a large payload leaves a mandatory instruction out | [Aiur launch check](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/src/lib/aiur/agent_runner/skill_gate.ex#L25-L72) | Check on the machine doing the work. Load the complete required subset or explain the exact missing item. Keep optional content on demand. |
| Resume remembers a name even if the content was only indexed | [Aiur delivery tracking](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/src/lib/aiur/agent_skills/delivered.ex#L11-L41) | Compare actual session and content digests. Recheck after a role change, skill update or lost session. |
| A stale local report appears to prove current work | [Existing evidence checks](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/src/lib/aiur/agent_runner/required_evidence.ex#L12-L65) | Reuse the current checker. Associate reports with the relevant step, attempt, source revision and reference design. |

[Issue #8832 on long waits for oversized skill sets](https://github.com/aiur-team/aiur/issues/8832) explains the risk of blocking entire bundles. Validate profiles when they change. If a required item cannot fit, report one actionable problem for that step, identify the overage and offer a compatible worker, an approved smaller profile or a split. Let unrelated work continue. Recheck when inputs change. Do not create a new ticket state or wake an agent repeatedly.

## Nine proposed starter profiles

Each profile supplies a short required instruction, suggested tools and a success check. Projects can explicitly require a named skill, exact tool or verified equivalent. Third-party methods below are candidates for comparison. Check compatibility, licensing and the resolved upstream version before adopting them. Install only the selected profiles.

### Product planning

Use **planning** for a new request or change to existing scope.

- **Required instruction**  Find prior work, identify the user outcome and write acceptance examples. Reuse an existing ticket when the request overlaps.
- **Useful tools**  Ticket and pull request search
- **Candidates to try**  Compound ce-plan, BMAD analyst or PM
- **Evidence**  One scoped change linked to existing work, with an observable acceptance case.

### Architecture

Use **architecture** for a shared interface, migration or new dependency.

- **Required instruction**  Map existing owners and consumers. Compare reuse, removal and a small new interface. State the cost of reversal.
- **Useful tools**  Code search and dependency graph
- **Candidates to try**  BMAD architect, Matt Pocock improve-codebase-architecture
- **Evidence**  An ownership decision, an example caller and a compatibility or migration check.

### Product and UI design

Use **design** for a new experience or a change to a user flow.

- **Required instruction**  Read the product decisions and current design. Identify affected screens, interaction states, accessibility and phone behavior.
- **Useful tools**  Design reference and preview
- **Candidates to try**  Anthropic frontend-design, Impeccable or BMAD UX
- **Evidence**  A reviewable mock or prototype with named states and a recorded decision where required.

### Frontend implementation

Use **frontend** for a component or screen with an agreed design.

- **Required instruction**  Reuse existing controls. Preserve the chosen design in real data, empty, loading and error states. Check keyboard and narrow layouts.
- **Useful tools**  App preview and browser checks
- **Candidates to try**  Vercel React best practices for React projects, web-design-guidelines
- **Evidence**  Working behavior plus matched before and after captures for visual changes.

### Backend and data

Use **backend** for an API, persistent change or integration.

- **Required instruction**  Use the existing domain owner. Define error behavior, retry safety and compatibility before extending a contract.
- **Useful tools**  Project test runner and API or migration fixtures
- **Candidates to try**  Superpowers test-driven-development, stack-specific guidance where it fits
- **Evidence**  A passing contract test and a replay or rollback example where state changes.

### QA and verification

Use **qa** for acceptance, a regression or a cross-system flow.

- **Required instruction**  Reproduce the original behavior. Exercise the agreed outcome and one meaningful failure. Keep acceptance independent of the implementation claim.
- **Useful tools**  Test runner, plus browser automation for web journeys
- **Candidates to try**  Anthropic webapp-testing, BMAD end-to-end QA, Superpowers verification-before-completion
- **Evidence**  An observed result tied to the tested revision. Include reproduction steps on failure.

### Code review and simplification

Use **review** for a change ready for review.

- **Required instruction**  Review the diff against acceptance, current owners, duplication and test coverage. Separate blockers from optional cleanup.
- **Useful tools**  Change diff and test results
- **Candidates to try**  Compound ce-code-review or ce-simplify-code, Matt Pocock code-review
- **Evidence**  A verdict with file references, a concise rationale and any reproducible blocker.

### Diagnosis and reliability

Use **diagnosis** for a failed check, stalled run or recurring fault.

- **Required instruction**  Establish a reproducible failure, separate the trigger from the underlying cause and test one explanation at a time.
- **Useful tools**  Scoped logs and a replay fixture
- **Candidates to try**  Superpowers systematic-debugging or Compound ce-debug
- **Evidence**  A reproducer and a narrower regression check, or a documented unresolved cause.

### Release and documentation

Use **release** for a version, rollout or public behavior change.

- **Required instruction**  Identify affected consumers. Check the actual artifact and instructions. Establish a rollback path and a success measure.
- **Useful tools**  Package metadata, documentation checks and an isolated consumer
- **Candidates to try**  Compound ce-doc-review and the project release guide
- **Evidence**  A verified version and example in an independent consumer, with rollout authority checked separately.

## What to borrow from existing factories

- [Gas City packs](https://github.com/gastownhall/gascity/blob/main/docs/guides/understanding-packs.md) package reusable behavior separately from a particular installation. A [review formula](https://github.com/gastownhall/gascity-packs/blob/003b0da0707aabc5dd73f9208856563faf92694d/gascity/formulas/build-basic-review.formula.toml#L25-L72) runs acceptance, test evidence and simplicity reviews in parallel, then synthesizes the results. Offer that pattern for high-risk changes. Keep ordinary reviews small.
- [Mastra, from the team behind Gatsby](https://mastra.ai/about), has a [Factory phase model](https://github.com/mastra-ai/mastra/blob/main/mastracode/factory/README.md#phase-runners-automatic-starts-and-exit-tools). A phase can select its own skill and require a successful tool result before advancing. An agent can cover several phases without a new permanent persona.
- [BMAD](https://github.com/bmad-code-org/BMAD-METHOD/blob/main/docs/reference/skills-and-agents.md) provides useful examples of named planning, UX and architecture responsibilities. [Compound Engineering](https://everyinc.github.io/compound-engineering-plugin/) connects planning, implementation, review, simplification and saved learning. Keep these choices replaceable. [Superpowers](https://github.com/obra/superpowers) and [Matt Pocock’s engineering skills](https://github.com/mattpocock/skills) supply narrower methods a project can select independently.

## Adoption and recent activity

Observed on 15 December 2026. Rounded installation counts from [skills.sh](https://www.skills.sh/) and its [24-hour view](https://www.skills.sh/trending) can change. [Its methodology](https://www.skills.sh/docs/faq) measures opt-out CLI installation telemetry. An install can include a whole pack. Other distribution channels are missing. A single day shows activity, so the direction of long-term growth remains open.

| Candidate | All-time installs | Last 24 hours, where observed |
|---|---:|---:|
| [Matt Pocock, improve-codebase-architecture](https://www.skills.sh/mattpocock/skills) | 1.4M | 3.9K |
| [Anthropic, frontend-design](https://www.skills.sh/anthropics/skills) | 1.3M | 4.8K |
| [Matt Pocock, code-review](https://www.skills.sh/mattpocock/skills) | 1.0M | 4.1K |
| [Vercel, React best practices](https://www.skills.sh/vercel-labs/agent-skills) | 993K | 3.7K |
| [Vercel, web design guidelines](https://www.skills.sh/vercel-labs/agent-skills) | 987K | 4.5K |
| [Impeccable](https://www.skills.sh/pbakaus/impeccable) | 490K | 2.8K |
| [Superpowers, systematic debugging](https://www.skills.sh/obra/superpowers) | 378K | 1.5K |
| [Superpowers, verification before completion](https://www.skills.sh/obra/superpowers) | 318K | 1.3K |
| [Anthropic, webapp-testing](https://www.skills.sh/anthropics/skills) | 234K | 1.1K |
| [BMAD, architect](https://www.skills.sh/bmad-code-org/bmad-method) | 33K | — |
| [Compound Engineering, ce-code-review](https://www.skills.sh/everyinc/compound-engineering-plugin) | 4.3K | — |

## What improves the result

These studies ask different questions. None ranks a complete engineering role library on Aiur tasks.

- [SkillsBench v4, Table 3](https://arxiv.org/html/2602.12670v4) reports a change from 37.6% to 49.2% on 16 software engineering tasks with curated skills. The gain supports testing focused instructions for the work at hand.
- [SWE-Skills-Bench v2](https://arxiv.org/html/2603.15401v2) reports an average test pass ratio of 76.59% without versus 76.93% with skill access. Of 98 public skills, 92 lacked a statistically detectable direction under its test. Four helped overall, covering Viper configuration, Go Testify, JUnit 5 and FastAPI. They are candidates for matching stacks. These results do not validate a default for Rust or TypeScript.
- [WebDev-Skills-Bench](https://arxiv.org/html/2608.23067v1) found lower average pass rates within two attempts across four models when entire skill files were supplied. The changes ranged from −1.3 to −4.2 percentage points. Token cost rose 72% to 394%. This evaluation concerns functional behavior. Visual quality deserves a separate comparison.
- [Vercel’s Next.js evaluation](https://vercel.com/blog/agents-md-outperforms-skills-in-our-agent-evals) found the agent skipped the available skill in 56% of its cases. [Rams’ design comparison](https://www.rams.ai/guides/claude-design-skills) used six pages per skill across two marketing briefs and automated scoring. It makes UI UX Pro Max, Impeccable and frontend-design reasonable trial candidates. It cannot establish a preferred visual direction for an application.

## First trial and decision rule

**Historical role study · on hold.** This proposal varies the instructions a worker receives. The [A/B/C/D demo](benchmark/ABCD.md) varies the factory. Neither runs during ordinary work. Use [one relevant role](implementation/launch/ROLES.md) with the existing worker. Prepare a study only on request and wait for separate owner approval before any trial, paid or free.

If approved, start with architecture, frontend and QA. Choose representative completed changes on fixed revisions. Include a known regression, a component with an existing reusable owner, an approved design with phone and desktop states and a trivial edit. Run the same inputs separately on Claude and Codex. Keep effort, permissions, budget and tests constant. Randomize run order, repeat only within the approved scope and report sample counts and uncertainty.

| Arm | What the worker receives | Question |
|---|---|---|
| Direct | Task and normal project context | How good and fast is the native path? |
| Discoverable | The same task plus available optional skills | Does the worker choose a useful method? |
| Required | A compact current-step profile with a delivery record | Does guaranteed context improve the result? |
| Candidate | That profile with one named method changed | Is the benefit specific to the method? |

Use historical replays or isolated fixtures for arms that omit a real requirement. Never bypass a required check in a live project. Score architecture by correct ownership, avoidable duplication and compatibility. For design, use blind comparisons against the approved reference and run interaction tests. For QA, require the test to fail on the defective revision and pass on the fix. Track time to verified completion, setup time, retries, tokens, regressions and handoffs. Include incomplete work.

Adopt a default only for the tested scope when quality meets the agreed bar and verified delivery is at least as fast as the direct path. Mark insufficient evidence inconclusive. Keep project requirements enforced throughout. Recheck after changes to the skill, tool, model or native capabilities.

## Questions for the two reviewers

Which required skills were absent, merely listed or actually delivered? How often did missing tools or over-large profiles delay a start? Which role combinations produced unnecessary work? Where did a later reviewer catch a failure that a cheap role check would have caught earlier? Cite only anonymized counts and public references. Separate a missing record from a known missed action.
