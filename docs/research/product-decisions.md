# Product decisions

### Initiative effort shares

- Initiatives have relative effort shares as well as queue positions. Ready work
  shares agent slots; unused capacity flows to other ready work.
- The scheduler assigns work to machines without per-machine percentages.
  Shares are separate from provider quotas, pressure thresholds and fast-lane caps.
- Ticket: #8050; placement: #8311. CPU cgroup weights follow slot shares.

This is the record of product and direction decisions made by Kevin, the
operator. It lives in the repository so every machine, Executor and worker reads
the same decisions.

**Rule for Executors and agents:** when Kevin gives product direction or answers a
product question, add an entry here in the same session. Do not record it only in
agent memory, a ticket comment or a chat. Engineering details belong in tickets and
code, so record only the decision and its reason. Read this file before you plan or
review work that touches the areas below.

Entries are newest first. Each one has a date, the decision, the reason, and the
tickets that carry it out.

## 2026-12-12

### Aiur supplies the shared Activity views

Aiur is the source of truth for the ticket data, List, Kanban, Timeline,
Build Order and ticket detail used by OGM. This gives both apps the same ticket
status, ordering and selection behavior. OGM applies its Glass theme and
provides its authorized host actions.

- Decision and implementation [Aiur #9036](https://github.com/aiur-team/aiur/issues/9036) and [OGM #2598](https://github.com/its-everdred/open-game-maker/issues/2598).

## 2026-12-03

### DecisionStore-down worker handoffs stay fail-closed

When DecisionStore availability prevents confirming whether a ticket has a
delivered override, refuse the worker handoff with a clear retry reason. Do not
count that refusal as a failed worker turn. Retry the handoff automatically
with bounded backoff after the store recovers; do not add a second storage
contract to classify override presence.

- Decision and implementation: [#7263](https://github.com/aiur-team/aiur/issues/7263#issuecomment-7394676120).

### Lifecycle design

Follow Gas City and Beads where they provide the same mechanism. Their single
status per ticket guides lifecycle writes in Aiur. GitHub remains the authority
for ticket state, and Aiur keeps separate CI, review, and merge-queue states
because those phases have different owners and separate timing measures.

Use the Beads statuses `open`, `in_progress`, `blocked`, `deferred`, and
`closed` for ticket disposition. Use the Beads categories `active`, `wip`,
`done`, and `frozen`, with a materialized `is_blocked` readiness flag based
on dependency evidence.

- Decision [#8623](https://github.com/aiur-team/aiur/issues/8623#issuecomment-7381053636).
- Status and readiness decision [#8626](https://github.com/aiur-team/aiur/issues/8626#issuecomment-7381055884).

### Final merges finish tickets

Kevin confirmed that the final merge closes the ticket and releases its worker
slot immediately. Creator outcomes and post-deploy checks go into one follow-up
Command so they can be recorded after completion. This reverses #8052 and is
implemented by #8616. Epics still require completed child work.

### Ready tickets and backlog triage

- File tickets with acceptance criteria and a feature or epic link as ready so
  they can dispatch immediately. The operator still places new feature scope in
  the build order. Worker follow-ups stay parked for daily triage.
- Run one pass over parked and unlabelled issues. Accept ready work, record a
  reason for each hold, and close obsolete work. Check the acceptance list
  before closing a finished program's acceptance ticket. Preserve issue history.
- Ticket and approval [#8619](https://github.com/aiur-team/aiur/issues/8619#issuecomment-7380966411).

### Operator hold expiry

Operator holds expire after 24 hours by default. Operators can renew a hold,
and Aiur reminds them before it expires. A deadline lets unattended holds
clear without requiring the operator to revisit each ticket.

- Ticket and decision [#8621](https://github.com/aiur-team/aiur/issues/8621#issuecomment-7380966941).

## 2026-12-02

### Gateways: independent machines with one reconciled view

Full intent: [multi-gateway/intent.md](multi-gateway/intent.md).

- Each machine ("gateway") is an independent aiur instance that works tickets in
  parallel. A machine must never wait on another to file tickets, run CI or
  dispatch work. There is no leader machine and no shared database.
- Gateways are registered so that the dashboard and the Executor see **one
  reconciled story of each repo's state**, not separate dashboards and data sets.
  An unreachable gateway shows its last-known data and age; it never blocks local
  work.
- This is a step toward a hosted aiur that runs many repos, with sandboxed agents
  per repo, and that one Executor and one user can reconcile. The data model stays
  gateway-agnostic, so a hosted instance registers as one more gateway.
- Duplicate work is prevented with GitHub-based ownership, not a shared store.
- In the short term, one Claude Executor per machine is acceptable.
- Tickets: epic #8484, reconciled view #8529, ownership on OGM core #8487.

### Dashboard gateway card

- Show the gateway's remote agents and local queue on the card. When the gateway
  becomes unreachable, keep the last-known rows visible with their age.
- The Executor will add the card to the dashboard's Claude Design canvas for
  Kevin's approval. The API and CLI can proceed while the card design is pending.
- Ticket and decision: [#8490](https://github.com/aiur-team/aiur/issues/8490#issuecomment-7354722791).

### Package publishing is the Executor's daily job

- Public packages (`@aiur/contracts`, `@aiur/conversation`, later ones) publish
  at most once a day, and only when the package changed since its last publish.
- Publishing is separate from the aiur CLI release; a package problem never
  blocks the CLI.
- The Executor runs the publish workflow; a daily scheduled dry run reports
  which packages have unpublished changes.
- Ticket: #5936 (PR #8540).

### Agent review with auto-merge for aiur and OGM

- Repos choose human review or agent review. aiur and OGM core use agent review.
- In agent review, the worker runs `/ce-code-review` on its final head, implements
  or declines each finding with a reason, records the result in the PR body,
  and enables auto-merge itself. After requested changes are implemented, it
  re-enables auto-merge without waiting for a new approval.
- The worker posts its findings as a PR review comment. It fixes real findings
  only at the top N priority levels (`agent_review_fix_up_to_priority`, default 2:
  the top two tiers). aiur and OGM use 2.
  Lower-priority nits are listed without fixing them, preferring simple code.
- A human or Executor request-changes still blocks the merge. CI, workflow,
  credential and agent-prompt changes still need human review.
- Ticket: #8555.

### Lint never reaches the merge queue

- Agents must pass the same lint guards as CI before a PR goes up, and the
  handoff refuses a PR without a passing pre-pr result on its current head.
- Why: #8473 passed pre-pr, which skipped the CI lint guards, then failed
  merge-group lint and stalled the queue for about an hour.
- Lint runs before the PR and again after the final changes, before merge: the
  pre-pr PASS must name the exact head that is handed off or armed for auto-merge,
  and the merge-queue CI lint job stays required.
- Tickets: #8537, #8565.

### The NUC is always on; webhooks must never fail silently

- The NUC may be assumed always on. It can host always-on duties such as the
  public GitHub webhook ingress that relays events to the other gateways.
- Webhook delivery must be monitored: the PC's tunnel was down for 10 days
  (2026-11-22 to 12-02) without an alert, and aiur polled GitHub instead.
- The PC webhook tunnel starts at boot.
- Approved 2026-12-02: a public webhook endpoint on the NUC. It is one Cloudflare
  tunnel path that only accepts signed GitHub webhooks; everything else returns
  404, and the dashboard and API stay tailnet-only. It adds webhooks for
  open-game-maker and open-games, relayed to other gateways over the tailnet.
- Comment polling is only a backstop: one repo-wide read per minute (#8534).
- Ticket: #8535.

### Gateway rollout choices

- The multi-machine proof runs on OGM core (open-game-maker) now, because it is
  the repo that runs on both machines.
- Merging to one daemon per machine may happen in any quiet hour, PC first. The
  operator's own NUC daemon is never touched.
- Finishing the existing Elixir gateway modules is exempt from the Rust/TS
  language cutoff. New subsystems still follow it.
- A self-hosted Postgres shared store is **on hold**. It would add shared
  GitHub-budget accounting, pause-all across machines, a repo leader and shared
  queue order. It would not reduce GitHub calls; caching does that. Revisit later.
  Ticket #8492 is parked.

### Review policy: low-risk PRs skip Executor review

- PRs that change only docs, only tests, or only flaky-test quarantines merge on
  green CI without Executor review. All code changes still get Executor review.
- Reason: on 2026-12-02, 13 PRs waited on a paused Executor and the fleet sat idle.
- Ticket: #8527.

### Runtime settings need the operator token

- `aiur set` always requires the operator token, even locally. Workers run as the
  same Unix user, so a tokenless local path would let them change settings until
  worker sandboxing (#8047) ships.
- Ticket: #6075 waits on #8047.

### Worker sandbox egress

- The default worker jail allows model traffic only to the exact HTTPS origins
  configured for the dispatched provider, validated before the worker starts.
  Unknown origins are denied.
- Ticket: #8047 (DEC-007 in its plan).

### Dashboard design

- The Alerts and Report pages are removed from the dashboard design: they
  duplicated Commands.
- Build page: views, filters and sort sit in one toolbar row. Workflows and
  Gateways are views or filters inside Build, collapsed by default.
- All visible UI changes start from the Claude Design canvas and the shared
  component library (#8325, #8326).

### Stale Commands

- Placeholder Commands with no real question are retired (mooted with a reason),
  not left open.

### Docs example #2975

- Update the obsolete Build Order docs example to the current Build interface; do
  not retire it.
