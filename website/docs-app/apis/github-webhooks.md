# GitHub webhooks and resource cache

## Comments arriving twice

A comment can reach Aiur down two paths: a webhook delivery, which is free and arrives first, and the comment sweep, which reads it back from the API.

Both must exist. Deliveries are genuinely lost — measured here, 9 of 100 returned `502` during a daemon restart, GitHub retried none, and none arrived later. A sweep that skipped webhook-backed repositories would drop those comments silently.

Aiur therefore records each comment it has processed by its identity, and both paths write to the same record.

| Situation | What happens |
| --- | --- |
| Delivery arrives | The comment is published once. The next sweep reads it, recognises it, and does not publish it again. |
| Delivery is lost | Nothing recorded it, so the next sweep publishes it. No delay beyond one poll interval. |
| Older comment lost, newer one delivered | The older one is still recovered. Suppression is per comment, not "everything before the newest thing I saw". |
| Daemon restarts | The record is on disk, so a comment handled before the restart is not re-published after it. |
| A comment is edited | The agent wakes again. The record stores the comment's `updated_at`, so an edit is a new state of that comment rather than a repeat of it. |
| No webhook installed | Nothing is ever recorded by a delivery, so nothing is ever suppressed. Polling behaves exactly as it did before. |

When a worker updates a match through ticket intake, the configured daemon
login's marked comment delivers a link to the receiving worker. The webhook
and comment sweep share deduplication for that notice. The follow-up text
stays in the linked GitHub comment.

Inline review comments on a pull request coalesce per **review thread**, not per comment. A review thread is one finding plus its replies, so a reviewer adding several comments to one thread wakes the agent once.

The webhook resolves a delivered comment's thread from the comment's own node id, so both pipes key inline feedback the same way. A follow-up comment on an already-woken thread within the one-hour replay window does not wake a second time; it wakes once the thread is re-read after the window passes.

If the delivery cannot be resolved to a thread, it is keyed on its own comment id as before — a duplicate wake is recoverable, a dropped delivery is not.

If the record is unavailable or unreadable, Aiur behaves as though it were absent: it publishes, and the existing one-hour replay window catches short-range duplicates. A duplicate wake is recoverable; a dropped comment is not.


## Ticket discussion and description updates

Aiur queues trusted issue comments and description edits for the worker's next safe checkpoint. A description edit comes from the `issues.edited` webhook when the body changes. Comment polling also picks up comments that miss the webhook.

New input on a ticket waiting for CI or human review can move the ticket to rework when it has an open PR. Operator holds, blocking Commands, and approved PRs in the merge queue keep the input queued. Agent and bot echoes do not wake workers.

Existing comment reactivation and review routing still run. Transient wake failures retry and raise an attention when they reach the retry limit.

In single-account mode, the GitHub guard records a short-lived receipt for an agent’s explicit `gh issue edit` body write. Aiur compares the receipt with the webhook’s ticket, body digest, and update timestamp before suppressing the echo. Subsequent edits remain eligible even if they retain a legacy authorship marker in the description.

Ticket intake records the same receipt for its description update. The
receiving worker gets the linked comment notice, and the description write
does not trigger a second wake.

## One record for one resource

The record is not only a set of marks. Aiur keeps the resource GitHub returned — the comment, the issue, the pull request — addressed by what it is: type, owner, repository, id.

It is not addressed by which code path asked for it. So a resource read down one path answers every other path.

Each entry carries when it was recorded, which path recorded it, the resource's own `updated_at`, and an `ETag` where GitHub provides one.

When a path deposits the resource itself, that is written to disk alongside the marks, so a restart does not re-buy state the daemon already had. Keeping only the `ETag` would not achieve that: a validator sent for a resource Aiur no longer holds earns a `304 Not Modified` with no body — a spent request that returns nothing usable.

Every write that changes what a reader could see is announced, so anything watching that resource learns about it without asking GitHub. A change costs one API call at most, no matter how many things were watching.

A webhook delivery is the cheapest writer of all — GitHub has already paid for the round trip, and the delivery arrives before any sweep would have read the same object — so every delivery for a tracked repository deposits the state it carries, whether or not it also wakes an agent.

| Delivery | What it deposits |
| --- | --- |
| Any comment activity | The issue or pull request the comment hangs off, with its label set. |
| Comment created or edited | That comment as well. |
| Review submitted, edited or dismissed | The review, and the pull request. |
| Pull request, any action | The pull request — including a `synchronize` push, which wakes CI reconciliation rather than publishing. |
| Issue, any action | The issue and its label set, whether or not the action is one Aiur reacts to. |
| Check run | The matching run inside a complete CI-context snapshot already established for the same head. A lone delivery never invents the rest of the collection. |
| Review thread resolved | The matching thread inside a complete review-thread snapshot already established for the pull request. |
| A comment or issue is deleted | Nothing is deposited and the held body is discarded, because serving an object that no longer exists is worse than not holding one. |
| A delayed delivery carrying older state | Refused. A body cannot walk a resource backwards and then be reported as freshly fetched. |

For ticket-branch PRs, a webhook's REST-shaped body replaces the cached branch row. The store retains the sweep poll's GraphQL-only review and landing fields only when the PR head SHA and `updated_at` still match; a changed PR invalidates those facts until the next poll.

Verified PR `opened` and `synchronize` deliveries also retain the head update time. Review or poll updates preserve that evidence only for the same PR and head SHA; an otherwise observed head change clears it. Command overrides use this timestamp to distinguish a push after delivery from a delayed observation of earlier work.

The cached ticket-PR reader accepts a partial poll update when that verified head evidence survives. Poll-only bodies and changed heads without delivery evidence remain unavailable; the existing freshness bound still applies.

A deposit records what Aiur is *holding*, never what it has *handled*. The two are separate facts: only a successful publish marks a comment processed, so caching a body can never suppress the event for it — including for a change Aiur made itself, where the body is cached and the self-loop stays filtered.

A cold, corrupt or stopped cache falls back to fetching. It costs throughput, never correctness. The cache persists up to 1,000 timelines per repository with event IDs, event types, timestamps, label names, and actor logins. Each page keeps its own validator. A refused timeline logs the caller and defers reads for 60 seconds.

After a handoff restart, adopted tickets skip first-poll authorization but keep their fresh lifecycle state.

Comment, CI, and review-thread pollers consult these complete snapshots before
building their GraphQL documents. A poll-written snapshot is only a baseline;
it does not suppress the next poll. When a verified delivery advances that
baseline, the matching collection is eligible for 30 seconds.

During that window Aiur omits `reviewThreads` or the delivered `CheckRun`
fields. Legacy commit statuses, `reviewDecision`, `mergeable`, and other strict
verdict state remain live reads.

Successful polls write complete selections back so the next delivery and poll
converge on the same state. Partial, stale, poll-only, head-mismatched, or
unavailable entries fall back to GitHub. A review-comment delivery invalidates
the complete thread snapshot because one comment cannot prove the collection.


## Optional webhook

The webhook shortens reaction time for repository events while polling continues as a reconciliation path.

| Setting | Value |
| --- | --- |
| Payload URL | `https://<your-host>/api/v1/github/webhook` |
| Content type | `application/json` |
| Secret | The signing secret Aiur reads from `webhooks.secrets_file` or `AIUR_GITHUB_WEBHOOK_SECRET`. |
| Signature | GitHub `X-Hub-Signature-256`, HMAC-SHA256 over the raw request body. |
| Events | `issues`, `issue_comment`, `pull_request`, `pull_request_review`, `pull_request_review_comment`, `pull_request_review_thread`, `check_run`, `check_suite`, `push`, `branch_protection_rule`, `repository_ruleset`, and `repository`. |

The hostname is yours to choose — `hooks.aiur.dev` is this operator's setup, not a requirement. Hosted instances can receive deliveries directly at their HTTPS `server.public_url`; they do not need a tunnel. Home instances can use a Cloudflare tunnel (`cloudflared tunnel --url`) when they have no public ingress.

Each instance needs direct or relayed deliveries. For direct delivery, create a repository webhook for each receiver. A gateway fleet can instead point each repository's webhook at a shared ingress.

This setup uses repository webhooks because a GitHub App has one webhook URL per App and cannot fan deliveries out to several instances.

`POST /api/v1/github/webhook` authenticates by the `X-Hub-Signature-256` digest over GitHub's original request body. With `webhooks.secrets_file` set, Aiur looks up the signing secret by the lowercase repository name in the payload. An unlisted repository or unreadable file fails closed. Without that setting, Aiur uses `AIUR_GITHUB_WEBHOOK_SECRET`.

Select every event listed above so `pull_request_review_thread` deliveries reconcile immediately while the scheduled comment sweep remains the loss-recovery path.

| Delivery | Result |
| --- | --- |
| Signature header absent, malformed, or mismatched | Rejected with `401`. |
| No signing secret configured | Rejected with `401` and a needs-attention `system.github_webhook.secret_missing` alert. Repositories omitted from a configured secrets file receive `401`. |
| Legacy SHA-1 `X-Hub-Signature` header | Ignored; never accepted as a fallback. |
| Body larger than 25 MB | Refused, matching GitHub's own delivery ceiling. |

| Webhook state | Polling behavior |
| --- | --- |
| Not configured | Polls at `polling.interval_seconds`. |
| Configured but never delivered | Polls at the full interval. Raises an attention if polling observes activity and no delivery arrives within the silence threshold after startup. |
| Delivering | Uses the configured `webhooks.poll_widen_factor` for slower reconciliation polls. |
| Silent past the threshold | Returns to full polling and raises an attention; a later delivery restores webhook mode. |

For prompt repository-configuration refresh, also subscribe the live hook to `push`, `branch_protection_rule`, `repository_ruleset`, and `repository`. Pushes to the tracker base or repository default branch, plus `repository` deliveries, retire repository-config entries.

The one-hour `:repo_config` TTL requires Aiur to observe both `branch_protection_rule` and `repository_ruleset`. A push or another event alone does not prove both rule-change families are delivered, so the TTL stays at five minutes until both are observed. The daemon does not change a live hook's subscription.

A proven webhook also lengthens the daemon's read-cache TTL: a delivering repo gets hour-long `ReadCache` TTLs, because a delivery retires the reads it makes stale — the TTL is only a backstop.

A repo that is not proven (or degraded back to full polling) keeps 30-second TTLs, and degradation collapses the TTL immediately.

Repository-configuration reads (`:repo_config`) keep a five-minute TTL until Aiur observes both `branch_protection_rule` and `repository_ruleset` deliveries. Push, repository, issue, pull-request, and check-run events do not establish that both rule-change families are covered. If the webhook mode degrades to polling, the recorded event coverage is cleared.

See [Configuration](/reference/configuration#webhooks) for the repository list, silence threshold, sweep interval, and widen factor.

## A shared gateway ingress

1. Choose an always-on gateway. Publish only `POST /api/v1/github/webhook` through its GitHub-facing tunnel. Route all other paths to a 404. Keep the dashboard and `/api/v1/gateway/github-webhook` on the tailnet.
2. Enroll the ingress with each receiving gateway so the ingress registry has the receiver's HTTPS tailnet URL, pinned gateway ID, and token reference. On each receiver, the ingress registry entry must explicitly list the peer-bound token name under `allows.credentials` and grant it `relay`. To enroll a new ingress, use `aiur gateway invite --grant relay` on the receiving gateway and confirm the relay grant there after enrollment. For an existing ingress, use `aiur token create <name> --peer <ingress-id> --categories relay` on the receiver, list the new name in the ingress peer's `allows.credentials`, and point the ingress's receiver entry at the new token. Confirm `aiur gateway grant <ingress-peer> relay` on the receiving gateway.
3. On the ingress set `webhooks.repos` to the repositories expected to deliver, and set `webhooks.relay_targets` to the registry names of the gateways serving each repository. On each receiver list the repositories it polls in `webhooks.repos`. Configure the same per-repository signing secret on the ingress and each gateway receiving that repo. Use a mode-0600 JSON file and lowercase repo names with `webhooks.secrets_file`.
4. In each repository's webhook settings, point the active JSON hook at the ingress URL, supply its signing secret, and subscribe to the events in the table above. After GitHub shows a successful delivery to the new ingress, retire any old hook that should no longer receive traffic.

For example, a Cloudflare named tunnel forwarding to the NUC's local receiver on port 4000 can use these ingress rules:

```yaml
ingress:
  - hostname: hooks-nuc.aiur.dev
    path: ^/api/v1/github/webhook$
    service: http://127.0.0.1:4000
  - service: http_status:404
```

For the NUC rollout, check all four repositories using the repository administrator's `gh` credential and the deployed ingress URL:

```bash
aiur doctor --webhooks https://hooks-nuc.aiur.dev/api/v1/github/webhook \
  aiur-team/aiur aiur-team/khala its-everdred/open-game-maker its-everdred/open-games
```

The check uses GitHub's [repository webhooks API](https://docs.github.com/en/rest/repos/webhooks) with Webhooks read permission. It reports missing subscriptions and the latest delivery's HTTP status. A failed API read is reported as unavailable. The check makes no changes to GitHub.

The ingress accepts HTTPS relay destinations at IPv4 addresses in `100.64.0.0/10` or IPv6 addresses in `fd7a:115c:a1e0::/48`. For a `.ts.net` hostname, every DNS answer must be in those ranges. The relay connects to a checked address and uses the configured hostname for TLS. For an additional private HTTPS destination, add its exact hostname or IP to `webhooks.relay_allowed_hosts` on the ingress. A refused peer gets a warning and an attention once per daemon run.

The ingress forwards the original body, signature, event and delivery ID to each configured peer. Receivers authenticate both the enrolled ingress and GitHub's signature, then admit the delivery through their normal deduplication path. A successful admission or duplicate returns a gateway-specific acknowledgment.

Each peer has independent send capacity. The ingress retries unacknowledged sends for up to five minutes using a bounded in-memory queue, so a restart or overflow can drop queued relays. If `webhook-replay` is missing, the ingress raises one attention and expires queued deliveries at the same five-minute limit.

Every receiver continues reconciling with GitHub by polling and returns to the full interval when polling corroborates a delivery gap.

`aiur status` reports the last delivery age for each known repository in the `WEBHOOKS` line. Delivery ages begin when the daemon starts. A replay keeps its original ingress timestamp so a recovered connection cannot make an old delivery look new.
