# Review alternatives in one Request

Use a scalar choice for one action. Use a whole review when the caller needs ratings or feedback on several alternatives.

| Step | Owner | Action |
| --- | --- | --- |
| Open | Request Service | Supply an authenticated project, blocking step, revision and evidence hash. Set `options: []` and `review: { mode, cards }`. Each card has a stable ID and visible label. |
| Display | Host | Read the current Request. Pass it to `reviewCard` from `@aiur/request-widget/review`. Render labels and notes as text. Keep media and permissions with the host. |
| Answer | Creator or delegated executor | Call the widget's `submission(key, judgment)`, then `request.review` from `@aiur/request-service/respond` with the authorized writer. Keep the original submission until its receipt is known. |
| Recover | Request Service | Call `request.read(reader, id, revision, { key, optionsHash, review })` with the same responder. Only `submission === 'matched'` confirms this caller's answer. An exact retry returns the original receipt. |
| Check | Workflow | Bind the current gate to `{ request_id, revision, evidenceHash, reviewer, optionsHash }`. Re-read on reconnect. A historical receipt cannot open a gate. |

## A creator rejects both mocks

```ts
const review = {
  likes: [],
  dislikes: [{ id: 'left', reason: 'Text too small' }, { id: 'right', reason: 'Too crowded' }],
  notes: 'Keep the map visible',
  reviewAgain: true,
  verdict: 'revise',
} as const
```

That saves one Command and one notification intent. The current gate shows `needs_changes`.
No card is selected. A legacy recommendation can never become a selection.
Check `request.revisions` for the author and the affected step. With `reviewAgain: true` and no verdict,
the same work is listed while the gate stays pending. Use the listing to recover if the notice is lost.

- **Single** · Keep the shortlist. Choose one liked card as primary when any are liked.
- **Multiple** · All liked IDs count. The primary is optional and must be liked.
- **Feedback** · Each like may have a note. Each dislike may have a reason. Either list can be empty. A submitted empty answer is distinct from an unanswered card.
- **Approval** · Require an explicit `approve`, a positive selection, no request to review again and current evidence. Without a verdict the gate stays pending. Notes and ratings alone create no author work. A correction needs a new revision, which clears the earlier entry.

## When the author's list is partial

If the newest answer to one blocking question is lost or damaged, anywhere in the project, every `request.revisions` page says `coverage.complete: false`. The two readers then show different things:

| Reader | Shows |
| --- | --- |
| `request.revisions` | Every intact row, and `complete: false`. It does not name the damaged Request, and `coverage.gaps` can be empty. |
| [`revisionCases`](../../attention-inbox/src/assignment.ts) for the Attention Inbox | `unavailable`. The author sees a gap for this source and none of the intact rows. |

An empty partial list never means that nothing is owed. Read `request.revisions` directly to continue with the intact rows. A newer revision of the damaged question ends the gap. If whole history is missing, the list itself is `unavailable`.

The [review tests](../request-service/review.test.ts) show the list ("a lost or damaged blocking answer").

## Compare and roll back

Use `aiur request show --id layout --revision 1 --json` with the host's authorized viewer.
Compare the existing decision and the whole review on the same input, without a second write.
The host owns presentation limits, media and any mapping from local feedback to a new revision.
The CLI and workflow display never submit a decision or resume a job.

If the reader cannot handle a review, keep the previous writer in charge. Preserve IDs, receipts and history.
On lost access discard the view. On lost replies reconcile with the original owner before changing routes.
A new label, preview or option set requires a fresh revision.
