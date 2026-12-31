# From a lost review reply to a checked local merge

December 31, 2026 · [V1 385390e3](https://github.com/aiur-team/aiur/tree/385390e3665750a1e3f3778fbc5d8db6ec0e8ad3) · [Review loop #10380](https://github.com/aiur-team/aiur/issues/10380) · [Repair delivery #10437](https://github.com/aiur-team/aiur/issues/10437)

**The installed components could carry two findings through one repair and one fresh review.** In a disposable Git project, the first version moved a ship twice on a repeated frame and kept thrust active after losing focus. We tested one fix at a time. After the second fix a separate checkout ran both checks again on the actual integrated commit.

A temporary host supplied the transitions. The repository does not yet ship this end-to-end driver. A maintainer must still provide current project facts, run the listener, check the actual writer and decide how to resolve an uncertain send.

## What ran

Two fresh installations each built 17 local packages from V1 with Node 24.22.3. All 17 archives matched between installations. The existing review, publisher, review-family and duplicate exercises passed independently in each. We then adapted the [review cycle](https://github.com/aiur-team/aiur/blob/385390e3665750a1e3f3778fbc5d8db6ec0e8ad3/scripts/packages/cases/review-cycle.handoff.test.mjs) and [publisher](https://github.com/aiur-team/aiur/blob/385390e3665750a1e3f3778fbc5d8db6ec0e8ad3/scripts/packages/cases/review-post.handoff.test.mjs) for a separate experiment. We kept the installed packages unchanged.

The first trial passed an explicit ticket copy. The counts below come from a later version. In that version both callers read the same SQLite ticket under one transaction. The publisher saved no separate copy of the ticket, grant or current round. A new process reconstructed the project and original report from the local stores. Each project used a new local Git remote. The endpoint, review prompt acknowledgements, provider, worker, approval, clock and queue were simulated.

| Check | Observed result |
| --- | --- |
| Lost first review event and lost admission reply | A repository sweep recovered the same reviewer. Two replays and withdrawing and restoring readiness left one initial turn. Ticket 43 completed its own independent review while the first reply was unavailable. |
| First post accepted and the sender exited without its reply | Lookup found the original comment and thread. Two requests produced two posts, two links and one repair notification. No repeat post. |
| Restart after publication recovery, after repair admission and after sending | Nine receiver processes per successful run. The first finding woke the parked writer. The second went to the next turn. Replaying one hook and a sweep per finding left both receipts consumed and one admission. |
| Repair in both orders | Fixing only the repeated frame left focus loss open. Reversing the order left the repeated frame open. Neither partial change admitted a review. |
| Writer exited immediately after pushing the second fix | A fresh clone found the pushed revision. Missing report, incomplete read, unconfirmed stop or unknown publication each held the next review. Complete evidence admitted a different reviewer once. The old approval was ignored. |
| Queue lost the reply to insertion | A new call recovered one existing entry with one readback. A stale approval or stale check could not insert. We used an explicit simulated owner decision and a local squash. A missing association or wrong test tree left landing uncertain. A separate checkout of the final commit passed both checks. |

Four ordinary runs reached the same content tree `c9a2b412bbc1dee9dc16ba2b6540bd78d6d29625`. The four local integration commits were `7e965ae8`, `e1da0108`, `9a900f18` and `b0bbe7f0`. These IDs describe temporary local repositories. They do not name Aiur commits.

## Holds worth keeping visible

Each installation also ran these three independent controls.

- **Reservation saved before send.** After the process exited and three readers tried to resume, zero messages arrived. The finding stayed unknown. This prevented a second send and left the job stuck. [#10413](https://github.com/aiur-team/aiur/issues/10413) owns replacement. [#10414](https://github.com/aiur-team/aiur/issues/10414) owns visibility.
- **A later round on the same revision.** The old publication linked once. No repair or wake reached the new round.
- **An incomplete read.** No link or repair appeared until a complete read. Both links could then be recovered. The publisher still recorded one request for investigation. The temporary host stopped before landing. The host chose this hold. It does not establish a built-in queue rule.

Use a distinct source occurrence for each observation. An early version of our driver reused the same sweep ID for two findings. Triggers held the conflicting observation. Reversing the order also exposed a fixed-order assertion in the temporary reader. The corrected assertion requires the observed order and exactly one consumed receipt for each finding.

## What this leaves to prove

The offline host invoked the events, translated the public records, supplied a review role and current grants, triggered a local code change, formed the check and approval records and joined the receipts. No human copied a finding between turns in the second trial. A script supplied all of those decisions. A production host still has to perform them reliably and visibly without this script.

Keep [#10380](https://github.com/aiur-team/aiur/issues/10380) open for a maintained consumer and [#9346](https://github.com/aiur-team/aiur/issues/9346) for a coordinator interruption. Separate machines, a live provider under [#9064](https://github.com/aiur-team/aiur/issues/9064), actual Open Game Maker development and a production release remain unverified.

## Separate Runner check

For [#10434](https://github.com/aiur-team/aiur/issues/10434) we compared two installed revisions using either one or two SQLite files, both rollback and WAL journals, a saved session and a simulated owner. The earlier installation at `6c9f10f6` returned stale terminal results in all 12 trials where the recorded job changed before lookup, during lookup or during the final check. At `385390e3` all 12 returned uncertain. A change seen before lookup caused zero owner calls. Both installations passed the other 12 normal, status and progress trials. The caller's wait settings were preserved.

A separate replay distinguished 20 observed session changes from 16 stable, unobserved or permitted transitions. A change reverted entirely between reads cannot be detected by comparing snapshots. The earlier 22 interruption cases also repeated on the new package with 156 clients and 30 executions of the intentionally failing subject test. They agreed with the earlier report. Continuous writes and lost provider receipts remain live concerns.

## Repeat after the writer hold landed

I packed the 17 packages again on [de8ecdf3](https://github.com/aiur-team/aiur/commit/de8ecdf30e0984dbba4ee01a7427ee1c9b991b90). Their digests were identical. [#10444](https://github.com/aiur-team/aiur/pull/10444) changed the example driver and guide. The new driver checked both admission and delivery for another writer. The four installed exercises and the joined replay all passed with the revised driver. Both repair orders still produced one local merge each and the same tree. The other three scenarios still held. The case demonstrates the first replacement using a simulated stop. It does not yet show a third writer proceeding after a genuine second stop. See [#10413](https://github.com/aiur-team/aiur/issues/10413).
