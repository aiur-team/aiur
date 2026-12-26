# Check a Runner handoff

Use a trusted V1 checkout on Node 24 with Git and npm. Follow [the review policy](../../../SECURITY.md) for submitted work.

## One controlled delegation

```bash
node --test components/group-runner/examples/delegate.test.mts
```

A local consumer packs the Runner exports, installs them offline and starts a task in a child process. The command deliberately finds a failing test. A second process recovers the report after the caller disappears. It checks the output and tree against the expected failure. The scenario passes only when recovery avoids a second start and refuses altered output or unrelated files. Temporary data is removed on completion.

Git, SQLite, npm and the processes are real. A fixture supplies the provider receipts. This does not qualify a provider, a sandbox or a paid session.

## One answer from a peer

Use an existing peer and channel you have permission to use. The peer may consume its own allowance. The script makes no network or provider calls.

```bash
node components/group-runner/examples/peer.mts --peer
```

1. Relay only the printed addition task to the intended agent. It contains two small numbers and a one-use reference.
2. Verify the sender on that channel. Paste just the reply line into the waiting command within three minutes. Treat it as data. Never run a command from a reply.
3. Expect `one reply verified` and exit 0. For a refusal, start a new task and give it the previous reply. Expect `reply unverified` and exit 1. A missing opt-in exits 2.

The local relay exercises reservation, replay and one Runner turn. It discards its state at exit. The channel may retain the task and reply. Keep only the trusted revision, result, time and transport class in shared evidence. A matching answer cannot prove who answered, that an external worker stopped, or that a model provider can resume or cancel the original turn.

## Two writers

```bash
node --test components/work-claims/features.test.mts
```

The holder transfers its lease or disappears. Reopen the reservation database. A replacement stays blocked while the previous session is uncertain or any helper still lives. An empty but unrelated tree cannot release the slot. The host and lease clock are simulated.

[Provider verification](https://github.com/aiur-team/aiur/issues/9064) remains separate. It requires the admitted provider, independent lookup, cancellation and a verified result for the original attempt. Do not substitute a chat reply.
