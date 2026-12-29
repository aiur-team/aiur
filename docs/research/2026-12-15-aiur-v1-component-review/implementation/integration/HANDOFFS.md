# When parallel work meets

**V1 acceptance amendment · 20 December 2026.** Before the first edit, tell the worker who is already delivering each needed result. When another dependency appears later, finish the independent work, save what remains and resume only the step that can now run. Make that the coordinated factory's default behavior. Preserve a single-agent path without a tracker or a running listener.

[The combat incident](OVERLAP-EVIDENCE.md) · [What V0 already did](WAIT-EVIDENCE.md) · [Reproduce the timing cases](#test-the-race) · [Checks by ticket](handoffs.json)

## One playable result

Suppose a character is now animated. Combat can tell a swing from a confirmed hit. A new request asks for a sound at impact. The fighting and audio tickets have different names, owners and files. Checking for matching file paths or locking each ticket still lets the audio worker write another hit detector.

| Work | Useful now | Needs another result | Finish condition |
| --- | --- | --- | --- |
| Animation | Verify timing and export a sample | The agreed skeleton for the final clip | A versioned contact marker on the real clip |
| Combat | Test damage, misses and repeated frames with a fixture | The actual marker for playback | Emit a single confirmed hit for this attack |
| Sound | Mix the clip, test levels and a silent miss using a sample event | The existing combat event for wiring | Consume the confirmed hit once, with no inference from an animation frame |
| Playable check | Prepare one attack and one miss | Compatible animation, combat and sound outputs | One audible hit, silence on a miss and no duplicate after replay in the same build |

Name an existing consumer to run that last check. Create a separate integration ticket only if it has its own change, owner and acceptance case. Background music, map work and unrelated story beats remain independent. A second game using the same names is separate unless a shared engine output is explicitly in scope. In a web app, the equivalent is a receipt email consuming the existing payment-confirmed event.

## What the worker sees first

[Request Intake #9088](../components/BO-08.md#v1-08-a) compares outcomes. The **coordinated caller** assembles a short, permission-filtered view and refreshes it at pickup. [Agent Runner #9062](../components/BO-01.md#v1-01-b) delivers it through the session's existing instruction channel before authorizing edits. If the provider cannot present required context, choose a supported route. A direct caller may supply its own short brief. A standalone runner never needs an issue search client.

```text
Goal       One sound per confirmed hit in the playable arena. No sound on a miss.
Reuse      Combat C owns hit confirmation. Animation A owns contact timing.
Method     Approved audio check v3. Require one sound on hit and none on miss.
Evidence   C active on host B, no published head. A ready on revision 7.
Do now     Mix the clip. Test hit, replay and miss with the approved sample.
Wait       Wiring needs C's hit event. Inspect a ready PR. Ship on verified landing.
Coverage   Game + shared engine, observation 42. Prior decision and scoped links attached.
```

These are example facts. Scope each reference by repository, project, immutable ticket and generation. Show the relevant active worker or claim, delivered exports, proposed outputs, planned tickets, open PR heads, existing decisions, dependencies, age and missing coverage. Include a reason and a link per match. If a result is already available, show its actual contract and revision. Keep raw conversations and unrelated tickets out of the prompt. Use untrusted text only as data.

- **Before filing and again before work.** Use existing project bindings, ticket and PR reads, [fleet observations](../components/BO-39.md) and shared claims. Include planned work with no session, and in-progress work across participating machines with no PR. Reuse the existing repository mirror. A missing peer or restricted source can never prove absence. Show unknown coverage without leaking hidden names or counts. A new viewer creates no upstream scan.
- **When scope changes.** Repeat just the affected comparison on a new requirement, newly identified dependency, conflicting ownership, changed contract or head, or a restart. Give active consumers a short change notice. A new requirement can arrive between initial intake and launch. Bind contested scope to a fresh compare-and-apply decision. If the agent sees an overlooked overlap it can submit the same proposal mid-turn.
- **If the set is large.** Show exact related producers first, then the nearest plausible candidates, with a path to the complete authorized view. Truncating the display must not truncate the eligibility check. Do not maintain a second search service, broadcast every ticket to all agents or add a mandatory model call.

## Before writing a helper

**First look for the result.** Can another agent already supply this check, wait or artifact for these exact inputs? Follow the existing producer or reuse valid evidence. Require matching revision, scope, environment, freshness, trust and policy. Keep any required independent check. A different revision may need another run of the same operation. A different audience needs its own authorization.

1. **Find the method once.** From the worker brief open the approved project entry or native feature. When unclear, use [Skill Directory](../components/BO-42.md#v1-42-b) for one qualified operation and its proof. Check the owner, version, supported host, trust and access. A missing entry or denied lookup proves no absence. Never execute a pasted script or load an entire catalog to discover one action.
2. **Vary the inputs.** Keep the method in the owning component or project. Supply the target, revision, allowed inputs and caller-specific limits separately. Each consumer retains its own grant, deadline and receipt. Share compatible reads. Changing the ticket number should require no edits to the method. A mechanism already owned by the host needs no Aiur wrapper unless the caller lacks a required guarantee.
3. **Close the gap once.** If an approved method is hard to find, fix its link. If a feature is missing, route one example and a failing case through [the same intake and owner check](#decide-whether-to-share-wait-or-continue). Two agents needing the feature should find the same proposal. Prefer removing the work, then a native capability, then a short guide. Put repeatable logic or a required guard in the existing owner's reviewed operation. For an authorized build, link the missing method to its existing owner’s ticket and publish one tested example through the regular review path. Keep a local workaround scoped until reviewed. Withdraw superseded copies after the replacement passes and outstanding waits are reconciled.

| Need | Reference the next worker gets |
| --- | --- |
| Set up a listener or check a PR | [Wait condition](#a-wait-that-outlives-its-caller), [funded reader](FRESHNESS.md#share-only-compatible-work) and existing result if current. No personal poller or list of PRs. |
| Run a suite or check a push | [Project test entry](LANDING.md#before-a-managed-push), trusted recipe revision, declared environment and expected proof. CI remains authoritative for required checks. |
| Resume a research question | Reuse a permitted [prior answer](../components/BO-55.md#v1-55-b) with its source revision, assumptions and expiry. After compaction, require zero repeated searches for an unchanged, covered answer. Refresh only a changed premise. |
| Recreate a review page, setup, deployment check or handoff | Link to the [decision](REQUEST.md#project-an-answer), [approved setup](../components/BO-54.md#design), [target check](../launch/POST-MERGE.md#joint-verification) or [current work](COORDINATION.md#recover-the-current-work). Pass only permitted references. |

**Second caller test.** A fresh worker on another authorized host finds the same reviewed entry without chat, changes the subject and obtains the right proof with zero new helper definitions. Change the pinned method or revoke access. Expect revalidation or an explicit gap, never reuse of a stale result. [Measure the whole cost](OPTIMIZE.md#the-cost-of-rebuilding-a-method) before claiming savings.

## Decide whether to share, wait or continue

| Finding | Required action |
| --- | --- |
| Same outcome and scope | Route the new criteria to the current owner. Preserve decisions and dependents. Never close a source on a similarity score. |
| Different outcome needs another ticket's result | Keep both tickets. Bind the specific consuming step to the existing producer and the evidence it needs. Notify the current producer once if the interface is missing or at risk. No second implementation. |
| Missing producer with a confirmed need | Use existing authorized intake to reserve the smallest missing output once. Two concurrent requests must discover the winner on recheck. Keep fixtures local. Never ship a mock as the real dependency. |
| Potential overlap, file contention or incomplete evidence | Show the reason. Check the actual contract and permitted scope. Sequence conflicting edits separately. Continue independent preparation. Withhold only an operation that needs an unverified input or authority. |
| Mixed scope or inferred cycle | Preserve independent work. Show the real edge path. Split out the earliest usable contract or ask for the one unresolved decision. Do not turn speculative overlap into a blocker. |

The worker can report a missing input and stop its own unsafe action without an Executor. In coordinated mode, apply a hard dependency when the need is verified and existing project policy authorizes that change. [Issue Tracker](../components/BO-07.md) owns native changes. [Build Order](../components/BO-40.md) validates the scoped graph at the reviewed revision and recomputes affected order and [impact](IMPACT.md). [Workflow Engine](../components/BO-19.md) owns step prerequisites and preserved results. Keep a native whole-ticket blocker for a whole-ticket requirement. Never bypass an existing hard edge to do partial work.

If a tracker only supports whole-ticket edges, retain a narrower step condition in the shared workflow and expose it with the ticket. A new plan revision explicitly supersedes the affected steps. Preserve checks with unchanged inputs. If a shared change lacks authority, keep the local step waiting and route the proposal through the normal project decision path. A missing feature does not grant permission to build it. No permanent semantic lock or new ticket state.

### When two machines add dependencies

Combat proposes waiting for sound. Sound proposes waiting for combat. Both checked the same earlier graph. Each edits a different ticket, so checking just the two ticket versions can accept both proposals. Now neither would wake.

For coordinated edits, the existing plan owner checks the revision covering the affected hard paths **at commit**. Use a conditional update or serialize those edits through one existing writer. Recheck the combined plan on conflict, including paths across projects. The second proposal now exposes the cycle and stays unapplied. [Build Order](../components/BO-40.md#v1-40-b) supplies the actual path without writing. Release the independent music work as usual.

When an outside tracker writer bypasses the plan owner, reconcile the combined edges before parking or resuming. If both edges already exist, show the cycle and ask the owner which dependency to change. Keep dependent actions blocked. A restricted or incomplete path gives an unresolved cause without private details. Never remove a native dependency to break the cycle automatically. If the caller cannot guard a coordinated change, leave it as a proposal.

## Finish what can run, park and resume

1. **Select the next runnable step.** [Ticket Handling #9092](../components/BO-09.md#v1-09-a) distinguishes Open before first launch and Active after it. Show Blocked with exact affected steps even while work continues. An independent Paused hold stays in force until its own release. A blocked operation never spends a retry.
2. **Remember what can release it.** Save the unmet condition under the existing workflow continuation. Include the consumer generation, step and wait revision, producer identity and required milestone, approved input digests, remaining allowance, completed work and where to recover it. Retain an origin cursor where available. Use a stable wait identity across listeners and machines. An observer never creates a second owner.
3. **Close the registration gap.** Establish a retained subscription or the host's existing recovery path. Durably record the wait and recheck the source after registration. A release while the worker stops must leave a pending reevaluation. A restart reconstructs outstanding waits and rechecks them even if the predecessor was quiet. For a missing event, a cursor gap or live-only transport, use an existing complete, budgeted source sweep. An incomplete sweep cannot advance past the gap.
4. **Release compute.** Finish independent steps first. Save edits, decision references and the next action, then stop or suspend safely. Confirm the worker actually stopped before releasing the slot. Uncertain occupancy remains charged. Release or transfer a claim only through the claim owner. A waiting agent needs no token-consuming polling turn. Preserve unfinished work during workspace cleanup. A host without durable recovery must tell the caller that manual continuation is needed.
5. **Reconsider on the right facts.** A PR, new push, merge, explicit producer update, changed hold, recovered host or resource grant asks for a fresh decision. The [Message Bus](../components/BO-16.md) carries observations. [Triggers](../components/BO-18.md) coalesces the same pending check. [Message Delivery](../components/BO-50.md) can alert a person or session. Chat mute applies to chat. A message receipt cannot clear a dependency. An explicit execution pause still applies.
6. **Admit once.** Read the current graph and evidence. Confirm policy, all prerequisites of this step, holds, eligible host, authority, budget, capacity and prior attempt. Only one claimant can reserve the continuation against its current revision. Bind the operation to the wait and accepted input, independent of event ID. A premature check must leave the wait discoverable for later changes. Resolve a lost launch reply by the original attempt. Reattach to the authorized session if available, otherwise restore the saved step on an eligible host once the old attempt is accounted for. Verify actual continuation.
7. **Recheck the result.** A non-draft PR for the right work can permit inspection. For provisional integration require the agreed artifact or interface at the exact head. For delivery honor the project's target, review and landing requirements. A force-push or replacement invalidates dependent checks, even if the number is unchanged. A cancellation, wrong project or stale generation cannot release the consumer. Preserve unaffected work. A producer that already merged while disconnected can satisfy the stronger requirement directly.

Use [the existing shared authority](COORDINATION.md#minimal-shared-evidence). In an embedded product its workflow host can own the entire continuation. The factory needs one durable record of what remains and one authorized admission. Avoid duplicating a host timer, queue or database. A safe recovery must work without the Executor, a chat product or the original laptop.

### A wait that outlives its caller

When the worker stops, [recover the promise](CREATOR-REQUESTS.md#recover-the-promise) from owner records. Check the branch, PR and attempt before reporting what remains. [Independent daily checks](CREATOR-REQUESTS.md#check-the-checker) can detect omissions later. Keep the ordinary wake path for time-sensitive work.

One illustrative request is “Watch PR P at head H for required checks, return the result to step S by 16:00 UTC.” This describes inputs to the existing workflow host. No shell callback or new CLI command. For an unattended wait require an authorized owner, one typed condition, scoped source and revision, consumer and generation, completion operation, deadline, notification target and the recovery path above. Distinguish a deadline to check from permission to act. A supervised one-shot read needs none of this machinery.

| When | Owner and outcome |
| --- | --- |
| A child must wait | Workflow confirms the saved step is recoverable independently of this session before detaching. [Runner](../components/BO-01.md#v1-01-c) records the actual attempt and stop evidence. The host renews its watch without a model. No actionable change means no parent turn. Coalesce routine park notices where supported. Expose unavoidable harness wakes and count them. |
| Two subscribers or a replacement arrive | Share compatible observations. Keep separate consumer conditions, deadlines and grants. One subscription ending cannot cancel another. One [occurrence](../components/BO-18.md#v1-18-b) can request a check. Apply the admission rule above per current step. |
| Result, failure or deadline | Check current evidence first. Deliver a material result or request one decision under [event attention](../launch/PROGRESS.md#event-attention). A missed deadline with no resolution opens one scoped [incident](../components/BO-35.md#v1-35-a) with owner and next check. A timeout never implies consent, a retry or release of a claim. |
| The host disappears | A permitted existing timer or event consumer outside the failed session checks overdue obligations and reconciles the original key. Planned sleep before the due time is healthy. Distinguish stopped, unreachable and unknown. Without an independent path, mark manual recovery required before parking. Never promise an automatic wake. |
| A helper exits | Record which outputs arrived and recover the rest by the original key. Keep the only recoverable copy until each required output is collected or an authorized owner resolves the loss. Verify the requested output independently. An exit or chat message alone proves neither collection nor delivery. |

Race a completion during registration against an expired listener, a repeated hook, a container loss and the deadline. Coalesce concurrent checks of the same version. Expect no second admission and no model turn for renewal. Repeat with only half the output, then a replaced head. Keep both unverified. Show overdue and unobservable work in the [same scoped view](COORDINATION.md#recover-the-current-work).

### Can a second machine recover the clip?

The saved wait can survive even when the only copy of the clip was on a lost disk. Before offering automatic handoff, [Workflow Engine](../components/BO-19.md#v1-19-b) needs an approved reference to the exact revision and digest of the finished output, or verified reproducible inputs. Reuse the host's existing artifact store or repository. Save only the permitted reference and evidence. Never upload private edits just to enable handoff.

On B, check current access, restore the output and verify its digest before admitting wiring. A local-only path, deleted object, revoked access or mismatched bytes requires manual recovery for that step. Preserve completed work and [protect the original workspace](../components/BO-26.md#v1-26-c) while recovery is unresolved. Do not restart the producer. A confirmed stop still releases its compute. A matching artifact permits normal reevaluation, subject to holds, current inputs and the previous attempt.

## Test the race

Run `node docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/wait-orders.mjs`. [The offline model](wait-orders.mjs) places a PR opening in five positions around read, subscription, park and recheck. For each, insert one restart in any of six positions or omit it. Repeat the 35 orders with the live notification deliberately lost. A restart in setup can lose a volatile subscription. The PR remains ready.

| Strategy | Stranded with normal live delivery / 35 | Stranded with a lost notification / 35 |
| --- | ---: | ---: |
| Event handled only while subscribed and parked | 16 | 28 |
| Also reread immediately after parking | 1 | 7 |
| Reread and recover from saved waits on restart and a complete sweep | 0 | 0 |
| Reread and complete sweep without a live listener | 0 | 0 |

The simpler sweep route also recovered everything. Fourteen cases still needed that sweep, versus seven with the listener and restart check. Prefer the host's existing recovery path. Add notifications when they measurably reduce wait. These are counts of constructed orders, **not** production probabilities or latency measurements. A partition without eventual fresh reads cannot guarantee progress. The model assumes durable saves and eventual access. It cannot prove a provider resumed.

Two contenders observing one wait produced double admission in four of six orders when only their earlier reads mattered. A modeled atomic check admitted one in all six. Changing any of 13 required inputs after both previews prevented wiring. Replay that assumption against the [actual conditional writer](../../../2026-12-17-reuse-options/probes/CLAIMS.md) before trusting it.

The same fixture checks both orders of the opposing edits, then drops the originating disk. Of the saved references, only an accessible copy with the accepted revision and digest permits wiring. These are local checks of the decision rule. A real tracker still needs a tested conditional write or a single writer.

## Acceptance before adoption

**Smallest real disproof.** Use two independent hosts and one scoped project. Start combat, then issue the sound request from the other host. Use different file names and a paraphrase. Inspect the first brief. A second hit detector, a forced fold or a late manual search fails the test. Repeat with an identical title in a different game. Hide one peer and require visible uncertainty.

Stop the consumer after its clip check. Make the ready PR arrive between registration and park. Disconnect the first host, drop the notification, then reconnect on the second. Repeat with a draft, a replaced head, two blockers, an independent hold, denied budget, off chat, a cancelled producer and a transferred claim. Check one timely resumption after the last requirement and zero earlier unauthorized launches. Keep the clip intact. Observe the final attack and miss in the actual build.

Use the [paired trial design](../../BENCHMARK.md). Compare direct delegation, the existing host's saved waits, and that host with a targeted notification. Keep identical tasks and graders. Capture duplicate starts, incorrect folds, missed producers, repeat questions, readiness-to-resume delay, lost work, compute held while idle, API reads, tokens, interventions, elapsed time through delivery and unsuccessful trials. Keep the smallest route meeting safety and the project's time budget. These live trials remain open.

## Where to start

[49 ticket examples](handoffs.json) apply inside existing scopes across 34 proposals. Begin with the supplied context fixture in #9062 and preserve recovery in #9063. At #9088 and #9211 exercise discovery and the exact edge. At #9095 and #9133 require the cross-host consumer. Simulate peers in unit work. No additional package, active issue, background service or change to the [pilot sequence](../launch/PILOT.md).
