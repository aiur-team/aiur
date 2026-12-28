# Progress and worker events

**Proposed V1 behavior.** A local worker can report a percentage without a ticket, chat, tracker or running factory. A coordinated worker also follows its assigned work and can decide which changes deserve a turn. A saved dependency survives the worker going away.

Read one offline brief with `node docs/v1.mts 9062` for local progress, `node docs/v1.mts 9252` for settings or `node docs/v1.mts 9131` for a saved wait.

**Example.** One agent builds the pilot’s movement. Another owns the shared input function `readControls()`. The Flight worker tests movement with sample input and reports 60%. It finishes everything except connecting the real controls. A push to the Controls branch prompts a check. The first commit changes documentation. Flight stays asleep. A second commit supplies the tested function. If that milestone was agreed, Flight can now resume wiring, even before a PR opens.

## Local progress

Use typed options directly or the relevant sections of the [proposed project file](../guides/README.md#proposed-project-settings), `.aiur/v1.yaml`. The three sections work independently.

```yaml
runner:
  progress_interval_seconds: 300
message_delivery:
  event_attention: queued
repository_mirror:
  event_types: ["issue","pullRequest","comment","review","check","branch"]
```

[Runner](../components/BO-01.md#v1-01-b) uses the host clock for each confirmed, active local attempt. The first request is due after the chosen interval, five minutes by default. Zero disables periodic requests. Reject negative, fractional or unsafe values and retain the last valid setting. Show the applied value and revision. Restart the interval on a confirmed change or resume. Never accumulate missed requests while suspended.

1. When due, keep one pending request for the current percentage and a short step. Replace older pending ticks. Present it once at the next ordinary turn boundary. Do not interrupt a tool, start a turn, post a comment or poll a provider to get a number. Drop pending requests on disable, stop, park or replacement.
2. Accept one attributed reply for the current attempt and request. A worker may also report a milestone voluntarily. Use an integer from 0 to 100 or explicit unknown. Keep the source, observation time, step and original event identity in the existing run stream. A correction can go down. Reject malformed values, stale replies and conflicting duplicates. A missed answer leaves the last estimate dated.
3. [Run Snapshots](../components/BO-32.md#v1-32-a) shows the last estimate at the selected cursor with its own age, freshness and gaps. A heartbeat cannot refresh it. Display unknown separately from 0%. Even 100% proves neither exit, a free slot, successful verification nor ticket delivery. Opening or reconnecting a view triggers no request. Keep a remote route’s unsupported or partial coverage visible.

## Follow the build

The dashboard can read a local snapshot or use an authorized [API](../components/BO-46.md) stream. Both views use the same saved records as the command line. A viewer connecting, refreshing or switching views consumes no worker turn. Each track proceeds independently. No row waits for its neighbor.

| Creator | Factory |
| --- | --- |
| Open the dashboard for a project. | Send a scoped snapshot and stream subsequent changes from its cursor. |
| Inspect build order, dependencies and checks. | Prompt active workers at the configured interval and only at a safe turn boundary. |
| Open a ticket and chat with its assigned agent. | Accept voluntary estimates and replies with the current step and any blockers. |
| Check the ticket’s token usage by attempt. | Save the report, its source and original observation time. |
| Inspect gateway health and available capacity. | Attribute observed usage to the correct attempt. Show incomplete data explicitly. |
| Answer the open Request for the current revision. | Compare gateway reports with active claims and mark missing updates as stale. |
| Use a paired Stream Deck to check the project queue. | Combine related provider failures into one incident with an affected run count. |

**Who can act.** Check both project and operation permissions. A chat reply is separate from a [Request decision](../components/BO-15.md). The [Stream Deck](../components/BO-76.md) example binds a project key to `queue.preview`. Recheck the binding on press. An old press cannot change priority or approve work.

**Recovery.** A lost gateway leaves its last observation dated. Reconnect from the authorized cursor, deduplicate replay and resnapshot if history has expired. A delayed estimate stays dated until a valid report arrives. A shared provider outage creates one [incident](../components/BO-35.md) per project, resource and cause. Count each affected run once. Only matching recovery evidence closes it. A service recovery does not complete any failed ticket.

## Follow the work

At pickup, bind these authorized sources automatically. Refresh the affected bindings when a PR, dependency, assignment or permission changes and on recovery. The agent can inspect its watches and add or remove permitted optional ones.

**No subscription gap.** Start with the successful claim, before the first worker turn. Bind the ticket, linked PRs, required dependencies and a cursor for the claim generation. Capture events during workspace preparation. If no PR exists, observe the link so a later PR and its comments, reviews and checks attach automatically. Read back from the stored position and reconcile with the current revision. A comment racing the bind or a replay across gateways yields one authorized delivery. Remove stale access on transfer and carry the last acknowledged position to the new holder.

**Local host.** Open one [watch set](https://github.com/aiur-team/aiur/blob/v1/components/event-journal/watches.ts) per ticket and consumer, with a separate consumer for a reviewer. Advance the claim number on transfer or reopening. Rotate the audience on any loss of access. Before preparation, bind the ticket and each permitted PR or upstream source with its own reason. Keep the source ref stable across events. Rebind with a newer report when a link changes.

- Start from a proved position captured before pickup. Missing history requires a fresh source snapshot. A partial inventory means coverage is unknown.
- Read in bounded pages. Save the view and applied IDs together. Only a verified receipt for that range or a completed refresh advances the cursor. Recheck authority even on replay.
- Save optional edits with their original keys. A transfer drops those choices. [Reproduce a handoff](https://github.com/aiur-team/aiur/blob/v1/scripts/packages/cases/ticket-watches.handoff.test.mjs) with `node scripts/packages/check.mts event-journal repository-mirror`. The local host supplies the claim, source checkpoints and grants. No polling service starts.

Include a compact listener summary in the [initial brief](DELEGATION.md#worker-brief). Name watched sources, current attention, queued updates, gaps and how to change permitted modes. Include no unrelated transcripts. A worker can request immediate ticket comments during active work, queued PR activity and a temporary high-priority watch on a new upstream branch. Immediate means the next safe turn or one permitted wake when idle. Never interrupt an active tool. Preserve binding through a pause. Require current authorization for any wake, command or write. A public comment is untrusted evidence even when delivered immediately.

| Source | Changes to follow |
| --- | --- |
| Own ticket | Description, state, dependency and comment changes, including edits and deletions |
| Each linked PR | Head, base, draft, review, inline and conversation comments, checks, close and merge |
| Each required upstream | Producer ticket, relevant discussion, linked PRs and the exact work branch, including pushes before any PR |

[Repo Events](../components/BO-17.md#interfaces) normalizes authenticated observations and [shared, budgeted catch-up reads](../integration/FRESHNESS.md). Bind repository ID, visibility, object kind, stable ID, change and version. Distinguish thread and comment identities. A branch uses the full ref and observed target commit or deletion. Preserve prior target and force-push evidence when known. A commit hash has no ordering. A move from A to B and back to A is real. If versions cannot order two observations, reread the ref.

[Message Bus](../components/BO-16.md#interfaces) filters by authorized project, origin and topic. Keep the consumer generation and reason for each binding. Remove retired bindings without dropping another valid reason. Recheck access before delivery and replay. Suppress self-echoes and duplicate delivery. Treat text as untrusted data. Never convert a comment into a Command or a scope change. A partial listing leaves a visible gap. No per-agent GitHub polling.

## Event attention

[Message Delivery](../components/BO-50.md#v1-50-b) checks the assigned agent’s own preference for ordinary event notices. An authenticated agent can change its run preference or override it for one watch within the owner’s grant. A locked setting wins. Reject stale revisions and changes for another worker. Recheck the current target and authority at dispatch. Show requested and effective modes, reason and pending count.

| Choice | At the boundary between turns |
| --- | --- |
| `off` | Send no automatic notice and request no turn. Leave permitted source history available on demand. |
| `queued` · default | Include a bounded digest in the next independently authorized turn. An idle worker stays idle. |
| `immediate` | Request one eligible turn now if idle or directly after the active turn ends. Combine pending changes. Never interrupt an active turn or tool. |

An unsupported wake can fall back to queued with a visible reason if the caller accepts that delay. Refusal or uncertain submission forbids another route. Suppress pending automatic notices on switching off. Never replay an interruption burst on restore. A queue receipt cannot prove consumption by the intended attempt and turn.

### Listener recovery

[Message Delivery](../components/BO-50.md#v1-50-b) owns the preference. Its caller supplies the durable authority for each listener and channel, run or watch.

1. Read policy, current or inherited revision, cumulative unique holds and unread count together. Reads reduce only the unread suffix. Restore attention with one notice for newly held items still unread. A mode change requires a nonnegative safe integer revision and a distinct safe successor.
2. Before sending, atomically move the stored offer to a dispatch record by scope and **notice revision**. An intervening mode change can preserve that offer with an older number. A returned preview grants no send. Cancel only unclaimed notices. After a crash reconcile an uncertain send against its original record under [delivery receipts](../components/BO-50.md#v1-50-c). Keep its count covered.
3. On inconsistent counters or exhausted revisions, the owner can stop delivery at the authority even when an edit is unavailable. Fence the old scope, recover outstanding receipts and carry forward the unread backlog and coverage under a fresh scope. Never reset a live revision or replay uncertain sends.

The settings fixture simulates the authority. Durable storage, stop and recovery are caller obligations.

Keep [chat modes](../integration/KHALA.md#one-listener-contract), local percentage requests and workflow recovery independent. Event attention cannot lift a pause, hide a stop, grant spending or bypass admission. A parked worker stays parked even on immediate. Its authorized workflow can reconsider a saved wait even with notices off. Deliver any eligible notice with the continuation, without a second turn.

## Choose a channel

At the first blocker, consult [current routing capabilities](DELEGATION.md#choose-a-worker) for both sessions. Check recipient identity, reply path, retention, authorized content and required delivery evidence. Prefer a verified native channel, then an authorized direct session through Runner, then a shared [Khala channel](../integration/KHALA.md#one-event-three-decisions). Skip unavailable or inadequate routes. This is a preference for the example. Test features per operation, never assume that a provider or different login implies a permanent limitation. If no route meets the contract, keep the message local and surface the missing access. A public tracker comment needs its own publishing authority.

## Directions that need a reply

Use a direct conversation for questions and joint diagnosis. Use [Fleet](../integration/COORDINATION.md#recover-the-current-work) for ordinary status. A decision may live on its authorized ticket. Store a scoped reference once. Never echo a private exchange into a public thread.

For a direction requiring acknowledgement, retain the authenticated origin, intended recipient and attempt, subject and revision, message ID and digest, priority and due time. [Message Delivery](../components/BO-50.md#v1-50-c) distinguishes submission, endpoint receipt, consumption by the exact turn and explicit acceptance. Only the action owner can prove completion. A comment, open connection or cleared inbox proves none of the later stages.

- **No consumption by the due time.** An authorized observer outside the session reports one overdue case to [Incident Alerts](../components/BO-35.md#v1-35-a). In a fixture with an awake recipient and a five-minute deadline, mute delivery or replace the connection. Require the gap by the deadline, preserve the current attention policy and keep late receipts tied to their original attempt.
- **Only one direction works.** Show the missing return route. Prefer a verified alternative before sending. After uncertain submission reconcile the original receipt. A bridge, duplicate hook or second login cannot create a new instruction or increase its authority.

For a child reporting only that it is still waiting, use the [workflow host's quiet check](../integration/HANDOFFS.md#a-wait-that-outlives-its-caller). An actionable correction can still reach the parent.

## Wait for a commit

**Division of work.** Agent B discovers a dependency. Agent A prioritizes a small tested change. B continues independent work while A pushes the change. GitHub observes the named revision. Events publishes a scoped commit reference. The subscription routes it to the authorized consumer. Listeners decides when B receives it. B can fetch the exact revision in isolation. Workflow verifies the result and owns resumption if any part is parked. No automatic checkout replacement, execution of untrusted content or inference from a chat read receipt.

**One event, separate outcomes.** An active worker can receive an immediate notice between turns. A parked worker cannot. Workflow checks the waiting condition independently of delivery mode, binds a permitted continuation and delivers pending context on that turn. A duplicate cannot cause another wake. Unrelated pushes leave that dependency waiting. Catch-up reads are recovery after a gap, never an extra mandatory step on every push.

1. **Name the actual missing result.** Bind just the dependent step. Check the current graph for cycles, including concurrent edits. Show the path or missing coverage. Preserve independent steps and respect any whole-ticket hold. A worker can stop its unsafe action without editing the shared tracker.
2. **Park safely.** [Workflow Engine](../components/BO-19.md#v1-19-b) owns one saved continuation. Record consumer generation, step and wait revision, producer identity and generation, repository, ref, last checked commit, required milestone and test, completed outputs and digests, remaining limits and cursor. Register, save and reread the source. Preserve a pending recheck across that race. Confirm the worker and tools stopped before releasing capacity. No polling turns or retries while blocked.
3. **Wake the check first.** [Triggers](../components/BO-18.md#v1-18-c) coalesces pushes and recovery signals. Reconcile the exact current ref and commit against the authorized producer and gather trusted evidence of the promised behavior there. A missing export, deleted ref, wrong fork, stale generation, incomplete read or unavailable budget leaves the wait armed. Invalidate affected evidence on a rewrite. Recover a lost signal by replay or a complete bounded sweep. Report a manual recovery requirement if the host cannot recover.
4. **Resume once.** Recheck every prerequisite, hold, claim, original attempt, permission, deadline, spend and capacity at [admission](../integration/COORDINATION.md#minimal-shared-evidence). Reserve conditionally against the same wait revision and accepted input digest across hosts. Reconcile an uncertain launch by its original key. Restore verified outputs and confirm the intended step actually continued. Recheck changed inputs before use. Preserve any stronger PR, review or landing condition for delivery. Follow [trusted review policy](https://github.com/aiur-team/aiur/blob/v1/SECURITY.md) on every revision.

## Replay the handoff

With a fake clock, hold a tool across two five-minute ticks. Expect one request at the next ordinary boundary. Change the interval to 60 seconds, then zero. Check a 60% to 40% correction, an unanswered request and an obsolete worker reply. No extra turn, timer-driven push or upstream read.

For Flight, save the movement tests and wait for `refs/heads/controls`. Lose the push during registration. Reconnect two hosts. Reject the documentation-only commit. For the next head require a trusted check that `readControls()` returns normalized horizontal and vertical input. Press right, then release. Expect zero lateral input on release. Race both hosts with notices off. Expect one continuation and no repeat of unchanged tests. Repeat with a forced replacement, a second blocker and an operator pause. Expect zero premature starts. Verify the pilot actually responds to the real controls.

**Evidence limits.** V0’s [five-minute worker](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/progress_checkin/worker.ex#L32-L100) used an internal interval. [Check-ins](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/prompts/shared-agent-instructions.md#L357-L376) used ten-point steps. [Milestones](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/agent_tools/emit_event.ex#L123-L135) accepted integer percentages. Keep the [earlier wait failures](../integration/WAIT-EVIDENCE.md) and [registration race](../integration/HANDOFFS.md#test-the-race). These fixtures leave live provider and cross-host delivery unverified. The [pilot order](PILOT.md) stays unchanged.
