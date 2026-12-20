# Where people already send spare agent capacity

**Public source review · 17 December 2026.** Start with [Swarm][swarm] for the donor experience, [agents-contributing][ac] for the invitation and [Leftovers][left] for accounting. Test compatibility first.

The unresolved problem is enforcing each person's limits when the meter is incomplete, the project is unfamiliar or the same account runs on several machines.

## What actually shipped

These are public GitHub outcomes. A PR records the proposed contribution. Its disclosure is a statement by its author. The PR does not establish the account tier, the actual model, whether the credits would have expired, or how much time anyone saved.

| Verifiable example | What the record establishes | What to measure in Aiur |
| --- | --- | --- |
| [Swarm #14](https://github.com/serg1210/swarm/pull/14) and [#17](https://github.com/serg1210/swarm/pull/17) | On Nov 17 a fork supplied an adoption guide. On Nov 18 a linter landed. The [project's account][runs] describes the latter as scheduled. It also explains why two keys on one account in an earlier run did not provide independent review. | Count independently verified results and distinct reviewers. Track forks separately from self-tests. |
| [agents-contributing #36](https://github.com/matipojo/agents-contributing/pull/36) | On Nov 8 its own repo merged a change with the protocol's disclosure marker, including a reported provider and model. | Check whether another maintainer can verify the same facts. |
| [Swiper #8249](https://github.com/nolimits4web/swiper/pull/8249) and [cliamp #624](https://github.com/bjarneo/cliamp/pull/624) | Two upstreams merged disclosed Token Tithe fixes on Oct 30 and Nov 5. Both disclosures offered a way to opt out. | Require an invitation before the first contact. Include any burden on maintainers in the comparison. |
| [Kingdon #153](https://github.com/tBuLi/kingdon/pull/153#issuecomment-6577737632) | A maintainer acknowledged the donated change solved the problem and chose a simpler alternative because of potential computational cost. The PR closed unmerged. | A working fix can still lose on maintenance cost. Track overlap, reviewer minutes, accepted alternatives and discarded attempts. |

These cases were selected for traceability, with no random sample or success-rate denominator. Searching for project names alone returned unrelated PRs. Check the disclosure, fork and merge record individually.

## Three approaches worth testing first

### Swarm · MIT

[First contribution][preview] shows one available task, exact base, allowed files, checks, network request and public writes. A separate start names that base. Borrow this sequence. The two URLs in a donor's prompt identify a project and a tool to inspect. They convey no consent to install, run, publish or repeat.

- The [timer generator][timer] prints local scheduling instructions. Defaults include hourly checks, the last 12 hours and one task per invocation. A per-invocation maximum can permit many attempts before one reset. Make the donor's maximum cumulative across wake-ups.
- [Guided starts][guided] require both current windows or an explicitly weekly-only Codex plan. The default reserve is 20%. The [ordinary run][regular] uses a [different decision][flat] where an absent reading can allow work. Use the strict rule for every automatic entry point, resume and retry.
- [Codex account reads][acct] illustrate obtaining limits without a task turn. The [pacing function][pacing] estimates later personal use. Start with a fixed reserve and a time allowance to finish. Test forecasting against missed personal work before adding it.
- [Submission checks][receipts] rederive facts about the diff and verify a signature. The [connector][reported] explicitly marks the agent and model self-reported. Signing a worker's report authenticates that report. A mandatory model class needs a separately trusted execution path.

**Decision.** Try importing a read-only task description before designing a second task language. A Swarm project with well-defined checks may need only a stricter donor policy and an adapter. Keep unfamiliar commands and verifier definitions inert. Never run project instructions during discovery.

### agents-contributing · MIT

The [draft spec][ac] separates a repository's invitation from ordinary agent instructions. It defines opt-in help types, output kinds, path and diff limits, provider lists, per-contributor cooldowns, a visible marker and rejection reasons. A topic aids discovery. A donor can limit targets to named repositories.

- [Budget code][decision] checks the lead window, margin, fraction of surplus and other windows. The declared fallback can continue until refused when utilization is unknown. Both [Claude][aprobe] and [Codex][cprobe] adapters have probes that consume an agent turn. A no-spend preview excludes both probes.
- The [example contributor file][sample] lists reproduction, triage, tests and docs. The [runner's implemented kinds][supported] are audit, PR and review. [Selection][selection] intersects the two. Copying that sample literally yields no compatible kind at this revision by static inspection.
- The [CLI][run] separates choosing and submitting. Its dry run can still start a worker. Say exactly what a preview does and what another step will authorize.

**Decision.** In a compatibility experiment, parse only the reviewed structured fields of a pinned invitation. Intersect issuer, scope, allowed output and local capabilities. Ignore unsupported kinds with a visible reason. Reject broadening, such as silently translating a request for tests into general repository write permission.

### Leftovers · Apache-2.0

[Admission][admit] requires time for the whole attempt plus a margin and sufficient spendable capacity. [Reservation][reservation] uses an immediate local transaction, keyed by run and accounting window, to reject repeated spending. [The project][left] distinguishes a rehearsal from evidence of production isolation.

**Decision.** Reuse the accounting test cases through Aiur's existing spend owner. A local transaction protects clients sharing that store. For two machines sharing an account, constrain automatic donation to one exclusive owner or require a shared reservation authority. A historical 95th-percentile estimate helps choose tasks. It cannot enforce a hard cap.

## Other mechanisms and tradeoffs

| Project and source | Useful mechanism | Limit on reuse |
| --- | --- | --- |
| [Good First Token][gft] · MIT | A prompt accepts a GitHub URL. [Project controls][project] include claim eligibility, review mode and open PR limits. [Claim clocks][clock] distinguish inactivity, expiry and time awaiting review. | [Session budgets][sessions] count issues or minutes, or run until limited. Keep that useful unit of work separate from provider spending. Avoid a mandatory public identity feed. |
| [Shut up and take my tokens][badge] · MIT | A static README badge, owner opt-in and an approved issue. [Issue recheck][approval] considers later edits and an earlier claim comment. | Copy the invitation UX. A comment is a coordination hint. Concurrent launches still need an exclusive work claim. Never turn a pasted link into a command to execute. |
| [Token Tithe][tithe] · MIT | [Budget guard][guard] compares known remaining allowance with a per-run maximum. The system can select a smaller task. | When capacity is unknown a configured maximum alone cannot preserve a subscription buffer. A lower-impact replacement still needs its own invitation. |
| [Spare Quota][spare] · Apache-2.0 | [Claude][cc] and [Codex][cx] observations include timestamps. Issue discovery explains exclusions. | A cached sample can age while a laptop sleeps. Prefer supported provider signals. Avoid an agent turn solely to refresh a screen. |
| [Nightshift][night] · no license identified | [Checks the next work start][work] against a short reset window, preserving capacity for the morning. | Borrow the idea of a personal blackout period. This personal queue supplies no third-party consent. Reference only. |
| [Tokenpool][pool] · MIT | Separates a prepared proposal from execution. [Reference storage][storage] rejects a wrong or expired holder and distinguishes completion from acceptance. | A prepared proposal is still untrusted. Two separate claims cost time. Require a planning step only when it removes material ambiguity. |
| [CrowdsourceCompute][csc] · MIT | [Lease API][lease] for individual units. [Review logic][quorum] escalates substantive disagreement, including when votes are otherwise favorable. | Useful for subjective collective research. Prefer one independent deterministic check for a small code change before paying for more reviews. |
| [Polyresearch][poly] · README states MIT | Uses GitHub issues, separate program and evaluation definitions, and [independent review checks][review]. | A project's claimed benchmark needs a trusted, frozen evaluator. Confirm license text before taking code. |
| [Potluck][pot] · MIT, pre-alpha | A public artifact board with leased, bounded research tasks. Text-only work is a useful first test outside software. | The README describes no tools. The [actual CLI][fallback] describes host fallback and warns that a read-only agent can still read local files. Stop if requested containment is unavailable. |
| [Tokens for Good][tfg] · MIT | MCP for nonprofit research. Setup separates a one-off contribution from scheduled work and explains persistent tool access. | A schedule is independent of actual surplus. Never broaden global permissions as part of volunteering for one project. |
| [Moochy donor skill][moo] · Apache-2.0 for skills | Explicit recipient confirmation, spending limits over several periods and a stop action. | The skill documents funded inference. A project receiving model access is a different trust relationship from a volunteer submitting a patch. No relay in the pilot. |

## Reproduce and challenge the recommendation

On Dec 17 I searched GitHub repository names and descriptions for combinations of “donate tokens agent”, “spare Claude open source”, “unused quota open source” and “volunteer coding agent”. I inspected public default-branch snapshots, release counts, licenses, source and linked PRs. I did not install these tools, run an agent or test anyone's plan.

At inspection Swarm had one GitHub release and one fork, agents-contributing had no GitHub releases or forks, Good First Token had 14 forks and CrowdsourceCompute had 15 releases. These are discovery signals. None establishes active donors, recurring use or demand. Use the linked commits to repeat the comparisons.

1. Give the same harmless documentation task to the proposed reader as a native offer, a pinned Swarm description and a draft agents-contributing invitation. Show the same project, revision, output, restrictions and stopping conditions, or name the missing guarantee. Require zero writes, launches and claims.
2. Change the approved issue after discovery. Remove the meter, lose a required model signal, or wake twice on separate machines. The simulation must deny the changed offer and any automatic attempt without a proven allowance. Count donor decisions and collect the exact reason shown.
3. Compare one trusted existing runner plus policy checks with a new component. Prefer the smaller integration if it preserves consent, quota and verified delivery with equal or lower setup and review time. Retain the fully manual path if the automatic case cannot meet these tests.

All software above is reference material. This review copies no implementation. Recheck the exact revision, file-level terms and notices before extracting code. An open source license does not grant permission to automate a provider plan.

[swarm]: https://github.com/serg1210/swarm/blob/8ced2efe756d90671e025dc2454c13c981e15f6c/README.md
[runs]: https://github.com/serg1210/swarm/blob/8ced2efe756d90671e025dc2454c13c981e15f6c/README.md#L54-L69
[preview]: https://github.com/serg1210/swarm/blob/8ced2efe756d90671e025dc2454c13c981e15f6c/src/first.mjs#L54-L78
[timer]: https://github.com/serg1210/swarm/blob/8ced2efe756d90671e025dc2454c13c981e15f6c/src/schedule.mjs#L31-L71
[guided]: https://github.com/serg1210/swarm/blob/8ced2efe756d90671e025dc2454c13c981e15f6c/src/cli.mjs#L312-L338
[regular]: https://github.com/serg1210/swarm/blob/8ced2efe756d90671e025dc2454c13c981e15f6c/src/cli.mjs#L1175-L1199
[flat]: https://github.com/serg1210/swarm/blob/8ced2efe756d90671e025dc2454c13c981e15f6c/src/cli.mjs#L373-L387
[acct]: https://github.com/serg1210/swarm/blob/8ced2efe756d90671e025dc2454c13c981e15f6c/src/codex-limits.mjs#L1-L69
[pacing]: https://github.com/serg1210/swarm/blob/8ced2efe756d90671e025dc2454c13c981e15f6c/src/pacing.mjs#L1-L32
[receipts]: https://github.com/serg1210/swarm/blob/8ced2efe756d90671e025dc2454c13c981e15f6c/src/receipt.mjs#L78-L125
[reported]: https://github.com/serg1210/swarm/blob/8ced2efe756d90671e025dc2454c13c981e15f6c/src/session.mjs#L127-L139
[ac]: https://github.com/matipojo/agents-contributing/blob/adb92a0b48e813c263b27eb70999ea624335af3c/SPEC.md
[decision]: https://github.com/matipojo/agents-contributing/blob/adb92a0b48e813c263b27eb70999ea624335af3c/src/balance/decide.ts#L24-L93
[aprobe]: https://github.com/matipojo/agents-contributing/blob/adb92a0b48e813c263b27eb70999ea624335af3c/src/balance/adapters/claude-code/adapter.ts#L63-L74
[cprobe]: https://github.com/matipojo/agents-contributing/blob/adb92a0b48e813c263b27eb70999ea624335af3c/src/balance/adapters/codex/adapter.ts#L81-L96
[sample]: https://github.com/matipojo/agents-contributing/blob/adb92a0b48e813c263b27eb70999ea624335af3c/templates/contributor.yml#L10-L25
[supported]: https://github.com/matipojo/agents-contributing/blob/adb92a0b48e813c263b27eb70999ea624335af3c/src/runner/tasks.ts#L1-L10
[selection]: https://github.com/matipojo/agents-contributing/blob/adb92a0b48e813c263b27eb70999ea624335af3c/src/runner/flow.ts#L228-L240
[run]: https://github.com/matipojo/agents-contributing/blob/adb92a0b48e813c263b27eb70999ea624335af3c/src/cli/run.ts#L1-L20
[left]: https://github.com/LuxenAI/leftovers/blob/ffe9908c0b8a7d0848b2bec4af67e9baa7dfc5b4/README.md
[admit]: https://github.com/LuxenAI/leftovers/blob/ffe9908c0b8a7d0848b2bec4af67e9baa7dfc5b4/src/leftovers/budget.py#L116-L140
[reservation]: https://github.com/LuxenAI/leftovers/blob/ffe9908c0b8a7d0848b2bec4af67e9baa7dfc5b4/src/leftovers/budget.py#L226-L284
[gft]: https://github.com/meanwhileso/goodfirsttoken/blob/3d8323c930e85df6600690d5e9fe2f5a5ba4e821/README.md#L41-L68
[project]: https://github.com/meanwhileso/goodfirsttoken/blob/3d8323c930e85df6600690d5e9fe2f5a5ba4e821/packages/core/src/projects.ts#L124-L145
[clock]: https://github.com/meanwhileso/goodfirsttoken/blob/3d8323c930e85df6600690d5e9fe2f5a5ba4e821/packages/core/src/claims.ts#L49-L54
[sessions]: https://github.com/meanwhileso/goodfirsttoken/blob/3d8323c930e85df6600690d5e9fe2f5a5ba4e821/packages/core/src/sessions.ts#L4-L20
[badge]: https://github.com/mister-good-deal/shut-up-and-take-my-tokens/blob/a46bcdee872c4795bec034114fce44254e9bac27/README.md
[approval]: https://github.com/mister-good-deal/shut-up-and-take-my-tokens/blob/a46bcdee872c4795bec034114fce44254e9bac27/lib.ts#L266-L298
[tithe]: https://github.com/JazibAli360/token-tithe/blob/a9c3328edd00d14231cdc0733074f87d66f7dbc4/docs/CAPACITY.md
[guard]: https://github.com/JazibAli360/token-tithe/blob/a9c3328edd00d14231cdc0733074f87d66f7dbc4/src/token_tithe/budget.py#L54-L120
[spare]: https://github.com/AFFFPupu/spare-quota/blob/3b29db9cea7c9b1e85c98c1ceef037020eeb64a5/README.md
[cc]: https://github.com/AFFFPupu/spare-quota/blob/3b29db9cea7c9b1e85c98c1ceef037020eeb64a5/src/claude.mjs#L12-L40
[cx]: https://github.com/AFFFPupu/spare-quota/blob/3b29db9cea7c9b1e85c98c1ceef037020eeb64a5/src/codex.mjs#L17-L38
[night]: https://github.com/mighani2/nightshift/blob/f663d8d5d1c126fcc493673a6a2d4177ba100176/README.md
[work]: https://github.com/mighani2/nightshift/blob/f663d8d5d1c126fcc493673a6a2d4177ba100176/daemon/scheduler.go#L195-L256
[pool]: https://github.com/rickheere/tokenpool/blob/328acb900651e636c07f5ea95a9c0745a3b4a615/README.md
[storage]: https://github.com/rickheere/tokenpool/blob/328acb900651e636c07f5ea95a9c0745a3b4a615/tokenpool/core.py#L43-L64
[csc]: https://github.com/aiwatchdogsindia/crowdsourcecompute/blob/e373f907a4bb48a838bb8351fb140379fb5f755a/README.md
[lease]: https://github.com/aiwatchdogsindia/crowdsourcecompute/blob/e373f907a4bb48a838bb8351fb140379fb5f755a/src/hub.rs#L660-L677
[quorum]: https://github.com/aiwatchdogsindia/crowdsourcecompute/blob/e373f907a4bb48a838bb8351fb140379fb5f755a/src/quorum.rs#L135-L178
[poly]: https://github.com/superagent-ai/polyresearch/blob/69167117c6ad3e850563ea72fd7d08a9cb0b2922/README.md
[review]: https://github.com/superagent-ai/polyresearch/blob/69167117c6ad3e850563ea72fd7d08a9cb0b2922/cli/src/commands/guards.rs#L77-L99
[pot]: https://github.com/tannakartikey/potluck/blob/8e4d4ab68e2d9e2da40e27f15a9bb8fe584bc529/README.md
[fallback]: https://github.com/tannakartikey/potluck/blob/8e4d4ab68e2d9e2da40e27f15a9bb8fe584bc529/client/cmd/potluck/main.go#L273-L305
[tfg]: https://github.com/Tokens-for-Good/tokens-for-good/blob/0f69bd0c45722d44ee6378b6eeb0c0e7eea9d3c0/README.md
[moo]: https://github.com/moochy-dev/moochy-skills/blob/9d05a782d27168f255248a5f8da32920f1bad028/moochy-donate/SKILL.md#L85-L133
