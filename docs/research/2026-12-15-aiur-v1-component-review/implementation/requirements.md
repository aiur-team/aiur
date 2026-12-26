# V1 requirements and evidence

**Scope at 17 December 2026.** [Decision record](https://github.com/aiur-team/aiur/blob/main/docs/research/product-decisions.md#focus-v1-on-one-component-at-a-time) · [Planning directory](README.md) · [Validation](validation.md)

## Decided

- Preserve all 78 research identities and 113 capabilities as the evaluation set. Audit real code, callers, tests, release evidence and independent usability. Challenge each boundary before creating a deployable. No V0 compatibility obligation. Preserve the dashboard experience.
- Choose [Bash, TypeScript or Rust](../studies/shell/selection.md) for new V1 code. Bash can implement the complete component. Preserve the wrapper and test its actual installed entry on each supported host. Supply native artifacts to Node users without Cargo. Compare with direct delegation and native tools. An agent can use a component without the factory or an Executor.
- An agent opens a Request. A user or authorized Executor responds with a Command. Keep the original names solely for historical evidence.
- Work from [the independent V1 branch](https://github.com/aiur-team/aiur/tree/v1). Start at the [current specification](README.md) and keep the [four views](../../../../V1.md#keep-the-four-views-current) aligned. Use a fresh checkout, Node 24 and V1 checks only. The V0 archive supplies evidence. Keep implementation parked. No production changes or paid trials.
- Carry simplicity and regression learning into [future features](integration/learning/FEATURES.md). Preserve engineering judgment and keep unrelated work moving when a decision is blocked.
- Reduce lifecycle states, repeated work and shared edits. Stop at the lightest working path. Require a measured improvement to justify optimization.
- Plan for one primary component within about 20% of the weekly allocation. Follow the [pilot order](launch/PILOT.md). Structural waves show prerequisites. They convey no assignment or permission to spend.

### When a prerequisite is missing

Keep one primary outcome. If removing a dependency breaks an acceptance case, name the exact missing operation, its owner and the smallest example that fails. Use a fixture for isolated tests. Before a real handoff, check existing exports and work in progress. If the operation is still missing, pause the primary change, use the dependency’s own authorized scope and package, then return to the caller. Charge both to the same budget. Keep the dependency independently usable. Test its public entry alone and from the primary package. Leave unrelated operations and the rest of its roadmap parked.

For example, if Message Delivery needs a turn identity after reconnect, use Agent Runner's public recovery result. If the required identity is absent, the correction belongs in Runner. Verify replay of the same attempt, then resume the delivery check. Avoid a second attempt store inside Message Delivery. A shared guide or a diagram edge alone does not justify dependency work. Honor existing hard prerequisites. A narrower proof cannot close a broader ticket.

### Parallel work that converges

In coordinated mode, [put related work in front of the worker](integration/HANDOFFS.md#what-the-worker-sees-first) before edits and refresh affected facts after a change. Find existing producers across authorized projects, even under a different task name, before creating work. Reuse the smallest verified result. Bind a confirmed dependency only to the affected step. Preserve unrelated work.

A worker that finishes independent steps can stop. [Require automatic recovery](integration/HANDOFFS.md#finish-what-can-run-park-and-resume) for an unattended route even if a PR opens while the wait is being saved. A PR may permit inspection before integration or landing. Prove the correct step actually resumes once on another host. A subscription or wake receipt alone is insufficient.

## Component packages

Keep a thin, independently selectable Aiur wrapper for each tool. A wrapper can be a guide with its assets, an export of a shared library or a dedicated package. [Model Registry](components/BO-24.md) includes the optional [account skills](components/BO-79.md) behind a local adapter. It can choose a route without loading a provider CLI or login helper.

Use the existing component slug as the planning key. Use the existing package name where available. These planning keys make no registry claims. Reuse a conforming Aiur package in place. Keep independently selectable parts such as Request Service and Request Widget separate. Avoid empty packages and a second set of product rules.

The proposed [Aiur factory package](../../../spec/aiur.md) offers one optional entry to the factory. Compose the selected tools through their existing declarations. Use their own defaults and load optional tools only when needed. Never install the entire catalog or require the factory package to use a component directly. Keep setup approval separate from permission to start work.

1. **Freeze the caller's contract.** Use the component's existing capabilities, public entries, inputs, results, errors, defaults, grants, recovery and observable effects. Preserve its UI, CLI, SDK and other supported bindings. A skill package can contain just its guide and assets. A native tool can use a thin invocation or discovery adapter. Neither needs a service.
2. **Keep both options open for operator review.** Show the [direct and reuse plans](../../2026-12-17-reuse-options/REPORT.md) for this component, including any prerequisite package. The owner can choose the Aiur implementation, a specific dependency or a bounded comparison, or defer. A recommendation, earlier trial or selection for another component grants no approval. Record the decision against this component and scope before committing to a path. Reuse it across its tickets. Build only the selected path. At the designated comparison ticket, check the exact version, license, maintenance, transitive installs, startup, supported targets, ongoing cost and exit path. Popularity helps shortlist candidates. Test the actual capability. Keep vendor types, flags and IDs behind the wrapper. Never weaken the contract to fit a library.
3. **Replay from outside the repo.** Install just the packed component and declared dependencies. Exercise the same caller on a success and the relevant denial, interruption or replay. For example, losing the provider reply must never start a second worker. Check that swapping the implementation requires no caller changes or duplicate effects. Keep the previous version available for rollback. Use the [existing review](LEAN.md) for any performance claim.
4. **Check that selection works.** Apply the [consumer checks](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-26-component-packaging/README.md#what-a-clean-consumer-must-establish) to each supported entry and target. Compare installed files, public types, every emitted chunk and asset, and observed effects separately. Repeat with optional peers installed and removed. Reject unrequested features, grants or effects and missing required behavior.
5. **Separate evidence from release.** An investigation can finish with a passing native example. Standalone readiness still requires the Aiur package and consumer proof. If a manifest, adapter or export is missing from the ticket's allowed files, record that gap for its owner before delivery. Keep the current ticket scoped. No blanket package scaffolding or publication.

### Catalog and distribution

Use [48 public components](integration/GROUPS.md) for discovery across the homepage, documentation and handoff. Keep each member’s stable slug, specification, ticket scope, permissions and recovery behavior. Group membership creates no build edge. [Aiur](integration/GROUPS.md#aiur), [Donate](integration/GROUPS.md#donate), [Updates](integration/GROUPS.md#updates) and [Verify](integration/GROUPS.md#verify) use tools across groups without taking ownership of them. The archive retains all 78 designs. The two deferred device apps stay off public surfaces.

- **Present the job once.** Use one outcome, three short features and one diagram that covers the members together. Keep tool details in expandable references. Existing bookmarks still identify the right reference. Label providers by operation. A voice chat provider need not support narration.
- **Select the smallest useful operation.** The [independence review](integration/INDEPENDENT.md) includes previews and saved inputs. A first job using one Aiur tool demonstrates a useful boundary. It does not justify publishing a package by itself.
- **Reuse a distribution when it fits.** A guide can ship alone through skill delivery. A shared library can expose independent entry points when each works without loading the others. Use a dedicated package for a distinct consumer, runtime, permissions, dependency budget or release cycle. Require a clean external consumer before claiming standalone readiness.
- **Keep setup explicit.** [Project Setup](components/BO-54.md) may suggest a selection for Tickets, Gateway, Chat, Request, Voice or Dashboard. Show the actual tools, added dependencies, requested grants and files first. Accept a subset. Selecting narration cannot open a microphone. A read-only ticket lookup cannot acquire a claim.

### Where to share code

| Area | First decision | Test before combining distribution |
| --- | --- | --- |
| [History](integration/GROUPS.md#history) | Try separate capture and snapshot exports over one event format. Keep transcripts private. | Replay gaps, duplicates and a cutoff in a clean browser client. Reject the combined package if replay imports a collector, needs a daemon or reads a transcript. |
| [Review](integration/GROUPS.md#review) | [PR Check](components/BO-10.md#v1-10-c) owns `latestChecks`. [Branch Health](components/BO-06.md#v1-06-a) can start with fixture results until the export exists. | Run both readers on one commit with a stale success, failed rerun and missing page. Require identical evidence. Preserve separate review decisions and branch policy. |
| [Workspaces](integration/GROUPS.md#workspaces) | Give [Workspace Manager](components/BO-26.md) one optional [warmup](components/BO-27.md) hook. | A cold checkout works without warmup. Simulate a failed warmup. The checkout stays usable, and two warmed copies cannot modify each other. |
| [Alerts](integration/GROUPS.md#alerts) | Keep eligibility in the [sender](components/BO-66.md). Let the operating system handle interruptions. | Replay a resolved Request and a revoked device. Neither receives a new alert. Extract a library only if another authorized sender needs the same rule. |

For any approved comparison, hold the caller and input constant. Record installed bytes, loaded dependencies, cold start, time to the first useful result and recovery. Keep the simpler option unless measurements support sharing and permissions stay unchanged. These are design criteria. No experiment, scope expansion or release is authorized.

## Execution and verification in the V1 spec

**Design recommendation · 19 December 2026.** Keep the agent's choice of strategy in [existing skills](integration/LOOPS.md#where-the-guidance-belongs). Keep enforceable limits, authority and receipts with the component performing each operation. A host can replace a whole internal responsibility. Give it one owner per run. No new public component, activation or infrastructure requirement follows from these choices.

| When a caller needs | V1 responsibility | Acceptance example |
| --- | --- | --- |
| A single attempt | Agent Runner delegates a native tool loop. Use an optional SDK for an API lacking that loop. Bound actual tool calls, effects and spend separately from model turns. | Two turns returning two tools each cannot exceed a two-action allowance. Expose an exhausted limit separately from success. |
| A repair | Workflow Engine records the failing example, revision, remaining budget and reason for another attempt. Preserve earlier successful siblings. | Repeat the same failure with unchanged evidence after a restart. Stop automatic returns. A new input cannot reset the overall budget. |
| Independent outputs or a real wait | Build Order owns stable prerequisite waves. Scheduler checks live eligibility. One workflow host may own the complete continuation, waits and retry timers. | Reverse the input and get the same waves. An unresolved hold still prevents admission. A repeated Command does not repeat publication. |
| A protected effect | Work Claims supplies scope and generation. The destination must reject a superseded owner and recognize a retry of the same authorized effect. | Resume generation 4 after 5 publishes. Reject both the late write and its receipt. See [model and database comparison](../../2026-12-17-reuse-options/probes/CLAIMS.md). |

**No new required language or proof dependency.** Start every component with a direct example and a negative control. In an existing Rust component try Kani first when a consequential decision still has an untested input domain. The [decision guide](integration/ASSURANCE.md) and [per-component triggers](integration/METHODS.md) define optional checks for precise risks. Reuse a small TLA+ model with TLC for unresolved event orderings or a Lean reference for an arbitrary-size claim only when the extra guarantee is worth maintaining. Never port product code just to get a verifier. See [the comparison on one rule](../../2026-12-17-reuse-options/probes/IMPACT-CHECKS.md).

**Finite TypeScript checks.** Freeze the reachable actions and input values with the rule. Demonstrate a valid effect and a counterexample after weakening the guard. A skipped target or an input domain that cannot reach the disputed transition leaves that claim unverified. See the [stale resume exercise](../../2026-12-17-reuse-options/probes/TYPESCRIPT.md).

**Acceptance across languages.** Freeze the requirement, input domain and checker independently. Exercise a bad revision. On identical code deliberately narrow the domain and rerun. Even a passing report must leave the original requirement unverified. Restore the approved scope and reproduce a genuine failure in the consumer's test runner. A normal install needs none of the checkers.

For Aiur and projects built with it, use the same skill, [`/aiur-verify`](integration/SKILLS.md#aiur-verify), owned by [Verify](../../../spec/verify.md). The project approves the requirement and decides when to require it. [Select the smallest check](integration/VERIFICATION.md#one-procedure-for-any-repository) in its own toolchain. A project can keep a verifier such as Dafny without adding it to the factory. Use existing test evidence and review policy. Record scope and missing assumptions. Ask for a proof only where a concrete failure would survive cheaper checks.

Treat a product preference as [guidance](integration/REQUEST.md#how-to-deliver-the-v1-skill). Only a designated policy or authority can block an effect. When choosing a dependency, name what maintenance disappears. Compare existing evidence for the same caller and build only the approved path. Running both approaches as an experiment requires [separate owner sign-off](LEAN.md#before-writing-code). Keep Bash eligible for an entire bounded command. Distinguish startup from resident operation.

## Proposed defaults

| Question | Recommendation and evidence | What would change it |
| --- | --- | --- |
| Which ticket facts are persisted? | [Three dispositions](STATE.md). Keep holds and dependencies independent. | An adverse trace that cannot resolve the next action from the observations. |
| How do machines share work? | [Storage and contested decisions](STORAGE.md). One authoritative writer per effect. | A failed recovery or atomic reservation test. |
| What deserves code? | [Shell and startup study](../studies/shell/README.md) and each component's design. Check native evidence before adding custom logic inside the wrapper. | Native tool lacks a required guarantee on a supported target. |
| How much should we borrow? | [Import constraints](LICENSES.md). Keep the direct and dependency options open behind the same Aiur wrapper. Copying upstream source requires separate license review. | Verified license, actual parity and lower ownership cost. |
| What can remain intact? | [Audit](../audit/REPORT.md) and [prior ownership](OVERLAP.md). Try existing implementations with the adverse case. | A reproducible failure in the independent client. |
| How do we earn overhead? | [Review rule](LEAN.md), [deferred A/B/C/D test](../benchmark/ABCD.md) and [earlier pilot](../BENCHMARK.md). Compare time to verified output including stalls, retries and cost. | Remove any layer without a useful gain or required safety property. Experiments require separate owner sign-off. |
| How do agents share guidance? | [Skill hierarchy](integration/SKILLS.md). Start with the action or use the directory. Each conditional link answers one unresolved question. | Reuse one rule across roles. Reject conflicting pins without loading siblings. |
| How does the factory suggest improvements? | [Analytics and Optimize](integration/OPTIMIZE.md). Reuse the component skill, compare one option with the current setup and bring a supported proposal to the user via Request. | Withhold weak recommendations. Retire review steps that fail to improve decisions. |

## Open before activation

Which single provider can prove durable recovery? Which targets enforce conditional effects? Which real caller warrants the first cross-host limit? Which device and release environments are available? What latency or cost floor would change the customer's decision? Start from the smallest local case. Keep unobserved capabilities disabled and expensive trials unrun. No live queue placement or cutover date is implied.

## Method and limitations

The [research-spike](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/research-spike/SKILL.md) and [build-order](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/build-order/SKILL.md) methods informed the evidence and graph. Use the [repository planning contract](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/.claude/skills/aiur-build/references/planning-contract.md) for handoff. Compound Engineering supplied the brainstorm, plan and review structure. [Superpowers](https://github.com/obra/superpowers/blob/522986dabe61efd8bee711a6ffe30df679cf6195/skills/dispatching-parallel-agents/SKILL.md) informed independent source ownership.

Six parallel research assignments handled 13 components each. Each ticket has a specific example and an anchored unit within a shared component study. This batches the per-ticket investigations so neighboring operations use the same terminology and evidence. The secondary Anthropic deep-research skill was unavailable. Direct inspection of [pinned repositories](../studies/shell/pins.json), the [historical audit](../audit/README.md), local experiments and separate cross-contract review supplied the evidence. Links prove location. The proposed interfaces and acceptance checks remain hypotheses.
