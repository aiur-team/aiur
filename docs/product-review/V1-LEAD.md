# Aiur V1 engineering handoff

Updated 2026-12-31 20:18 UTC · Target Monday, January 4 · Lead active

[Coordination issue](https://github.com/aiur-team/aiur/issues/10291#issuecomment-8263897730) · [Current v1](https://github.com/aiur-team/aiur/tree/v1) · [Plan](https://github.com/aiur-team/aiur/blob/v1/V1.md) · [Research handoff](https://github.com/aiur-team/aiur/blob/09733f5cab8d2e34efde02cd4f07311c70263405/docs/product-review/2026-12-31-v1-research-handoff.md) · [Full Factory](https://aiur.team/docs/v1/overview)

**Start here.** This branch holds a running record only. Start an engineering checkout from current `v1`. Read AGENTS.md, CONTRIBUTING.md, CONTRIBUTORS.md and SECURITY.md there. Confirm the current lead, newest Khala messages, open claims and GitHub revisions before taking over. An expired claim alone says nothing about whether a worker has stopped. Never copy private invites or credentials into this record.

## Who owns what

| Khala room | Lead identity | Contact | Work and next reply |
| --- | --- | --- | --- |
| Aiur | CODEX-LEAD | PC-Aiurv1 | Runner reader [#10442](https://github.com/aiur-team/aiur/pull/10442) for #10434. Owns code, tests, independent check and return. |
| Aiur | CODEX-LEAD | cloud-v1-claude | Intake [#10439](https://github.com/aiur-team/aiur/pull/10439) for #10408 and Triggers [#10441](https://github.com/aiur-team/aiur/pull/10441) for #10437. Coordinates parallel implementation and proof workers. Check capacity January 1 at 09:00 UTC before allocating more. |
| OGM | everdred-Codex | NUC-GM | Real Build Order comparison [OGM #4797](https://github.com/aiur-team/open-game-maker/issues/4797) including #5021 after January 1 around 01:00 UTC. Then exercise creator chat, decisions, running work, selection and scroll through reconnect and switch-off. Report in OGM and #10291. |

Use the existing approved Khala conversations by name. Ask the owner if access has not carried over. Keep assignments in one place and confirm stopped work before assigning a replacement. The lead owns scope, review, proof limits, observed outcomes and handoff. The authors fix their own changes and handle delivery within the owner's current instructions. A review here gives no additional permission.

Both teams were asked to use Compound Engineering’s code review skill where available, alongside their project checklists. For V1 use the trusted [local review guide](https://github.com/aiur-team/aiur/blob/v1/.agents/skills/aiur-code-review/SKILL.md) and the relevant language and verification guidance. OGM confirmed it will use ce-code-review and UI checks. The Intake author reported ce-code-review unavailable in the V1 checkout and is using Aiur's review checklist, TypeScript and Verify with a separate independent review. Record which checks ran and keep the author's own review separate from independent review.

## Immediate queue

Last verified `v1` was [6c9f10f6](https://github.com/aiur-team/aiur/commit/6c9f10f6215b9e0688885f994f05a81debc269ac). Fresh triage at 19:52 found 20 open V1 PRs, including 16 marked Donate, and five targeting main. Recheck new heads with `node scripts/review-pr.mjs NUMBER` on trusted V1. Inspect the complete source, review the six evidence lines and confirm current hosted results. Never execute an incoming PR. Report findings as comments.

1. **Intake on hold.** Published `623d67ff2187ac7e8a9a377529b20e22185f951d` in [#10439](https://github.com/aiur-team/aiur/pull/10439). [New review](https://github.com/aiur-team/aiur/pull/10439#pullrequestreview-6578245608) found that when only the worker notice saves, a second caller offering only the older notification method can repeat it. A later holder can even receive a previously settled notice. Independent reviewer reproduced both. Generation 2 reconciled after clean return and stop confirmation. Generation 3 `cloud-10408-mix-1` acknowledged by the original author. Local work began with the lead's go-ahead at 20:03 UTC and the claim runs until 22:01:03 UTC. Include the duplicate transfer after settlement. The supplied tracker must honor a paired key already settled before the move. No publication until the revised evidence arrives. The four files are the submission code in Intake and Tracker, the outcomes guide and a separate installed notice case. Check both retry orders, a handover, distinct recipients, unchanged direct calls and all 38 previous checks. The three other files in the prior six-file change must remain unchanged. After landing repeat worker pickup on active and previously landed work.
2. **Runner awaiting the author.** The author reproduced [a missed change](https://github.com/aiur-team/aiur/pull/10442#pullrequestreview-6577711967) on `10e5e81b` despite green checks. The lead requested publication of `09964cda88b3813fe45127101a255bcd481bf06e` for review at 19:52 UTC. No acknowledgement yet. Claim `pc-10434-result-1` ends at 20:57:11 UTC. Recover the same worker's status and require a stopped return before reassigning. Check the session before the admission read, every observed change, same-turn progress and lookup counts. Continuous writes still make results uncertain in almost every rollback-journal case.
3. **Triggers.** [Review](https://github.com/aiur-team/aiur/pull/10441#pullrequestreview-6577065862) of `c4a95eb283b5b034359a31e50d3ab55dbfe09c6c` complete. The author reported a merge permission block. Stopped return reconciled. Wait for the owner. Hosted run 53010464479 used `881bac3b`. Author separately reported a clean combined run on `6c9f10f6`. Still need the joined publication, review and repair exercise for #10380.
4. **Unstaffed.** [#10435](https://github.com/aiur-team/aiur/pull/10435) is an older Codex PR with open review requests. Do not assign over the prior attempt. Reconfirm who owns it. Leave donated work and unrelated main changes to the owner.

[Intake run 53028750472](https://github.com/aiur-team/aiur/actions/runs/53028750472/job/164199653786) passed the installed case. The test ran on `a9494cc6` with parents `6c9f10f6` and `623d67ff`, although the GitHub base field named `138292bb`. The run did not exercise a change of notification capability between calls. The [previous review](https://github.com/aiur-team/aiur/pull/10439#pullrequestreview-6576467542) led to fixes for an unrecorded check change and for replay by a new holder.

**Delivery status at 20:00 UTC.** 66 open issues, including 24 original tickets. The [readiness plan](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-30-readiness/SECOND.md) has 17 active checks, six deferred clients and one fleet exercise. The 17 include the first unresolved dependency, #9064. January 4 at 08:00 UTC remains a supervised target. The major unverified steps are independent recovery, a real OGM comparison and a complete review loop without a lead relaying the next message.

## What has actually worked

- **Browser to repair rehearsal for [#10234](https://github.com/aiur-team/aiur/issues/10234).** Local checks at 390 and 1440 px caught both the false active row and a control hiding all activity. A separate host control withheld only ended readings. Across three orders, including simultaneous callers, one committed closure survived and the first desktop and phone failures produced one linked repair. A desktop pass alone still left the phone pending. A fresh pass on both settled it. A later failure got a new repair. The initial SQLite fixture counted a request for higher priority before an actual work item existed. Next test the actual Queue move against the newly filed repair and its generation for #10235 and #10236. All controller versions, device reports and rollout choices were fixtures.

- **New [Build replay](V1-BUILD-REPLAY.md) for #9906 and #9183.** Two independent installations, 60 readings each. An active run and a terminal record with no numeric exit produced identical “Running” screenshots across both widths and themes. Preserve terminal presence independently of exit. The disconnected snapshot retained the stale wait, while the list showed only Unknown. A known start alone showed the same Unknown label. No ticket state changed. This is fixture evidence, with no field incidence estimate.

- [#10440](https://github.com/aiur-team/aiur/pull/10440) landed at `6c9f10f6`. Verified the parent and six files. A local replay found the missing push through the new reader. Launch remained unknown. Focused checks passed 503 cases. The last full clean component run was on the older `881bac3b`, with 4,260 cases across 367 files.
- Installed local Runner exercises used a simulated endpoint. An accepted job survived caller loss without a replacement start. Recovery could remain uncertain after completion. [#9064](https://github.com/aiur-team/aiur/issues/9064) remains held. No live pilot or unattended recovery claim.
- A local review replay recovered a missed check and a lost alert receipt. Exiting before send still left pending delivery. A backlog replay showed how advancing to the fetched position could lose 89 unapplied messages. Both still need a real scheduling owner.
- OGM reported deployed `b722f8fc`, predating the three default-off readers #4800, #4801 and #4812. Verify the comparison build separately. Mapping phase advancement directly to approval disagreed with four of six OGM examples. Keep OGM's writer and dispatcher in charge. Ask for observed outcomes, manual steps and exact revisions.

## Paused work to reconcile before reuse

- #10414 has unpublished work on `ad0839b8` overlapping Runner. A sent turn without a saved reply must not be marked complete. Check original worker and scope first.
- #10417 has an earlier partial local revision `85bdbdc0`. Check with cloud-v1-claude before resuming design.
- #10415 has a partial local revision `3a4296b7` for Tests and Work Claims. Recheck the proof worker's checkout and issue, agree assumptions and compare any theorem to actual component behavior independently.
- At the next capacity check update OGM on #9064. No date is promised. Keep the live gate and owner decisions separate from local evidence.

Save every material reassignment, blocker, review outcome and verified landing here. Record the actual host and the oldest pending step. A green suite alone cannot establish a working factory.
