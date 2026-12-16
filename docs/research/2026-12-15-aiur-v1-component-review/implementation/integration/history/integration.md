# Cross-product integration and delivery

[Review index](../README.md) · [Coordination](../COORDINATION.md) · [Viewer budget](../BUDGET.md)

Each entry translates historical evidence into a proposed test. The owner proves its part once. Consumers inject the documented condition at their own boundary. These are overlapping cases, including proposals and preservation tests. Counts cannot establish incident frequency or successful remediation.

### INT-01

[Evidence L50-L50](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/transcripts-and-incidents-to-2026-12-15.md#L50-L50) · Owner [V1-03-B](../reviews/01-13.md#v1-03-b) · Affected [V1-37-B](../reviews/27-39.md#v1-37-b) [V1-77-D](../reviews/66-78.md#v1-77-d)

Enabling lease checks during live work broke pushes. One renewal invalidated its own claim. Follow-up observation covered one machine only.

**Replay** — Reload project settings during a live grant. Renew twice before expiry and check the same owner generation on both peers. Replacing the expired grant fences the original holder. A failed reload keeps the last applied settings. With one peer missing, leave rollout unverified.

### INT-02

[Evidence L58-L58](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/transcript-c87-to-2026-12-10.md#L58-L58) · Owner [V1-37-D](../reviews/27-39.md#v1-37-d) · Affected [V1-01-C](../reviews/01-13.md#v1-01-c) [V1-28-D](../reviews/27-39.md#v1-28-d)

Under heavy load a restart intended to preserve workers silently killed them. A later restart observation was uncontrolled.

**Replay** — Delay the attempt lookup while restarting project A at the shared capacity limit. Preserve the original handle and slot as uncertain. Verify B keeps recording progress. Recover A by cursor without a second launch. Reuse capacity only after confirmed exit and a fresh sample.

### INT-03

[Evidence L35-L35](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/transcript-c87-to-2026-12-10.md#L35-L35) · Owner [V1-07-B](../reviews/01-13.md#v1-07-b) · Affected [V1-08-B](../reviews/01-13.md#v1-08-b) [V1-40-C](../reviews/40-52.md#v1-40-c)

A Beads trial exposed two integration hazards. A push could replace labels or close issues, and the import omitted GitHub dependencies.

**Replay** — Preview a pull-only fixture with known tracker labels and a blocked ticket whose referenced prerequisite is outside the import. Keep missing dependency evidence visible as unresolved. Refuse an edit based on an incomplete candidate set. Count zero creates, label changes and closes at the tracker.

### INT-04

[Evidence L63-L63](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/transcript-c87-to-2026-12-10.md#L63-L63) · Owner [V1-29-B](../reviews/27-39.md#v1-29-b) · Affected [V1-07-D](../reviews/01-13.md#v1-07-d) [V1-48-D](../reviews/40-52.md#v1-48-d)

A stale tracker snapshot removed a newly added queue member. Timeouts also hid committed writes, so operators could lose a ticket or repeat a change.

**Replay** — Append B at queue revision 4 and drop the reply after commit. Supply the editor an older tracker snapshot containing only A. Retry the same key, recover revision 5 with A and B once, and reject an independent reorder based on revision 4. Expect no blind tracker rewrite.

### INT-05

[Evidence L68-L68](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/transcripts-and-incidents-to-2026-12-15.md#L68-L68) · Owner [V1-29-C](../reviews/27-39.md#v1-29-c) · Affected [V1-48-D](../reviews/40-52.md#v1-48-d)

A feature edit returned success while the imported label stayed unchanged. Operators could not bind a queue across machines and had to move items through separate edits.

**Replay** — Save one move with A observing revision 5 and B still on 4. Show pending and then stale for B in the dashboard despite local acceptance. Receive 5 and then a delayed 4 from B. Count the ticket once and retain 5. Report tracker state separately as unverified until read back.

### INT-06

[Evidence L62-L62](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/transcripts-and-incidents-to-2026-12-15.md#L62-L62) · Owner [V1-09-A](../reviews/01-13.md#v1-09-a) · Affected [V1-02-B](../reviews/01-13.md#v1-02-b) [V1-30-D](../reviews/27-39.md#v1-30-d) [V1-40-C](../reviews/40-52.md#v1-40-c)

OGM work stayed held for 12 hours despite five closed blockers and three spare slots. A queue recovery attempt did not resolve stale dependency evidence.

**Replay** — Replay five completed prerequisites and a delayed older response still listing unknown blockers. Preserve the hold while evidence is incomplete. Refresh against the current revision, discard the older response, then recompute eligibility and report remaining independent holds. Reject the old dispatch preview even with idle slots.

### INT-07

[Evidence L66-L66](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/transcripts-and-incidents-to-2026-12-15.md#L66-L66) · Owner [V1-30-B](../reviews/27-39.md#v1-30-b) · Affected [V1-29-B](../reviews/27-39.md#v1-29-b) [V1-45-B](../reviews/40-52.md#v1-45-b)

Higher-priority work reportedly waited through two slot releases. A command fix covered features while queue actions remained refused. The record does not establish one common cause.

**Replay** — Use separate feature and queue grants. Require an explicit queue grant for a reorder, forward a denial unchanged through the CLI and commit once with authority. Release two slots with known costs and equally eligible candidates. Highest urgency wins first. Withhold its funding and show why the choice changes.

### INT-08

[Evidence L64-L64](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/transcripts-and-incidents-to-2026-12-15.md#L64-L64) · Owner [V1-40-B](../reviews/40-52.md#v1-40-b) · Affected [V1-30-A](../reviews/27-39.md#v1-30-a) [V1-58-C](../reviews/53-65.md#v1-58-c)

One ticket spent four days parked on itself, delaying both lease and status work.

**Replay** — Model a self-dependency on A and two downstream projects waiting for A. Require an explicit cycle witness before accepting the graph. Show affected holds even in a filtered board. An independent eligible task remains selectable. Remove the self-edge and recompute from the corrected revision.

### INT-09

[Evidence L23-L23](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/voice-handoff.md#L23-L23) · Owner [V1-18-B](../reviews/14-26.md#v1-18-b) · Affected [V1-19-C](../reviews/14-26.md#v1-19-c) [V1-78-C](../reviews/66-78.md#v1-78-c)

OGM reported roughly 190 hours without an hourly audit after the chat session holding its duties compacted.

**Replay** — Remove the coordinator and advance the clock through missed hourly checkpoints. For an explicitly enabled read-only health check, process only the latest changed evidence. Show a gap for a missing window and retain the previous finding. Keep work-generating audits disabled and create zero tickets.

### INT-10

[Evidence L66-L66](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/transcript-c87-to-2026-12-10.md#L66-L66) · Owner [V1-36-A](../reviews/27-39.md#v1-36-a) · Affected [V1-35-A](../reviews/27-39.md#v1-35-a) [V1-50-A](../reviews/40-52.md#v1-50-a) [V1-66-C](../reviews/66-78.md#v1-66-c)

One recorded inbox had 1,388 unread wakes. An unread count alone could not identify distinct failures requiring attention.

**Replay** — Replay 1,388 wakes for one episode plus the same failure in another project. Produce two scoped cases. Mute the agent and inspect device previews. Neither inspection nor replay should wake it or consume unread messages. A missing incident source exposes a gap.

### INT-11

[Evidence L61-L61](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/transcripts-and-incidents-to-2026-12-15.md#L61-L61) · Owner [V1-36-D](../reviews/27-39.md#v1-36-d) · Affected [V1-15-A](../reviews/14-26.md#v1-15-a) [V1-35-D](../reviews/27-39.md#v1-35-d) [V1-59-A](../reviews/53-65.md#v1-59-a) [V1-78-B](../reviews/66-78.md#v1-78-b)

A skills preload exceeded its limit. Aiur raised an alert, yet the pause and required Command remained unclear during a reported 23-hour stall.

**Replay** — Simulate repeated deterministic preflight failures. Show the hold separately from lifecycle and group one incident. Have an agent open a required Request. Lose the originating machine. A fresh authorized inbox with no known IDs finds both references. Acknowledging the alert neither answers the Request nor clears the hold.

### INT-12

[Evidence L120-L122](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/execution-handoff.md#L120-L122) · Owner [V1-49-A](../reviews/40-52.md#v1-49-a) · Affected [V1-36-B](../reviews/27-39.md#v1-36-b) [V1-50-A](../reviews/40-52.md#v1-50-a) [V1-66-A](../reviews/66-78.md#v1-66-a)

The shared review design identified a routing risk. Project-specific updates could wake both Executors and force unrelated rereads. Misdelivery was not established.

**Replay** — Preview an explicitly addressed review for project A and then a shared review. Check current channel membership before selecting recipients. Only the shared review can include B, subject to both grants. A muted listener stays quiet. Device eligibility is independent and assignment confers no answer rights.

### INT-13

[Evidence L21-L21](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/voice-handoff.md#L21-L21) · Owner [V1-43-A](../reviews/40-52.md#v1-43-a) · Affected [V1-77-D](../reviews/66-78.md#v1-77-d) [V1-57-C](../reviews/53-65.md#v1-57-c)

More than a quarter of games merges updated shared core copies. Each update reportedly held a shared lock for about 90 minutes.

**Replay** — Pin two simulated consumers independently. Upgrade only the one declaring the changed core dependency and read its resolved digest. Verify the unaffected consumer keeps working on the old pin. Interrupt the upgrade, restore the prior digest and verify behavior on the same target. Leave real adoption unverified.

### INT-14

[Evidence L31-L31](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-03-aiur-retrospective/voice-handoff.md#L31-L31) · Owner [V1-57-A](../reviews/53-65.md#v1-57-a) · Affected [V1-32-B](../reviews/27-39.md#v1-32-b) [V1-77-A](../reviews/66-78.md#v1-77-a)

Checks passed on a substitute path while OGM production experienced at least six outages. The retrospective estimated roughly two weeks of downtime.

**Replay** — Return passing checks for a candidate from a fixture while the intended route fails for the same digest. Record the exact tested artifact and scope. Hold target verification until the actual route serves those bytes and passes its functional read. A green fixture cannot discharge a live case.

### INT-15

[Evidence L127-L127](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-aiur-v1-component-review/archive/ogm-integration.md#L127-L127) · Owner [V1-32-B](../reviews/27-39.md#v1-32-b) · Affected [V1-11-C](../reviews/01-13.md#v1-11-c) [V1-43-D](../reviews/40-52.md#v1-43-d) [V1-57-B](../reviews/53-65.md#v1-57-b)

OGM interpreted completed work as a merged PR. That inference could let an exited worker stand in for landing or publication.

**Replay** — Replay a successful worker exit with no target commit. Require missing merge evidence. Then prove the squash commit, interrupt a simulated package release and withhold the installer handoff. Once complete, lose the rollout reply. A deployment with no matching healthy probe remains unverified even after publication.

### INT-16

[Evidence L43-L43](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-core-simplification-handoff/evidence/transcripts-and-incidents-to-2026-12-15.md#L43-L43) · Owner [V1-77-D](../reviews/66-78.md#v1-77-d) · Affected [V1-44-D](../reviews/40-52.md#v1-44-d) [V1-46-C](../reviews/40-52.md#v1-46-c)

OGM had a 29-method client, event feed and direct control calls across roughly 50 files. Swapping one import could leave hidden runtime dependencies.

**Replay** — Disable legacy control calls in an isolated consumer, remove workspace imports and replay an interrupted operation. Record every surviving callback and check the installed package digest. Check event recovery on reconnect. Fail migration if the old daemon still answers a required path. Require a verified fallback pin before adoption.

### INT-17

[Evidence L124-L124](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-aiur-v1-component-review/archive/ogm-integration.md#L124-L124) · Owner [V1-44-C](../reviews/40-52.md#v1-44-c) · Affected [V1-16-C](../reviews/14-26.md#v1-16-c) [V1-46-C](../reviews/40-52.md#v1-46-c) [V1-77-C](../reviews/66-78.md#v1-77-c)

OGM built runtime expressions from rework inputs, parsed backend output and knew a server-specific replay limit. A backend change could break edits and event recovery together.

**Replay** — Send a quoted multiline rework reason, lose its response and change the backend’s replay window. Require an unchanged typed payload and one operation key. Preserve the uncertain result. Report a cursor gap, refresh the authorized snapshot and reject reuse of that cursor in another project. Compare direct and SDK effects.

### INT-18

[Evidence L57-L58](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-aiur-v1-component-review/archive/ogm-integration.md#L57-L58) · Owner [V1-58-A](../reviews/53-65.md#v1-58-a) · Affected [V1-46-B](../reviews/40-52.md#v1-46-b) [V1-48-C](../reviews/40-52.md#v1-48-c) [V1-59-B](../reviews/53-65.md#v1-59-b)

A consumer needed unticketed jobs and multiple projects. Its membership query could reach 6,000 bytes before 500 members. A single repository snapshot could silently omit work.

**Replay** — Supply long member identities reaching the byte bound before the count limit, two repositories sharing ticket 7 and an unticketed job. Preserve all authorized rows through bounded pages or show incomplete coverage. Revoke A before its last page arrives. Restore B’s selection and discard A’s late details.

### INT-19

[Evidence L57-L57](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-aiur-v1-component-review/archive/ogm-integration.md#L57-L57) · Owner [V1-58-B](../reviews/53-65.md#v1-58-b) · Affected [V1-48-D](../reviews/40-52.md#v1-48-d) [V1-77-C](../reviews/66-78.md#v1-77-c)

OGM’s board included an extra review column, artwork and actions. Aiur’s four-column interface lacked supported customization, so visual reuse could remove the review path.

**Replay** — Mount the packed board with a host review card, a missing image and a keyboard-only reader. Retain review access, focus and selection across the list and board at phone and desktop widths. If the host’s column grouping remains unsupported, retain its renderer and record the adoption gap.

### INT-20

[Evidence L71-L71](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-aiur-v1-component-review/archive/ogm-integration.md#L71-L71) · Owner [V1-40-D](../reviews/40-52.md#v1-40-d) · Affected [V1-58-C](../reviews/53-65.md#v1-58-c) [V1-48-C](../reviews/40-52.md#v1-48-c)

An isolated renderer comparison showed Aiur’s Build Order output silently ignored the compact and selection options honored by OGM’s copy.

**Replay** — Render ticket 42 at 390 pixels using the packed viewer. Compare visible selection and layout against default output. Navigate to an authorized off-screen prerequisite and return. Remove 42 in a newer revision before the old response arrives. Clear stale selection and preserve list access after graph removal.

### INT-21

[Evidence L72-L72](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-aiur-v1-component-review/archive/ogm-integration.md#L72-L72) · Owner [V1-60-B](../reviews/53-65.md#v1-60-b) · Affected [V1-72-C](../reviews/66-78.md#v1-72-c) [V1-75-C](../reviews/66-78.md#v1-75-c) [V1-77-C](../reviews/66-78.md#v1-77-c)

The 0.2.0 composer cancelled dictation and stopped voice in isolated tests using OGM’s 0.1.0 session shapes. Both lacked the expected mute callback.

**Replay** — Exercise the two old session fixtures and upgraded adapters with mute queued before startup. Unsupported media must leave the typed draft editable. Upgraded sessions honor mute. Correct a dictated word, cancel, then deliver a late microphone callback. Release capture with zero automatic sends. Record physical microphone coverage separately.

### INT-22

[Evidence L61-L61](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-aiur-v1-component-review/archive/ogm-integration.md#L61-L61) · Owner [V1-15-C](../reviews/14-26.md#v1-15-c) · Affected [V1-60-C](../reviews/53-65.md#v1-60-c) [V1-70-B](../reviews/66-78.md#v1-70-b) [V1-77-C](../reviews/66-78.md#v1-77-c)

OGM expected a custom element and answer event. Aiur exported functions. A local fallback could appear successful without exercising the shared Request Widget.

**Replay** — Disable the fallback in a simulated consumer. Identify the loaded widget. Have an agent open a Request, type an approval in chat and verify zero Commands. Confirm explicitly as the user, drop the reply and restore the phone view. Recover one Command receipt for the displayed revision.

### INT-23

[Evidence L195-L199](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-aiur-v1-component-review/INTEGRATIONS.md#L195-L199) · Owner [V1-19-D](../reviews/14-26.md#v1-19-d) · Affected [V1-15-D](../reviews/14-26.md#v1-15-d) [V1-36-A](../reviews/27-39.md#v1-36-a) [V1-63-B](../reviews/53-65.md#v1-63-b)

OGM identified a possible mismatch between issue closure and partial decision approval. Public evidence of an actual incident was incomplete.

**Replay** — Close a parent issue with two required Requests. Approve A and request revisions to B. Keep B in the inbox and hold the dependent step. Replace B’s export after a restart. Reject the old Command even if bytes match. A new authorized approval releases only the covered step.

### INT-24

[Evidence L125-L125](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-aiur-v1-component-review/archive/ogm-integration.md#L125-L125) · Owner [V1-50-C](../reviews/40-52.md#v1-50-c) · Affected [V1-49-B](../reviews/40-52.md#v1-49-b) [V1-51-B](../reviews/40-52.md#v1-51-b) [V1-78-B](../reviews/66-78.md#v1-78-b)

OGM scanned up to 100 transcript pages to infer whether a worker consumed an instruction. A queue acknowledgment could look like consumption.

**Replay** — Lose the response to instruction M. Supply a provider queue acknowledgment and a nearby transcript entry from another run. Report queued with no exact turn. A matching authorized run and turn referencing M establishes consumption. Keep acceptance separate. Reconnect without a second send or a replacement worker.

### INT-25

[Evidence L155-L155](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-aiur-v1-component-review/archive/ogm-integration.md#L155-L155) · Owner [V1-43-A](../reviews/40-52.md#v1-43-a) · Affected [V1-41-D](../reviews/40-52.md#v1-41-d) [V1-42-D](../reviews/40-52.md#v1-42-d) [V1-77-B](../reviews/66-78.md#v1-77-b)

A skill-only edit could miss both publication checks. Two macOS packed-launcher skill installations also failed, with the cause undetermined.

**Replay** — Change one bundled skill helper without changing launcher code. Recompute release inputs. Install the exact pack in a clean client and verify the new helper digest and discovery result. Keep the other client pinned. A missing macOS run remains unverified. Preserve a reproduced failure without guessing its cause.

### INT-26

[Evidence L153-L157](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-aiur-v1-component-review/INTEGRATIONS.md#L153-L157) · Owner [V1-60-C](../reviews/53-65.md#v1-60-c) · Affected [V1-15-B](../reviews/14-26.md#v1-15-b) [V1-48-C](../reviews/40-52.md#v1-48-c) [V1-75-C](../reviews/66-78.md#v1-75-c)

OGM combined messages and changing previews with review controls. A preview replacement during dictation could turn casual approval into a decision on different evidence. That risk remains unverified.

**Replay** — Speak an approval into ordinary chat beside Request R. Swap the preview and project before playback ends. Require no Command from the message or old action. Return to the original project and explicitly confirm the current revision as an authorized user. Record one receipt bound to the new evidence.

### INT-27

[Evidence L168-L176](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-aiur-v1-component-review/audit/60-78.json#L168-L176) · Owner [V1-68-A](../reviews/66-78.md#v1-68-a) · Affected [V1-38-A](../reviews/27-39.md#v1-38-a) [V1-71-B](../reviews/66-78.md#v1-71-b)

The pairing store allowed ten minutes while settings accepted up to an hour. A user could present an apparently current approval that the store had already expired.

**Replay** — Test fresh approvals just before and at the ten-minute limit. Reject an unsupported lifetime before presenting it. A matching device can bind only while valid. A different gateway cannot use it. An expired or unbound device cannot fetch a project through a mirrored handoff.

### INT-28

[Evidence L187-L195](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-aiur-v1-component-review/audit/60-78.json#L187-L195) · Owner [V1-69-C](../reviews/66-78.md#v1-69-c) · Affected [V1-66-B](../reviews/66-78.md#v1-66-b) [V1-68-C](../reviews/66-78.md#v1-68-c) [V1-36-D](../reviews/27-39.md#v1-36-d)

Push Relay exposed admission without a caller receipt lookup. A crash after provider acceptance could hide the outcome and enable duplicate delivery after retention expired.

**Replay** — Admit an alert, then interrupt a fake provider response. Reopen after 24 hours. Preserve the unknown outcome without resending. Revoke the original device before a delayed withdrawal. Send nothing to a replacement pairing. The underlying Request stays visible until an authorized Command is recorded.

### INT-29

[Evidence L205-L214](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-aiur-v1-component-review/audit/60-78.json#L205-L214) · Owner [V1-70-B](../reviews/66-78.md#v1-70-b) · Affected [V1-15-D](../reviews/14-26.md#v1-15-d) [V1-48-C](../reviews/40-52.md#v1-48-c) [V1-77-A](../reviews/66-78.md#v1-77-a)

The mobile scaffold showed a label only. No device result established that a lost Command response could survive browser suspension and an account switch.

**Replay** — In a narrow browser, suspend immediately after confirmation on P. Restore as a different user viewing the same Request number in Q. Reveal no cached P content. Restore the original authorized user and recover one P receipt without resubmission. Record an untested physical phone separately.

### INT-30

[Evidence L225-L231](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-aiur-v1-component-review/audit/60-78.json#L225-L231) · Owner [V1-71-B](../reviews/66-78.md#v1-71-b) · Affected [V1-68-C](../reviews/66-78.md#v1-68-c) [V1-70-A](../reviews/66-78.md#v1-70-a) [V1-15-C](../reviews/14-26.md#v1-15-c)

The watch proposal lacked an implemented handoff. An old mirrored alert could open the wrong project or a superseded Request on a newly selected gateway.

**Replay** — Mirror A’s revision 4 as an opaque reference. Switch the phone to B with the same number. Revise A while disconnected. Reconnect and require a fresh authorized review of A or an explicit refusal. Revoke the phone and repeat. Expect zero Commands from either stale link.

### INT-31

[Evidence L244-L250](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-aiur-v1-component-review/audit/60-78.json#L244-L250) · Owner [V1-72-C](../reviews/66-78.md#v1-72-c) · Affected [V1-74-B](../reviews/66-78.md#v1-74-b) [V1-60-A](../reviews/53-65.md#v1-60-a) [V1-75-B](../reviews/66-78.md#v1-75-b)

The audit identified a risk that a provider may revise text labeled final. Treating early words as settled could replace a correction or direct a response to the wrong project.

**Replay** — Inject a provisional project name, an apparent final, a manual correction and a different committed phrase. Flush twice. Preserve the correction in the same editable draft, with zero sends. Confirm the corrected choice explicitly, interrupt the reply and recover one receipt for its Request revision.

### INT-32

[Evidence L263-L269](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/2026-12-15-aiur-v1-component-review/audit/60-78.json#L263-L269) · Owner [V1-73-C](../reviews/66-78.md#v1-73-c) · Affected [V1-74-B](../reviews/66-78.md#v1-74-b) [V1-75-C](../reviews/66-78.md#v1-75-c)

Saved narration and live playback used separate paths. The common interface could start synthesis but could not establish completion or whether a stopped provider continued incurring charges.

**Replay** — Interrupt A during playback and while replacing a saved file. Drop the provider’s cancellation acknowledgment, start B and deliver delayed A frames. Hear only B after the stop. Mark upstream cancellation unknown and retain the earlier complete file. The typed conversation must remain usable.

### INT-33

[Evidence L46-L59](https://github.com/aiur-team/aiur/blob/661faa30fdba78d8bb96a9dc9ceb3ee39ed0d276/docs/research/streamdeck-end-to-end-proof.md#L46-L59) · Owner [V1-76-C](../reviews/66-78.md#v1-76-c) · Affected [V1-39-D](../reviews/27-39.md#v1-39-d) [V1-77-A](../reviews/66-78.md#v1-77-a)

The Stream Deck fixture compared different data sources before a fleet update and used fixed dashboard meters. The headless run could not establish live agreement.

**Replay** — Compare emulator, CLI and dashboard observations using one fleet generation. Change membership and wait for matching sources before comparing values. A fixed dashboard meter cannot pass a live comparison. Record unavailable hardware as unverified even if all emulator cases pass.
