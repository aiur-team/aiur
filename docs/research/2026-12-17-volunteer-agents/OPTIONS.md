# Can we use a dependency?

**17 December 2026 · Recommendation** · Try the existing formats against one read-only preview. Prefer an upstream library for validated discovery when it can preserve every restriction. Keep the donor's authorization and spending decision in Aiur. Compare a pinned CLI with this small integration before committing to a fork.

## What can actually be installed?

| Candidate and source pin | Language and distribution | Use it for |
| --- | --- | --- |
| [agents-contributing][ac] 0.1.0 | TypeScript, Node 20+, MIT. Private source package with scripts using tsx, no package entry point. Its [parser][parse] imports YAML. Its [balance function][balance] can be isolated. | Ask upstream for a side-effect-free, versioned parser with declarations and fixtures. Read its draft invitation as a discovery hint today. |
| [Swarm][sw] 0.6.3 in source | JavaScript ESM, Node 20+, MIT, `swarm` executable. No declared library entry point. The [latest release checked][release] was 0.5.0, a different revision. | Most useful working baseline. Test its task description and preview. Wrapping the CLI buys an existing journey for Swarm projects. It also imports assumptions about claims, public writes, quota and updates. |
| [Good First Token core][good] 0.0.0 | TypeScript with private workspace exports pointing to TS and Zod. MIT. | Potential upstream schema package. Test only if projects already speak its protocol. |
| [Proof@home][proof] 0.1.0 | Rust 2024 workspace, core crate and CLI. MIT. The [documented path][proofuse] needs Cargo and verifier tools. | A specialized project adapter for proofs. A general Node donor should not have to acquire a proof checker. |
| [Leftovers][left] 0.2.0 | Python 3.11+, hatchling and a CLI, Apache-2.0. | Compare its reservation tests. An additional Python toolchain would complicate standalone distribution. |

Public npm metadata checks for `swarm-at-home` and `agents-contributing` at both package and `/latest` paths returned 404 here. A control query for `yaml/latest` returned 200. This establishes what was retrievable at inspection. Recheck before shipping. A private npm manifest prevents ordinary publication but can still be consumed from a pinned checkout.

A Git dependency still needs a supported API. Swarm's [entry selector][entry] can prefer a staged release unless updates are disabled. Pin the resolved contents and verify the effective executable. The donor confirms a new release before use. Never install a project-supplied dependency during discovery.

### Compatibility limits

- The [v1 draft][spec] requires a disclosure marker, re-reading the invitation before submission, and an early draft PR for code work. The historical private inbox option is disabled. Use discovery only if the invitation cannot support a draft PR covered by the setup grant from the donor’s own GitHub fork.
- [Swarm manifests][manifest] include commands, paths and a sandbox image. Parse allowed descriptive fields as data. Ignore unsupported task types. Refuse unknown mandatory constraints, arbitrary execution recipes, output changes and paths outside the project-approved snapshot.
- [Board and budget differences](PLATFORMS.md) matter more than runtime language. A wrapper is acceptable only if each effect can be limited **before** it happens. A check after an opaque command cannot prevent a charge or public post.
- Licensing permits evaluation. For any extraction, keep applicable license and copyright notices, check dependencies, record the upstream revision, local changes and a maintainer responsible for updates. This study vendors no upstream implementation.

## Experiment on the actual decision functions

I replayed the pinned TypeScript balance function and Swarm's ordinary and guided JavaScript decisions using [compare.mjs](compare.mjs). No package installation, network in the probe, account, model call or dispatch. The file checks SHA-256 before evaluating only the reviewed decision functions.

The clock is fixed. Configure a 30% reserve, a 48-hour lead for the scheduled routes, Swarm pacing on the ordinary path, and a 25% **share of surplus** with a one-point minimum for agents-contributing. The guided path is explicitly manual. It has no lead-time requirement. Missing information is represented in each interface's native form.

| Weekly used / short used / hours to reset | agents-contributing | Swarm ordinary | Swarm guided | Proposed automatic policy |
| --- | --- | --- | --- | --- |
| 30 / 20 / 24 | Offer 10 points | Yes | Yes | Eligible for a bounded attempt |
| Unknown use, no measured windows | Until limited | Yes | No | No |
| 30 / missing required short window / 24 | Offer 10 | Yes | No | No |
| 65 / 20 / 2, job could cost 8 weekly points | Offer 1.3 | Yes | Yes | No, only 5 points spare |
| 40 / 20 / 24 after donating 10 points | Offer 7.5 | Yes | Yes | No, weekly cap reached |
| 30 / 70 / 24 | Skip | No | No | No |
| 30 / 20 / 72 | Skip | No | Yes | No |
| 30 / 20 / 48 hours and 2 minutes | Offer 10 | No | Yes | No, use exact time |

A “yes” is only that function's result. Other application checks may intervene. The proposed column assumes complete authority and compatible per-window bounds except where stated. No provider in this test spent anything.

With an initial 30% used, 30% reserved and 25% of surplus offered, the first offer is 10 points. After spending that much, recomputation offers another 7.5. This is consistent with a per-call share of surplus. It cannot stand in for a cumulative maximum of 10% per reset. The final row reflects rounding elapsed hours before comparing them.

The [V0 ledger experiment](OVERLAP.md#why-a-30-reserve-needs-different-admission-logic) also matters. A start threshold of 30% admitted a projected eight-point debit at 35% remaining. A donor would reasonably expect to keep all 30 points. Reusing the ordinary V0 gate unchanged would break that promise.

### Reproduce

From this directory, with Node 24, provide the pinned files in an empty scratch directory. Read the script before running. It rejects any byte changes. The source inputs stay outside the repository.

```sh
root=$(mktemp -d)
first=matipojo/agents-contributing
second=serg1210/swarm
mkdir -p "$root/$first/src/balance" "$root/$second/src"
curl -fsSL "https://raw.githubusercontent.com/$first/adb92a0b48e813c263b27eb70999ea624335af3c/src/balance/decide.ts" -o "$root/$first/src/balance/decide.ts"
for file in cli pacing
do
  curl -fsSL "https://raw.githubusercontent.com/$second/8ced2efe756d90671e025dc2454c13c981e15f6c/src/$file.mjs" -o "$root/$second/src/$file.mjs"
done
node compare.mjs "$root"
```

## Estimate the same outcome

Target one public repository and one Linux donor. Include the two-URL prompt, preview, revocable local wake-up, one strictly bounded offline model, one disposable text task, a common claim, a quarantined result and one advisory review of an approved donor PR. Use one provider-independent model constraint fixture. Live subscription dispatch is a separate feasibility question.

These are engineering days for one experienced contributor with tests and documentation. They assume an existing trusted launcher, enforceable isolation, claim store, GitHub integration, delivery inbox and reviewer. Aiur has pieces of these capabilities. The complete path is unproven. Treat each row as an alternative.

| Route | First useful comparison | Same bounded pilot | Confidence and maintenance |
| --- | ---: | ---: | --- |
| Use an upstream CLI unchanged | 1–2 days to audit and demonstrate its own preview | **Does not meet the target** | High confidence about missing guarantees at these pins. Minimal code, no credible completion estimate without upstream changes. |
| Wrap a pinned Swarm CLI | 2–4 days to isolate preview and normalize output | 15–30 days **if** it exposes separable operations | Low. Allow 4–9 days for wrapping, release control and tests above 11–21 shared days. Reject if it must own a second queue or publish directly. |
| Extract an upstream parser or depend on an upstream release | 2–4 days for a restricted compatibility fixture | 14–28 days | Medium-low. Add 3–7 days for validation, drift tests and packaging. Upstream wait excluded. No copied worker. |
| Small native TypeScript integration using Aiur's owners | 2–4 days for a read-only decision and example offer | **14–27 days** | Medium-low. Add 3–6 days for a narrow contract, reader and explanation. Include one supported project format. Prefer this if reuse still needs duplicate validation. |
| Fork a complete upstream runner | 4–8 days for a pinned build and divergence audit | 21–41 days | Low. Add 10–20 days to replace overlapping dispatch, claims and publication, align isolation, preserve notices and check upgrade differences. |
| Rebuild the contribution stack independently | 5–10 days for a local preview and claim fixture | 31–61 days | Low. Add 20–40 days for independent scheduling, meter integration, execution lifecycle, task transport and recovery. High long-term ownership cost. |

**Shared 11–21 days** · 2–4 for consent and wake-up, 3–6 for the ledger, model restriction and cancellation, 3–5 for claims and result validation, 3–6 for the PR grant, criterion report and end-to-end recovery. These costs occur once in each complete estimate. General infrastructure is excluded even for the rebuild.

If the necessary primitives are missing, pause at a preview. Budget a separate 3–5 day feasibility study for one provider's documented automation permission, meter readback, hard limits and model evidence. Do not promise that more engineering can supply a missing provider guarantee. Re-estimate isolation, multi-host accounting and cross-platform support once tested.

**Decision rule.** Run two short comparison spikes on the same offer. Take a dependency if it removes a maintained boundary, passes the same refusal tests, and saves demonstrable work across a second version. Prefer a narrow rewrite when limits or lifecycle must be duplicated around the dependency. Defer both if a skill plus native preview solves the actual problem.

[ac]: https://github.com/matipojo/agents-contributing/blob/adb92a0b48e813c263b27eb70999ea624335af3c/package.json
[parse]: https://github.com/matipojo/agents-contributing/blob/adb92a0b48e813c263b27eb70999ea624335af3c/src/spec.ts
[balance]: https://github.com/matipojo/agents-contributing/blob/adb92a0b48e813c263b27eb70999ea624335af3c/src/balance/decide.ts
[sw]: https://github.com/serg1210/swarm/blob/8ced2efe756d90671e025dc2454c13c981e15f6c/package.json
[release]: https://github.com/serg1210/swarm/releases/tag/v0.5.0
[entry]: https://github.com/serg1210/swarm/blob/8ced2efe756d90671e025dc2454c13c981e15f6c/src/update.mjs#L89-L100
[manifest]: https://github.com/serg1210/swarm/blob/8ced2efe756d90671e025dc2454c13c981e15f6c/src/project.mjs#L42-L66
[spec]: https://github.com/matipojo/agents-contributing/blob/adb92a0b48e813c263b27eb70999ea624335af3c/SPEC.md
[good]: https://github.com/meanwhileso/goodfirsttoken/blob/3d8323c930e85df6600690d5e9fe2f5a5ba4e821/packages/core/package.json
[proof]: https://github.com/proofathome/proofathome/blob/0a6db72a7c91998971c2c667a6795b5df824079c/Cargo.toml
[proofuse]: https://github.com/proofathome/proofathome/blob/0a6db72a7c91998971c2c667a6795b5df824079c/README.md
[left]: https://github.com/LuxenAI/leftovers/blob/ffe9908c0b8a7d0848b2bec4af67e9baa7dfc5b4/pyproject.toml
