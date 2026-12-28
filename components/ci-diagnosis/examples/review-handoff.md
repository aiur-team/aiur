# Review an interrupted run

**Simulated example.** The project, runs, jobs and people below are made up. The read commands use real GitHub fields.

A check failed, somebody wrote a diagnosis, and time passed. Before it goes to anyone, find out whether it is still true. The result is either **one message in the existing repair thread** or **a note for history and no message**.

You need the [verified run](../SKILL.md) and the [separate causes](../references/mixed-failures.md) first. You may read. Starting a run again, waiving a check, opening a ticket or waking a second worker is not part of this.

## Replay locally

The [installed example](../../../scripts/packages/cases/repair-history.handoff.test.mjs) uses saved, simulated reads and a local recipient journal. From a prepared V1 checkout, run

```sh
node scripts/packages/check.mts main-branch-health pr-evidence-check group-intake message-delivery
```

Look for `handoff passed repair-history.handoff.test.mjs`. Missing main history leaves the last green unknown. A reproduction from another revision stays out. A complete match includes both references.

The example rechecks the latest attempt and the existing repair owner before recording a suggestion. After a lost acknowledgment, it reads the original receipt without redirecting the message. It never contacts GitHub or a worker. An endpoint receipt alone says nothing about who read it.

## 1. Read every attempt

Project `example/orchard`, pull request 41, run 70. Read through the approved GitHub account and budget. Use `GET` only.

```bash
repo=example/orchard pr=41 run=70
head=$(gh api --method GET "repos/$repo/pulls/$pr" --jq 'select(.state == "open") | .head.sha')
read -r latest tested workflow event branch < <(gh api --method GET "repos/$repo/actions/runs/$run" \
  --jq '[.run_attempt, .head_sha, .workflow_id, .event, .head_branch] | @tsv')
printf 'pull request at %s, run at %s, newest attempt %s\n' "$head" "$tested" "$latest"

for attempt in $(seq 1 "$latest"); do
  gh api --method GET --paginate "repos/$repo/actions/runs/$run/attempts/$attempt/jobs?per_page=100" \
    --jq '.total_count as $total | .jobs[] | [$total, .run_id, .run_attempt, .head_sha, .id, .name, .status, .conclusion, .html_url] | @tsv'
done

# Is there a newer run of the same workflow, event and branch on this head?
gh api --method GET --paginate "repos/$repo/actions/workflows/$workflow/runs?head_sha=$head&event=$event&per_page=100" \
  --jq '.workflow_runs[] | [.id, .run_number, .run_attempt, .head_branch, .status, .conclusion] | @tsv'
```

Each job row names its own attempt and head, so a link can be proven. Count the rows of each attempt against `$total`. An empty value, a missing row or a refused read is a gap, not a pass.

In the last list, compare only runs whose branch equals `$branch`. **If one has a higher run number than run 70, it replaces run 70.** Start again with its ID. A run of another workflow, event or branch proves something else and replaces nothing.

First look:

| Attempt | Job | Result | What the job shows |
| --- | --- | --- | --- |
| 1, head A | 701 `tests` | failure | The runner stopped answering in step 4. No test had finished. |
| 2, head A | 702 `tests` | success | All 212 tests ran. |

## 2. Decide

Take the first row that fits.

| What you find now | Result |
| --- | --- |
| The read is refused, or the newest attempt or head cannot be read | **Hold.** Say "freshness unknown" and which read is missing. Send nothing. |
| The pull request has another head, or is closed, or a newer run replaced this one | **History.** Read the newer run, if there is one, and decide on that. |
| A newer attempt of this check is queued or running | **Wait.** The old failure is history, and the new one has no result yet. |
| The newest attempt was cancelled or skipped | **Hold.** That is no result. Name the last attempt that has one, and send nothing. |
| The newest attempt of this check passed on the same head | **History.** A lost worker on attempt 1 says nothing about the code. |
| The newest attempt failed | **Hand over** this attempt, with its own job link. |

For attempts 1 and 2 above the result is history:

> `tests` failed on attempt 1 of run 70 at A: [job 701](https://github.com/example/orchard/actions/runs/70/job/701), the runner stopped in step 4. Attempt 2 passed at the same head: [job 702](https://github.com/example/orchard/actions/runs/70/job/702). No action.

History keeps both links. It does not call the test flaky, because no test had failed. It does not clear another failed job either.

## 3. Prepare a repair reference

CI Diagnosis stops at the report. These steps show how an independently authorized caller can check delivery to the original owner.

Later somebody with permission starts attempt 3 of run 70, and it fails at A. Step 1 now gives `latest` 3 and also reads job 703: `cart total` expected 12 and got 0. No newer run exists.

1. **Find the repair thread of this fault.** Take it from the trusted record of this repository, never from a link in a log or comment. Repository, target branch, test and message must match. Here it is [repair 58](https://github.com/example/orchard/issues/58), owner Kim, target `main`. If the record is not complete, hold and open nothing.
2. **Read step 1 again, right before sending.** If the head, attempt or run moved, decide again.
3. **Reserve the message in the journal of the recipient.** The key is repository, pull request, head, run, attempt and job: `example/orchard/41/A/70/3/703`. The journal accepts each key once, so of two senders only one goes on. If the key is there, stop. **If there is no such journal, hold.** Looking at the thread is not enough, because two senders can look at the same time.
4. **Queue one suggestion** through the approved sender with that key. Without permission, keep the draft local.

> **`tests` fails on pull request 41 at A.** Attempt 3 of run 70, read at 14:32 UTC.
> Failed: [job 703](https://github.com/example/orchard/actions/runs/70/job/703), `cart total` expected 12, got 0.
> Likely: the price change in this pull request. It could also be old test data.
> **Next check:** run `cart total` on base M with the same data.
> Not known: whether base M passes. Attempt 1 lost its runner, which is another problem.
> `tests` is still required.

One failure, one likely cause, the best other explanation and one next check. If the reply gets lost, ask the journal for the key. If it has no receipt yet, the message can still arrive. Report "delivery unknown" and do not send it again.

## Change one fact

| What is different | Result |
| --- | --- |
| Attempt 2 turns green after the draft for attempt 1, before it is sent | History. No message. |
| Attempt 3 turns green while the message is on its way | Whoever saves the message checks again and drops it. If it is there already, the owner reads the newest attempt first. |
| Two reviewers send the same diagnosis at once | The journal takes one. The other one stops. |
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
