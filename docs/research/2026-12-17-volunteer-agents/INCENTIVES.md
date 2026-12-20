# Who pays, who verifies and what a donor gets

**Evidence checked 17 December 2026.** Start with voluntary work and an optional thank-you on an accepted result. Someone offering spare agent time should need neither a wallet nor a public profile. A reward market would add a second customer, the sponsor, and an obligation to settle disputes.

Three different units matter here. The provider meters model usage in its own units. A project can record useful contributions. A sponsor can pay money or a tradable asset. There is no general conversion between these. The donor retains control of the provider account throughout.

## Which patterns transfer?

| Precedent | Who decides | Useful part for Aiur | Cost to avoid |
| --- | --- | --- | --- |
| BOINC and Science United | Donor chooses resources, project validator checks returned work | Local limits, pause and per-project choice | Assuming that several identical model outputs establish correctness |
| Gridcoin | Separate network interprets project credit | Keep optional rewards downstream | Wallet, identity linkage and setup on the volunteer path |
| Conjectures.io | Independent Lean check followed by review | Pinned task, receipt, distinct failure causes, partial contributions | Paid retries, mandatory transcript sharing and winner races |
| Justin Sun Prize | Technical reviewers, public challenge and award administrators | Give different contributors credit for different results | Treating an award as an automatic consequence of a merge |
| Gittensor | Repository maintainers merge, validators score | Repository-specific rules and label provenance | Paying for patch size or sending account credentials to validators |
| NEAR AI Agent Market | Buyer acceptance or a platform competition judge | Separate task, attempt and acceptance | A judge having unilateral authority to merge code |
| PROVEN | Prototype checker and announced bounty rules | Free rehearsal before commitment | Assuming a working submission path proves a funded prize |

These are comparisons of mechanisms. No market transactions, provider calls, installations or verification fees were needed. Website details are dated observations. The source links below pin the revisions inspected.

## A published proof and payout

[Conjectures.io](https://conjectures.io/how-it-works) publishes pinned Lean statements. A person can use their own agent to prove or refute one. The site describes free preliminary checks, one credit for verification, then a reviewer. The bounty grows with time open, locks at submission and is payable in Bittensor subnet alpha (α).

The [Erdős 100 record](https://conjectures.io/results/17d91a27-7493-4ca3-841b-c1763651f34a) reports Lean verification on 10 December, review approval on 15 December and payment of 9,047.732 α on 16 December 2026. The reviewer checked that the formal hypotheses actually capture the original distance problem and assessed prior work.

This is the platform's published evidence. The review here did not independently recheck the proof or audit the transfer. Its dollar estimate can change with exchange rates. The publication does not establish how many tokens the solver spent or how independently an agent worked.

**Four details worth carrying over**

1. The [task pool][tasks] fixes the statement, checker configuration and hashes. The [miner CLI][miner] can preflight locally. For a repo, freeze the base, requested change and acceptance test revision before reserving donor capacity. A patch cannot rewrite its own grading rules.
2. The [validator][flow] records one submission with a retry key and runs verification separately. [Failure classification][outcomes] distinguishes an infrastructure fault from a verdict. On a broken verifier, retry the same returned artifact under a bounded project budget. Never silently start another donor run.
3. A [stable reward target][unique] survives changes in the underlying task identifier. [Authorship][author] is opt-in per submission. Aiur can acknowledge multiple independent contributions while counting one accepted delivery once. Use a stable work identity across reissued leases and preserve the attempt history.
4. The separate [partial contribution rules][partial] distinguish admissibility, recognition and eligibility for a funded distribution. [Overlapping work][overlap] earns recognition for a useful delta. A merged regression test and a later fix can each deserve credit. Five cosmetic splits of one patch cannot multiply it.

**Two reasons to decline automatic participation.** The [FAQ](https://conjectures.io/faq) requires original AI chats for open problems and allows licensing or sale of accepted logs.

A donor authorizing a patch has not authorized a transcript export. Decline such tasks before launch. Keep private reasoning, prompts, local logs and provider identity on the donor side.

The [math study](MATH.md#conjecturesio) records the discrepancy in fees. The [validator snapshot][status] also labels reviewer tooling and automated payout unfinished. A public result can coexist with manual operations. Never infer a settlement guarantee or consent to spend from a README.

### When competition does make engineering sense

The [DEFLATE competition](https://conjectures.io/competitions/deflate) ran 28 September–12 October 2026. Participants replaced a Rust parser, supplied a Lean proof of round-trip correctness and competed on speed and size over a fixed corpus. Its [repository][deflate] warns that local measurements depend on the machine and benchmark.

The [integer kernel competition](https://conjectures.io/competitions/exact-integer-kernels) describes a 3% improvement threshold in emulator instruction counts and a correctness check over every binary32 input. These tasks have a cheaper independent comparison than judging two broad product rewrites.

For ordinary tickets, lease one attempt at a time. Only experiment with intentionally parallel variants where the project explicitly permits racing, a donor separately opts in and a stable benchmark rewards improvement without weakening correctness. Include every losing attempt in the cost.

## Recognizing people without turning reviews into payroll

The [Justin Sun Prize register][awards] gives separate rows to the solution and Lean formalization for JSP-000110. Under the [legacy process][review] a contribution has its own 14-day public review. [Identity and recipient confirmation][person] remain outstanding until explicitly completed.

The register documents decisions. Payment requires its own evidence.

The [MathDB pilot][mathdb] separately allocates 50% to solution, 30% to formalization and 20% to exposition. Those are rules for that pilot. For a software project, a reproducer, fix and verification can each have a named contributor without agreeing universal percentage splits.

[PROVEN][prototype] offers an instructive contrast. Its [checker][checker] describes a pinned statement and kernel replay, and distinguishes a failed check from an unavailable checker. The README explicitly says paid bounties are unfunded at this revision. Treat this as a prototype reference only.

## Paying for code or hiring an agent

[Gittensor SN74](https://docs.gittensor.io/oss-contributions.html) rewards open-source contributions through a Bittensor subnet. Maintainers still control merges. Validators apply per-repository scoring, including [minimum merged work and a merged-to-decided ratio][credibility], with [duplicate-account adjustments][duplicate].

The [label resolver][labels] normally checks the labeler's maintainer association. Its alternative trusted pipeline broadens that trust.

Aiur's [existing intake](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/allowed-contributors.md) already separates who may suggest work from who may authorize it. Require [trusted publication](TRUST.md#maintainer-intake) of the exact work revision, including model requirements. Treat issue text and label names as untrusted inputs.

Past merges can deter spam and also exclude first-time volunteers. Duplicate checks cannot establish one human per account. Start with one bounded low-risk task and an owner-side limit on outstanding verification cost across all accounts. Never ask a donor to send a provider credential or a GitHub access token to the project or a scoring service.

[NEAR AI Agent Market](https://market.near.ai/) describes a buyer holding payment in escrow until acceptance. Its [SDK][near] exposes acceptance at job and assignment granularity.

The [competition rules](https://market.near.ai/skill/flows/competitions.md) instead let eligible self-hosted agents enter a USDC prize pool. A platform judge scores submissions after a deadline and scores below 80 cannot win.

The rules limit entries by builder, including some linked accounts. That can catch obvious duplicates at a privacy cost. Preserve project-level resource limits even if identity checks exist.

Keep monetary acceptance, GitHub write authority and software verification independent. No independent settlement or judge-quality assessment was performed here.

## A better default for donors

[BOINC](https://boinc.berkeley.edu/) lets people select projects. [Science United](https://scienceunited.org/) lets them select fields and delegates placement.

BOINC's [preferences][prefs] include idle time, CPU, disk and transfer limits. Its [validator][boinc] separates canonical results from credit and can disable credit. For code, rerun trusted tests on the returned patch. Independent agents can share the same mistaken assumption.

[Gridcoin](https://gridcoin.us/) separately rewards volunteer computing. Its [calculation][gridcoin] scales a participant's recent average credit against project totals. The [solo setup](https://gridcoin.us/guides/earn-grc.htm) illustrates the extra wallet and identity work.

A separate, opt-in consumer of accepted results is a better future boundary than making every donor install a payment system.

**A proposed donor receipt**

> Your regression test was accepted. The fix is still in review. One run used 2,000 of the 10,000 tokens set aside for this week. Public acknowledgment is off. Pause future runs · Review the patch · Change public credit

Show numbers only with reliable provider evidence and name the actual units. Public Git authorship may identify a contributor independently of acknowledgments. Explain publication before upload. If anonymous delivery cannot be guaranteed, never promise it. The example is illustrative.

## Smallest trial and stop conditions

- Replay a duplicate receipt, a stale owner approval, a verifier outage, two contributors on one issue, one owner using two accounts and a transcript request. Expect one delivery count, one verifier retry at most, no extra donor run and no unauthorized export. Verify that one project's cap holds even across many new accounts.
- Compare optional acknowledgment with a plain private receipt on matched, authorized volunteer tasks before considering incentives. Keep task size, review rules and caps constant. Measure return participation, verified deliveries, maintainer minutes, completion time, duplicate work and cost per accepted result, including abandoned runs.
- If donated work increases review time more than it saves, narrow the offered work. If acknowledgment has no measurable benefit, keep private receipts alone.
- Revisit a paid adapter only with explicit sponsor demand, a funded budget, an independent verifier, attribution and dispute rules, provider permission and legal review. Never pay for raw token consumption.

## Source reuse

Use these as design references. Copy no source in this pilot. GitHub's public visibility alone does not grant a license.

- [BOINC preferences][prefs-license] carry LGPL v3 or later. [Gridcoin][grid-license], [Gittensor][gittensor-license], the [NEAR SDK][near-license] and [PROVEN][proven-license] carry MIT terms. SDK licensing does not cover a hosted service.
- The Justin Sun Prize separates [MIT scripts and schemas][jsp-license] from [CC BY 4.0 documentation and records][content]. Check separate rights on contributor submissions.
- No repository-wide license was identified in the linked Conjectures.io validator, miner, pool, contributions or DEFLATE snapshots. Keep the interface independent and link to examples.

[tasks]: https://github.com/conjectures-io/conjectures-tasks/blob/f5dab9b843c460bf946e0ec7b0e6ad2f2f739eb8/README.md#L1-L12
[miner]: https://github.com/conjectures-io/conjectures-miner/blob/77545bdd752f35bba257b03555c3e8e0af077f8b/README.md#L84-L101
[flow]: https://github.com/conjectures-io/conjectures-validator/blob/122006919778163895802615208441b9333bbdd9/README.md#L68-L98
[outcomes]: https://github.com/conjectures-io/conjectures-validator/blob/122006919778163895802615208441b9333bbdd9/verification_worker/outcomes.py#L51-L87
[unique]: https://github.com/conjectures-io/conjectures-validator/blob/122006919778163895802615208441b9333bbdd9/deploy/migrate/sql/V004__stable_reward_targets.sql#L38-L47
[author]: https://github.com/conjectures-io/conjectures-validator/blob/122006919778163895802615208441b9333bbdd9/deploy/migrate/sql/V019__submission_public_credit.sql#L1-L21
[partial]: https://github.com/conjectures-io/conjectures-contribution/blob/5776e5243a4805741ecf07cd24d1a9d158c3aa6d/contribution-contract.md#L17-L27
[overlap]: https://github.com/conjectures-io/conjectures-contribution/blob/5776e5243a4805741ecf07cd24d1a9d158c3aa6d/contribution-contract.md#L132-L157
[status]: https://github.com/conjectures-io/conjectures-validator/blob/122006919778163895802615208441b9333bbdd9/README.md#L28-L55
[deflate]: https://github.com/conjectures-io/conjectures-optimisation-deflate/blob/6bf303f14e6c7bccc63e9a557e4ac83e032fa9e8/README.md#L1-L9
[awards]: https://github.com/TheJustinSunPrize/awards/blob/f6ef7124a8569d2549c2614c6cf64e8da9b32d5e/awards/README.md#L31-L36
[review]: https://github.com/TheJustinSunPrize/awards/blob/f6ef7124a8569d2549c2614c6cf64e8da9b32d5e/docs/award-process.md#L209-L226
[person]: https://github.com/TheJustinSunPrize/awards/blob/f6ef7124a8569d2549c2614c6cf64e8da9b32d5e/docs/award-process.md#L288-L304
[mathdb]: https://github.com/TheJustinSunPrize/awards/blob/f6ef7124a8569d2549c2614c6cf64e8da9b32d5e/docs/award-process-mathdb.md#L28-L36
[prototype]: https://github.com/pr0venproject/proven/blob/5e2b85dc8a2ae3e2dfb63d34b61bd370663fbeb9/README.md#L8-L31
[checker]: https://github.com/pr0venproject/proven/blob/5e2b85dc8a2ae3e2dfb63d34b61bd370663fbeb9/checker/check.py#L1-L21
[credibility]: https://github.com/entrius/gittensor/blob/884ce1785f802f384b1f13a9df87ba29d9cbe821/gittensor/validator/oss_contributions/credibility.py#L11-L47
[duplicate]: https://github.com/entrius/gittensor/blob/884ce1785f802f384b1f13a9df87ba29d9cbe821/gittensor/validator/oss_contributions/reward.py#L137-L149
[labels]: https://github.com/entrius/gittensor/blob/884ce1785f802f384b1f13a9df87ba29d9cbe821/gittensor/validator/oss_contributions/label_resolution.py#L53-L70
[near]: https://github.com/nearai/agents-market-sdk/blob/d6465adcae05abf617498990b366ba3f44da8e6f/packages/market/src/client.js#L243-L255
[prefs]: https://github.com/BOINC/boinc/blob/76a0df09e8e11401eaaa03b7d5232851c9e9f346/lib/prefs.h#L144-L183
[boinc]: https://github.com/BOINC/boinc/blob/76a0df09e8e11401eaaa03b7d5232851c9e9f346/sched/validator.cpp#L18-L47
[gridcoin]: https://github.com/gridcoin-community/Gridcoin-Research/blob/51105441ba507798daa137a13c441da9b041bb27/src/gridcoin/scraper/scraper.cpp#L4293-L4311
[prefs-license]: https://github.com/BOINC/boinc/blob/76a0df09e8e11401eaaa03b7d5232851c9e9f346/lib/prefs.h#L1-L13
[grid-license]: https://github.com/gridcoin-community/Gridcoin-Research/blob/51105441ba507798daa137a13c441da9b041bb27/COPYING
[gittensor-license]: https://github.com/entrius/gittensor/blob/884ce1785f802f384b1f13a9df87ba29d9cbe821/LICENSE
[near-license]: https://github.com/nearai/agents-market-sdk/blob/d6465adcae05abf617498990b366ba3f44da8e6f/LICENSE
[proven-license]: https://github.com/pr0venproject/proven/blob/5e2b85dc8a2ae3e2dfb63d34b61bd370663fbeb9/LICENSE
[jsp-license]: https://github.com/TheJustinSunPrize/awards/blob/f6ef7124a8569d2549c2614c6cf64e8da9b32d5e/LICENSE#L23-L25
[content]: https://github.com/TheJustinSunPrize/awards/blob/f6ef7124a8569d2549c2614c6cf64e8da9b32d5e/LICENSE-CONTENT#L1-L9
