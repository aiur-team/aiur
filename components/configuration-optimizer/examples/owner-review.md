# Apply only through the owner

**Simulated transcript.** Nobody ran this trial, asked this question or changed this setting. It shows how one proposal from the [setting check](../SKILL.md) goes to its owner, and what must happen when the owner refuses, changes the setting or changes their mind. All names, times and results are synthetic.

Four parties act, and none does the work of another.

| Party | May do | May not do |
| --- | --- | --- |
| Optimize, this skill | Preview one change, or abstain | Ask, apply, start or approve anything |
| An agent allowed to open a Request | Show the preview to the owner, once | Answer it |
| The owner of B's settings | Approve, refuse, narrow, keep | |
| Configuration on host B | Apply the approved override and end it | Treat an old or missing answer as a yes |

## Where it starts

Project Orchard, host B, key `host_capacity.worker_slots`. `resolveSettings` and `explainSetting` answer:

| Value | Winning source | Bounds | Digest |
| --- | --- | --- | --- |
| 4 | `default`, revision `H7` | at least 1 from P3, at most 4 from B9 | **D1** `bead5df654f8…` |

**The digest names the values, not who set them.** Four from the default and four written by the owner have the same digest. So keep the digest, the winning layer and its revision together, and compare all three each time. Below, "unchanged" means all three. None of them contains a bound, so read the bounds again on their own.

## The evidence, V7

A finished study compared 40 separate windows with the same batch, build and warm cache on B, 20 for each worker count, one after the other. The [worksheet](../references/workers.md) says how to plan such windows. A window counts as late if its batch was not verified within four minutes. The study planned this one comparison, with at least 20 windows for each count.

```json
{ "id": "late", "kind": "binary", "unit": "share", "method": "newcombe and fisher", "direction": "lower_is_better" }
```

| Workers | Late | Share |
| --- | --- | --- |
| Four, the baseline | 9 of 20 | 0.45 |
| Three | 1 of 20 | 0.05 |

`analyzeFrozen` reports a difference of −0.40, an interval from −0.61 to −0.13 and an adjusted p of 0.0084, with no missing window. That supports a proposal. It does not explain the cause, and it approves nothing. Late windows are counted here because the reader has no interval or test for times. With median times alone the answer would be `abstain`.

## The transcript

| Time | What happens | Setting on B |
| --- | --- | --- |
| 09:00 | Optimize previews **4 → 3 on B only**, for one run T8 of at most 180 seconds, without paid work. It names D1, V7, both bounds and the way back. | 4, D1 |
| 09:01 | Agent X opens Request `orchard/B/worker_slots` revision 1 with "Try three once" and "Keep four". It is not blocking. Until an answer comes, "Keep four" applies. X loses the reply and stops. | 4, D1 |
| 09:03 | Agent Y on another machine has the same saved question. It sends it again under the same agent identity and key, and gets the first receipt back. There is one question and one notice. | 4, D1 |
| 09:10 | The owner chooses "Try three once". That reply is lost too. The same choice with the same key returns the same Command. | 4, D1 |
| 09:11 | Configuration checks again: the owner may still decide this, the Command is for revision 1, the setting is unchanged, and three is still inside the bounds of right now. Only then it adds an override for run T8 on B, revision `T8-r1`, that expires at 09:20. | 3 |
| 09:12 | B confirms digest `329e72acd6b3…` from layer `run`, revision `T8-r1`. **Measuring starts here, not at the approval.** | 3 |
| 09:15 | T8 delivers its batch in time. One run is a description. It is no second proof. | 3 |
| 09:16 | The run is over. Configuration removes its own override and reads the setting again. | 4, D1, `default` `H7` |
| 09:20 | Keeping three is a new question, `orchard/B/worker_slots/keep`. The yes from 09:10 does not answer it. Without an answer B stays at four. | 4, D1 |

If the owner says yes to that last question too, the owner's change goes into B's own profile. Host A has its own profile and never changed.

## Change one fact

Start each row again from D1.

| What is different | Answer |
| --- | --- |
| The owner chooses "Keep four" | Nothing is written. X, Y and the next report read this answer and do not ask again. Another report number, machine or day is no new fact. Changed evidence, bounds or costs are, and lead to revision 2. |
| Somebody proposes five workers | `exceedsLimit`: at most 4, set by B9. Show the setting, its source and the bound. No question and no write. |
| The person who answers may not decide this | `forbidden` from the Request. The question stays open for its owner. Show the setting and its source, and write nothing. Do not look for another account or route. |
| Before 09:11 project policy P4 raises the minimum to four | Digest, layer and revision are still those of D1. Only explaining the candidate finds it: `exceedsLimit`, at least 4 from P4. No trial starts, and the yes does not change that. |
| Before 09:11 the owner sets two | The setting is no longer the one that was shown. The yes is stale and no trial starts. V7 compared three with four, so it says nothing about two. A new proposal needs a new baseline. |
| The question has revision 2, and a yes for revision 1 arrives | `stale`. It applies to nothing. |
| The reply to the override is lost | Read B first. If `T8-r1` is there, it was applied. Do not apply it twice. If B cannot be read, the state is unknown and nothing is measured. |
| B does not confirm by 09:20 | No run and no result. The override ends. |

## When the override ends

The owner can change the setting while T8 runs. The override still wins until it ends, so **the value and digest look the same. The change shows only in the list of replaced sources.** Read that list too. On any new source there, stop the comparison.

| Owner's change during T8 | During T8 | After removing only `T8-r1` |
| --- | --- | --- |
| None | 3 from `T8-r1` | 4, D1, `default` `H7` |
| Two, as profile revision `b2` | 3 from `T8-r1`, `b2` in the list | 2 from `b2`. It stays. |
| Three, as profile revision `b2` | 3 from `T8-r1`, `b2` in the list | 3 from `b2`. It stays. |

The last row is the trap. The digest is `329e72acd6b3…` before and after, and the value is three both times. It looks as if the override had not ended. But this three belongs to the owner. **Never write a four over it.**

For a newer two and a newer three alike, report that the trial ended and that `b2` is newer. The old proposal is void. Ask the owner to look at the setting again before anybody proposes another change.

Never write a four to go back, even without a change. That would leave a new setting in place of the default, with the same digest.

## When the gain does not last

The owner kept three. At the next planned review, new evidence V9 disagrees: 9 of 20 late with three workers, 1 of 20 with four. Getting windows with four workers again needed the owner's approval as well.

1. **Compare the windows first.** Use the same checks as for V7, with unfinished windows and all costs. If the batch now has a longer chain, or the cache was cold, the answer is `abstain` and three stays.
2. **If they match**, link V9 to the first finding and preview one correction, 3 → 4 on B, against the setting as it is now. It is a new question.
3. **Do not restore four yourself.** The old approval to try three was no permission to go back. Until the owner answers, three stays.

If nobody made the later check, say so. A missing check is no lasting gain.

## When the owner wants fewer questions

The owner approved three such previews in a row. That can mean trust, or just little time. Offer a choice. Do not assume it.

| Step | What applies after it |
| --- | --- |
| Offered: "Show previews for host settings only at the weekly review" | Nothing changes without a clear yes. Silence and defaults are no yes. |
| Accepted for Orchard | Previews for all host settings of Orchard wait for the review. |
| Narrowed to `worker_slots` | Only these previews wait. Other host settings are shown at once again. |
| Reset | This preference is gone, and previews are shown at once. |

Two things stay the same in every row: the owner's other preferences, such as seeing menu colors first, and the approval before each trial and before keeping a value. A preference can move the time of a question. It cannot answer it. If the package allows its review rule only up to the project layer, Configuration refuses a personal override of it with `lockedKey`.

## The direct path

An owner who reads V7 and changes B needs none of this. Record the old source and digest, change the profile, and check what B confirms. The questions above are for work that crosses people, machines or time.
