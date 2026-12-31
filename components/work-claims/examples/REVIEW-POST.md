# Recover one review comment

For [#10381](https://github.com/aiur-team/aiur/issues/10381), run the
[installed caller](../../../scripts/packages/cases/review-post.handoff.test.mjs)
from a trusted V1 root with the [offline tools](../../../TESTING.md#check-a-package).

```sh
node scripts/packages/check.mts work-claims group-tickets
```

Look for `handoff passed review-post.handoff.test.mjs group-tickets work-claims`.
It uses Node 24, private temporary SQLite files and synthetic PR 8. No account,
network, model or service is needed.

## Follow F1

1. Leave comments in draft by default. A reviewer can supply a finding.
   Only the trusted host has a separate grant for this project, repository,
   ticket generation, PR, audience and publisher. Supply the publisher's stable
   `repoId` to both the Tickets journal and the writer grant so Tickets can
   bind its review notice to that repository. Recheck the saved
   `requestReview` notice with `reconcileTicket`, current open and ready PR,
   base B, head H1, path, line, finding revision and body.
2. Retain the original round R1, route, pull and notice with the report
   containing F1 and F2. Read the active round separately. Require it to
   match the report before booking or sending. Use `claim` for the publisher
   and its sender. Under the repository lock, `commitEffect` saves the local
   intent and its receipt together. The operation key identifies the original
   route, round and finding. Its digest also binds the original pull, readiness
   notice and entire finding. Preserve this record and its generation through
   restart.
3. Send only after the caller's own synchronous write committed. A replay
   returns the same ID. Sending on every successful receipt produced two
   requests in the weaker caller. The simulated endpoint checks the entire
   booked payload against the current round and rechecks the repository,
   access, readiness, finding and `ownsChild` at acceptance.
   It accepts duplicates. A child exits after acceptance and before returning
   an answer. No network write occurs inside `commitEffect`.
4. Another client with fresh read authority recovers the original operation
   through `commitEffect` with history access. Inspect the complete original
   destination by operation key. Require the original finding to remain current
   and exactly one matching payload, comment and thread. Keep the IDs and the
   SHA-256 of the body beside the operation. Edits to the finding or comment,
   absent or ambiguous matches, and incomplete reads need manual review.
   Never resend on missing evidence, even if the sender may have stopped
   before the request. If R2 begins between booking and sending, retrying
   while R2 is active finds the R1 intent and no comment. Investigate that
   single intent. A revoked reader sees no receipt or post.
5. For the matching actionable F1, `reconcileTicket` checks the writer's own
   grant and saved wait. Replay recovers one repair notice. Once R2 begins,
   withhold the R1 repair even if the head is still H1. After a lost reply
   and a move to R2/H2, recover F1's original comment C1 and thread T1 as
   posted history. Only unattempted F2 is a superseded H1 draft requiring
   disposition. Never move that comment to H2.

## Read the counts

Each scenario starts fresh. The local issuance receipt and the confirmed
comment link are separate. Posts count rows in the simulated lookup. A manual
case counts one request for investigation per operation. No person intervenes.

| Checkpoint | Requests | Posts | Issued | Linked | Repair notices | Sender exits | Manual cases |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Lost reply, before recovery | 1 | 1 | 1 | 0 | 0 | 1 | 0 |
| Exact recovery and replay | 1 | 1 | 1 | 1 | 1 | 1 | 0 |
| Edit after recovery | 1 | 1 | 1 | 1 | 1 | 1 | 1 |
| Two apparent matches | 1 | 2 | 1 | 0 | 0 | 1 | 1 |
| Grant, lease, repository or round changes before send | 0 | 0 | 1 | 0 | 0 | 0 | 1 |
| Recovery after a head change, round change or both | 1 | 1 | 1 | 1 | 0 | 1 | 0 |

The fixture assumes intact storage and a trusted host supplying current grants,
time, exact source facts, actionable status and authenticated endpoint rows.
It keeps one source report. A host with several must select the exact original
report for each finding, even if later rounds reuse a finding ID. Knowing the
origin grants no access to its history or permission to publish.
SQLite commits and process exits are real. The host and destination are doubles.
A real destination must enforce current authority through acceptance and support
reliable attribution and lookup. Without those guarantees keep drafts, preserve
uncertain intents and ask the owner to reconcile. Disabling publication must
leave history intact. Live checks remain with #9254 and #9346.

The `observed` rows are inputs for the [review cycle](../../../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/REVIEW-CYCLE.md#publish-each-finding-once).
Workflow #10379 owns the complete report, reviewer stop, dispositions and next
round. This case neither runs Workflow nor wakes or starts a writer.
