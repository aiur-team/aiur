# Which V0 behavior would survive a switch to V1?

**Keep V0 as the operator reference.** The fastest way to find a missing feature is to repeat the same task across owners. A verified checkout, an issued command and a green PR can all be correct while the operator still sees the wrong build.

[December 29 readiness](2026-12-29.md) · [Original 200 scenarios](README.md) · [Feature introductions](origins.md) · [Daily work comparison](2026-12-28.md) · [Dashboard](https://github.com/aiur-team/aiur/issues/9906)

## Readiness on December 28

### December 28 at 16:47 UTC

At [566c6045](https://github.com/aiur-team/aiur/tree/566c6045762bea2cdaf4b5437ae4364a610afc91), **260 of 285** original issues were closed as completed. [Terminal #9261](https://github.com/aiur-team/aiur/issues/9261) is the latest. Follow-ups count separately.

| Unit | Current evidence |
| --- | --- |
| Component groups | 29 of 48 have all original work closed, 15 have open checks and four have no original tickets. |
| Active owner packages | 57 of 76 have all original tickets closed. A group can span multiple packages. |
| Remaining work | 18 integration checks across 14 groups. Six Phone and Watch tickets stay deferred. The Tests group’s [final check](https://github.com/aiur-team/aiur/issues/9343) needs both apps. |

**First two checks**

- The [Runner caller](https://github.com/aiur-team/aiur/issues/9064) recovered one submission without a retry against a simulated provider. The [live pilot](../2026-12-15-aiur-v1-component-review/implementation/launch/PROVIDER.md#can-a-codex-message-identify-one-start) still needs approval and independent evidence of the accepted turn, output and exit.
- [Sandbox](https://github.com/aiur-team/aiur/issues/9112) passed seven cases, including a real worker and helper in threads. The host still needs to demonstrate isolation, effective resource limits and cleanup of both processes on a disposable machine.

The 17 Runner and eight Sandbox reference checks cover the rules. Neither model qualifies a live host.

**What those checks unlock.** Passing Runner removes the last ticket dependency for Tickets, Workflows, History and Listeners. Gateway needs both. The [original order](../2026-12-15-aiur-v1-component-review/implementation/launch/ORDER.md) gives five dependency waves of **2 → 5 → 5 → 5 → 1** when the deferred work is set aside. These are opportunities for parallel work. Permission, available machines and passing checks still matter.

**Cross-check.** Using one fixed snapshot, the installed planner and local dashboard both returned 285 issues and 383 links. The table and graph worked at widths of 320, 390 and 1,440 pixels. For each of the 3,493 unfinished states that respected prerequisites, the planner’s first wave matched a direct count of tickets with all dependencies complete. This check excluded permissions and resource limits. See the [actual worker handoffs](maintainers.md#third-pickup) for what needed supervision.

### Earlier comparison

| Measure | Evidence | What it tells us |
| --- | --- | --- |
| Original work | 259 of 285 tickets closed as completed | Progress through the original plan |
| Component groups | 28 of 48 have all their original tickets closed | Where to look for integrated behavior |
| V0 tasks | 28 replayed, 160 partial, 3 different, 7 open, 2 deferred | Results at the [December 27 snapshot](https://github.com/aiur-team/aiur/tree/b1e52c2b046be163d680cc8597ec7fa4c436ef31) |
| Second pass | 160 partial cases inspected, one selected for direct replay | Source review at [dfce40fb](https://github.com/aiur-team/aiur/tree/dfce40fb21614d06cd2bd33f5fb68a04d4b5ffc6) with subsequent work below |

A component group counts once when every original ticket for every active member closed as completed. At the earlier snapshot, sixteen groups had open work. Four have no original packets in that denominator. Verify and Donate have standalone tools. Aiur and Updates have design work. At that point, 56 of 76 active owner packages had all their original packets closed. Phone and Watch remain deferred.

**Keep the original results intact.** The second pass read code and tests for all 160 partial scenarios, including the 30 with footnotes. It did not run all 160 or revisit every pass. A partial result can mean working parts with a missing handoff, a simulated host, or an absent feature. Each local replay names its simulated boundaries.

| Scenario index | Cases | Start here |
| --- | ---: | --- |
| [Ticket lifecycle](follow-up/lifecycle.md) | 41 | Claim loss, blockers, cancellation, restarts |
| [Daily operation](follow-up/operations.md) | 38 | GitHub budget, operator actions, remote access |
| [Review and landing](follow-up/landing.md) | 36 | Approval, reruns, queue pressure, verification |
| [Integration](follow-up/integration.md) | 45 | Concurrency, settings, recovery, upgrades |

### One case now demonstrated locally

[LIFE-22](follow-up/lifecycle.md) separates accepting completed work from checking deployment. We reran the [20 closure checks](https://github.com/aiur-team/aiur/blob/dfce40fb21614d06cd2bd33f5fb68a04d4b5ffc6/components/group-tickets/src/close.test.ts#L435-L512). A transferred claim closed once and opened one follow-up Request across repeated reads. All 162 child-state combinations and observation orders required every child to be closed and delivered.

Two independent changes in temporary copies broke the tests. One counted a cancelled child as delivered. The other reported an unverified deployment as verified. Tracker writes, time and external landing evidence were supplied by the fixture.

## The ten cases that disagreed or had no replay

The first three rows account for two defects. The remaining seven rows track evidence for previously open questions. These are local results at the linked revisions.

| V0 case | What changed | Boundary |
| --- | --- | --- |
| OPS-20 · Unknown prerequisites | [#9933](https://github.com/aiur-team/aiur/pull/9933) holds a claim when prerequisites are unreadable. Clearing a blocker keeps a separate pause. | Ordering and label history have separate checks. |
| INT-06 · Blocker at pickup | [Same correction](https://github.com/aiur-team/aiur/pull/9933). Unrelated tickets can proceed and a foreign revision cannot release the step. | [Five packages](https://github.com/aiur-team/aiur/pull/10086) now replay the five completions, delayed page and original preview [together](2026-12-29.md#across-installed-packages). Tracker responses are fixtures. |
| INT-23 · Partial approval | [#9984](https://github.com/aiur-team/aiur/pull/9984) keeps revision B visible after approving A. Approval for B1 cannot release B2. | The export and workflow host are simulated. |
| LAND-20 · Repair evidence | [#10069](https://github.com/aiur-team/aiur/pull/10069) leaves the last green unknown across a gap, omits unrelated reproduction and suggests the original repair once. | Read-only skill. The example uses local delivery receipts. |
| LAND-22 · Unknown queue entry | [#9885](https://github.com/aiur-team/aiur/pull/9885) and [#9908](https://github.com/aiur-team/aiur/pull/9908) recover the original intent by key. A wrong member head stays uncertain. | Synthetic provider. Confirm live lookup and restart durability. |
| OPS-17 · Manual dequeue | [#9900](https://github.com/aiur-team/aiur/pull/9900) recovers two entries and rejects an old base. Cancellation alone cannot prove landing. | [#10094](https://github.com/aiur-team/aiur/pull/10094) follows a verified exit to a fresh attempt. The queue provider is simulated. |
| OGM-08 · Batch timing | [#10061](https://github.com/aiur-team/aiur/pull/10061) keeps immediate dispatch by default. A two-minute wait moved p90 from 6 to 8 minutes for sparse arrivals and 16 to 11 for a burst. | Controlled six-minute runner, capacity four. Timing depends on arrivals. |
| LIFE-25 · Edited PR text | [#10063](https://github.com/aiur-team/aiur/pull/10063) preserves unaffected checks, requests one replacement and holds the write on a second edit. Also tests LAND-25. | Local SQLite and simulated queue. Host must bind the revision actually checked. |
| API-07 · Lost caller | [#10068](https://github.com/aiur-team/aiur/pull/10068) reclaims the old host slot once while retaining uncertain GitHub charges. One fresh probe wins. | Real worker termination, simulated reboot and quota clock. |
| API-15 · Port collision | [#10067](https://github.com/aiur-team/aiur/pull/10067) keeps the first listener intact and allows an authorized second port. An old cleanup cannot close its replacement. | Real loopback listeners. Worker and viewer evidence are fixtures. |

## What the ticket counts missed

[V0](https://github.com/aiur-team/aiur/tree/be8676b3be01919d599e82492bc8e64ec71921fc) let the operator answer practical questions that span several packages. Keep these checks separate from the original 200. The [offline access rehearsal](https://github.com/aiur-team/aiur/issues/9907) uses synthetic identities, routes and deliveries.

| Operator question | Earlier behavior | V1 acceptance check |
| --- | --- | --- |
| Which build is actually running? | [Status](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/main_line_build.ex#L21-L47) compared the loaded revision with main. A real release lagged by [18 commits](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/research/2026-12-03-aiur-retrospective/03-daemon-stability.md#L13). | The [Dashboard stamp](https://github.com/aiur-team/aiur/blob/dfce40fb21614d06cd2bd33f5fb68a04d4b5ffc6/components/dashboard/src/build.ts#L9-L15) identifies the viewed plan. [Project Runtime](https://github.com/aiur-team/aiur/pull/10080) now supplies a separate [running revision](https://github.com/aiur-team/aiur/blob/a5938684acba68fc21c967edf413b4ace9b2b2a2/components/dashboard/examples/build/README.md#running-revision). A matching revision still needs a serving check at the intended destination. |
| Can I still open my shared Build link? | [Tailscale Funnel](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/tailscale_funnel.ex#L105-L118) rechecked an explicitly enabled route after restart. | [Setup](https://github.com/aiur-team/aiur/blob/dfce40fb21614d06cd2bd33f5fb68a04d4b5ffc6/components/project-setup/src/access.ts#L84-L105) holds changed routes. Rehearse an approved port repair that preserves every unrelated route and leaves uncertain targets untouched. |
| Can I find my second machine and open Build privately? | [Discovery](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/aiur/gateway/discovery_test.exs#L35-L75) could fall back to the registry. | Start before enrollment. Separate finding a machine from trusting it. Test private Tailscale Serve, login, reconnect and loss of access. The [current rehearsal](https://github.com/aiur-team/aiur/blob/dfce40fb21614d06cd2bd33f5fb68a04d4b5ffc6/scripts/packages/cases/access.handoff.test.mjs#L51-L90) supplies the slot and login. |
| Is the repo quiet or did a comment go missing? | [Hook diagnostics](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/packaging/npm/aiur-cli/libexec/engine/webhook_doctor.sh#L21-L63) and [relay](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/webhooks/relay.ex#L1-L19) helped explain delivery. Cloudflare was an [optional ingress](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/website/docs-app/apis/github-auth.md#L217-L239). | Keep the tunnel limited to signed hooks. The [missed edit fixture](https://github.com/aiur-team/aiur/pull/10082) now covers a shared read, late delivery and [offline catch-up](2026-12-29.md#across-installed-packages). Silence alone proves nothing. |

## Shortest route to better confidence

1. **Finish a real ticket.** Test an edited body from [Intake](https://github.com/aiur-team/aiur/pull/10073) and a delayed dependency through the same claim. Reopen the browser and compare the live list, pause, conversation and pending Request with V0.
2. **Lose a worker under load.** Repeat the [local recovery](https://github.com/aiur-team/aiur/pull/10079) across machines. Reconcile the original attempt and keep its [required watches](https://github.com/aiur-team/aiur/pull/10071). Test delivery after a lost reply.
3. **Finish work under pressure.** [Race for the last publication place](https://github.com/aiur-team/aiur/pull/10074). Keep the open PR after the worker exits and admit the authorized repair. Confirm the intended build on the actual serving route.

A new result should name the V0 case, the V1 revision, the user-visible outcome, the owner that committed it, the control that failed and any simulated boundary. Keep the original case ID even when two symptoms share a cause.
