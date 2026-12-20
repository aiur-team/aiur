# What six skill libraries can teach Aiur

**16 December 2026 UTC · BO-41 Skill Manager and BO-42 Skill Directory**

Start with a searchable list of installed actions and a single focused procedure. Test a handoff between two sessions before shipping a larger collection. A worker needs to know which work is still current, which instructions it received and who can authorize the next change.

## Which collections are active?

The sample covers handoffs, planning, evaluation, specialized guidance, reusable project knowledge and installation.

| GitHub repository | Stars | Forks | Default branch tip | Last change to sampled SKILL.md |
| --- | ---: | ---: | --- | --- |
| [mattpocock/skills](https://api.github.com/repos/mattpocock/skills) | 348,572 | 29,606 | [2026-12-15](https://github.com/mattpocock/skills/commit/4cf254eb8ad1036500595515332f8b3030c25cce) | [2026-12-05](https://github.com/mattpocock/skills/commit/4536c43243015826ff5a107fa6379f3f2419ae6c) |
| [obra/superpowers](https://api.github.com/repos/obra/superpowers) | 338,690 | 30,210 | [2026-12-12](https://github.com/obra/superpowers/commit/522986dabe61efd8bee711a6ffe30df679cf6195) | [2026-12-12](https://github.com/obra/superpowers/commit/522986dabe61efd8bee711a6ffe30df679cf6195) |
| [anthropics/skills](https://api.github.com/repos/anthropics/skills) | 208,505 | 24,420 | [2026-12-04](https://github.com/anthropics/skills/commit/c82f95bc9d46711013adb11f692bcd915f559ce0) | [2026-03-06](https://github.com/anthropics/skills/commit/b0cbd3df1533b396d281a6886d5132f623393a9c) |
| [vercel-labs/agent-skills](https://api.github.com/repos/vercel-labs/agent-skills) | 35,985 | 3,160 | [2026-12-11](https://github.com/vercel-labs/agent-skills/commit/18e8440f8e9eebe072fe1617bf19af957e942a97) | [2026-12-11](https://github.com/vercel-labs/agent-skills/commit/18e8440f8e9eebe072fe1617bf19af957e942a97) |
| [EveryInc/compound-engineering-plugin](https://api.github.com/repos/EveryInc/compound-engineering-plugin) | 26,462 | 2,032 | [2026-12-15](https://github.com/EveryInc/compound-engineering-plugin/commit/6ac8fc35e542f97f803031191513d17d99ba4999) | [2026-12-03](https://github.com/EveryInc/compound-engineering-plugin/commit/21ea7b13b4168129d596e0ae4ece8b14e22af885) |
| [openai/skills](https://api.github.com/repos/openai/skills) | 30,286 | 2,251 | [2026-06-24](https://github.com/openai/skills/commit/49f948faa9258a0c61caceaf225e179651397431) | [2026-06-24](https://github.com/openai/skills/commit/49f948faa9258a0c61caceaf225e179651397431) |

The repository links return live values. At about 05:46 UTC all six returned `archived=false`. The dates above use commit timestamps in UTC. Repeat with GitHub REST `GET /repos/{owner}/{repo}`, then `/commits?per_page=1`, then the same query with `sha` set to that tip and `path` set to the sampled file. A path change can interrupt file history.

Stars and forks measure attention to the whole repository. They cannot establish adoption, continued support or a speed benefit for one skill. The [earlier survey](alternatives.md#why-the-skill-results-differ) reports mixed effects on different tasks. This review reads the pinned skill files. It runs no external code or model trials.

## What to borrow and what to leave out

### Matt Pocock · Handoff

The [handoff procedure](https://github.com/mattpocock/skills/blob/4cf254eb8ad1036500595515332f8b3030c25cce/skills/productivity/handoff/SKILL.md#L1-L18) is explicitly invoked. It dates the summary, points to existing artifacts and asks the next session to recheck mutable facts. The [library design](https://github.com/mattpocock/skills/blob/4cf254eb8ad1036500595515332f8b3030c25cce/README.md#L217-L221) separates entry points from reusable procedures. The December 5 change specifically addresses stale claims.

**BO-08, BO-32, BO-50 and BO-78.** Extend the [existing Executor handoff](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/.claude/skills/aiur-handoff/SKILL.md#L1-L9) to cover an ordinary worker. Reference the run, output digest and last observed revision. Leave the durable result with the operation owner. A temporary note alone cannot follow an agent to another machine.

**Test.** Change the PR head and lose a launch acknowledgement before a second agent arrives. It must refresh the head, find the original attempt and avoid another launch. If direct provider resume already does that faster, retain only the short reference.

### Superpowers · Writing plans

[Writing plans](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/writing-plans/SKILL.md#L19-L50) groups setup and supporting edits into an independently testable task and identifies file responsibilities. That helps a fresh worker understand the boundary. A mandatory planning and review cycle for a tiny fix can still dominate delivery time.

**BO-08, BO-40 and BO-77.** Ask for one expected artifact, a reproducer and the files likely to change. Detect conflicts separately from prerequisites. Keep the receipt with the change. Avoid tickets for setup that has no independent acceptance test.

**Test.** Give two apparently independent changes one shared generated file, plus a third disjoint task. Require a named owner for the collision and leave the third task runnable. Drop the extra plan if the ordinary ticket produces the same safe result sooner.

### Anthropic · Skill creator

[Skill creator](https://github.com/anthropics/skills/blob/c82f95bc9d46711013adb11f692bcd915f559ce0/skills/skill-creator/SKILL.md#L163-L203) compares identical prompts against an unguided run for a new skill or the old skill for a revision. [Grading](https://github.com/anthropics/skills/blob/c82f95bc9d46711013adb11f692bcd915f559ce0/skills/skill-creator/SKILL.md#L221-L226) connects assertions to evidence. The repository changed in December, while the sampled entry last changed in March.

**BO-05, BO-41 and BO-62.** Preserve the control and the evidence. Measure spontaneous discovery separately from an explicitly loaded procedure. Run sequentially when parallel calls would contend for the same allowance. Keep optimization advisory.

**Test.** Compare a duplicate request, a genuine new requirement and a similar request in another repository. Record the selected action, observed effect, elapsed time and tokens. Reject an instruction that raises routing frequency while suppressing valid new work.

### Vercel · React best practices

The [specialist entry](https://github.com/vercel-labs/agent-skills/blob/18e8440f8e9eebe072fe1617bf19af957e942a97/skills/react-best-practices/SKILL.md#L12-L36) ranks guidance by impact and links to [separate rule files and a full reference](https://github.com/vercel-labs/agent-skills/blob/18e8440f8e9eebe072fe1617bf19af957e942a97/skills/react-best-practices/SKILL.md#L131-L149). The December 11 change moves the large reference out of an automatically discovered filename.

**BO-41, BO-47 and BO-56.** Give the proposed `/aiur` directory a short task index. Load only the chosen component and its applicable references. A React rule set belongs to a React consumer. Keep it out of unrelated Rust workers and the Vue documentation site.

**Test.** Compare prompt bytes and verified delivery on one dashboard change and one CLI fix. Require the dashboard-specific rule only on the relevant task. Reject the split if a required rule becomes unreachable.

### Compound Engineering · Learning from a fix

The [upstream procedure](https://github.com/EveryInc/compound-engineering-plugin/blob/6ac8fc35e542f97f803031191513d17d99ba4999/skills/ce-compound/SKILL.md#L19-L37) can decline a write when the project already preserves the lesson. Its [output rules](https://github.com/EveryInc/compound-engineering-plugin/blob/6ac8fc35e542f97f803031191513d17d99ba4999/skills/ce-compound/SKILL.md#L59-L64) allow tests or lint checks. The [version in Aiur](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/.claude/skills/ce-compound/SKILL.md#L1-L15) emphasizes documenting a solved problem. Matching names conceal a material difference.

**BO-12, BO-41 and BO-55.** Check the installed revision. Prefer a reproducing test, then a correction to existing guidance. Create a procedure only for a remaining judgment call. Keep recurring audits opt-in.

**Test.** Replay a corrected incident twice and an unrelated success once. Require one durable correction and no duplicate note or follow-up. Compare recurrence on a new fixture before adopting any additional review step.

### OpenAI · A counterexample for discovery

The [installer](https://github.com/openai/skills/blob/49f948faa9258a0c61caceaf225e179651397431/skills/.system/skill-installer/SKILL.md#L8-L17) separates listing from installation and accepts a repository path. But the [catalog explicitly declares deprecation](https://github.com/openai/skills/blob/49f948faa9258a0c61caceaf225e179651397431/README.md#L1-L2), despite over 30,000 stars and a non-archived GitHub record. It directs users to [OpenAI Plugins](https://github.com/openai/plugins#readme) for current examples.

**BO-20, BO-41, BO-42 and BO-54.** Separate available, installed and confirmed usable. Prefer a supported host installer. A directory should show the package source, version, required grants, native alternative and replacement path for a retired entry. Preserve local edits on update.

**Test.** Present a stale catalog, a locally modified standalone skill and an unavailable installer. The read-only list must still work. No update, overwrite or silent fallback should occur. A host that already passes this test needs no competing installer.

## First experiment for Aiur

At [9fa063c](https://github.com/aiur-team/aiur/commit/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd), the source tree has 12 top-level `aiur-*` and 30 `ce-*` skill files. The [npm bundler](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/packaging/npm/aiur-cli/scripts/bundle-skills.cjs#L6-L21) selects the first prefix only. The [plan](../plan.json) has 78 distinct action strings with 37 first words. None of these counts establishes what a particular session can load.

The [local preflight](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/agent_runner/skill_gate.ex#L3-L30) lists overflow for later reading and skips its local check on remote hosts. [Delivery tracking](https://github.com/aiur-team/aiur/blob/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd/src/lib/aiur/agent_skills/delivered.ex#L16-L39) stores names. A name cannot distinguish two revisions or show whether required content reached the active session.

**Proposed distinction.** Let a caller use one ordinary skill without a daemon. When a role depends on exact guidance, attach the action, content digest, required references and target session to the existing run receipt. Keep the application responsible for claims, permissions and verification. An agent opens a Request. A user or authorized Executor responds with a Command.

1. Give a fresh agent the same stale handoff under four conditions. Try direct delegation, a short index, a focused procedure supplied explicitly and the same procedure with a mandatory revision check. Keep model, effort, permissions and workspace fixed.
2. Repeat on a second provider with a missing required reference, then a changed file under the same name. Rotate order across three trials. Keep discovery, delivery and correct behavior as separate observations. Count misses, retries, operator actions, time and token cost for every arm.
3. Require zero stale writes and duplicate launches. Prefer the shortest correct route. If a native path passes at equal or lower cost and time, remove the extra step. Keep this proposed trial separate from the [factory comparison](../BENCHMARK.md). No runs have been authorized or measured here.

## Reuse and licensing

This study links to upstream material and proposes independently written tests. It imports no skill text, scripts or assets. The sampled [Matt Pocock](https://github.com/mattpocock/skills/blob/4cf254eb8ad1036500595515332f8b3030c25cce/LICENSE), [Superpowers](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/LICENSE) and [Compound Engineering](https://github.com/EveryInc/compound-engineering-plugin/blob/6ac8fc35e542f97f803031191513d17d99ba4999/LICENSE) repositories include MIT licenses. [Vercel's README](https://github.com/vercel-labs/agent-skills/blob/18e8440f8e9eebe072fe1617bf19af957e942a97/README.md#L214-L216) says MIT. Confirm the applicable notice before redistribution.

The sampled [Anthropic](https://github.com/anthropics/skills/blob/c82f95bc9d46711013adb11f692bcd915f559ce0/skills/skill-creator/LICENSE.txt) and [OpenAI](https://github.com/openai/skills/blob/49f948faa9258a0c61caceaf225e179651397431/skills/.system/skill-installer/LICENSE.txt) folders carry Apache 2.0 license files. Check the exact revision, file scope, dependencies, notices and attribution before any reuse. Do not extend a sampled license to unrelated folders. When permission is unclear, retain a link and implement only the independently specified behavior.
