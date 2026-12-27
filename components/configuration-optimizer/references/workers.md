# Control for workload mix

Use this worksheet after [the setting check](../SKILL.md) when somebody wants to compare two worker counts across repositories. It is a plan on paper. It starts no trial, changes no setting and gives no permission. All names, times and costs below are synthetic.

The question here is whether three workers on host B deliver a mixed batch sooner than four. A faster result can also come from easier work, a warm cache or a quiet machine. So first show that nothing but the worker count differs.

## Reject the comparison first

Check every row on its own. One is enough to stop.

| What the records show | Answer |
| --- | --- |
| Three workers ran only Orchard, four ran only Harbor | `confounded`: workload |
| Both ran the same batch, but only one group started with a warm cache | `confounded`: cache |
| Another build, host, power mode or number of open sessions in one group | `confounded`: name that difference |
| Different tickets for each group, but both groups at 10:00–10:04 under host B's one worker limit | `confounded`: shared host. Each group slows the other one |
| Cache state or other load was not recorded | `confounded`: unknown |
| Both groups had four workers in place | Nothing to compare |
| Zero workers proposed, but project policy P3 sets a minimum of one | `invalid`. No trial, and no question to the owner |

A confounded comparison supports no advice in either direction. Do not correct it with a formula. Plan it again.

## Fill in the corrected plan

**This plan is short on purpose and must not start.** It shows four windows for each worker count and asks for five, so it can only end in `abstain`. A real plan has at least the smallest size for each count, and a cost limit that covers all its windows. Ten windows at 11 cents would already pass the limit of 100 cents here.

**One window is one unit.** The worker count belongs to the whole host, so all tickets in one window share it. Twenty tickets in two windows are two observations, not twenty.

| Field | Fixed before the first window |
| --- | --- |
| Setting | `host_capacity.worker_slots` on host B, four at digest D1. Candidate three. Bounds one to four from P3 and B9 |
| Units | Windows W1–W8, four for each worker count. Each has its own fresh copies of the tickets |
| Batch | The same in every window: three short independent tickets from Orchard and one chain of three long steps from Harbor |
| Versions | Base `r1`, build `b1`, verifier `v1` |
| Cache | Snapshot `c1` is restored and checked before each window. What the last window left behind is never used |
| Host | B in normal power mode, two open sessions, no other job |
| Windows | One after the other, with an idle check and a reset between them. They never overlap |
| Order | Drawn once with seed 17, before any result |
| Measures | Verified batches, time from eligibility to the last verified delivery, stalls, cost including unfinished batches |
| Deadline | Four minutes (240,000 ms) for each batch, never moved |
| Smallest size | Five windows for each worker count |
| Stop | At the first isolation failure, at the second failed or stalled batch, or at the cost limit |

Count a batch only when its last ticket is verified. With three short tickets beside a long chain, many early releases can hide a chain that still waits. Report the chain's time as well.

`defineStudy` from the Experiments component freezes the same plan and draws the order. It issues no unit.

```json
{
  "question": "Do three workers on host B deliver the mixed batch sooner than four?",
  "design": "independent-two-group",
  "specDigest": "plan-1",
  "metric": "time to last verified delivery",
  "harnessDigest": "v1",
  "base": "r1",
  "seed": 17,
  "cutoffMs": 240000,
  "maxFailures": 1,
  "budgetMicros": 1000000,
  "stopRule": "first isolation failure, second failed or stalled batch, or cost limit",
  "units": [
    { "unitId": "W1", "assigned": "four", "expectedBuildDigest": "b1" },
    { "unitId": "W2", "assigned": "four", "expectedBuildDigest": "b1" },
    { "unitId": "W3", "assigned": "four", "expectedBuildDigest": "b1" },
    { "unitId": "W4", "assigned": "four", "expectedBuildDigest": "b1" },
    { "unitId": "W5", "assigned": "three", "expectedBuildDigest": "b1" },
    { "unitId": "W6", "assigned": "three", "expectedBuildDigest": "b1" },
    { "unitId": "W7", "assigned": "three", "expectedBuildDigest": "b1" },
    { "unitId": "W8", "assigned": "three", "expectedBuildDigest": "b1" }
  ]
}
```

The answer has digest `89586de13f7a5c677154a89ba415bcd3af0963fa939a6a48c5686ae18d3a9868` and this order.

| Window | W8 | W3 | W2 | W5 | W1 | W7 | W6 | W4 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Time on host B | 10:00–10:04 | 10:06–10:10 | 10:12–10:16 | 10:18–10:22 | 10:24–10:28 | 10:30–10:34 | 10:36–10:40 | 10:42–10:46 |
| Workers | three | four | four | three | four | three | three | four |

Before each window the settings owner confirms the applied worker count and its revision, and the person who runs the trial records the cache, the open sessions and any other load. The count that was really in place goes into the results as `served`, never the planned one. An isolation failure is a wrong worker count, a file or cache entry of another window, or a job that nobody planned. Then start no further window. Keep every window, also the failed one. Never drop or repeat one after seeing its result.

## Read the result

These are made-up results at the deadline.

| Workers | Verified | Minutes for each batch | Stalled | Cost for each batch | Cost for one verified batch |
| --- | --- | --- | --- | --- | --- |
| Three | 3/4 | 2, 2, 2, not finished after 4 | 1 | 10, 10, 10, 14 cents | 44 / 3 = 14.7 cents |
| Four | 4/4 | 3, 3, 3, 3 | 0 | 11, 11, 11, 11 cents | 44 / 4 = 11 cents |

Report **3/4 against 4/4 verified and one stall**. The stalled batch stays in the count, with its cost. It took more than four minutes. It did not take four.

"Two minutes against three" compares only what finished, so it is no win. The total cost is the same, and one verified batch costs more with three workers. Four windows for each count are also below the planned five. Return `abstain` and no settings change, even if every candidate batch had finished.

With enough windows, give the frozen files to Experiment Statistics. Only its supported verdict with complete coverage can lead back to a proposal. While it has no checked interval or test for times, a comparison of delivery times ends in `abstain` with any number of windows. No known difference is still no proof of the cause.

## Leave the setting as it was

This worksheet never applies anything. If the owner approves a trial of exactly this plan, the owner also ends it. After the last window or a stop the owner removes only the unchanged trial override and checks D1. Writing a four instead could leave a new override in place of the default. If somebody set a newer value meanwhile, it stays, the comparison ends, and a new baseline is needed. Keeping three workers needs its own approval.
