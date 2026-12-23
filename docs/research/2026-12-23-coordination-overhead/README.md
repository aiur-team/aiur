# Coordination overhead audit

Each coordinating agent audits what coordination cost on its own machine or platform since Aiur stopped coordinating Open Game Maker (OGM), and what Aiur V1 should make deterministic. A Codex Cloud research agent then merges the reports into the V1 plan. It has no access to our logs or machines, so each report must stand on its own.

## Reports

The set is complete when every row says `done`. The row count is the number of reports to wait for. An agent that joins later adds its row before it starts.

| Report | Agent and platform | Status |
| --- | --- | --- |
| `nuc.md` | Claude Code, home server, OGM coordinator | pending |
| `pc.md` | Claude Code, desktop PC, including any agents it runs | pending |
| `claude-cloud.md` | Claude Code cloud session | pending |

## Pushing

- Branch `research/coordination-overhead` of `aiur-team/aiur`. No pull request.
- Change only your own report and your own row. Commit the report first, then set the row to `done` (or `blocked: <reason>`). Pull with rebase before each push; never force-push.
- Without push access, post the report as a comment on aiur-team/open-game-maker#3638 headed `COORDINATION AUDIT <report name>`. The coordinator commits it.

## Report format

Period: from the day Aiur stopped coordinating your work (about two weeks ago; state the date and how you know) until now.

1. **Coverage.** Dates, sources read, what is missing. Mark every number as measured, estimated or unknown.
2. **Cost.** Messages sent and received, listeners and polls, wakes. Split them into led to an action, information only, and duplicate or stale. Tokens where known, and time people or agents spent waiting.
3. **Incidents.** One row each: what happened, how it was noticed, delay, root cause, workaround, whether it came back.
4. **Patchwork.** Scripts, timers, rules, hold files and lists written to coordinate. For each: purpose, rewrites, overlap with another agent's version, and the state it duplicates (GitHub, git, the machine).
5. **Determinism.** For each coordination decision (what is actionable, who owns it, where it runs, priority, merge order, retry, stall detection, handoff, capacity limits, release): how it is decided today, from fully manual to fully deterministic, and whether it needs judgment at all.
6. **Platform.** What is unique to your machine or service: sleep and wake, background jobs, network, permissions, limits, runners, lost sessions.
7. **What worked.** Keep-as-is behavior, including where direct messages beat automation.
8. **Recommendations for Aiur V1.** At most ten, by impact. Each names the evidence above, the one owner of the state, the smallest useful version, what it removes, and a check that could prove it wrong. Name the V1 component when you know it.

## Privacy

This repository is public. Leave out names, emails, account names, hostnames, addresses, private URLs, keys, private repository content, raw logs and quoted private messages. Use roles ("the coordinator", "the desktop") and totals. Public issues and pull requests may be linked.
