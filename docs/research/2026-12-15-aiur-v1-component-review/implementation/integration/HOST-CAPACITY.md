# Keep agents working when builds queue

**V1 proposal · 18 December 2026.** Ten agents can need ten sessions and just two concurrent compilers. A third compile waits while a review can proceed. If those ten sessions themselves exhaust memory, another session must wait too. Ten and two illustrate a test, never a default.

[Which build gets priority](IMPACT.md) · [Gateway requests and missing work](GATEWAYS.md) · [Reproduce V0](#reproduce-v0) · [Operating systems](#operating-systems) · [Agent response](#what-the-agent-sees) · [Ticket checks](#ticket-checks) · [Experiment](#how-to-disprove-it)

## Which limit changed

Start with [V0 status](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/orchestrator/status_cli/capacity.ex#L15-L45). Compare one constrained interval with recovery **before** touching a setting. Capture the running revision, machine and project ceilings, session override, effective ceiling, occupied and reserved counts, ready funded work, hold reason, last change, sample age and builds active, queued and oldest wait. Keep raw diagnostics local.

Five active agents can mean five eligible jobs, five available grants or a ceiling of five. A ceiling of ten can coexist with zero new starts. Check [gateway and project ceilings](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/gateway/capacity.ex#L1-L25), [session limits](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/orchestrator/slots.ex#L202-L245), hard holds and [the selected policy](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/orchestrator/dispatcher/capacity.ex#L169-L233) independently. A screenshot of free RAM after a test finishes cannot identify an earlier hold.

- **Default in this source.** [CPU admission](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/orchestrator/pressure_admission.ex#L9-L50) reads Linux pressure stall information (PSI), including a quota-backed cgroup when applicable. The soft path reduces after sustained above-target readings, subject to cooldown and a floor. The hard gate compares the raw 60-second reading. [The tests](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/aiur/orchestrator/pressure_admission_test.exs#L21-L58) deliberately allow busy builds under low pressure.
- **Optional `agent.resource_concurrency`.** [Sampling](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/orchestrator/resource_readings.ex#L12-L74) also treats a full build gate and low provider headroom as pressure. [The controller](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/orchestrator/resource_envelope.ex#L77-L110) halves the ceiling on each fresh pressure sample. A partially occupied gate can interrupt recovery. This changes future admission. It does not stop five running workers.
- **Command control already exists.** [The repository example](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/.aiur/config#L84-L97) sets 16 agent slots, four Mix builds and staggered starts. [The hook](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/priv/build_gate.bash) recognizes selected Mix and [browser invocations](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/priv/browser_build_gate.bash#L1-L44). Retain its tests for nested leases, independent work and descendants. Do not assume coverage of arbitrary shell commands.

## Reproduce V0

Run separately from a trusted Aiur checkout at this study's revision. The source examined was [78a3174](https://github.com/aiur-team/aiur/commit/78a3174a82aa13f93dc101df2a069dd44f52c321).

```sh
D=docs/research/2026-12-15-aiur-v1-component-review/implementation/integration
elixir "$D/pressure-probe.exs"
bash "$D/build-gate-probe.bash"
```

[Pressure replay](pressure-probe.exs) loads the V0 policy functions outside the application, with injected slot counts, configuration and readings. Starting ceiling 10, four occupied, no saved floor, demand present, 30-second samples, 60-second cooldown. The two policies use different PSI windows. The following are **observations on synthetic inputs**.

| Input changed | Observed effective ceilings |
| --- | --- |
| Default controller, four builds, CPU PSI avg60 at 2% | 10, 10, 10 |
| Same, 11% for three samples against a 10% target, then 2% | 10, 10, 5, 6 |
| Optional controller, CPU PSI avg10 at 2%, four of four builds, replay same sample, fresh full sample | 5, 5, 2 |
| Starting again from first reduction, one build left, then clear for 60 seconds | 5, 5, 6 |
| Optional, no builds, provider headroom 100% versus 5% in separate runs | 10 versus 5 |

[Linux gate replay](build-gate-probe.bash) directly sources the unmodified hook. Hold one real file lock, wait for a queue entry, execute dummy programs and check their recorded order. `mix help` and `cargo test` both ran before unlocking. `mix test` ran once after unlocking. A light operation can pass, but an unrecognized heavy operation can pass just as easily.

Ran on Linux with Bash 5.2 and standalone Elixir 1.18.3 / OTP 27. Four existing [resource envelope tests](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/aiur/orchestrator/resource_envelope_test.exs) also passed with these fixtures. The repository [toolchain](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/mise.toml) differs. No daemon, actual builds, notebook trace, paid agents or live throughput comparison. The frequency of each cause is unknown.

## What failed before

| Evidence | Regression to prevent |
| --- | --- |
| [#3839](https://github.com/aiur-team/aiur/issues/3839), [#7470](https://github.com/aiur-team/aiur/issues/7470), [#8676](https://github.com/aiur-team/aiur/issues/8676) | High load with little CPU contention, a recovered host stuck at six of twelve and stale readings described as fresh. Show which measurement bound the decision and the next recheck. |
| [#1798](https://github.com/aiur-team/aiur/issues/1798), [STAB-11](history/stability.md#stab-11), [STAB-13](history/stability.md#stab-13) | Eight builds against a limit of two, commitments across daemons above physical memory and orphaned helpers. Include all cooperating launchers and verify child exit. |
| [#5573](https://github.com/aiur-team/aiur/issues/5573), [OPS-21 and OPS-22](history/operator.md#ops-21) | Ordinary queueing looked like failure. Paused tickets occupied worker slots. Keep progress and session costs visible during a wait. |
| [OGM worker record](https://github.com/its-everdred/open-game-maker/blob/e63156404f94ce45bbbd722527109d51371b9dcc/ops/patches/og-worker-stills-prompts.patch#L42-L45), [publish test](https://github.com/its-everdred/open-game-maker/blob/e63156404f94ce45bbbd722527109d51371b9dcc/ops/test/publish-parallel.sh#L16-L46) | A worker added its own load loop and waited 45 minutes. Use one wait owner. Wake the next eligible operation as soon as either concurrent job releases. Deployment of the external wrapper is unverified. |

## The smallest change

Keep the [78 components](../README.md). [Machine Gateway](../components/BO-38.md) registers a target. [Host Capacity](../components/BO-28.md) alone reserves local resources. [Scheduler](../components/BO-30.md) chooses among eligible offers. [Build Queue](../components/BO-29.md) still owns initiative order. It has no command locks. Standalone use needs neither a fleet nor an Executor.

1. **At registration**, advertise one scoped machine identity, instance, boot, effective execution boundary, supported controls and observation age. Report measured, enforced, cooperative and unavailable capabilities separately. Refresh on reconnect, limit change or new boot. A cached `freeSlots` value describes session headroom only. Derive a dated fit for the requested operation when known. Never sum two projects’ views of one machine.
2. **At launch**, reserve a base worker under all hard limits. A known and controlled tool path can request extra resources later. Otherwise reserve the conservative whole-run profile up front or decline that job if a required bound cannot be enforced. A model's promise to avoid large builds is insufficient. No cheap-session assumption for opaque tools.
3. **Before a costly step**, request only the increment above the resident base through the same host owner. A second build grant is never a second agent or ticket claim. For each required dimension, compare the extra demand with the tightest fresh headroom less operator reserve and commitments still absent from that sample. Use the actual scratch volume and effective process group. Require all dimensions together. Never hold a memory grant while waiting for a CPU grant.
4. **On contention**, prefer a narrower native command when it preserves results and fits, then wait only that step. A CPU-bound compile can use fewer jobs. Disk exhaustion needs a space check, memory pressure needs real headroom, and a depleted account belongs to [Spend Limits](../components/BO-25.md). Do not infer one cause from another. Preserve an explicit machine safety stop for actual severe pressure.
5. **On release**, prove the relevant child tree is empty. Return only its extra grant. Retain the base until the session exits or a proven checkpoint releases it. Apply the [dependency rule](IMPACT.md#apply-the-preference-at-the-bottleneck) within the eligible priority and fairness class. Wake one winner. Use oldest first on ties or incomplete impact evidence. Recheck all limits at the effect. No manual cap reset after recovery.

**Example.** A fresh sample already accounts for six resident sessions. It shows 7 GiB available. Protect 1 GiB for the operator. A newly granted test still absent from that sample has claimed 4 GiB. This leaves 2 GiB. A second 4 GiB test waits, while a bounded 256 MiB scan fits if other constraints pass. When the first test becomes visible in a new sample, subtract only its remaining unobserved commitment. If coverage is uncertain, do not assume it is reflected. A session ceiling of six still prevents a seventh session.

**Concurrency and recovery.** Bind the existing dispatch key to host, boot, project, attempt and step invocation, with an input digest. Reuse the same key on retry. A changed digest conflicts. Reserve and record atomically at one local authority. A nested invocation shares its parent's verified bound or must be replanned before launch. Avoid nested waiters that depend on their own release.

A queued local command intent holds no extra command resources. An [accepted provider job](DESTINATIONS.md#recovery) retains its own admission permit even while queued. On cancellation remove that intent and recheck generation before starting. After an uncertain launch, reconcile the exact grant and tree. Losing the parent, a timer or a reply never proves release. A new boot fences stale local grants. Verify remote effects separately. Recheck workspace revision, claim, authorization, spending and policy on wake. Never run an obsolete verification or silently move an active session to another machine.

**Competing agents.** Scheduler reads [Build Order’s stateless impact result](IMPACT.md#one-stateless-calculation). Host Capacity enforces the selected grant. Give a required step on the ticket that could release the most otherwise-ready work the first chance to keep its width. With six threads and two agents asking for four, try four for the blocker and two for the feature if results stay equivalent. Apply this only at a safe adjustment point. A higher score cannot cancel an active grant or bypass a hard limit. Protect the oldest fitting waiter after one impact-based pass.

**Fairness.** If a large request cannot fit even on an empty authorized host, explain why or offer a compatible target. For a feasible older request that smaller jobs repeatedly pass, reserve its turn at the next release by draining only conflicting new increments. Keep unrelated work running. Bound the wait by the existing job deadline and return the pending reason for operator review if needed.

### Two routes to one budget

For [Gateway inspection](../components/BO-38.md#v1-38-a), distinguish where to send work from which resources it consumes. A verified gateway and instance identify a route. The host supplies one opaque capacity identity per shared budget and boot. Bind each offer to its execution scope, observation revision and age. Show session slots separately from whether the requested operation fits. An authorized caller can inject the operation check from the same sample. Unknown fit withholds only that operation.

| Observation | Required decision |
| --- | --- |
| Two instances on one host each show its last free session. | Keep both routes. Selecting either consumes the one provisional slot for both. Reject duplicate route identities. Never add the two readings. |
| Two routes disagree on the same shared limit or its current revision. | Exclude that budget until a current observation resolves the disagreement. Distinct project restrictions can legitimately differ. Other proven budgets stay available. |
| The host can admit one review session but cannot fit a compile. | The review can start. A portable compile can use a different eligible machine. A pinned compile waits. |
| The host has no free sessions and can fit one more compile inside a running session. | Verify the live parent grant on the same budget, boot, project and attempt. Reserve only the increment for the exact invocation. Reject an expired or unrelated parent. Release only that increment on verified tool exit. |

[Scheduler](../components/BO-30.md#v1-30-a) debits each affected budget once per selection in the preview. Recheck the selected route, budget, boot, fit and any parent grant at actual admission. A reboot or withdrawn reservation invalidates the choice. [Host Capacity](../components/BO-28.md#v1-28-c) serializes local grants. A forecast is discarded on replanning. It changes neither reservations nor recorded [service](IMPACT.md#several-slots-open-at-once).

## What the agent sees

> Build waiting · both local build slots in use. Session active. You may review the diff. Verification is still required. The host will recheck on release.

Return this as the tool result or local status. Show the limiting scope, actual and allowed amount, age, effective policy revision, wait start and next event or bounded recheck. Distinguish unavailable evidence, a hard cap, a soft delay and a provider hold. Report multiple binding constraints when known. Suppress repeated messages until the decision changes.

- For an asynchronous client, return one pending handle. Allow only authorized independent work that cannot invalidate the pending input. On a changed checkout, supersede the pending check. Wake the original attempt once through its supported channel. A notification is never a permit.
- For a synchronous client, wait inside the launcher with cancellation and a bounded deadline. Other sessions continue. The waiting agent may be unable to do anything else. Avoid polling prompts, extra paid turns or background replacements. If blocked sessions consume the session cap, prefer a proven resumable checkpoint only when its costs justify it.
- Ordinary contention leaves the ticket Active. Preserve manual Paused and Blocked conditions. A delayed test is neither an error nor verified delivery. Never freeze a whole agent by default. Frozen processes can retain memory, locks and live leases. Allow native throttling of the relevant subtree where supported.

[Codex hooks](https://developers.openai.com/codex/hooks/) and [Claude Code hooks](https://code.claude.com/docs/en/hooks) differ in failure and deferral behavior. Check this client, version and operation. A timed-out hook or alternative launch path can miss work. Enforce required bounds at the actual launch boundary through [Agent Sandbox](../components/BO-13.md). Keep [Message Delivery](../components/BO-50.md) optional.

## Operating systems

Only claim verified capabilities for the execution environment. These are candidates based on platform documentation. The tests above did not certify any platform.

| Target | Observe and limit | Counterexample |
| --- | --- | --- |
| Linux | [PSI](https://docs.kernel.org/accounting/psi.html) distinguishes CPU, I/O and memory stalls. Combine [available memory](https://docs.kernel.org/filesystems/proc.html), target volume space and [cgroup v2](https://docs.kernel.org/admin-guide/cgroup-v2.html) ancestry. Read effective cpusets, CPU quota and throttling, memory current/high/max/events, PID usage and limits. Verify the actual child scope and descendants. | CPU utilization alone cannot distinguish useful saturation from wait. A CPU weight affects competition, not a hard cap. A worker may sit below a tighter parent. |
| macOS | [Active processors](https://developer.apple.com/documentation/foundation/processinfo/activeprocessorcount), [memory pressure](https://developer.apple.com/documentation/dispatch/dispatchsourcememorypressure) and [thermal state](https://developer.apple.com/documentation/foundation/processinfo/thermalstate-swift.property) can guide cooperative width and recovery. | A priority hint or process-group signal cannot establish a tree-wide memory guarantee. A thermally limited notebook can be slow with free memory. |
| Windows | Read [physical and commit headroom](https://learn.microsoft.com/en-us/windows/win32/api/psapi/ns-psapi-performance_information) in bytes using PageSize. Verify [Job Object membership and nesting](https://learn.microsoft.com/en-us/windows/win32/procthread/nested-jobs), process limits and [CPU controls](https://learn.microsoft.com/en-us/windows/win32/api/winnt/ns-winnt-jobobject_cpu_rate_control_information). | [Node load average](https://nodejs.org/api/os.html#osloadavg) returns three zeroes on Windows. Mark unsupported. A child outside a job invalidates a whole-tree guarantee. |
| WSL, containers and hosted agents | Identify the real tool host. Intersect visible [guest constraints](https://learn.microsoft.com/en-us/windows/wsl/wsl-config) with the host's assigned budget. Use a verified partition or one outer authority when sharing physical resources. | [Hidden ancestors](https://man7.org/linux/man-pages/man7/cgroup_namespaces.7.html) and aliases can make one machine look like several. Never add Windows, WSL and Docker free memory. An API-only agent's local laptop is not evidence of remote worker capacity. |

A missing optional signal removes an optimization. Missing or stale evidence for a required bound prevents just the affected grant. Distinguish unavailable, zero and explicitly unlimited. Use monotonic age on the source boot and local elapsed time since receipt. Do not compare raw monotonic clocks between machines. Never treat a stale sample as recovery.

## Reuse and storage

Start with native widths such as [Cargo jobs](https://doc.rust-lang.org/cargo/commands/cargo-build.html#option-cargo-build---jobs), [test threads](https://doc.rust-lang.org/book/ch11-02-running-tests.html), [Playwright workers](https://playwright.dev/docs/test-parallel) or a cooperating [GNU Make jobserver](https://doc.rust-lang.org/cargo/reference/build-scripts.html#jobserver). Build parallelism and test parallelism are separate. Independent roots may have independent pools. A delegated [systemd scope](https://www.freedesktop.org/software/systemd/man/latest/systemd.scope.html) can enforce and observe the subtree.

Prefer a native shared limit if all callers participate and recovery is observable. For one fixed cooperative limit, compare an existing host lock. If independent callers need multiple resource reservations, use the [proposed host-local store](../components/BO-28.md#design) with short atomic updates, no transaction held while waiting. Use one identity across accounts or explicitly partition their budgets. Two private files cannot enforce one physical ceiling.

Keep current grants separate from history. [Run Telemetry](../components/BO-31.md) optionally records bounded, redacted decision transitions with source, operating system, sampler version, resource, scope, demand, headroom, wait interval, action and eventual outcome. Keep a coverage gap on loss. No command text, private paths or per-poll remote writes. [Analytics](../components/BO-33.md) reads a frozen cohort and never grants work. No new database service, required network round trip or dashboard polling.

Use TypeScript for BO-28’s decision and existing Node interface. Reuse Bash for a bounded cooperative launcher where it already works. Consider a packaged Rust adapter only for missing native guarantees after measuring the gap. Compare the [existing alternatives](../../../2026-12-17-reuse-options/guide/27-39.md#bo-28). Add no new configuration key initially. A reviewed host limit overrides an experiment. A repository can tighten it. Revert an approved trial through its settings owner using the prior revision.

## Before offering another pool

Keep a working local queue as the single [reservation owner](#the-smallest-change) when it enforces all the required limits. Respect foreground pauses, quiet versus shared work, disk headroom and the selected option's permissions. Disk pressure can prompt a [cleanup report](RETENTION.md#proposed-v1-process). It grants no deletion rights.

For portable work **before submission**, Scheduler may compare another permitted pool on fresh evidence of expected wait. Confirm equivalent tools, isolation, access, data transfer rights, payer and spend limits. Keep [landing capacity](LANDING.md#protect-queued-checks) reserved. A job already accepted or uncertain at the provider must be reconciled there. A quiet pool cannot take over a live job. Use the actual provider or local capacity authority for the selected destination. Keep hosted quota separate from physical host slots.

Test nine jobs waiting for four runners with another pool apparently free. Try a two-minute threshold as a fixture only. Keep a restricted job in place and decline a paid route without funding. Race two authorized aliases for one prepaid slot. [Spend Limits](../components/BO-25.md#v1-25-b) must reserve once or report unenforceable. Never fall through to paid credits. Compare wait, time to verified delivery and paid minutes for the compatible case.

## Ticket checks

For [dependency priority](IMPACT.md), run `node docs/v1.mts impact` from the root. The preference is a proposed change to the tie rule in #9173 and needs a consumer that can see the competing operations.

These additions refine the existing examples. Use fixtures within each filed path. They authorize no new runtime, dependency, scope expansion or scheduling change.

| Owner | Smallest failing example |
| --- | --- |
| [#9212](https://github.com/aiur-team/aiur/issues/9212), [#9092](https://github.com/aiur-team/aiur/issues/9092) and [#9094](https://github.com/aiur-team/aiur/issues/9094) | Reverse only approved hard edges for the fixture. Reproduce the [two snapshots](IMPACT.md#replay-on-the-real-plan). A second blocker, cancellation or independent hold prevents release. A change in impact alone never changes ticket state. |
| [#9172](https://github.com/aiur-team/aiur/issues/9172), [#9173](https://github.com/aiur-team/aiur/issues/9173), [#9175](https://github.com/aiur-team/aiur/issues/9175) and [#9166](https://github.com/aiur-team/aiur/issues/9166) | Two equal contenders need one test slot. Give the heavier check three potential releases and the older feature none. Let the check pass once, then protect the feature. Reverse arrival at the grant boundary. Drop stale impact and recheck eligibility before launch. A high score cannot defeat a memory limit. |
| [#9164](https://github.com/aiur-team/aiur/issues/9164) and [#9165](https://github.com/aiur-team/aiur/issues/9165) | Replay the 7 GiB example and repeat with PID or scratch space binding. Replay the [constrained parent and launcher](GATEWAYS.md#v1-handoff). Distinguish descriptor exhaustion from a process cap. Swap in missing Windows load and unavailable optional PSI. Keep the light step eligible when its required inputs are fresh. |
| [#9166](https://github.com/aiur-team/aiur/issues/9166) and [#9167](https://github.com/aiur-team/aiur/issues/9167) | Two projects race for one increment on one machine. Lose the winning reply. Cancel a waiter, lose the launcher and retain a helper. Recover once, release only on verified exit, admit exactly one successor and preserve the session count. |
| [#9109](https://github.com/aiur-team/aiur/issues/9109), [#9111](https://github.com/aiur-team/aiur/issues/9111) and [#9135](https://github.com/aiur-team/aiur/issues/9135) | Try an uncontrolled tool and a session without wake support. Refuse an unprovable bound. Show the synchronous fallback. |
| [#9203](https://github.com/aiur-team/aiur/issues/9203) and [#9207](https://github.com/aiur-team/aiur/issues/9207) | Register [two routes to one budget](#two-routes-to-one-budget). Report the same session ceiling, a full build resource and sample age once. Replace the boot. Reject the stale offer. A read grants nothing. |
| [#9168](https://github.com/aiur-team/aiur/issues/9168), [#9173](https://github.com/aiur-team/aiur/issues/9173) and [#9175](https://github.com/aiur-team/aiur/issues/9175) | [V0 stored the weight without using it](GATEWAYS.md#offline-replays). Vary order, share and provider allowance independently. Within equal urgency let service change the winner. Check the fake launcher receives that winner. Withdraw its grant after preview and require no start. |
| [#9172](https://github.com/aiur-team/aiur/issues/9172) and [#9174](https://github.com/aiur-team/aiur/issues/9174) | A has more session slots but no build room. B can build. Place a portable new build on B and a light review on A. Leave a pinned build pending. Repeat with no free sessions and room for an increment on B. Require the existing parent grant. Preserve priority and tie breaks among eligible targets. |
| [#9176](https://github.com/aiur-team/aiur/issues/9176), [#9186](https://github.com/aiur-team/aiur/issues/9186) and [#9293](https://github.com/aiur-team/aiur/issues/9293) | Repeat one wait event across two readers. Count one continuous wait across three polls as one episode, distinguish a resident waiting session from a free slot and reject a comparison confounded by changing cache state. |

## How to disprove it

1. Reproduce the V0 controls. For the first V1 fixture, hold two test grants, request a third, then run a bounded review on the same machine. Finish the faster test first. Verify a single wake, recheck and start before the slower test completes. Repeat with simulated memory exhaustion, zero spare sessions, stale readings, competing repositories, sustained smaller arrivals and cancellation. No synthetic stress on an operator machine.
2. Only after approval, compare the same direct tool commands under a fixed session cap, native command widths alone and one additional shared step limit. Hold the session cap fixed first. Then separately vary session count at fixed tool width. Pair and counterbalance by machine, workload, source, warm cache, provider, power mode and competing interactive work. Include review-only and memory-heavy controls. Use the same correctness and recovery checks. Avoid nested throttles.
3. Predeclare the minimum useful delivery gain and tolerable interactive latency and cost changes with the owner before a timed trial. Record request-to-verified latency, completed work per hour, tail waits, host responsiveness, peak resident and committed memory, stalls, retries, unfinished work, manual overrides, tokens and spend. Attribute overlaps once. Stop on unsafe pressure, lost control, failed cleanup, starvation or missed verification. Keep the simpler alternative unless repeated paired results support a meaningful improvement within all guardrails.
4. Runtime admission is deterministic (5/5). Choosing an independent next task is agent judgment. [Optimize](OPTIMIZE.md) may suggest one reversible change using comparable evidence. Abstain when coverage or confidence is low. A user or authorized Executor controls any change through the existing Request flow. Never train a hidden ceiling from peak historical agent counts.

**Order.** Keep the standalone Runner pilot independent. When a caller needs shared host capacity, prove #9164 first, then samples and grants, then recovery. Simulate the other packages. Test real platform enforcement separately before advertising it. If native controls meet the same proof, remove the extra coordination.
