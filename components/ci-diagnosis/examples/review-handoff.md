# Review an interrupted run

**Simulated example.** The project, runs, jobs and people below are made up. The read commands use real GitHub fields.

A check failed, somebody wrote a diagnosis, and time passed. Before it goes to anyone, find out whether it is still true. The result is either **one message in the existing repair thread** or **a note for history and no message**.

You need the [verified run](../SKILL.md) and the [separate causes](../references/mixed-failures.md) first. You may read. Starting a run again, waiving a check, opening a ticket or waking a second worker is not part of this.

## 1. Read both attempts

Project `example/orchard`, pull request 41, run 70. Read through the approved GitHub account and budget. Use `GET` only.

```bash
repo=example/orchard pr=41 run=70
gh api --method GET "repos/$repo/actions/runs/$run" \
  --jq '{repo: .repository.full_name, id, head_sha, run_attempt, status, conclusion}'
for attempt in 1 2; do
  gh api --method GET --paginate "repos/$repo/actions/runs/$run/attempts/$attempt/jobs?per_page=100" \
    --jq '.total_count as $total | .jobs[] | [$total, .run_id, .run_attempt, .head_sha, .id, .name, .status, .conclusion, .html_url] | @tsv'
done
gh api --method GET "repos/$repo/pulls/$pr" --jq '{state, head: .head.sha, base: .base.sha}'
```

`run_attempt` in the first reply is the newest attempt. Each job row names its own attempt and head, so a link can be proven. Count the rows against `$total`. A missing row, a refused read or a run with another head is a gap, not a pass.

A new push starts another run. Look for it by the head of the pull request, not by run 70.

| Attempt | Job | Result | What the job shows |
| --- | --- | --- | --- |
| 1, head A | 701 `tests` | failure | The runner stopped answering in step 4. No test had finished. |
| 2, head A | 702 `tests` | success | All 212 tests ran. |

## 2. Decide

Take the first row that fits.

| What you find now | Result |
| --- | --- |
| The read is refused, or the newest attempt or head cannot be read | **Hold.** Say "freshness unknown" and which read is missing. Send nothing. |
| The pull request has another head, or is closed | **History.** The failure belongs to old code. |
| A newer attempt of this check is queued or running | **Wait.** The old failure is history, and the new one has no result yet. |
| The newest attempt was cancelled or skipped | **Hold.** That is no result. Name the last attempt that has one, and send nothing. |
| The newest attempt of this check passed on the same head | **History.** A lost worker on attempt 1 says nothing about the code. |
| The newest attempt failed | **Hand over** this attempt, with its own job link. |

For attempts 1 and 2 above the result is history:

> `tests` failed on attempt 1 of run 70 at A: [job 701](https://github.com/example/orchard/actions/runs/70/job/701), the runner stopped in step 4. Attempt 2 passed at the same head: [job 702](https://github.com/example/orchard/actions/runs/70/job/702). No action.

History keeps both links. It does not call the test flaky, because no test had failed. It does not clear another failed job either.

## 3. Hand over a fresh failure

Now attempt 3 of run 70 fails at A. Job 703 ran, and `cart total` expected 12 and got 0.

1. **Find the thread of this fault.** Search the open repairs for the same test, message and base. Pull request 41 already has a repair thread with owner Kim. Use it. If the search is not complete, say so and open nothing.
2. **Look for your own message.** The key is the pull request, head, run, attempt and job: `41/A/70/3/703`. If it is in the thread, stop.
3. **Read step 1 again, right before sending.** Go back to step 2 if the head or attempt moved.
4. **Send one message** through the approved channel, with that key.

> **`tests` fails on pull request 41 at A.** Attempt 3 of run 70, read at 14:32 UTC.
> Failed: [job 703](https://github.com/example/orchard/actions/runs/70/job/703), `cart total` expected 12, got 0.
> Likely: the price change in this pull request. It could also be old test data.
> **Next check:** run `cart total` on base M with the same data.
> Not known: whether base M passes. Attempt 1 lost its runner, which is another problem.
> `tests` is still required.

One failure, one likely cause, the best other explanation and one next check. If the reply gets lost, look for the key in the thread. If it is not there, the message can still arrive. Report "delivery unknown" and do not send it again.

## Change one fact

| What is different | Result |
| --- | --- |
| Attempt 2 turns green after the draft for attempt 1, before it is sent | History. No message. |
| Attempt 3 turns green while the message is on its way | Whoever saves the message checks again and drops it. If it is there already, the owner reads the newest attempt first. |
| Pull request 42 fails with the same message, and **base M fails the same way** | One repair thread for M. Add 42 with its own job link. No second thread, and no blame for the two authors. |
| 42 shows the same test name, but another message or base | Another fault until proven equal. Keep it apart. |
| 41 has a new head B. Then a late failure for A arrives | History. A passing check at A does not clear B either. |
| `lint` passes at A, `tests` still fails, and one review finding is open | One message about `tests`. Name the open finding. Neither one is cleared by `lint`. |
| M's history has a cancelled and a missing run, and somebody reproduced the fault on another head | "Last green: unknown." Leave that reproduction out. |
| Main failed at M1, was cancelled at M2 and is queued at M3 | M3 is waiting. A late pass at M2 does not clear it. |

## A race or a bad test?

Both can fail once and pass once. Compare what the job shows.

| | Real race in the product | Defect in the test |
| --- | --- | --- |
| Example | Two saves run together, and one is lost. The stored total is wrong. | The test reads the total before the page has loaded. The stored total is right. |
| Next check | Repeat the two saves in a fixed order, without the page | Wait for the loaded page, and keep the same assertion |
| Meaning | The product is broken, also when the next run passes | The product may be fine. The check still counts until its owner decides |

Note the time of the first failure. **If the cause is not proven one hour later, tell the owner of the check** what is known, what is missing and what is blocked. Tell them once. More runs are no proof.

Only that owner can make an exception. It needs all of these: a named test, another check that protects the same behavior, an open repair with an owner, and an end date. When the end date has passed, or the other check is gone, the requirement is back. Then a failed run blocks again, and an older green run does not help. Another pull request with all its checks green is free to go.

## The direct way

If one person owns the pull request and is looking at the failed job now, send nothing. They can open the newest attempt themselves. These steps are for a diagnosis that is handed to somebody else, or that waited.
