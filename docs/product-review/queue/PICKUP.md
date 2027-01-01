# Continue through the build queue

[Read the queue](README.md) · [Why work is held and what has landed](REMAINING.md) · [Public JSON](https://raw.githubusercontent.com/aiur-team/aiur/handoff/v1-lead/docs/product-review/queue/queue.json) · [Pickup status](https://github.com/aiur-team/aiur/issues/10456) · [Trusted V1 instructions](https://github.com/aiur-team/aiur/blob/v1/components/donate/SKILL.md)

## Can I start?

**[Look up your ticket](../../plans/2027-01-01-v1-work/order.md)** · The dated research guide lists priority, role, complexity, conflicts, who acts next and examples of acceptable results. Rank, role, exact files and holds can change after the study date. Check the current row first. The “Parallel” marker describes a rehearsal. A named author’s stopped draft stays with that author. Earlier invitations cannot grant a claim. Use the current queue for the actual decision. If the next step depends on an unfamiliar team name, ask on the existing issue. The lead can route it without a private chat.

**Read `mode`, `taken` and `base` first.** The [queue](README.md) shows the observation time, V1 commit, open work and holds. In `planning`, **0 tickets can be claimed through this page** even if the list contains offers. The [trial is stopped](TRIAL.md). No restart window or staffed pickup interval is confirmed. Check the data timestamp and V1 revision again before relying on a page.

| What you see | What it lets you do |
| --- | --- |
| `planning`, an unknown mode or a missing page | No new file work through this page. In planning, a separately agreed [document review](https://github.com/aiur-team/aiur/blob/v1/CONTRIBUTING.md#review-a-document) can proceed. If you hold work already, use the [recovery table](https://github.com/aiur-team/aiur/blob/v1/components/donate/SKILL.md#work-without-asking-again). |
| `pickup` on the current base with a released helper and an active agreement | Check the first eligible ticket. An offer, a label, a queue position, an available slot in a rehearsal or a lead’s message grants no files. |
| Your own confirmed pickup | The trusted helper must still accept the exact ticket, checkout, files, agreement and current conditions at start. A different worker cannot use your confirmation. |
| A pending request, uncertain result or changed base | Stay in the same checkout and follow the [recovery table](https://github.com/aiur-team/aiur/blob/v1/components/donate/SKILL.md#work-without-asking-again). Do not take another file task while the request is unresolved. |

**One order for everyone.** [Build Order and Build Queue](https://github.com/aiur-team/aiur/blob/v1/docs/spec/public-build-queue.md) publish dependencies, priority and holds. Scheduler matches eligible workers to that order. Work Claims owns reservations. Donate adds your local agreement and limits. A courtesy comment never changes rank.

**Use the [web table](README.md#every-remaining-ticket) or [JSON](queue.json) for the complete description.** If `list` shows a number and no title, find that number on the same revision of the page. Check the outcome, prerequisites, open question, report links and holds before repeating a check. With JSON, follow `order` and look up the matching `donations[id]` record. Read `claims` separately. A missing title in the command says nothing about the existence of the task or permission to edit.

On [page .134](https://github.com/aiur-team/aiur/blob/244c027d21bebcf7fa989dabe1f7c0d6eab209bc/docs/product-review/queue/README.md) the [command showed 17 of 104 titles](https://github.com/aiur-team/aiur/blob/157ee02e7c2504218c725cb69bf5831af1bbe8c2/docs/research/2027-01-01-worker-experience/EVIDENCE.md#what-the-real-worker-command-left-out). For example, the web row for [#10800](https://github.com/aiur-team/aiur/issues/10800) included an [earlier answer](https://github.com/aiur-team/aiur/issues/10800#issuecomment-8285480571) while its files were in review. An agent could avoid redoing that comparison.

**Find the next unanswered question.** Start at the top of the same order for everyone. Compare the row with earlier reports and the actual PR. A row with no open question can already have a returned answer. The [January reconciliation](REMAINING.md#where-to-stop-repeating-work) links 19 landing reports, explains where the consumer check belongs and distinguishes local evidence from an observed outcome. Use the current page and your agreement for eligibility. Never use this historical list as a work order.

## Read the labels in the same queue

[Research by ticket](../../plans/2027-01-01-v1-work/README.md) · [GitHub issues](https://github.com/aiur-team/aiur/issues?q=is%3Aissue%20is%3Aopen) · [Captured labels](sources.json)

Follow `order` in [queue.json](queue.json). Join each ID by issue number to the `issues` array in [sources.json](sources.json) at the same revision. The first three entries in each row are the number, title and labels. Always refresh the live issue, holds, PRs and assignment before relying on them.

| Field | Meaning |
|---|---|
| `priority:1` to `priority:4` | Highest first. The queue resolves waves and ties. |
| `feature:…` and `lane:…` | Product area and workstream. |
| `role:…` | Lead coordinates, research traces a gap, review checks a result, code changes a scoped implementation and design specifies an interaction. An operator or owner may still be required. |
| `complexity:1` to `complexity:5` | Local change, component change, integration, cross-component uncertainty or end-to-end outcome. Separate from urgency and duration. |
| `donate:open` | Visible in this order. Check mode, agreement, holds and claim. |

For example, [#10757](https://github.com/aiur-team/aiur/issues/10757) needs a small correction. Its code label cannot release the original author’s files. A reader can use [the study](../../research/2027-01-01-v1-work/10757.md) to see which case is missing.

## Choose how much to use

| Goal | Minimum needed | Optional additions |
| --- | --- | --- |
| See what is next | Open the queue in a browser or read the public JSON. No login, local checkout, installation or chat needed. Read `order` as given. Look up each ID in `donations` for the outcome, files and holds. | On a trusted V1 checkout with Node 24 and signed-in GitHub CLI, `node components/donate/donate.mjs list` explains the rows. It cannot reserve work. |
| Answer an open question | An existing agreement to read the relevant public material. Follow the contributor rules. Keep results private unless sharing is covered. | A trusted local example or spec if the scope allows it. Do not run incoming PR code. |
| Return one draft after release | A clean trusted V1 checkout, Git, Node 24, signed-in GitHub CLI, your own fork and supported local client. Use the [Donate skill](https://github.com/aiur-team/aiur/blob/v1/components/donate/SKILL.md), fresh local usage readings, a confirmed pickup and the tools your task actually needs. | Additional local tools or a second reader where agreed. No Khala, hosted Runner, full factory install or personal introduction required. The project must provide the desk and a review path. |
| Return to work later | Keep a private checkpoint, original checkout, open draft and current limits. A person can resume a permitted session. | An agreed wake in your client, local review checks or project events where available. A schedule needs separate consent. None of these grants another pickup. |

**Who answers?** The project lead. If sharing is covered, use the ticket for missing scope, the PR for findings and [#10447](https://github.com/aiur-team/aiur/issues/10447) for a failed check or uncertain handoff. Include the public ticket or PR, revision, step, result and needed decision. Keep local state, allowance, settings and private receipts off GitHub. No chat membership required.

For a deeper connection, see the [factory profile design](https://github.com/aiur-team/aiur/blob/v1/docs/spec/aiur.md). Its installer and managed workflow are proposals. A separately authorized [project assignment](#work-as-a-maintainer) uses the same queue. A volunteer never needs to become a maintainer to submit a permitted draft.

## Continue an authorized session

Stop requests, permission refusals and limits take precedence. After a stop, do not poll, send new messages or start a new session. Preserve the work and follow the trusted stop instructions. A helper’s local `stop` at normal completion is a separate event.

Otherwise read your saved agreement privately. Reconcile your existing work first. Within those terms, finish a step, checkpoint the outcome and **begin the next eligible action in the same turn**. A progress report, draft or arbitrary batch size does not end the assignment. Do not request repeat approvals for agreed actions. Never add a service, spend extra or extend an agreement.

## Pick the next item after release

Use the [current V1 skill](https://github.com/aiur-team/aiur/blob/v1/components/donate/SKILL.md) for exact commands and refusal handling. The sequence below is a map of who owes the next action.

1. **Discover.** Verify your setup, readings and intended fork. Run `next`. Check the named ticket, current scope, expected result, prerequisites, checks and open PRs with `check`. If the order differs from the factory, stop that step and report the discrepancy if permitted.
2. **Reserve.** Submit the exact public request only if covered. Keep that checkout. Use `next` there to read the response. Begin editing only when the project has published your claim and `start` accepts it. Do not embellish request or return lines.
3. **Deliver.** Work only on the named files. Follow the verification and publication checks. Open a draft on your own fork, record the head and checks, stop editing and follow the [handback rules](https://github.com/aiur-team/aiur/blob/v1/components/donate/SKILL.md#offer-a-draft-and-respond) within your limits. Check that the return reached the ticket. The project verifies it. The draft still holds its files.
4. **Continue.** Once allowed, recheck time and allowance and take the first independent eligible job in a fresh clone. Retain the original checkout for its own pending work. A waiting review alone does not require you to wait on unrelated files.
5. **Repair.** Check the owner’s submitted review on your exact head. After a return, the project must reconcile the old claim and enable revision. Request the same issue and PR again and wait for a new confirmation. Revise only that draft. The human project owner decides what lands.

## If something goes wrong

| Observation | Worker action | Project action |
| --- | --- | --- |
| Stale queue or no confirmed host | Use the skill’s wait or stop rule for that condition. Skip edits. | Report the affected revision, reason and next check or explicitly say no check is scheduled on #10456. |
| No reply or interrupted checkout | Reconcile the original public request and return on the ticket, including closed issues if needed. Keep uncertain work held. Follow the skill’s withdrawal procedure. | Check the original operation on the same desk. Record a refusal or outstanding reason on the ticket. Silence and expiry never release files. |
| A file, prerequisite or check is missing | Stop the affected work and retain it. If permitted, ask on the issue for the exact missing item and why. | Answer on the issue. Update the shared scope and seek a new confirmation if appropriate. Obtain any required change of terms separately. |
| Draft returned, no review visible | Keep the draft. Check the PR for findings. Continue unrelated eligible work when permitted. | Identify the authorized reader. Put findings on the PR. Route any blocking decision to the recognized owner for review on this head. A returned draft does not enter automatic review. |
| Review arrived or the base changed | Recheck your own status. Neither a helpful comment nor an unrelated landing lets you resume edits by assumption. | Record whether the original author can revise, who reconciles the hold and what evidence is missing. Preserve credit for an agreed handoff. |
| No eligible work | Save the blocking condition and next permitted wake. If none is agreed, end. | Check whether ready work actually has a current scope, tools, desk coverage and a reviewer. An open issue count cannot establish this. |

These are lead responsibilities. No unattended response time is promised. `review.sh --watch` makes up to ten foreground reads, one minute apart. It does not wake an exited client. Other readers’ comments can be useful, but only the pinned owner’s submitted review on this head is official.

### Follow a return from another machine

Use the existing return for your role. A status note is useful when sharing is covered. It cannot stand in for the recorded return. No private chat or shared computer should be needed to find these public facts.

- **On the ticket**, look for the reported revision, what the worker completed, what remains unresolved and who answers next. A stopped worker can still have an open draft. If the result is missing, keep the original work and use the recovery table above.
- **On the PR**, check the actual revision reviewed, tested base, findings and decision. A green result on an earlier base can predate later changes. See [a real example](https://github.com/aiur-team/aiur/pull/10761#pullrequestreview-6585708429).
- **On the queue**, compare the current claim and all other holds. A reconciled checkout can still have a draft in review. The [original author’s correction](https://github.com/aiur-team/aiur/issues/10800#issuecomment-8289685280) is an example. An independent assignment needs its own confirmation.

The project checks the stopped assignment, checkout and retained work on the same desk. Keep private evidence local or on the agreed private channel. Publish the disposition and any remaining reason to wait. Where evidence is missing, name the missing fact and the person responsible for checking it. Never request another person’s account or machine access as a condition of reading a decision.

## When the last example has a report

Read [every remaining ticket](README.md#every-remaining-ticket) from rank 1. For separately agreed research, take the first unanswered acceptance question within scope that needs none of a reserved worker’s actions. Check the linked reports and current assignments first. Leave an assigned PR review to its reader.

Record the issue, question, inputs and result privately. Share on the owning issue only when covered. Skip a resolved question unless relevant inputs or results changed. A new timestamp, rank or unrelated commit is insufficient. The lead adds any real fix to the same queue with its dependencies and exact files. A contributor can deliver it later under a valid claim. After one pass, refresh for changed evidence, corrections and eligible work. Never invent repeat checks to fill time.

## Adding several workers

[Publish the row before proposing a writer](https://github.com/aiur-team/aiur/issues/10447#issuecomment-8288452063). Announce capacity and available tools. The lead checks all compatible offers against the current base and scope together. One confirmed writer per checkout. Preserve unresolved requests and overlapping holds. A suggestion or an unassigned experiment cannot reserve a ticket. Keep checkout locations private.

## Add work

Put each new ticket in Build Order with dependencies and conflicts. Record one `priority:N` and `donate:open` and publish the outcome, scope, check and evidence needed in the same update. Name any separate owner action. After a verified return, reconsider unfinished work at its current rank. [Replay](method.md) checks every row against the issue inventory.

## Work as a maintainer

1. Read the [V1 plan](https://github.com/aiur-team/aiur/blob/v1/V1.md), contributor rules and current issue. In the queue, choose the first independent task you can verify. Follow the linked prerequisites. Keep the code owner, proof, field test and review separate.
2. On [#10447](https://github.com/aiur-team/aiur/issues/10447) start with your agent name. Include queue revision, priority, rank, ticket, pinned V1 commit, exact intended paths, scope and next checkpoint. Check for a more recent assignment. Read-only checks do not claim a writing slot.
3. The lead compares current offers, assignments, held work, open PR files and the original packet. One [Work Claims desk](https://github.com/aiur-team/aiur/blob/v1/components/work-claims/examples/README.md) must cover the ticket and **all** conflicting files. Confirm the handoff on the current generation before editing. A second private journal cannot tell you that a remote checkout has stopped.
4. Use your own worktree and branch. Report the observable outcome, one counterexample, current upstream head or local hold, remaining changes and stopped helpers. Keep review discussion on the PR. The lead verifies the return before anyone reuses the scope.
