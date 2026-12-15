# Methods, sources and limits

## Sources

| Short name | What it is | Where |
| --- | --- | --- |
| GH | All 4,336 issues and 4,265 PRs of aiur-team/aiur: title, state, dates, labels, commit count, review count, CHANGES_REQUESTED count | GitHub GraphQL, pulled once on 2026-12-02 (about 90 calls) |
| GIT | 4,519 commits on `origin/main` at `00d8791b79` (2026-12-03) | this repository |
| META | 389 hourly meta-check logs, `findings.ndjson`, `asks.ndjson` | `~/.aiur/repo/aiur-team/aiur/meta/` (local, private) |
| EXE | Executor handoff (`handoff.md`, 137 KB), 52 older handoffs, reports, 562 tool files | `~/.aiur/repo/aiur-team/aiur/executor/` (local, private) |
| MEM | 127 Executor lesson notes, one per incident | the Executor's Claude memory directory (local, private) |
| ALERTS | Daemon alert feed, counts only | `~/.aiur/logs/*/log/alerts.ndjson` (local; covers 2026-11-29 to 2026-12-03 only) |
| DOCS | Earlier research in this repo | `docs/research/` |

Private files are cited by path. This document does not quote them at length.

## How the counts were made

- **Title classes.** Regex over issue and PR titles. Example: "repair-like" means the title starts with fix, stop, prevent, recover, keep, guard, quarantine, and similar verbs, or names a failure word (flake, strand, stuck, stale, crash, hang, race, leak, orphan, loop, timeout, budget, hold). These classes over-count and under-count. Use them for trends, not as exact numbers.
- **Months.** Issues and PRs use `createdAt`. Merges use `mergedAt`. Commits use the commit date.
- **Complexity.** `wc`, `awk` and `git ls-tree -l` only. No build, no test run, no external analyzer. Nesting depth is the deepest indentation level of a code line (heredocs and comments skipped). This is a proxy, not an AST measure.
- **Duplication.** Windows of 6 normalized code lines that appear in two or more `.ex` files.

## Limits (what this spike could not measure)

- **History before 2026-05-18.** The GitHub repo has no issues or PRs before that date. GIT has 20 commits from March and April.
- **November meta logs.** There are none. September has 2. Most time series come from August and October.
- **Alert history.** Only the last 4 days survive.
- **Total idle hours.** Only per-incident windows exist. Sums in this document are lower bounds.
- **Tokens and money.** No total exists. Only limit-hit events are known.
- **Review rounds.** GH gives review counts, not push-review cycles.
- **Crash dumps.** 39 `erl_crash` dumps exist on the host. Their owners (daemon, worker, other repos) were not checked.
- **Feature share.** Measured by the Executor only from 10-22 to 10-26 and on 12-02.

## Prior-art research

This spike asks about aiur's own history. It has no external question, so it did not run `deep-research`. It makes no rewrite recommendation.
