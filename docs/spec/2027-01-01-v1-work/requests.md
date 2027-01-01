# Requests, attention and overdue checks

[Plan](../../plans/2027-01-01-v1-work/README.md) · [Order and roles](../../plans/2027-01-01-v1-work/order.md) · [Live queue](../../product-review/queue/README.md)

**Research specification · January 1, 2027**

## One saved question and one current answer

Request stores the revision and answer. Attention Inbox shows the observed state and coverage. Triggers handles independent discovery. Workflow owns the waiting gate. None can infer a user decision from disappearance.

- #10431 starts with a real saved change. Lose the notice, leave the total count unchanged and check that a permitted manual read recovers the right revision. #10237 can reuse that setup. Show what the responder sees before answering and what the coordinator sees afterwards. Discovery and handling have different receipts.
- For #10794 and #10800, a complete empty list has no source gap. Silence leaves a gap. Conflicting copies stay visible with a gap. An owner-confirmed R4 replacing R3 creates no decision. A fresh panel cannot reconstruct history it never saw. State limitations at a named revision to preserve either landing order.
- #10795 and #10414 need the open targets and the real producer’s coverage. A synthetic incident cannot establish complete project inventory. #10239 distinguishes an interrupted read, a missed deadline and a saved result whose reply was lost. An alert by itself cannot prove an independent schedule.
- #9133 requires the same saved gate after restart and one correct release. #9349 stays separate until a consumer actually needs the extra presentation.

[Request decision](https://github.com/aiur-team/aiur/issues/10431#issuecomment-8291480201) · [Panel evidence](https://github.com/aiur-team/aiur/issues/10800#issuecomment-8291304117)
