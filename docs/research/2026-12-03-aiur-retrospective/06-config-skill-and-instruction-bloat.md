# Config, skill and instruction bloat

**Summary.** The rules that steer aiur grew as fast as the code. 313 to about 406 config keys, about 105 environment variables, 4.5 MB of skills, a 32 KB AGENTS.md and a 26 KB CONTRIBUTING.md. Two live config edits crashed the orchestrator. Every agent turn reads part of this load, and every incident adds to it.

## Evidence

### Config

- 313 documented config keys (`@config-detail`, META/20261203T0308Z-aiur-complexity-baseline.md). The config reference in `website/docs-app/reference/configuration*.md` is split over 9 files: 191 KB, 482 table rows, about 406 distinct key names.
- About 105 environment variables in `src/lib/aiur/env/schema.ex`.
- 98 modules and 9,984 lines under `src/lib/aiur/config/`. `config.ex` changed in 102 commits; `.aiur/examples/config.example` in 154; `configuration.md` in 191 (GIT).
- The live config reloads every second. On 10-10 two edits crashed the orchestrator: an invalid value, then new keys before the build that reads them (MEM/deploy-before-new-config-keys.md).
- 08-21: an uncommitted config change stalled the fleet (META/20260821T220000Z-uncommitted-config-stalled-the-fleet.md).
- 151 `config.bak*` files on the host: 108 in the runtime worktree, 19 in the main checkout, more in EXE/. The Executor backs up the config before most changes because agents and tools have overwritten it (MEM/protect-operator-config-from-agents.md).
- 12-02: a needed config change (disk retention) was blocked by a safety classifier and waited for the operator (META/20261202T2335Z-root-causes.md).

### Instructions

| Date | AGENTS.md | src/AGENTS.md | CONTRIBUTING.md | `.claude/skills` |
| --- | --- | --- | --- | --- |
| 06-15 | 13.9 KB | 3.9 KB | 0 | 17 KB, 7 files |
| 07-15 | 19.9 KB | 4.3 KB | 5.6 KB | 744 KB, 119 files |
| 08-15 | 21.6 KB | 5.7 KB | 6.5 KB | 921 KB, 128 files |
| 09-15 | 34.7 KB | 6.7 KB | 13.5 KB | 4.18 MB, 390 files |
| 10-15 | 28.0 KB | 6.7 KB | 23.4 KB | 4.27 MB, 407 files |
| 11-15 | 31.1 KB | 6.7 KB | 29.1 KB | 4.52 MB, 458 files |
| 12-03 | 31.9 KB | 6.7 KB | 26.1 KB | 4.53 MB, 459 files |

- 45 skills. Largest: aiur-build 741 KB (117 files), ce-plan 400 KB, ce-code-review 371 KB, ce-doc-review 331 KB, aiur-run 274 KB, ce-brainstorm 221 KB.
- AGENTS.md has 85 commits and CONTRIBUTING.md 54. `.claude/skills/aiur-run/SKILL.md` alone has 97 commits. `.claude/skills` had 153 commits since 09-26.
- Outside the repo, the Executor carries 127 lesson notes and a 137 KB handoff (see [08](08-executor-interventions.md)).
- `docs/` holds 1,201 files (17 MB), including 223 plans and 36 brainstorms. `docs/research/` alone is 9.1 MB.
- `docs/solutions/` does not exist. The learning-capture skill writes there, but nothing was ever written. Lessons went to the Executor's private memory instead, where workers cannot read them.

### Labels as config

- 198 GitHub labels in 15 families (see [05](05-gates-labels-and-state.md)). `model:` (34) and `build-lane:` (33) are routing settings stored as labels.

## Cost

- 2 orchestrator crashes from live config on one day.
- About 4.6 MB of skills and instructions that agents may load. The aiur-build skill alone is larger than many whole projects.
- Lessons kept in a private store (127 notes) instead of the repo, so every new worker starts without them.

## Observations

- Config, labels, skills and prose rules are four places that hold policy. They are not checked against each other.
- Most growth came in step changes (July and September for skills, September for AGENTS.md), each after a period of incidents.
- Instruction size went up while the repair share of merges stayed flat (see [02](02-defects-and-fix-chains.md)). More rules did not reduce defects.
