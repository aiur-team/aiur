# Can a fresh worker use Verify?

[Handoff](https://github.com/aiur-team/aiur/issues/9593) · [Trusted V1 base](https://github.com/aiur-team/aiur/tree/de9005fab0a0b9fd6b7b3a5ec91a83f3098e9c1c) · 26 December 2026

Independent local workers received a role, caller, original ticket, follow-up, approved revision and limits. They read the role with `node docs/v1.mts role code` or `role review`, the scoped packet, local contributor guides and Verify. This tests discovery today. It does not establish automatic prompt delivery, authenticated skill receipts or live provider behavior.

| Caller and rule | Worker observation | How to challenge the result |
| --- | --- | --- |
| [Listener settings](https://github.com/aiur-team/aiur/issues/9583) · #9252 | BO-50 passed 19 checks. The actual helper accepted 20 forbidden changes in 160 agent cases. Six lacked opt-in. Fourteen crossed the floor. | Vary current and requested mode, owner floor including absent consent, and lock. Check each response. Restore attention twice and count only newly held items. |
| [Runner](https://github.com/aiur-team/aiur/issues/9582) · #9062 | BO-01 passed six checks about guide delivery. It omitted byte limits. A fake provider received a two-byte guide under an invalid limit. | Send one required guide containing é. Compare one byte, two bytes and a non-finite limit. Count starts and inspect the stored outcome. |
| [Transcription](https://github.com/aiur-team/aiur/issues/9587) · #9324 | BO-72 was absent at this revision. A local writer still reproduced a new commit replacing another segment's preview. | Preview A, commit B. Preserve A. Then allow its own commit and replay a prior receipt. No microphone required. |

In separate reviews, the umbrella issue #9553 failed packet lookup. A green repository job alone did not identify a checked model. The worker needs both the exact PR revision and the underlying packet. A file-only test summary can also hide a missing test run.

Use the [handoff procedure](../2026-12-15-aiur-v1-component-review/implementation/launch/DELEGATION.md#hand-off-one-check) and [test guide](../../../TESTING.md). Compare an independent replay on the same revision with the worker's report. After changes, use a fresh worker and keep the expected outcome out of its assignment. Record remaining gaps on the linked issues.

## Replay after review

A new worker receives the original ticket and a question. Keep the expected answer with the lead. In these trials the writer and reviewer used independent checkouts or scratch files, the same approved sources, and the ordinary code or review role.

| Question | Evidence | Boundary |
| --- | --- | --- |
| Can the worker find the rule? | At [2288f36d](https://github.com/aiur-team/aiur/tree/2288f36da5b02fcbdc23b12acd3ee63aee49fc5d), the role led to the contributor index, language and [Verify](../../../components/verify/SKILL.md) guides. #9593 had no implementation packet. #9324 selected BO-72. | The worker followed links. This does not prove automatic guide delivery. |
| Will the check catch a wrong result? | The [transcription change](https://github.com/aiur-team/aiur/pull/9601) passed the original tests. A reviewer found two missing cases. The new tests caught five deliberately faulty variants, including equal words with distinct IDs. The lead repeated all five. | Eight model tests describe speech rules. The separate implementation table covers eight combinations of two preview IDs, two incoming IDs and two positions. |
| Can another worker recover a notice? | On [3b5ee7dc](https://github.com/aiur-team/aiur/commit/3b5ee7dc076e07a7576586d485c5bd3d2fc166e4) the merged helper matched 160 chat cases, 72 watch cases and 4,284 pairs of restorations. Four held items, two reads and two arrivals leave four unread. Offer four after cancellation and two after a prior claim. | The fixture serializes claims. A real sender must claim the stored scope and notice revision before delivery and reconcile an uncertain result by its original record. |
| Can a worker use the wrong instructions? | A user edited a matching file during recovery. [The installer](https://github.com/aiur-team/aiur/pull/9605) now restores its own changes and preserves the edit and prior receipt. | A later edit after the last read is still possible. The clients were simulated. |

### Check delivery separately

The [handoff fixture](../../../components/group-runner/test/handoff.test.mts) uses the actual code role, #9062 brief and Verify files. The caller supplies a small approved catalog, required child, grants and assignment. A simulated provider acknowledges the child for an older step. Runner keeps the new step pending, retries only the missing guide and allows one turn after confirmation. Omitting the requirement entirely produces a ready handle without the guide.

Use `node --test components/group-runner/test/handoff.test.mts`. The simulated reader extracts the original ticket and checker command from delivered text. It cannot prove a model understood the assignment.

### Try the implementation comparison

Run these on trusted source from the repository root.

```bash
node components/verify/tools/check.mts 9324
node scripts/test-components.mts --for speech-transcription
```

[The comparison](../../../components/verify/test/segment.test.ts) records the digests of the source and test bytes used in each run. It does not check them against an earlier revision. The allowed row commits the open segment. A deliberately faulty reducer accepts a rival commit instead of refusing it. Verify must return the first wrong input, expected result and observed state. The regression passes only if that faulty result is caught.
