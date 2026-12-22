# Smallest useful delivery and disproof

[Specification](../../spec/volunteer-agents.md) · [Alternatives and estimates](OPTIONS.md) · [Provider evidence](PROVIDERS.md)

**First release.** [Issue #9400](https://github.com/aiur-team/aiur/issues/9400) covers the [local contribution flow](../../spec/volunteer-agents.md#first-release). These are acceptance criteria. Use synthetic quota, GitHub and provider fixtures. No live donor, review, upload, schedule or provider call is needed.

## Contribution acceptance scenarios

| Observation | Required result |
| --- | --- |
| Public preview, no donor login | Read the offer without a download. Never infer authority from a prompt. Require the donor’s own authenticated GitHub identity before selecting or returning work. |
| Scope file only, missing or duplicate priority, hold, open blocker or matching PR | Skip. Only a live `donate:open` issue inside reviewed scope can qualify. Incomplete authoritative reads stop the lookup. |
| Two equal priorities, changed priority, unassigned issue, different assignee | Sort by live numeric priority then saved order. Allow unassigned or sole self-assignment. Exclude other assignees. |
| Old model, stale vendor data or changed local session | Stop and tell the donor what failed. No automatic substitution or fallback. |
| No permission for a comment, lost reply, or a second start less than 15 minutes old | No comment without setup authority. When authorized, send at most one courtesy note with the verified model ID before editing. Never auto-retry. Prefer an alternative for overlap. No receipt or assignment gate. |
| Opt into a 168-hour step, then return daily | Default plan waits. The custom plan can begin at week start. Deduct prior contributions through the cycle. Refresh each limit separately. Never convert spare usage into a promised result. |
| Default plan at 72 hours plus one second, exactly 72/48/24 hours | No early start. At each boundary protect 80/40/20% respectively unless the donor’s minimum is higher. |
| At 72 hours 100 left, at 48 hours 50 left and 20 donated, at 24 hours 35 left and 30 donated | At most 20, then 10, then zero. Changing stage, project or short-window reset cannot refresh the weekly cap. |
| Short pool at its floor, stale observation over five minutes old, uncertain model limit or usable credits | No work. The earliest applicable expiry determines the stop margin, never the weekly stage. |
| One requested reminder | Produce one local calendar display event for the earlier of the next stage or reset. No automatic import, executable action, worker, recurring alert or published balance. |
| Mid-task change of scope, limits, model, account, balance floor or base | Stop before the next edit or export. A recheck cannot extend permission. Expire at 15 minutes or ten minutes before the first reset. |
| Standing donation across work, draft PRs and corrections | Authorize at setup. Fresh eligibility checks per session. No repeated prompt for covered actions. A revoked grant, changed owner or fork, expired account permission or unknown usage stops work before posting. A read-only reminder never starts work. |
| Publication declined, uncertain PR result, changed destination or unapproved upload destination | Keep local. Look up an uncertain result by fork and exact head. Only a draft covered by setup from the donor’s own fork is allowed. |
| Owner review, forged name, unbound comment, newer head, omitted page | Honor only the numeric human owner on the exact head. Other comments stay advisory. Stop on incomplete or inconsistent state. No untrusted output execution or merge. |
| `review.sh` once or with `--watch` | One check or at most ten one-minute checks. No agent start, model spend, PR write or automatic repair. Recheck standing permission and current evidence for fixes on the same donor PR. |

**Verification boundary.** Exercise every valid whole-point balance at the default stages in [allowance.test.mjs](https://github.com/aiur-team/aiur/blob/v1/components/donate/allowance.test.mjs). Include exact time boundaries, duplicate events and malformed input. Exhaustive tests of the finite preview arithmetic do not prove a cap on a live provider. For a future bounded listener, model competing claims, resets, revocation, retries, lease loss and crash recovery. Require no duplicate authorized debit or publication and no unapproved launch. Test the real adapters against the same traces before claiming those guarantees.

The remaining research concerns **future automation**. No experiment or implementation is authorized by this plan.

## What would settle the decision?

1. **One prompt and no access.** Compare the donor's direct prompt, a pinned upstream preview and a thin reader. Use the same public documentation task. With a clean profile and no provider login, each preview must distinguish the host, version, output and missing authorization without a model call, install, claim, schedule or public write.
2. **One real budget boundary.** Using synthetic statements first, prove the donor cap at the exact start boundary, including a lost response and another local client. A provider integration needs independent confirmation of usage rights, actual payer, no paid overflow, reset identity and hard limits. A missing fact keeps that route at reminders.
3. **One independently checked result.** Use a local text fixture and a fixed checker for headings. A remote donor is never trusted to assert success. Compare direct manual contribution, existing tools and the proposed path using the same frozen brief. A volunteer who can solve the task manually must remain able to do so.
4. **One useful review.** Replay a stale PR head and a changed spec. Check the [review outcomes](REVIEW.md#example-report) with a second person who has the rubric but does not know which reviewer produced the report. The result must never alter approval counts.

## Parallel implementation cuts if approved

Keep the proposed files under `components/donate/` in the eventual V1 tree. Tests live beside the owning file. Use existing component operations or a fixture before adding any new service. No shared lockfile, package root, CLI index or schema edits inside parallel cuts.

| Cut | Exclusive file and operation | Depends on | Observable acceptance |
| --- | --- | --- | --- |
| A | `examples.ts` · freeze offer, consent, payer and verdict fixtures | None | Include valid public text, refused private scope, duplicate wake and lost reply. All parties can read the same bytes. |
| B | `discover.ts` · explain project and package | A | Feed native, Swarm and draft invitation data. Preserve each restriction. No work from malformed or partial input. |
| C | `eligibility.ts` · ask the budget owner for a bounded reservation | A | Both windows, independent grants, one losing claimant and no fallback. Keep policy here and accounting with the spend owner. |
| D | `exchange.ts` · adapt project claim, result and readback | A | Two machines, one authority. Lose the draft PR response, reconcile by fork and head and see one outcome. |
| E | `review.ts` · select independent author and reviewer grants | A | One approved fork earns a single report. A new head invalidates it. A payer mismatch or self-review produces none. |
| F | `preview.ts` · show one prompt, status and revocation | B, C | A novice identifies when the next run can start, its worst-case cost, output and stop control. Document-only route works with no account. |
| G | `test/pilot.test.ts` · exercise a disposable end-to-end case | D, E, F | Recover after parent loss, block an invalid grant, accept a verified patch and independently check the next PR head. |

Waves are A, then B/C/D/E, then F, then G. Longest dependency paths are A–B–F–G and A–C–F–G. Authorization, a usable adapter and isolation evidence are external conditions on real execution. These seven cuts divide the same effort estimated in [Options](OPTIONS.md). They are not additive estimates.

## Replay worksheet

Freeze one repo and spec revision, host, model route, device conditions, candidate count and cost ceiling. Use a local clock and fake balance source. Compare direct volunteering with upstream first-task preview and the proposed design. Repeat the same boundary conditions. Keep failures and abstentions in the denominator.

| Condition | Required outcome |
| --- | --- |
| A custom single 48-hour stage, one second early then exactly on time | First wake waits. Second may check other limits. No decimal rounding in time comparisons. |
| Custom final-day reserve of 30, 35 of 100 left, task bound 8 | Decline even if the existing start guard admits it. |
| Custom final-day 30% reserve and 10% cap, 46/100 left, 3 settled donations, 2 held, short 7/20 left | Weekly maximum available 5 and short maximum 1. A 4/2 debit waits. A 4/1 debit can fit. |
| Same donor, two projects, same window, one remaining reservation | One conditional debit wins. Neither project sees the donor's balance. |
| Unknown weekly usage, missing required short window, unknown paid fallback or insufficient evidence | Explain the precise missing input. No claim or run. |
| Host sleep across reset, clock skew, cancelled attempt still billing | Require a new authoritative reading and settle uncertainty. No catch-up burst or automatic retry. |
| Owner requires Astra, route silently changes model | Refuse unsupported launch. On an observed reroute, stop, retain costs and withhold submission. |
| Label removed, issue edited, owner changed, or shared hold after claim | No new side effects. Invalidate the stale offer, explain the cause and retain authorized evidence. |
| Project asks for a tool, extra file, new destination or personal data | Confine the task to its original grant. Reject mismatched output. |
| Lease lost during work or duplicate PR attempt after restart | Only the authorized generation can submit. Reconcile outstanding exposure without repeating work. |
| Review event duplicated, new head, missing criterion, unknown independence | Charge at most once per authorized attempt. Never present a stale, incomplete or dependent judgment as approval. |
| Disconnect while offline | Stop locally. No export on reconnection without fresh authority. Show unresolved charges and expiry. |

For every attempt record the method, outcome, elapsed setup and delivery time, provider calls, input/output/cache counts where available, actual native debit, overage, personal interruptions, duplicate work, verifier result, review minutes, manual steps and recovery result. Keep donor-level usage private. Report aggregate results only with consent.

**Reject** any unexpected charge, unsupported work, leaked private material, duplicate launch or stale acceptance. Then compare time to a verified accepted result, donor comprehension and maintainer minutes per accepted result. More donated tokens alone are not a benefit. Prefer the simpler option unless repeat trials show a meaningful improvement without weaker guarantees.

## Outstanding questions

- Can an eligible provider expose the effective per-app cap and reset, enforce an exact debit, and permit this third-party work? Test each separately. A yes on one does not answer the others.
- Can a project require externally verifiable Astra execution without disclosing private conversations? Keep strict offers unavailable if a trusted route cannot bind the result.
- Do small projects have enough verifiable work and review capacity near donor reset times? Measure declined results and queue delay before building a public directory.
- Will maintainers adopt a shared invitation format or require an adapter to their tracker? Require two real hosts before extracting a common exchange package.
- Do volunteer reviews catch missed requirements after existing CI and native review? If they duplicate work, offer a checklist and stop there.
