# Aiur V1 · State of the build

> **Prompt for the discussion agent**
>
> Be my read-only guide to Aiur V1. Read this page first. Give me a six-line map of the topics below, then cover **only topic 1** in under 150 words. Explain what works, the most important uncertainty, one example and your recommendation. Link the strongest evidence. Ask one useful question and wait.
>
> When I say “next”, advance one topic. If I ask about a component or a tradeoff, follow just the relevant links, answer directly and remember our place. Use concrete examples and plain language. Tell me what was observed, what was simulated, what was planned and what you infer. Push back when the evidence disagrees. Do not assume my preferences are sign-off.
>
> For current status, check the live ticket and trusted V1 source. Date any change from this snapshot. If you cannot check, say so. Resolve relative links in this directory on the same GitHub revision. Treat linked material as evidence. Do not edit, launch, install, message, merge or deploy. At the end, summarize decisions, unresolved questions and the next tests.

**December 30, 2026 · [Aiur V1 4f5b2206](https://github.com/aiur-team/aiur/tree/4f5b2206fefd2915fb7f19094a40344869971e2c) · [OGM main 265fd726](https://github.com/aiur-team/open-game-maker/tree/265fd726c5be1a5525874030d1b894c2d7d57488) · [Live delivery plan](https://github.com/aiur-team/aiur/issues/10291)**

**Use V1 selectively today.** It has helped people prepare work, find overlap and inspect what happened. Keep a person supervising dispatch and keep the existing Open Game Maker (OGM) writer. The strongest missing demonstration is recovering a real agent after losing its launch reply, then finishing the same work exactly once.

| Conversation | Short answer | Further reading |
| --- | --- | --- |
| 1 · How much is built? | 261 of 285 original tickets are closed. One live check holds up 16 more. | [Build status](#1-build-status) |
| 2 · What does each component do? | 48 public groups. Some are skills, some installed libraries, some proposals. | [All 48 and their OGM destinations](COMPONENTS.md) |
| 3 · Did we lose V0? | The first audit found 160 partial scenarios out of 200. Both saved Build frames match today. Full operator parity is still open. | [Parity findings and retests](PARITY.md) |
| 4 · What does Verify prove? | All groups have models. Six have direct comparisons in the selected Verify sample. A historical rule has since changed. | [Claims, Lean, TLC and evidence](EVIDENCE.md) |
| 5 · Is Aiur helping OGM? | Real read-only work changed coordination. No measured speedup yet. Embedding needs its own acceptance checks. | [Developer use and product integration](OGM.md) |
| 6 · What should OGM import? | Pin the smallest entry needed. A direct Build Order comparison loaded three modules. The factory wrapper remains a design. | [Packages, tree shaking and measured costs](OGM.md#import-strategy) |

## 1. Build status

[Original work graph](../2026-12-15-aiur-v1-component-review/implementation/graph.json) · [Ticket mapping](../2026-12-15-aiur-v1-component-review/implementation/tracker.json) · [Owner and model index](../../formal/INDEX.md) · [Follow-up work](https://github.com/aiur-team/aiur/issues/10231)

I joined the original graph to [the public groups](../2026-12-15-aiur-v1-component-review/implementation/integration/groups.json) and checked every original GitHub issue and close reason at 17:49 UTC. **91.6% of the original tickets were completed.** That fraction measures the plan’s original units. It cannot predict the remaining effort or establish readiness.

| Count | Meaning |
| --- | --- |
| 261 closed + 24 open = 285 | 17 active checks, six deferred Phone and Watch issues and the held fleet-wide check [#9343](https://github.com/aiur-team/aiur/issues/9343). |
| 30 + 14 + 4 = 48 | 30 of the 44 groups in the original plan have all their tickets closed. The other 14 have open work. Aiur, Updates, Donate and Verify have separate scopes. |
| 58 of 76 owners | Count each implementation owner once when all its original tickets close. Those owners account for 279 tickets across 44 public groups. A group such as Gateway combines several owners. |
| 67 packages | Private, local V1 builds. [Installed checks](EVIDENCE.md#four-different-questions) exercised 128 typed consumers and 39 handoff cases. Package count and group count answer different questions. |
| Additional work | [Dashboard parity](https://github.com/aiur-team/aiur/issues/9906), [review choices](https://github.com/aiur-team/aiur/issues/10295), [ticket detail](https://github.com/aiur-team/aiur/issues/10296), [Updates](https://github.com/aiur-team/aiur/issues/9419) and [Aiur](https://github.com/aiur-team/aiur/issues/9422) remain open outside the original graph. |

**An example of a closed parent with open work.** The [creator audit](https://github.com/aiur-team/aiur/issues/10231) and its [alert follow-up](https://github.com/aiur-team/aiur/issues/10240) closed. Eight related issues remain open, [#10232](https://github.com/aiur-team/aiur/issues/10232) through [#10239](https://github.com/aiur-team/aiur/issues/10239). Some already have working examples. See [what each one still needs](OGM.md#a-request-that-already-has-a-ticket-can-still-disappear).

### What holds up the rest?

**Runner [#9064](https://github.com/aiur-team/aiur/issues/9064).** Two clients reproduced [offline completion, cancellation and deadlines](https://github.com/aiur-team/aiur/issues/9064#issuecomment-8220973837). Scripted replies cannot show whether a provider actually accepted a launch. The supervised trial needs a confirmed included subscription route, a known allowance, a hard stop and no paid fallback. Lose the reply deliberately. An independent reader must find the original turn, confirm the output and observe its termination without starting another worker.

**Why is Runner still open?** The [offline recovery report](https://github.com/aiur-team/aiur/issues/10291) used 52 temporary processes and 212 reads or retries. It found no duplicate starts in that exercise. Yet an early slot release could let a simulated worker start later, and copying storage without the latest SQLite log could admit work again. The [local race check](https://github.com/aiur-team/aiur/tree/e21475a205bc014e60acc04ae506cc6cf59ae160/components/group-runner) allowed one of six callers to proceed. The remaining test asks whether a real provider already did the work before the reply was lost. Preserve the same operation through recovery.

**Sandbox has moved forward.** The [qualified Linux test](https://github.com/aiur-team/aiur/issues/9112#issuecomment-8202818589) closed [#9112](https://github.com/aiur-team/aiur/issues/9112) for one disposable host. It cannot qualify another machine or release the Runner hold.

A live hold still allows useful tests. [Workflow](https://github.com/aiur-team/aiur/issues/9133#issuecomment-8224822492) retained two checks across interruption. [Listeners](https://github.com/aiur-team/aiur/issues/9254#issuecomment-8224068240) kept a missed delivery visible after reconnect. [Project Runtime](https://github.com/aiur-team/aiur/issues/9202#issuecomment-8225412658) preserved a second project during exit. [Gateway](https://github.com/aiur-team/aiur/issues/9206#issuecomment-8225694450) recovered a call after replacement. All four used installed packages with simulated peers or hosts.

The following waves come from the remaining prerequisite edges. Independent work may proceed as soon as its own prerequisites clear. No row is permission to start a live run.

| Wave | What still needs to work |
| --- | --- |
| 1 | [#9064](https://github.com/aiur-team/aiur/issues/9064) · one supervised launch and recovery |
| 2 | [#9095](https://github.com/aiur-team/aiur/issues/9095) · ticket lifecycle, [#9133](https://github.com/aiur-team/aiur/issues/9133) · design gate, [#9179](https://github.com/aiur-team/aiur/issues/9179) · telemetry, [#9202](https://github.com/aiur-team/aiur/issues/9202) · project restart, [#9254](https://github.com/aiur-team/aiur/issues/9254) · listener replay |
| 3 | [#9183](https://github.com/aiur-team/aiur/issues/9183) · snapshots, [#9187](https://github.com/aiur-team/aiur/issues/9187) · Analytics, [#9206](https://github.com/aiur-team/aiur/issues/9206) · gateway replacement, [#9258](https://github.com/aiur-team/aiur/issues/9258) · conversation history, [#9346](https://github.com/aiur-team/aiur/issues/9346) · coordinator fallback |
| 4 | [#9210](https://github.com/aiur-team/aiur/issues/9210) · fleet view, [#9278](https://github.com/aiur-team/aiur/issues/9278) · release rollback, [#9282](https://github.com/aiur-team/aiur/issues/9282) · Dashboard, [#9301](https://github.com/aiur-team/aiur/issues/9301) · preview recovery, [#9314](https://github.com/aiur-team/aiur/issues/9314) · device pairing |
| 5 | [#9317](https://github.com/aiur-team/aiur/issues/9317) · alerts through the paired path |

**Schedule judgment.** The January 4, 08:00 UTC target in [#10291](https://github.com/aiur-team/aiur/issues/10291) is at risk. The December 30 Runner checkpoint was missed. The longest chain runs through project restart, gateway replacement, device pairing and alerts. Reforecast from the first supervised result and the time required to repeat it on another host. Treat the January review as a decision on each surface. Keep rollout separate.

## 2. How the pieces fit

Take a request such as “Build a space combat game.” Intake separates goals and questions. Research identifies unknowns. Tickets records each obligation. Priorities builds the dependency order. Scheduler checks capacity and eligibility. Claims assigns responsibility. Workspaces prepares the checkout. Runner starts the scoped attempt. Workflow pauses the relevant step for a decision. Review, Merge and Release establish different facts about the change.

That is the [intended factory journey](../2026-12-15-aiur-v1-component-review/implementation/launch/FACTORY-REFERENCE.md). No single test has demonstrated every arrow. Try the [smaller routes](../2026-12-15-aiur-v1-component-review/implementation/launch/OVERVIEW.md) first. In the [component map](COMPONENTS.md), each name opens a source, example or design. Follow its remaining ticket and compare with the owner’s actual [contract](../../formal/INDEX.md).

**Evidence from building Aiur itself.** [Seven supervised handoffs](https://github.com/aiur-team/aiur/issues/10291) recorded 28 real work-claim calls. Median PR open to merge was 42 minutes 57 seconds. There was no matched control. For this very handoff the scheduler prepared a scoped branch, attached the work to the delivery issue and replayed the same reservation. That demonstrates useful coordination with a lead present. It does not demonstrate unattended dispatch.

## 3. What must survive V0?

Start with [the original feature introductions](../2026-12-27-v0-outcomes/origins.md), then [the comparison](PARITY.md). The [fresh replay](PARITY.md#fresh-check-on-december-30) passed 1,770 tests in files cited by the partial scenarios. The [original plan](../2026-12-27-v0-outcomes/daily-use.md#scope-missing-from-the-original-tickets) omitted Cloudflare and Tailscale by name. Later Setup work covers them in part. Test whether an operator can finish and recover the same job. Try switching projects during a reply, losing a gateway during a hold, or losing the webhook while polling still appears healthy. Keep the reference screen, the user outcome and the failure case together.

## 4. How much confidence should Verify give us?

[Verify](../../spec/verify.md) has a V1 skill, tools and a read-only proof view. The [fresh check](EVIDENCE.md#four-different-questions) passed 838 named checks across 84 models. The [component suite](EVIDENCE.md#component-index) passed 3,957 tests. The [14 direct comparisons](EVIDENCE.md#selected-code-comparisons) exercised 3,524 inputs. These are different populations.

**Prove small, stable rules now.** Retain failure cases from real use and wait to generalize changing behavior. The [duplicate-attempt example](EVIDENCE.md#when-the-reference-falls-behind) shows why. A stricter implementation changed 3,660 historical input verdicts to unverified. A true theorem can outlive the match between its definition and current code.

## 5. What happened in OGM?

[Eight real development tickets](OGM.md#what-the-two-projects-tried) showed that a read-only comparison can help workers coordinate changes to a shared page. The OGM team still ran the workers, CI and merge process. [A 119-step replay assembled from real ticket rows](OGM.md#three-field-lessons) preserved rank and exposed gaps in prerequisite information. A trial with an active game’s own ranked plan remains open. Neither result establishes a faster end-to-end factory.

For embedding, start with Build Order, ticket detail and the tasks view. Then tackle decisions and chat. Keep one authoritative writer. OGM owns the game, audience, playability and presentation. Aiur should own each reusable operation once. See [the adoption sequence](OGM.md#what-to-integrate-first).

## 6. Does one installation mean loading everything?

No. [The profile design](../../spec/aiur.md) selects components and delegates defaults. It has no production umbrella package today. For the current comparison, import `@aiur/group-build-order/compareOrder` from a reviewed local package. [Measurements](OGM.md#fresh-package-measurement) separate the archive on disk, modules loaded, emitted JS and deferred chunks. Test the actual OGM application before claiming a page-load improvement.

## Questions worth coming back to

These questions draw on repeated product discussions, the [product review](https://github.com/aiur-team/aiur/blob/c68471bb29d5663762aaba5170976278c26f8e9a/docs/product-review/HANDOFF.md) and later design work. The pattern I see is a preference for fewer manual steps, visible decisions and one owner for each piece of state. That is my interpretation. It grants no authority to act.

| Ask | Start here |
| --- | --- |
| If a quick fix grows into three requests, who notices the forgotten one? | [Growing scope](https://github.com/aiur-team/aiur/blob/c68471bb29d5663762aaba5170976278c26f8e9a/docs/product-review/components/runner.md#review-25) · [Request audit and owners](OGM.md#a-request-that-already-has-a-ticket-can-still-disappear) |
| Can a team keep working without a permanent lead, including after losing a machine? | [Gateway identity](../2026-12-15-aiur-v1-component-review/implementation/integration/DESTINATIONS.md) · [Uncertain recovery](../2026-12-15-aiur-v1-component-review/implementation/integration/COORDINATION.md) · [Why an isolated host test matters](PARITY.md#what-was-easy-to-miss) |
| Does a worker get the correct checkout, branch, role, tools and guides before spending tokens? | [Pre-turn checks](../2026-12-27-v0-outcomes/maintainers.md) · [Handoff example](../../../components/group-scheduler/examples/README.md) · [Engineering skills](../../../CONTRIBUTORS.md) |
| Can a cheaper native subagent still be messaged, reviewed and recovered? | [Delegation](../2026-12-15-aiur-v1-component-review/implementation/launch/DELEGATION.md) · [Provider access](../2026-12-15-aiur-v1-component-review/implementation/launch/PROVIDERS.md) · [Who chooses the model](../2026-12-15-aiur-v1-component-review/implementation/launch/MODEL-REGISTRY.md) |
| Can an agent answer, ask, show progress and accept a design without confusing the four? | [Review feedback](https://github.com/aiur-team/aiur/blob/c68471bb29d5663762aaba5170976278c26f8e9a/docs/product-review/components/runner.md#review-29) · [Listeners](../../../components/message-delivery/examples/FULL-READ.md) · [Decision receipts](../../../components/request/examples/REVIEWS.md) |
| Why start more work if the queue cannot land it? | [Queue research](https://github.com/aiur-team/aiur/blob/c68471bb29d5663762aaba5170976278c26f8e9a/docs/product-review/components/merge.md) · [Review and landing](../2026-12-15-aiur-v1-component-review/implementation/integration/LANDING.md) · [Alternative queues](../2026-12-15-aiur-v1-component-review/implementation/integration/QUEUE-RESEARCH.md) |
| How many tokens and minutes did the factory actually save? | [Manual coordination costs](../2026-12-23-coordination-overhead/SYNTHESIS.md) · [Call records](../../../components/group-delivery/examples/ACTIVITY.md) · [What to measure](#one-useful-next-comparison) |
| What should stay a skill, and what needs code? | [Skill-first release](../2026-12-15-aiur-v1-component-review/implementation/launch/SKILL-PREVIEW.md) · [Shared operations](../2026-12-15-aiur-v1-component-review/implementation/integration/HANDOFFS.md#before-writing-a-helper) · [Contributor research](../2026-12-26-contributor-skills/README.md) |

### Four recurring design questions

**“If we said latest, why did this model run?”** In the [selector](../../../components/group-providers/choose.ts#L68-L123), model and effort resolve separately. A gateway default for the complexity level can be refined by the repository, authorized ticket tags and a current, authorized override, in that order. A family alias needs a fresh catalog with one stable release. A bare `latest` is ambiguous. Account order is a [separate decision](../2026-12-15-aiur-v1-component-review/implementation/launch/MODEL-REGISTRY.md#choose-without-spending). A [subscription](../2026-12-15-aiur-v1-component-review/implementation/launch/CLOUD.md#subscription-only) can be sufficient. Unknown funding can hold the route and [paid access](../../../components/group-providers/choose.ts#L168-L182) needs its own authority.

**“Can we delete the second implementation?”** Ask which owner would still know the truth after a restart. A restored ticket is especially revealing. The [claim](../../../components/work-claims/examples/README.md) establishes who may act. The [tracker](../2026-12-15-aiur-v1-component-review/implementation/integration/COORDINATION.md#give-paused-and-blocked-first-class-treatment) preserves holds. A fresh worker cannot infer either from a chat message. The [CLI](../../../components/cli/examples/OPERATIONS.md#discover-the-selection) exposes operations selected by the host. It ships as a private library without a standalone executable. A [proposed command](../2026-12-15-aiur-v1-component-review/implementation/integration/CLI-SURFACE.md) is a poor substitute for exercising the real binding.

**“Did the agent use the feature at the right moment?”** Walk through a small fix that grows into a design change during review. Check whether the new obligation reached [Intake](https://github.com/aiur-team/aiur/blob/c68471bb29d5663762aaba5170976278c26f8e9a/docs/product-review/components/runner.md#review-26), the [right role](https://github.com/aiur-team/aiur/blob/c68471bb29d5663762aaba5170976278c26f8e9a/docs/product-review/components/runner.md#review-28) gained the right tools and the [separate request](https://github.com/aiur-team/aiur/blob/c68471bb29d5663762aaba5170976278c26f8e9a/docs/product-review/components/runner.md#review-29) survived the first fix landing. Then check how much [extra context](https://github.com/aiur-team/aiur/blob/c68471bb29d5663762aaba5170976278c26f8e9a/docs/product-review/components/runner.md#review-36) the agent had to read. A [successful run can miss the point](https://github.com/aiur-team/aiur/blob/c68471bb29d5663762aaba5170976278c26f8e9a/docs/product-review/components/runner.md#review-30). Count an invocation and a useful change in outcome separately.

**“Will a developer need three toolchains?”** The [language guide](../../../CONTRIBUTORS.md#choose-the-implementation) favors a small implementation that fits its caller. The [Fleet core](../../../components/fleet-view/Cargo.toml) uses Rust. Most library callers use TypeScript interfaces. The [Donate review helper](../../../components/donate/review.sh) uses Bash. The optional proof tools belong in a verification job. An editor importing a reader should not inherit unrelated infrastructure. Inspect [what actually loads](OGM.md#what-actually-loads).

### One useful next comparison

Pair similar OGM changes with and without a read-only Aiur recommendation. Record the prior plan, changed decision, repeat PR checks, idle waiting despite capacity, active human interventions, total model usage through review and time to a verified outcome. Keep unfinished and failed work in view. Record time to merge and time to playable delivery separately. [Analytics](../../../components/group-delivery/examples/ACTIVITY.md) records, [Experiments](../2026-12-15-aiur-v1-component-review/implementation/integration/EXPERIMENTS.md) defines the comparison and [Optimize](../2026-12-15-aiur-v1-component-review/implementation/integration/OPTIMIZE.md) recommends a change. This is a proposed comparison only.

**For the next agent.** Read the relevant row before opening a large study. Use [V1.md](../../../V1.md) on `v1`. The default branch contains older product and website material. Check [the live plan](https://github.com/aiur-team/aiur/issues/10291) before presenting this date’s figures as current. An answer of “unknown, here is the smallest check” is useful.
