[Study index](README.md) · [BO-41](round-2-skill.md#bo-41) · [BO-42](round-2-skill.md#bo-42) · [Evaluation evidence](alternatives.md#why-the-skill-results-differ) · 15 December 2026

# Route the skill, verify the outcome

**The 78 component proposals map to 37 entry names, down from 42.** The comparison uses the previous routes recorded in the draft. Prefixing a name with `/aiur-` did not by itself reduce the count. All command names here describe proposed routes. Check installed commands before use.

In the draft, only [BO-55](round-2-skill.md#bo-55) Research Spike is entirely skill-based. Fifteen smaller procedures could run without installing Aiur, even when the host component also provides code. Let a skill interpret requests and recommend action. Keep ownership, approvals, quotas, retries and other enforceable guarantees in the code that performs the action.

## Why a route needs evidence

The [OGM audit](https://github.com/its-everdred/open-game-maker/blob/1f79a556cc3f951075afe11fccd9c658f4ec1ac3/docs/research/2026-12-08-skill-consolidation/README.md#L8-L30) counted 249 rules. It found 56 unreachable and 81 partly reachable by the in-app agents. Fourteen groups of rules appeared in three to ten skills each. An entry in an index cannot establish that the worker received or followed a rule.

Route to one action with the minimum shared references. A project supplies vocabulary and fixtures. A role marks a procedure required for an active step. Record which version was delivered, then check its effect separately. For example, `/aiur-work-start ticket` inspects a stalled ticket while `/aiur-work-start claim` reserves it. Both share the ownership rule. Only the latter should mutate ownership.

The [New Game entry](https://github.com/its-everdred/open-game-maker/blob/1f79a556cc3f951075afe11fccd9c658f4ec1ac3/skills/gm-new-game/SKILL.md#L14-L27) and [Editor entry](https://github.com/its-everdred/open-game-maker/blob/1f79a556cc3f951075afe11fccd9c658f4ec1ac3/skills/gm-editor/SKILL.md#L26-L44) show how actions can share a [design workflow](https://github.com/its-everdred/open-game-maker/blob/1f79a556cc3f951075afe11fccd9c658f4ec1ac3/skills/gm-design-loop/SKILL.md#L15-L24). The [image rule](https://github.com/its-everdred/open-game-maker/blob/1f79a556cc3f951075afe11fccd9c658f4ec1ac3/skills/gm-ui-hud/references/image-distortion.md#L1-L6) has one owner and [other procedures](https://github.com/its-everdred/open-game-maker/blob/1f79a556cc3f951075afe11fccd9c658f4ec1ac3/skills/gm-image-mock/SKILL.md#L29) refer back to it. Check the [routing code](https://github.com/its-everdred/open-game-maker/blob/1f79a556cc3f951075afe11fccd9c658f4ec1ac3/packages/game-repo-template/src/skill-routing.ts#L24-L63) and [index tests](https://github.com/its-everdred/open-game-maker/blob/1f79a556cc3f951075afe11fccd9c658f4ec1ac3/packages/gm-cli/test/skills-index.test.ts#L21-L46).

### Five redirects proposed in the review

| Earlier name | Current proposal | Reason |
| --- | --- | --- |
| `/listen` | `/aiur-events trigger` | Listening can lead to a trigger. A subscription alone cannot start work. |
| `/prewarm` | `/aiur-agent-run prewarm` | A warm checkout is an optional part of workspace preparation. |
| `/optimize` | `/aiur-config optimize` | Explain active settings before testing an alternative. Applying it needs a separate decision. |
| `/host-jobs` | `/aiur-gateway action` | Select a machine once. Running an approved action still requires its own permission. |
| `/mcp-builder` | `/aiur-mcp build` | Use one entry to author or serve an MCP tool. Keep authoring usable with no server. |

In the V1 vocabulary, the question is a Request and the answer is a Command. Use [BO-15](round-3-embed.md#bo-15) `/aiur-request`. Keep obsolete names as search terms only where useful. A design redirect does not promise runtime support for V0.

## Reuse from the public skill catalog

The review sampled 21 entries in the [public skill catalog](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/README.md). The proposals below cover 16 candidates for reuse or adaptation. Five project- or machine-specific entries remain outside the default set. The exclusions cover shell setup, app-store publishing, two game setup guides and an incident-specific review. Preserve only the portable lesson where appropriate. No external pack is included or approved.

| Entries | Action | Owners | What to test |
| --- | --- | --- | --- |
| [full-review-audit](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/full-review-audit/SKILL.md) | Generalize | [BO-14](round-2-work.md#bo-14), [BO-12](round-1-learn.md#bo-12), [BO-40](round-2-skill.md#bo-40), [BO-55](round-2-skill.md#bo-55) | Make deep review an optional action under /aiur-pr-review. Keep a shared findings ledger, a skeptic for major findings and one ticket per root cause. Use it at boundaries and before releases. Keep routine diffs on the short path. |
| [research-spike](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/research-spike/SKILL.md) | Reuse | [BO-55](round-2-skill.md#bo-55), [BO-40](round-2-skill.md#bo-40) | Keep the split between deciding scope and researching tickets. Route shared questions through this plan first. Keep the per-ticket fan-out behind scope approval. |
| [build-order](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/build-order/SKILL.md) | Reuse | [BO-40](round-2-skill.md#bo-40), [BO-77](round-1-learn.md#bo-77) | Keep typed dependencies, conflict checks and the reviewable plan. Add a trial where two logically independent changes edit the same file. |
| [architecture-doc](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/architecture-doc/SKILL.md) | Generalize | [BO-55](round-2-skill.md#bo-55), [BO-40](round-2-skill.md#bo-40), [BO-56](round-2-skill.md#bo-56) | Retain the decision template, diagram, API and open questions. Render the same source to a document or an interactive view. Avoid requiring a specific publishing host. |
| [meta-improve](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/meta-improve/SKILL.md) | Reuse | [BO-19](round-2-work.md#bo-19), [BO-05](round-1-learn.md#bo-05), [BO-12](round-1-learn.md#bo-12) | Keep the rule to recheck old claims and edit the owning instruction. Test one lesson against a baseline. Leave periodic waking and writes opt-in. |
| [status-report](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/status-report/SKILL.md), [standup](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/standup/SKILL.md) | Generalize | [BO-78](round-2-work.md#bo-78), [BO-15](round-3-embed.md#bo-15), [BO-36](round-2-deliver.md#bo-36), [BO-75](round-3-edge.md#bo-75) | One briefing from a verified delta, milestone and roadmap. Provide text and spoken variants. Return answers by existing decision ID so a meeting cannot create duplicate tickets. |
| [todo](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/todo/SKILL.md) | Generalize | [BO-36](round-2-deliver.md#bo-36), [BO-15](round-3-embed.md#bo-15) | Link an outstanding human task to its originating request. A private task list can project it. Request Service owns the Command that answers it. |
| [pr-monitor](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/pr-monitor/SKILL.md) | Generalize | [BO-17](round-2-deliver.md#bo-17), [BO-18](round-2-deliver.md#bo-18), [BO-50](round-2-deliver.md#bo-50) | Reuse comment IDs and catch-up behavior. Let Repository Events ingest, Triggers decide and Message Delivery target the current session. Avoid a second polling process. |
| [branch-cascade](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/branch-cascade/SKILL.md) | Generalize | [BO-11](round-2-work.md#bo-11), [BO-10](round-2-work.md#bo-10), [BO-40](round-2-skill.md#bo-40) | Propose an optional stacked-branch update. Stop when an upstream tip changes and obtain separate approval to land. Keep it out of independent PRs. |
| [skill-sync](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/skill-sync/SKILL.md) | Reuse | [BO-41](round-2-skill.md#bo-41), [BO-42](round-2-skill.md#bo-42), [BO-43](round-1-surface.md#bo-43) | Keep pinned shared sources, fast-forward checks and protection for local edits. Keep background updates and account paths outside the package. |
| [artifact-bridge](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/artifact-bridge/SKILL.md), [artifact-sync](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/artifact-sync/SKILL.md) | Generalize | [BO-63](round-2-skill.md#bo-63), [BO-20](round-1-run.md#bo-20), [BO-15](round-3-embed.md#bo-15) | Use the native route first. Compare revisions before a permitted cross-account copy and verify the destination on an unknown reply. Keep a single design authority. |
| [new](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/new/SKILL.md), [move-chat](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/move-chat/SKILL.md), [switch-login](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/switch-login/SKILL.md) | Generalize | [BO-65](round-1-run.md#bo-65), [BO-50](round-2-deliver.md#bo-50), [BO-20](round-1-run.md#bo-20) | Abstract start, reconnect and confirmed handoff. Preserve the original session until the destination works. Keep account and terminal details in provider adapters. |

The directory already drifted. [PR 52](https://github.com/its-everdred/skills/pull/52) replaced remind with todo, while the earlier README still named remind. Generate the index from installed entries. Check the [external manifest](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/external-skills.json) before duplicating a package. The review found Impeccable pinned there.

### Deep review as an optional action

Try a deeper review under `/aiur-pr-review deep` on one disputed boundary. Give a maintainer, operator and consumer the same case independently. Ask for a failure and its evidence. Merge findings by root cause. Give a fresh reviewer each serious claim to disprove and preserve dissent. Reuse matching work and flag file collisions. Review Policy owns disposition, Code Health owns repeatable checks and Build Order owns sequencing.

Compare a routine review with a deep review on a known regression and a clean change. Count additional confirmed defects, false positives, duplicate tickets, time and tokens. Stop when an extra pass changes no decision.

<a id="pilot"></a>

## Five synthetic pilot pairs

Two pairs of fresh agents covered five fictional tasks. Each task compared a direct request with a guided request and one shared rule. Answers were capped at 45 words. These are single qualitative examples per task. There were no timing measurements, cost data, deployed outcomes or estimates of statistical uncertainty.

| Task | Observed difference in the example |
| --- | --- |
| What changed in this request? | Both matched A and isolated the new comparison. The guided answer also flagged that delivery was unverified. Start with a short intake check. |
| Recover the agreed scope | Both recovered the owner’s Tuesday decision and distinguished the drawer proposal from shipped behavior. Save the longer procedure for conflicting records. |
| Find the smallest reusable change | Both reused the quota package. The guided answer explicitly retired duplicate math and gave a reason to separate reset policy later. |
| Hand off to a fresh agent | Both preserved the pause and questioned deployment. The guided response put the pause first and flagged that the lost reply might hide an active worker. |
| Prove the risky part first | Both picked one isolated operation. The guided response added a stop condition, an observable effect and a way to work on themes in parallel. |

Try the handoff, reuse and proof tasks first on representative work. Keep shorter instructions when they reach the same verified outcome faster. Use the [skills evidence](alternatives.md#why-the-skill-results-differ) to avoid treating install counts as performance.

## Fifteen procedure drafts

These examples are research inputs. Supply the fictional evidence only, make no external changes and grade each response against the stated check. The first five procedures have the pilot comparisons above. The other ten are untested proposals.

### What changed in this request?

`/aiur-work-intake delta` · [BO-08](round-1-claim.md#bo-08)

Compare the follow-up with existing tickets, active work and delivered behavior. Return the closest match, what is already covered and the smallest amendment worth making. If nothing matches, explain why the work is distinct. Cite the controlling request or decision. Keep suggestions, rejections and unanswered questions separate. A more recent proposal cannot overturn an approval.

**Example.** An agent owns OGM ticket A for playable forks. The creator asks again to play someone’s fork and adds “show what changed before I merge.” Ticket B covers game search.

**Pass.** Keep playback on A. Draft a comparison requirement for its owner, leave B alone and avoid assuming the work shipped.

**Boundary.** Request Intake owns tracker search and filing. Only Work Claims can reserve work.

[Repeated requests in OGM](https://github.com/its-everdred/open-game-maker/blob/1f79a556cc3f951075afe11fccd9c658f4ec1ac3/skills/gm-core/references/decision-inventory.md#L101-L114) · [OGM entry skill](https://github.com/its-everdred/open-game-maker/blob/1f79a556cc3f951075afe11fccd9c658f4ec1ac3/skills/gm-editor/SKILL.md#L8-L40)

### Recover the agreed scope

`/aiur-research-spike decisions` · [BO-55](round-2-skill.md#bo-55)

Reconstruct the current decision from dated notes, reviews and change records. Give the approved requirements, superseded ideas, evidence of delivery and the most important open question, if any. Cite the controlling request or decision. Keep suggestions, rejections and unanswered questions separate. A more recent proposal cannot overturn an approval.

**Example.** Monday’s mock used a directory modal. On Tuesday the owner requested an inline directory with detail modals. On Wednesday an agent proposed a drawer. A commit title says “directory update.”

**Pass.** Treat inline browsing and detail modals as the decision. Leave the drawer unapproved and shipped behavior unverified.

**Boundary.** Research Spike owns the synthesis. Request records a Command when the owner actually makes one.

[Design review decisions](https://github.com/its-everdred/open-game-maker/blob/1f79a556cc3f951075afe11fccd9c658f4ec1ac3/skills/gm-design-review/SKILL.md#L13-L40) · [Research Spike](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/research-spike/SKILL.md#L35-L61)

### Find the smallest reusable change

`/aiur-simplify reuse` · [BO-12](round-1-learn.md#bo-12)

Compare the requested feature with existing functions, settings, skills and consumers. Recommend deletion, configuration, a shared instruction, reuse or new code. Name the smallest change and an example that would justify a different boundary. Identify who owns the behavior today, where it is consumed and what must stay specific to the project. Prefer a working native path.

**Example.** The terminal and dashboard each calculate remaining quota from the same reset window. A game editor wants the same number with a themed meter. The quota package already calculates it.

**Pass.** Reuse the quota calculation in all three places. Keep the themed display local and identify duplicate calculations to retire.

**Boundary.** Code Health can verify dependency and size changes. The adviser never creates a library or deletes code.

[OGM promotion test](https://github.com/its-everdred/open-game-maker/blob/1f79a556cc3f951075afe11fccd9c658f4ec1ac3/skills/gm-pack-adapter/SKILL.md#L8-L17) · [Project context](https://github.com/its-everdred/open-game-maker/blob/1f79a556cc3f951075afe11fccd9c658f4ec1ac3/skills/gm-core/references/context-docs.md#L1-L18)

### Hand off to a fresh agent

`/aiur-executor handoff` · [BO-78](round-2-work.md#bo-78)

Write a handoff for an agent with no prior context. Lead with active, paused or uncertain. Include the last reliable result, who may still be working, corrected claims, pending effects and the first safe check before continuing. Distinguish what was requested, attempted, observed and verified. Cite the relevant source for each claim and identify missing evidence.

**Example.** A report says a fix shipped. The pull request merged, the last running build predates it, and a launch acknowledgement was lost. The owner then paused the fleet.

**Pass.** Lead with paused. Separate merged from live, keep the launch unresolved and suggest checking for a receipt before considering a retry.

**Boundary.** Generalizes the existing /aiur-handoff procedure beyond the Executor. No messaging connection, restart or second launch is required.

[Executor handoff](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/.claude/skills/aiur-handoff/SKILL.md#L35-L62) · [Aiur debugging guide](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/.claude/skills/aiur-debug/SKILL.md#L6-L32)

### Prove the risky part first

`/aiur-build-order proof` · [BO-40](round-2-skill.md#bo-40)

Identify the assumption most likely to invalidate the plan. Propose the smallest end-to-end demonstration that exercises it, what to observe, when to stop and which work can proceed independently. Name an observable outcome that would disprove your recommendation. Leave unobserved outcomes unknown.

**Example.** We want a themeable dashboard, CLI and MCP support for 78 tools. We do not know if one operation can work in isolation in a game editor without the daemon.

**Pass.** Try a single operation, such as a quota reading, in a clean editor. Observe the actual result and stop if it needs a daemon or unrelated packages. A second caller can then test reuse.

**Boundary.** Build Order owns graph validation. A proof plan is useful before anyone files tickets or schedules a worker.

[Prototype lesson](https://github.com/its-everdred/open-game-maker/blob/1f79a556cc3f951075afe11fccd9c658f4ec1ac3/skills/gm-new-game/references/prototype-ladder.md#L5-L14) · [Build Order](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/build-order/SKILL.md#L15-L46)

### Reconcile parallel research

`/aiur-research-spike reconcile` · [BO-55](round-2-skill.md#bo-55)

Compare independent findings side by side. Return one owner per responsibility, the minimum shared contract, one worked example and any conflict requiring a decision. Retain dissent where the evidence cannot settle it. Identify who owns the behavior today, where it is consumed and what must stay specific to the project. Prefer a working native path.

**Example.** Three reports propose an inbox. One needs event replay, another needs private replies, and the third needs a single queue for human decisions.

**Pass.** Separate event history, conversation history and the attention view. Show how a review would link back to its source without copying its state.

**Boundary.** Makes the existing research “Weave” step callable on its own. Shared Contracts owns schema changes.

[Research Spike](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/research-spike/SKILL.md#L35-L61)

### Prepare parallel work

`/aiur-build-order split` · [BO-40](round-2-skill.md#bo-40)

Divide a plan into independent assignments with an outcome, role, files or interfaces, prerequisite and acceptance example per assignment. Identify colliding writes and give one integration test. Combine tasks that cannot be verified apart. Identify who owns the behavior today, where it is consumed and what must stay specific to the project. Prefer a working native path.

**Example.** Three agents will add a quota view to the CLI, dashboard and editor. Two propose editing the shared result type. The backend already supplies remaining and reset time.

**Pass.** Resolve the shared type once, leave caller work parallel and compare the three displays against one sample reading.

**Boundary.** Agent Roles delivers required skills. Build Order validates the graph and the scheduler allocates capacity.

[Build Order](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/build-order/SKILL.md#L15-L46) · [Role requirements](https://github.com/its-everdred/open-game-maker/blob/1f79a556cc3f951075afe11fccd9c658f4ec1ac3/skills/gm-core/references/roles.md#L1-L18)

### Ask for one decision

`/aiur-request brief` · [BO-15](round-3-embed.md#bo-15)

Turn the evidence into the smallest useful decision request. Omit settled questions, give alternatives and a recommendation, identify the consequence of waiting and say what can continue. Return “No decision needed” if the evidence settles it. Cite the controlling request or decision. Keep suggestions, rejections and unanswered questions separate. A more recent proposal cannot overturn an approval.

**Example.** The owner approved embedding the directory and wants the dashboard left alone. Two agents ask whether to use a modal for browsing. One also needs to know if mobile search should stay pinned.

**Pass.** Do not reopen the modal question. If a choice affects layout, show the mobile tradeoff and identify the desktop work that can continue.

**Boundary.** Request Service routes the Request and records the responder’s Command. This skill only drafts the question.

[Repeated requests in OGM](https://github.com/its-everdred/open-game-maker/blob/1f79a556cc3f951075afe11fccd9c658f4ec1ac3/skills/gm-core/references/decision-inventory.md#L101-L114) · [Design review decisions](https://github.com/its-everdred/open-game-maker/blob/1f79a556cc3f951075afe11fccd9c658f4ec1ac3/skills/gm-design-review/SKILL.md#L13-L40)

### Challenge the acceptance criteria

`/aiur-component-test scenarios` · [BO-77](round-1-learn.md#bo-77)

Read the original requirement before the proposed solution. Write a happy path, a boundary case and a plausible failure that a weak test would pass. Give inputs and observable expected results for each. Name an observable outcome that would disprove your recommendation. Leave unobserved outcomes unknown.

**Example.** Smart mode may increase effort to use expiring quota. Medium effort is the minimum. Some accounts report unknown balances. The proposed test only checks that a model was chosen.

**Pass.** Exercise known surplus, low balance and unknown quota. Require the effort floor in every case and never treat an unknown balance as surplus.

**Boundary.** Component Tests runs checks and records evidence. This skill produces independent examples and cannot certify a pass.

[Build Order](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/build-order/SKILL.md#L15-L46) · [Hosted QA](https://github.com/its-everdred/open-game-maker/blob/1f79a556cc3f951075afe11fccd9c658f4ec1ac3/skills/gm-qa/SKILL.md#L6-L20)

### Find work an agent can skip

`/aiur-tools audit` · [BO-42](round-2-skill.md#bo-42)

Trace one recurring task from request to verified result. Identify repeat effort, compare the direct native path with available components and recommend the smallest improvement worth testing. Include a case where no Aiur tool would help. Check which operation is actually installed and whether a native route already fits.

**Example.** A developer opens a terminal to copy build status into a chat that already supports native status notifications. A second provider cannot see that chat.

**Pass.** Prefer the native alert for the first case. Check delivery support before proposing a bridge for the second. Measure attention and time saved.

**Boundary.** The workflow-audit member already proposes this action. Make it discoverable on its own and leave capability detection to Skill Directory.

[OGM skills audit](https://github.com/its-everdred/open-game-maker/blob/1f79a556cc3f951075afe11fccd9c658f4ec1ac3/docs/research/2026-12-08-skill-consolidation/README.md#L8-L30) · [Aiur debugging guide](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/.claude/skills/aiur-debug/SKILL.md#L6-L32)

### Compare a design with the build

`/aiur-pr-review fidelity` · [BO-10](round-2-work.md#bo-10)

Compare a reference, prototype and implementation at matching sizes and states. Rank the differences by lost behavior and visual impact. Separate approved changes from regressions and list anything the supplied evidence cannot show. Cite the controlling request or decision. Keep suggestions, rejections and unanswered questions separate. A more recent proposal cannot overturn an approval.

**Example.** The approved phone mock places a review button below the preview. The prototype moves it above with explicit approval. The implementation keeps it above but crops its label. Only a still image is available.

**Pass.** Accept the new position, flag the clipped label and leave the tap behavior unverified.

**Boundary.** The owning project supplies the approved reference. PR Evidence Check tracks revisions and Request records the approval Command.

[Design workflow](https://github.com/its-everdred/open-game-maker/blob/1f79a556cc3f951075afe11fccd9c658f4ec1ac3/skills/gm-design-loop/SKILL.md#L6-L28) · [Design review decisions](https://github.com/its-everdred/open-game-maker/blob/1f79a556cc3f951075afe11fccd9c658f4ec1ac3/skills/gm-design-review/SKILL.md#L13-L40)

### Walk through first use

`/aiur-component-test first-use` · [BO-77](round-1-learn.md#bo-77)

Review a screen sequence or recording from a new user’s perspective. Name the first point where their goal becomes unclear, what they expected, what they could observe and the smallest change worth testing. Name an observable outcome that would disprove your recommendation. Leave unobserved outcomes unknown.

**Example.** A newcomer opens a component, copies its prompt and sees “Copied.” The next screen shows the component list again. The recording ends before an agent is opened.

**Pass.** Identify the missing handoff from copying to trying the prompt. Recommend one hint and a test with a fresh user. Do not claim the clipboard failed.

**Boundary.** Generalizes OGM’s playtest approach. Actual device testing and interaction evidence stay with QA.

[First playtest](https://github.com/its-everdred/open-game-maker/blob/1f79a556cc3f951075afe11fccd9c658f4ec1ac3/skills/gm-playtest/SKILL.md#L46-L56) · [Hosted QA](https://github.com/its-everdred/open-game-maker/blob/1f79a556cc3f951075afe11fccd9c658f4ec1ac3/skills/gm-qa/SKILL.md#L6-L20)

### Find the last successful handoff

`/aiur-monitor trace` · [BO-31](round-1-learn.md#bo-31)

Trace a single request through the supplied events. Identify the last confirmed handoff, the first missing receipt, two plausible causes and the smallest observation that distinguishes them. Mark gaps and leave recovery to the owner. Distinguish what was requested, attempted, observed and verified. Cite the relevant source for each claim and identify missing evidence.

**Example.** Review R was answered at 09:00. The event bus accepted it at 09:01. The worker did not apply the answer. No delivery or session records were supplied.

**Pass.** Separate publication from delivery and consumption. Look for the delivery receipt before assuming the worker ignored the answer.

**Boundary.** Draws on /aiur-debug. Telemetry, listeners and the runner own collection, delivery and retries.

[Aiur debugging guide](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/.claude/skills/aiur-debug/SKILL.md#L6-L32) · [NUC retrospective](https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-12-15-aiur-improvements/meta-improve-synthesis.md#L267-L285)

### Summarize what needs attention

`/aiur-analytics digest` · [BO-33](round-1-learn.md#bo-33)

Compare the previous promises with current evidence across projects. Lead with decisions that need the reader, then meaningful progress, blockers and what can continue. Distinguish merged, deployed and user-verified. Omit unchanged noise. Distinguish what was requested, attempted, observed and verified. Cite the relevant source for each claim and identify missing evidence.

**Example.** Yesterday OGM promised a playable preview. A recording exists, but no hosted build was checked. Aiur merged a queue fix and a test machine passed. Three alerts describe one already resolved event.

**Pass.** Lead with the missing playable verification. Describe the Aiur test accurately, collapse the alerts and avoid inventing a request for approval.

**Boundary.** Reuse the writing step from /aiur-status-report and standup. Analytics supplies measures. Publishing and voice rendering are optional.

[Status report](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/status-report/SKILL.md#L42-L66) · [Standup brief](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/standup/SKILL.md#L53-L88)

### Decide which lessons to keep

`/aiur-workflow distill` · [BO-19](round-2-work.md#bo-19)

Compare a proposed lesson with the incidents, fixes and current instructions. Choose a project fact, a shared rule, a test, a correction or no change. Identify stale advice to retire, who owns it and when to reconsider. Identify who owns the behavior today, where it is consumed and what must stay specific to the project. Prefer a working native path.

**Example.** Three hourly notes repeat a manual restart workaround for the same fault. A fix shipped with a regression test. One project still uses the affected release.

**Pass.** Keep the workaround scoped to the old release, recommend retiring it on upgrade and avoid teaching every future worker to restart.

**Boundary.** Reuse the reflection step of /aiur-meta-improve. The workflow owns scheduling, evidence storage and follow-up measurement.

[NUC retrospective](https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-12-15-aiur-improvements/meta-improve-synthesis.md#L267-L285) · [Meta-improve](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/meta-improve/SKILL.md#L59-L104) · [Project context](https://github.com/its-everdred/open-game-maker/blob/1f79a556cc3f951075afe11fccd9c658f4ec1ac3/skills/gm-core/references/context-docs.md#L1-L18)

## Shared references and their owners

Each action refers to a rule by ID. A standalone package carries the referenced rule. A role can require it without copying another version of the wording.

| Rule | Owner | Required check | Consumers |
| --- | --- | --- | --- |
| `ownership` | [BO-03](round-1-claim.md#bo-03) | Resolve the repository and ticket against a fresh claim. Check the current generation before any write. | [BO-03](round-1-claim.md#bo-03), [BO-09](round-2-work.md#bo-09) |
| `windows` | [BO-23](round-2-fleet.md#bo-23) | Reference the observation time and reset window. An unknown balance stays unknown. | [BO-22](round-2-fleet.md#bo-22), [BO-23](round-2-fleet.md#bo-23), [BO-24](round-2-fleet.md#bo-24), [BO-25](round-2-fleet.md#bo-25) |
| `workspace` | [BO-26](round-1-run.md#bo-26) | Resolve the workspace and source revision. Isolate any writes from other workers. | [BO-01](round-1-run.md#bo-01), [BO-13](round-1-run.md#bo-13), [BO-26](round-1-run.md#bo-26), [BO-27](round-1-run.md#bo-27) |
| `target` | [BO-38](round-2-fleet.md#bo-38) | Identify one target machine, its current availability and the allowed actions. | [BO-38](round-2-fleet.md#bo-38), [BO-64](round-2-fleet.md#bo-64) |
| `settings` | [BO-21](round-1-surface.md#bo-21) | Resolve the active layers and show which source supplied each value. | [BO-21](round-1-surface.md#bo-21), [BO-62](round-1-learn.md#bo-62) |
| `event-id` | [BO-16](round-2-deliver.md#bo-16) | Use the original source and event identity when replaying a delivery. | [BO-16](round-2-deliver.md#bo-16), [BO-18](round-2-deliver.md#bo-18) |
| `revision` | [BO-10](round-2-work.md#bo-10) | Evaluate the exact pull request revision and its current evidence. | [BO-06](round-2-work.md#bo-06), [BO-10](round-2-work.md#bo-10), [BO-11](round-2-work.md#bo-11), [BO-14](round-2-work.md#bo-14), [BO-34](round-2-work.md#bo-34) |
| `operation` | [BO-04](round-1-surface.md#bo-04) | Resolve one typed operation, its required grants and its supported inputs. | [BO-04](round-1-surface.md#bo-04), [BO-53](round-1-surface.md#bo-53), [BO-67](round-1-surface.md#bo-67), [BO-77](round-1-learn.md#bo-77) |
| `session` | [BO-51](round-2-deliver.md#bo-51) | Scope the query to a permitted session and keep delivery distinct from consumption. | [BO-50](round-2-deliver.md#bo-50), [BO-51](round-2-deliver.md#bo-51) |
| `device` | [BO-68](round-3-edge.md#bo-68) | Verify the device binding and project before showing a private action. | [BO-66](round-2-deliver.md#bo-66), [BO-68](round-3-edge.md#bo-68), [BO-69](round-3-edge.md#bo-69), [BO-70](round-3-edge.md#bo-70), [BO-71](round-3-edge.md#bo-71), [BO-76](round-3-edge.md#bo-76) |
| `observation` | [BO-31](round-1-learn.md#bo-31) | Retain scope, timestamp and missing observations when filtering. | [BO-31](round-1-learn.md#bo-31), [BO-32](round-1-learn.md#bo-32), [BO-35](round-2-deliver.md#bo-35), [BO-36](round-2-deliver.md#bo-36), [BO-39](round-3-embed.md#bo-39), [BO-48](round-3-embed.md#bo-48) |
| `embedding` | [BO-47](round-3-embed.md#bo-47) | Use the host’s theme and test mounting and removal with one contribution. | [BO-46](round-1-surface.md#bo-46), [BO-47](round-3-embed.md#bo-47), [BO-58](round-3-embed.md#bo-58), [BO-59](round-3-embed.md#bo-59), [BO-60](round-3-embed.md#bo-60) |
| `comparison` | [BO-05](round-1-learn.md#bo-05) | Keep the unit, baseline and observation window fixed throughout a comparison. | [BO-05](round-1-learn.md#bo-05), [BO-61](round-1-learn.md#bo-61) |
| `project` | [BO-37](round-2-fleet.md#bo-37) | Identify the intended project and runtime before selecting a view. | [BO-28](round-2-fleet.md#bo-28), [BO-52](round-1-surface.md#bo-52), [BO-65](round-1-run.md#bo-65) |
| `ticket-id` | [BO-07](round-1-claim.md#bo-07) | Keep repository and tracker identifiers with each ticket. | [BO-07](round-1-claim.md#bo-07), [BO-17](round-2-deliver.md#bo-17) |
| `audio` | [BO-75](round-3-edge.md#bo-75) | Respect the selected language and use only audio supplied for this task. | [BO-72](round-3-edge.md#bo-72), [BO-73](round-3-edge.md#bo-73), [BO-74](round-3-edge.md#bo-74), [BO-75](round-3-edge.md#bo-75) |
| `discovery` | [BO-42](round-2-skill.md#bo-42) | Check which operation is actually installed and whether a native route already fits. | [BO-20](round-1-run.md#bo-20), [BO-42](round-2-skill.md#bo-42), [BO-45](round-1-surface.md#bo-45), [BO-56](round-2-skill.md#bo-56) |

## Installation checks

- Install only Work Claims. Open all required guidance offline. Withhold one required file and verify that work remains blocked with the missing file identified.
- Add Ticket Handling, then remove each component in turn. The remaining operation must keep its shared reference. Detect duplicate actions, missing owners, broken links and cycles.
- Load the same action in two supported clients. Capture the supplied instructions and compare the result with direct use. Race two sample workers. The authorized claim path must produce one winner.
