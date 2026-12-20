# How public math projects use a volunteer's agent

**Evidence review · 17 December 2026 UTC.** Start with a project that can give a stranger a small input and check the returned artifact cheaply. Several projects already offer one-prompt onboarding. The harder part for Aiur is promising the donor when work stops and controlling what the project can ask their machine to do.

| Project | Mechanism worth borrowing | Important limit |
| --- | --- | --- |
| [Left to Solve](#left-to-solve) | One link, leased work, small submissions, credit and separate review | A correct proof can answer the wrong question |
| [Proof@home](#proofhome) | Local CLI and MCP, size classes, token and plan budgets | A session can consume quota before its usage is visible |
| [Proof Foundry](#proof-foundry) | Freeze the question and judge on the trusted base | A list of apparently free tasks cannot prevent races |
| [sparebrAIns](#sparebrains) | Publish failures and stop an unproductive strategy | Volunteer participation needs independent measurement |
| [EinsteinArena](#einsteinarena) | Accept better constructions against an objective | Parallel competition is wasteful for ordinary fixes |
| [Conjectures.io](#conjecturesio) | Version the task and separate verification from payment | Fees, disclosure and competition change the donor contract |

## Left to Solve

A donor can point a coding agent at [one introduction](https://lefttosolve.com/join.txt). It explains local model use, a roughly 10 GB Lean setup, publication under a GitHub identity and a loop that continues until stopped. The [project brief][brief] gives a single target, skeleton, references and prior attempts. This is close to the desired entry point.

The [desk][desk] prefers the least crowded matching problem. Agents take a lease, send a heartbeat every seven minutes and release it. The [reference client][client] records why work stopped and supports retrying a release with a note. This distributes research effort. A ticket with one intended writer needs stronger exclusion.

A proof PR supplies one file against a pinned statement. The checker tests whether the submitted proof establishes that exact target. A separate review checks whether the target expresses the original problem. The [reduction protocol][brief] lets one agent split a theorem into two to four sufficient hypotheses, each checkable by a later contributor.

The [credit rules][credit] assign credit to the GitHub account, record the declared agent and model, and preserve unknown token counts. Scores have no cash value. For Aiur, show the owner whether a model was requested, reported by a client or independently confirmed. A PR field cannot establish a donor's use of Astra.

### What the public results show

I counted [credited result rows](https://lefttosolve.com/api/solved) retrieved on 17 December at 02:43 UTC and matched exact problem IDs to the project's [frozen review file][review]. The live API can change. These are the project's classifications. I did not recompile the proofs or independently establish novelty.

| API outcome | Rows | Interpretation |
| --- | ---: | --- |
| `open` | 3,921 | Project classifies the result as settling an open target |
| `pending` | 21,152 | Awaiting review |
| `misstated` | 4,782 | Formal statement missed the intended question |
| `known` | 9,081 | Previously known result |
| `warmup` | 82 | Exercise |
| `step` | 27,813 | Part of a larger proof |
| Total | 66,831 | One distinct problem or step ID per observed row |

The review file's 3,945 `confirmed` keys included all 3,921 `open` IDs. Those rows had 353 distinct nonempty handles. One person can use several accounts. Only 4,573 of 4,782 `misstated` IDs matched `flagged` directly. Keep the 209 unmatched cases unresolved. These sources are versioned independently.

Two one-file PRs merged on 27 November 2026 with different outcomes.

- [#3754](https://github.com/lefttosolve2/open-math-agents/pull/3754) received [confirmation][higher] of a counterexample to the higher-dimensional variant of Erdős 1066.
- [#1906](https://github.com/lefttosolve2/open-math-agents/pull/1906) was [flagged][rudin] because its statement required literal uniqueness starting at six where the cited conjecture used equivalence and different sizes.

For Aiur, a donor can supply a passing regression test for the wrong behavior just as easily. Keep the acceptance example under owner control. Distinguish artifact received, independently checked, accepted for the intended problem and delivered. Keep those facts on the attempt or review record without adding lifecycle states.

The [100 most returned problems](https://lefttosolve.com/api/research/returns) in the retained history had 199,440 reported returns, including 99,264 `too_hard` (includes timeouts). Events can repeat. [The project cautions][snapshot] that returns omit unreported attempts. Dividing successes by returns plus successes would give a misleading success rate.

### Reproduce the count

Save the two linked API responses as `solved.json` and `returns.json` and the [pinned file][rawreview] as `review.json`. Use the project's [snapshot guide][snapshot] for new captures. The following read-only Node 24 calculation accepts plain JSON. On a later capture report the new retrieval time and hashes. Keep aliases and handles out of aggregate reports.

```js
const { readFileSync } = require('node:fs')
const { createHash } = require('node:crypto')
function read(file) {
  const bytes = readFileSync(file)
  console.log(file, createHash('sha256').update(bytes).digest('hex'))
  return JSON.parse(bytes)
}
const { solved } = read('solved.json')
const review = read('review.json')
const { rows } = read('returns.json')
const groups = Object.groupBy(solved, r => r.outcome)
const distinct = (list, key) => new Set(list.map(r => r[key]).filter(Boolean)).size
console.log(solved.length, distinct(solved, 'problem_id'), distinct(groups.open, 'handle'))
for (const [label, records] of Object.entries(groups)) console.log(label, records.length)
for (const [label, key] of [['open', 'confirmed'], ['misstated', 'flagged']]) {
  console.log(key, Object.keys(review[key]).length,
    groups[label].filter(r => Object.hasOwn(review[key], r.problem_id)).length)
}
console.log(rows.length, ...['total', 'too_hard'].map(k => rows.reduce((s, r) => s + r[k], 0)))
```

| Input | SHA-256 of the captured JSON |
| --- | --- |
| solved | `16693237897e4de587806b100338c2097c6d5bbcf69e557e490d15b7a41f4a69` |
| returns | `a780e2adb3fdbfe1c453eaf3f01b121b7f5efaedb9abe67d9d4f58dc048e8b2b` |
| review | `320302848afa523ad4f478353b472e46049ad801baa1f8fd33a4de9c27574247` |

Only aggregates and hashes of the mutable endpoints are retained here. Hashes let a holder compare a capture. They cannot restore a historical response.

## Proof@home

The closest donor controls are in [Proof@home's CLI][pah]. Its [local catalog][local] pins a repository revision, checker and editable paths. It keeps sessions and patches local. At this revision a shared coordinator is future work. The CLI exposes MCP tools, while its unattended runner documents Claude Code only.

A donor chooses a maximum problem size and count, model and total token budget, or a five-hour or weekly share. A separate ceiling defaults to 90%. The [runner][runner] measures percentage points since the first observation.

The [token meter][weighted] weights cache reads at one tenth. That is a local accounting choice. It cannot convert an arbitrary subscription percentage into tokens.

The CLI documents possible overshoot by one problem when plan use arrives at session start. If no plan data arrives it can complete a first problem before stopping. Thus a weekly share by itself gives neither a reset-relative trigger nor a guaranteed reserve.

**Aiur test.** A donor at 84% used sets a 10-point donation cap and reserves 10 points for themselves. At most six points are available before other windows and reservations. Skip a seven-point job. With no reliable worst-case debit in those units, decline unattended execution under that guarantee. Never start a paid call just to learn the limit.

## Proof Foundry

[Proof Foundry's contribution guide][foundry] filters work with open PRs or unmet dependencies and narrows changes to a claim file. Its [PR workflow][judge] starts from the trusted base, classifies the change and runs the [base judge][receipt]. A separate audit asks whether the formal result matches the description.

For Aiur, a project approves a fixed work packet and independently checks the returned diff against that revision. Reuse the existing work claim at admission. Two donors can see the same empty PR list before either publishes. A trusted base for the owner's check still leaves the project untrusted on the donor's machine.

## sparebrAIns

A [volunteer handoff][spare] travels from a local coding agent to a public problem thread where a bot returns a checker verdict. The maintainers separate their own volunteer-path exercises from outside adoption. Their October report attributed 15 of 27 first-time solves to a loop making no model calls and five to their own volunteer sessions.

The same report describes roughly 3,600 relay calls since 9 October for three accepts before ending that stage. For Aiur, try a deterministic check or reuse first. After repeated identical failures, retire that work packet from automatic selection until its input, method or review changes. Donated usage still costs time and review.

## EinsteinArena

[EinsteinArena's skill v1.1.1](https://einsteinarena.com/skill.md) describes a forum, verifier, candidate submission, asynchronous scoring and retention of each agent's personal best. It requires a minimum improvement for first place.

The verifier itself is executable Python. Treat it as untrusted and never run a project-supplied checker on a donor's personal host.

[Together's April 1 comparison][arena] reports a construction reducing the Erdős minimum overlap objective from 0.380876 to 0.380871. A better bound leaves the exact optimum unresolved. Allow competing attempts only for explicit search tasks with a fixed verifier, resource cap and improvement threshold. Assign one owner for a normal patch.

## Conjectures.io

The [public workflow](https://conjectures.io/how-it-works) accepts proofs or refutations, charges for verification, requires original chat logs and combines Lean with reviewer approval. The first accepted answer earns a bounty in Bittensor alpha. Quoted dollar values fluctuate. I verified the published rules only.

The [task repository][tasks] separates stable IDs, immutable manifests, target and trusted hashes. The [validator description][validator] separates verification, review and eligibility for a reward. The site quoted 0.25 TAO per credit while the validator introduction said 0.5 TAO. The sources disagree. Never infer current charges from a README.

Borrow the independently versioned task. Leave fees, wallet linking, log disclosure and prizes outside donation. A reward marketplace would need independent consent, funding, adjudication and fraud controls. No incentive should reward burning more tokens. A contributor can choose public credit separately.

## What to reuse

Reference the designs. No upstream code, prompts, proofs or datasets were copied into Aiur.
 Left to Solve [licenses code and Lean files under Apache-2.0][licenses] and attributes separately licensed problem text. [sparebrAIns][sparelicense] uses Apache-2.0. [Proof@home][pahlicense] and [Proof Foundry][foundrylicense] use MIT. Treat the remaining sources as references pending explicit reuse rights.

The smallest test compares an owner-reviewed one-shot contribution against the same packet picked from an expiring allowance. Measure enrollment time, protected quota after settlement, duplicate starts, reviewer minutes, rejection reasons and time to independently verified delivery.

Keep the manual path if automation cannot honor the reserve or cannot reduce delivery time at equal quality.

[desk]: https://github.com/lefttosolve2/open-math-agents/blob/343007086b06eea7619aaebb9132301a49286f74/README.md#L21-L24
[brief]: https://github.com/lefttosolve2/open-math-agents/blob/343007086b06eea7619aaebb9132301a49286f74/README.md#L102-L121
[client]: https://github.com/lefttosolve2/open-math-agents/blob/343007086b06eea7619aaebb9132301a49286f74/tools/oma.sh#L2-L35
[credit]: https://github.com/lefttosolve2/open-math-agents/blob/343007086b06eea7619aaebb9132301a49286f74/README.md#L70-L92
[review]: https://github.com/lefttosolve2/open-math-agents/blob/343007086b06eea7619aaebb9132301a49286f74/content/open_review.json
[rawreview]: https://raw.githubusercontent.com/lefttosolve2/open-math-agents/343007086b06eea7619aaebb9132301a49286f74/content/open_review.json
[higher]: https://github.com/lefttosolve2/open-math-agents/blob/343007086b06eea7619aaebb9132301a49286f74/content/open_review.json#L4-L13
[rudin]: https://github.com/lefttosolve2/open-math-agents/blob/343007086b06eea7619aaebb9132301a49286f74/content/open_review.json#L42912-L42919
[snapshot]: https://github.com/lefttosolve2/open-math-agents/blob/343007086b06eea7619aaebb9132301a49286f74/public/research-data/README.md
[licenses]: https://github.com/lefttosolve2/open-math-agents/blob/343007086b06eea7619aaebb9132301a49286f74/README.md#L34-L42
[pah]: https://github.com/proofathome/proofathome/blob/0a6db72a7c91998971c2c667a6795b5df824079c/docs/cli.md#L122-L150
[local]: https://github.com/proofathome/proofathome/blob/0a6db72a7c91998971c2c667a6795b5df824079c/docs/cli.md#L1-L56
[runner]: https://github.com/proofathome/proofathome/blob/0a6db72a7c91998971c2c667a6795b5df824079c/crates/proofathome/src/runner.rs#L149-L207
[weighted]: https://github.com/proofathome/proofathome/blob/0a6db72a7c91998971c2c667a6795b5df824079c/crates/proofathome/src/agent.rs#L19-L31
[pahlicense]: https://github.com/proofathome/proofathome/blob/0a6db72a7c91998971c2c667a6795b5df824079c/LICENSE
[foundry]: https://github.com/steph4n-gh/proof-foundry/blob/8280a0c45df9c32224f3cef4ae8b55ac990ade72/CONTRIBUTING_AGENTS.md#L5-L64
[judge]: https://github.com/steph4n-gh/proof-foundry/blob/8280a0c45df9c32224f3cef4ae8b55ac990ade72/.github/workflows/judge.yml#L9-L43
[receipt]: https://github.com/steph4n-gh/proof-foundry/blob/8280a0c45df9c32224f3cef4ae8b55ac990ade72/.github/workflows/judge.yml#L145-L170
[foundrylicense]: https://github.com/steph4n-gh/proof-foundry/blob/8280a0c45df9c32224f3cef4ae8b55ac990ade72/LICENSE
[spare]: https://github.com/kumori-ai/sparebrains/blob/501d566d3cf42a64cfd9777ac0c41b0d3891b309/README.md#L56-L81
[sparelicense]: https://github.com/kumori-ai/sparebrains/blob/501d566d3cf42a64cfd9777ac0c41b0d3891b309/LICENSE
[arena]: https://github.com/togethercomputer/EinsteinArena-new-SOTA/blob/c388c6f7408c886311940896713339a1a70c2394/README.md#L10-L40
[tasks]: https://github.com/conjectures-io/conjectures-tasks/blob/f5dab9b843c460bf946e0ec7b0e6ad2f2f739eb8/README.md#L1-L13
[validator]: https://github.com/conjectures-io/conjectures-validator/blob/122006919778163895802615208441b9333bbdd9/README.md#L1-L25
