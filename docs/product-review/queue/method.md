# How the queue was built

[Queue](README.md) · [Machine-readable queue](queue.json) · [Inputs](sources.json) · [Owner decisions](work.txt) · [Return files](scopes.json) · [Potential overlaps](conflicts.json) · [Checker](replay.mjs)

This snapshot joins three sources. GitHub records open issues, labels, native blockers, assignee counts and PR revisions. The [original order](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/ORDER.md) and [landing evidence](../rank/README.md) account for all 285 original tasks. A lead decision for each open ticket describes the next result, team role, hold or current work and any outstanding integration inputs. The issue and its newest comments remain the authority for scope.

**Priority** comes from an existing GitHub priority when present. The lead sets the remainder. P1 doubles down on the first real run, rejoining interrupted work, one writer per scope and proving the consumer path. P2 covers integration, verification and regressions. P3 covers supporting tools and site work. P4 includes deferred clients, fleet acceptance, older maintenance and several original downstream tickets whose existing priority is retained. The same priority can span waves. Original rank is shown separately.

**Build Order** calculates dependency waves, checks cycles and returns pairs that need coordination. The plan adds integration prerequisites to the remaining original edges. Those additions refer to the next acceptance outcome. They do not modify the original graph, authorize launch or stop independent research. The [January plan](https://github.com/aiur-team/aiur/issues/10291) and [caller audit](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-30-readiness/FACTORY.md) distinguish a deployed result from a passing local check.

**Build Queue** checks a complete proposed order and reads it back from a pinned local snapshot. The coverage reader compares it to a separately enumerated set of open GitHub tickets. The rehearsal deliberately drops every row, one at a time, and requires exactly the right omission each time. It also tests an incomplete page and an old queue revision. There is no historical idle-time claim. The snapshot uses the observation moment as the start of eligibility for its coverage comparison only.

**Donate coverage.** Every item in `order` has one record in `donations` keyed by issue number. Each records the live offer label, scope, outcome and hold reasons. Read the canonical `order` for priority, never the numeric order of object keys. There is no separate donor ordering. A removed offer, missing input, open PR, unresolved writer or pending decision prevents selection. The trusted helper and shared desk must verify current eligibility and exact files before work.

**Independent checks and reports.** The optional final column of the [work register](work.txt) describes a concrete unanswered question. It appears as `question` on that same ticket. Optional `reports` links on the row point to the observed evidence from the issue. Read the findings and skip work already covered on the relevant inputs. Neither field changes rank, opens a gate, releases a file or grants a review. The generator produces one table in exactly the order of the public array and prints every known file there. The worker uses the same row for an authorized investigation and later implementation.

**Limit.** A file scope with no recorded hold still requires confirmation from the live desk. There is no worker dispatch or grant in these files. Holds include in-progress checks, decisions and work already being handled elsewhere. Queue positions describe current decisions on open work. The snapshot records one priority per open issue. An unseen draft or private checkout still requires reconciliation.

## Reproduce without changing anything

Use a trusted V1 checkout at the `base` revision in [sources.json](sources.json) and Node 24. Keep a separate reviewed copy of this handoff folder with its sibling [rank](../rank) folder. From the V1 root, point the command to that copy.

```sh
node /path/to/handoff/docs/product-review/queue/replay.mjs
```

The command checks the checkout revision, reconstructs the queue and compares all generated outputs byte for byte. Its inputs are local. It does not fetch fresh GitHub state. A new or closed issue, moved PR, hold or changed owner requires a new snapshot and a live check before work. The [original six-step study](https://github.com/aiur-team/aiur/blob/d0e165ff/docs/product-review/queue/start.mjs) is historical. It supplies no current work or ordering.

## Completed inputs

In each [scope](scopes.json), `needs` maps completed issue numbers to their merged V1 pull requests. The replay checks the original landing records and the follow-up landings in [sources.json](sources.json). For example, #10376 needs #9244 and #9245, both delivered by PR #9671. A closed issue alone cannot establish that delivery. Current eligibility still requires a live check.

For original work, the generator joins the saved prerequisites with the [landing records](../rank/README.md) on each refresh. It publishes every verified delivery even while another input remains open. The separate [replay test](deliveries.test.mjs) models the final prerequisite of #9095 becoming available and reopening. It never clears the live pilot. Run `node --test deliveries.test.mjs` here.

## One selection for every worker

[Shared Scheduler work](https://github.com/aiur-team/aiur/issues/10488) tracks the connection to the factory. The same revision, operation, capabilities and active claims must yield the same ticket for an internal or donated worker. The original rollout gives prerequisite evidence. Only the current Build Queue gives rank. Follow-ups keep their own positions. A start comment is informational.

The public field `donations` is the existing wire name for the scope records for every ticket. It must not be enumerated as a second order. In planning mode the list is a preview. A live run still needs the shared Scheduler and Work Claims. Compare the actual worker entry points before opening pickup. See [the trial](TRIAL.md) and [prior verification results](VERIFICATION.md).

## Parallel capacity

The issue title, current result to seek, independent question and recorded reports belong to the same row, including when its files are occupied. The open inputs column also reads the existing dependency links in reverse. A ticket is the last open input for a neighbor if that neighbor lists exactly one open prerequisite. If several remain, the neighbor appears under the other inputs line. The links follow the public order and omit indirect descendants. They never change which job the Scheduler selects. A cleared dependency can still leave a review, conflicting path, host requirement or unreturned checkout.

The **Parallel** marker comes from the first Scheduler run. It appears beside the original ticket, with its position unchanged. The file label comes from the contributor reader on the same snapshot. A marker says which scoped work could run together on independent workers. Current availability, identity, agreement and a confirmed claim still govern every edit. The total for the contributor pass can include a different member of a conflicting pair.

A **Waiting** row passed its own ticket checks, then the Scheduler held it when comparing work. The reason comes directly from the same decision. For example, a PR on another ticket can hold a conflicting assignment even when the two tickets name different files. The public page preserves the ticket’s rank and links the reason to the related issue. Actual claims, including returned work pending reconciliation, remain in Work Claims.

The [offline check](start.mjs) first uses the [project reader](https://github.com/aiur-team/aiur/blob/270286869/components/group-scheduler/examples/project-queue.mts) to join approved files and delivery receipts from scopes.json with the public ticket terms, open V1 PR paths and a stand-in desk built from the saved public claim projection. It requires exact agreement. A separate regression changes the plan without changing the base. It tries different files, different delivery receipts, an unlinked PR and a reservation missing from the public page. Each must withhold the affected ticket. This is a replay of recorded inputs. Actual reservation still needs current project reads under the common lock.

The check calls the landed Scheduler twice on the same page with one simulated offer per unheld ticket. All offers have the same skills and independent capacity. The first pass admits any scoped component or maintainer task. In the other pass the existing Donate reader determines which files a contributor can take. A disallowed file leaves that job without an eligible worker. No job is silently dropped. Both passes use the same rank, prerequisites and pairs. Reversing the order of incoming observations must preserve the choices. One offer must get the first choice.

Each V1 PR has a pinned head, changed paths and linked ticket numbers in [the input snapshot](sources.json). The recorder uses the same `worksOn` reader as Donate on the branch, title and description. Only the resulting numbers are kept. A link can change while the commit stays still. The project reader includes the approved files of a linked ticket even if that ticket ranks later, is held or has no eligible worker. A link without approved files still carries its coordination edges. A path in review, including its previous name after a rename, prevents a new overlapping assignment. The lead records known active and unresolved assignments as holds at refresh. Live workers must still use Work Claims at decision time.

If a paired ticket closes while its writer is still in doubt, keep the pair in [the coordination record](conflicts.json). Its open partner waits for handback. The closed issue gets no rank. Remove that pair after the lead verifies the checkout and stopped worker, then rebuild. Never drop an outstanding file hold because a lease elapsed.

The breakdown groups only the first pass's selections by the existing priority and work type in `work.txt`. A check here means an integration check with an exact file scope. Independent observations on held tickets do not count toward capacity. The second pass can choose a different combination from the same queue. Never add the two totals together.

These counts describe a local example with sufficient workers. Actual claims, agreed limits, scope and installed tools can reduce them. Only the live handback path can show successful consecutive pickups.

## Check the planning page before publishing

The public replay cannot see an unpublished reservation. The coordinator checks the candidate against the same Work Claims desk used for dispatch. In the lead's existing decision lock, run `publicationGaps(page, base, desk, readQueue)` from [start.mjs](start.mjs) with the trusted Scheduler's `readQueue` and the current V1 base. This check reads one snapshot. Keep it private. If a read fails, the revision changes or the result lists any tickets, stop publication and reconcile the affected rows first. Repeat the check after a new reservation. Use the ordinary claim and handback procedure for actual writes.

The check returns only public ticket numbers whose new-work scopes would collide. A claimed ticket, a paired task, an overlapping file or an assignment with no ticket can all stop an offer. An expired or returned writer stays held until the desk records release or reconciliation. A later report alone cannot clear it. The check cannot change rank, start work, publish claims or replace a live decision.

Run `node --test /path/to/handoff/docs/product-review/queue/order.test.mjs` from the trusted V1 checkout alongside the replay. It uses a synthetic desk.

### Compare the public claims

The optional `claims` field in [queue.json](queue.json) is one observation of the existing Work Claims desk. The public fields are issue, exact files, generation, expiry, operation digest and packet digest. The lead uses the existing `openLead.claims()` operation under its shared decision lock. Private worker names, checkout directories, local permissions and journal contents stay off the page. A ticketless operation still holds its files during the lead check. The claim list has no rank.

In planning mode the helper ignores these rows for pickup. Every outstanding ticket in the order also needs an explicit queue hold. The lead compares the public projection with the live desk immediately before pushing. [The inputs](sources.json) record its digest. To replay an existing snapshot, run the same command as above. The checker verifies the digest, public shape, exact paths and holds without opening the desk. It cannot prove that a worker has since stopped.

To regenerate a planning snapshot, record the digest of the current projection as `claimsDigest` in the new inputs. Use the SHA-256 of the UTF-8 JSON array from `JSON.stringify` without a final newline. The optional second argument after the output directory is a local file containing just that exported public array. Never supply a private journal. Compare the generated page with the desk again under the lock. Keep any disagreement on hold. Live mode belongs to the separately agreed [trial](TRIAL.md).

### Resume a planning publication

Use [capture.mjs](capture.mjs) with the existing [planning example](https://github.com/aiur-team/aiur/blob/v1/components/group-queue/examples/planning-refresh.mts). Start from the current branch. Read the V1 commit, handoff commit and mode before the lists. Collect every page of open issues and PRs, both open and closed dependencies, and a complete set of file statuses at each V1 PR head. Preserve the old filename on a rename. Re-evaluate ticket links from the latest PR text. Store the links and file evidence only. Include the checked public desk digest. A partial list is a failed observation.

Call `planCapture(fresh, localFacts(read), saved)` with the last complete sources as `saved`. Keep that result with the two rendered files. When a reply is lost, first read back the previous attempt. Retain its original revision, time and source bytes for the same observation. Listing order alone does not require another push. Compare the actual files with `pageStamp` before acknowledging. Different current links, a changed claim, a blocker, a changed scope or a changed rule require a new observation. A stale saved observation fails replay.

Finish local preparation before taking the first complete observation. If a new PR arrives during rendering, the publisher can return `withheld` even when the changed files are unrelated. The shared observation contributes to each issue revision, so one PR can appear alongside every ticket in the comparison. Compare the actual PR and issue rows before interpreting that count.

On `withheld`, leave every existing reservation intact. Collect a fresh complete observation, assign a new revision for changed facts and run the same Scheduler again. Repeat the desk and branch checks under the lock, verify publication, and check again before assigning anyone. In the [four-ticket replay](order.test.mjs), an unrelated new PR preserved all four choices on the next pass. A rename from one of the approved files held that job and left the other three eligible. The stale snapshot produced zero writes and zero acknowledgements in both cases.

`planningInputs` adapts the saved evidence to the existing planning comparison. Compare another complete read before publication. The V1 decision owns the publication result. The local test drops both the reply and its first readback. The next pass recovers exactly one published page. An offline replay alone cannot guarantee that live evidence stayed still. Retain the final branch, mode and desk checks below and recheck again at reservation.

### Keep a running trial intact

A normal planning refresh must stop while pickup is active. The trial host alone publishes its current claims during the agreed interval. The replay refuses to write any output if the source or existing destination has switched to pickup or its mode is unknown. Use a separate empty output directory to reproduce a planning snapshot.

Before pushing, check the current branch and page again. Compare the complete generated public projection with `openLead.claims()` under the same lock using `publicationGaps(page, base, desk, readQueue, projection)`. Stop on a changed base, moved branch, different claim or missing hold. Push only a fast-forward from the observed branch. A local directory check cannot protect against a concurrent remote write. After the trial ends the operator reconciles outstanding claims and explicitly restores planning mode. Never use replay to end pickup.

### Retire a file conflict only after handback

A closed issue leaves its former partner waiting while its checkout remains unresolved. Compare the original Work Claims entry, stopped checkout and exact landing before removing a pair. A later reopening or scope change needs another comparison.

On January 1 the #10434 generation 1 checkout was clean and its assignment was reconciled. The five files were [verified in #10442](https://github.com/aiur-team/aiur/issues/10434#issuecomment-8275502797). Its two old pairs with #10406 and #10417 can retire. The [#10417 landing](https://github.com/aiur-team/aiur/pull/10622) later retired the remaining pair with #10406.

### Standalone Runner qualification

[The operator decision](https://github.com/aiur-team/aiur/issues/9064#issuecomment-8186985601) leaves #9064 on hold for ordinary pickup. Its original prerequisites are complete. The [standalone acceptance check](https://github.com/aiur-team/aiur/issues/9064#issuecomment-8243630564) does not depend on #10406 or #10433. The January 1 planning correction removes those two lead-added links. Keep the coordinated receiver and repair admission checks on their own tickets.

Only the designated operator can assess the supervised run within the original limits. Being in the first wave grants no permission to start. Keep submission, confirmed start, independent output inspection and exit distinct. A lost reply cannot justify repeating a submission.
