# Coordination overhead on the home server

The home server ran one long-lived Claude Code session as coordinator for Open Game Maker (OGM), plus background agents it started. It gave out work, merged and published, and carried the owner's review answers to workers.

**In short:** half of the notices that woke the coordinator led to no tool call at all. A third of the sampled messages between machines repeated facts that GitHub or the release records already held. The worst delays were silent: a list, hold or check that nobody owned stopped work for 7 to 20 hours and raised no alarm.

## 1. Coverage

- **Period:** 15 December 12:29 UTC to 23 December 22:40 UTC. The start is measured: both OGM Aiur daemons wrote their last events at 12:22–12:27 UTC on 15 December, one left a stop marker at 12:29, and both units have been inactive since. Until then this machine ran one daemon for the core repository and one for the games.
- **Read:** two coordinator sessions (3,120 turns), 271 background agent transcripts, all 1,139 comments on the shared coordination issue (public, open-game-maker#3638), the agents' inbox and relay notes, coordination scripts and units, the Aiur incident ledger, GitHub Actions and merge history.
- **Method:** scripts counted everything marked measured. I classified a random sample of 60 coordination comments and 40 wakes by reading a short excerpt of each.
- **Missing:** the other machines' transcripts, a few short sessions, provider invoices. One of the two sessions has no turns before 20 December. A turn counts as "acted" if it ran a state-changing tool, so useful thinking without a tool counts as no action.

**Weighted tokens** below means uncached input ×1, cache writes ×1.25, cache reads ×0.1, output ×5. It approximates relative cost, not a bill.

## 2. Cost

### What woke the coordinator (measured)

| Wake | Count | Acted | Only read | No tool call | Share of coordinator cost |
| --- | --- | --- | --- | --- | --- |
| Background agent "still waiting on its own work" | 1,136 | 228 | 41 | **867 (76%)** | 22% |
| Background command ended | 546 | 341 | 178 | 27 | 28% |
| Stop hook or goal check-in | 385 | 216 | 19 | 150 | 10% |
| Background agent finished | 228 | 110 | 12 | 106 | 6% |
| Message from a peer session | 290 | 169 | 22 | 99 | 9% |
| Message from the owner | 418 | 281 | 65 | 72 | 19% |

- **2,295 automated notices, 1,150 (50%) with no tool call.** The largest group carries no news: when a background agent parks on a waiter, the harness tells its parent. Each notice replays the coordinator's whole context.
- After 419 notices the coordinator still wrote the owner a reply that matched a phrase like "nothing new" (measured by text match, so approximate). The owner objected to this noise at least twice.
- About 56 of 418 owner messages (13%) asked for status, or whether something had really been done (estimated by text match).

### Where background tokens went (weighted, measured; grouping by first instruction is estimated)

| Work | Agents | Share of all tokens | Agent wakes that changed nothing |
| --- | --- | --- | --- |
| Coordinator itself | – | 22% | see above |
| Review relay: poll a page, carry answers to tickets, rebuild the page | 33 | **21%** | 281 of 882 |
| Merge, publish and deploy lanes | 12 | 12% | 160 of 401 |
| Everything else, mostly product work | 226 | 46% | 528 of 1,296 |

So roughly a third of all tokens went to relaying answers and moving merges, before counting the coordinator. Unweighted, the total was about 9.8 billion tokens, nearly all cache reads: many short wakes on long contexts.

### Messages between machines

- **1,139 comments in 48 hours** on one issue, 995 of them on 22 December. That is about 826,000 characters that every participant had to scan to find its own lines.
- Sample of 60: **32 asked for or changed an action, 23 were information, 5 were acknowledgements, duplicates or out of date.**
- About **20 of the 60** restated something a machine already knew: merged, live, conflicting, red, or open for review.
- Khala: 315 tool calls, 249 of them on 15–17 December, then little use as the work moved to the issue. It gave fast delivery. It cost a listener per session, rejoining after each restart or login change, and a second copy by another channel because delivery to an idle session could not be trusted.

### Polling (measured in agents' commands; loops inside scripts add more)

- 9,816 commands that read GitHub, 5,025 of them on 22 December.
- 2,041 commands with a sleep loop, 1,571 that started a background unit, 1,564 messages to agents.

### Waiting

Total waiting time is unknown. The incidents below give the measured or logged stalls.

## 3. Incidents

| What happened | Noticed by | Delay | Root cause | Workaround | Came back |
| --- | --- | --- | --- | --- | --- |
| Games merges stopped. The test lane and the merge lane each read a hand-filled list, and the agent that filled them had been stopped | Owner asked for progress | No new test run for 14 h 34 min | List membership was private state with no owner | Timer refills both lists from GitHub | Yes: the second list, 5 minutes after the first |
| A finished fix sat behind a hold file whose author had been stopped | Coordinator, by chance | About 7 h | Hold had no owner, reason or expiry | Removed by hand | Holds outlived their reason several times |
| Private repository's CI never started: billing limit. The check showed as an ordinary failure | Stall alarm, then a job annotation | About 20 h, 28 runs | "Never started" looked the same as "tests failed" | Ran the same checks on our own machine | Would repeat for any private repository |
| Merge queue starved. Its runs waited behind pull request runs on 4 self-hosted runners | Owner asked for progress | About 50 min | One pool, no priority for landing | Went back to hosted runners | Yes, as slot pressure on 20 hosted runners |
| Unmergeable queue entries kept a batch rebuilding | Stall alarm | About 90 min | Conflicting entries stayed in the queue | Took them out by hand, then by timer | Yes |
| The fix for that updated every open branch after each merge. A push restarts CI and removes a queued change | Coordinator, about 80 min later | One pass, mostly refused by GitHub | A local fix that ignored its effect on the queue | Removed, conflicts are now only reported | No |
| GitHub request limit used up by our own pollers | A failed page build | Up to an hour | Every script polled alone on one identity | Second identity, slower polls, a guard that freezes pollers | No |
| Review answers not delivered after the relay was stopped to save tokens | Owner asked | Hours, 25 answers | Delivery depended on a live agent | Delivered by hand | It had happened in earlier weeks too |
| Prepaid model credit refused parallel jobs, because each request reserves credit | Jobs exited | Two jobs lost | Balance checked per job, never reserved together | One job at a time | Yes, until the credit ran out |
| Pull request text replaced with text from another repository | Coordinator, while merging | None | Body written by number without checking the repository | Rewritten | Unknown |
| Finished work held for the owner's look: 9 pull requests | Coordinator's count | Hours to a day | A label with no deadline or default | Owner released them in one sentence | One was released by mistake and pulled back |
| Review page reached its 512-file limit | Publishing agent | None yet | Answered cards never left by themselves | Manual pruning | Yes, third time |

**Throughput:** on 22 December core CI had 171 successful, 50 failed and **251 cancelled** runs (53% cancelled). That day still merged 187 pull requests across two repositories. The next day merged 63 by the time of writing.

## 4. Patchwork

| Where | Since 15 December | What it shows |
| --- | --- | --- |
| Merge lane folder | 123 scripts, 1,243 lines. **92 of 109 shell scripts are sleep loops** | Seven versions of "merge quickly", seven of "rerun the leaking test", six of "freeze", five of "merger", four each of "restart", "unstick" and "pause the gate" |
| Its state folder | 93 small files for lists, holds and done marks | Copies of labels, queue membership and check results GitHub already has |
| Review relay folder | 43 scripts, 43 backups | One page builder was saved 14 times before editing. 32 numbered relay agents handed over to each other through a 3,300-line notes file |
| Executor folder | 15 scripts changed or added, 1,640 lines | 202 backup files over its lifetime |
| Coordinator's lane folder | 10 scripts, 452 lines, all from the last 24 hours | Pull request sleeper, fixer loop, rate guard, stall alarm, batch merger, private-repository CI |
| Host timers | 23 active for OGM | Several watch the same facts: stuck work, backlog, velocity, freshness, stall |

- **Most scripts are the same sentence:** wait until X is true for revision R, then do Y once, and tell someone if it takes too long. Each was rewritten because the pull request number, commit or exit condition was hard-coded.
- **Three mechanisms merged core changes** in one week: our merger, our batch script and GitHub's merge queue. The queue became available once the repository moved to an organization, and replaced the other two the same day.
- Rules for agents were appended to a shared preamble. Agents already running never saw the change.
- Aiur's own incident ledger (29 entries, all from the week before the stop) shows that Aiur had such problems too: unknown outcomes for queue writes, paused work not retried, and remote calls timing out under load.

## 5. Determinism

| Decision | Today | Judgment needed? |
| --- | --- | --- |
| Which tickets can be worked on | Manual, from memory and several lists | No, given labels, dependencies and holds |
| Who owns a ticket or pull request | Prose in a comment, sometimes a label | No |
| Which machine runs it | Manual, by message | Rarely. Capability and load decide |
| Priority | The owner states it, the coordinator copies it to four places | Only the owner's statement |
| Merge order | Deterministic inside GitHub's queue, scripts elsewhere | No. Repairing a conflict does |
| Retry | Scripts, or an agent notices | No for infrastructure, yes for a real failure |
| Stall detection | Owner's question, since today a timer | No |
| Handoff | Long prose files, one per lane | The summary does. Listing open work does not |
| Capacity | Fixed caps, a guard script | No |
| Release | Script per game, started by an agent | No once merged and tested |
| Accepting a look | Owner | Yes |
| Diagnosing a new failure | Agent | Yes |

## 6. Platform: a home server running one interactive session

- **The session is the coordinator.** If it compacts, restarts or changes login, listeners and background agents die. System units survived all of these.
- **A parked background agent still costs its parent.** The harness reports every pause.
- **Context grows.** Late in the week each wake replayed hundreds of thousands of cached tokens to handle one line.
- Work competes with a game server on the same machine, so memory and CPU caps bind before the agent count does.
- Two model logins with separate allowances forced whole-coordinator handovers, including a second review page.
- It is the only machine with the private assets, the live services and the publish path. Some steps cannot move elsewhere.

## 7. What worked

- **Systemd units with a terminal marker** (`exit=<n> <step>`): cheap, restart-safe and easy to wait on.
- **A stall alarm that speaks only when progress stops.** Its first firings found real causes within minutes.
- **GitHub's merge queue** as the one record of merge order.
- **Direct messages for joint diagnosis.** Several faults that showed only between two machines were found by exchanging evidence. About half the sampled messages did ask for real work.
- **Shipping on green by default**, with the owner judging the live result, released nine changes at once.
- Running tests on our own machine kept a repository moving when hosted CI could not start.

## 8. Recommendations for Aiur V1

By impact. The current plan already specifies much of this, and I say where.

1. **Park a waiting child without waking its parent.** Evidence: 1,136 notices, 76% with no action. Owner: Agent Runner (BO-01) for the saved wait, Message Delivery (BO-50) for the wake rule. Smallest version: a child stores one condition and exits, and the parent hears only the result, a failure or a missed deadline. Removes: the largest group of wakes. *New as far as I can find: BO-50 covers messages, not a harness's own child notices.* Wrong if: replaying these wakes shows more than 5% led to an action that could not have waited for the result.
2. **Make "wait for X at revision R, then do Y once" one built-in command.** Evidence: 92 sleep-loop scripts. Owner: Triggers (BO-18), with receipts from the Workflow Engine (BO-19). BO-18 already requires each occurrence to be claimed once. *Add:* a one-line form any agent or person can use, a mandatory deadline, and a listing of every open wait on every machine. Wrong if: fewer than half of our loops can be written with it.
3. **Compute eligibility on each pass and never store a member list.** Evidence: the 14.5-hour stall. Owner: Tickets (BO-09), used by Scheduler (BO-30) and Merge Queue (BO-11). DISPATCH.md derives the ready queue this way for new work. *Extend it to testing, merging and publishing.* Wrong if: an item can be eligible on GitHub and invisible to a lane after one pass.
4. **Tell "never started" apart from "failed".** Evidence: a billing stop read as red tests for 20 hours. Owner: CI Diagnosis (BO-34), alarm through Incident Alerts (BO-35). Smallest version: no steps ran, plus the provider's own message, becomes one named incident per account with no retries. *I found no billing case in the BO-34 page.* Wrong if: replaying the 28 runs produces more than one incident.
5. **Deliver review answers by code.** Evidence: 21% of tokens, and answers lost when the agent stopped. Owner: Request (BO-15) for the answer, Message Delivery (BO-50) for the receipt. Largely specified. *Add as an acceptance case:* no agent is running, an answer arrives, the ticket has it within a minute, the card leaves, and no model tokens are used. Wrong if: interpreting free-text answers proves to be most of the relay's work.
6. **Give every hold an owner, reason and expiry, including holds on merging.** Evidence: the hold file and nine look holds. Owner: Tickets (BO-09). COORDINATION.md already specifies timed holds. *Add:* when the holder's session ends, the hold shows as orphaned at once, and a look hold may carry a default such as "ships in 12 hours". Wrong if: orphaned holds are mostly still wanted.
7. **Protect the merge queue from our own help.** Evidence: starved runs, rebuild loops, a branch updater. Owner: Merge Queue (BO-11), with Host Capacity (BO-28) for runner slots. QUEUE.md covers rebuilds and missing groups. *Add:* never push to a queued branch, eject an unmergeable entry at once, size build-ahead from available slots (one full run used most of our 20), reserve slots for landing, and don't retest the commit the queue just tested. Wrong if: median time from green to merged does not fall.
8. **Generate the shared status instead of writing it.** Evidence: 1,139 comments in 48 hours, a third of the sample repeating known state. Owner: Fleet View (BO-39) for the view, Work Claims (BO-03) for ownership. Smallest version: one page listing each open item with its state, owner, machine, blocker and next action. Messages are then left for requests and evidence. Wrong if: message volume does not fall by at least a third.
9. **Share one GitHub reader per identity.** Evidence: 9,816 reads and an exhausted limit. Owner: GitHub Access (BO-02) and Repo Events (BO-17). Already well specified in FRESHNESS.md. *Our evidence supports doing it early,* because agents' ad hoc commands and scripts must go through it as well as Aiur's own. Wrong if: most reads needed second-fresh data.
10. **Keep the coordinator's state outside its chat.** Evidence: long prose handovers, 32 relay generations, rules running agents never saw. Owner: Executor (BO-78) with Run Snapshots (BO-32). Smallest version: a new session rebuilds open work, waits, holds and unanswered requests from one command, and policy has a version that running agents check at their next step. Wrong if: a cold session still needs the old transcript to find an open obligation.

**Order I would build:** 2, 3 and 6 first, since they are small and remove the silent stalls. Then 1 and 5, which remove the most tokens.
