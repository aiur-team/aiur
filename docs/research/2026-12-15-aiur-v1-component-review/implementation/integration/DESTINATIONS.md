# What counts as a gateway?

**V1 decision, 23 December 2026.** A gateway is a named, trusted destination where Aiur can request a run or reach an existing worker. Enroll it once. Check the particular worker before assigning a task. A gateway can offer inspection alone and report no known capacity.

Start with **one per workstation and one per independently managed cloud connection**. Keep the same destinations for automatic dispatch, peer claims and an optional executor. The [100-ticket replay and source map](GATEWAY-STUDY.md) compare alternatives. These are proposed contracts, with implementation still on hold.

## Identity

| What survives | Key | Example |
| --- | --- | --- |
| Enrolled destination | Stable project-visible ID tied to an authenticated receiver or service tenant and project boundary | Ten local agents share one workstation. Ten new cloud environments can come from one connection. |
| Specific way to do the work | Option ID within a destination revision | A local executable, a cloud launch profile or an existing authorized session |
| Limits that compete | References to each enforcing owner and budget | Two local tools use the same RAM. A second machine can use the same provider allowance. |
| One execution | Attempt key, current grant generation and receipt | A hosted job can be queued before a worker or checkout exists. |
| Who can talk | Verified endpoints, audience, direction and capabilities | A native team can cross machines. Two runs under one login may have no common inbox. |

**Create or split.** Enrollment verifies control and pins an opaque ID to the trust scope. A display name, IP address, token, login alias or chat handle is insufficient. Split when operators must authorize, revoke, drain or recover two destinations independently. Two cloud accounts with independent administration usually split. Two model logins behind a single receiver can remain options with separate quota references. Equal names or overlapping budgets never justify merging identities. Alias routes to the same verified receiver and scope can share one entry.

**Keep or replace.** A reboot changes the local boot evidence. Rotating a credential for the same verified principal refreshes authorization. Neither creates more capacity. Increment the binding revision on a material route or policy change and reject stale admissions. A replacement machine or different tenant needs new enrollment. Retain the prior target solely for authorized recovery. Never send an old intent to its replacement.

**Counterexample.** A service accepts a job and returns a durable request ID before provisioning a machine. One gateway per runtime cannot place that first job. A self-hosted runner may also serve a cloud environment while competing with an unrelated local worker. A single gateway ID cannot tell us which resources are shared. A pool is a useful filtered view. It cannot grant a second copy of a slot.

## Minimal interface

Keep [inspectGateway](../components/BO-38.md#interfaces), [place](../components/BO-30.md#interfaces), [claim](../components/BO-03.md#interfaces) and [Runner](../components/BO-01.md#interfaces). No new registry or lifecycle service. Example projections omit credentials, payloads and fields irrelevant to this operation.

```text
inspectGateway({gateway, project, select?, need?}, auth)
  → binding, revision, drain, options[]
binding
  local  → host, instance, boot
  hosted → service, tenantRef, projectRef, connectionRevision
option
  → optionId, permitted operations with versions, evidence[], limits[], admission
  → sampleId, observedMs, validUntilMs, freeSlots or unknown, fit
  → session reference only for an existing worker
place({revision, atMs, tasks, offers, weights, slotMs}) → choice or hold, exclusions
claim({repoId, workKey, scopes, holder, op, expectedGeneration, ttlMs, action})
  → generation and expiry, lost or conflict
reserveAttempt({key, intentDigest, coordinated?}) → attempt or conflict
run(bound input) → proven non-start (retryable or denied), queued, started or uncertain
recoverAttempt(key, after) → disposition and events, result when available or uncertain
```

| Sample | W, local workstation | A, hosted project |
| --- | --- | --- |
| Binding | Host W, instance 3, boot 8, revision 12 | Provider P, tenant X, project Y, revision 4 |
| Option 1 | Claude can edit and render using the verified GPU | Launch a restricted job. Inspect by durable key. No terminal control. |
| Option 2 | Codex can edit and test, no GPU evidence | Existing review session, diff read only. No start operation. |
| Limits | Both consume W’s two slots. Only an actual render takes its GPU. | Physical inventory and free slots unknown. A local policy permits one outstanding submit or job across aliases. |
| Live state | One occupied slot and a busy GPU allow a test, hold a render | An unanswered submission consumes the permit until reconciled. Zero proven running sessions. |

**Facts have owners.** Project and gateway configuration bound the eligible repos, actions, payer, isolation, destinations, spend, admission and optional preferences. A local binding includes host and boot. A hosted binding identifies the service and scoped connection without inventing a machine. The receiver or authorized adapter reports versioned capabilities, active reservations and health. An idle session can be reachable without offering permission to launch. A worker may advertise its own tools, session and availability or withdraw them. It cannot attest its own privileges, increase a quota or validate another worker. Record issuer, scope, observation time, validity and revision. Treat a configured estimate, advertisement, observation and enforcing grant as different evidence. Recheck at use.

**One option must fit.** Match every hard requirement on the same worker and authorized supporting services. A GPU-only worker plus a different repository writer cannot satisfy a single GPU write. Explicitly split the work with separate scopes if the task permits. Carry the exact work revision, allowed code export, sandbox profile, tools, data destination, account, limits and required conversation features through every move. A provider rejecting a sandbox switch needs equivalent proven enforcement. Missing or expired required evidence excludes that option. An observed session permits only its verified operations. Verify receipt, checkout and actual tool access before admitting task content or protected effects. Where submission itself uploads data, verify export and isolation **before** submission.

**When only the provider knows capacity.** Keep `freeSlots: null`. A provider with enforceable admission may accept a single bounded submission under a separate standing grant. Default to observation without that grant. Start with one unresolved or active job per approved admission scope, including queued and unanswered jobs. This is an operator ceiling, never an inferred provider limit. A higher ceiling requires configuration, complete shared accounting and evidence for each required constraint. Submitting is real work, never a free probe. Without independent lookup, fencing or required cost protection, offer a supervised handoff only.

## Who starts the first worker?

| Setup | What to add |
| --- | --- |
| One person, one task | Use the signed-in client directly. For saved progress, use Runner with a prompt, approved workspace, route, limits and local result storage. No Gateway install, fleet registration, timer, shared store, chat, executor or background process required for a direct call. |
| Unattended on one machine | Select the repo, readiness signal, automatic pickup, allowed operations, payer and limits. Schedule a project process or trusted timer. Even on one machine, coordinated ticket pickup needs independently readable conditional claims and recovery evidence. With only a local file, stay in direct or preview mode. |
| Several machines or hosted connections | Enroll each destination, grants, budgets and capabilities. Share conditional claims and launch evidence independently of the worker. Add only the adapters and communication routes the work needs. |
| Peer claims or executor help | Permit scoped pull, assignment or coordination roles. Change the selector or add a human decision. Reuse the same enrollment, claims, task limits and restart path. |

[Project Runtime](../components/BO-37.md#interfaces) or an authorized external invocation runs the [pickup loop](../launch/DISPATCH.md#automatic-pickup). Reconcile on startup, event and catch-up. Existing software can start the first paid worker with zero model calls for placement. A cloud provider needs no resident Aiur process. If every permitted timer and endpoint is down, display the last observation and wait for a restart. An inspect-only connection cannot bootstrap a worker. Autonomous pickup requires at least one live launcher.

## Allocate ready work

1. **Prepare.** Build Order supplies dependencies. Tickets determines the permitted action from trusted readiness and holds. Build Queue supplies the current priorities, project shares and pauses. Use [landing pressure](LANDING.md#dispatch-and-publish) to offer recovery, unblockers and actionable PRs first. An available slot cannot override intake, CI, conflict or review policy.
2. **Compare.** Freeze the clock, policy revisions, graph, claims, available grants, service history and offers. Filter hard requirements. Respect urgency, wait protection, [weighted service](IMPACT.md#several-slots-open-at-once) and optional impact before convenience. Among equally ranked work, prefer a verified class match, then neutral work, then a spill from a still-useful preference. Never defer an otherwise idle slot solely for affinity. Break ticket ties by canonical work key. For a task follow configured target priority, verified class preference, remaining comparable headroom, optional measured locality, then stable destination, instance or binding and option IDs. Omit an incomparable tie-break for the whole tie. Apply cost preferences only within authorized routes. Re-rank after each provisional debit. Record excluded reasons and the input revision.
3. **Offer.** Group the choices by destination and related scope if useful. A list of twenty with room for two carries hints, no exclusive lease on eighteen. The local selector pulls from the same current ready set and rechecks before each start. Peers may propose a different eligible task within the allowed tier. Their order can vary. An executor can resolve ambiguity once for a group. No executor may grant itself access or replace policy.
4. **Claim.** Authenticate a unique claimant and dispatch key before creating a session. Compare and acquire the current writer generation for the exact conflicting scopes. An option can host many claimants. Only the winner can renew or commit. Bind the resulting attempt and session to that holder. A losing claim gets no worker. Recheck the snapshot, role, listeners, funding and every applicable limit under the dispatch key. Serialize each shared debit with its owner, in stable order. Hold all required grants before submission. Release known unused holds on failure. Never interpret partial success as a transaction across services. An independent reviewer uses a read and review scope, with no competing implementation claim.
5. **Start.** Save the bound intent before the first effect. Bind attempt, grant, project and destination revisions, specific option and input digest. Correlate the provider request and later session. A queued job is pending. A confirmed start makes the attempt active. Verify role delivery, workspace revision and controls before work. Preserve the [durable record](COORDINATION.md#minimal-shared-evidence) after ephemeral environments disappear. Only approved evidence and opaque references belong there.
6. **Finish.** Check the work against the requested revision. Release execution capacity when proven free. Tickets preserves the PR owner after the process ends. [PR Check](../components/BO-10.md#interfaces), Review Policy and [Merge Queue](QUEUE-PROVIDERS.md) independently authorize and confirm landing. A successful run alone cannot close the PR or unlock a dependency requiring merge.

## Recovery

| Evidence | Next action |
| --- | --- |
| A retryable throttle proves no launch | Save the reason and provider retry time. Match the attempt key, grant generation and intent, then release only this unused attempt. An old refusal cannot release a replacement’s permit. Reconsider other eligible options immediately within the same authority. Disallow a payer or isolation change without its own grant. |
| A policy or permission denial, even with proof of no start | Release only proven unused holds. Stop the denied action. Never switch account, gateway or helper to escape it. Require an authorized change and a fresh decision. An unclassified rejection cannot authorize a retry. |
| A provider accepts and queues | Retain the permit and receipt. Poll or follow the original request. No second submission. Confirm cancellation or terminal outcome before reuse. |
| A reply disappears or a gateway goes offline | Reconcile by original operation key and digest, including account, request, session and turn when available. No handle, empty lookup, timeout, expired lease or cancel request proves absence. Keep unknown work and affected limits held. Continue independent work. |
| A late result arrives | Inspect original authority, generation, inputs and verification. Attach matching evidence once. Quarantine mismatches and superseded results as history only. Never let an old writer publish under a new generation. |
| Drain or revoke | Stop new grants on the authoritative revision. Release unclaimed preferences immediately. Reconcile pending effects at their original targets. Finish or request a separately permitted stop for admitted work. Show outstanding acknowledgements. Revocation never restores access for recovery. |
| Only eligible option disappears | Preserve the reason, owner, last evidence and next wake condition. Reconsider on return, new verified capability or an authorized scope change. No automatic migration of an unresolved run. |

**Who can retry?** Only a current grant holder through the ordinary admission path, after a retryable, confirmed non-start or a reconciled terminal attempt, with any required new generation. A denial always takes precedence. A conditional, idempotent provider lookup or receipt must be independently accessible. A local Runner log can explain what was requested. It cannot establish that an external request failed. With no proof, hold for an operator to establish safe termination or isolation. Never treat an override as proof.

**Operator example.** “Why hasn’t T02 restarted?” — “The fixture is only on Rig. Its last worker stopped reporting after acceptance. The original run is unresolved. Waiting for Rig to reconnect or for a verified stop and an eligible replacement. Other work continues.”

## Read the actual artifact

A shared Library link in this review returned HTTP 200 and an HTML application shell. The available connector accepted only a file already linked to a Page. That established neither access to the document nor an explicit refusal. The author supplied the brief as text. Work could continue on that supplied content, without claiming a verified export of the original.

[Capability Routing](../components/BO-20.md#v1-20-b) checks the operation and resource for this participant. [Artifact Bridge](../components/BO-63.md#v1-63-b) verifies the authorized source, revision, format, completeness and expected content. A valid HTML design may itself be the artifact. File size, HTTP success, a filename or a digest of a login screen cannot establish that. A preview or inaccessible attachment stays incomplete. Try an authorized export or scoped helper only for a missing capability. Never route around a denial. Request the original attachment or text if needed. Record a separately supplied copy with its own provenance. Require new verification before using it as an approved version. Keep private links, credentials and raw content out of public receipts.
