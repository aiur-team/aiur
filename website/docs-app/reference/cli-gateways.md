---
pageClass: cli-reference
---
# CLI gateway permissions and discovery

Each peer's `allows` block in `~/.aiur/remote-instances.yaml` sets what it may do here, and a peer with no block gets `read` only.

| Syntax | Default or important interaction | Runnable example |
| --- | --- | --- |
| `aiur gateway permissions [<peer>] [--json]` | Lists every peer with its categories, credential count and any open grant Decision. With a peer, adds its last five audit lines. `--json` carries `observed_at`, `age_ms` and `freshness` (the registry file's modified time). `<peer>` is a registry name, label or gateway id. | `aiur gateway permissions nook` |
| `aiur gateway grant <peer> <categories>` | `read` is written at once. Any other category raises a human-required Decision and is written only after you confirm it on this gateway's dashboard. The peer needs a `gateway_id` in the registry. | `aiur gateway grant nook read,agents` |
| `aiur gateway revoke <peer> [<categories>]` | With categories, removes just those from the peer; tokens stay but are refused for them. With none, sets `categories: []` and deletes every client token bound to the peer and every name in `allows.credentials`. An unknown peer exits 66. | `aiur gateway revoke nook agents` |
| `aiur gateway trust <peer> --full` | Same as granting `read,message,executor,agents,tickets,config,relay`, with one Decision. `--full` never includes `trust`. Mutual trust is one command on each gateway. | `aiur gateway trust nook --full` |
| `aiur gateway discover [--port N] [--json]` | Read-only. Probes each registry entry's `url` and every online `tag:gateway` tailnet peer (from `tailscale status --json`, on `--port`, default this daemon's port) with the anonymous `GET /api/v1/gateway/hello`, sending no credential. Rows: `enrolled`, `discovered (not enrolled)`, `identity mismatch` (hello id differs from the pinned `gateway_id`), `answered, unrecognised` (invalid hello fields) and `unreachable` (registry entries only; silent tailnet peers are omitted). Without the `tailscale` binary it lists registry entries and says `Tailscale not found; showing registered gateways only`. `--json` rows carry `observed_at`, `age_ms`, `freshness` and `capabilities`. A peer with no advertisement reports an empty list. An unrecognised, mismatched or unreachable peer reports null. | `aiur gateway discover` |
| `aiur gateway list [--json]` | Read-only. One row per registry entry: `registered`, connectivity, workload, last seen, gateway id, agents and grants. Each entry is read in parallel (5 s each, `AIUR_GATEWAY_TIMEOUT_SECONDS`) with `agents --json` and the anonymous hello. The last line totals agents: `15 (3 cached)` when some counts come from an offline gateway's cache, `12 + unknown` when an entry has never answered. `--json` emits `{gateways, totals}`; `totals` is `{agents, unknown}` (the sum of known counts, cached included, and the number of rows with no count). Each row carries `gateway`, `registered`, `connectivity`, `reason`, `workload`, `last_workload`, `last_seen_at`, `age_ms`, `freshness`, `gateway_id`, `agents`, `projects`, `owned_tickets`, `executor`, `grants_to_peer` and `grants_from_peer`. `agents`, `last_seen_at` and `age_ms` are null when never reached; `projects`, `owned_tickets`, `executor` and `grants_from_peer` are null until gateways report them. | `aiur gateway list` |
| `aiur gateway status <gateway> [--json]` | The same fields for one registry entry, one per line. Exits 66 for a name not in the registry. Both commands cache each answering pinned entry's `daemon_key` and repos for `aiur ticket assign --to`, keyed by its pinned `gateway_id`. Assign also fetches the target's current facts with a five-second timeout. An entry whose pin leaves the registry is dropped on the next cache write. | `aiur gateway status nook` |
| `aiur gateway reload` | Re-reads `projects:` in `~/.aiur/machine`: starts added projects and any that failed, stops removed ones, and leaves every other project tree running. Prints `started:`, `stopped:`, `unchanged:` and `failed:` lines. Local to the gateway's host. | `aiur gateway reload` |

Connectivity is one of:

- `online`: hello and `agents --json` both answered.
- `offline`: no answer.
- `unknown`: never reached.
- `error`: answered, but `reason` says why.

`reason` is null unless connectivity is `error`:

- `refused`: the authenticated call was refused.
- `invalid hello`: the hello was not recognised.
- `pin mismatch`: the gateway id differs from the pinned one.
- `hello disabled`: hello returned 404 (`server.gateway_hello: false`, the default on a non-loopback, non-tailnet bind), so the id was not checked.

Each online answer is cached in `~/.aiur/remote-state/<name>.json`. An offline gateway shows that cache with its age (`agents: 3 (12m ago)`, `freshness: stale`) and workload `unknown`, with the cached value in `last_workload`; it is never `idle` or `0`.

Workload is `active` (running agents), `idle`, or `unknown` unless the gateway is `online`. `saturated`, `paused`, projects, owned tickets and Executor presence are `unknown` until gateways report them.

The hello answer contains `gateway_id`, `gateway_label`, `instance_key`, `build`, `tls_fingerprint_sha256` and `enrollment`. When configured, it also contains `capabilities`, a public list of names. [`server.gateway_hello`](./configuration-daemon) turns the endpoint off.

## External ticket claims

External lanes share the GitHub ownership refs used by gateway workers. Set `instance.ownership: github` on every participating daemon before using claims; a daemon with ownership off does not honor them.

The commands need the `tickets` grant.

| Command | Behavior | Example |
| --- | --- | --- |
| `aiur claim OWNER/REPO#N --host ID [--json]` | Claims an unowned ticket, or refuses with the owner and heartbeat age. Returns an epoch for this claim. | `aiur claim org/game#123 --host pc` |
| `aiur claim heartbeat OWNER/REPO#N --host ID --epoch N` | Renews the matching, unexpired claim. | `aiur claim heartbeat org/game#123 --host pc --epoch 1` |
| `aiur claim release OWNER/REPO#N --host ID --epoch N` | Releases the matching claim. | `aiur claim release org/game#123 --host pc --epoch 1` |
| `aiur claim list [--host ID] [--json]` | Lists current claims and pending remote rework for the selected project. | `aiur claim list --host pc --project org/game` |
| `aiur claim ack OWNER/REPO#N --host ID --epoch N --message-id N` | Acknowledges one queued rework message for the current owner. | `aiur claim ack org/game#123 --host pc --epoch 1 --message-id 2` |
| `aiur claim resolve OWNER/REPO#N --host ID --epoch N --message-id N --action replay\|dismiss` | Resolves a delivery whose outcome is uncertain. | `aiur claim resolve org/game#123 --host pc --epoch 2 --message-id 2 --action replay` |

Use a distinct host ID for each concurrent external lane. A second claim is refused even when it uses the same ID. The epoch distinguishes a new claim from an earlier claim by the same host; retain it for heartbeats, releases and acknowledgements.

The lease lasts 30 minutes. External lanes must send heartbeats and stop work before the lease expires if a renewal cannot be confirmed; the daemon cannot stop an external process. Expired external claims are released during an ownership refresh or reclaimed by a new claimant, with an alert.

For a ticket owned by a registered gateway, `aiur rework` queues its reason durably even while dispatch is paused. A local owner queues and fences it immediately; ownership refresh forwards a remote request to the owner. The peer token needs the `tickets` grant.

The registry entry must point to the owning daemon, including when two daemons share a gateway ID. If no entry reaches that daemon, the request remains queued. When the old claim expires or is released, a daemon holding an undelivered request can claim the ticket and queue the reason locally.

A standalone external lane reads `claim list --host ID` from the daemon that received rework, stops any old turn, then acknowledges the ID before starting rework. Acknowledgement writes the rework state and transfers responsibility for the reason to that host.

When delivery is uncertain or ownership changes after acknowledgement, `claim list` shows the retained reason under `reconciliation` and an attention fires. After checking the old owner, use `claim resolve --action replay` to send it again or `--action dismiss` to discard it. A registered gateway can be named by its gateway ID.

An unanswered remote attempt can still be running, so replay is refused for that case. Check or stop the original receiver before dismissing the uncertainty and issuing a new rework request if one is needed.

Acknowledged receipts remain visible in `claim list`. After confirming the work is complete, dismiss them with `claim resolve --action dismiss`. At 4,096 retained receipts, the source refuses new owner-routed rework until some are dismissed. Previously queued requests can still be acknowledged.

With dispatch paused, rework stays in the owning worker's queue and raises an attention. After resuming dispatch, resume the ticket too if its worker remains individually paused. With GitHub ownership enabled, a missing, released, expired or unreadable owner refuses rework; assign or claim the ticket before retrying.

## Reconciled repository state

`aiur --gateway all status`, `aiur --gateway all agents`, and `aiur --gateway all commands` read a single view from the local daemon. Add `--json` to any of them for the same versioned envelope with gateway observations and repository rows.

Each ticket appears once per repository. Its owner comes from the cached GitHub ownership ref, and the row also names the gateway that supplied it. Queue entries, Commands, alerts, and budget observations retain their source gateway.

Each daemon pulls its registered peers' snapshots every ten seconds using conditional GETs with ETags. It gives each peer three seconds. Reads use the cache immediately and do not make GitHub requests. When a peer becomes unreachable, its most recent data remains visible with the time since its last answer. The cache lasts for the current daemon session.

With no registered peers, the daemon rebuilds its own snapshot only after something reads it, so an idle daemon does no periodic work for this view.

A peer is `unreachable` only when the connection fails or it misses its three seconds. A peer that answers with something unusable, such as a different gateway id, a TLS pin mismatch, or an invalid or oversized snapshot, shows `error`; an invalid URL or token file in its registry entry shows `error` too. A peer that refuses the credential shows `refused`.

If this daemon's own snapshot build fails, the local gateway shows `error` and peers receive no snapshot until a build succeeds. A repository whose open-issue data is unavailable is reported `stale`, because its idle tickets may be missing.

In text output, each repository lists a `Source` line per gateway with that gateway's freshness and data age. A ticket row whose source gateway is not `online`, or whose repository data is not `current`, ends with `STALE (<state>)`, for example `Seen on nuc` followed by `STALE (unreachable)`.

The authenticated `GET /api/v1/gateway/reconciled` endpoint serves the same view. Use `?gateway=<name-or-id>` to select a gateway. Peer-bound read credentials can fetch only this gateway's `GET /api/v1/gateway/snapshot`, subject to the receiving gateway's read grant.

## Scripted gateway proofs

| Syntax | What it checks | Runnable example |
| --- | --- | --- |
| `aiur gateway prove SUITE [--capture FILE] [--peer NAME]` | Runs proof probes and evaluates remaining observations. Use `--peer` for live gateway checks. | `aiur gateway prove gateways --capture gateways.json --peer nook` |
| `aiur gateway prove gateways --peer NAME --grant-step STEP --instance LOCAL-KEY` | Requests native G4 or G10 confirmation from the explicitly selected local daemon. The reserved daemon is refused. | `aiur gateway prove gateways --peer pc --grant-step G4 --instance a1b2c3d4e5` |

Use `ownership`, `gateways`, or `mvp` for `SUITE`. Bun must be on `PATH`.
Run from within the Git checkout where you want the report. By default the
runner reads `gateway-proof-<suite>.json` at the root of that checkout.

The ownership suite can export transcripts directly from two workspace roots
and read matching origin refs in a temporary Git repository. With `--peer`,
the gateway and MVP suites run status, list, selector and wrong-pin checks.
The unreachable pause uses a synthetic credential and a loopback address.

The runner leaves live registry files and daemon processes unchanged.

See the [capture format and runbooks](https://github.com/aiur-team/aiur/blob/main/docs/research/multi-gateway/proof-captures.md)
for inputs for the soak, fault, and recovery phases.

Each invocation writes a new file under `docs/research/multi-gateway/evidence/`
at the repository root and prints its path. Exit 0 means every reported check
passed. Exit 1 means a check failed, evidence was missing, a human step is
pending, or the report could not be written.

The runner completes without waiting for an Executor turn or a Command
answer. Raw captures and CLI output stay out of the report.

A grant-only invocation takes the local daemon's instance key, including its
`gw-` prefix in projects mode, after `prove`. G10 requires an existing `read` grant. Confirm the Command
while signed in to the selected daemon's dashboard.

The MVP suite opens one nonblocking Command per missing browser step, using
the capture's `runId` to deduplicate requests. Add the observations after the
operator performs the step and rerun the suite.

## Scripted gateway proofs

| Syntax | What it checks | Runnable example |
| --- | --- | --- |
| `aiur gateway prove SUITE [--capture FILE] [--peer NAME]` | Runs proof probes and evaluates remaining observations. Use `--peer` for live gateway checks. | `aiur gateway prove gateways --capture gateways.json --peer nook` |
| `aiur gateway prove gateways --peer NAME --grant-step STEP --instance LOCAL-KEY` | Requests native G4 or G10 confirmation from the explicitly selected local daemon. The reserved daemon is refused. | `aiur gateway prove gateways --peer pc --grant-step G4 --instance a1b2c3d4e5` |

Use `ownership`, `gateways`, or `mvp` for `SUITE`. Bun must be on `PATH`.
Run from within the Git checkout where you want the report. By default the
runner reads `gateway-proof-<suite>.json` at the root of that checkout.

The ownership suite can export transcripts directly from two workspace roots
and read matching origin refs in a temporary Git repository. With `--peer`,
the gateway and MVP suites run status, list, selector and wrong-pin checks.
The unreachable pause uses a synthetic credential and a loopback address.

The runner leaves live registry files and daemon processes unchanged.

See the [capture format and runbooks](https://github.com/aiur-team/aiur/blob/main/docs/research/multi-gateway/proof-captures.md)
for inputs for the soak, fault, and recovery phases.

Each invocation writes a new file under `docs/research/multi-gateway/evidence/`
at the repository root and prints its path. Exit 0 means every reported check
passed. Exit 1 means a check failed, evidence was missing, a human step is
pending, or the report could not be written.

The runner completes without waiting for an Executor turn or a Command
answer. Raw captures and CLI output stay out of the report.

A grant-only invocation takes the local daemon's instance key, including its
`gw-` prefix in projects mode, after `prove`. G10 requires an existing `read` grant. Confirm the Command
while signed in to the selected daemon's dashboard.

The MVP suite opens one nonblocking Command per missing browser step, using
the capture's `runId` to deduplicate requests. Add the observations after the
operator performs the step and rerun the suite.

## Place work by capability

On each gateway, list the capabilities and asset libraries already present in
`~/.aiur/machine`. For example, only the machine that holds the game assets
needs this entry:

```yaml
gateway:
  capabilities: [assets:games]
```

Add `requires:assets:games` to a ticket. A ticket can carry several
`requires:` labels, and its gateway must match every one. Existing ticket
ordering and dependency gates decide which ticket is considered first.

For cross-gateway placement, enroll the gateways with each other, configure
the same shared coordination database, and enable `instance.ownership: github`
for the project on each gateway. Upgrade every gateway serving the project
before adding requirements.

The scheduler uses live heartbeats from enrolled peers that serve the
repository and have free slots. It ranks eligible
gateways by `projects[].priority` (lower first, unset last), then by free slots
(more first), then by gateway ID and daemon key.

When the policy needs to evaluate new inputs, dispatch holds the ticket
until a later poll. Each poll uses the current capacity and cached gateway
settings.

If there is no eligible peer, local dispatch still requires all labels to match and a slot to be available.
The scheduler records the first placement in the ownership ref. Run
`aiur ticket owner <n>` to see the decision, including the requirements and
the winning gateway's priority and free slots.

An existing ownership ref or a single `gateway:<slug>` assignment label
continues to direct the ticket. An authorised `aiur ticket assign` moves an
owned ticket and later placement passes preserve the new owner.

Clear a conflicting old `gateway:` label after a transfer so ownership reconciliation
can project the new owner. If the assigned gateway lacks a required
capability, the ticket stays assigned there and dispatch waits.

The permission commands edit the local file only. Over `--gateway` or `--instance` they are refused: `aiur --gateway nook gateway grant …` exits 64 with `grant changes are local to the receiving gateway`.

## Enrolling a peer with an invite

| Syntax | Default or important interaction | Runnable example |
| --- | --- | --- |
| `aiur gateway invite [--grant <categories>] [--ttl <n>[smhd]] [--url <u>] [--tls-pin <hex>]` | Run on the gateway being joined (B). Prints one `aiur-invite:` code holding B's URL, gateway id, TLS pin and a single-use secret. `--ttl` defaults to 10 minutes (maximum 24 hours); `--url` defaults to `server.public_url`; the pin defaults to `server.tls_pin_sha256`, and with none the command warns `no TLS pin`. `read` is always included; `trust` is rejected. The grants stay in B's invite record, not in the code. | `aiur gateway invite --grant read,message --ttl 10m` |
| `aiur gateway join <code> --name <n>` | Run on the joining gateway (A); needs no running daemon. Checks B's hello against the code and sends the secret only if the gateway id matches and enrolment is `open`; with a pin in the code, both calls are pinned. Then writes the registry entry for B (`url`, `gateway_id`, `label`, `tls_pin_sha256` when pinned) and a mode 0600 token file at `~/.aiur/peers/<n>.token`. A used, expired, mismatched or refused code writes nothing. | `aiur gateway join aiur-invite:… --name nook` |
| `aiur gateway register <name> --url <u> --token-file <f> [--tls-pin <hex>]` | Adds an entry by hand, with no invite and no Tailscale. The token file must exist (mode 0600 is checked when it is used). | `aiur gateway register pc --url https://pc.example.com --token-file ~/pc.token` |
| `aiur gateway remove <peer>` | Deletes the registry entry and revokes every client token bound to the peer. An unknown peer exits 66. | `aiur gateway remove nook` |
| `aiur gateway rotate <peer>` | Run on the side that issued the token. Mints a new token and prints it once; the old one works for 10 minutes, then is revoked and dropped from `allows.credentials`. Move the new token with `gateway register`. | `aiur gateway rotate nook` |

On B, a valid enrolment burns the invite, creates a token bound to A's gateway id and adds A to the registry with `read`.

Any invited write category becomes a Decision you must confirm signed in (see below), and `join` prints `pending on <n>: …`. Mutual trust needs an invite in each direction.

Join once, then repeat with a new invite from the original joiner. The reverse join fills in the callable URL and token on the existing inbound-only entry for the same gateway ID, preserving its grants. On the issuing side, redemption adds inbound read credentials to the existing callable entry.

Before `gateway join` or `gateway register` replaces the local registry, it saves a mode 0600 copy as `remote-instances.yaml.bak.<UTC-timestamp>`. A failed backup stops the replacement.

Set `gateway.protected_instances` in `~/.aiur/machine` to list protected daemon instance keys. Invite, join, enrolment and grant changes refuse protected instances with `protected_instance`. The receiving daemon also uses its own list to refuse incoming remote control writes.

Join requires an upgraded target that reports its daemon key before the client sends the invite secret. It stores that key as `instance_key` in the registry. For manual entries, set the verified daemon key in that field so the client limits protected targets to read-only control calls, even when the receiving daemon is older.

The enrol route allows 5 attempts a minute per remote IP, then answers 429 even for a correct secret. Behind a proxy or tunnel not listed in `server.trusted_proxies`, every caller shares one address, so five bad attempts pause all enrolment for a minute.

Unknown id and wrong secret return the same 401. A peer's token never exceeds its registry entry: an invited write category works only after you confirm it.

With no pin, `join` trusts whatever certificate answers at the URL; the secret is single-use and the new peer starts read-only. If B enrolled A but the answer was lost, run `aiur gateway remove <peer>` on B and issue a new invite.

All five are local: over `--gateway` or `--instance` they exit 64 with `<command> is local to the gateway it changes`.

Hello reports `enrollment: open` while an unused, unexpired invite exists, and `tls_fingerprint_sha256` is `server.tls_pin_sha256` or `null`. Audit events add `enrolled`, `enroll_refused`, `invite_created`, `peer_removed` and `token_rotated`.

## Categories

`read`, `message`, `executor`, `agents`, `tickets`, `config` and `relay`; `trust` is rejected anywhere in the file.

A control call needs its category in **both** the token and the peer's `allows.categories`, or the receiver answers 403 `category_not_granted: <category>`.

The webhook relay endpoint requires `relay` on the enrolled ingress token and its registry entry. See [shared gateway ingress](/apis/github-webhooks#a-shared-gateway-ingress).

Grant changes arriving on `/api/v1/control` get 403 `grants_are_local` and are audited.

## Confirming a write grant

`gateway grant` prints the open Decision's id. Answer it on this gateway's dashboard signed in with **Google or a passkey** within 15 minutes of sign-in.

Basic Auth, client tokens, the Executor and supervisors cannot confirm, and a Decision from another gateway never matches. Without Google or passkeys, edit the file by hand.

## Editing the file by hand

A hand edit is equally valid and applies on the next request, with no restart:

```yaml
version: 1
instances:
  nook:
    gateway_id: <26 base32 characters>
    allows:
      categories: [read, agents]
      credentials: [nook-token]   # optional; when set, only these client token names are accepted
```

A file with an inline `token`, `secret` or `password` key, an unknown category or `trust` is rejected with the key named, and the last good registry stays in force (`gateway permissions` shows the error). Before any good registry has loaded, peer-bound calls get 403 `grants_unavailable`. Writes by the commands drop YAML comments.

## Audit

Every change appends a line to `control-audit.ndjson` under the daemon log root, naming the actor: `cli_local`, `dashboard_google`, `dashboard_passkey` or `unknown_local_editor` (a hand edit).

Events: `grant_requested`, `grant_confirmed`, `grant_denied`, `grant_written`, `grant_revoked`, `token_revoked`, `grants_are_local_refused`, `category_not_granted_refused`, `file_edit_detected`.
