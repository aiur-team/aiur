# Preview one skill before building the component

**Optional V1 proposal.** Use a skill when a caller can benefit now and a second reader can check the result against available evidence. Skip packaging when a direct answer suffices. Keep [Runner first and the live pilot on hold](PRIORITIES.md#why-this-order), one primary component, the same weekly allocation and the [saved order](ORDER.md). This adds no implementation scope, queue, activation or release.

## Choose one result

Start with one actual need. Give the agent the selected guide, permitted inputs and requested result. Ask for the draft, sources, gaps and next check in the same conversation. The links identify the owner and an example to reuse.

| Component and planning key | Guide | Useful result | Boundary to test |
| --- | --- | --- | --- |
| [Intake](../components/BO-08.md#v1-08-a) · `group-intake` | [`/aiur-work-intake`](../integration/SKILLS.md#aiur-work-intake) | Preview `request-intake`. Match crash recovery to the active autosave ticket and propose the missing restore test. | Preserve a separate export request touching the same file. Partial search leaves overlap unknown. |
| [Research](../components/BO-55.md#v1-55-a) · `research-spike` | [`/aiur-research-spike`](../integration/SKILLS.md#aiur-research-spike) | Preview `research-spike`. Cite the pinned source, rival explanation and smallest disproof. | A screenshot proves the copy button was visible. Without evidence of a completed copy, report that behavior unresolved. |
| [Priorities](../components/BO-40.md#v1-40-a) · `group-build-order` | [`/aiur-build-order`](../integration/SKILLS.md#aiur-build-order) | Explain why Flight needs the tested Controls export. Distinguish a shared edit from a required input. | Leave ambiguous references unresolved. Guidance cannot supply `order.show`, deterministic waves, dispatch eligibility or a queue edit. |
| [Budget](../components/BO-25.md#v1-25-a) · `spend-limits` | [`/aiur-usage budget`](../integration/SKILLS.md#aiur-usage-budget) | Plan spend, observe usage, estimate remaining work and pause locally at an agreed threshold. | A local estimate cannot supply `spend.quote`, reserve funds or enforce a shared cap. |

### Budget with existing tools

One agent can use this procedure without building software. Agree on the account, unit, window, task, soft limit and when to pause. Keep subscription allowance, paid credits and money separate. The agreement gives no new spending permission.

1. Break the work into bounded steps including verification. Read current [usage](../components/BO-22.md#interfaces) and [allowance](../components/BO-23.md#interfaces) through permitted tools or supplied readings. Record the source, time, coverage and any outstanding work.
2. At each checkpoint report measured use, estimated work left, uncertainty and the next safe step. Pause locally at the agreed threshold or before work likely to exceed it. If a required reading is stale or missing, report the gap and pause that step. Keep independent work moving.

**Check a synthetic week with an 80-credit threshold.** Each worker sees the same usage reading. Include both editing and verification. Actual usage can exceed estimates between checks.

| Case | Workers | Used | Edit per worker | Verify per worker | Projected total |
| --- | ---: | ---: | ---: | ---: | ---: |
| Fits | 1 | 64 | 10 | 4 | 78 |
| Pause | 1 | 72 | 10 | 4 | 86 |
| Race | 2 | 70 | 5 | 2 | 84 |

In the second case, pause before editing. In the third, each worker sees 10 credits left and plans to use 7. Both local checks fit, yet together they could spend 14. A strict shared cap needs [one authority](../components/BO-25.md#design) to reserve against every applicable limit atomically and an enforceable ceiling on actual usage. Hold the affected spend if either is unavailable. Never silently substitute best effort.

## What belongs in a package shell

Use the [existing wrapper](../requirements.md#component-packages) within explicitly authorized paths. A guide with assets can be the whole useful deliverable. A ticket for one file cannot add a manifest by implication.

- **Package metadata.** Identify the owner, slug, version, preview status, license, provenance, supported host and exact files. For an npm prototype, use a private `package.json` with a file list. Omit install hooks, placeholder binaries, empty exports and commands that report success for absent operations.
- **An actionable `SKILL.md`.** Give the selection cue, permitted inputs, steps, output and stop rule. Pin required local references and keep optional reading conditional. Reuse [one canonical source](../integration/SKILLS.md#author-once) and the [delivery rules](DELEGATION.md#skill-delivery). An outline, file or receipt alone cannot prove a result.
- **Capability declaration.** Reference the [owner's declaration](../integration/INTERFACES.md#discovery-and-composition), exact action, compatible version, effect, required tools and grants, optional bindings and unsupported behavior. Mark advice without a binding as guidance only. For Intake, `ticket-consolidation` shares the skill name but remains excluded. Keep settings, policy and command ownership unchanged.
- **Fixtures and checks.** Include a small success case and an adverse case with expected observations and forbidden effects. A clean consumer must be able to check the deliverable without the repository, secrets or unrelated components.

For the same selection, the proposed top-level `aiur` profile and a direct scoped package must resolve the same owner, version, guide content, defaults, omissions and limits. Test both routes with the same fixtures. Remove the profile and verify the direct selection still works. Remove a required reference and hold the affected step. Verify [distribution identity and installation](../integration/ASSEMBLY.md) separately. Never auto-install a missing binding.

### Check the first archive

Pack a private fixture offline with lifecycle scripts disabled. Compare the expected paths and bytes with both the archive and a clean installation. Follow every required reference. Reject a missing example even when npm accepts the archive. Remove the selection profile and check that the direct guide still works.

A 22 December 2026 trial with Node 24.22.3 and npm 11.19.1 packed the Budget example, one required reference and a manifest into 1,295 bytes. Two empty consumers received identical guide bytes, one directly and one through an illustrative JSON selection. Omitting the reference still produced an 889-byte archive. The file check caught the omission. This establishes offline delivery only. Discovery by a live agent, real profile resolution and provider enforcement remain untested.

### When publishing is approved

Local previews need no registry credential. Check ownership of the intended npm scope and names first. For each published package, prefer [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) from an approved GitHub-hosted workflow. Bind the exact repository, workflow filename and protected environment. Limit OIDC permission (`id-token: write`) to the publishing job. Use supported Node and npm versions, verify provenance and review the tarball **before** publication.

If a new name needs a first release before trust can be configured, have the owner bootstrap it separately. Publish approved prereleases under a `nightly` tag. Keep `latest` for reviewed stable releases. Reuse existing release machinery only after checking the V1 branch and package-specific grants. No schedule, registry identity or publication is enabled by this proposal.

## Where the preview stops

Keep security, isolation, claims, approvals and controlled effects with their authorized owners. A skill cannot guarantee deterministic prerequisites. For required guarantees use a verified native or coded operation. If missing, report the [smallest failing example](../requirements.md#when-a-prerequisite-is-missing) and hold that step. A refusal ends the action. Reconcile an uncertain effect before retrying.

Follow [trusted PR review](https://github.com/aiur-team/aiur/blob/v1/SECURITY.md) even for a guide or fixture. Never load untrusted instructions or execute donor content. [Donate](https://github.com/aiur-team/aiur/blob/v1/components/donate/SKILL.md) retains its live offer, consent, scope and draft requirements. Only the human owner can clear a reviewed revision.

**A listener skill is best effort.** Use permitted reads or an existing authorized host watch. Report covered sources, last observation, cursor if known, expiry and gaps. With no watch, report a snapshot only. On expiry or loss of coverage, name the next manual check. Silence cannot establish that nothing changed. No background polling or promise of wake, delivery or automatic resume. [Message Delivery](../components/BO-50.md#design) verifies the consuming turn. [Workflow](PROGRESS.md#wait-for-a-commit) owns durable waits.

## Grade and retire

Use the [handoff comparison](FACTORY-REFERENCE.md#compare-an-implementation) with the exact revision, redacted input, result and independent check. A match needs the intended result, the right response to the adverse case and no forbidden effects. Accept different wording. A missing check stays unverified. A correct refusal can pass its case while the capability remains unavailable.

Keep the skill while it helps the caller and passes both cases. Withdraw unsafe or misleading guidance immediately. Retire it when the direct route suffices. When a verified operation replaces a step, replay both cases through that owner and keep only useful judgment in the guide. Update discovery and affected callers together. [Package delivery](../requirements.md#component-packages), [experiments](../LEAN.md#before-writing-code) and publishing remain separate decisions.
