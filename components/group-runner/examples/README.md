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

## Share a session between processes

Use the optional SQLite store when several processes can read or resume the same attempt.
The host owns the private file, chooses a lock timeout below its deadline and closes each connection.

```ts
import { DatabaseSync } from 'node:sqlite'
import { sessionStore } from '@aiur/group-runner/store'

const db = new DatabaseSync(file, { timeout: 1000 })
try {
  const sessions = sessionStore(db) // Reopen an existing store.
  const saved = sessions.transact(attempt, state => ({ result: state }))
} finally {
  db.close()
}
```

On initial setup, call `sessionStore(db, 'create')` once for a new file. Never recreate
a missing table on reconnect. For inspection, use `'observe'` with a separate read-only
connection. Each file-backed observation uses a fresh reader so an earlier cursor cannot
hold it on an old snapshot. The fresh reader takes the connection's current lock timeout at each
observation. Zero means no wait. A lock that outlasts the timeout makes the result unknown.
Keep the timeout short enough for the whole recovery, which can read more than once.
Runner rechecks access after a wait before contacting either owner or disclosing a result.
For a refusal, it confirms the empty session and original admission without waiting before
and after the owner read. A new lock at either check leaves the answer unknown.
Use the same Runner installation and forward the original callback in a wrapper. A custom store must
keep the final check immediate and the host must keep authorization valid through disclosure.

A result belongs to one admission and one saved turn. Just before asking the owner, and again after
the last access check, Runner reads both committed records without waiting. If a lock blocks that, it
waits once and asks for access again. The session and the admission can each wait for the caller's timeout. A changed or missing admission, binding, session or turn
gives `uncertain`, as does a lock that still blocks, an open host transaction or a swapped store.
If the first check fails, the owner is never asked. New progress and the end of the same turn are allowed.
Prefer WAL when a worker saves often. Under a rollback journal, constant saves can still leave the answer unknown.
Recovery opens the file by its path, so it may not confirm a result under `locking_mode=EXCLUSIVE`,
and cannot from an attached database or from a file that was unlinked while open.
These are separate reads. They cannot see a change that is made and undone between them, or one made after
the last read. The host must serialize launches, session changes and access through disclosure.
Reading again later is safe. Never start the work again because a result is uncertain.

An owner can also return `guides` from `lookup`: the digests that the receiver held for this turn, as the receiver recorded them.
Never fill it from the plan or from the current session. Runner compares it with the required guides that it saved when it counted
that turn. If all of them are there, a result reader gets `requiredGuides: 'reported'`. More guides are allowed.
A missing required guide or a malformed list gives `uncertain`. Nothing is compared if the owner leaves `guides` out or if Runner saved
no list for that turn, and a turn without required guides confirms none. A missing `requiredGuides` therefore means **not known**.
It never says anything about other guides, tools, effort, subscriptions or what the worker did.

Coordinated work also requires the host's live `owns` check inside the transaction.

A writer takes the lock **before reading**, decides synchronously and commits before returning.
Keep provider calls outside the callback. A busy lock, unreadable session or failed save stops the decision.
The store checks the saved fields and attempt key. It cannot authenticate a valid-looking
replacement or decide whether spending or progress reports are accurate. Reconcile the original attempt before retrying. A committed decision cannot prove a remote launch
or recover a lost provider reply. The host remains responsible for detecting incomplete restores.

Run `node --test components/group-runner/src/store.test.ts` for a competing process, interruption
during save, failed commit and recovery without a provider.

## Pause one live turn

`@aiur/group-runner/pause` is an optional, offline capability. No shipped adapter has it, including Codex, so each one reads `unsupported`. Keep any control hidden until the specific receiver has live evidence.

```ts
import { trackTurns, turnPause } from '@aiur/group-runner/pause'

// Beside the worker. The db must be the connection behind sessions and hold the original admission.
const session = await openSession(run, trackTurns(adapter, { db, sessions }), sessions, clock)

// On any machine with its own connection to the same file.
const turns = turnPause({ db, sessions, control, now, access })
const found = await turns.find(attempt)           // Asks the receiver which turn it accepted.
if (found.kind !== 'accepted') return             // Nobody can pause this turn now.
const { target } = found
await turns.pause(target, 'pause-7')             // Only { kind: 'paused' } is an acknowledged pause.
await turns.read(target)                         // Looks up. Never repeats an effect.
await turns.resume(target, 'pause-7', 'resume-7')
```

The tracked adapter learns how Runner names each turn that it sends: attempt, claim, saved worker handle, session and turn number. **That does not name one turn.** Runner takes back a turn that it could not send, and the next one can share all of it. So the receiver gives each turn that it accepts an identity of its own, and every request needs it. Without that, a request made for the undone turn could pause other work. A lost acceptance stays `uncertain` until the same receiver names the turn. Use a new operation ID for each new intent and the same one to ask again.

| Answer | What it establishes |
| --- | --- |
| `unpaused` | No pause is in effect through Runner. The ticket can still be held and the worker can still be unhealthy. |
| `pausing`, `resuming` | The request is saved. Nobody has confirmed its effect. Time alone never changes this. |
| `paused` | The worker owner just confirmed this operation on this exact turn. |
| `ended`, `stopped` | The turn completed, or the owner has evidence that the worker stopped. |
| `uncertain` | The effect is not clear, for example right after a refused resume, which doesn't show that the pause still holds. Read again, or repeat the same operation. Never pick a new operation or a replacement worker. |
| `unsupported`, `denied`, `expired`, `stale`, `busy`, `conflict` | This request had no effect. |

- **The receiver** must never use one identity for two turns. It must name the exact target in its support claim and in each observation. It applies an operation at most once, checks authority and the deadline at the effect, and keeps the turn's promise pending until the turn is resumed and finished. Use `refused` only if the operation can never take effect.
- **While paused** the turn stays open and counted, so the slot stays charged and neither this handle nor a reopened session can send another turn. Once `paused` is saved, a reply without the resume leaves the turn uncertain. Before that, Runner can't tell partial output from a normal finish and saves the turn as `done`, so the adapter must never return it. The original deadline still runs. After it, a resume is `expired` and the pause stays readable.
- **Nothing here stops a worker.** A refused or unanswered pause never turns into a cancellation. Stop it separately, with its own authority.
- **If the caller dies after a resume is saved but before it is sent,** the worker stays paused and the answer stays `resuming`. Repeating that operation only looks it up and a new one is `busy`. The receiver can end this with `refused`, and a new resume is then possible until the deadline. Otherwise whoever may stop the worker has to stop it separately.

Run `node --test components/group-runner/src/pause.test.ts`. The [installed case](../../../scripts/packages/cases/turn-pause.handoff.test.mjs) uses separate client processes, a ticket hold and a simulated receiver. Neither shows that a live client can interrupt and resume.

## Recover a Codex first turn

Choose `@aiur/group-runner/codex` when an operator already owns a trusted [Codex App Server](https://developers.openai.com/codex/app-server/) connection and an empty, durable thread reserved for one standalone job. The adapter has no SDK dependency. It starts no process, signs in to no account and issues no setup or resume requests. It cannot authorize a pilot.

**Check the history mode first.** A separate check of Codex `0.172.0-alpha.2` with a local synthetic responder observed paginated history by default. Request `historyMode: 'legacy'` explicitly when preparing the thread and confirm it on the grant and read. The adapter declines absent or paginated history. Even with `itemsView: 'full'`, legacy reads returned only the user and agent messages after a tool ran, both before and after restart. Use this history to identify the first input. Keep independent observations of tools, publication and exit.

Pass the provider and recovery adapter to [the same caller](delegate.mts). Here `writer` and `reader` implement [`CodexHost`](../src/codex.ts) over the original database and session journal. The reader can omit `grant` and `start`. Give it a read-only database handle. Both hosts must provide `cancel`. The host authorizes cancellation separately and keeps worker controls private. Reading never cancels a worker.

```ts
import { reserveAttempt } from '@aiur/group-runner/attempt'
import { openSession } from '@aiur/group-runner/session'
import { recoverAttempt } from '@aiur/group-runner/recovery'
import { codexTurn } from '@aiur/group-runner/codex'
import { reproduceFailure } from './delegate.mts'

const runner = { reserveAttempt, openSession, recoverAttempt }
const submitted = await reproduceFailure(runner, job, { kind: 'start', ...codexTurn(writer) })
// After disconnect, keep the original job, key, baseline and deadline.
const { recovery } = codexTurn(reader)
const checked = await reproduceFailure(runner, job, { kind: 'recover', recovery, observe: inspectPublication })
```

1. **Before sending**, bind the exact admission and the SHA-256 of the UTF-8 prompt to the thread, native session, workspace, route, account, effective model, effort if requested, role and permitted tools. `grant` returns a current `CodexGrant` or nothing. Require included subscription allowance, no paid fallback and current result access. The one exception is a [separately approved test](#approve-one-test-on-credits). A login or configured model alone cannot establish these facts. For this example the host allows exactly one fixed test invocation and publication of only `report.txt`. It must enforce the deadline, cap and operations at dispatch and throughout the turn. Never translate these two tools into general shell authority.
2. **Send once.** Use a private, durable SQLite file in autocommit mode shared by all writers and a durable, serialized session store. Runner commits a single claim for the attempt and thread before calling `start('turn/start', params)`. Forward those exact arguments once. Disable transport retries. The caller always gets an uncertain turn and must recover.
3. **Recover by key.** The trusted reader's `observe` supplies a `CodexObservation` from the original worker owner, including scope, turn ID, exclusivity and coverage from the start. Its `read` forwards `thread/read` with `includeTurns: true`. Only complete, single-turn legacy history with full items, the original input label and exact text can match. This route accepts only agent messages after that first user message. Unknown, steered or partial history stays uncertain. Only pass the output of `recoverAttempt` to a status viewer. The trusted host can see private history even when the viewer receives only the attempt, disposition and an empty event list.
4. **Verify separately.** The observer must independently establish worker exit and finish time. A final reply or a cancellation request cannot do this. An answer also requires a successful turn and exit, the witnessed publication reference and its SHA-256 digest. The caller's `inspectPublication` checks the subject test, snapshot and publication against the same job. The expected subject test fails while the worker succeeds. Re-read on missing evidence without starting another turn.

### What the start promise means

The transport must distinguish a missing reply from a failed dispatch. Runner cannot infer that distinction from an error. A throw inside an `async` function rejects its promise, so keep pre-dispatch failures outside that function.

A supported `turn/start` result contains only `turn`. On this first turn the caller sends a user message ID only. The reply must have a nonblank `id`, the same `rootTurnId`, empty `items`, `itemsView: 'notLoaded'` and `status: 'inProgress'`. Its `error`, `startedAt`, `completedAt` and `durationMs` fields are all present and null.

| Observed client | Remaining fields on `turn` |
| --- | --- |
| `0.172.0-alpha.2` | None |
| `0.180.0` | Only `clientTurnId: null` |

Runner recognizes exactly these two shapes. Any other value for `clientTurnId`, extra or missing field, echoed input or reported timing leaves the attempt unresolved. Preserve the native response without filling in defaults or stripping fields. [Check both transport paths offline](./NATIVE.md) before changing the supported version.

| Host observation | What to return from `start` | What an independent reader can establish |
| --- | --- | --- |
| Native response received | Resolve with the native result without its JSON-RPC envelope, even if malformed. Resolve a denial with the error object. | Only the supported acknowledgment can save a turn ID. The independent history must match that ID. |
| Dispatched once, transport lost the response | Reject the returned promise only for this case. | Once that loss is committed, the original input, full history and independent observation can identify the turn. |
| Dispatch aborted or uncertain before sending | Throw synchronously or resolve with an invalid result. | The claim stays unresolved. |

An outstanding start, invalid response, interrupted client or failed database write before settlement leaves no usable receipt, even after restart. Keep the claim. Never resubmit to resolve uncertainty.

Run `node --test components/group-runner/src/codex.test.ts` and [the offline package check](../../../TESTING.md#check-a-package) with `node scripts/packages/check.mts group-runner`. The [installed consumer](../../../scripts/packages/cases/runner.test.mjs) tests denial, cancellation availability, a lost start reply and read-only recovery with controlled responses. It does not exercise a native service or model.

### Approve one test on credits

`CodexGrant` has one optional field, `qualification`. Omit it for ordinary and contributed work, which stays included only. Set it only when the owner explicitly approved this one test.

| Field | Must match |
| --- | --- |
| `reference` | The admission's `limitRef`, so the saved attempt names the approval |
| `route`, `attempt` | The grant's binding |
| `funding` | `billing`. With `metered`, `included` must be false. With `subscription`, it must be true. |
| `maximum` | The approved credits above zero, or exactly zero with `subscription` |
| `expiresMs` | Not before the deadline |

`paidFallback` stays false. Anything missing, expired or different opens nothing. Runner can't authenticate an approval or cap what one turn uses, and a receipt never reports consumption. The [supervised procedure](./SUPERVISED.md#use-an-existing-setup-with-an-explicit-approval) shows a host that fills this in.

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

For a complete packet with the order, reuse and Verify limits of a V1 ticket, use [`node docs/v1.mts assign FILE`](../../../CONTRIBUTING.md#hand-over-a-follow-up). It takes a follow-up, or an original that the catalog leaves open to maintainers. [assignment.mts](assignment.mts) prepares the text only. It activates nothing.

## Two writers

```bash
node --test components/work-claims/features.test.mts
```

The holder transfers its lease or disappears. Reopen the reservation database. A replacement stays blocked while the previous session is uncertain or any helper still lives. An empty but unrelated tree cannot release the slot. The host and lease clock are simulated.

[Provider verification](https://github.com/aiur-team/aiur/issues/9064) remains separate. It requires the admitted provider, independent lookup, cancellation and a verified result for the original attempt. Do not substitute a chat reply.
