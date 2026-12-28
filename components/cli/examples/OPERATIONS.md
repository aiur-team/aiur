# Use the V1 CLI from a host

[`@aiur/cli`](../package.json) is a private Node library. It provides no `aiur` executable. Your host chooses the operations and runs them.

## Try an isolated caller

In a trusted V1 checkout, [prepare the Node 24 tools](../../../TESTING.md#check-a-package) and run the installed example.

```bash
node scripts/packages/check.mts cli group-build-order request-service shared-contracts
```

Look for `handoff passed operator.handoff.test.mjs`. The [example host](../../../scripts/packages/cases/operator.handoff.test.mjs) reads a saved graph and a local Request store with simulated access. It starts no worker. The check removes its temporary install.

For your own host, [pack and install](../../../TESTING.md#check-a-package) `cli`, `shared-contracts` and the owners you need. Follow the [host wiring](../../../scripts/packages/cases/operator.handoff.test.mjs#L21-L44).

- Pass [`runCli`](../process.ts) from `@aiur/cli/process` the selected declarations, `validateOperation` from `@aiur/shared-contracts/declaration`, `argv`, stdout and stderr. Assign the result to `process.exitCode`.
- Resolve trusted bindings by `entryRef`. Supply a bounded `read` for allowed files or stdin. Bind the current project, actor and grant in the host. Each owner checks its own permissions.

## Discover the selection

The examples below show arguments **after** the host executable. IDs, revisions and keys belong to isolated examples. Check your host before trying a change.

```text
--help --json
listener --help --json
request show --help --json
```

Help reads declarations without loading handlers. Inspect `path`, `operation`, `effect`, `flags` and `sources`. For example, `request show` selects `request.read`. The [design catalog](../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/CLI-SURFACE.md) also proposes commands such as sending messages. Only selected bindings can run.

With `--json`, read one result from stdout and warnings from stderr. Exit 0 means success, 1 means an owner or runtime failure and 2 means invalid usage.

## Find what holds a ticket

```text
order show --stdin --json
request list --limit 1 --json
request show --id layout --revision 1 --json
```

Provide one JSON object on stdin or use `--file plan.json` if permitted. The [example graph](../../../scripts/packages/cases/operator.handoff.test.mjs#L11-L14) holds `prototype` on the `layout` gate. Here the project uses that key for a Request. Match the unanswered item and pin its revision. Check coverage and pass `value.next` as `--cursor` for more pages. Reading a decision leaves the saved graph unchanged.

## Report progress and adjust attention

```text
agent progress --percent 60 --step testing --key p7 --json
listener show --watch w7 --json
```

[Runner](../../group-runner/src/agentProgress.test.ts) binds the current attempt. Use a fresh key per milestone and `unknown` for an estimate you cannot make. Even 100 leaves completion to the worker. Check the [watch](../../message-delivery/listenerShow.test.ts) for locks, revision, pending work and effective attention. A missing effective mode means the route is unavailable.

For an authorized, unlocked watch at revision 4, request immediate attention.

```text
listener set --watch w7 --attention immediate --expected-revision 4 --key 001 --json
```

The [settings host](../../message-delivery/listenerSet.ts#L19-L27) must save the receipt and edit together. [If the reply is lost](../../message-delivery/listenerSet.test.ts#L62-L93) or returns `uncertain`, retry the **same edit** under the same grant and attempt, including revision 4 and string key `001`. Replay can return revision 5 while the watch is now at 6. Read it again with `listener show`. Stop on denial. Reassess stale or conflicting edits.

For a chat channel, pair `--channel` with `--mode`. Keep watch attention separate.

## Check a message

```text
message show --key m7 --json
```

The [host](../../message-delivery/messageShow.ts) resolves the sender’s original handle. Read `value.receipt` for the current stage and `value.missed` for the read deadline. **Delivered** means the endpoint received the message. Only **consumed** confirms a turn read it. Neither grants task approval. An unknown or unavailable result cannot justify resending. See [the same labels in Build](../../dashboard/examples/build/CHAT.md).

## Publish a project fact

```text
event emit --topic build.ready --key e7 --stdin --json
```

Supply `{"digest":"sha256:X","ref":"build/7"}` on stdin. The [host](../../event-journal/eventPublish.test.ts) must already know the matching record and its publisher. Select `eventPublish` and `bindEventPublish` from `@aiur/event-journal/eventPublish`. Bound stdin and the complete input to 4 KiB each.

- Permit `build.ready` or a specific `project.*` topic under an authorized `project:<id>` origin. The journal records one reference. No command or wake follows.
- Reserve a fresh intent once in the host. Keep its key, source, event ID and contents across restarts. Supply `mode: "first"` only to the initial publisher. Recheck its grant through commit.
- After possible issuance use `mode: "lookup"` with the same key. A duplicate returns the original position. On eviction or an unresolved receipt, reconcile at the source. Never issue a new send to infer the outcome.

## Manage ticket watches

```text
subscription list --json
subscription add --source repo --topic branch --ref refs/heads/library --key s7 --json
subscription remove --id WATCH --expected-revision REV --key s8 --json
```

Use [the selected commands](../../event-journal/subscriptions.ts) from `@aiur/event-journal/subscriptions`. Before pickup, bind the ticket, its PR and upstream sources with the [current claim](../../event-journal/watches.ts). The host supplies the attempt and checks each source.

Read the list for the watch ID and revision. An edit receipt records that change only. On a lost reply, repeat the same input and key. On `stale`, refresh the assignment and list. Removing optional attention preserves every required reason and the saved cursor.

`complete` covers membership. A watch can still have a gap. Refresh that source before acknowledging delivery. [Replay across CLI and SDK](../../../scripts/packages/cases/subscription.handoff.test.mjs) with `node scripts/packages/check.mts cli shared-contracts event-journal aiur-sdk`.

## Read events and inspect the fleet

```text
event read --topic branch --limit 4 --json
event read --topic branch --after NEXT --limit 1 --json
fleet show --json
fleet show --view work --state waiting --ticket 43 --json
fleet show --view agents --role review --host east --attempt two --json
```

Replace `NEXT` with the exact `value.next` returned for this [retained stream](../../event-journal/eventRead.test.ts). On `gap`, refresh from the source before using `afterRefresh`. Treat `liveOnly`, corruption and unavailable coverage as missing history. A read leaves events unacknowledged and work unchanged.

[Fleet](../../fleet-view/client/show.test.ts) reads saved reports. Check freshness, `partial` and `gaps` before interpreting a filter. Work and agent views need the host’s fleet policy. Neither a connection nor a missing report establishes free capacity.
