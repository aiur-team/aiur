# Collision awareness: Claude's report

V0 was read at `main` [0c4db45a](https://github.com/aiur-team/aiur/tree/0c4db45a918d4335553302892b1ac96e64cc0451), V1 at [047613f3](https://github.com/aiur-team/aiur/tree/047613f328d4097976b95de754681cba31bbd785), Khala at [5a1a2867](https://github.com/aiur-team/khala/tree/5a1a2867da7ac7d09a4193f28ddee48865e9f110). **M** = measured or read in the code, **R** = reported in a ticket, **G** = guessed. I did not read Codex's report before pushing this one.

## Recommendation

**Build no new collision feature for V1 now.** Only 3 of its 843 merged PRs got a new conflict while open, and V0's typical repair took 20 to 34 minutes. Instead, let workers install the check tools first, and turn V1's "in doubt, stop" rules into warnings. For any other project, replay its past landings first, and only if conflicts are frequent and slow there, build and test one message: "this landing now conflicts with your PR". Confidence: medium, because V1 reserves files before work starts, and that may be what keeps its conflicts rare.

## 1. What V0 really had

| Feature | What it did to an agent | Default | On `main` since |
| --- | --- | --- | --- |
| Overlap review [#8141](https://github.com/aiur-team/aiur/pull/8141) | **Hint:** a ticket comment, Build, Extend or Fold | On | 26 Nov |
| Live overlap [#8361](https://github.com/aiur-team/aiur/pull/8361) | **Context and message:** up to 8 matches in every turn prompt | On | 1 Dec |
| Search before filing [#8386](https://github.com/aiur-team/aiur/pull/8386) | **Refusal** of a new ticket without a search | On, some callers exempt | 1 Dec |
| Base conflict notice [#8808](https://github.com/aiur-team/aiur/pull/8808) | **One message** when a merge makes a running branch conflict | On | 8 Dec |
| Hot path hold [#9046](https://github.com/aiur-team/aiur/pull/9046) | **Holds the start**, also when the evidence is missing | [**Off**](https://github.com/aiur-team/aiur/blob/0c4db45a918d4335553302892b1ac96e64cc0451/src/lib/aiur/config/schema/agent.ex#L119-L120) | 13 Dec |
| Conflict to rework [#4883](https://github.com/aiur-team/aiur/pull/4883), [#5326](https://github.com/aiur-team/aiur/pull/5326) | **Rework** for a waiting PR that really conflicts | On | 20–21 Oct |

I found no overlap code that pauses an agent (M). **Against "V0 mostly informed":** wrong advice stranded one ticket (#8497, R), and private settings may have turned the hold on.

## 2. Who asked for it

I found no text in the owner's own hand. Account names prove nothing, because agents also write as `its-everdred`.

- **Attributed to the owner, secondhand:** overlap review ([#8136](https://github.com/aiur-team/aiur/issues/8136)), live overlap ([#8312](https://github.com/aiur-team/aiur/issues/8312): awareness "without serialising unrelated work") and search before filing ([#8314](https://github.com/aiur-team/aiur/issues/8314)).
- **No owner named:** base conflict notice ([#8800](https://github.com/aiur-team/aiur/issues/8800)), hot path hold ([#9043](https://github.com/aiur-team/aiur/issues/9043)) and conflict to rework.
- **Against "the owner never wanted holds":** [#9049](https://github.com/aiur-team/aiur/issues/9049) quotes the operator about one project with about 40 open PRs: "only pick up new tickets if you can confirm it wont cause a conflict from existing PRs" and "hold off on picking up new work until we've cleared the PR queue". The quotes are relayed, and that request was closed without being built. Only the owner can say whether it was a general wish.

## 3. Did it slow agents down?

**Yes, by noise and crashes. Hardly by stopping agents.** Counted for 26 November to 12 December, with 533 merged PRs.

| V0's features | Real conflicts and duplicates |
| --- | --- |
| 1,710 of the Executor's 2,943 wakes in one day (58%) were overlap findings ([#8653](https://github.com/aiur-team/aiur/pull/8653), M there) | 46 moves to rework for conflicts. They hit 39 of the 533 merged PRs (7%, a lower bound) (M) |
| 716 ticket comments: 667 said "Build". The other 49 covered 41 pairs, of which one was a true duplicate (M; relatedness judged from titles) | Approved PRs took a median of 19 min to be handed back, but 3.5 h to close, waiting included (M) |
| An overlap message crashed the orchestrator 55 times in one boot ([#8432](https://github.com/aiur-team/aiur/issues/8432), R) | 30 duplicate tickets closed, only 2 of them already started (M) |
| One wrong "Fold" stranded a ticket for about 2 h ([#8497](https://github.com/aiur-team/aiur/issues/8497), R) | CI failures caused 181 moves to rework, four times as many as conflicts (M) |
| Added context: at most about 7,000 tokens per turn (limit read in code, tokens G) | |

[#8228](https://github.com/aiur-team/aiur/issues/8228) blames the reviewer for a 5 h pause. Both tickets already had draft PRs, and one worker had dismissed the advice. The cause is not recorded, so I don't count it.

**Against this:** a worker that lost time over a notice leaves no trace. Neither does one that avoided a conflict because of it.

## 4. What V1 has

- **Tested code that could be reused:** [`affectedHeads`](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/repository-mirror/observe.ts#L93) finds open heads that touch a merged file. `event-journal` has watches and duplicate detection. `message-delivery` has `off`, `queued` and `immediate`, and an agent can change its own. A `group-intake` example ranks shared files for a lead.
- **The opposite of "aware":** `work-claims` refuses overlapping scopes, and the `group-scheduler` queue example holds them.
- **Only designed:** a [Work Overlap Check](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/area-03.md#L131-L147), later folded into Intake and Work Claims.
- **Missing:** a test for a real merge conflict, and a running service that connects these parts.

**Against this:** I searched the repository only. A private host could connect them.

## 5. Where it should live

**A small subcomponent of Repository Mirror.** It owns open heads and changed files, and would reuse `affectedHeads`. Git decides what a conflict is, so no language modules are needed. Work Claims is the wrong place because its job is to refuse.

**Against this:** the mirror sees only pushed work. Git also misses changes that merge cleanly but break each other. Only CI finds those.

## 6. Which events

**One event: "this landing now conflicts with your PR."** Only the worker of that PR gets it, once per PR head and landing. A shared file sends nothing. An agent can ask for that at any time.

Two separate replays of past landings with Git (M):

| | V0 | V1 |
| --- | --- | --- |
| Merged PRs that got a new conflict while open | 308 of 1,468 (21%) | 3 of 843 (0.4%) |
| Open pairs that share a file, second sample | 3,054 of 42,654 (7.2%) | 34 of 7,971 (0.4%) |
| Shared-file pairs that led to a conflict | 11% of 5,591 | too few |

In the second sample, 45% of V0's shared pairs had only a quarantine list, one docs page or both in common. Warning on shared files would have meant about 29 warnings per recorded conflict.

**Events per day (G),** with one open PR per agent and growth by pairs. The last column uses V0's rate. V1's would be far lower:

| Agents | One per changed file | A shared file begins | New conflict |
| --- | --- | --- | --- |
| 10 | 84–292 | 2 | up to 1 |
| 50 | 419–1,462 | 66 | up to 28 |
| 100 | 838–2,925 | 270 | up to 112 |

**Asking only** interrupts nobody, but an agent can't know when to ask: someone else's merge creates the conflict. **Against the event:** GitHub already shows conflicts on the PR.

## 7. How two agents reach each other

- **Khala offers today (read, not tried):** shared channels, `@name`, four listening modes, and waking an idle agent if its mode and gateway allow it.
- **Missing:** a way to look up who works on a PR. The cascade "native first, then a bridge" is only [a skill text](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/capability-routing/SKILL.md). Agents [may not create a channel on their own initiative](https://github.com/aiur-team/khala/blob/5a1a2867da7ac7d09a4193f28ddee48865e9f110/docs/product/khala-spec.md#L59), so automatic channels for a pair need an owner decision.
- **First step:** one project channel for all workers. The warning names the other PR and its worker. Without a channel, they use a PR comment.

**Against Khala in the first version:** usually only the later PR must adapt, and the other worker may be gone. Nobody has measured how often a talk is needed.

## 8. The smallest useful version

See [below](#the-smallest-version). It is one check after each landing and one message.

## 9. How an A/B test would prove it

- **First, build nothing:** replay the project's own landings. Suggested limit: with a new conflict in under 5% of PRs, or a median repair under 30 minutes, stop there.
- **Arms:** A checks and records silently. B also sends one queued message.
- **Assignment:** the whole project in random 12-hour blocks. Agents or pairs can't be split: on a typical V0 day, 92% of the PRs that shared files hung together in one chain (M).
- **Main measure:** hours from a new conflict to a clean head. Time to merge, tokens and rework must not get worse. No worker may stop because of a message.
- **Length at V0's load (calculated, 80% power):** about 22 days to show that repair time is halved, 83 days for 30% shorter. At V1's conflict rate, roughly a year.
- **When to stop:** at the fixed end. Earlier only if a message halts a worker, the check crashes the host, or agents get more than two messages a day. If the result is unclear, remove it.

**No affordable test can show that delivery as a whole gets a little faster.** A 10% shorter time to merge would need about 1,100 days. **Against time blocks:** work that crosses a switch hides part of the effect.

## 10. The best case for building nothing

- **V1 hardly has the problem:** 3 of 843 merged PRs.
- **The possible gain is small.** In V0, a conflict went with about 1.8 h of extra time (222 PRs compared, cause not proven). Spread over all merged PRs, that is about 20 minutes each, if every delay vanished.
- **Most conflicts were repaired quickly** (M, one definition for both periods):

  | V0 conflicts that began | Number | Repair, median / slowest tenth over | Own commit before the repair |
  | --- | --- | --- | --- |
  | 11 Oct to 6 Nov | 623 | 34 min / 8.7 h | 13% |
  | From 30 Nov | 170 | 20 min / 4.7 h | 4% |

  The median was 47 min before automatic base updates ([#6128](https://github.com/aiur-team/aiur/pull/6128), 24 Oct) and 16 min after them in the first period. That is no experiment, because load and other changes differed too.
- **Removing the cause works better.** 23% of V0's conflicts were only in shared list files (M). Splitting one such file cut its overlap from 23 open PRs to 1 (R).
- **The last attempt did harm** (question 3).

**Against it:** V1 reserves files before work starts. That may be why it has so few conflicts, so **loosening reservations could bring them back**. V0 also had a slow tail, and it already sent some conflict warnings: in 44 of 158 cases a comment came before the repair (M). Without them, repairs might have taken longer. Another project had 29 of 136 open PRs in conflict (#9043, R).

## 11. Is "install dependencies first" enough?

**No, but do it.** It removes one of four holds ([#10538](https://github.com/aiur-team/aiur/issues/10538#issuecomment-8283383103), R). The others are a missing V1 commit, no check record and undeclared inputs. Tested on 15 queue tickets after one unrelated landing (the landing is simulated):

| Tickets that may continue | Not begun | Begun, check due |
| --- | --- | --- |
| Today, without the compiler | 0 (R) | 0 (R) |
| With the compiler and `git fetch origin v1` | **5** (M) | **0** (M) |
| Also with the strict draft for #10773 | not checked | **5** (R) |

- **What to install:** not a plain `npm install`, because the root has no `package.json`. The step in [TESTING.md](https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/TESTING.md) took 1.4 seconds and 52 MB, outside the checkout and without install scripts (M, once).
- **Who says it:** the Aiur process for its own workers, and the Donate skill for contributors. That skill says "No dependencies, installs" today, so a contributor should agree once during setup.
- **Other projects:** "follow the project's own setup". Aiur should not guess a package manager.

**Against "not enough":** two cheap commands already take untouched tickets from 0 to 5 of 15.

## 12. Warn instead of stop when in doubt?

**Yes, for doubt. Keep stopping on facts.**

- **Stop:** the claim ended, the task or agreement changed, or a file that the work uses changed.
- **Warn:** no compiler, no check record, undeclared inputs, or unknown readers of a guide.

All 15 tickets would then continue (derived, not run).

- **Cost of stopping:** in a [replay of 795 half-hour pickups](https://github.com/aiur-team/aiur/issues/10538#issuecomment-8274908897), the exact-base rule stopped 495. In 447 of them, no target, import or direct caller had changed (R).
- **Damage prevented:** I found no real case. The faults found in #10773 were constructed tests.
- **What later checks show:** 117 of the last 120 merged PRs were behind V1. V1's check failed after one of them, cause not established (M).
- **The three tickets (my judgement):** #10602, keep the fetch and the clear reasons, and warn on doubt. #10773, information instead of a gate. #10797, stop for a reopened prerequisite, and warn about another PR on the same file.

**Against this:** in the same replay, watching only the target files missed 27 changed inputs. Without the compiler, a warning can't name them. The lead also tests PRs with current V1 before landing, so these numbers hide work that was redone earlier. A project without such a lead may need more stops.

## The smallest version

1. After a landing, take the open PRs that share a file.
2. Try the merge with Git without changing a branch.
3. If a PR is newly in conflict, tell its worker once, queued by default, with the files, the other PR and its worker.
4. The agent can switch that to immediate or off, and can ask who shares its files.

- **Reuses:** `affectedHeads`, Event Journal watches and Message Delivery settings.
- **Leaves out:** holds, refusals, language analysis, guessing at meaning, an event per file, automatic channels, a new inbox and automatic fixes.
- **Size (G):** 3 to 5 files. The uncertain part is the connection to a host, because none runs these parts yet.

## What would change my mind

- **Toward building the warning:** a project where at least 5% of PRs get a new conflict and the median repair takes over 30 minutes, or a rise in V1 after its file reservations are loosened.
- **Toward an earlier hint:** proof that much work is lost before a PR opens. In V0, both PRs had been open for a median of 4.3 h before the conflict (M), so a hint was possible.
- **Toward keeping the stops:** real cases in which a worker ignored a doubt and broke something that the checks missed.
- **On the owner's wish:** an answer on whether #9049 was about one backlog or a general rule.

## Not found or not checked

- Private chats and settings, which V0 builds really ran, how many live messages were sent, and whether anyone followed them
- Tokens lost to notices or to work on an outdated base
- Conflicts solved before a PR opened, and early states of rewritten branches. Commit times stand in for push times
- V0 with and without these features: nobody ever compared that
- The 15 tickets against real landings, how often warnings are ignored, and other package managers
- No Khala message was sent and no wake was tried
