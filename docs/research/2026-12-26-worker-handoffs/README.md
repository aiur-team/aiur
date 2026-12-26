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
