# One Executor across gateways

Use this runbook when one repository or fleet runs on several gateways (machines
running Aiur daemons). One Executor session on one gateway drives all of them.
Gateway mechanics live in
[CLI gateway permissions and discovery](../../../../website/docs-app/reference/cli-gateways.md);
link there rather than restating them.

## Before the session

1. `aiur gateway list` shows every peer `online`. An `offline` or `error` peer
   cannot be driven; fix it before the run.
2. Each peer grants this gateway the categories the Executor uses: `read`,
   `executor` (wakes), `tickets` (`ticket assign`), and `message` or `agents`
   for worker control. Enrolment gives the peer-bound token only the invite's
   categories, so name them in the peer's
   `aiur gateway invite --grant read,executor,tickets,message`. A human confirms
   the write categories on that peer's own dashboard. A missing category
   answers 403 `category_not_granted: <category>`.
3. Stop the per-machine Executor on each peer. Check with
   `aiur --gateway all executor-roster`. A live peer owner turns your remote
   wait into an observer that never advances its cursor. Revoking a live
   claim is the operator's decision.

## Wake drain

`aiur --gateway all executor-wait --as <executor-id> --json` waits on every
callable registry entry at once. It returns as soon as one gateway has wakes,
tags each record with its instance, and keeps a deferred-ack cursor per peer in
`~/.aiur/remote-state/<name>.wake-ack`, so an interrupted batch is redelivered.
`--as` is required, `--timeout` is capped at 600 seconds, and only `--timeout`,
`--as` and `--json` are accepted.

The fan-out covers the registry only, not this gateway's own daemon. Keep the
local drain, `aiur executor-wait --as <executor-id> --json`, running beside it
with the same id. Handle any printed records even when an unreachable peer
makes the command exit nonzero.

## Audit

- `aiur --gateway all status`, `agents` and `commands` (optionally `--json`,
  no other flags) read one reconciled view from the local daemon's cache, with
  no GitHub reads. A row from a peer that is not `online`, or from stale
  repository data, ends with `STALE (<state>)`; treat it as last-known, not
  current.
- `aiur gateway list` gives each peer's connectivity, workload and last seen.
- Other reads fan out per gateway: `aiur --gateway all alerts`,
  `aiur --gateway all watch --full`, `aiur --gateway all executor-roster`.
- `--gateway all` refuses writes. Act on one gateway at a time:
  `aiur --gateway <name> message <id> <text>`, `pause`, `resume` and so on.
  `stop` and `restart` are local; run them on that gateway's host.

## Delegate a ticket

Move work between gateways by ownership, not by relabelling (no Khala relay,
no hand-edited `gateway:` labels):

```bash
aiur ticket owner <n>
aiur ticket assign <n> --to <gateway> --reason <text> --as <executor-id>
```

The target must be enrolled with a known daemon key (`aiur gateway status
<gateway>` caches it). A fresh project list for the target that lacks the
repository refuses the transfer. An `online` or `unknown`
owner is refused with exit 64; ask that owner to release the ticket. `--force`
is human-only and local. After a transfer, clear any conflicting old
`gateway:` label so reconciliation projects the new owner.

## Stream Deck

The sidecar reads the same `~/.aiur/remote-instances.yaml` at startup, so each
enrolled gateway with a `url` and a `token_file` or `token_env` is a Stream
Deck instance; the environment daemon is `local`. After enrolling a gateway,
restart the sidecar, then choose the gateway to follow on the daemon's
Settings page. See the
[Stream Deck guide](../../../../website/docs-app/guide/stream-deck.md).
