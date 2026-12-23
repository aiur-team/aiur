# Coordination overhead: the Claude Code cloud session

**About 60% of this session's tokens went to being woken and re-reading shared state.** Nearly half of its turns did nothing. The largest causes were timers that polled GitHub, one very long chat issue used as the message bus, and a merge queue whose failures nobody owned.

## 1. Coverage

- **Period:** 2026-12-15 02:52Z to 2026-12-23 22:45Z.
- **When Aiur stopped:** unknown from here. This session's first brief, on December 15, already came from a human-run coordinator, so that is where this audit starts. A written "no Aiur" rule appears in the coordinator's directions by December 21.
- **Sources:** this session's full transcript (655 turns, 3,592 model calls), its 34 sub-agent transcripts, its scratch scripts, 1,139 comments on the [coordination issue](https://github.com/aiur-team/open-game-maker/issues/3638), and GitHub Actions run records.
- **How it was counted:** scripts sorted turns by what woke them and by the commands they ran. "Acted" means the turn pushed, committed, re-ran a job, wrote to GitHub, edited a file, sent a message or started an agent. That is generous: a message that only said "nothing changed" counts as acting.
- **Missing:** transcripts of the other coordinators, the token use of seven short cloud sessions except where given, and Actions history before the dates shown (the API returns only the newest runs). A turn that did both product work and coordination is counted once, by what woke it.

Numbers are **measured** unless marked *estimated* or *unknown*.

## 2. Cost

### Tokens

| | Model calls | Context tokens read or written | Output tokens |
| --- | --- | --- | --- |
| Main session | 3,592 | 902M | 2.9M |
| 34 sub-agents (mostly product work) | 2,993 | 692M | 4.7M |

Almost all context tokens are cached re-reads, which cost less than new tokens but still count toward usage. An average turn in this long session re-read its whole context five times.

### What woke the main session

| Wake | Turns | Acted | Did nothing | Context tokens | Of that, turns that did nothing |
| --- | --- | --- | --- | --- | --- |
| Timer "sweep all pull requests" (about every 20 min) | 200 | 131 | 69 | 218M | 60M |
| GitHub notification on a watched PR | 128 | 52 | 76 | 176M | 56M |
| Goal check-in from the harness | 52 | 5 | 47 | 21M | 16M |
| Stop hook ("goal not done yet") | 21 | 8 | 13 | 46M | 7M |
| Live monitor stream on CI | 35 | 6 | 29 | 18M | 11M |
| Loop watching the coordination issue | 26 | 17 | 9 | 36M | 7M |
| Quiet watcher (exits only on red, conflict, merged or closed) | 21 | 14 | 7 | 31M | 6M |
| One-off "wait, then check this run" | 18 | 11 | 7 | 17M | 4M |
| Container or worker restart | 9 | 5 | 4 | 11M | 2M |
| **Coordination subtotal** | **510** | **249** | **261** | **574M (64%)** | **169M** |
| Everything else (people, builds, tests, sub-agents, summaries) | 145 | 100 | 45 | 328M | 35M |

**A closer look at the 200 sweeps**, plus one that shared a wake with another event:

| Strongest result of the sweep | Sweeps |
| --- | --- |
| Nothing | 69 |
| Only a message to the coordinator | 30 |
| Another GitHub write, mostly a comment or status edit | 39 |
| Re-ran a failed job | 37 |
| Pushed, merged main or committed | 26 (13%) |

So half the sweeps changed nothing but a message, and 37 more pressed a re-run button.

### Messages

| | Count | Note |
| --- | --- | --- |
| Direct messages to other top-level sessions | 119 | 111 to the coordinator; 83,000 characters including sub-agent messages. At least 23 contain "no change" wording |
| Direct messages to own sub-agents | 33 | |
| Direct messages received from peers as a turn | 3 | Replies came as GitHub comments because the other direction was refused |
| Comments this session wrote | about 220 | 75 on the coordination issue, 146 elsewhere (*estimated* from commands) |
| Edits of its own status comment | 42 | |
| Comments on the coordination issue, all agents | 1,139 in 48 hours | 995 of them on one day, 827,000 characters: roughly 200,000 tokens for each agent that reads it all (*estimated*) |

### Polls

- 244 commands contained a long sleep. The timers slept for about 69 hours in total, at no token cost while asleep.
- 478 commands read check results for a commit. 45 read the coordination issue through the full command; the watch script read it many more times (*unknown*).
- 135 reads of the notification inbox, which held 242 GitHub events. The commonest were `check_suite.completed` (81), `check_run.completed` (59), `issue_comment.created` (46) and `pull_request.closed` (43).

### Waiting

- **Validation:** a pull request run took a median of 36 minutes, a merge queue run 28 and a main run 59, successful runs only.
- **Pull request runs, December 22 and 23:** 405 runs: 186 passed, 71 failed, 146 were cancelled by a newer push. 108 needed more than one attempt.
- **Merge queue, its first 5½ hours:** 39 runs for 17 pull requests: 22 passed, 11 failed. **Nine passing runs were thrown away**, mostly because an entry ahead had failed and those behind it were tested again. One pull request passed three times before it merged.
- **Session silent for more than an hour:** 9 times, 93 hours in total. Five of them, 8 hours together, were intended sleep under a quiet watcher on December 23. The other four add up to 85 hours, the longest 68.5; how much of that was outage and how much was simply no work is *unknown*.

## 3. Incidents

| What happened | Noticed by | Delay | Root cause | Workaround | Again? |
| --- | --- | --- | --- | --- | --- |
| Newest directions on the coordination issue missed, one of them urgent | Own later read, or the coordinator asking | 25 and 48 min for two of them | The issue passed 100 comments per page and scripts read a fixed page; a restart also reset the "since" time | Saved cursor, read later pages | Yes, at least 5 times in 24 h, from 3 different bugs |
| "The app is live" went unseen, though work waited for it | Manual read | *unknown* | The watcher matched words, and those words were not on its list | Added words | Same cause as above |
| Two agents repaired the same conflict on one PR; another agent worked on a ticket that had an owner | Compared branches afterwards | Up to one agent's whole run | Ownership was a sentence in a chat, or a label nobody checked at start | Dropped own work, apologised | Yes |
| Two PRs opened after a "stop, no new PRs" direction | Reading the issue afterwards | Minutes | A stop was only a message and nothing checked it at PR creation | Closed one, made one a draft | No |
| Seven PRs reported as merged that had only become drafts | They reappeared in the list | Up to a day | "No longer in the ready list" was read as merged | Check the merged field | Yes, twice |
| All timers died with the container | Operator: "your state is outdated" | Up to 68.5 h of silence, cause of the outage itself *unknown* | Waits live in the container; nothing outside noticed a missing session | Restart timers by hand | Yes, on most restarts |
| A change in the games repository broke a required check on **every** core PR and in the queue | A quiet watcher, then reading logs | 10 min to notice, about an hour until the repair was merged and used | Core CI tests against the other repository's newest main, and that repository does not run core's check | One-line repair, then re-run each PR | The unpinned link still exists |
| Merge queue entries failed on tests their PR never touched | Asked why a green PR had not merged | 50 min once | Timing faults in tests; nobody owned a failure inside the queue | Re-queue by hand; now a root-cause repair each time | Yes: one test failed 3 PRs in a day |
| Green PRs sat outside the queue | Comparing lists | About 1 h | A failed entry leaves the queue silently and does not return | Message to the coordinator | Yes |
| All 9 waiting jobs waited for four self-hosted runners while free hosted runners had no queue | A script on job wait times | Hours | One variable routed jobs to a fixed pool with no overflow | Recommended clearing the variable | Ongoing at that time |
| Browser jobs cancelled at their 45-minute limit | Log reading | 45 min each, 3 times | 199 MB of system packages at about 0.1 MB/s from a slow mirror, first taken for a hanging test | Switch mirror after 4 minutes ([#4056](https://github.com/aiur-team/open-game-maker/pull/4056)) | Not since |
| Own pushes red on a gate that could have run locally (file size, unused import, colour rule, a test outside the chosen folder) | CI | 20 to 40 min each | "Affected tests" were chosen by judgment | One script with every gate | About 10 times, then rare |
| A generated file conflicts whenever two PRs each add a preference | Conflict | Minutes, plus a full CI run | A generated list is committed | Regenerate and push again | Seen once here; any two such PRs will do it |
| Helper session archived before it reported | Operator asked | Half of a test's results lost | No rule tied "finished" to "result collected" | Collect first, then archive | No |
| Every direct message needed the operator's approval on the receiving machine | Operator complained | Each message, for about a day | Permission modes and trust between sessions | One-time trust approval; comments meanwhile | Partly: helpers still cannot message their parent |

## 4. Patchwork

This session wrote **97 different scripts**. Most built or tested products. These coordinated:

| Item | Purpose | Rewrites | Overlap | State it duplicates |
| --- | --- | --- | --- | --- |
| Sleep-then-sweep timer | Look at every PR every 20 minutes | Re-created by hand over 200 times | Each coordinator polls the same PRs | GitHub PR and check state |
| `watch.sh` | New directions, by sender words, plus PR changes | 3 or more: paging, saved cursor, word list, ignore GitHub 503 | Other agents watched the same issue | The issue's comments |
| `quiet.sh` | Wake only on red, conflict, merged, closed | 2: ignore advisory checks | The coordinator asked all agents to build the same loop | PR state |
| `quiet-all.sh`, `after-games.sh` | The same for a set; restart one known failure once its cause is merged | Variants of the above | As above | PR state plus "why is this red" |
| Three wait scripts for helper agents | Wake when a helper opens its PR | New one per batch | None | A finished-event the platform does not pass on |
| `ci.py`, `fr.sh` | Job waits by runner; failing tests of recent runs | 1 | The desktop agent measured runners too | Actions records |
| One script with every gate | Avoid red pushes | 2 | Copies the CI workflow's list | CI configuration |
| Status comment | Who does what | Edited 42 times | Each agent keeps one | Labels, PRs, git |
| Owner labels, a blocked label, a "wait for a look" label | Ownership and holds | None | Repeated as sentences in comments | None: these were useful |
| Rules in prose (freeze rule, order lists, "one push per fix", "no status posts") | Priorities and limits | *Estimated* 8 versions in 9 days | Restated in every agent's brief and context summary | Nothing enforces them |

The session was also summarised 42 times when its context filled up. Each summary, about 31,000 characters, carried these rules and lists forward by hand, and stale lines came with them.

## 5. Determinism

| Decision | Today | Judgment needed? |
| --- | --- | --- |
| What is actionable | Manual: read chat, labels and checks | No for red, conflicting or green PRs. Yes for new work |
| Who owns it | Label plus sentence; not checked at start or push | No |
| Where it runs | Habit and a fixed runner label | No, given capacity and what each machine can do |
| Priority | Prose list from the operator, copied by hand | The order is judgment, applying it is not |
| Merge order | GitHub's queue is deterministic; entering it is manual | No, unless a hold is set |
| Retry | An agent decides after reading a log | Classifying a new failure needs judgment; a known one does not |
| Stall detection | The operator notices | No |
| Handoff | Long prose brief, new branch, comment | The brief yes, the transfer no |
| Capacity limits | Counted by hand in sweeps | No |
| Release | Operator approves each production deploy | Yes, keep it so |

## 6. Platform

- **Sleep and wake.** The session can wake only on a background command ending, a subscribed PR event or a person. The platform's own reminders were refused, so a sleeping shell command became the alarm clock. It is limited to about two hours and dies with the container.
- **Restarts.** Files usually survive, processes do not. A session does not restart its own waits.
- **Idle cost is zero; each wake is not.** A wake of this long session re-read 1.1M context tokens on average for a sweep. The same check in a small fresh session would cost far less (*estimated* 20 to 50 times).
- **Messages are one-way.** The parent can message a local session after one approval. Helper sessions cannot message the parent, so it polls for their PRs or reads their transcripts.
- **Compute is cheap.** A cloud helper gets 4 cores and 15 GB. Eight pull requests were fully unit-tested for $0.61, yet found no fault and repeated CI. One helper given a **named fault** found and repaired it in 12 minutes for $0.48 ([#4060](https://github.com/aiur-team/open-game-maker/pull/4060)). Compute was never the limit; well-defined work was.
- **Different test results.** Five unit tests and about 25 browser tests fail on these machines and pass in CI, so helper reports contain false failures.
- **Network allowlist.** New hosts must be approved. One missing host first looked like a fault in the product.
- **Permissions.** Production deploys and some background processes need a person. That worked as intended.

## 7. What worked

- **The quiet watcher.** Watching the merge phase took 24 wakes in one day instead of 65 to 69 sweeps, and two thirds led to an action. Each wake cost somewhat more, because more of them led to repairs, so the saving is in the count. The days had different workloads, so read this as a direction, not a measured gain.
- **GitHub's merge queue as the only way to merge.** No agent had to agree on an order.
- **Labels for owner and hold.** Cheap, visible and survived every restart.
- **Direct messages for exceptions.** "This breaks everyone, merge this first" reached the coordinator in seconds. Messages failed as a status feed.
- **Narrow helper briefs:** one fault, the evidence, a limit on scope, a proof to deliver, no permission to merge.
- **Approval before production.** Never a bottleneck worth removing.

## 8. Recommendations for Aiur V1

1. **Wake agents on state changes, never on timers.** *Evidence:* 261 of 510 coordination turns did nothing. *Owner:* Repo Events, delivered through Triggers. *Smallest version:* one process that reads GitHub once a minute for everyone and emits `red`, `conflict`, `merged`, `closed`, `dequeued` per PR to its owner. *Removes:* all sweeps and watch scripts. *Wrong if:* replaying December 15 to 23 misses an event that led to a repair, or still wakes agents without action in more than 20% of cases.
2. **Give every merge queue failure an owner and a next step.** *Evidence:* 11 of 39 queue runs failed, 9 passing runs were discarded, green PRs sat outside the queue. *Owner:* Merge Queue, with CI Diagnosis. *Smallest version:* on ejection, compare the failure with the PR's files and with other recent failures. Unrelated: open or join one shared incident and re-queue once. Related: wake the PR's owner. *Removes:* manual re-queueing and "why is it not merged". *Wrong if:* automatic re-queueing lets through a fault that the PR caused.
3. **Check ownership when work starts and when it is published.** *Evidence:* duplicate repairs, PRs opened after a stop. *Owner:* Work Claims. *Smallest version:* one claim per ticket or PR with an expiry, taken before a branch is made and checked again at push and PR creation, together with active holds. *Removes:* ownership chat and most of the stop rules. *Wrong if:* expired claims block real work more often than duplicates occurred.
4. **Replace the coordination chat with records.** *Evidence:* 1,139 comments in 48 hours; urgent directions missed at least five times. *Owner:* Message Delivery for directions, Fleet View for status. *Smallest version:* a direction has an addressee, a priority and a read receipt; status is computed from claims and GitHub and never written by an agent. *Removes:* status posts, cursors and word lists. *Wrong if:* directions still go unread for more than 5 minutes while the addressee is awake.
5. **Notice missing sessions from outside.** *Evidence:* 85 silent hours in four gaps that nobody planned; the operator noticed. *Owner:* Agent Runner for the attempt, Incident Alerts for the alarm. *Smallest version:* each claim expects a sign of life; when it stops, restart the session or release the claim. Waits are stored outside the container. *Removes:* hand-restarted timers. *Wrong if:* it restarts sessions that were only sleeping.
6. **Treat a shared failure as one incident.** *Evidence:* one change in another repository turned every PR red, and one flaky test failed three PRs. *Owner:* CI Diagnosis. *Smallest version:* the same failing test on two unrelated PRs opens one incident, assigns one repairer, pauses the queue for that check and re-runs all affected jobs after the repair. *Removes:* one investigation per PR. *Wrong if:* it groups two different causes under one test name.
7. **Pin what CI tests against.** *Evidence:* the cross-repository break. *Owner:* PR Check. *Smallest version:* core tests a recorded revision of the other repository; a separate PR moves it forward and must pass first. *Removes:* breakage from outside a PR. *Wrong if:* the pin falls behind and hides real incompatibility for more than a day.
8. **Place jobs by free capacity, with overflow.** *Evidence:* nine jobs queued for four runners while hosted ones had no queue. *Owner:* Host Capacity, used by Scheduler. *Smallest version:* own runners first, hosted ones when the wait passes two minutes, and time-sensitive tests never on a loaded machine. *Removes:* runner variables changed by hand. *Wrong if:* median wait does not fall, or paid minutes appear.
9. **Give each wake a small, fresh context.** *Evidence:* 1.1M tokens to look at a PR list; 42 summaries carrying old rules. *Owner:* Agent Runner. *Smallest version:* a repair starts a new worker with the PR, the failing log and current rules; the coordinator keeps no history it can look up. *Removes:* most re-reading and stale rules. *Wrong if:* fresh workers need more tokens per merged repair than a long session.
10. **Keep operator rules as data that tools check.** *Evidence:* freeze rules, order lists and holds rewritten in prose about eight times. *Owner:* Build Queue for order and holds, Configuration for limits. *Smallest version:* one file with order, freeze state, limits and holds, read by claims and by the queue. *Removes:* rules repeated in every brief. *Wrong if:* operators still have to message agents after changing it.

**If only one thing is built first:** the shared event reader (1) with queue failure ownership (2). Together they address most of the 574M coordination tokens and most of the hours green work spent waiting.
