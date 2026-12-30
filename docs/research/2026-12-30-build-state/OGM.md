# Open Game Maker and Aiur

[Discussion guide](README.md) · [All 48 destinations](COMPONENTS.md) · [Delivery plan](https://github.com/aiur-team/aiur/issues/10291) · [Embedding study](../2026-12-15-aiur-v1-component-review/implementation/integration/EMBEDDED.md) · [Factory versus product](../2026-12-15-aiur-v1-component-review/implementation/integration/SCOPE.md)

**Use Aiur during development now for read-only decisions that already help.** Inside the product, compare one reader at a time. Keep OGM’s working dispatcher and sole writer until their replacements demonstrate recovery and rollback.

| | Improve OGM development | Let OGM build a creator’s game |
| --- | --- | --- |
| Caller | A developer, agent or maintainer on a repository ticket | A creator using the editor or Build screen |
| Trusted facts | Current issue and PR versions, claims, changed paths, checks, queue and host state | Creator, game, permissions, opening of a task, attachment rights and what is actually playable |
| Aiur value | Find overlap, plan work, track attempts, expose waits, verify a change | Supply decisions, state transitions and reusable views behind OGM’s design |
| Evidence to advance | Less rework or shorter time to a verified result on comparable work, with failures counted | Same authorized result after retry, switch, access loss and rollback. No stale data or double write |

## What the two projects tried

OGM’s Claude coordinator reported field results from real development work. Aiur exercised the exported functions, fixed gaps and returned reviewed pins and comparisons. Use the [public exchange](https://github.com/aiur-team/aiur/issues/10231#issuecomment-8204173317) as the record. It does not require access to a chat session.

- **Ordinary development.** Across eight distinct OGM tickets, two used the local adapter and six used the preview in 13 saved runs. Five had a merged PR when reported. OGM’s own workers, review and CI delivered them. The adapter checked existing work and rejected a different holder. No new missed duplicate was found.
- **A useful change in behavior.** On two tickets with likely files, six exact matches were correct. One keyword match was wrong. Two parallel changes deferred a shared page to one later edit. A related follow-up needed three queue runs on a length limit. Do not add the four related changes to the eight tickets or translate a match into time saved.
- **The remaining manual step.** Someone had to choose likely files. The [Intake preview](../../../components/group-intake/examples/INSPECT.md) can suggest paths from revision-bound cached work and explain when it skipped evidence. Confirm a candidate before holding anything. GitHub cannot reveal a dependency recorded only in private notes.
- **No speed claim yet.** The sample establishes decision support. It supplies no matched estimate of time, tokens or CI saved and no demonstration of autonomous OGM claims, dispatch or merge.

### A request that already has a ticket can still disappear

In the [week-long request audit](https://github.com/aiur-team/open-game-maker/blob/04b4d01c6ea85b89fb76fce980487cc075a41ff6/docs/research/2026-12-29-request-audit/README.md), 377 requests included 27 stale and five forgotten. **40 of the 48 unfinished bugs or features already had a ticket.** Preserve the requested outcome, its defer reason, what would resume it and who owes the next action. A question may need an answer without a ticket.

| Handoff | Current example | Remaining field work |
| --- | --- | --- |
| Capture and prioritize | [Split one message into distinct outcomes](../../../components/group-intake/examples/OUTCOMES.md) and [inspect intake](../../../components/group-intake/examples/INSPECT.md) | Match a real multi-part request across logins. Explain a demotion and detect idle work. [#10232](https://github.com/aiur-team/aiur/issues/10232) [#10235](https://github.com/aiur-team/aiur/issues/10235) |
| Wait and resume | [Defer one obligation](../../../components/group-tickets/examples/DEFERRAL.md), [track a decision](../../../components/request/examples/WAITS.md), [audit overdue checks](../../../components/group-triggers/examples/AUDIT.md) | Distinguish a missing answer from a failed listener or a stopped worker. [#10233](https://github.com/aiur-team/aiur/issues/10233) [#10237](https://github.com/aiur-team/aiur/issues/10237) [#10238](https://github.com/aiur-team/aiur/issues/10238) [#10239](https://github.com/aiur-team/aiur/issues/10239) |
| Deliver and reopen | [Match the promised outcome](../../../components/group-tickets/examples/ACCEPTANCE.md) and [reconcile a repeat](../../../components/group-intake/examples/REPEATS.md) | Preserve failure time across delayed messages and changed rights. Deliver one real repair and one bounded rank change. [#10234](https://github.com/aiur-team/aiur/issues/10234) [#10236](https://github.com/aiur-team/aiur/issues/10236) |

[All nine patterns and eleven recommendations](https://github.com/aiur-team/open-game-maker/issues/4705#issuecomment-8188365415) · [operator alerts](https://github.com/aiur-team/aiur/issues/10240). The installed example in [#10334](https://github.com/aiur-team/aiur/pull/10334) uses real packages, processes and SQLite with simulated grants, observations and queue effects. It does not turn on a tracker writer.

## What to integrate first

At [OGM 265fd726](https://github.com/aiur-team/open-game-maker/tree/265fd726c5be1a5525874030d1b894c2d7d57488), the [switch](https://github.com/aiur-team/open-game-maker/blob/265fd726c5be1a5525874030d1b894c2d7d57488/services/api/src/app/aiur-switch.ts) explicitly handles Aiur being off. The [existing client](https://github.com/aiur-team/open-game-maker/blob/265fd726c5be1a5525874030d1b894c2d7d57488/packages/aiur-client/src/index.ts), [vendored composer](https://github.com/aiur-team/open-game-maker/blob/265fd726c5be1a5525874030d1b894c2d7d57488/apps/web/vendor/aiur-conversation/VENDORED.md) and [Build Order renderer](https://github.com/aiur-team/open-game-maker/blob/265fd726c5be1a5525874030d1b894c2d7d57488/apps/web/vendor/aiur-build-order/README.md) predate these V1 comparisons. Their names are not proof of V1 adoption. Track the [off path](https://github.com/aiur-team/open-game-maker/issues/3427) and [current dispatch alternative](https://github.com/aiur-team/open-game-maker/issues/3428) separately.

| Order | What Aiur should own | What OGM keeps and must check |
| --- | --- | --- |
| 1 · Plan | [Compare Order](../../../components/group-build-order/planner/compareOrder.ts) interprets rank, waits and evidence. It never reorders work. | [Read the game plan](https://github.com/aiur-team/open-game-maker/blob/265fd726c5be1a5525874030d1b894c2d7d57488/services/api/src/build-order/scope.ts) under the current grant. [Render](https://github.com/aiur-team/open-game-maker/blob/265fd726c5be1a5525874030d1b894c2d7d57488/apps/web/src/features/worker-builds/ActivityBuildOrder.tsx) with the host’s look. [OGM #4797](https://github.com/aiur-team/open-game-maker/issues/4797), [OGM #4799](https://github.com/aiur-team/open-game-maker/issues/4799) and [OGM #4838](https://github.com/aiur-team/open-game-maker/issues/4838) |
| 2 · Ticket details | [Detail reader](../../../components/ticket-details/examples/HISTORY.md) preserves position, gaps, selection and pagination. | [Bind the task](https://github.com/aiur-team/open-game-maker/blob/265fd726c5be1a5525874030d1b894c2d7d57488/apps/web/src/features/worker-builds/useTaskReads.ts) to this game, reader, ticket opening and cursor. Check a busy thread with another reply in flight. [OGM #4798](https://github.com/aiur-team/open-game-maker/issues/4798), [OGM #4811](https://github.com/aiur-team/open-game-maker/issues/4811) and [#10296](https://github.com/aiur-team/aiur/issues/10296) |
| 3 · Tasks and progress | [Inbox](../../../components/attention-inbox) groups unresolved decisions. [Activity](../../../components/build-activity-board/src/selection.ts) tracks selection without moving work. | Reconcile the [tasks](https://github.com/aiur-team/open-game-maker/tree/265fd726c5be1a5525874030d1b894c2d7d57488/services/api/src/tasks) and [activity feed](https://github.com/aiur-team/open-game-maker/blob/265fd726c5be1a5525874030d1b894c2d7d57488/services/api/src/build-activity/routes.ts). Remove duplicates, preserve unknowns. [OGM #4809](https://github.com/aiur-team/open-game-maker/issues/4809) |
| 4 · Decisions | [Request](../../../components/request/examples/REVIEWS.md) owns the reply and receipt. [Workflow](../../../components/group-workflow/review.ts) checks the step and exact options. | [Review deck](https://github.com/aiur-team/open-game-maker/blob/265fd726c5be1a5525874030d1b894c2d7d57488/apps/web/src/features/commands-inbox/ReviewDeck.tsx) supplies game media and [answer eligibility](https://github.com/aiur-team/open-game-maker/blob/265fd726c5be1a5525874030d1b894c2d7d57488/services/api/src/review-rounds/answer-guard.ts). A dislike, note or shortlist cannot silently approve a design. [OGM #4850](https://github.com/aiur-team/open-game-maker/issues/4850) and [#10295](https://github.com/aiur-team/aiur/issues/10295) |
| 5 · Chat | [Composer](../../../components/conversation-widget/src/bind.ts) reconciles draft and send. [History](../../../components/conversations) keeps scoped pages. | [Existing composer adapter](https://github.com/aiur-team/open-game-maker/blob/265fd726c5be1a5525874030d1b894c2d7d57488/apps/web/src/features/build-chat/AiurComposer.tsx) supplies attachments, dictation and routing. Change games during a pending send. No draft or reply may leak. |
| 6 · Execution | [Scheduler](../../../components/group-scheduler/examples/README.md), [Runner](../../../components/group-runner/examples/SUPERVISED.md) and [claims](../../../components/work-claims/examples/README.md) own eligibility, attempts and write authority. | [Builder](https://github.com/aiur-team/open-game-maker/blob/265fd726c5be1a5525874030d1b894c2d7d57488/services/builder/src/work/github-runner.ts) supplies game context. [Game checks](https://github.com/aiur-team/open-game-maker/tree/265fd726c5be1a5525874030d1b894c2d7d57488/packages/gm-verify/src/gates) and [release adapters](https://github.com/aiur-team/open-game-maker/tree/265fd726c5be1a5525874030d1b894c2d7d57488/services/api/src/releases) establish playability. Reconcile a lost launch before switching writers. |

### Three field lessons

**Build Order.** In a [second read-only replay](https://github.com/aiur-team/aiur/issues/10231#issuecomment-8216630675), a plan assembled from 119 real steps retained its order through 92 waits. The host explained 15 of 16 open prerequisites and 34 of 34 closed-but-unconfirmed prerequisites. With landing evidence, 24 of those 34 remained. Two repeated views made 47 requests each. Four incomplete lists hid eight outside prerequisites. A synthetic complete-list case explained 16 of 16 and showed four neutral notices without outside IDs. Keep these results separate.

A later merge can satisfy a reopened step only if it actually closed the **current** opening and its commit reached the target. Ten of eleven linked merges in the [earlier sample](https://github.com/aiur-team/aiur/issues/10231#issuecomment-8213774012) predated the latest reopening. The [revised guide](../../../components/group-build-order/examples/COMPARE.md#which-landing-counts-after-a-reopening) and [installed replay](../../../scripts/packages/cases/creator-order.handoff.test.mjs) document the fix. Landing and live use require different evidence.

A plan assembled from real rows is still a replay. The [two OGM acceptance steps](https://github.com/aiur-team/open-game-maker/issues/4797#issuecomment-8216972404) require visual review on a labeled example and use on an active game with its own ranked plan. Both are required. The access generation must also survive revoke and regrant between reads. Keep the comparison off by default.

**Reviews.** [OGM #4850](https://github.com/aiur-team/open-game-maker/issues/4850) documented a code path that could turn all dislikes into the recommended answer. The issue is closed. The [Aiur comparison](https://github.com/aiur-team/aiur/issues/10291) used 132 synthetic responses. It kept 88 pending, 22 requesting changes and 22 explicitly approved. Demonstrate the actual creator experience, including a retry after losing the receipt, before changing the authoritative path.

**Ticket and inbox.** [OGM confirmed a rebuilt ticket reader](https://github.com/aiur-team/aiur/issues/10231#issuecomment-8215001995). Byte equality shows which package was compared. It says nothing about scrolling, revocation or stale messages on the screen. Repeat the check on the selected package pin for each reader.

## Import strategy

**Choose the specific entry today.** For the creator plan, use `@aiur/group-build-order/compareOrder` in the host reader. Keep the renderer separate. Import only the board or detail features the game needs. A playable game should have no factory runtime by default.

[The proposed Aiur wrapper](../../spec/aiur.md) is a versioned profile of compatible components. It delegates preview and settings to Setup and operations to their owners. It should add no second executor, queue, policy or settings source. Try it later in maintainer tooling or the builder when [#9422](https://github.com/aiur-team/aiur/issues/9422) demonstrates a minimal install, one optional addition, removal and rollback. The bare npm name `aiur` is unrelated.

1. **Obtain the package.** From a trusted, reviewed V1 revision use the [packer and isolated caller](../../../TESTING.md#check-a-package). Verify archive integrity and the actual file list in the host. Keep license, notices, provenance and a lockfile. The [OGM trial](https://github.com/aiur-team/open-game-maker/issues/4798#issuecomment-8207128774) uses local packages. No public publishing token is needed to try an approved build.
2. **Compare reads.** Feed both readers exactly the same authorized observation. Record the decision difference, extra calls and stale state. A missing grant clears the view. Turn the new route off and confirm the original result returns.
3. **Switch one writer only.** Require identity, an idempotent action, a receipt, recovery of uncertain outcomes and a tested rollback. Before switching back, settle any effect the new writer might already have applied. Never send the same action to both writers.
4. **Advance the pin between jobs.** Compare the next reviewed archive against the previous one, repeat the host tests and keep the old pin. The [Updates plan](../../spec/updates.md) is still open in [#9419](https://github.com/aiur-team/aiur/issues/9419). Automatic tracking and rollout are separate capabilities.

## What actually loads

Installation decides what arrives on disk. Module boundaries decide what runs. Tree shaking removes unreachable code at bundle time. A dynamic import can defer a chunk. It does not install a missing package.

- The [package tools](../../../scripts/packages/index.mts) found 67 private manifests at `0.0.0-local`, 246 JS entry points and 16 CSS entries. No root export. Only [Run Snapshots](../../../components/run-snapshots/package.json) requires another Aiur package at install time, Telemetry. Seven manifests declare optional Aiur peers. Verify’s reader can stand alone. Its evaluation path also needs Tests.
- [Configuration defaults](../../spec/aiur.md#one-owner-for-each-choice) stay with their owners. Help can be useful with no contribution loaded. Missing optional functionality must stay visible without disabling unrelated commands.
- [Original packaging research](../2026-12-26-component-packaging/README.md) · [Assembly and removal](../2026-12-15-aiur-v1-component-review/implementation/integration/ASSEMBLY.md) · [Dashboard tab isolation](../../../components/dashboard/examples/build/verify.mjs#L26-L43).

### Fresh package measurement

On [4f5b2206](https://github.com/aiur-team/aiur/tree/4f5b2206fefd2915fb7f19094a40344869971e2c) I packed each package separately, installed it offline and traced Node ESM imports. The 23,285-byte Build Order archive contained 20 files. The comparison loaded only `compareOrder.js`, `analyzeOrder.js` and `readOrder.js`. The 15,201-byte Verify archive contained 11 files. Its reader loaded only `page.js` and `view.js`.

| Small browser entry | Minified bytes | Gzip bytes |
| --- | ---: | ---: |
| Export `compareOrder` and `summarizePrerequisites` | 8,152 JS | 3,409 |
| Also export `reviewOrder` and include its CSS | 16,140 JS + 12,457 CSS | 6,564 + 3,139 |
| Export a function that dynamically imports the comparison | 66 JS initially + 8,154 deferred | 84 + 3,407 |
| Export `readProofs` from `@aiur/verify/page` | 1,590 JS | 811 |

Node 24.22.3 and esbuild 0.25.12. Browser ESM, ES2024, minification and splitting enabled, no source maps. The two JS files of the dynamic example are separate network candidates. The byte count covers emitted assets only. A real performance claim needs OGM’s production build, the request waterfall, a cold navigation, a warm navigation and behavior with optional features absent.

[Back to the guide](README.md) · [Where each component could live](COMPONENTS.md)
