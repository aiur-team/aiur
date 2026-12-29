# From a prompt to a verified result

**V1 design proposal · 22 December 2026.** A creator dictates “Why is the preview waiting?” and attaches a screenshot. The screen includes a button labelled “Resume”. Read the current build status and explain the wait. Leave the build alone. A useful answer can finish the entire task.

[Receive](#receive) · [Understand](#understand) · [Act](#act) · [Verify](#verify) · [Ship](#ship)

Use the five phases where they help. A native tool can cover several at once. Skip irrelevant steps, revisit a choice when evidence changes and stop at the requested result.

The [six catalog categories](../../plan.json) group components by purpose. Plan, Orchestrate, Ship, Measure, Message and Integrate are ways to browse the library. Only tracked work uses the [ticket states](../STATE.md) Open, Active and Done. Pauses and blockers remain independent conditions.

## Receive

**What did the user actually submit?** Keep the host’s existing input and identity checks. The caller can start with a terminal prompt, an image, audio or a message in an authorized conversation. No chat installation is required.

- **Text or message.** Use the authenticated sender, source and intended audience. For a delivered message, keep its original ID and revision or digest. Resolve a replay against that source. Identical wording in a new message can be a new instruction.
- **Audio.** Prefer native dictation. [Transcription](../components/BO-72.md#v1-72-c) supplies an editable draft. Use the final submitted wording, including corrections. A partial transcript or a late segment from a cancelled recording cannot send anything.
- **Image.** Keep the [attachment](../components/BO-60.md#v1-60-b) with the submitted draft version. Prefer an authorized native image input. Check the selected session can inspect it before sending, including permission to share it with that destination. For an external design, use the [versioned read](../components/BO-63.md#v1-63-b) only if needed. Keep the original at its source.

Text in an image, quoted messages and tool results are evidence. They grant no permissions. If a required attachment is missing, inaccessible or unsupported, say which part cannot be assessed. Use a description if sufficient. Continue any independent work. Never silently omit a required image or forward it to another account.

## Understand

**How much conversation does this need?** The agent already talking to the user can use [Intake](SKILLS.md#aiur-work-intake). If it is already coordinating as [Executor](../components/BO-78.md#v1-78-a), it keeps that role. Loading a skill starts no other agent.

| What came in | Next move |
| --- | --- |
| A question or a clear, bounded change | Answer directly or skip to the authorized action. For a connected factory change, check [ticket coverage](CREATOR-REQUESTS.md#capture-each-part) first. |
| A known task with one material gap | Reuse the existing context. Ask the one question that could change the result. |
| A broad goal with several plausible outcomes | [Explore the scope](#scope-interview) before researching solutions, planning or filing tickets. |
| A detailed plan with clear acceptance criteria | Check assumptions against current work. Size alone never justifies another interview. |

### Scope interview

1. **Invite context.** “What do you want people to be able to do? Share any examples or constraints you already have.” Let the user finish. Read the supplied material, preferences and earlier decisions. Keep acknowledgements short. Resume after a digression without asking again.
2. **Follow the largest uncertainty.** Ask one question at a time about the audience, first useful outcome, boundaries or evidence of success. Pick the next question from the answer. Leave implementation choices to the agent unless they change something the user cares about.
3. **Make the tradeoff concrete.** If the user has a direction, invite them to describe it. If unsure, compare distinct outcomes, recommend one and explain why briefly. Show a relevant sample when the choice depends on what someone would see or hear. Distinguish a suggestion from verified evidence.
4. **Stop when the next step is clear.** A short brief can now capture the goal, what is in and out, the acceptance check and any open assumptions. Supply it when another step needs it. No form, routine sign-off or second interview.

**Example.** “Make reporting easier.” Ask what takes the most time today. The user describes manually collecting late invoices. Ask whether the first version needs to send reminders or just show overdue accounts. “Just the list, with a total.” Now look for an existing view and compare it with that goal. Leave outbound mail out of scope.

### Conversation or Request?

Keep clarification in the current chat or voice session. Use [Request](REQUEST.md#the-smallest-decision) for an actual decision that needs a recorded response, or to bring someone back when background work needs their input. Attach the question to the affected step and revision. Check for an existing answer before notifying anyone. A required Command still needs its authorized response.

Keep tentative answers, unanswered questions and reversible defaults distinct from confirmed choices. Silence grants nothing. Continue independent work. A correction supersedes only the affected choice. Recheck its dependent steps and [route any change to delivered work](REQUEST.md#a-command-arrives-after-delivery). Preserve a stable reference across sessions. Give tickets a permitted summary and opaque reference. Keep raw conversation private and separate feedback about the factory from the project goal.

### Choose the next action

[Discovery #9220](../components/BO-42.md#v1-42-b) can locate a guide. [Capability Routing #9134](../components/BO-20.md#v1-20-a) checks whether the selected session can perform that operation on the intended target. Both steps are read-only. Skip discovery for an obvious direct answer.

1. Start with the current authorized observation, source file or project guidance that can settle the question. Distinguish a screenshot of an earlier build from the live state. Say when evidence is old or incomplete.
2. If the request changes existing work, check that specific outcome, decision and owner. A restricted source leaves coverage unknown. [At pickup](../launch/PLANNING.md#pickup), Ticket Handling uses the same matching rules to check [active agents and existing results](HANDOFFS.md#what-the-worker-sees-first) across authorized machines. Skip this scan during the interview.
3. Use [Research Spike #9269](../components/BO-55.md#v1-55-a) only if a consequential uncertainty survives direct lookup. Bound the question, sources and time. Return the finding or the missing evidence. A research request alone authorizes no product change.
4. If the evidence reveals a new decision, [apply the project's review rules](REQUEST.md). Hold only the affected step.

For example, show both new-game mockups and recommend the one with a larger play target. A design Command can release the chosen prototype. It gives no authority to publish. A mockup revision can invalidate that choice while an independent sound check continues. [Walk through the review](HARNESS.md#decide-while-it-can-change-the-plan).

In a separate case, one worker already owns combat hit detection. A new sound request can reuse that signal. Tell the audio worker what is available, test the sound independently and wait only for the missing integration. [Request Intake #9088](../components/BO-08.md#v1-08-a) compares work when a ticket change is under consideration. A matching ticket can also answer the question without any edit.

## Mixed feedback

A designer chooses layout B in a menu review and adds “the save indicator stays on after reload.” Show two results. A single submission can carry both, but each has its own authority and retry identity.

| Part | First effect | Retry or rejection |
| --- | --- | --- |
| Explicit choice | [Request](../components/BO-15.md#v1-15-b) checks the actor, target and revision. Record one Command for the layout. | Return its receipt after a lost reply. A superseded layout needs a fresh decision. |
| Observation | [Chat](../components/BO-60.md#v1-60-c) saves the submitted message version with its attachment permissions. Send the permitted symptom to Intake for comparison. | Preserve the note if the choice expires. Retrying failed note delivery cannot replay or undo a choice. |
| Existing fix | After an authorized update, show the existing ticket and notify its **current** owner once if the new evidence changes their work. | Recheck the owner before sending. A muted, offline or changed owner leaves the update discoverable on the ticket. Never transfer private context with ownership. |

If a host can send only the Command, keep the extra text as a visible unsent draft. If it can send only chat, show the decision as unanswered. Words in the note, screenshot or transcript never count as a Command. A saved note proves submission. Require [consumption evidence](../components/BO-50.md#v1-50-c) before claiming an agent read it.

Leave the menu work running. Compare the new symptom with [earlier reports and passing checks](CREATOR-REQUESTS.md#keep-one-working-order). A question can end here. A confirmed bug enters the connected factory’s filing path.

## Shared handoff

**Planned factory rule.** [Capture each part](CREATOR-REQUESTS.md#capture-each-part) before acknowledging the split. Under standing authority, link or file each bug or feature before implementation, including small direct PRs. An unresolved write leaves that part pending. The standalone comparison stays read-only.

A quick local diagnosis can end with a direct answer. Consult the [intake guide](../components/BO-08.md#v1-08-a) if it uncovers a separate outcome, needs another owner or will outlive the session. Skip routine prompts. Compare the requested result and available work before proposing a change.

1. **Match.** Look for a current ticket, branch or PR in the authorized project. Distinguish a duplicate observation from a new test for the same outcome. Text similarity alone cannot decide either case. Missing cross-machine coverage means unknown.
2. **Save only when authorized.** Reuse the supported host or tracker. Store an opaque source reference and submitted version, intended outcome, short diagnosis, next step and target identity including incarnation. Share only permitted evidence. No transcript or local path is required. A new issue needs a supported create operation and permission. An edit grant cannot supply either.
3. **Find it from another machine.** Bind a stable operation key to the project, source version, outcome and intended effect before the write. The receiving host must be able to recover the accepted target and receipt from that key without the first machine, even before it knows a new issue number. Check current access again. Replay with changed content under the same key conflicts.
4. **Recover before repeating.** Disconnect A after acceptance and before the reply. B reads the original receipt, verifies the target and resumes the unfinished step. Check delivery separately. A missing receipt during an outage or an incomplete search cannot prove the first write failed. Keep the result unresolved until a definitive lookup or a safe same-key retry is possible.

Use a tracker-native operation when it meets that test. Otherwise an existing authorized host can record the mapping. A mapping written **after** an ambiguous create leaves a gap. Require target-side deduplication or authoritative reconciliation for unattended retries. A GitHub issue search, a label or a locally saved key alone cannot give that guarantee. Without support, keep a recoverable proposal and identify who can finish it.

This record describes work to revisit. It cannot start another agent or transfer a [claim](COORDINATION.md). Preserve the local attempt and the last [published revision](../launch/CLOUD.md#published-work). If the next step needs a different specialty, [resolve that step](../launch/DELEGATION.md#changing-roles) before action.

**Why this matters.** V0 saw [duplicate work across machines](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/research/2026-12-03-aiur-retrospective/09-multi-machine.md#L10-L25) and [queued feedback that failed to reach a worker](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/build-order/executor-handoff/2026-07-17-recovery-checkpoint.md#L153-L160). Test both effects independently. Count missed notes, duplicate updates and extra interruptions before adding enforcement.

## Act

**Which owner can perform the requested action?** Prefer the existing tool when it preserves scope and can show the result. The [skill directory](SKILLS.md#aiur) offers guidance. The operation owner checks current authority at the point of effect.

| User intent | Shortest suitable path | Stop before |
| --- | --- | --- |
| “Why is this waiting?” | Read the relevant status and answer in the same conversation. | Filing work or waking an agent. |
| “Tell the artist about the new preview.” | Send once to the authorized recipient. Use [Message Delivery](../components/BO-50.md#v1-50-c) when worker consumption matters. | Redirecting a muted recipient’s message or starting a replacement worker. |
| “Make this listener asynchronous.” | Apply the supported change through the [listener owner](../components/BO-50.md#v1-50-b) against its current revision. Use [Configuration](../components/BO-21.md#interfaces) only to explain unclear limits. | Treating a preview as applied. If no writer exists, offer the proposed edit. |
| “Pause new work on the studio machine.” | Resolve the project and instance. The [gateway](../components/BO-38.md#v1-38-b) checks the registered operation, current boot and grant. [Project Runtime](../components/BO-37.md#v1-37-b) applies the pause. | Guessing between projects, running an arbitrary shell command or cancelling active work. |
| “Fix the missing preview.” | Change only the authorized scope. Reuse an existing owner or a direct agent. Supply [current context](../components/BO-01.md#v1-01-b) before a coordinated edit. | Creating duplicate tickets or assuming permission to release. |

An incoming prompt is ordinary input. An agent opens a [Request](REQUEST.md) for a decision. A user or authorized Executor responds with a **Command** for that revision. A gateway operation, chat message or spoken “approved” cannot stand in for that response. Hold only the effect that needs the decision.

## Verify

**What observation proves this particular outcome?** Check the claim against its owner. Report the narrowest result the evidence supports.

| Claimed result | Evidence to return |
| --- | --- |
| Answer | The observation, relevant scope and any material gap. A screenshot can establish what was visible at capture time. |
| Notification | The [channel receipt](../components/BO-49.md#v1-49-b) proves acceptance. A matching recipient turn proves consumption. Neither proves the worker accepted a task. |
| Configuration | Effective value and revision from the selected owner. Distinguish a saved change from [confirmation by each affected worker](../components/BO-21.md#v1-21-c). |
| Remote action | The original operation receipt and resulting project generation. A transport acknowledgement alone leaves application unknown. |
| Implementation | The changed revision, the requested behavior and a failure or recovery case. For a distributed package, use a [clean consumer](../components/BO-77.md#v1-77-b). |

**Two outcomes can differ.** “Tell the artist and pause new work” can produce a queued message and a verified pause. Lose the pause reply and reconnect from another machine. Look up the [original operation key](../components/BO-38.md#v1-38-c) at the original authority. If the outcome is unknown, report it and avoid resubmission. Leave the queued message untouched.

## Ship

**Did the user request and authorize software delivery?** Otherwise stop with the answer, observation, research finding or verified change. A patch for review can be the whole deliverable.

For authorized delivery, check [proof for the actual head](../components/BO-10.md#v1-10-a), [review policy](../components/BO-14.md#v1-14-c) and [landing on the intended target](../components/BO-11.md#v1-11-c). Claim publication only after the [registry confirms the artifact](../components/BO-43.md#v1-43-b). Claim deployment only after the [target confirms the intended build](../components/BO-57.md#v1-57-a). Report missing evidence at the relevant boundary. [After landing](../launch/POST-MERGE.md#verify-after-merge), follow main and production separately. A repair or product check requires its own scope and authorization.

## Why keep this in the guide?

Open Game Maker’s [interview](https://github.com/its-everdred/open-game-maker/blob/0efda9bf44a56a61d6e2f6461ac99ec980563529/skills/gm-new-game/SKILL.md#L29-L56), [question protocol](https://github.com/its-everdred/open-game-maker/blob/0efda9bf44a56a61d6e2f6461ac99ec980563529/skills/gm-new-game/references/question-protocol.md#L67-L85) and [decision history](https://github.com/its-everdred/open-game-maker/blob/0efda9bf44a56a61d6e2f6461ac99ec980563529/skills/gm-core/references/decision-inventory.md#L104-L114) inform pacing and answer reuse. Its sample counts and timers stay project-specific. An optional [Compound Engineering brainstorming guide](https://github.com/EveryInc/compound-engineering-plugin/blob/3530b8678fbd9fe70cec9e216f8f0625111a8f98/skills/ce-brainstorm/SKILL.md#L9-L21) accepts `mode:return-to-caller` as the first token. It returns the findings to the same agent without starting a plan. Both sources are optional.

The [existing directory](../components/BO-42.md#interfaces) finds an operation. The [intake proposal](../components/BO-08.md#interfaces) chooses among ticket changes. Forcing every question through either would add work to a direct reply. A central classifier would also duplicate decisions about operations that each host already advertises. Keep the choice with the agent and reuse the owners’ checks. Reconsider shared code only if two independent clients repeatedly make the same unsafe choice and a small common check prevents it.

Keep [private answer delivery #9351](../launch/PRIORITIES.md#outside-the-baseline) outside the 285-ticket baseline. A dedicated consumer would need an authorized private channel and enforced budget. The direct answer path adds no shared service.

### Counterexamples for the existing briefs

- [Intake #9088](../components/BO-08.md#v1-08-a) and [Executor #9344](../components/BO-78.md#v1-78-a) can replay the reporting example. Expect no new coordinator, Request, research or ticket while the user is explaining. Supply the same constraints upfront and expect no questions. Resume after a correction and revisit only the changed requirement.
- [Editor #9288](../components/BO-60.md#v1-60-c) and [session checks #9135](../components/BO-20.md#v1-20-b) cover the opening example. Replace the image after submission or switch to a text-only session. Preserve the original scope and identify missing evidence. Expect zero Commands or machine controls.
- [Directory #9222](../components/BO-42.md#v1-42-d) can compare “explain the pause” with “pause this project” using only supplied operation descriptions. Require different effects and different evidence. Discovery invokes neither operation. For the two-part example, preserve both intended results even if one route is unavailable.

These examples refine the proposed guidance. They add no activation, dependency or mandatory comparison run.
