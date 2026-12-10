# GitHub credentials and security

## Who Aiur trusts

| Source | Trust rule |
| --- | --- |
| Comment commands and review-driven rework | Accepted only from configured trusted/daemon/bot accounts, the repository owner, or CODEOWNERS logins verified in the current refresh. |
| Unresolvable CODEOWNERS | Failed teams contribute no members, including previously trusted members. Status/dashboard show the cause and age; sanitized comments remain visible to the Executor but untrusted bodies never enter agent digests or commands. Incomplete path ownership is unknown. |
| The agent bot identity | Cannot trigger its own work; its state labels need a prior trusted triage or daemon queue action. |
| The daemon identity | A daemon label event authorizes dispatch when it matches a queue write recorded in daemon-private local state. `aiur --todo`, ready ticket intake, and orphan recovery of a previously authorized daemon claim can record that evidence. Without a receipt, the daemon login follows the rules for other non-allowlisted actors. |


Dispatch alerts and idle rows in `aiur status` and `aiur agents` show the
authorization source, actor, label event ID, and reason when available.

`authorization_deferred` names a provenance check that could not complete, such as
a budget hold or timeline request failure. Human-review, CI-wait, and error tickets
carry a lifecycle wait.

`provenance_unchecked` means the issue reached dispatch before a provenance
check ran. Aiur logs these dispatch reasons when they change.

A daemon-filed `experiment-analysis` ticket can dispatch after normal label authorization fails only when its body marker matches an **open local analysis request**, including a constant-time nonce check. The request must name that exact issue number and URL and record its daemon author login.

The creator must also match the current daemon identity. Every actor adding or removing an `agent:*` label must be the daemon or configured agent bot; third-party or missing actors deny this fallback. Missing, unreadable, closed, or unattached local requests confer no trust.

A corrective Command ticket uses the same creator and label-actor checks. Its exact issue number, URL and override marker must match a corrective-ticket link in the daemon’s durable Command journal. A copied marker or a ticket created before its link is persisted confers no trust.

The [private held conversation flow](/concepts/conversations#private-held-starts) requires a local release receipt even when a trusted actor labels the backing issue. The receipt must match the issue number and URL.

Registered local checks retain their owning process; a stopped owner cannot authorize dispatch.

The optional experiment store registers this check; without it, ordinary authorization applies.

## GitHub App authentication

Local instances use a short-lived GitHub App installation token when App credentials are configured. Otherwise, they use `GITHUB_TOKEN` or the `gh` keyring.

Hosted instances (`instance.mode: hosted`), environment-only deployments, and deployments declaring persistent state default to App authentication. They reject PAT auth unless `AIUR_GITHUB_ALLOW_PAT=1` explicitly opts into `GITHUB_TOKEN`; when both the App and PAT are configured, the App wins.

Installation tokens identify the machine integration, are scoped to one installation's repositories, and expire after about an hour. The dashboard's GitHub quota card shows whether the daemon is using a GitHub App, a PAT, or the `gh` keyring.

### Set up the App

Create a GitHub App under **Settings → Developer settings → GitHub Apps** and install it on the target repository with only these repository permissions.

| Permission | Grant |
| --- | --- |
| Contents | Read and write |
| Issues | Read and write |
| Pull requests | Read and write |
| Checks | Read (CI failure annotations) |
| Actions | Read for main-watch attribution and queued-run census; write for canary and automatic failed-job reruns. |
| Administration, Secrets, Workflows | Never |

GitHub always adds `Metadata: Read-only` implicitly. Generate and download a private key (`.pem`); it can mint installation tokens for every repository the App is installed on, so keep it in a secure store.

For webhook delivery, subscribe the App to `issues`, `issue_comment`, `pull_request`, `pull_request_review`, `pull_request_review_comment`, `pull_request_review_thread`, `check_run`, `check_suite`, `push`, `branch_protection_rule`, `repository_ruleset`, and `repository`. See [webhook setup](/apis/github-webhooks#optional-webhook) for endpoint details.

A container `aiur init` prints this event list and the permissions above.

### Configure the daemon

The daemon reads App credentials from the same `.env` the launcher sources; they are never written to `.aiur/config`.

| Variable | Purpose |
| --- | --- |
| `GITHUB_APP_ID` | The App's numeric id. |
| `GITHUB_APP_INSTALLATION_ID` | The installation id from the installation URL. |
| `GITHUB_APP_PRIVATE_KEY_PATH` | Path to the private-key PEM file; preferred. |
| `GITHUB_APP_PRIVATE_KEY` | Inline PEM alternative; use one or the other. |

`GITHUB_APP_PRIVATE_KEY_PATH` wins over the inline value. A container platform may inject the PEM as `GITHUB_APP_PRIVATE_KEY`; Aiur uses that content without requiring a key file. When App credentials are configured, the daemon authenticates with a fresh installation token and ignores `GITHUB_TOKEN`.

A repository whose own `.env` sets a `GITHUB_TOKEN` (or any `GITHUB_APP_*` name) does not inherit the App from `~/.aiur/.env`; see [environment layering](/reference/configuration#environment-variables). Put App credentials in `~/.aiur/.env` for every repository the App is installed on, and in the repository `.env` when only that repository should use it.

For local instances, the env token remains the fallback when no App credentials are present, followed by the `gh` keyring (`gh auth login`). Hosted/container instances require the App unless `AIUR_GITHUB_ALLOW_PAT=1` is set and `GITHUB_TOKEN` is present; the keyring is not a hosted fallback.

The keyring lookup (`gh auth token`) is bounded at boot, so a `gh` that stalls — a locked keyring prompting for a passphrase, a slow host, or a missing GUI credential agent — cannot hang the daemon with no log line.

The lookup logs before the shell-out and treats an unanswered lookup as "no keyring credential" (never a fatal error), naming `gh auth login` on timeout. The default bound is 5 seconds; set `AIUR_GH_KEYRING_TIMEOUT_MS` to a larger positive integer when a slow-but-succeeding unlock legitimately needs more time, or a smaller one to fail faster.

### Organization repository access during init

`aiur init` verifies that it can read the configured repository before it offers CI or label setup. GitHub deliberately returns `404 Not Found`, rather than `403 Forbidden`, for an inaccessible private repository, so a repository 404 is not proof that the repository or its base branch is missing.

Aiur checks the owner namespace and, when it can confirm an organization, reports an authorization diagnostic for the exact credential used by the probe.

The recovery depends on that credential:

- A classic PAT (`ghp_…`) needs the `repo` scope and SAML SSO authorization for the organization under **Settings → Developer settings → Personal access tokens → Tokens (classic) → Configure SSO**.
- A fine-grained PAT (`github_pat_…`) must use the organization as its resource owner, include the repository, and may need organization approval. A personal-owner token cannot be expanded to cover the organization's repositories.
- An OAuth token (`gho_…`) must belong to an OAuth app authorized for the organization. The `gh` CLI commonly uses a separate OAuth token from its keyring, so a successful `gh api` request does not prove that Aiur's configured token has the same access.
- A GitHub App installation token (`ghs_…`) requires the App to be installed on the repository with Contents read access.

If Aiur cannot confirm that the owner is an organization, it keeps the 404 ambiguous and asks you to verify both the repository name and token access.

### Token lifecycle

At boot the daemon signs an `RS256` JWT with the App private key and exchanges it at `POST /app/installations/{installation_id}/access_tokens`.

| Condition | Result |
| --- | --- |
| Refresh failure | Needs-attention `system.github_app_token.refresh_failed` alert with capped backoff retries. |
| Recovery | `system.github_app_token.refresh_recovered` clears the attention. |
| Grant beyond least-privilege | Needs-attention `system.github_app_token.permission_violation` alert. |

A supervised refresher re-acquires a fresh token before the hour-long expiry (5-minute safety margin) for the life of the daemon. The last known-good token keeps being used until it expires.

### Identity under App auth

An installation token authenticates as the App's bot user, `<app-slug>[bot]`, so every API-created comment, label, review, and pull request is attributed to that login.

| Setup | Requirement |
| --- | --- |
| `tracker.github.github_app.account` | Set to the App's bot login, `<app-slug>[bot]`. |
| `tracker.github.bot_account` | Keep set to the account agents use to push branches, open pull requests, and comment on tickets. |
| App account unset or not a bot login | Needs-attention `system.github_app_token.identity_mismatch` alert at boot. |

Self-loop suppression and PR command handling key off the daemon account: `github_app.account` under App auth, with `bot_account` as the fallback when App auth is not configured.

CODEOWNERS self-includes both the daemon account and the agents' `bot_account`. A wrong App login prevents self-write recognition; replacing `bot_account` with that login instead breaks agent-authorship checks.

Git commits keep their configured author; only GitHub API objects are authored by the App bot. Add the App bot login to `trusted_accounts` only if a gate needs to trust it beyond the configured daemon identity and built-in self-includes.

See `docs/security/daemon-token-posture.md` in this repository for the full setup narrative.


## What the agent guard governs

Governed `gh` calls run for at most 120 seconds. `AIUR_GH_CALL_TIMEOUT_SECONDS` may lower the cap. On timeout, the supervisor terminates child processes and exits 124; `gh run watch` and `gh pr checks --watch` share the limit. It sources its body from an anonymous pipe, so caller-writable `TMPDIR` cannot replace it.

If evidence is stale or an Aiur PR lacks a passing pre-PR receipt, the daemon checks `.aiur-runtime/tmp/pr.md` in the workspace. It accepts a regular file up to 1 MB that passes body lint for the current head. The daemon applies the staged body and verifies it on GitHub.

For `ci-wait` and `human-review`, an observed `Tested head` must match the PR head. A base merge creates a new head, even when the contribution is identical. Run `aiur pre-pr` and record its passing output for that head on Aiur PRs. The `pr body` CI check reports formatting errors.

Marking a draft ready in GitHub can start CI. Aiur withholds its ready-for-review notification when the observed PR body names a different tested head or an Aiur PR lacks passing pre-PR lint evidence for that head. Once the body is refreshed, polling can announce the same head without another push.

The agent guards refuse local merges of the configured base and `gh pr update-branch` for approved PRs in the merge queue. The queue tests the merge with the current base, and pushing a base merge would remove the PR from the queue.

Agent processes do **not** inherit `GITHUB_TOKEN` or `GH_TOKEN`. The daemon scrubs them from every agent environment, so `env | grep -i -E 'GITHUB_TOKEN|GH_TOKEN'` in an agent shell returns nothing and a bare `curl` to `api.github.com` from an agent workspace is unauthenticated. The guarded `gh auth token` is refused.

`tracker.github.publication` decides who writes branches, pull requests, reviews and ticket comments. See [the configuration reference](/reference/configuration-tracker#tracker-github-publication).

**`agent` (default).** The daemon writes the bot PAT to `~/.aiur/github-budget/agent-token`. The `gh` and `git` guards inject it only into the real process they spawn for one governed call.

This is a **policy boundary, not a capability boundary**: agents run as the same OS user as the daemon, so an agent that goes looking can read the file.

**`daemon`.** Agents get no credential and no credential path. Startup deletes the credential file and refuses to boot if it cannot.

Agents call the `aiur_publish` tool instead. It pushes ticket branches, creates or updates draft PRs, reads the ticket PR's status, submits current-head COMMENT reviews, marks reviewed PRs ready, and writes issue comments.

The daemon writes with its own `GITHUB_TOKEN` machine-user PAT, never the GitHub App installation token, because the App is a ruleset bypass actor. Without a PAT, publication refuses.

Before pushing, the daemon validates the ticket branch, base and PR body, and imports the commit or patch into private staging. For a review it checks the PR head, submits the review and attaches its URL to the PR body.

`aiur pre-pr` runs local gates without GitHub access; the daemon attaches that receipt after publication. Idle restacks have no agent credential file in this mode and do not push.

Switching modes changes how every worker publishes. Pause dispatch, let active workers finish or stop them, change the key, restart Aiur, then resume. Workers started under one mode expect that mode.

Public GitHub endpoints can be read anonymously over HTTP, but the `gh` CLI itself may require authentication even for public repositories; an unauthenticated `gh` read failure does not mean that public data is missing.

| Path | Governed by the guard |
| --- | --- |
| `gh` on the agent's PATH (the wrapper in the workspace `.aiur-runtime/bin`) | Yes — rate-limited, metered, and recorded in the broker ledger. |
| `git` on the agent's PATH (the wrapper in the workspace `.aiur-runtime/bin`) | Yes — destructive-command protection, not quota. |
| `gh`/`git` invoked by absolute path (`/usr/bin/gh`), or after a `PATH` reset | No — but unauthenticated, because the environment carries no token and the agent's `GH_CONFIG_DIR` is empty. |
| Any direct-HTTP client — `curl`, `Req`, a Python script, a Node fetch | No — unauthenticated from an agent workspace. |
| The daemon's own GitHub traffic | No — it runs as the daemon's own credential (the App installation token under App auth), a separate budget pool. |

These controls do not provide OS isolation; the backend sandbox must keep
operator config and keyrings outside agent-readable paths.

## Development restart repair issues

On a failed staged build, `aiurdev restart` uses the local operator’s `gh` credentials and the source checkout’s GitHub.com `origin`. It looks up the `release-fix` label and lists matching issues through REST, including closed issues, to find the exact commit SHA.

It creates the label if needed, then creates one issue or adds a comment to the existing issue. The GitHub writes require issue access to the origin repository. If reporting fails, restart prints the failure and keeps the build’s nonzero exit status.

## Human-review base checks

Human-review state writes compare the open PR with the configured base; stale heads also read fresh `mergeable` data for the exact PR head. State-label swaps add the target, revalidate current labels, then remove other state labels. Writes retry short local GitHub budget holds within the bounded wait policy.

The state writer compares the configured `tracker.base_branch` and exact PR head; GitHub's lagging PR `baseRefOid` is not used as a pin. A compare read establishes whether the base moved. If it did, a pinned GraphQL mergeability read decides whether the exact head conflicts.

A stale head approved at its current commit is refused only for a `CONFLICTING` verdict. Overlap alone does not require a push that dismisses approval. Queued or auto-merge-armed heads are accepted because the queue tests the merge. Comments do not move queued PRs to rework (one GraphQL read, `rework_gate_merge_queue`); blocking reviews still do.

An unapproved stale head passes when the pinned GitHub mergeability read does not report `CONFLICTING`. File overlap alone does not block handoff because the merge queue tests the PR on current base.

A matching head's `CONFLICTING` verdict returns `stale_review_base`. GitHub `UNKNOWN` is accepted as no conflict evidence after the PR head and base branch are pinned; malformed or mismatched observations fail closed.

Mismatched heads or base branches, malformed observations, and unreadable compare or mergeability responses fail closed. Orphan recovery reads `orphan_claim_mergeability` only after REST reports `mergeable: false`. No quota savings are claimed.

A head pushed after approval is classified once per approved/new head pair by the CI poller: one `pulls/{n}` read and up to three compare reads, attributed to `approval_carry`.

A worker's `human-review` handback also reads the PR's approval (one GraphQL read, `approved_handoff`) and, when the approved commit is not the head, repeats the `approval_carry` reads on every such handback.

For a rework ticket with an open creator Command and no open PR, Aiur checks the open PR listing for replacements, then reads closed PRs on the ticket branch and searches for linked closed PRs. The latest PR must have a merge timestamp.

The approval carries across merges and rebases when the contribution diff (merge base to head) is unchanged. The REST comparison checks changed lines and surviving context, allowing positions to shift with base edits. The PR body `Tested head` must name the new head.

When GitHub caps the file list, Aiur fetches the pinned commits into a temporary bare repository and compares exact path, file mode, and object ID changes. A changed contribution needs review.

A carried approval posts a PR comment and info alert. Other verdicts raise `stale_approved_pr_head`; unreadable comparisons count as changed.

On a synchronize webhook or landing-watcher poll, a changed contribution dequeues an approved PR and disarms its auto-merge. Approve the new head to land it. The watcher reads each armed or queued head with no current approval once (`stale_approved_head`). [Agent review](/reference/merge-policy#agent-review) uses its own current-head evidence.

If Aiur cannot read the approval state after two retries, it raises `landing_withdrawal_failed` for operator inspection. Trusted `CHANGES_REQUESTED` reviews also disarm auto-merge.

For the next 10 handoffs after rollout, record the tested PR head, observed base SHA and overlap/conflict verdict. Count unsafe handoffs reaching review separately from harmless stale heads; the earlier 3-of-8 stale-base count is context, not an equivalent baseline for this narrower measure.


## Cloudflare tunnel boundary

For one tunnel serving several gateways, see [shared gateway ingress](/apis/github-webhooks#a-shared-gateway-ingress).

Cloudflare is one example of webhook ingress — any HTTPS ingress that forwards only `/api/v1/github/webhook` works, and none is required: polling is the complete fallback; ingress is transport, not an API Aiur calls.

| Boundary | Operator requirement |
| --- | --- |
| Origin | Point the tunnel at whatever address the daemon actually bound: `127.0.0.1` on the pinned `server.port` by default, or the `server.host` address if you pinned one. Pin `server.port` to a fixed value first — the default `0` binds a fresh OS port each boot. A `502` means the tunnel aims somewhere the daemon is not listening. |
| Public host | Serve the webhook at a hostname you control (`hooks.aiur.dev` here); without one, a quick tunnel (`cloudflared tunnel --url`) works for a single session. |
| Reachable path | Route only `/api/v1/github/webhook`; finish the ingress list with a catch-all `404`. |
| Network | No inbound firewall rule is needed or wanted because `cloudflared` dials out. |
| Other ingress | Any reverse proxy or tunnel that forwards only this path, with TLS, works the same; Aiur reads no proxy headers. |

The path scope and webhook signature are independent locks:

| Lock | Protects against |
| --- | --- |
| Path-only tunnel routing | Public access to the dashboard and every other route served on the daemon's bound address. |
| HMAC-SHA256 signature | Requests from anyone who does not know the shared webhook secret. |
| What a lock does not hide | The ingress operator terminates TLS, so it can read each delivery's headers and body; the signature stops forgery, not reading. |

Do not remove the catch-all `404`: the same origin serves the operator dashboard, and a host-wide tunnel would expose it to anyone who learned the hostname.

The dashboard Host allowlist exempts only `POST /api/v1/github/webhook`; the receiver verifies GitHub's HMAC signature before accepting a delivery. Other paths remain restricted to `server.public_url`, loopback, and additional `server.allowed_hosts`.

The Cloudflare tunnel may preserve `Host: hooks.aiur.dev` without adding its public hostname to the dashboard allowlist.
