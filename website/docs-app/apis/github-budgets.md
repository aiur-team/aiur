# GitHub API budgets

## API budgets

With `AIUR_LEASE_DATABASE_URL`, local agents send governed `gh` budget commands to their daemon over an instance-local Unix socket. Instances using the shared store draw from one credential budget. If the socket is unreachable, the guard reports its per-host ledger fallback. Agents never receive the database URL. Remote agents keep their host-local ledger.

`aiur status` and the dashboard show cached shared daemon spend, instance count and sample age. `aiur github-cost` reports per-instance and total daemon spend. Agent `gh` calls use separate per-workspace ceilings within the shared credential budget. Without `AIUR_LEASE_DATABASE_URL`, shared admission is off.

The request pacer may refuse a read as `:shared_budget` before GitHub. Dispatch retries these holds and escalates after `agent.dispatch_hold_attention_threshold` consecutive declines; `aiur status` reports their per-resource rate as `GITHUB HOLDS`.

Daemon Core and GraphQL reads can exceed the host-local rolling minute cap when
GitHub reports more than half of the same credential's quota remaining for
that resource. The observation is valid for up to two minutes and expires at
GitHub's reset if that comes first.

Exempt reads still count toward billable usage and leave minute slots for
paced requests. The daemon's free `/rate_limit` probe can also pass the minute
cap to refresh its Core observation.

Hourly ceilings, concurrency limits, shared-store admission and GitHub
cooldowns still apply. A minute-cap decline logs the local admissions and cap
alongside the observed GitHub remaining quota and reset.

A broker admission waits up to five seconds (1.5 seconds on the Orchestrator process) for transient shared-lease saturation before returning a **local hold**: Aiur backs off, keeps the claim, and keeps attempt counters. The network request deadline starts after admission.

Agent `gh` guards wait on broker contention up to the 120-second call deadline; timeout reports `GitHub budget broker busy`. Active quota holds return their reason immediately.

On Linux, guard child processes stay in the caller's process group so caller timeouts can stop them too. On other platforms, the supervisor puts its child in a separate process group and terminates that group during cleanup.

Daemon broker commands share the admission deadline: up to 1.5 seconds in the Orchestrator and 5 seconds for other clients. There is no shorter per-command cap, so SQLite contention can use the time already allowed for admission without extending that window. Timeout handling preserves fresh cached dependency decisions.

Main-watch polling, and the base-branch fixer it drives, may hold one lease above the in-flight caps. Cooldowns, hourly ceilings and pacing still apply to it.

Startup claim reconciliation retries a release refused by a budget hold on every candidate poll without spending an attempt. It raises `startup_claim_reconciliation_failed` only if the hold lasts ten minutes.

Landing-watch observation and per-PR reads, plus issue-provenance timeline reads, wait out bounded local holds before reporting an unavailable poll or deferred dispatch authorization. Landing-watch does not retry a whole poll after processing starts, so a late hold cannot repeat earlier journal or PR actions.

`Errors.outcome/1` sorts results into `:complete`, `:held` (never sent), `:unknown` (may still apply) or `:failed`; an unknown review-thread reply is reconciled by reading the thread, never reposted.

Resident broker exits also back off as local holds; the next call restarts the
broker. Requests retain independent deadlines while sharing a transaction.
Expired work is rolled back before commit, with 50 ms reserved for commit and
reply delivery.

The resident broker checks SQLite integrity when it opens the ledger and after a
command reports corruption. It runs `REINDEX` and checks again. If damage remains,
it archives the ledger and any remaining SQLite sidecar files in a sibling
`budget.sqlite3.corrupt-*` directory, then initializes a fresh ledger.

The `system.github.budget_ledger_recovery` alert records the damage, the action
taken, and the archive path when applicable. Rebuilding resets local spend,
holds, and leases. GitHub's own quota is unchanged. A write interrupted by
corruption can be retried after recovery.

Resident brokers and current shell fallbacks coordinate access during repair.
Upgrade all resident brokers sharing the ledger together so every open
connection participates in recovery. A standalone shell fallback reports its
recovery on stderr.

The resident broker disables WAL auto-checkpointing on request connections. A
background thread runs passive checkpoints outside the serialized request loop.
One-minute measurements report latency by command type, Python queue wait,
SQLite lock wait, execution, commit, latest checkpoint duration and frames,
WAL size and age of the last successful checkpoint.

If the checkpoint worker dies or the WAL grows beyond 10,000 frames while the
checkpoint queue is idle, the request path falls back to a `RESTART` checkpoint.
A checkpoint age over ten minutes feeds the existing broker-degraded alert.

Sustained timeouts raise one `system.github.budget_broker_degraded` attention with duration; its `.resolved` clears it on recovery.

| Budget | Unit | Where to read it |
| --- | --- | --- |
| Core | REST requests | The Build page usage strip, the Units meter, `aiur units`, or `aiur usage github`. |
| GraphQL | Query points | The Build page usage strip, the Units meter, `aiur units`, or `aiur usage github`. |
| Anonymous core | REST requests made without a token | A `core:anonymous` row, present only once an anonymous read has been observed. |
| Secondary limit | Temporary abuse-control backoff | A separate Units row while the backoff is active. |
| Issue dependencies / sub-issues | Route-specific REST windows | Separate `core:issue_dependencies` and `core:sub_issues` observations in the quota snapshot; excluded from primary Core and dispatch. |

The shared provider view is available as `aiur usage github` or `GET /api/v1/usage/github`. See the provider-specific quota, attribution, and reconciliation detail in this page before interpreting those readings.

Broker command summaries include mailbox, Python queue, SQLite open, lock-wait,
SQL execution, and commit latency by request type so the slow stage can be
identified. Checkpoint duration and frame counts are reported separately.

Anonymous reads — a public `CODEOWNERS` fetch when no token is configured, for
instance — bill GitHub's 60/hour unauthenticated per-IP allowance rather than
the authenticated core budget, so they are metered in their own window. An
exhausted anonymous allowance holds further anonymous reads but never gates agent dispatch.

GitHub can return a separate `core` window on issue dependency and sub-issue
endpoints. Aiur retains those headers under route-specific resource names so
they cannot replace the primary Core window used by Units and dispatch.

The REST `/rate_limit` refresh updates Core from its `resources.core` value.
Dispatch expedites one asynchronous probe when a Core hold uses a sample older
than two minutes. Dispatch resumes when the resulting observation clears the hold.
If the quota server takes more than 250 ms to answer an admission probe, Aiur defers new dispatch until a later poll.

The GraphQL window comes from GraphQL response headers or `rateLimit` data; the
REST response's `resources.graphql` value does not update it.

The dashboard retains the last quota snapshot if a live read times out and
labels those values with their sample time and age. The meter raises
`system.github.quota.sample_stale` when it has gone over ten minutes without a
quota sample; a new sample clears the condition so a later stale period alerts
again.

### Where the budget went

`aiur usage github` exposes observed quota windows, reconciliation fields and
ranked callers for Core and GraphQL in the shared usage envelope. The caller
rows include calls, points, points per hour and each caller's share of attributed
points in that resource.

Core includes daemon REST routes and governed worker
`gh` commands. A worker row counts a wrapper invocation as one request, and one
invocation can send multiple HTTP requests. Use `aiur github-usage` to see quota for
each credential.

The deprecated
`aiur github-cost` command retains its caller ranking and `--budget` and
`--format` selectors; `aiur github-usage` retains its per-actor broker report.

`aiur github-cost` says which code path spent it, ranked by points and by points per hour, for one budget at a time.

| Column | What it means |
| --- | --- |
| `CALLER` | The code path that issued the call, not the ticket it was issued for. A batch query naming 33 tickets is one poller, so it is one row. |
| `POINTS` | What the calls cost the budget in the current window. |
| `POINTS/HR` | The rate the caller is running at, extrapolated from the elapsed part of the window rather than a whole hour. `unknown` when too little of the window has elapsed to extrapolate from. |
| `SOURCE` | `reported` when GitHub priced the call itself through a `rateLimit { cost }` selection in the query, `estimated` when it did not and the call is counted at one point. GraphQL queries are instrumented automatically; mutations and REST calls are counted per request. |

The broker's REST `endpoint_family` follows the API route. Repository endpoints
use the first resource after `/repos/{owner}/{repo}`; a bare repository read is
`repository`. Global endpoints use their first path segment, including `/app`,
`/installation`, `/orgs`, `/user` and `/users`. A URL with no path falls back to
`rest`.

This makes those admissions visible by endpoint; it does not itself reduce
quota. Use `aiur usage github` for code-caller attribution.

The daemon checks Core callers once a minute using the same points-per-hour
calculation as the caller ranking. A caller exceeding 20% of the observed
Core limit raises one named attention per quota window. Worker wrapper calls
and free `304` responses do not contribute to that alert.

### Ownership callers

The ticket ownership refs (`refs/aiur/owners/<ticket>`) add two callers:

- `ownership_ref_read`: single-ref reads (one GraphQL point, never cached, since a cached owner would defeat the compare-and-set; a transient `Something went wrong` error is tried up to three times, including a write's re-read, but not the push fence's check) and the `list_owned` listing.
- A single-ref read still failing with a server error (`Something went wrong` or a 5xx) is answered through REST: three uncached Core requests (repository, ref, `owner.json`), or two when there is no ref.
- With ownership on, each poll lists once with a conditional REST `git/matching-refs` request. A `304` is free and reuses the held records. When any ref moved, the poll costs one Core request plus one GraphQL read per 100 refs.
- `ownership_ref_write`: the git object REST calls and the `updateRefs` compare-and-set. A write refused with a GraphQL `errors` result or a 422 while the ref is unchanged is retried up to three times, each costing one re-read and one `updateRefs`.
- Lease heartbeats use both callers: one read and one write (three git object calls plus `updateRefs`) per running ticket every 15 minutes, made only when half of the 30-minute lease is left. The per-minute renewal check itself makes no GitHub call.
- Automatic gateway placement uses the same ownership write caller to assign an absent or released ref with the already observed before-OID.
- External claims, heartbeats, releases and expiry sweeps use the same ownership callers. Listing claims uses the ownership-ref listing; each expired claim released by a sweep also needs an uncached read and a compare-and-set write.
- Rework delivery and external acknowledgement read the ownership ref before and after the state write. Forwarding uses the registered gateway control connection.
- Neither caller is a leader-fenced repo-global write.

Below the ranking, one reconciliation line per budget compares the sum of the
rows against `limit - remaining` on the credential's own window:

| Line | What to do |
| --- | --- |
| `reconciles` | The ranking accounts for the window's spend. |
| `N points unattributed (spend outside this process)` | Expected. Anything else using the same credential — a shell `gh` call or external script — is spend this process never saw. It bounds how much of the window the ranking explains. |
| `DOES NOT reconcile — attributed more than was spent` | A double count in the accounting. Points cannot be spent twice, so this is a defect worth reporting. |
| `not measurable` | No window has been observed yet. Not the same as zero spend. |

The command reads the meter the daemon already keeps and issues no GitHub
request of its own, so checking it is free.

### Reading these numbers without fooling yourself

Three traps have each cost a run more than an hour. All three produce a figure
that looks like a leak and is not.

**A daemon restart invalidates reconciliation for the rest of the window.**

The daemon's attribution window restarts with the process; GitHub's does not.
Points spent before the restart stay in `limit - remaining` and appear in no row of the ranking.

So the unattributed figure is inflated by exactly that much until the GitHub
window rolls. Wait for the reset before comparing attribution against the credential's window.

**The unattributed figure is not a leak.**

As the table above says, it is expected. It counts anything sharing the
credential that this process did not issue: a shell `gh` call, a script minting
its own installation token. Another Aiur daemon's admissions and holds are
shared when both use the coordination store, although point attribution remains
local to each daemon.

A monitoring loop sampling the API on the same credential *is itself* unattributed spend, so an investigation can widen the gap it is measuring. Baseline with the fleet quiet and your own tooling stopped.

**Agent `gh` calls do not bill the daemon's credential.**

Agents hold the bot PAT; the daemon under App auth holds an installation token.
Those credentials have separate GitHub windows. Agent calls from local instances
sharing the bot PAT now share that credential's budget through the daemon broker;
the daemon's App pool remains separate.

Under `tracker.github.publication: daemon` agents hold no PAT. Their governed
`gh` reads are anonymous and meter against GitHub's anonymous Core allowance.

Caller rows prefixed with `agent-shell:gh` are worker commands. With App auth, their spend belongs to the bot PAT's window. The resource ranking groups observed callers across credentials, so read those rows alongside the credential windows.

GitHub's window is credential-wide, while daemon attribution covers only calls
observed since that daemon process started. A restart can therefore leave spend
in the GitHub window that has no matching daemon-side attribution.

Calls from other tools using the same credential are also outside this process's
attribution; they are not evidence of duplicate accounting by themselves.

Agent `gh` calls use the bot PAT while the daemon may use an installation
token. Those credentials have separate budgets and windows, so agent activity
does not explain spend in the daemon's App pool.

Related: a low read-cache hit rate is not automatically a defect. See
[Shared agent reads](/apis/github-agent-cache#shared-agent-reads) for what the cache refuses on purpose
and why refusing is correct.

### Credential pooling

GitHub's budgets are per credential. An operator who holds more than one
credential can let the daemon spread read traffic across them instead of
exhausting one, by listing them under `tracker.github.credentials`:

```yaml
tracker:
  github:
    credentials:
      - id: app
        kind: app_installation
        identity: my-aiur[bot]
        writes: true
      - id: machine
        kind: machine_user
        identity: my-bot-account
        token_env: MACHINE_USER_TOKEN
        writes: true
      - id: operator
        kind: human
        identity: my-login
        token_env: OPERATOR_TOKEN
```

An empty list — the default — is the single-credential setup and is unchanged by any of this.

Identity order is GitHub Apps, machine PATs, then human PATs. Configure PATs
under `tracker.github.credentials`. Within each tier, selection uses the
most remaining budget. A tier is skipped only when all eligible credentials
have an observed exhausted window. The built-in identity follows the daemon's
auth: App first, otherwise machine PAT.

The global `GITHUB_APP_*` variables configure one App installation; distinct
App installations per daemon are not yet supported. The default deployment
uses the OGM App for core and OGM, and the aiur App for aiur, archon and khala.
Configured `its-applekid` and `its-everdred` PATs are later fallbacks where
they have repository access.

The timeline read used to verify who applied a dispatch label stays pinned to
the built-in daemon identity. This preserves the `allowed_users` dispatch
authorization rule when other identities are available for ordinary reads.

Core and GraphQL are chosen separately. They are separate budgets on separate
windows, so REST core sitting near-idle is not headroom a GraphQL query can spend.

Headroom comes from the `x-ratelimit-*` headers of calls the daemon was already
making, so selection costs no budget of its own.

The dashboard's primary GitHub window follows the daemon's primary credential.
Readiness checks that use the operator-only `AIUR_CI_READINESS_TOKEN` do not
replace it; other credential windows remain available in `aiur usage github`.

Readiness requests carry an explicit non-primary identity. Requests without a
resolved credential identity are retained under their token fingerprint and
never update the primary window. The primary meter changes only for requests
identified as the primary credential.

A credential with no observation this window is treated as probably full rather
than as empty, and ties resolve to the primary credential.

`aiur status` prints a `GITHUB BUDGET <id>` line for each configured identity
with its observed remaining Core and GraphQL budget; an unobserved window is
shown as `unknown`. It also prints the per-resource GitHub hold rate. The
`aiur github-usage` report includes the same remaining figures alongside
credential identity and admissions.

#### Writes stay on their own identity

A `human` credential is read-only and cannot be configured otherwise.

Every write GitHub records against a person's token is attributed to that
person: their name on the comment, their account in the audit trail.

Aiur's merge policy also depends on agent pull requests and the reviewing human
being different identities. Pooling writes would break that at random.

Pool the reads, which is where the budget actually goes. Leave comments, labels,
merges and pull request creation where they belong.

#### What pooling is worth

Each credential carries its own hourly budget, so three credentials raise the ceiling roughly threefold.

That is headroom, not a fix. A fleet burning more than its combined ceiling
still exhausts it, just later.

The pool total is also a ceiling rather than a balance, because the credentials'
windows reset at different moments. Pooling buys margin while the burn itself is reduced.

## History label writes

[Optional history label writes](/reference/build-history-commands#optional-history-label-writes) spend one Core `POST /issues/:n/labels` per label on confirmed, closed historical tickets, using the daemon credential.

Label creation and label POSTs share a persisted rolling window: at most `build_queue.max_writes_per_minute` requests per minute (default 20) and 60 requests/h by default, capped at half the effective agent Core ceiling (125 when disabled). Restarting preserves both limits.

Ledger callers `history_label_backfill_ensure` and `history_label_backfill_post` distinguish label creation from issue-label writes and from normal feature projection.

The minute ceiling applies to this job; the build queue and feature projection retain their own ceilings.

The job makes no remote reads or idle requests. Budget holds and rate limits defer writes durably until reset. Plan output includes label creation requests and names code-derived cost as unmeasured; it claims no saving.
