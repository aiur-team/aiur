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

## Issue index

The following questions belong to the existing order. Each reference opens the evidence, dependencies and individual checks. These decisions require the designated owner.

### Issue 10795

[#10795 · Unresolved publications](../../plans/2027-01-01-v1-work/tickets/10795.md) · [Study](../../research/2027-01-01-v1-work/10795.md) · [Acceptance](../../plans/2027-01-01-v1-work/tickets/10795.md#worked-examples-and-acceptance)

**cloud-proof** · Distinguish a known plan from a full inventory.

### Issue 10414

[#10414 · Attention Inbox](../../plans/2027-01-01-v1-work/tickets/10414.md) · [Study](../../research/2027-01-01-v1-work/10414.md) · [Acceptance](../../plans/2027-01-01-v1-work/tickets/10414.md#worked-examples-and-acceptance)

**Inbox team** · Compare the actual feed with its owner’s record.

### Issue 10431

[#10431 · Changed choice](../../plans/2027-01-01-v1-work/tickets/10431.md) · [Study](../../research/2027-01-01-v1-work/10431.md) · [Acceptance](../../plans/2027-01-01-v1-work/tickets/10431.md#worked-examples-and-acceptance)

**Request owner** · Trace the lost notice for a changed answer.

### Issue 10794

[#10794 · Superseded requests](../../plans/2027-01-01-v1-work/tickets/10794.md) · [Study](../../research/2027-01-01-v1-work/10794.md) · [Acceptance](../../plans/2027-01-01-v1-work/tickets/10794.md#worked-examples-and-acceptance)

**cloud-request** · Await the owner’s distinction between absence and replacement.

### Issue 10800

[#10800 · Inbox acceptance rule](../../plans/2027-01-01-v1-work/tickets/10800.md) · [Study](../../research/2027-01-01-v1-work/10800.md) · [Acceptance](../../plans/2027-01-01-v1-work/tickets/10800.md#worked-examples-and-acceptance)

**cloud-request** · Preserve #10806. Reconcile four list outcomes before changes.

### Issue 10237

[#10237 · Request and Inbox](../../plans/2027-01-01-v1-work/tickets/10237.md) · [Study](../../research/2027-01-01-v1-work/10237.md) · [Acceptance](../../plans/2027-01-01-v1-work/tickets/10237.md#worked-examples-and-acceptance)

**Request owner** · Compare returning and fresh panels against one saved answer.

### Issue 9133

[#9133 · Workflow gate](../../plans/2027-01-01-v1-work/tickets/9133.md) · [Study](../../research/2027-01-01-v1-work/9133.md) · [Acceptance](../../plans/2027-01-01-v1-work/tickets/9133.md#worked-examples-and-acceptance)

**Operator** · Find the same saved design gate after restart.

### Issue 10239

[#10239 · Missed checks](../../plans/2027-01-01-v1-work/tickets/10239.md) · [Study](../../research/2027-01-01-v1-work/10239.md) · [Acceptance](../../plans/2027-01-01-v1-work/tickets/10239.md#worked-examples-and-acceptance)

**Workflow owner** · Identify an independent observer for missed checks.

### Issue 9349

[#9349 · Workflow display](../../plans/2027-01-01-v1-work/tickets/9349.md) · [Study](../../research/2027-01-01-v1-work/9349.md) · [Acceptance](../../plans/2027-01-01-v1-work/tickets/9349.md#worked-examples-and-acceptance)

**Product owner** · Determine whether OGM needs gate links and display.
