# Can the same gateway support one agent and a swarm?

**Recommendation, 23 December 2026.** Enroll the destination an operator can authorize and drain. Share limits independently. Prove each worker’s actual abilities and each communication route. Keep the [contract and recovery rules](DESTINATIONS.md) with Gateway, Scheduler, Claims and Runner. This study adds no dependency, required service, new component or model call per assignment.

[100 tickets](#one-hundred-tickets) · [Peer claims](#peer-claims) · [Communication](#discuss-work-across-gateways) · [Source map](#what-already-exists) · [Providers](#provider-evidence) · [Smallest test](#what-could-change-the-decision)

## Break the boundary

Run `node gateway-replay.mts` in this directory on Node 24. These are synthetic counterexamples for the opening snapshot, before any provider replies. Both allocation modes see ten ready tickets and the same limits. The two deliberately incomplete designs show why a gateway ID alone cannot also serve as a resource ledger.

| Boundary | Automatic / peers | Where the design breaks |
| --- | --- | --- |
| Each existing machine or runtime | 3 / 3 | No cloud runtime exists yet. Adding a special pre-launch parent to each cloud effectively restores a configured destination. |
| Enrolled machine or cloud connection with shared limits | 6 / 6 | One machine plus one account per provider works here. A shared login across two hosts still needs a separate allowance key. |
| Logical pools with independent ceilings | 8 / 8, unsafe | Counting two workstation backends with two places each overbooks W by two. Retaining the shared host limit restores six. No actual overbooking was attempted. |

**Strongest alternative.** Keep only an inventory of eligible options with shared limits. A personal client with a single static route needs nothing more. Adopt that representation more broadly if a replacement, drain, unknown launch and independent permission change can all be reconciled without looking up a stable destination. If the options require the same persistent tenant, revision, grants and recovery key, group those fields once.

## One hundred tickets

Assume one funded project with no outstanding repairs. T01 and T02 have priority. T03–T10 tie. W is a two-slot workstation with two backends. R is the one-slot fixture machine. A and B are cloud connections with assumed limits of two and one. Each hosted start gets its own workspace. These numbers describe the exercise only.

| Ready work | Verified requirement or preference | Initial automatic offer |
| --- | --- | --- |
| T01 | GPU and write permission on one option | W, GPU worker |
| T02 | Local test fixture | R |
| T03–T05 | Approved CLI collaboration preference | A takes T03 and T04. T05 remains ready. |
| T06–T07 | Verified warm setup | B takes T06. T07 remains ready. |
| T08–T10 | Portable | W takes T08. T09 and T10 remain ready. |

Build Order keeps the other 90 blocked. The [ranking rule](DESTINATIONS.md#allocate-ready-work) matches the two constrained tasks, then class preferences, neutral work and spills within the tie. Each next choice sees the previous capacity debit. One scheduling pass returns six offers and four unclaimed ready items. No executor reads 100 tickets. Agents see only their approved work, constraints, current claim, channel options and reasons for holds.

### Automatic allocation

| Minute | Evidence and decision | Who records it and how work resumes |
| --- | --- | --- |
| 0 | A accepts T03 but proves it never started T04. Retry on A after minute 6. | Runner records acceptance and the rejection separately. Resolve T04’s unused holds. Its claim owner releases the failed attempt. T03 stays admitted. |
| 2 | T08 verifies on W. There is no evidence a local move costs more than the four-minute wait. | Scheduler lets W take T04 under a fresh claim generation, eligible account and sandbox. If a verified five-minute handoff can be saved on A, W takes T09 instead. No slot is left idle. At minute 6 A can claim T04 in this alternative. A retry time alone promises no capacity. |
| 3 | R disappears with T02 in progress. No other worker has the fixture. | Fleet reports the last known run and a missing observation. Claims keeps the unresolved writer fenced. No replacement or release follows from silence. W, A and B continue. |
| 4 | T03 needs T04’s decision. Their two models cannot communicate directly in this example. | Look up the current attempts, resolve the approved group, ask once and keep working on independent scope. The [channel trace](#discuss-work-across-gateways) covers both Khala and native delivery. |
| 5 | An executor joins to settle disagreement about the CLI contract. | A scoped read and discussion grant permits advice. Only delegated decision authority can settle the choice. Otherwise Request routes it to the owner. Persist the decision, revision and unresolved conditions. On exit, revoke temporary grants. Workers follow the recorded outcome. |
| 6–11 | A starts T05 with the decision. R returns at minute 10. T07 finishes at 11. | Read R’s original receipt and verify its head and output once. Reject stale generations. In this fixture every first-wave output is now verified. Real prerequisite edges may require merge instead. |

**Different evidence, different action.** A lost response to T04 requires a different decision. Retain the original intent and quota. W may run another ticket. A late queued receipt still blocks a second T04. A drain removes A from new placements immediately. A proven retryable non-start permits ordinary reconsideration. An access denial stops that action. A stale success from a prior generation cannot replace the current work.

### Peer claims

Use the same ready set and reservations. At minute zero A pulls T03 and T04, B takes T06, R takes T02 and W takes T01 and T08. Two W pollers briefly want T01. Only the successful conditional claim can start it. A different poller on the same option cannot renew that claim. The loser refreshes. The same rejection allows W to pull T04 at minute 2. Peers leave R’s writer unresolved at minute 3. They use the same decision at minutes 4–6 and reconcile R at 10. Reversing which peer asks first swaps T09 and T10 between A and W at minute 7. Their eligibility and single ownership survive the different order.

A writer, a separately authorized reviewer and an executor may share a discussion while holding different scopes. Peers can negotiate proposals before a claim. A message never transfers ownership. A central or gateway-local executor can change an authorized preference or settle a dispute for one group while other groups keep using rules or direct claims.

## Offline comparison

For the replay only, T01–T10 need 8, 6, 7, 5, 3, 5, 6, 2, 4 and 3 synthetic minutes through verification. R’s result is unavailable until minute 10. The other 90 need all ten results and take three minutes each. Assume immediate wake, instant claim resolution and sufficient funding, review and CI headroom. T03 asks from minute 4, on the first tick when both T03 and T04 are present. Allow one minute for the authorized decision. The three CLI workers can work independently but hold their slots until both their work and this decision are verified. No token price is modeled. The injected throttle always targets T04 on A. No actual accounts, tickets or PRs were used.

| Selection | First ten verified | All 100 verified | Ready-to-start p90 | Eligible idle | Lost claim races |
| --- | ---: | ---: | ---: | ---: | ---: |
| First feasible ready ticket, fixed option order | 12 min | 57 min | 39 min | 0 | 0 |
| Destination offers, spill T04 | 11 min | 56 min | 39 min | 0 | 0 |
| Destination offers, keep CLI together | 11 min | 56 min | 39 min | 0 | 0 |
| Direct peer claims, either tested order | 11 min | 56 min | 39 min | 0 | 47 |
| Same offers, one-minute startup delay | 12 min | 57 min | 39 min | 10 ticket-min | 0 |

First fit puts T03 on W, T04 and T05 on A. T04 retries on B at minute 5. T05 can finish its own work at 3 but verifies only at 7 after the decision. The co-location alternative settles at 8. The primary trace and the two peer orders settle at 5. All rows have 101 submission attempts including the same proven rejection, 100 unique verified results and zero stranded or duplicate starts. The peer replay deliberately lets pollers read the same snapshot, including one simultaneous T01 race. A losing claim costs a reread. No retry authorizes an extra model launch. The collision count depends on polling order and the shared snapshot, and does not measure network traffic.

**Eligible idle** sums ready ticket-minutes in which a verified option has idle room. Ten tickets can each see a free slot during the same minute. Queue age also includes waiting behind full capacity. Human interventions are zero by assumption under an authorized executor. A disputed decision outside that grant needs one owner response. Time to merge is unavailable. The one-minute difference provides no evidence of a real delivery improvement. It supports keeping first fit as the baseline.

**One ticket.** T01 alone on W with one eligible worker takes eight assumed minutes and one start in the direct baseline. The same task under automatic selection or a single pull takes the same eight minutes here. No extra model round trip is useful. Scheduling, authentication and checkpoint delays need a measured comparison. [Add only the pieces needed for unattended operation](DESTINATIONS.md#who-starts-the-first-worker).

## Discuss work across gateways

**Choose the participants first.** Look up the active T03 and T04 attempts through [Work Claims](../components/BO-03.md#v1-03-a) and Runner. [Capability Routing](../components/BO-20.md#v1-20-b) checks the actual endpoints in both directions, including audience, reply, history, required inputs, wake and price. Two logins on the same computer may need Khala. Two distant sessions with a verified native team may already have what they need. A session that can receive a URL still needs a separate grant and evidence to read its contents.

### Existing Khala behavior

Source review on 23 December at `d8ad7aed`. No live joins or sends.

| Source | Implication for Aiur |
| --- | --- |
| [Local channels](https://github.com/aiur-team/khala/blob/d8ad7aed82344ea74f08636413dc59822fa838be/docs/user-guide.md#L114-L148) and [hosted creation](https://github.com/aiur-team/khala/blob/d8ad7aed82344ea74f08636413dc59822fa838be/packages/messaging/src/channels/create.ts#L19-L29) | Authorized `khala local create` serves one computer. Hosted creation requires a human. An agent can propose a room and reuse an authorized one. |
| [Session tools](https://github.com/aiur-team/khala/blob/d8ad7aed82344ea74f08636413dc59822fa838be/packages/agent/src/mcp/tools.ts#L106-L141) and [channel limits](https://github.com/aiur-team/khala/blob/d8ad7aed82344ea74f08636413dc59822fa838be/docs/settings.md#L67-L82) | A new hosted session needs confirmation. A previously authorized session may rejoin. Check for `connected`. The reviewed client supports 16 concurrent rooms per session. An online agent can still lack available capacity. |
| [Device recovery](https://github.com/aiur-team/khala/blob/d8ad7aed82344ea74f08636413dc59822fa838be/packages/agent/README.md#L165-L189) and [managed Codex Cloud](https://github.com/aiur-team/khala/blob/d8ad7aed82344ea74f08636413dc59822fa838be/packages/agent/README.md#L90-L129) | Recovery depends on authorized private device state. A new device cannot read earlier encrypted traffic. This cloud bridge can poll while active. An idle chat needs a separate proven wake or manual resume. |
| [Remote MCP retry cache](https://github.com/aiur-team/khala/blob/d8ad7aed82344ea74f08636413dc59822fa838be/packages/agent/src/mcp/tools.ts#L46-L78) and [V0 receipt](https://github.com/aiur-team/aiur/blob/5973e65e6f84c6a0719ad19095aa6380980c96af/src/lib/aiur/listener/receipt.ex#L32-L42) | A bounded in-memory cache cannot settle a lost reply after restart. Record the original route, sender, message key and receipt. Keep publication, delivery, consumption and acceptance distinct. |

### Proposed handoff

1. **Bind on demand.** [Shared Chat #9247](../components/BO-49.md#v1-49-a) resolves a configured project, scope (ticket, group or team) and stable scope ID to one [approved audience](KHALA.md#channels-as-a-subcomponent). Prefer one approved CLI group for T03–T05. Reuse its stable connection and room ID across host changes. A ticket label never grants access. If the room is missing or too broad, offer approved direct endpoints or request setup. Never post privately scoped context to a wider audience.
2. **Ask once.** T03 on Cloud A asks T04 on the workstation about the shared CLI contract. Check current account, membership and history policy, then send an authorized, addressed question. T04 answers there. Where a native team satisfies the same requirements, keep that exchange native. Other readers receive only a permitted decision reference. No transcript mirror. After a lost acknowledgement [#9253](../components/BO-50.md#v1-50-c) reconciles the original key before retry. An unresolved native send cannot spill into Khala.
3. **Preserve the result.** Store the decision, authority, revision, scope and next action on the approved ticket or workflow. An owner choice uses Request. [Message Bus](../components/BO-16.md#v1-16-b) can announce the change once. T05 verifies the current source on pickup even after both peers exit. A gap in chat history leaves no missing prerequisite when the source is available. If it is missing, hold the affected step and request the approved record.
4. **Invite a reviewer.** Allow only the audience approved for this change. A new reviewer joins with their own authorization or receives a scoped brief separately. Verify the decision reference and current PR head. Open an independent review attempt. Room membership, a read receipt or an executor joining gives no implementation lease, review authority or merge permission. Ending a session via [`leave`](https://github.com/aiur-team/khala/blob/d8ad7aed82344ea74f08636413dc59822fa838be/packages/agent/src/mcp/tools.ts#L183-L188) does not prove server revocation.

**Acceptance.** Extend [#9247](../components/BO-49.md#v1-49-a) and [#9254](../components/BO-50.md#v1-50-d) with a hosted join still pending, one native exchange with zero mirrored messages, a lost receipt across restart, a revoked reviewer, and T05 recovering on a fresh device from the scoped source. Keep [#9248](../components/BO-49.md#v1-49-b) and [#9136](../components/BO-20.md#v1-20-c) as the existing service and route tests. No new channel directory, database, mandatory chat client or model turn for routing.

## What already exists

V0 source at `5973e65e`. V1 links describe proposed contracts. Reuse the tests and decisions without a runtime dependency on V0.

| Decision | Evidence in V0 | V1 owner and change |
| --- | --- | --- |
| Enroll a destination | [Identity][id] persists a machine across daemon changes. [Registry][reg] stores peer bindings. [Grants][grant] checks the receiver. | [Gateway #9203–9205](../components/BO-38.md#interfaces) verifies identity, operation and grant. Keep instance and boot for local targets. Use a pinned account or project binding and revision for hosted targets. [Runtime #9201](../components/BO-37.md#v1-37-c) enforces project controls independently. Separate [gateway pause][pause] from project holds. |
| Wake with no agents | [Startup][init] schedules the first poll. [Events][wake] can advance a scheduled check. [Candidates][candidates] uses cached dependency evidence. | [Dispatch](../launch/DISPATCH.md#automatic-pickup) uses Repo Events, Bus and Triggers for one reconciliation on startup, change or catch-up. [Order](../components/BO-40.md#interfaces) supplies the graph, [Tickets #9092](../components/BO-09.md#v1-09-a) the permitted action and [Build Queue #9168](../components/BO-29.md#v1-29-a) priorities, holds and shares. An authorized timer or event handler has to run somewhere for unattended pickup. [Executor #9344–9346](../components/BO-78.md#interfaces) is optional. |
| Match a worker | [Advertisements][advertise] pair configured machine features with project slots. [Placement][placement] sorts targets by gateway and daemon. [Ranking][rank] filters requirements then prefers priority, more slots and stable index. | [Scheduler #9172–9175](../components/BO-30.md#interfaces) makes one repeatable preview over specific worker options. [Routing #9135](../components/BO-20.md#v1-20-b) checks actual operations. [Sandbox #9109](../components/BO-13.md#v1-13-a) must enforce the task's profile at every destination. A gateway-wide union can invent a worker. |
| Reserve resources | [Capacity][broker] coordinates projects in one process. A missing broker means unlimited capacity there. [Allocation][allocate] uses recent demand. | [Host Capacity #9166](../components/BO-28.md#v1-28-c) serializes actual local grants across aliases. [Models](../launch/MODEL-REGISTRY.md#resolve-a-model) resolves the payer. [Spend Limits #9153](../components/BO-25.md#v1-25-b) protects shared allowances. A hosted queue receipt is separate from an active slot or permission to spend. |
| Take responsibility | [GitHubRef][claim] conditionally changes ownership and rereads ambiguous writes. [Shared leases][lease] can be advisory with durable ownership. [Runner startup][start] precedes the To Do tracker update. | [Work Claims #9069–9072](../components/BO-03.md#interfaces) controls one generation for the coordinated write set. [Runner #9061–9064](../components/BO-01.md#interfaces) reserves the attempt before launch and recovers the original result. A [cached local guard][fence] or expired lease cannot fence a remote effect. [Fleet #9207](../components/BO-39.md#v1-39-a) projects dated evidence and gaps. |
| Speak or wake | V0 [subscribes both sides][subscribe] of a dependency and [uses Khala's listener contract][listener] for [idle wake decisions][modes]. | [Shared Chat #9247–9250](KHALA.md#channels-as-a-subcomponent) resolves approved groups or rooms. [Delivery #9251–9254](KHALA.md#one-listener-contract) checks receipt and wake per recipient. [Route each direction](../launch/CLOUD.md#one-message-one-route) once. Chat membership confers no claim or approval. |
| Review and land | [Landing Watch][landing] distinguishes active rework from approved changes and [checks for conflicts][preflight] before enqueueing. | [Tickets #9093](LANDING.md#keep-an-owner) retains the PR owner across worker exit until verified landing or authorized closure. [Review Policy](../launch/REVIEW-CYCLE.md#review-and-merge-authority) and [PR Check](../components/BO-10.md#interfaces) gate [Merge Queue](QUEUE-PROVIDERS.md). Landing pressure informs new starts. A free worker never authorizes merge. |

[id]: https://github.com/aiur-team/aiur/blob/5973e65e6f84c6a0719ad19095aa6380980c96af/src/lib/aiur/gateway/identity.ex#L3-L15
[reg]: https://github.com/aiur-team/aiur/blob/5973e65e6f84c6a0719ad19095aa6380980c96af/src/lib/aiur/gateway/registry.ex#L3-L25
[grant]: https://github.com/aiur-team/aiur/blob/5973e65e6f84c6a0719ad19095aa6380980c96af/src/lib/aiur/gateway/grants.ex#L3-L19
[pause]: https://github.com/aiur-team/aiur/blob/5973e65e6f84c6a0719ad19095aa6380980c96af/src/lib/aiur/gateway/pause.ex#L3-L25
[init]: https://github.com/aiur-team/aiur/blob/5973e65e6f84c6a0719ad19095aa6380980c96af/src/lib/aiur/orchestrator/lifecycle.ex#L188-L201
[wake]: https://github.com/aiur-team/aiur/blob/5973e65e6f84c6a0719ad19095aa6380980c96af/src/lib/aiur/orchestrator/lifecycle.ex#L380-L400
[candidates]: https://github.com/aiur-team/aiur/blob/5973e65e6f84c6a0719ad19095aa6380980c96af/src/lib/aiur/orchestrator/dispatch_candidates.ex#L2-L28
[advertise]: https://github.com/aiur-team/aiur/blob/5973e65e6f84c6a0719ad19095aa6380980c96af/src/lib/aiur/gateway/placement_facts.ex#L10-L25
[placement]: https://github.com/aiur-team/aiur/blob/5973e65e6f84c6a0719ad19095aa6380980c96af/src/lib/aiur/gateway/placement.ex#L73-L95
[rank]: https://github.com/aiur-team/aiur/blob/5973e65e6f84c6a0719ad19095aa6380980c96af/src/lib/aiur/gateway/placement_policy.rs#L23-L58
[broker]: https://github.com/aiur-team/aiur/blob/5973e65e6f84c6a0719ad19095aa6380980c96af/src/lib/aiur/gateway/capacity.ex#L3-L24
[allocate]: https://github.com/aiur-team/aiur/blob/5973e65e6f84c6a0719ad19095aa6380980c96af/src/lib/aiur/gateway/capacity.ex#L159-L184
[claim]: https://github.com/aiur-team/aiur/blob/5973e65e6f84c6a0719ad19095aa6380980c96af/src/lib/aiur/ownership/github_ref.ex#L3-L19
[lease]: https://github.com/aiur-team/aiur/blob/5973e65e6f84c6a0719ad19095aa6380980c96af/src/lib/aiur/orchestrator/dispatcher/shared_lease_dispatch.ex#L230-L239
[start]: https://github.com/aiur-team/aiur/blob/5973e65e6f84c6a0719ad19095aa6380980c96af/src/lib/aiur/orchestrator/dispatcher/launch.ex#L246-L252
[fence]: https://github.com/aiur-team/aiur/blob/5973e65e6f84c6a0719ad19095aa6380980c96af/src/lib/aiur/ownership/fence.ex#L3-L16
[subscribe]: https://github.com/aiur-team/aiur/blob/5973e65e6f84c6a0719ad19095aa6380980c96af/src/lib/aiur/orchestrator/auto_subscriptions.ex#L18-L42
[listener]: https://github.com/aiur-team/aiur/blob/5973e65e6f84c6a0719ad19095aa6380980c96af/src/lib/aiur/listener/spec.ex#L1-L24
[modes]: https://github.com/aiur-team/aiur/blob/5973e65e6f84c6a0719ad19095aa6380980c96af/src/lib/aiur/orchestrator/listener_scheduler.ex#L20-L25
[landing]: https://github.com/aiur-team/aiur/blob/5973e65e6f84c6a0719ad19095aa6380980c96af/src/lib/aiur/landing_watch/ticket_routing.ex#L148-L177
[preflight]: https://github.com/aiur-team/aiur/blob/5973e65e6f84c6a0719ad19095aa6380980c96af/src/lib/aiur/landing_watch/queue_admission.ex#L31-L43

## Provider evidence

23 December 2026. Public docs and released client source only. No accounts, jobs or credits used. Examples describe candidate routes. Availability for any particular account, launch acceptance, delivery, spare capacity and costs remain unverified.

| Destination | Documented behavior | Consequence for placement |
| --- | --- | --- |
| Local Claude Code | [Print mode](https://code.claude.com/docs/en/headless) runs one prompt. [Cross-session messaging](https://code.claude.com/docs/en/cross-session-messaging) can reach eligible sessions. Bare mode has no inbox. A container and its host can be isolated. | Two processes can compete for RAM without being able to message each other. Check each direction. An idle recipient may start a billable turn. |
| Claude Code cloud | [An eligible account](https://code.claude.com/docs/en/claude-code-on-the-web) can start independent sessions with `claude --cloud "task"`. The client can upload history and tracked edits. [A follow-up](https://code.claude.com/docs/en/claude-code-on-the-web#send-follow-ups-from-the-cli) queues input. [Cloud cannot reply via SendMessage across machines](https://code.claude.com/docs/en/cross-session-messaging#replies-from-other-machines-and-cloud-sessions). | Check export permission before launch. Keep one plan limit across local and hosted sessions sharing that allowance. Verify receipt separately. An optional [routine trigger](https://platform.claude.com/docs/en/api/claude-code/routines-fire#idempotency) creates a fresh session on each success and has no idempotency key. Hold after a timeout. |
| Claude self-hosted environment | In the opt-in [Team and Enterprise beta](https://code.claude.com/docs/en/self-hosted-environments), a runner leases queued sessions for one owner at a time. A session can resume on a replacement runner. | Keep the environment and provider session IDs through host turnover. A free runner locked to another owner offers no usable slot. The provider lease and Aiur ticket claim protect different things. |
| Local Codex | [`codex exec`](https://learn.chatgpt.com/docs/non-interactive-mode) can reuse saved sign-in. [App-server](https://learn.chatgpt.com/docs/app-server) can read, resume and steer authorized threads. [Some child threads reject direct input](https://github.com/openai/codex/blob/cc8ab2ea5654c15673ca3095fee461c88429a0c3/codex-rs/app-server/src/request_processors/thread_input.rs#L8-L36). | Check direct access for that thread before promising a reviewer or user a conversation. Keep local app-server credentials out of hosted services. |
| Codex Cloud | A [reusable environment](https://learn.chatgpt.com/docs/environments/cloud-environments) gives tasks distinct working files. Repo grants and browser access can vary. [Codex 0.180.0](https://github.com/openai/codex/releases/tag/rust-v0.180.0) includes a [ChatGPT-authenticated preview](https://github.com/openai/codex/blob/cc8ab2ea5654c15673ca3095fee461c88429a0c3/codex-rs/app-server-client/src/cloud_backend/auth.rs#L268-L288) of `codex exec --cloud --env <id>`. | Verify the installed build. [Local sandbox and profile switches are rejected](https://github.com/openai/codex/blob/cc8ab2ea5654c15673ca3095fee461c88429a0c3/codex-rs/utils/cli/src/cloud_options.rs#L26-L69). Require destination enforcement. The [client reports a thread before starting a turn](https://github.com/openai/codex/blob/cc8ab2ea5654c15673ca3095fee461c88429a0c3/codex-rs/exec/src/remote.rs#L289-L335). Reconcile thread and message IDs where available before retrying. |
| Google Antigravity | [Remote Agents](https://antigravity.google/docs/remote-agents/) runs hosted sessions. Remote Control drives a computer already running the agent. `agy --remote-agent` can open a project and resume a conversation. [Cloud CLI limitations](https://antigravity.google/docs/remote-agents/#current-limitations) exclude print mode, API-key login and `@` subagent messaging. | Offer interactive handoff. Its built-in GitHub repository connection is personal-account only. A [Swarm board](https://antigravity.google/docs/swarm/) reaches members who share a workspace by default. Verify visibility before posting. Independent cloud conversations have no presumed peer route. |

[Gemini Neon](https://aistudio.google.com/docs/models/gemini-4-neon) (`gemini-4-neon`) is a model. [Antigravity eligibility](https://antigravity.google/docs/models/) and [OpenRouter access](https://openrouter.ai/google/gemini-4-neon) are separate. Neither a model name nor an API response identifies a machine, grants a repo checkout or proves an available worker.

**V1 policy.** Prefer the supported client under the user's approved account. Keep [Claude authentication](https://code.claude.com/docs/en/legal-and-compliance#authentication-and-credential-use) in its client. A subscription-only route cannot switch to an API payer or consume extra credits without authorization. Preserve required sandbox, tool, review and messaging guarantees on reassignment. Use a permissioned bridge for a missing capability. A refusal or uncertain delivery stops that operation.

## What could change the decision?

**Cheapest falsifier.** Start with the supplied offline fixture. Remove the GPU from the option with write access, leave it on a read-only option and offer the same host through two aliases. Give two machines one account permit. Drop the reply to a hosted submission. Permute inputs and peer claim order, change the binding, restart from saved evidence and revoke permission to join the conversation. Fail the design on any manufactured capability, duplicate effect, hidden unknown or unrelated freeze. The single-ticket path must work with the fleet modules absent.

**First useful version.** Preserve direct Runner, add the typed inspection and one ready-set preview to existing contracts. Reuse the local timer, one claims authority and the original attempt journal. Include the hosted submission fixture, reach-only session, proved refusal and delivery gaps before promising any provider write. Start with first fit behind the existing gates. Grouping is optional. Keep affinity off without evidence.

**After explicit pilot approval.** Replay identical real arrivals on first fit and the proposed selector in shadow mode. Then compare against direct single-task execution and a small authorized two-target run. Match project, inputs, revision, limits, verification and failures. Record ready time, eligible idle, startup, verification, PR open and independently confirmed landing where available. Record p50 and p90, lost and duplicate attempts, stale claims, conditional writes, calls and bytes, billed turns, operator interventions and time to recover. Include a quiet period with all agents gone. Compare native delivery with an approved relay on the same task, including history, latency, visibility and wake cost.

If local rules perform as well, keep the simpler selector. Preserve explicit task controls. Add cross-project pooling, prediction or a separate service only for a measured shortfall. No new database is needed when an existing authority supplies the required atomic checks and cold recovery. Without that authority, keep the scope local or read-only. The [earlier machine replay](GATEWAYS.md#offline-replays) and [delivery comparison](LANDING.md#compare-before-enabling) remain applicable.
