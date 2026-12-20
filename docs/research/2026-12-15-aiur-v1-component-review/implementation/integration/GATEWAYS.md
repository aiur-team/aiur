# Gateway capacity across projects and machines

**Research only · 18 December 2026.** The [October request](https://github.com/aiur-team/aiur/issues/3839) to throttle the expensive part of a run predates V1. So does the [November request](https://github.com/aiur-team/aiur/issues/8050#issuecomment-7265319551) to share compute across initiatives. V0 covers parts of both. A closed ticket, a setting or even passing allocator tests can overstate what a worker receives.

[Original decisions](#original-decisions) · [What runs](#what-runs) · [Replays](#offline-replays) · [V1 handoff](#v1-handoff) · [Operating systems and waits](HOST-CAPACITY.md#operating-systems)

## Original decisions

Read the later direction alongside the original issue. “Merged” below refers to Git history. Deployment and delivery gains need separate evidence.

| Request or observation | Evidence in V0 | What to carry into V1 |
| --- | --- | --- |
| [#465](https://github.com/aiur-team/aiur/issues/465) reported three stable agents and overload with five full suites. It proposed limiting expensive commands and using cheaper iteration checks. [#876](https://github.com/aiur-team/aiur/issues/876) addressed parallelism inside one build. | [The hook replay](HOST-CAPACITY.md#reproduce-v0) held a Mix test while a help command and an unrecognized Cargo test passed. This confirms selective coverage. It gives no safe universal worker count. | Control concurrent operations and each operation’s internal width separately. Keep required final verification. Show a normal wait instead of the [error in #5573](https://github.com/aiur-team/aiur/issues/5573). |
| [#1430](https://github.com/aiur-team/aiur/issues/1430) wanted useful subagents to survive while accounting for external work. | [Memory](https://github.com/aiur-team/aiur/pull/964), [descriptor](https://github.com/aiur-team/aiur/pull/966) and [measured admission](https://github.com/aiur-team/aiur/pull/1560) changes merged. The [saturation proposal](https://github.com/aiur-team/aiur/issues/927#issuecomment-5228457828) and [single tuning dial](https://github.com/aiur-team/aiur/issues/928#issuecomment-5228457686) closed as superseded. The latter was never reviewed. | Protect responsiveness and recovery under unrelated work. No evidence establishes an optimal utilization target or a need for another dial. |
| [#3839](https://github.com/aiur-team/aiur/issues/3839) asked to keep sessions alive through bursts, report the bottleneck and measure delivery. | [#3863](https://github.com/aiur-team/aiur/pull/3863) moved dispatch to CPU stall pressure with a load fallback. It explicitly deferred short-window pressure at build admission. [#3885](https://github.com/aiur-team/aiur/pull/3885) lowered build priority. | Keep separate session and build decisions. Lower process priority alone cannot guarantee room for a second test tree. |
| [#8135](https://github.com/aiur-team/aiur/issues/8135) later requested a ceiling that drops fast and recovers slowly after overload even at ten agents. | [#8149](https://github.com/aiur-team/aiur/pull/8149) merged an **opt-in** controller and deferred the live host check. A full build gate or low provider allowance can halve general admission in this mode. | Retain fast safety holds for shared danger. Limit a build or an account locally when it is the only constraint. Recover on fresh evidence and explain the next check. |
| [#8050 revision](https://github.com/aiur-team/aiur/issues/8050#issuecomment-7265319551) superseded [MPG-401](../../../MPG-401.md) for the desired allocation rule. Ask for queue position **and** relative effort when starting a significant initiative. Automatically place work and lend unused shares. | [#9018](https://github.com/aiur-team/aiur/pull/9018) stored a weight. [#9020](https://github.com/aiur-team/aiur/pull/9020) added an allocator. The broker still applies strict priority. See the replay below. | Within equal urgency, compare occupied slot-time relative to weights. Never require per-machine percentages. Keep hard caps, provider allowance and any later OS weights distinct. |
| [#8311](https://github.com/aiur-team/aiur/issues/8311) asked to place work near required capabilities and assets. | [#8392](https://github.com/aiur-team/aiur/pull/8392) merged requirement-based placement. [Ordinary placement](https://github.com/aiur-team/aiur/pull/9026) closed unmerged. | Preserve explicit ownership and locality. Check the cost of the actual step before comparing eligible machines. |
| [#8484 clarification](https://github.com/aiur-team/aiur/issues/8484#issuecomment-7346035587) and [#8492 hold](https://github.com/aiur-team/aiur/issues/8492#issuecomment-7345888835) prioritize independent machines and one reconciled view. | [Read reconciliation](https://github.com/aiur-team/aiur/pull/8552) merged. [#8604](https://github.com/aiur-team/aiur/pull/8604) linked to the epic was research. The [V0 placement instructions](../../../../../website/docs-app/reference/cli-gateways.md#L179-L201) still require a shared database for cross-gateway placement. | Respect the [gateway decision](../../../multi-gateway/intent.md). Independent local work continues when a peer disappears. Coordinated work still needs a valid claim. Do not require a leader or shared database just to inspect or use a machine. |

### What did not land

These proposals were closed **without merging**. Preserve the cases in their descriptions. Reconsider each mechanism independently.

| Missing step | Proposal | Verification needed |
| --- | --- | --- |
| Apply project weights in the broker | [#9023](https://github.com/aiur-team/aiur/pull/9023) | Observe actual grants under contention. A helper result cannot establish dispatch behavior. |
| Store and consume per-set shares | [#9024](https://github.com/aiur-team/aiur/pull/9024), [#9025](https://github.com/aiur-team/aiur/pull/9025) | An edit changes only the intended allocation. A blocked set yields spare capacity. |
| Place ordinary work automatically | [#9026](https://github.com/aiur-team/aiur/pull/9026) | An unpinned job without capability labels can select a fitting host. |
| Apply OS CPU weights | [#9030](https://github.com/aiur-team/aiur/pull/9030) | Demonstrate a benefit under actual CPU contention. CPU weights cannot bound memory or spend. |
| Account across gateways | [#9031](https://github.com/aiur-team/aiur/pull/9031) | Deduplicate one run reported twice. Missing intervals stay unknown. Rejoining a peer cannot grant extra credit. |

## What runs

Checked the [V0 audit revision](https://github.com/aiur-team/aiur/commit/9fa063c5cc48dc1dc0333765b6e70c56e5f7e7fd) against [the handoff checkout](https://github.com/aiur-team/aiur/commit/46ce3cbb3390f27423f5fc073fa1cfd04608d854). The gateway, capacity settings, cgroup and optimizer sources cited here matched. This follows the checkout, with no assumption about the version installed on a particular machine.

1. **Find a destination.** [Identity](../../../../../src/lib/aiur/gateway/identity.ex#L3-L16), [hello](../../../../../src/lib/aiur/gateway/hello.ex#L18-L35) and [permissions](../../../../../src/lib/aiur/gateway/grants.ex#L13-L29) distinguish a machine, its running instance and allowed actions. [Placement facts](../../../../../src/lib/aiur/gateway/placement_facts.ex#L11-L89) include configured capabilities and per-project priority and slots from a current unpaused snapshot. A slot says little about the cost of a compile. [Placement](../../../../../src/lib/aiur/gateway/placement.ex#L9-L31) skips automatic ranking without requirements, preserves existing assignments and uses a [ranker](../../../../../src/lib/aiur/gateway/placement_policy.rs#L45-L57) with priority, slots and an index after [identity sorting](../../../../../src/lib/aiur/gateway/placement.ex#L73-L77).
2. **Calculate the starting ceiling.** Without an explicit setting, [V0](../../../../../src/lib/aiur/config/capacity_settings.ex#L23-L77) uses the integer CPU quota (at least one) or online schedulers. Add one slot per four CPUs, minimum two slots. A finite memory maximum can lower this to one slot per 4 GiB, minimum one. That estimate says nothing about current free memory. The [cgroup reader](../../../../../src/lib/aiur/system_cgroup.ex#L6-L57) uses the daemon group for the defaults and selects one group for the optional headroom check. It can prefer `aiur.slice`. It does not intersect every ancestor.
3. **Check admission again.** [Probes and policy selection](../../../../../src/lib/aiur/orchestrator/dispatcher/capacity.ex#L169-L246) include a cgroup memory calculation based on current usage less inactive file cache when configured. The [gate chain](../../../../../src/lib/aiur/orchestrator/dispatch_policy/gates.ex#L237-L284) checks memory, disk, file descriptors and GitHub before CPU and provider holds. The first recorded refusal can hide a second constraint. Check [occupied and reserved slots](../../../../../src/lib/aiur/orchestrator/slots.ex#L202-L245) separately.
4. **Compete for machine slots.** The [in-process broker](../../../../../src/lib/aiur/gateway/capacity.ex#L1-L25) tracks projects in that process. A missing broker grants by default. A slow broker can refuse. [Fresh demand](../../../../../src/lib/aiur/gateway/capacity.ex#L161-L184) influences new starts for two minutes. The caller invokes `allocate/5`. The [weighted version](../../../../../src/lib/aiur/gateway/allocation.ex#L22-L40) takes seven arguments. The [configuration](../../../../../src/lib/aiur/config/schema/build_queue.ex#L10-L12) explicitly describes the stored weight as inactive. Two independent brokers cannot prove one physical host ceiling.

## Offline replays

Run from this repository with standalone Elixir. The [fixture](gateway-probe.exs) starts the actual broker in an isolated VM with synthetic projects, then exercises the pure helper separately. The cgroup files are temporary text fixtures. Nothing changes OS controls.

```sh
R=docs/research/2026-12-15-aiur-v1-component-review
elixir -r "$R/implementation/integration/gateway-probe.exs" -e '
  ExUnit.start()
  for f <- ~w(allocation weighted_allocation), do: Code.require_file("src/test/aiur/gateway/#{f}_test.exs")'
```

| Inputs | Observed | Interpretation |
| --- | --- | --- |
| Ten slots, A before B, twenty ready each. B asks first. | B yielded. A acquired all ten. Retrying its first ID did not double count. B then saw machine full. | Strict priority can exclude a continuously ready second project. The broker has no weight input here. |
| Same capacity and demand, separate helper with weights 7 and 3 | 7/3, then 1/9 with one A ready | Borrowing works in isolation. The two runs exercise different interfaces. |
| Eight CPU equivalents, 20 then 40 GiB memory limit | Default ceiling 5 then 10 | Even before dynamic throttling, distinct execution limits can produce different ceilings. This cannot explain a time change on a fixed host without evidence that a limit changed. |
| Nested ordinary groups. Child 8 CPUs, 1 of 40 GiB used. Parent 2 CPUs, 7 of 8 GiB used. Both below CPU pressure target. | Reading the child returned 10 and healthy. Reading its parent directly returned 2 and pressure at an 80% memory threshold. | With 1 GiB left at the parent, a new 4 GiB test cannot fit. The kernel still enforces the parent. The reading alone does not establish an actual unsafe launch. |

Linux, Elixir 1.18.3 and OTP 27. All 32 existing allocator tests passed. The [repository pins](../../../../../mise.toml) differ. No fleet, remote writer, hardware load test or paid agent was involved.

### How a bottleneck can look like an improvement

- [Prewarm measurements](../../../../measurements/2026-06-22-prewarm-run-findings.md#L31-L65) recorded 16 setup hooks averaging 249 seconds, near-total CPU use and **zero productive turns** before descriptor exhaustion. [A separate incident](../../../../measurements/2026-08-03-daemon-saturation-root-cause.md#L10-L43) involved 12 fleet and four external heavy processes with 24 GiB free. Its native crash cause remained unresolved. Protect the controller’s own descriptors, memory and scheduling time. Include prewarm and external load.
- [#7796](https://github.com/aiur-team/aiur/issues/7796) concerned daemon memory growth. [Follow-up](https://github.com/aiur-team/aiur/issues/7796#issuecomment-6719964918) after [#7801](https://github.com/aiur-team/aiur/pull/7801) and [#7819](https://github.com/aiur-team/aiur/pull/7819) covered a short interval. [#8713](https://github.com/aiur-team/aiur/issues/8713) reported a roughly 45-minute stall with heavy CPU contention. [#8781](https://github.com/aiur-team/aiur/pull/8781) lowered child priority. Neither proves that a particular notebook needs fewer agents. [Interactive workarounds](../../../2026-12-15-core-simplification-handoff/evidence/operator-experience-and-workarounds.md#L114-L117) document a separate need to protect foreground latency.
- [#4046](https://github.com/aiur-team/aiur/issues/4046) exposed apparent waste changing when the cap changed. [#4378](https://github.com/aiur-team/aiur/pull/4378) restored per-interval caps. [Unused slots](../../../../../src/lib/aiur_web/operator_control_center/analytics/wasted_capacity.ex#L4-L17) still do not prove that funded, eligible work could have started. Preserve [coverage gaps](https://github.com/aiur-team/aiur/issues/5357).
- One continuous wait sampled three times gives **two affected samples, one episode**. Reproduced with Node 24.22.3 below. That meets the [pressure rule](../../../../../src/priv/optimizer/analyze.mts#L38-L69) by itself. The [metric](../../../../../src/priv/optimizer/evidence.mts#L118-L129) measures sample prevalence and reports daemon CPU. Neither establishes repeated incidents, host-wide saturation or a benefit from staggering work.

```sh
node --input-type=module <<'EOF'
import {metrics} from './src/priv/optimizer/evidence.mts'
const rows = [0,60,120].map(wait => ({kind:'resource', attributes:{
  actor_type:'daemon', build_gate_status:'measured',
  build_gate_observed_at_ms:1000 + wait * 1000, build_queue_oldest_wait_seconds:wait
}}))
console.log(metrics(rows,{rows:[],available:false,partial:false},{from:0,to:122000}).pressure)
// sample 3, affected 2, value 66.7%
EOF
```

## V1 handoff

Use [the existing tickets](HOST-CAPACITY.md#ticket-checks) in their filed scope. These are proposed checks. Keep the [first standalone pilot](../launch/PILOT.md) independent of fleet scheduling.

| Decision | Owner and acceptance |
| --- | --- |
| Which machine is this? | [Gateway #9203](https://github.com/aiur-team/aiur/issues/9203) reports host, instance, project, supported controls and observation age. One physical budget can appear under multiple registrations. Reject a stale offer and retain an independent local path. |
| Can this operation run now? | [Host Capacity #9164–67](../components/BO-28.md) compares incremental cost with **each** applicable limit and unmeasured promises in that scope. Use the tightest remaining room. Never add child and parent usage. Reserve once per host, including the resident session while a test waits. Repeat the nested replay with a healthy parent and constrained child. |
| What is still missing from the filed contract? | [#9165](https://github.com/aiur-team/aiur/issues/9165) covers process counts. A per-process file descriptor limit is distinct. First inject an exhausted launcher into the fixture. If its ability to report, cancel or reap children cannot be guaranteed, decline that launch and surface the reason. Resolve the missing input with the caller before widening the contract. Do not create a fleet-wide descriptor counter. |
| Who gets the next turn? | [Build Queue #9168](https://github.com/aiur-team/aiur/issues/9168) previews order, effort and allowance independently. [Scheduler #9172–75](../components/BO-30.md) filters eligible work before ranking. Replay unequal run durations, idle borrowing, depleted allowance and duplicate observations. Compare service over the same complete window. If peer history is incomplete, report that gap and make no claim of fleet fairness. |
| What authorizes a start? | After preview, recheck revision, ownership, provider and local grant under one dispatch ID. [#9175](https://github.com/aiur-team/aiur/issues/9175) must detect a caller bypassing the chosen work or using a withdrawn grant. If an acknowledgment is lost, reconcile the original attempt. Never launch a substitute based on an old slot count. |
| Should we tune anything? | [Analytics #9186](https://github.com/aiur-team/aiur/issues/9186) counts distinct waits, durations and eligible idle time separately. [Optimizer #9293](https://github.com/aiur-team/aiur/issues/9293) compares matched intervals. Keep native controls if narrower admission fails to improve verified delivery within foreground latency, recovery and cost limits. |

**Remaining unknown.** To explain five versus ten on one machine, compare the same boot and revision across a slowdown and recovery. Record configuration origin, selected policy, effective limits, executing scope, sample ages, ready and funded demand, holds, grant denials and child exit times locally. If the ceiling stayed at ten, check demand and grants first. If the ceiling itself dropped, inspect the controller and its binding signal. Follow the [paired experiment](HOST-CAPACITY.md#how-to-disprove-it) only after approval.
