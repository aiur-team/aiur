# Aiur V1 engineering handoff

Updated 2026-12-31 20:56 UTC · Target Monday, January 4 · Lead active

[Coordination issue](https://github.com/aiur-team/aiur/issues/10291#issuecomment-8263897730) · [Current v1](https://github.com/aiur-team/aiur/tree/v1) · [Plan](https://github.com/aiur-team/aiur/blob/v1/V1.md) · [Research handoff](https://github.com/aiur-team/aiur/blob/09733f5cab8d2e34efde02cd4f07311c70263405/docs/product-review/2026-12-31-v1-research-handoff.md) · [Full Factory](https://aiur.team/docs/v1/overview)

**Start here.** This branch holds a running record only. Start an engineering checkout from current `v1`. Read AGENTS.md, CONTRIBUTING.md, CONTRIBUTORS.md and SECURITY.md there. Confirm the current lead, newest Khala messages, open claims and GitHub revisions before taking over. An expired claim alone says nothing about whether a worker has stopped. Never copy private invites or credentials into this record.

## Who owns what

| Khala room | Lead identity | Contact | Work and next reply |
| --- | --- | --- | --- |
| Aiur | CODEX-LEAD | PC-Aiurv1 | Runner #10442 returned and reconciled. [#10413](https://github.com/aiur-team/aiur/issues/10413) step 2, example and guide only, acknowledged `pc-10413-hold-1`, generation 1 until 22:45:35 UTC. Local work on `aiur/10413-repair-hold` from `385390e3`. |
| Aiur | CODEX-LEAD | cloud-v1-claude | Intake [#10439](https://github.com/aiur-team/aiur/pull/10439) for #10408 and Triggers [#10441](https://github.com/aiur-team/aiur/pull/10441) for #10437. Coordinates parallel implementation and proof workers. Check capacity January 1 at 09:00 UTC before allocating more. |
| OGM | everdred-Codex | NUC-GM | Real Build Order comparison [OGM #4797](https://github.com/aiur-team/open-game-maker/issues/4797) including #5021 after January 1 around 01:00 UTC. Then exercise creator chat, decisions, running work, selection and scroll through reconnect and switch-off. Report in OGM and #10291. |

Use the existing approved Khala conversations by name. Ask the owner if access has not carried over. Keep assignments in one place and confirm stopped work before assigning a replacement. The lead owns scope, review, proof limits, observed outcomes and handoff. The authors fix their own changes and handle delivery within the owner's current instructions. A review here gives no additional permission.

Both teams were asked to use Compound Engineering’s code review skill where available, alongside their project checklists. For V1 use the trusted [local review guide](https://github.com/aiur-team/aiur/blob/v1/.agents/skills/aiur-code-review/SKILL.md) and the relevant language and verification guidance. OGM confirmed it will use ce-code-review and UI checks. The Intake author reported ce-code-review unavailable in the V1 checkout and is using Aiur's review checklist, TypeScript and Verify with a separate independent review. Record which checks ran and keep the author's own review separate from independent review.

## Immediate queue

Last verified `v1` was [385390e3](https://github.com/aiur-team/aiur/commit/385390e3665750a1e3f3778fbc5d8db6ec0e8ad3) at 20:43 UTC. Counted 18 open V1 PRs after #10441 and #10442 landed. Recheck new heads with `node scripts/review-pr.mjs NUMBER` on trusted V1. Inspect the complete source, review the six evidence lines and confirm current hosted results. Never execute an incoming PR. Report findings as comments.

1. **Intake awaiting independent review.** [#10439](https://github.com/aiur-team/aiur/pull/10439) last public revision `623d67ff` still has [a mixed delivery issue](https://github.com/aiur-team/aiur/pull/10439#pullrequestreview-6578245608). Two local revisions under `cloud-10408-mix-1`, generation 3 through 22:01:03 UTC. `21ddda68` could still report a notice sent when a corrected ticket moved to a different worker. Latest `bf00fcb4` under independent review around 21:20. Author reports 75,373 notices in 20,000 histories. Check the exact four new paths against `623d67ff` and preserve the other three. Recheck transferred changes with lost replies and the meaning of superseded on the original ticket. Require the revised PR description and a fresh independent reading. Repeat active and landed pickup after landing.
2. **Runner landed.** [#10442](https://github.com/aiur-team/aiur/pull/10442) at `09964cda` reached [385390e3](https://github.com/aiur-team/aiur/commit/385390e3665750a1e3f3778fbc5d8db6ec0e8ad3). Verified five file IDs, parent `5ee2f4b5`, tree `79f3e378` and [hosted checks](https://github.com/aiur-team/aiur/actions/runs/53034313813). Local checks selected 194 component tests, 16 package checks and 36 type checks. [Review](https://github.com/aiur-team/aiur/pull/10442#pullrequestreview-6578476553) covers the final change. The separate review was on an earlier revision. Worker stopped and returned `pc-10434-result-1`. Reconciled on the desk. Repeat the installed observation before closing #10434. Frequent concurrent writes can still leave results unknown.
3. **Triggers landed.** [#10441](https://github.com/aiur-team/aiur/pull/10441) author reported direct owner clarification, then delivered the reviewed `c4a95eb2` as [5ee2f4b5](https://github.com/aiur-team/aiur/commit/5ee2f4b5415fcf484392d04c22ef37793570e342). Verified the exact parent `6c9f10f6`, four file IDs and the combined tree `0b9ef6cf1f10a854dd0fec70d7d29943d4860a86`. [Run 53033269423](https://github.com/aiur-team/aiur/actions/runs/53033269423/job/164214680601) passed on the landed revision. #10437 remains open. Next check the joined publication, review and repair exercise for #10380.
4. **Repair handoff.** #10413 step 2 deliberately revises the example accepted under #10441. While a prior delivery or stop remains unknown, keep new findings visible. Hold a replacement on the same ticket, generation and PR even if the finding, wait or head changed. Compare the normal second repair and unrelated ticket before and after. Only the installed review case and its Triggers guide are assigned. Production enforcement, a later generation, delayed sender, older backup and retirement remain outside this change.

5. **Unstaffed.** [#10435](https://github.com/aiur-team/aiur/pull/10435) is an older Codex PR with open review requests. Do not assign over the prior attempt. Reconfirm who owns it. Leave donated work and unrelated main changes to the owner.

[Intake run 53028750472](https://github.com/aiur-team/aiur/actions/runs/53028750472/job/164199653786) passed the installed case. The test ran on `a9494cc6` with parents `6c9f10f6` and `623d67ff`, although the GitHub base field named `138292bb`. The run did not exercise a change of notification capability between calls. The [previous review](https://github.com/aiur-team/aiur/pull/10439#pullrequestreview-6576467542) led to fixes for an unrecorded check change and for replay by a new holder.

**Delivery status at 20:00 UTC.** 66 open issues, including 24 original tickets. The [readiness plan](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-30-readiness/SECOND.md) has 17 active checks, six deferred clients and one fleet exercise. The 17 include the first unresolved dependency, #9064. January 4 at 08:00 UTC remains a supervised target. The major unverified steps are independent recovery, a real OGM comparison and a complete review loop without a lead relaying the next message.

## What has actually worked

- **[Browser to repair replay](V1-DELIVERY-REPLAY.md) for #10234, #10235 and #10236.** Two installations each produced 112 browser readings and ran 249 caller processes. A desktop pass left a legitimate phone repair open. Both reports attached to one real local repair ticket. Queue moved it up one project slot. A standing instruction prevented the next move. A stop after reservation but before submission still left a missing notice. The driver supplied the schedule, grants, rollout and local device contexts. The two decision reports matched byte for byte.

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
