# Fleet work and Open Game Maker

[Review instructions](README.md) · [Decision owners](DESIGN.md#decision-owners)

## Multi-project and multi-gateway work

Follow the 47 existing tracker links before proposing new work. The mapping below assigns each milestone to a draft component. Check current status, merged changes and the exact version deployed on each machine. A linked issue alone establishes neither availability nor a gap.

| MPG | Issue | Work | Proposed owner | Earlier research |
|---|---|---|---|---|
| 001 | [#7603](https://github.com/aiur-team/aiur/issues/7603) | Expose the gateway identity on every daemon response | [BO-38](area-09.md#bo-38) · `machine-gateway` | [#7581](https://github.com/aiur-team/aiur/issues/7581) |
| 002 | [#7604](https://github.com/aiur-team/aiur/issues/7604) | Add projects, capacity and coordination sections to the machine config | [BO-21](area-13.md#bo-21) · `configuration` | [#7582](https://github.com/aiur-team/aiur/issues/7582) |
| 101 | [#7583](https://github.com/aiur-team/aiur/issues/7583) | Characterise GitHub ref compare-and-set for ticket ownership | [BO-03](area-03.md#bo-03) · `work-claims` | — |
| 102 | [#7632](https://github.com/aiur-team/aiur/issues/7632) | Read and write ticket ownership refs through the GitHub client | [BO-03](area-03.md#bo-03) · `work-claims` | [#7605](https://github.com/aiur-team/aiur/issues/7605) |
| 103 | [#7639](https://github.com/aiur-team/aiur/issues/7639) | Require durable ownership before every dispatch | [BO-03](area-03.md#bo-03) · `work-claims` | [#7606](https://github.com/aiur-team/aiur/issues/7606) |
| 104 | [#7649](https://github.com/aiur-team/aiur/issues/7649) | Project ownership as a gateway label and skip ambiguous tickets | [BO-03](area-03.md#bo-03) · `work-claims` | [#7607](https://github.com/aiur-team/aiur/issues/7607) |
| 105 | [#7650](https://github.com/aiur-team/aiur/issues/7650) | Stop a stale owner before pushes and pull requests | [BO-03](area-03.md#bo-03) · `work-claims` | [#7608](https://github.com/aiur-team/aiur/issues/7608) |
| 106 | [#7640](https://github.com/aiur-team/aiur/issues/7640) | Show and transfer ticket ownership from the CLI | [BO-38](area-09.md#bo-38) · `gateway-control` | [#7609](https://github.com/aiur-team/aiur/issues/7609) |
| 107 | [#7656](https://github.com/aiur-team/aiur/issues/7656) | Migrate today's label prefixes to ownership records | [BO-03](area-03.md#bo-03) · `work-claims` | [#7610](https://github.com/aiur-team/aiur/issues/7610) |
| 108 | [#7651](https://github.com/aiur-team/aiur/issues/7651) | Make the Postgres lease an optimisation under durable ownership | [BO-03](area-03.md#bo-03) · `work-claims` | [#7611](https://github.com/aiur-team/aiur/issues/7611) |
| 109 | [#7666](https://github.com/aiur-team/aiur/issues/7666) | Prove two daemons share one repository without duplicate work | [BO-77](area-14.md#bo-77) · `fleet-verification` | [#7612](https://github.com/aiur-team/aiur/issues/7612) |
| 201 | [#7633](https://github.com/aiur-team/aiur/issues/7633) | Pin gateway identity in the remote registry | [BO-38](area-09.md#bo-38) · `machine-directory` | [#7584](https://github.com/aiur-team/aiur/issues/7584) |
| 202 | [#7641](https://github.com/aiur-team/aiur/issues/7641) | Add the --gateway selector to every remote-capable command | [BO-38](area-09.md#bo-38) · `gateway-control` | [#7585](https://github.com/aiur-team/aiur/issues/7585) |
| 203 | [#7613](https://github.com/aiur-team/aiur/issues/7613) | Close the remote command gate gaps | [BO-38](area-09.md#bo-38) · `gateway-control` | [#7586](https://github.com/aiur-team/aiur/issues/7586) |
| 204 | [#7614](https://github.com/aiur-team/aiur/issues/7614) | Give remote writes request ids and replay-safe retries | [BO-38](area-09.md#bo-38) · `gateway-control` | [#7587](https://github.com/aiur-team/aiur/issues/7587) |
| 205 | [#7634](https://github.com/aiur-team/aiur/issues/7634) | Split write scope into permission categories bound to a peer | [BO-38](area-09.md#bo-38) · `gateway-permissions` | [#7588](https://github.com/aiur-team/aiur/issues/7588) |
| 206 | [#7642](https://github.com/aiur-team/aiur/issues/7642) | Grant, revoke and inspect peer permissions on the receiving gateway | [BO-38](area-09.md#bo-38) · `gateway-permissions` | [#7589](https://github.com/aiur-team/aiur/issues/7589) |
| 207 | [#7652](https://github.com/aiur-team/aiur/issues/7652) | Answer unauthenticated hello and list discoverable gateways | [BO-38](area-09.md#bo-38) · `machine-directory` | [#7590](https://github.com/aiur-team/aiur/issues/7590) |
| 208 | [#7657](https://github.com/aiur-team/aiur/issues/7657) | Enrol a peer with a one-time invite | [BO-38](area-09.md#bo-38) · `machine-directory` | [#7591](https://github.com/aiur-team/aiur/issues/7591) |
| 209 | [#7658](https://github.com/aiur-team/aiur/issues/7658) | Show gateway status from the CLI | [BO-39](area-09.md#bo-39) · `fleet-view` | [#7592](https://github.com/aiur-team/aiur/issues/7592) |
| 210 | [#7667](https://github.com/aiur-team/aiur/issues/7667) | Prove registered gateways and remote control between two hosts | [BO-77](area-14.md#bo-77) · `fleet-verification` | [#7593](https://github.com/aiur-team/aiur/issues/7593) |
| 301 | [#7594](https://github.com/aiur-team/aiur/issues/7594) | Decide the multi-project process model | [BO-37](area-09.md#bo-37) · `project-runtime` | — |
| 302 | [#7635](https://github.com/aiur-team/aiur/issues/7635) | Give each process a project context that config reads | [BO-37](area-09.md#bo-37) · `project-runtime` | [#7615](https://github.com/aiur-team/aiur/issues/7615) |
| 303 | [#7643](https://github.com/aiur-team/aiur/issues/7643) | Register the orchestrator per project | [BO-37](area-09.md#bo-37) · `project-runtime` | [#7616](https://github.com/aiur-team/aiur/issues/7616) |
| 304 | [#7644](https://github.com/aiur-team/aiur/issues/7644) | Register the workflow, queue, feature and snapshot stores per project | [BO-37](area-09.md#bo-37) · `project-runtime` | [#7617](https://github.com/aiur-team/aiur/issues/7617) |
| 305 | [#7645](https://github.com/aiur-team/aiur/issues/7645) | Register the remaining per-project singletons | [BO-37](area-09.md#bo-37) · `project-runtime` | [#7618](https://github.com/aiur-team/aiur/issues/7618) |
| 306 | [#7653](https://github.com/aiur-team/aiur/issues/7653) | Boot one project tree per configured project | [BO-37](area-09.md#bo-37) · `project-runtime` | [#7619](https://github.com/aiur-team/aiur/issues/7619) |
| 307 | [#7659](https://github.com/aiur-team/aiur/issues/7659) | Share machine capacity across projects | [BO-28](area-05.md#bo-28) · `host-capacity` | [#7620](https://github.com/aiur-team/aiur/issues/7620) |
| 308 | [#7660](https://github.com/aiur-team/aiur/issues/7660) | Pause, reload and hand off one project without touching others | [BO-37](area-09.md#bo-37) · `project-runtime` | [#7621](https://github.com/aiur-team/aiur/issues/7621) |
| 309 | [#7661](https://github.com/aiur-team/aiur/issues/7661) | Key the daemon by gateway and migrate per-repository state | [BO-38](area-09.md#bo-38) · `machine-gateway` | [#7622](https://github.com/aiur-team/aiur/issues/7622) |
| 310 | [#7662](https://github.com/aiur-team/aiur/issues/7662) | Explain where each config value comes from | [BO-21](area-13.md#bo-21) · `configuration` | [#7623](https://github.com/aiur-team/aiur/issues/7623) |
| 311 | [#7663](https://github.com/aiur-team/aiur/issues/7663) | Target one project on a multi-project gateway | [BO-38](area-09.md#bo-38) · `gateway-control` | [#7624](https://github.com/aiur-team/aiur/issues/7624) |
| 401 | [#7595](https://github.com/aiur-team/aiur/issues/7595) | Design the allocation and scheduling policy | [BO-30](area-05.md#bo-30) · `scheduler` | — |
| 402 | [#7668](https://github.com/aiur-team/aiur/issues/7668) | Dispatch by cross-project priority within machine capacity | [BO-30](area-05.md#bo-30) · `scheduler` | [#7625](https://github.com/aiur-team/aiur/issues/7625) |
| 403 | [#7596](https://github.com/aiur-team/aiur/issues/7596) | Decide conflict ordering for shared intent | [BO-29](area-03.md#bo-29) · `shared-priorities` | — |
| 404 | [#7636](https://github.com/aiur-team/aiur/issues/7636) | Store shared intent changes with a local cache and outbox | [BO-29](area-03.md#bo-29) · `shared-priorities` | [#7626](https://github.com/aiur-team/aiur/issues/7626) |
| 405 | [#7646](https://github.com/aiur-team/aiur/issues/7646) | Reconcile shared intent deterministically | [BO-29](area-03.md#bo-29) · `shared-priorities` | [#7627](https://github.com/aiur-team/aiur/issues/7627) |
| 406 | [#7654](https://github.com/aiur-team/aiur/issues/7654) | Deliver gateway pause and pause-all durably | [BO-38](area-09.md#bo-38) · `gateway-control` | [#7628](https://github.com/aiur-team/aiur/issues/7628) |
| 407 | [#7637](https://github.com/aiur-team/aiur/issues/7637) | Publish full gateway workload in heartbeats | [BO-38](area-09.md#bo-38) · `machine-gateway` | [#7597](https://github.com/aiur-team/aiur/issues/7597) |
| 408 | [#7647](https://github.com/aiur-team/aiur/issues/7647) | Alert once when a gateway goes offline | [BO-35](area-09.md#bo-35) · `incident-alerts` | [#7598](https://github.com/aiur-team/aiur/issues/7598) |
| 501 | [#7664](https://github.com/aiur-team/aiur/issues/7664) | Delegate a ticket to another gateway through ownership | [BO-03](area-03.md#bo-03) · `work-claims` | [#7599](https://github.com/aiur-team/aiur/issues/7599) |
| 502 | [#7638](https://github.com/aiur-team/aiur/issues/7638) | Route Executor wakes by gateway and let one Executor claim a Decision | [BO-36](area-02.md#bo-36) · `attention-inbox` | [#7600](https://github.com/aiur-team/aiur/issues/7600) |
| 601 | [#7601](https://github.com/aiur-team/aiur/issues/7601) | Design the project-first dashboard and its browser sign-in | [BO-48](area-01.md#bo-48) · `dashboard` | — |
| 602 | [#7648](https://github.com/aiur-team/aiur/issues/7648) | Serve a gateway summary API the dashboard can read cross-origin | [BO-39](area-09.md#bo-39) · `fleet-view` | [#7629](https://github.com/aiur-team/aiur/issues/7629) |
| 603 | [#7655](https://github.com/aiur-team/aiur/issues/7655) | Show every project on one home screen | [BO-48](area-01.md#bo-48) · `dashboard` | [#7630](https://github.com/aiur-team/aiur/issues/7630) |
| 604 | [#7665](https://github.com/aiur-team/aiur/issues/7665) | Add gateway views and pause controls | [BO-39](area-09.md#bo-39) · `fleet-view` | [#7631](https://github.com/aiur-team/aiur/issues/7631) |
| 701 | [#7669](https://github.com/aiur-team/aiur/issues/7669) | Prove the multi-project, multi-gateway MVP live | [BO-77](area-14.md#bo-77) · `fleet-verification` | [#7602](https://github.com/aiur-team/aiur/issues/7602) |

## Open Game Maker proposals

Each of these 14 proposals needs separate sign-off. The references show likely places to reuse an operation or UI. They add no tickets or dependency edges. For an accepted pilot, test the same released version in Aiur, in the themed consumer and in a minimal unrelated application. Prove the installed version and behavior actually changed. Record a rollback path and what remains specific to games.

### Ticket Detail

Consumer pilot · `ogm-ticket-detail` · [BO-59](area-10.md#bo-59)

Open one ticket dialog across Aiur, OGM and an unrelated app.

Pilot one shared controller and dialog. OGM provides its Glass theme, media and header actions.

**Earlier evidence**  OGM fetches and displays a ticket in its own dialog. Aiur already exports state, transport and an optional view.

**Proposed test**  One packed version works in Aiur, OGM and a plain test page. Two games with the same ticket number never mix. Keyboard focus returns on close.

[OGM evidence](https://github.com/its-everdred/open-game-maker/blob/f95eea7beb6947613df485895b0691c7da965efb/apps/web/src/features/worker-builds/TicketDetail.tsx#L76-L125)

### Activity views

Consumer pilot · `ogm-activity-views` · [BO-58](area-10.md#bo-58)

Share the board while letting each host control card content.

Expose configurable card content and column grouping. Reuse selection, navigation and history.

**Earlier evidence**  The scoped proxy exists. The OGM board draws five columns, cover images and review buttons itself.

**Proposed test**  Use one game first. Preserve the review column, fallback images, two-column mobile paging and keyboard behavior. Remove the duplicate renderer for the path that passes.

[OGM evidence](https://github.com/its-everdred/open-game-maker/blob/f95eea7beb6947613df485895b0691c7da965efb/apps/web/src/routes/activity/ActivityViews.tsx#L87-L183)

### Combined activity

Consumer pilot · `ogm-combined-activity` · [BO-58](area-10.md#bo-58)

Combine work across projects and include jobs without tickets.

Let a host combine authorized results and its own jobs without inventing tickets.

**Earlier evidence**  One Aiur snapshot describes one repository. OGM has jobs without tickets and a view across games.

**Proposed test**  An aggregate view handles same-number tickets, a job without a ticket, membership changes and large projects without leaking other work or silently dropping rows.

[OGM evidence](https://github.com/its-everdred/open-game-maker/blob/f95eea7beb6947613df485895b0691c7da965efb/docs/plans/aiur-activity-2598.md#L9-L19)

### Build Order

Consumer pilot · `ogm-build-order` · [BO-40](area-03.md#bo-40)

Make the shared dependency graph fit a compact host view.

Give the shared view a compact mode and controlled selection. Keep project links and imagery in the host.

**Earlier evidence**  OGM’s copy accepts compact and selectedTicket. Aiur’s current function accepts the document alone. Activity has its own view.

**Proposed test**  Render the same graph in each host. Verify node activation, links, keyboard access and unknown progress, then retire the superseded copy.

[OGM evidence](https://github.com/its-everdred/open-game-maker/blob/f95eea7beb6947613df485895b0691c7da965efb/apps/web/vendor/aiur-build-order/src/review.js#L13-L25)

### Conversation

Consumer pilot · `ogm-conversation` · [BO-60](area-10.md#bo-60)

Replace OGM’s copied chat composer with a tested package.

Replace the vendored composer with a tested release and adapt the host voice callbacks.

**Earlier evidence**  OGM uses 0.1.0. An isolated 0.2.0 controller check rejected both current session shapes without setMuted.

**Proposed test**  Verify text, attachments, mute, stop and cancel in OGM. Confirm a reconnect cannot send twice. Remove the vendor copy once the replacement passes.

[OGM evidence](https://github.com/its-everdred/open-game-maker/blob/f95eea7beb6947613df485895b0691c7da965efb/apps/web/src/features/build-chat/AiurComposer.tsx#L340-L349)

### Request

Consumer pilot · `ogm-request` · [BO-15](area-02.md#bo-15)

Embed an Aiur Request and return the reviewer’s Command.

Style Request Widget in OGM. Keep the question and its Command with Request Service. A game decision may cite that receipt without keeping a second approval history.

**Earlier evidence**  OGM expects a custom element and answer event with a local fallback. The V0 Aiur Commands package exports rendering functions.

**Proposed test**  Open one Request in OGM and Aiur. Confirm a Command from either interface and verify the same revision and receipt appear in both.

[OGM evidence](https://github.com/its-everdred/open-game-maker/blob/f95eea7beb6947613df485895b0691c7da965efb/apps/web/src/features/aiur/embed.tsx#L94-L111)

### Embedded reviews

Consumer pilot · `ogm-embedded-reviews` · [BO-60](area-10.md#bo-60), [BO-15](area-02.md#bo-15)

Review a change without leaving the conversation.

Hold visual and interaction decisions for the approved dashboard prototype. Evaluate sharing review state and actions inside a conversation.

**Earlier evidence**  The existing composer handles input. OGM separately combines V0 Commands, review history, answers and changed previews. Earlier artboards have mixed review status.

**Proposed test**  Pin the approved prototype revision. Compare the actual chat and review journey in both hosts against it. Verify the same review cannot be answered twice after reconnect.

[OGM evidence](https://github.com/its-everdred/open-game-maker/blob/f95eea7beb6947613df485895b0691c7da965efb/apps/web/src/features/worker-builds/ConversationReviews.tsx#L62-L96)

### Typed client

Consumer pilot · `ogm-typed-client` · [BO-44](area-01.md#bo-44)

Call Aiur through typed operations from OGM.

Use typed reads, actions and subscriptions. Keep OGM membership checks and project context in its server.

**Earlier evidence**  OGM’s TypeScript client builds Elixir expressions, parses output and handles event cursor recovery.

**Proposed test**  Change the backend behind a supported contract. OGM obtains the same scoped results and replays events exactly once without constructing runtime expressions.

[OGM evidence](https://github.com/its-everdred/open-game-maker/blob/f95eea7beb6947613df485895b0691c7da965efb/packages/aiur-client/src/build-views.ts#L34-L52) · [OGM rework code](https://github.com/its-everdred/open-game-maker/blob/f95eea7beb6947613df485895b0691c7da965efb/packages/aiur-client/src/client.ts#L317-L355)

### Change delivery

Consumer pilot · `ogm-change-delivery` · [BO-50](area-02.md#bo-50)

Show whether the intended agent received a changed request.

Give an instruction a stable ID and a queryable record of the turn that consumed it.

**Earlier evidence**  OGM scans up to 100 transcript pages and infers consumption from the session, timing and queue.

**Proposed test**  Lose the acknowledgment, reconnect and retry. The same instruction reaches one worker once and the result identifies its run and turn.

[OGM evidence](https://github.com/its-everdred/open-game-maker/blob/f95eea7beb6947613df485895b0691c7da965efb/services/api/src/review-rounds/aiur-delivery.ts#L122-L185)

### Decision history

Consumer pilot · `ogm-decision-history` · [BO-15](area-02.md#bo-15)

Reuse approved choices and keep track of later corrections.

Reuse approved choices and cite their sources. Keep defaulted, rejected and superseded choices distinct.

**Earlier evidence**  An issue may close while a related decision is still open. An approval can cover only part of a request. This scenario needs verification in a public fixture.

**Proposed test**  Flag the mismatch without inferring approval. A later correction overrides only its scope. A repeat request reaches the existing owner.

### Fork and contribute

Further research · `ogm-fork-and-contribute` · [BO-17](area-06.md#bo-17), [BO-11](area-06.md#bo-11)

Play another creator’s fork and preview its changes on your version.

Explore a reusable library for version history, visible forks, change offers, previews and integration. Keep the project’s merge rules and styling in its own adapter.

**Earlier evidence**  OGM makes private copies, displays playable forks and plans design edits on a new version. Its visual tree and estimated merge into main are tracked in OGM #2967.

**Proposed test**  Fork v8 while main reaches v10. Compare and preview the exact proposal against v10. Recheck if main moves. Verify a declined offer leaves main unchanged and acceptance preserves both histories.

[OGM evidence](https://github.com/its-everdred/open-game-maker/blob/f95eea7beb6947613df485895b0691c7da965efb/services/api/src/branches/merge.ts#L209-L255) · [Visual tree proposal](https://github.com/its-everdred/open-game-maker/issues/2967) · [Fork UI](https://github.com/its-everdred/open-game-maker/blob/f95eea7beb6947613df485895b0691c7da965efb/apps/web/src/features/game-menu/family/ForksTool.tsx#L87-L177)

### Evidence and release

Consumer pilot · `ogm-evidence-and-release` · [BO-43](area-06.md#bo-43), [BO-11](area-06.md#bo-11), [BO-57](area-06.md#bo-57)

Verify which revision actually reached the player.

Separate worker completion, merge, build, verification, publication and observed deployment. Bind each result to the revision and artifact.

**Earlier evidence**  OGM’s publication logic reads completed as merged. Verify a consumer checkout independently of private media.

**Proposed test**  Reject evidence for different bytes. An exited worker cannot publish. Prove the prior version still serves after a failed rollout and verify rollback.

[OGM evidence](https://github.com/its-everdred/open-game-maker/blob/f95eea7beb6947613df485895b0691c7da965efb/services/api/test/operator/external-game-release.test.ts#L153-L210)

### Consumer upgrades

Further research · `ogm-consumer-upgrades` · [BO-77](area-14.md#bo-77), [BO-43](area-06.md#bo-43)

Update and verify every app affected by a component change.

Offer a reusable way to identify affected consumers and move them to an exact version, independently.

Check this proposal against available consumer history. Public evidence here is incomplete.

**Proposed test**  Upgrade one dependent consumer. Prove its resolved versions and real behavior changed, an unaffected consumer kept its old version and a rollback works.

### Project setup

Consumer pilot · `ogm-project-setup` · [BO-54](area-13.md#bo-54), [BO-77](area-14.md#bo-77)

Create and test projects from an approved template.

Reuse template staging and isolated consumer checks. Keep templates, creator preferences and gameplay rules in the product.

**Earlier evidence**  OGM stages a project before exposing it. A test installs a generated project outside its parent workspace.

**Proposed test**  Generate a minimal non-game project in a temporary directory, install only selected components and run the documented example.

[OGM evidence](https://github.com/its-everdred/open-game-maker/blob/f95eea7beb6947613df485895b0691c7da965efb/packages/game-repo-template/test/standalone-install.test.ts#L33-L78)
