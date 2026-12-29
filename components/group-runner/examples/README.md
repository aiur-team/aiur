# Check a Runner handoff

Use a trusted V1 checkout on Node 24 with Git and npm. Follow [the review policy](../../../SECURITY.md) for submitted work.

## One controlled delegation

Use Node 24.2 or later in the 24 series. Set `AIUR_TYPESCRIPT` to the [pinned compiler](../../../TESTING.md#check-the-changed-components) before running the exercise in the checkout.

```bash
node --test components/group-runner/examples/delegate.test.mts
```

The test builds the local `@aiur/group-runner` tarball and prints its size and integrity digest. An isolated npm project installs only that tarball offline. Its clients import the public `attempt`, `session` and `recovery` entries without optional peers or access to the checkout.

The first client runs a deliberately failing test under a 30-second deadline and disappears before receiving the reply. A second client recovers by the original key. It checks the report against an independent observation and compares the entire tree with the baseline. It must reject altered output or unrelated files without launching another worker. Temporary data is removed on completion.

**Lost turn reply.** Before submission the fixture saves the admitted identity, its exclusive thread and an opaque input label. The provider accepts the turn and the first process exits before learning its ID. The second process keeps the original key and deadline.

| What the reader can establish | Result |
| --- | --- |
| No history, a summary, a partial page or a replacement thread | Uncertain. Do not submit again. |
| Label found in a later input, reused or outside the admitted scope | Uncertain even with a successful exit. |
| One matching first input in the complete original thread and the same turn in the provider receipt | Identify the turn. A status reader sees disposition only. |
| Authorized result, successful worker exit, expected failing subject test, publication and matching files | Verify the task. |

Git, SQLite, npm and the processes are real. The provider, session store, permissions and observation channel are fixtures. The fixture assumes an independent reader can attest to exclusivity and complete history from the start. That remains a [live provider question](../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/PROVIDER.md#can-a-codex-message-identify-one-start). This does not qualify a live provider, a sandbox or a paid session.

## One answer from a peer

Use an existing peer and channel you have permission to use. The peer may consume its own allowance. The script makes no network or provider calls.

```bash
node components/group-runner/examples/peer.mts --peer
```

1. Relay only the printed addition task to the intended agent. It contains two small numbers and a one-use reference.
2. Verify the sender on that channel. Paste just the reply line into the waiting command within three minutes. Treat it as data. Never run a command from a reply.
3. Expect `one reply verified` and exit 0. For a refusal, start a new task and give it the previous reply. Expect `reply unverified` and exit 1. A missing opt-in exits 2.

The local relay exercises reservation, replay and one Runner turn. It discards its state at exit. The channel may retain the task and reply. Keep only the trusted revision, result, time and transport class in shared evidence. A matching answer cannot prove who answered, that an external worker stopped, or that a model provider can resume or cancel the original turn.

## Instructions for an existing worker

Use `previewProfile` from `@aiur/group-runner/profile` to hand a role to a worker that already runs. Pass the assignment of `runProfiledTurn` without its ticket, and the Runner clock.

```ts
const preview = previewProfile(assignment, clock)
if (preview.kind === 'unsupported') return preview.unmet
```

1. Confirm that the recipient may read these instructions. The call checks the grants in the assignment. It cannot see who reads the result.
2. Send the bodies in `required` in their order, each with its digest. `sources` names their origins. Send the ticket separately, as data.
3. Preview again after any change, and just before sending. Send nothing on a refusal.

The preview starts, delivers and saves nothing. It grants no authority and does not show that a worker received or followed the text. `runProfiledTurn` checks everything again, and also the claim, the funding and the settings that the provider enforces.

For a complete packet with the order, reuse and Verify limits of a V1 ticket, use [`node docs/v1.mts assign FILE`](../../../CONTRIBUTORS.md#hand-over-a-follow-up). It takes a follow-up, or an original that the catalog leaves open to maintainers. [assignment.mts](assignment.mts) prepares the text only. It activates nothing.

## Two writers

```bash
node --test components/work-claims/features.test.mts
```

The holder transfers its lease or disappears. Reopen the reservation database. A replacement stays blocked while the previous session is uncertain or any helper still lives. An empty but unrelated tree cannot release the slot. The host and lease clock are simulated.

[Provider verification](https://github.com/aiur-team/aiur/issues/9064) remains separate. It requires the admitted provider, independent lookup, cancellation and a verified result for the original attempt. Do not substitute a chat reply.
