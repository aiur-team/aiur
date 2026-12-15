# Daemon and orchestrator stability

**Summary.** The daemon is restarted often. Each restart costs 20 to 26 minutes without dispatch. The orchestrator process stops answering many times a day. Merged PRs crashed the daemon at boot or put it in a crash loop. Several outages came from the host, not from aiur code: agents and the Executor overloaded the machine.

## Evidence

### Restarts and their cost

- 11 daemon boots in `~/.aiur/logs/` between 11-28 and 12-03. Seven of them were in 27 hours (12-01 23:57Z to 12-03 02:49Z) (ALERTS directory names).
- EXE/handoff.md has 15 restart or deploy entries from 10-24 to 10-30, up to 6 on one day.
- After a restart, the daemon polls about 130 tickets cold. It dispatches nothing for 20 to 26 minutes (MEM/aiur-restart-cold-poll-cost.md; META/20261006T095733Z-budget-hold-dispatch-pause.md).
- Estimate: 15 restarts in one week at 20 to 26 min each is 5 to 6.5 h of zero dispatch in that week.
- Merged code does nothing until a rebuild and restart. On 08-23 the deployed tree was 18 commits behind main: "a full day of merged work had never executed" (META/20260823T023500Z-a-day-of-merged-work-had-never-run.md). On 08-22, 4 merged PRs were inert (META/20260822T052000Z-four-merged-prs-were-inert.md). On 10-10, 24 merges were not deployed (META/20261010T1034Z-hourly.md).

### Unresponsive orchestrator

- 168 `system.orchestrator.unresponsive` alerts in about 4 days (166 resolved). Per boot: 7, 8, 2, 25, 39, 3, 79, 5. The boot with 79 ran for only 4 hours (ALERTS).
- 76 `system.executor.wakes_stalled` alerts in the same window (ALERTS).
- The latest fix on main is #8061: "Keep file I/O off the orchestrator's hot path and log its stack when it stops answering". The orchestrator is one GenServer with 301 modules around it (see [01](01-growth-and-structure.md)). Work that blocks it blocks every ticket.
- Daemon CPU and idle spikes followed other fixes: #6995 (CPU bursts after #6979), #7088 (idle spikes up to 198% after #7063).

### Crashes from merged code or config

| Date | What happened | Cost | Source |
| --- | --- | --- | --- |
| 10-10 | Live config edit crashed the orchestrator twice (an invalid value, then new keys before the build that reads them) | two VM lifecycles in 20 min | META/20261010T0535Z-hourly.md; MEM/deploy-before-new-config-keys.md |
| 10-16 | Deploy of #4502 crashed at boot (`DateTime.to_unix(:unknown)`) | 11 orphaned claims relabelled by hand | META/20261016T174328Z-boot-crash-recovery.md |
| 11-28 | Approved PRs #8195 and #8199 widened a reason tuple; BuildQueue and Orchestrator crash-looped | PC fleet at 0 dispatch for about 3 h; the second machine swapped to the broken build | MEM/reason-tuple-widening-crashes.md |

GH has 93 titles with "crash", 127 with "timeout", 22 with "hang" and 19 with "stuck".

### Fleet at zero

- 08-10: both model providers exhausted; all 12 tickets went to `agent:error` (META/2026-08-10T0620Z-hourly.md).
- 10-06: AGENTS 0/12 dispatch stall (META/20261006T073652Z-dispatch-stall.md).
- 10-16: 0 working for about 1 h with 163 tickets waiting; 3,329 "no available orchestrator slots" log lines (META/20261016T194311Z-slot-starvation.md). Pause labels held the slots (see [05](05-gates-labels-and-state.md)).
- 12-02: the fleet fell from 10/10 to 1/9 because 8 PRs waited on the Executor's review (MEM/sweep-human-review-every-audit.md).

### Model-provider limits (tokens)

- 08-10: one provider hit 100% of its 5-day quota, then the other hit its session limit; all 12 tickets went to `agent:error` (META/2026-08-10T0620Z-hourly.md).
- 09-26: 3 research workflows at once ran about 550 agents and about 26 M subagent tokens in about 45 min. This used up the shared 5-hour limit and stopped every session on the account (MEM/workflow-scale-trips-session-limit.md).
- 10-22: the Claude 5-hour limit hit 3 times. The first machine was offline 09:15-11:55, 15:20-16:32 and 18:25-21:33Z, about 7 h; the second machine lost the same windows (META/20261022T121116Z-hourly.md, META/20261022T170440Z-hourly.md; EXE/handoff.md). Codex-first routing became standing policy after this.
- 11-02: the operator paused the Executor for low Claude usage (MEM/claude-budget-pause.md).
- The September research lists "the Executor and the fleet stop together" as recurring class 6 (about 58 citations; stated outages of 2.5 h to 8.5 h) (`~/.aiur/research/refactor-2026-09-26/meta/recurring-issues.md`).
- No total token or dollar figure exists.

### Host-level failures

- 08-16: the host froze and needed a power cycle after 10 Executor background agents ran on a fully loaded fleet (MEM/background-agents-bypass-load-governor.md).
- 09-10: two daemons on one host; load 26, 48 GiB committed on a 31 GiB machine (META/20260910T193340Z-two-daemon-host-saturation.md).
- 09-22: host crash; the daemon stayed down for days (`~/.aiur/research/refactor-2026-09-26/HANDOFF.md`).
- 10-10: agents started 83 busy loops as "synthetic load"; host load reached 132 (MEM/never-suggest-synthetic-load.md; #3995).
- 12-02: the disk gate stopped both fleets at 97% disk; retention was off (#8585).

## Cost

- 168 unresponsive episodes in 4 days.
- About 5 to 6.5 h of zero dispatch per week from restarts alone, at the late-October rate.
- 3 h at zero from one crash loop (11-28).

## Observations

- The orchestrator is a single serial process that owns dispatch, CI lifecycle, issue sync, operator messages and pause logic. A slow call in any of these stalls all of them.
- There is no staged rollout. A merged PR goes straight to the live fleet, and a bad PR stops everything. Two machines share the risk instead of isolating it.
- Cold start is expensive because state is rebuilt from GitHub on every boot.
