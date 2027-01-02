# The OGM starting point

**January 1, 2027 · [OGM revision 66ec606a](https://github.com/aiur-team/open-game-maker/tree/66ec606ae802601ffb2df816f8b29dfd3da74f6d) · [Consumer report](https://github.com/aiur-team/aiur/issues/10291#issuecomment-8292212155) · [Operator checks](operator-checks.md) · [Voice review](../../product-review/VOICE-UPDATE.md)**

## What is in source

The OGM maintainer supplied the version list. I read each linked record independently and compared the bytes of **all 51 listed files** with the file digests at the pinned OGM revision. The 51 comparisons agreed. None of these reads ran a package, installed it or exercised a switch.

| OGM copy | Aiur revision | File comparisons | Use described by OGM |
|---|---|---:|---|
| [group-build-order](https://github.com/aiur-team/open-game-maker/blob/66ec606ae802601ffb2df816f8b29dfd3da74f6d/apps/web/vendor/aiur-group-build-order/VENDORED.md) | [f119b2b6](https://github.com/aiur-team/aiur/tree/f119b2b68ecfdb97699afb5f1b73e8dc41b9641a) | 20 of 20 | Read-only, off by default |
| [attention-inbox](https://github.com/aiur-team/open-game-maker/blob/66ec606ae802601ffb2df816f8b29dfd3da74f6d/apps/web/vendor/aiur-attention-inbox/VENDORED.md) | [6673c8ee](https://github.com/aiur-team/aiur/tree/6673c8ee5068a019071df5ac8a792f73b168c9e1) | 9 of 9 | Read-only, off by default |
| [ticket-details](https://github.com/aiur-team/open-game-maker/blob/66ec606ae802601ffb2df816f8b29dfd3da74f6d/apps/web/vendor/aiur-ticket-details/VENDORED.md) | [ee3a47d8](https://github.com/aiur-team/aiur/tree/ee3a47d8d439e8b82e0e90edf229497fe1b5709b) | 9 of 9 | Read-only, off by default |
| [build-activity-board](https://github.com/aiur-team/open-game-maker/blob/66ec606ae802601ffb2df816f8b29dfd3da74f6d/apps/web/vendor/aiur-build-activity-board/VENDORED.md) | [79524039](https://github.com/aiur-team/aiur/tree/7952403959df7a5ec0caf765104d9d88fb206599) | 13 of 13 | Read-only, off by default |
| [conversation](https://github.com/aiur-team/open-game-maker/blob/66ec606ae802601ffb2df816f8b29dfd3da74f6d/apps/web/vendor/aiur-conversation/VENDORED.md) | `504e6659` | No digest list | Older message box |
| [build-order](https://github.com/aiur-team/open-game-maker/blob/66ec606ae802601ffb2df816f8b29dfd3da74f6d/apps/web/vendor/aiur-build-order/README.md) | `eff1a4a9` | Reformatted | Older Build order view |

Each of the four V1 records also states an archive digest. The file comparison used the committed copies and their SHA-256 entries. It does not establish that an archive was rebuilt, that a deployment used those files or that no extra files exist. No automatic comparable check was reported by OGM.

## What a player can see

The [release check](https://github.com/aiur-team/open-game-maker/blob/66ec606ae802601ffb2df816f8b29dfd3da74f6d/apps/web/tools/check-app.mjs#L20-L30) reads the app commit from `ogm-build.json`. It cannot establish the package digest or build-time switches. The existing dispatcher and writer stay in place. A picture of a native view with the same name cannot establish that the V1 comparison is active.

**Worked example** · OGM serves yesterday’s app commit again. Its release check passes. The operator has no record of the switch values for either build. Credit the earlier app revision. Keep the package restore, V1 usage and player behavior unknown.

## What to preserve before a future exercise

1. Identify the approved disposable target, app revision, original imports, switches, package digests, ordinary writer and a behavior to check before any change. Preserve both the original and intended versions.
2. Bind each new rating to its round and displayed option version only if the owner approves that change. Keep ambiguous earlier records unknown. Observe a Request and the resulting game change independently.
3. For any approved restoration, verify the same destination, recorded identities, switch values and served behavior. A native OGM restore remains a consumer result. The separate Aiur checks are [#9278](../../research/2027-01-01-v1-work/9278.md) and [#9343](../../research/2027-01-01-v1-work/9343.md).

The report adds evidence to [#10291](https://github.com/aiur-team/aiur/issues/10291). It changes no pin, configuration, writer or authority.

## One real plan through the installed reader

[Record on Aiur #10291](https://github.com/aiur-team/aiur/issues/10291#issuecomment-8293446808) · [OGM editor plan](https://github.com/aiur-team/open-game-maker/issues/4475) · [First comparison](https://github.com/aiur-team/aiur/issues/10291#issuecomment-8278240324) · [Criteria check](https://github.com/aiur-team/aiur/issues/10291#issuecomment-8279286256)

**January 1, 23:17 UTC.** At this check we had no example of a worker changing their next action because of the installed Build Order reader. The earlier Intake decision below concerns a different path. I took one of their real comparisons and repeated it independently with a current plan. This tells us how a caller can change the result simply by supplying a different set of facts.

I built Build Order from [trusted Aiur V1](https://github.com/aiur-team/aiur/tree/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/group-build-order). Only documentation and tests under that component had changed since OGM's pin. I installed the archive offline into a new local consumer. The 23,285 bytes and SHA-512 matched [OGM's record](https://github.com/aiur-team/open-game-maker/blob/66ec606ae802601ffb2df816f8b29dfd3da74f6d/apps/web/vendor/aiur-group-build-order/VENDORED.md). So did the hashes of all 20 installed files. The first offline install failed. Repeating with a dedicated temporary cache worked. I did not run or change the OGM app.

### What changed since the first count

The earlier 20 versus 14 was a single reading. Five of the six affected steps have since closed. At this reading 28 of 61 steps were open. I read all 127 GitHub dependency links, including 20 to issues outside the 61 rows, and reread the plan. All 61 issue timestamps matched. I preserved the returned order and kept the 20 external references outside the package's readable rows. Fifteen open steps had no open dependency in the GitHub lists.

There was no GitHub dependency link to [the drawing ticket #4449](https://github.com/aiur-team/open-game-maker/issues/4449). Twelve descriptions placed the board in their dependency clause. Nine of those were closed. Two open tickets had no other open dependency. A third depended on one of the first two.

| Open example | Native links | Additional wording in the ticket |
|---|---|---|
| [#4461 · Chat](https://github.com/aiur-team/open-game-maker/issues/4461) | #4429 and #4480 closed | Chat board from #4449 |
| [#4466 · Map](https://github.com/aiur-team/open-game-maker/issues/4466) | #4425 and #4458 closed | Map checks from #4449 |
| [#4467 · Chat](https://github.com/aiur-team/open-game-maker/issues/4467) | #4461 still open | Chat board from #4449 |

I repeated the comparison with those 12 explicitly named board links. I left [#4479](https://github.com/aiur-team/open-game-maker/issues/4479) alone because it lists #4449 as related work.

| Open rows with no hold from the reader | Native links | Also include the named boards |
|---|---:|---:|
| Supply no independent landing evidence | 8 | 8 |
| Repeat the first study’s proxy, a merged PR that closed the issue | 15 | 13 |

In the first row the three board links create three extra reasons. Other reasons already hold those same tickets. In the second row #4461 and #4466 change. #4467 still depends on #4461. All four readings preserved 61 rows. **No reading selects or authorizes a worker.**

### Why proof still matters

For the second comparison only, I used the latest close or reopen event for each of the 33 closed items. A completed issue whose latest event names a PR merged to main matched the proxy in 29 cases. The other four were #4442, #4449, #4454 and #4460. On the first attempt I also required the issue and closing event timestamps to be identical. That missed ten explicit links because GitHub recorded the event one second later. Use the event's relationship for this comparison. A time coincidence cannot establish it.

The two PRs linked from #4449 merged, then somebody closed the ticket separately. OGM found drawings and approvals but no complete record connecting each criterion to a check. The [actual Aiur rule](https://github.com/aiur-team/aiur/blob/383e2f9fda8e382c58abc36acb3d7fb35ffadf5b/components/group-build-order/examples/COMPARE.md#which-landing-counts-after-a-reopening) needs evidence for the current ticket generation. This study supplied no actual Aiur close receipt and created none.

**Recommendation for the next approved OGM use.** Ask the project to identify which of its named board prerequisites are binding. Let OGM supply those relationships in the normal input. Let Aiur explain any hold, including which evidence is missing. Record the intended next action, the comparison, what the worker chose and the observed result. Elapsed time, repeat work and interventions remain unknown here. Keep the current dispatcher and writer.

## One decision, two workers

**January 2 correction to [the broader claim](https://github.com/aiur-team/aiur/issues/10291#issuecomment-8293446808).** [Aiur helped the OGM lead make one real development decision](https://github.com/aiur-team/aiur/issues/10291#issuecomment-8294701077). The [December 30 comparison](https://github.com/aiur-team/aiur/issues/10231#issuecomment-8204173317) covered eight tickets. Two used an adapter, six used the read-only Intake preview. The project supplied the likely files. The lead reports consulting the preview before asking two workers to leave a shared page and its test for a single later edit.

| Public instruction on December 30 | Returned work | What reached main |
|---|---|---|
| [Leave the page and test for one edit](https://github.com/aiur-team/open-game-maker/pull/4783#issuecomment-8204140863) | [First worker returned proposed text](https://github.com/aiur-team/open-game-maker/pull/4783#issuecomment-8206827649) | [#4783, 56 file entries](https://github.com/aiur-team/open-game-maker/pull/4783/files) |
| [Same direction on the other task](https://github.com/aiur-team/open-game-maker/issues/4695#issuecomment-8204141526) | [Second worker returned proposed text](https://github.com/aiur-team/open-game-maker/pull/4802#issuecomment-8207836062) | [#4802, 19 file entries](https://github.com/aiur-team/open-game-maker/pull/4802/files) |

I checked every file entry including earlier names. Neither PR touched `apps/web/public/agent.md` or `agent-page.test.ts`. Both instructions also cited a previous word-limit failure. The public record verifies the instruction and the outcome. The lead’s report connects that decision to Intake. We cannot tell whether the same decision would have happened without Intake, how many runs were avoided or whether delivery sped up. [The deferred edit](https://github.com/aiur-team/open-game-maker/issues/4699) was still open at this check.

**What to try next.** On the next approved change record the choice before the preview, the exact advice, the choice after, and the final result. One identifier should connect those four observations even if another lead takes over. Count the time spent relaying the advice and the wait for both replies. Preserve the distinction between a project lead coordinating with Aiur, a worker chosen by Aiur and a change verified in the game.
