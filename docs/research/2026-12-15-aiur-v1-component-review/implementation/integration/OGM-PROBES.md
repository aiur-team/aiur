# Six release checks at the Aiur boundary

18 December 2026 · [Open Game Maker source](https://github.com/its-everdred/open-game-maker/blob/e63156404f94ce45bbbd722527109d51371b9dcc/AGENTS.md) · [Probe](ogm-mvp-probe.mjs) · [Observed values](ogm-mvp-results.json)

These are offline observations at OGM `e63156404f94ce45bbbd722527109d51371b9dcc`. Existing test helpers run real handlers against disposable databases with fake external services. They show which guarantees the caller needs. They do not establish production incident frequency or actual charges.

| Observation | Consequence | Smallest regression check after a fix |
| --- | --- | --- |
| Two identical concurrent [questions](https://github.com/its-everdred/open-game-maker/blob/e63156404f94ce45bbbd722527109d51371b9dcc/services/api/src/game-conversation/routes.ts#L145-L177) made **two adapter calls** with one turn ID, one stored turn and no jobs. | The [store](https://github.com/its-everdred/open-game-maker/blob/e63156404f94ce45bbbd722527109d51371b9dcc/services/api/src/game-conversation/store.ts#L24-L34) deduplicates storage. An adapter still needs a durable single execution and budget reservation per turn. | Suspend the first answer, retry, restart the caller and look up the same turn. Require one provider start, one settlement and one visible reply. Deny changed input under the same key. |
| The fake tracker accepted an [owner edit](https://github.com/its-everdred/open-game-maker/blob/e63156404f94ce45bbbd722527109d51371b9dcc/services/api/src/game-conversation/creator-edit.ts#L98-L139) then lost the response. Replaying the same HTTP request produced **two create calls** with the same marker. Both HTTP responses were 200. | Clearing the local claim on every exception lets an uncertain remote result become a second issue. | On unknown outcome retain the claim. Resolve the original game repository and marker against authoritative records including closed work. Reuse the first ticket. Remain pending if absence cannot be established. |
| A first [edit-mode speech transcript](https://github.com/its-everdred/open-game-maker/blob/e63156404f94ce45bbbd722527109d51371b9dcc/services/api/src/voice/transcript.ts#L62-L96) saying “What is the goal of this game?” created **one new job**. | The selected edit target supplies intent even when the words are a question. This trace does not generalize to dictation-only or ticket calls. | Enter via chat, dictation and Talk live. Ask a question, interrupt, reconnect. Zero jobs or issues. Then issue a deliberate authorized edit. Exactly one work item across transcript, instruction and retry. |
| The build [instruction handler](https://github.com/its-everdred/open-game-maker/blob/e63156404f94ce45bbbd722527109d51371b9dcc/services/api/src/voice/instruct.ts#L53-L84) returned `delivered` and stored `sent` for `warning: outcome_unknown`. | The [ticket path](https://github.com/its-everdred/open-game-maker/blob/e63156404f94ce45bbbd722527109d51371b9dcc/services/api/src/voice/ticket.ts#L41-L53) already checks the warning. Even a confirmed send cannot prove worker consumption. | Inject a lost acknowledgement, keep the draft visible and reconcile by request ID. No automatic second instruction. Only mark consumed on evidence tied to the intended turn. |
| After terminal `usage_not_found` the [reconciler](https://github.com/its-everdred/open-game-maker/blob/e63156404f94ce45bbbd722527109d51371b9dcc/services/api/src/budget/aiur-usage.ts#L270-L281) released the reservation with a net ledger amount of zero. A later explicit usage event changed it to **734,512 micro-USD** in this fixture. | A missing first reading creates a window in which another job might spend the same allowance. The correction depended on a later notification. | Drop the notification. Reconcile by a bounded background read after restart. Preserve exposure until a trustworthy settlement or proof of no start. A late duplicate must leave one net debit. |
| We injected a write error on event 2. The [consumer](https://github.com/its-everdred/open-game-maker/blob/e63156404f94ce45bbbd722527109d51371b9dcc/services/builder/src/events/consumer.ts#L70-L105) stopped heartbeat writes, but [applying](https://github.com/its-everdred/open-game-maker/blob/e63156404f94ce45bbbd722527109d51371b9dcc/services/api/src/jobs/projection.ts#L196-L219) event 3 advanced the cursor to 3. Stored records were **1 and 3**. A restarted subscription requested events after 3. | A durable cursor can skip a failed record. The simulation used a fake subscription and the real consumer and projection with no matching job. It did not test remote journal retention. | Stop applying later records from that source after failure. Recover from the last committed position. Verify 1, 2 and 3 exactly once after a replay, then test a replaced epoch and an unrecoverable gap with a fresh source snapshot. |

**Priority.** First prevent unwanted or duplicated work. Preserve budget and delivery uncertainty on the same path. Use the feed for display only where reconstruction is available. Never wait for a future bus rewrite to recover the current job.

## Reproduce

Use Node 24 and pnpm 10.33.0. Use a fresh, trusted checkout of the pinned OGM revision with test fixtures including small images and audio. Run from the Aiur root, setting `O` to the absolute path of that checkout. The probe refuses a changed checkout. Each temporary sibling suite adds one isolated observation using the existing OGM fixture. Only those observations run. The script removes the temporary suites on exit.

```sh
I=docs/research/2026-12-15-aiur-v1-component-review/implementation/integration
(
  cd "$O" || exit 1
  pnpm install --frozen-lockfile --ignore-scripts --filter ogm \
    --filter @ogm/aiur-client --filter @ogm/voice-client \
    --filter @ogm/api... --filter @ogm/builder... &&
  node_modules/.bin/tsc -b packages/sdk services/api services/builder packages/aiur-client packages/voice-client
) &&
node "$I/ogm-mvp-probe.mjs" "$O" > /tmp/ogm-observed.json &&
diff -u "$I/ogm-mvp-results.json" /tmp/ogm-observed.json
```

This is a reproduction of the dated behavior. In a new OGM revision, express the desired outcomes in the owning test suites. A mismatch with this historic result can be a successful repair. Run hosted checks separately with disposable accounts and approved spend.

## Voice version check

Apply [OGM’s decoder](https://github.com/its-everdred/open-game-maker/blob/e63156404f94ce45bbbd722527109d51371b9dcc/packages/voice-client/src/wire.ts#L155) to every JSON row of `packages/aiur-contracts/fixtures/voice-converse.v1.json` from each linked commit using `decode(JSON.stringify(row))`. The input mixes both directions. A rejection only matters if a receiving client actually sees that frame.

| Aiur fixture | Accepted | Unrecognized examples |
| --- | ---: | --- |
| [OGM client pin](https://github.com/aiur-team/aiur/blob/0f692a45b04bb4ce3e7d8256e134028894bd128b/packages/aiur-contracts/fixtures/voice-converse.v1.json) | 16/16 | None |
| [OGM host pin](https://github.com/aiur-team/aiur/blob/f8d0b7d5faa33dc7e0e2f51337f2924dcc2857db/packages/aiur-contracts/fixtures/voice-converse.v1.json) | 16/20 | Two `agent_text_timing` and two `playback_state` examples |
| [Aiur main at review](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/packages/aiur-contracts/fixtures/voice-converse.v1.json) | 16/22 | The same four plus `session_info` and `usage` |

Keep the working pair pinned. Before upgrading either side, test the actual provider’s emitted frames and the browser’s response. Include interruption, low signal, hang-up and a second call. A broader fixture catalog alone does not demonstrate a broken deployed call.

## Baseline test selection

The same checkout passed **581 existing tests in 60 files** after building SDK exports first, restoring the media fixtures, using a workspace test home and allowing local loopback for fake services. The six observations above were additional cases. None involved live spend or a running production daemon.

| Working directory under OGM | Selection | Passed |
| --- | --- | ---: |
| `packages/aiur-client` | Entire unit suite | 91 |
| `packages/voice-client` | Entire unit suite including fake dictation | 73 |
| `services/builder` | Intake and events | 108 |
| `services/api` | Selected jobs, chat, voice, reviews, budget, decisions and New Game cases | 309 |

Use a temporary directory inside the writable workspace for `OGM_TEST_HOME`. The builder decision-poll test observed no request with the temporary home under `/tmp` in this environment and passed under the workspace. That difference alone establishes no production problem.

```sh
export OGM_TEST_HOME="$(mktemp -d "$PWD/ogm-home.XXXXXX")"
V="$O/node_modules/.bin/vitest"
(cd "$O/packages/aiur-client" && "$V" run --maxWorkers=2)
(cd "$O/packages/voice-client" && "$V" run --maxWorkers=2)
(cd "$O/services/builder" && "$V" run --maxWorkers=2 test/intake/ test/events/)
(cd "$O/services/api" && "$V" run --maxWorkers=2 \
  test/game-conversation.test.ts test/creator-edit.test.ts test/budget/aiur-usage.test.ts \
  test/commands/owner-boundary.test.ts test/commands/review-delivery.test.ts \
  test/review-rounds/aiur-delivery.test.ts test/review-rounds/approval.test.ts \
  test/jobs/ test/builds/planner-lifecycle.test.ts test/new-game/ test/voice/ test/build-chat/aiur-mirror.test.ts)
```
