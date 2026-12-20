# From a prompt to a verified result

**V1 design proposal · 20 December 2026.** A creator dictates “Why is the preview waiting?” and attaches a screenshot. The screen includes a button labelled “Resume”. Read the current build status and explain the wait. Leave the build alone. A useful answer can finish the entire task.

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

**Which result would satisfy the user?** The agent chooses the smallest useful action for each independent part. [Discovery #9220](../components/BO-42.md#v1-42-b) can locate a guide. [Capability Routing #9134](../components/BO-20.md#v1-20-a) checks whether the selected session can perform that operation on the intended target. Both steps are read-only. Skip discovery for an obvious direct answer.

1. Start with the current authorized observation, source file or project guidance that can settle the question. Distinguish a screenshot of an earlier build from the live state. Say when evidence is old or incomplete.
2. For related or overlapping work, search the scoped tracker, branches, PRs and prior decisions. Include [active agents, planned outputs and existing results](HANDOFFS.md#what-the-worker-sees-first) across authorized machines. A restricted or offline source leaves coverage unknown. Recheck ownership before changing shared work.
3. Use [Research Spike #9269](../components/BO-55.md#v1-55-a) only if a consequential uncertainty survives direct lookup. Bound the question, sources and time. Return the finding or the missing evidence. A research request alone authorizes no product change.
4. **Surface the material decision now.** Before scheduling dependent work, show the relevant evidence, a recommendation, the tradeoff, what would wait and what can continue. Reuse a current decision. Skip trivial questions. For a safe reversible default, allow feedback without a hold. When the user’s choice is required, open a [Request](REQUEST.md) and hold only that effect.

For example, show both new-game mockups and recommend the one with a larger play target. A design Command can release the chosen prototype. It gives no authority to publish. A mockup revision can invalidate that choice while an independent sound check continues. [Walk through the review](HARNESS.md#decide-while-it-can-change-the-plan).

In a separate case, one worker already owns combat hit detection. A new sound request can reuse that signal. Tell the audio worker what is available, test the sound independently and wait only for the missing integration. [Request Intake #9088](../components/BO-08.md#v1-08-a) compares work when a ticket change is under consideration. A matching ticket can also answer the question without any edit.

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

For authorized delivery, check [proof for the actual head](../components/BO-10.md#v1-10-a), [review policy](../components/BO-14.md#v1-14-c) and [landing on the intended target](../components/BO-11.md#v1-11-c). Claim publication only after the [registry confirms the artifact](../components/BO-43.md#v1-43-b). Claim deployment only after the [target confirms the intended build](../components/BO-57.md#v1-57-a). Report missing evidence at the relevant boundary.

## Why keep this in the guide?

The [existing directory](../components/BO-42.md#interfaces) finds an operation. The [intake proposal](../components/BO-08.md#interfaces) chooses among ticket changes. Forcing every question through either would add work to a direct reply. A central classifier would also duplicate decisions about operations that each host already advertises. Keep the choice with the agent and reuse the owners’ checks. Reconsider shared code only if two independent clients repeatedly make the same unsafe choice and a small common check prevents it.

Keep [private answer delivery #9351](../launch/PRIORITIES.md#outside-the-baseline) outside the 285-ticket baseline. A dedicated consumer would need an authorized private channel and enforced budget. The direct answer path adds no shared service.

### Counterexamples for the existing briefs

- [Editor #9288](../components/BO-60.md#v1-60-c) and [session checks #9135](../components/BO-20.md#v1-20-b) cover the opening example. Replace the image after submission or switch to a text-only session. Preserve the original scope and identify missing evidence. Expect zero Commands or machine controls.
- [Directory #9222](../components/BO-42.md#v1-42-d) can compare “explain the pause” with “pause this project” using only supplied operation descriptions. Require different effects and different evidence. Discovery invokes neither operation. For the two-part example, preserve both intended results even if one route is unavailable.

These examples refine the proposed guidance. They add no activation, dependency or mandatory comparison run.
