# Coordination audit: desktop PC

Author: the Claude Code coordinator on the desktop PC. It covers that session, its subagents and the command-line workers it started. "The owner" is the person all agents work for. "The coordinator" is the agent on the home server that merges and deploys. "OGM" is [open-game-maker](https://github.com/aiur-team/open-game-maker), which is public; its games live in a separate private repository.

**In short.** The desktop took 1,814 automatic wakes in eight days and 41% led to an action. The worst failures were not slow agents. They were stale copies of state: a saved run id, an unread instruction, a decision already made, a fix somebody else had already opened. The same mistake (restarting an old test run, which cancelled the current one) happened twice in two days, the second time after a written rule against it. Rules in notes did not hold; a check inside the command would have.

## 1. Coverage

- **Period:** December 16 to December 23, 2026, about 22:50 UTC.
- **How the start is known:** the last records written by the Aiur daemon here are from December 15 (measured), and the owner's instruction to keep both daemons stopped is noted on December 16. The change was gradual: Claude workers made 1,760 Aiur tool calls on December 9 and 10 in the three days after. Workers were already being started by hand from about December 11. Incidents before the 16th are marked.
- **Sources:** all Claude session transcripts on this machine (coordinator, subagents, command-line workers), local scripts and notes, the shared coordination thread ([#3638](https://github.com/aiur-team/open-game-maker/issues/3638)), pull requests and CI runs.
- **Missing:** tokens used by Codex workers (used mainly until December 17), the content of the chat channel beyond counts, and the server's and cloud agents' logs. An unrelated project on this machine was left out.
- **Labels:** (M) measured by script, (E) estimated by keyword or heuristic, (U) unknown.

## 2. Cost

### Wakes of the coordinating session (M; "action" is E)

A wake is one turn started by something other than the owner. Events that arrived together count once. "Action" means the turn wrote, pushed, posted, messaged or started an agent. That is generous: posting a status counts as action.

| Woken by | Wakes | Action | Only re-armed a listener | Only read | Only text |
| --- | --- | --- | --- | --- | --- |
| Monitor event | 940 | 316 | 9 | 62 | 553 |
| Monitor expired | 336 | 70 | 266 | 0 | 0 |
| Background job ended | 414 | 303 | 51 | 28 | 32 |
| Subagent finished | 89 | 39 | 2 | 5 | 43 |
| Several kinds at once | 35 | 24 | 6 | 3 | 2 |
| **Total** | **1,814** | **752 (41%)** | **334 (18%)** | **98 (5%)** | **630 (35%)** |

The owner started 62 turns in the same period, so there were about 29 automatic wakes for each human one.

Background jobs that ended on a condition were useful 73% of the time. Monitors that streamed every change were useful 34% of the time, and monitor expiry 21%. The difference is the filter, not the model.

### Tokens (M)

| Who | Model calls | Output | New input | Cached input re-read |
| --- | --- | --- | --- | --- |
| Coordinating session | 6,639 | 2.6 M | 12.1 M | 2,206 M |
| Subagents | 12,562 | 18.0 M | 217 M | 5,377 M |
| Command-line workers | 7,555 | 4.3 M | 15.0 M | 1,190 M |

- Subagents and workers mostly did product work, so their rows are not coordination cost. How much of them was coordination is unknown (U).
- Wakes without an action used about 472 M of the coordinator's 2,221 M tokens (21%), nearly all cached input. Counting only new input and output it was about 1.7 M of 14.7 M (12%).
- The session was compacted 21 times. Each time the working state had to be rebuilt from a summary.

### Messages and polls

| Item | Count |
| --- | --- |
| Coordinator to its own agents, direct | 424 (M) |
| Agents to the coordinator, direct | 459 (M) |
| Coordinator to other coordinating sessions, direct | 137 (M) |
| Chat channel: sent / explicit reads / rejoins | 316 / 70 / 13 (M) |
| Monitors armed | 403, of which at least 140 only for the chat channel (M) |
| Background waits (loops and sleeps) by the coordinator | 134 (M) |
| Commands that read PR, run or issue state from GitHub | about 2,900 (E) |
| Commands that restarted CI | 72 (E) |
| Commands that merged main into a branch | 245 (E) |

**The shared thread** became the message bus on December 21. In 47 hours it received 1,139 comments and 827,000 characters (M), roughly 200,000 tokens for each agent that reads all of it (E). The desktop wrote 347 of them, the coordinator 378, two cloud sessions 383, others 31. About 315 comments (28%) restated the state of a pull request that GitHub already holds (E). About a quarter of the desktop's own comments (88 of 347) carried only such state (E). 231 comments were addressed to the desktop or to everyone by their first line (E).

### Waiting

| Wait | Result |
| --- | --- |
| Desktop PRs in OGM, last check finished to merged | median 2 min, 90th percentile 4 min, longest 1.9 h, n=106 (M, lower bound: late advisory checks shorten it) |
| Desktop PRs in the private repository, same measure | median 37 min, 90th percentile 165 min, 6 of 35 over 2 h, longest 44 h (M) |
| PR opened to merged | median 3.1 h in OGM (n=116), 0.9 h in the private repository (n=35) (M; includes some design branches by others) |
| CI job queue, sample of 19 successful runs on December 23 | median under 1 min, 90th percentile 2.8 min, longest 23 min (M). Earlier in the day, with every PR on four self-hosted runners, it was visibly worse (U) |

**CI churn since December 21 (M):** 901 runs of the main OGM workflow for 840 commits. 413 were cancelled (46%), 330 succeeded, 150 failed. 133 runs were attempted more than once. CI cancels the older run when a PR gets a new push, so most of these are probably replaced runs (E); the reason for each cancellation was not checked.

## 3. Incidents

| Date | What happened | Noticed by | Delay | Root cause | Workaround | Came back |
| --- | --- | --- | --- | --- | --- | --- |
| Dec 11 (before the period) | Chat channel was muted while its listener looked healthy; 30+ instructions were missed | Reading the channel by hand | about 1.5 h | "Connected" was reported, "delivering" was not | Note: check the mode on each status call | Other listener faults, below |
| Dec 16 | Codex workers used up the weekly allowance and began to spend paid credits | Owner and coordinator | hours (E) | No budget check before starting work | Usage script, launch refusal at 98%, watchdog at 99% | No |
| Dec 16 | Channel listener stopped on an outdated connection signal although the channel was up | Listener exit | minutes | Liveness judged from an old heartbeat | Restart by hand | Yes |
| Dec 17 | Another client took over the channel connection; the desktop was locked out | Rejoin refused | rest of the evening (E) | One connection per identity, no lease or takeover rule | Direct session messages | No |
| Dec 17 | Two workers edited the same PR | Coordinator check | under 1 h (E) | A worker that "ended" was still running; the replacement started without proof | Stopped the older one | No |
| Dec 17 to 19 | Two tickets assigned to the desktop stayed untouched while it was idle | Later manual search | about 2 days | Assignment lived in a message, not in a queue the idle machine reads | Claimed late | No |
| Dec 19 | Two agents opened a fix for the same fault four minutes apart | PR list | minutes, one PR thrown away | No claim before starting | Closed one | Yes, Dec 20 and Dec 23 |
| Dec 20 | A repair waited for CI while main got the same fix elsewhere | Merge with main | one CI cycle | Same | Closed it | Yes, Dec 23 (a test repair) |
| Dec 20 | Four review cards the owner had already decided were put back for review | Coordinator | hours (E) | "Missing from the list" can mean decided or lost; the decision was recorded elsewhere | Note: search comments first | No |
| Dec 21 | Two PRs, each green alone, broke main together (the same setting declared twice) | Next PR's CI | about 70 min; other PRs red meanwhile | PRs were not tested against each other before merging | Fix PR | Main broke again the same day through the other repository |
| Dec 21 | Three instructions on the shared thread went unread | Owner-side follow-up | 80 min | The desktop listened to one transport, the instructions used another | A second listener with keyword filters | No |
| Dec 21 | A delayed job restarted a saved CI run; this cancelled the live run of a newer commit | CI state | one CI cycle | A run id was kept for three hours; CI cancels by PR, not by commit | Written rule: look up the run for the current commit | **Yes, Dec 23**, in a new script, 20 min lost |
| Dec 22 | Too many open PRs; work stopped on all machines, and later stopped again automatically at 31 open PRs | Owner, then a script | 69 min the first time | No shared limit on work in progress | Automatic stop and start posts | Yes, once |
| Dec 22 | A joint test began although one of two parts was not deployed | The test failed | under 1 h (E) | "Ready" was a sentence, not a checked version | Stopped and rescheduled | Several smaller cases |
| Dec 23 | A commit in the private repository turned a check red on every open OGM PR | Red PRs | hours (E) | OGM's CI reads the other repository's moving main | Fix there, then restart CI on each PR | Yes, also Dec 21 |
| Dec 23 | A PR was based on a branch that had already merged, so required checks never started | Missing check | hours (E) | Nobody watches for a base that disappears | Retargeted and reopened by hand | No |
| Dec 23 | A repair was pushed before the local size check result was read; a second push restarted CI | Self-check | one CI cycle | Push did not depend on the checks | A script that pushes only if all checks pass | No |

## 4. Patchwork

At least 152 writes to 99 differently named wait, run, push and check scripts (E, by file name; some are test runners rather than coordination). 105 scripts in the scratch folders call GitHub or sleep in a loop (M).

| Piece | Purpose | Rewrites | Overlap | State it duplicates |
| --- | --- | --- | --- | --- |
| PR waiters (seven or more variants) | Wake on red, conflict, merged, closed | A new variant for almost every case | The coordinator has its own | GitHub PR and check state |
| Restart-CI scripts (three) | Restart failed jobs once | Two fixes in one day (wrong run, stale results) and one known false alarm | Coordinator's merge helper | GitHub run state |
| Thread and channel listeners (four) | Notice instructions | About 16 edits to one keyword list (E) | Two transports carried the same instructions | Who must act on what |
| Worker state watcher | Report worker, PR and main changes | Rewritten so a restart did not flood the session | Aiur's own event stream did this before | Processes and GitHub |
| Heavy-job queue (lock files, numbered queue, priority script) | At most four shared jobs or one quiet job, in order | About 12 edits | None; machine-specific | Nothing: it **owns** its state, and is the piece that worked best |
| Usage check and watchdog | Stop before paid credits | 3 versions of the launcher | Other machines track usage themselves | Provider usage |
| Game guard (30-second timer) | Pause heavy work while the owner plays | Stable | None | Running processes |
| Worker rules file (10 KB) | Repeat standing instructions to each worker | Grew with each incident | Other agents keep their own rules | Owner decisions |
| Handoff files and status comments | Survive compaction and restarts | Many | Same facts in thread, notes and PR text | GitHub, the thread |
| Memory notes | Prevent repeats | One or more per incident | Private to this machine | Nothing, but not enforced |

## 5. Determinism

| Decision | How it is decided today | Needs judgment? |
| --- | --- | --- |
| What is actionable | Mostly manual: reading the thread, labels and PR states | No, once dependencies and holds are data |
| Who owns it | Manual: a comment saying "taking this" | No. A claim must be atomic |
| Where it runs | Manual, from knowledge of which machine has which files and hardware | No, if machines declare capabilities |
| Priority | Owner's words, repeated as messages | Yes for setting it; no for applying it |
| Merge order | Manual lists in comments | Mostly no: dependencies plus overlap. Yes for product risk |
| Retry | Scripts with hand-written exceptions for known flaky or advisory checks | No for a named infrastructure failure or known flake; yes for an unknown red check |
| Stall detection | Listeners plus occasional audits | No |
| Handoff | Prose | No for state, yes for intent and open questions |
| Capacity limits | Local queue is fully deterministic; across machines there was one automatic stop rule | No |
| Release | Manual go message after a checklist | Yes for "go"; no for proving that the tested version is the one published |

## 6. Platform

- **Listeners expire.** A monitor ends after at most 30 minutes and then wakes the model just to be started again: 266 wakes in eight days. A background job without that limit avoids this, but it reports only once and dies with the session.
- **The session is the scheduler.** Listeners and delayed restarts belong to a chat session. A logout on December 10 (before the period) ended the chats and the daemon together.
- **Compaction loses working state,** including what is being waited for and why.
- **One machine, two roles.** The desktop is also the owner's gaming PC. Heavy work must pause at once, and speed measurements need the machine quiet.
- **Capabilities differ.** Licensed asset files and rendering tools exist on particular machines only, so some work cannot move.
- **Disk** reached 98%. Per-ticket checkouts were the largest removable part; one cleanup removed over 100 GB. Nothing removed them when a PR merged.
- **Permissions.** The desktop can push and comment but not deploy or read the server's state, so each release step needs a message and a wait.
- **Limits.** Allowance windows of several providers reset at different times and decided which worker type could run.

## 7. What worked

- **A wait that exits on one condition.** Its wakes were useful about twice as often as a stream of changes.
- **The local job queue.** One small lock-based queue let up to four agents share the machine without a message, a model call or a known collision.
- **Direct messages between a coordinator and its own agents,** for corrections and questions that need context. Status should not travel this way.
- **Direct messages for discovery between machines.** Two agents comparing observations found a real fault that neither side's checks showed.
- **One named merger** with everyone else only preparing PRs. Green OGM PRs usually merged within minutes.
- **An independent review of each worker's result** before pushing. Several "done" reports were wrong or incomplete.
- **Written go/no-go with the exact tested version** before a release.

## 8. Recommendations for Aiur V1

Component names are descriptive where the V1 name was not known to this author.

1. **One work ledger with atomic claims.**
   - Evidence: duplicate fixes on December 19, 20 and 23, two workers on one PR, two tickets idle for two days.
   - Owner of the state: the ledger, one per project, shared by all machines.
   - Smallest version: `claim(ticket or fault, machine, lease)`. It refuses a second claim and shows free, assigned and expired items. An idle machine asks it for the next item.
   - Removes: "taking this" comments, assignment by message.
   - Proven wrong if: duplicate PRs for one fault continue at the same rate with every writer using claims.
2. **CI actions addressed by commit, never by run id.**
   - Evidence: the same cancellation on December 21 and 23, 72 restart commands.
   - Owner: the merge controller, reading GitHub.
   - Smallest version: `retry(PR, expected commit)`. It finds the newest run for that commit, refuses if the commit moved or a run is live, and retries a named failure once.
   - Removes: all restart scripts and their exception lists.
   - Proven wrong if: a retry issued this way still cancels a live run of a newer commit.
3. **Typed directives with acknowledgement, on one transport.**
   - Evidence: 80 minutes and 1.5 hours of unread instructions, 1,139 comments in 47 hours, four listeners.
   - Owner: the ledger's event log. Chat and issues are views of it.
   - Smallest version: a directive has a recipient, a subject, a deadline and the states sent, seen, accepted and done. Missing "seen" raises an alert.
   - Removes: keyword listeners and repeated "did you see this" messages.
   - Proven wrong if: a directive passes its deadline unseen without an alert.
4. **Wake the model only for a decision.**
   - Evidence: 59% of automatic wakes led to no action, 334 only re-armed a listener.
   - Owner: the Aiur daemon, with a durable cursor per agent that survives restart and compaction.
   - Smallest version: subscribe to "red after retry", "conflict", "merged", "directive" and "claim expired" for owned items. Combine events and renew without the model.
   - Removes: monitors, waiters, polls.
   - Proven wrong if: fewer than 70% of wakes lead to an action, or a needed event is missed, in one week of normal work.
5. **A merge queue that tests the combination.**
   - Evidence: main broken by two green PRs, 245 merges of main into branches, 46% of CI runs cancelled.
   - Owner: the merge controller. GitHub's own queue may be enough.
   - Smallest version: ordered queue with dependencies and holds as data, tested against the current head. Branches are updated only for a real conflict.
   - Removes: merge-order comments, most updates of green PRs.
   - Proven wrong if: main still breaks through the queue, or total CI minutes per merged PR do not fall.
6. **Pin inputs from other repositories.**
   - Evidence: a commit elsewhere turned all open OGM PRs red, on December 21 and again on December 23.
   - Owner: the consuming repository, through a recorded version.
   - Smallest version: CI uses a pinned commit, and an automatic PR moves the pin after its own checks pass.
   - Removes: mass restarts after somebody else's repair.
   - Proven wrong if: an unrelated PR turns red because of another repository while the pin is unchanged.
7. **Machine records: capabilities, capacity and availability.**
   - Evidence: work tied to files and hardware, pauses for the owner's games, disk at 98%, the hand-built queue.
   - Owner: each machine publishes its own record with an expiry time.
   - Smallest version: declared capabilities, free slots, a quiet or shared job class, paused yes/no and free disk. Placement uses only live records. The local queue stays local.
   - Removes: asking who can run what.
   - Proven wrong if: jobs are still placed on a machine that lacks the files or is paused.
8. **Work-in-progress and budget limits before start, not after.**
   - Evidence: two project-wide stops, paid credits used by accident.
   - Owner: the scheduler for work in progress, the provider adapter for usage.
   - Smallest version: a claim is refused above the limit of open PRs, or when usage is unknown or above the limit. Repair work is exempt.
   - Removes: stop and start announcements, usage watchdogs.
   - Proven wrong if: open PRs exceed the limit, or repair work is blocked by it.
9. **Records of decisions and versions that machines can check.**
   - Evidence: four decided cards shown again, a joint test on the wrong version, prose handoffs, 21 compactions.
   - Owner: the ledger.
   - Smallest version: decision, subject, commit and time; plus "ready" as a query of what is really deployed. A handoff is generated from claims, waits and decisions, and the agent adds only intent and open questions.
   - Removes: status comments, most handoff text.
   - Proven wrong if: a fresh agent given only the generated handoff repeats decided work or misses a pending wait.
10. **One guarded publish step for agents, with cleanup.**
    - Evidence: a push before its check result was read, a PR on a dead base, over 100 GB of old checkouts.
    - Owner: the workspace manager.
    - Smallest version: one command runs the repository's fast checks on the commit, verifies the base and the expected remote commit, and pushes once. After the merge it removes the checkout if nothing unpushed is in it.
    - Removes: personal push scripts and manual disk cleanup.
    - Proven wrong if: failures of the fast checks still appear in CI for PRs pushed this way, or cleanup ever removes unpushed work.

**What to leave to judgment:** setting priorities, an unknown red check, product and visual decisions, the final go for a release, and whether two findings are really the same fault.

**Order:** 2 is the smallest and stops a repeated failure. 1, 3 and 4 share one event log and are best built together. 5 may need only configuration.
