# One owner per decision in Aiur V1

1 January 2027 · [V1 `047613f3`][base] · [Full component and feature map][map] · Research for owner review

**I found two repeated decisions across components and one smaller copy inside a component.** One can change a verdict today. None requires a new service. The biggest obstacle to an outside worker is separate. Sharing the selection algorithm still leaves the worker unable to start or resume if the published queue offers no usable claims.

| Order | Finding | Evidence | Smallest decision for the owner |
| --- | --- | --- | --- |
| 1 | Worker continuity across queue publication, review and base changes | [104 offers, zero claimable][qview]. The [field plan][trial] still requires two actual returns. | Make the whole worker loop the first acceptance target for [#10456][o10456]. Keep outside work stopped pending a separate decision. |
| 2 | Branch Health and PR Check interpret reruns independently | An older row without trigger metadata can make the same later success count in one reader and remain unknown in the other. | Put the common identity and attempt rule in PR Check. Settle the older-row policy before changing either verdict. |
| 3 | Donate reconstructs Scheduler’s queue view | Confirmed duplicate derivation. [The recorded comparison][op10770] agreed on 6,144 valid pages. | Retain the existing issue and its prerequisites. Move the shared read to the existing Scheduler reader. |
| 4 | Code Health’s example chooses the winning owner a second time | Same strongest-match decision twice in one caller. No observed conflicting result. | Return the winning map from the existing rule when that example is next changed. |

## How I distinguished reuse from drift

I compared the question, scope, input revision, state that can be changed and result. A case claim assigns a response. A file claim reserves a writer. When an adapter and its scheduler each reconstruct file conflicts from the same page, the decision exists twice even if today’s answers match. I checked the [declared groups][g] and [interfaces][i] against the implementation, composition examples and skill-only paths. I then traced high-risk overlaps from caller to owner and looked for a case that would force the two answers apart. The [map][map] gives the boundary and evidence for every row.

### 1. Workers need the same route through the factory

The [earlier Donate study][previous] found two disagreements in selection and quota age. Its recheck at `2dcb0bf3` recorded both corrections. The current code confirms those calls. Treating those old issues as current would send us back to the wrong work.

- [Build Order][order] decides what depends on what. [Build Queue][queue] owns ordered groups, holds and moves. [Scheduler][splan] chooses among eligible steps. [Donate][choose] calls that planner and [uses the same][desk] [reservation route][reserve]. I found no independent donor sort or second durable writer authority in this path.
- [Donate’s reader][don] and [Scheduler’s reader][sched] both derive groups, the prerequisite graph, serialization partners, positions and file occupancy. The first can exclude a task before the planner sees it. [#10770][op10770] already covers this. Keep [consent, origin and own-pickup checks][donbounds] in the adapter. Compare ordered candidates, reasons and occupied paths with an equal-terms control, then change just one eligibility fact.
- **Selection and continuation differ.** The [command path][cont] still ends the saved pickup on a base change. [The helper][gate] and [shared join][join] describe a more selective decision. A positive answer requires the same operation and tip on both sides. [#10797][op10797] records the harder case where a competing PR or reopened prerequisite can be lost in recheck. Cover [assigned inputs][op10773] and [the command boundary][op10602] together. Preserve the [fixed-base trial agreement][o10538]. An unrelated landing must never become implicit permission.
- **Separate a real wait from no work.** Compare the same worker and same offer with and without an outside identity. Ask what each can actually reserve, run, return, revise and pick up next while a prior draft waits. Count delivered changes and idle time. A planning projection, a passing fixture or a posted message cannot show this outcome.

### 2. Review can disagree about the same rerun

[The public contract][guide] and [BO-06][bo6] explicitly assign the pure identity and rerun rule to PR Check. [Branch Health][bh] instead filters the trigger and orders attempts itself after [scoping to the tip][tip]. [PR Check][pr] filters possible matches, [orders the surviving attempts][prn] and verifies the source of the latest. Both paths have concrete callers in [branch reporting][call2] and [ticket checkpoints][call1].

Use a complete listing on one revision with one required workflow, event, ref, check and producer. Give the two runs distinct attempt IDs and unambiguous orders. Only the trigger of the failed run is missing.

| Evidence, oldest first | PR Check | Branch Health |
| --- | --- | --- |
| Only a fully identified success | Satisfied | Pass |
| Unknown-source failure at 0, identified success at 1 | Satisfied | Unknown |
| Identified success at 1, unknown-source failure at 2 | Unknown source | Unknown |

This is a **source trace**. The [PR fixture][pt] states the older and newer cases. Branch Health [tests the missing origin][bt] and returns `unknown` at line 48 before it compares orders. No incident count or deployed behavior is inferred.

**Recommendation.** Preserve uncertainty for a missing or tied latest order, contrary copies of the same attempt and incomplete pages. Where a verified order spans the candidate histories, use the PR rule for a provably older incomplete row. If that ordering guarantee is absent, keep the result unknown. Agree on that contract first. Run the same table through both public callers in both input orders. Keep branch-tip selection, PR-specific matching, [artifact receipt checks][prv] and review thresholds with their current owners. Sharing a pure rule requires no service dependency.

### 3. A smaller copy inside Code Health

The [ownership rule][own] validates matches and finds the unique owner at maximum specificity. The [example][own2] computes this again to supply the [dependency check][own3]. The example already calls the first operation. Expose the resolved mapping alongside ambiguous and unowned findings. Keep [the example tests][own4] independent. Two strongest matches for one owner should resolve. Two equally strong different owners should stay ambiguous. This is a maintenance risk inside BO-12.

## Boundaries to clarify before adding features

| Boundary | Evidence and recommendation |
| --- | --- |
| Prewarming and checkout | [The contract][warm] promises a usable checkout after failed warmup. [Scheduler][workspace] calls the existing workspace path. A [busy seed builder][warm1] can cause [an early hold][warm2], while [a restore miss][warm3] can fall through to local setup. Separate optional cache miss, exhausted deadline, occupied path and failed required setup. Verify a safe cold checkout for an optional miss. Keep package and dependency semantics in the [existing workspace tools][tool]. |
| Model freshness | [Donate][modelin] [parses provider catalogs][model] to require the current eligible family release. [Model Registry][provider] resolves an approved model or alias from a supplied catalog. They answer different questions. A supported older pin can be valid for the project while a donor requires the current release. Feed one catalog into BO-24 if another caller needs the same parser. Do not infer that the donor rule should disappear. |
| Warning inbox | [Watches][events] follow evidence. [Inbox cases][inbox] have defined sources. [Unread previews][prev] display metadata. [Listeners][policy] route attention. A missing piece for richer warnings is a current source that can supersede and resolve an observation on the affected claim. First verify a live need. Avoid another inbox, dependency resolver or polling service. |
| Verification and packaging | [Verify][evid] describes evidence and its bounds. [Tests][tests] matches cases. [Review][approve] decides approval and findings. [Merge][land] checks current admission and supplied receipts. A checked model grants no further action. |
| Donor capacity | [Usage][usage] owns counters. [Allowance][allowance] uses quota freshness and applies personal limits. [Spend Limits][budget] owns a shared reservation. [The listener example][lt] calls attention policy. Neither a callback example nor the [target spec][terms] establishes a running meter, recurring host or completed review. |

## Reuse worth preserving

- [Planning views][board] join scoped holds, ranks and tracking facts. [Dashboard moves][appender] use Queue operations. A display rank counts open rows and can legitimately differ from absolute insertion position.
- [Trigger review routing][trigger] consults [Ticket eligibility][decide] and the workflow round. Keeping the ready-event ledger is a distinct responsibility from deciding who may change the ticket.
- [Telemetry][log] owns capture and import. [Replay][hist] imports its observation type. Canonical event identity can be shared without making every reader an event publisher.
- [Shared Contracts][rules] checks the operation declaration. [CLI][cmd], [MCP][mcp] and [HTTP][api] take validation as an input. [SDK][sdk] consumes a selection. Local alias, route and installed-major checks govern different interfaces. Counting imports alone misses these relationships.

## Implications for contributors

[The contribution guide][skills], [implementation guidance][pony] and [review guidance][cr] already require reuse and a caller check. [Code Health][advice] can find duplicate operation IDs in a supplied graph. The two independent rerun algorithms use different names, so that check alone cannot find this example. I cannot establish which guide a particular author saw, or that a missed step caused the duplication.

**Recommended refinement after sign-off.** Use one line of the [existing handoff][sc] to name the question, current owner, other caller and allowed difference. If two callers must agree, attach the result on one ordinary input and one input where the previous code could differ. If the assignment excludes the owner’s files, record the missing owner change for the lead instead of creating a local fallback. A reviewer should trace the visible result through both callers. Preserve independent expected answers in tests. No new approval, registry, skill or mandatory tool is needed.

A concrete handoff would read “BO-10 selects the latest run. BO-06 supplies the tip. Compare missing trigger identity before and after a known success, including reversed input order. Keep tied latest attempts unknown.”

## Coverage and limits

- [Inventory][map] covers 76 active briefs and four compositions, including 11 skill-led tools without their own package. It keeps three parked briefs separate. I checked the three public groups explicitly marked for shared implementation and the individual brief boundaries.
- I compared 111 active top-level interface rows, eight nested entries and eleven proposed commands against the public group entries. Two cross-owner names recur. Tracker and Events both expose `read`. Repo Events and Telemetry both expose `observe`. These act on different objects. All 63 `aiur` command paths in this design screen, including proposed paths and help, were distinct after removing operands and flags. The separate Node invocation for Donate is outside that count. The 67 package manifests have distinct names and 272 distinct package plus export keys. Names alone cannot establish behavior or installation.
- A static screen covered 417 component source and example files, including 107 under examples, plus 21 repository helpers. It compared four consecutive meaningful trimmed lines with at least 68 characters in total, then seven lines with identifiers normalized and at least 84 characters. It omitted short lines, comments, imports and type-only headers, and capped earlier matches per fragment at 24. Of 44 exact file pairs, 29 crossed top-level component or script boundaries. Common storage, type and formatting idioms dominated. I used these as leads alongside owner references, named exports, call sites and selected tests. Similar code can serve independent decisions and different bodies can implement the same decision.
- This is a point-in-time design and source audit. It does not establish the absence of other overlaps, inspect every dynamic binding or certify a release. Counts from earlier comparisons are attributed to their records. No implementation, live trial or new experiment was performed. The next acceptance question is whether two equally eligible workers can keep contributing on a changing project.

[base]: https://github.com/aiur-team/aiur/tree/047613f328d4097976b95de754681cba31bbd785
[map]: COMPONENTS.md
[qview]: https://github.com/aiur-team/aiur/blob/c165b87f8608f562e2b9a1c05750030eee93bd50/docs/product-review/queue/README.md
[trial]: https://github.com/aiur-team/aiur/blob/c165b87f8608f562e2b9a1c05750030eee93bd50/docs/product-review/queue/TRIAL.md
[o10456]: https://github.com/aiur-team/aiur/issues/10456
[op10770]: https://github.com/aiur-team/aiur/issues/10770
[g]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/groups.json
[i]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/interfaces.json
[previous]: https://github.com/aiur-team/aiur/blob/c165b87f8608f562e2b9a1c05750030eee93bd50/docs/product-review/2027-01-01-component-responsibilities/README.md
[order]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-build-order/planner/analyzeOrder.ts#L18-L40
[queue]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-queue/src/queue.ts#L183-L226
[splan]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-scheduler/examples/maintainers.mts#L183-L198
[choose]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/plan.mjs#L204-L245
[desk]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/desk.mts#L10-L11
[reserve]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/desk.mts#L211-L225
[don]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/queue.ts#L111-L163
[sched]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-scheduler/examples/queue.mts#L45-L93
[donbounds]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/queue.ts#L73-L104
[cont]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/dispatch.mjs#L112-L120
[gate]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/pickup.ts#L94-L114
[join]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-scheduler/examples/continuation-join.mts#L3-L36
[op10797]: https://github.com/aiur-team/aiur/issues/10797
[op10773]: https://github.com/aiur-team/aiur/issues/10773
[op10602]: https://github.com/aiur-team/aiur/issues/10602
[o10538]: https://github.com/aiur-team/aiur/issues/10538
[guide]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#L167-L171
[bo6]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-06.md#L50-L64
[bh]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/main-branch-health/src/health.ts#L39-L84
[tip]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/main-branch-health/src/health.ts#L104-L117
[pr]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/pr-evidence-check/src/checks.ts#L82-L106
[prn]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/pr-evidence-check/src/checks.ts#L57-L61
[call2]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/main-branch-health/examples/branch.mts#L21-L29
[call1]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-tickets/examples/checkpoint.mts#L99-L108
[pt]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/pr-evidence-check/src/checks.test.ts#L65-L76
[bt]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/main-branch-health/src/health.test.ts#L104-L110
[prv]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/pr-evidence-check/src/verify.ts#L72-L90
[own]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-code-health/src/ownership.ts#L9-L32
[own2]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-code-health/examples/review-change.mts#L39-L45
[own3]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-code-health/examples/review-change.mts#L67-L78
[own4]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-code-health/examples/review-change.test.mts#L124-L151
[warm]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/GROUPS.md#L105-L109
[workspace]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-scheduler/examples/prepare.mts#L46-L65
[warm1]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/workspace-prewarming/examples/ready.mts#L109-L120
[warm2]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/workspace-prewarming/examples/ready.mts#L174-L190
[warm3]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/workspace-prewarming/examples/ready.mts#L208-L229
[tool]: ../2027-01-01-collision-awareness/tooling-and-alerts.md
[modelin]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/donate.mjs#L40-L45
[model]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/models.mjs#L39-L76
[provider]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-providers/choose.ts#L67-L102
[events]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/event-journal/watches.ts
[inbox]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/attention-inbox/src/inbox.ts
[prev]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/attention-inbox/src/preview.ts#L62-L96
[policy]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/message-delivery/policy.ts#L34-L80
[evid]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/verify/src/evidence.ts
[tests]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-testing/src/assess.ts
[approve]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/review-policy/findings.ts#L67-L84
[land]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/merge-queue/src/admit.ts#L21-L47
[usage]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-usage/events.ts#L114-L130
[allowance]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/allowance.mjs#L61-L80
[budget]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/spend-limits/quote.ts#L24-L43
[lt]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/donate/examples/listener.mts#L109-L141
[terms]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/spec/volunteer-agents.md#L146-L163
[board]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/build-activity-board/src/planning.ts#L114-L157
[appender]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/dashboard/src/build-priority-owner.ts#L61-L96
[trigger]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-triggers/review.ts#L65-L102
[decide]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-tickets/src/reconcile.ts#L247-L281
[log]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-telemetry/src/import.ts
[hist]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/run-snapshots/src/snapshot.ts
[rules]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/shared-contracts/src/declaration.ts#L55-L96
[cmd]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/cli/commands.ts#L46-L57
[mcp]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/mcp-server/src/reads.ts#L58-L75
[api]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/web-api-host/routes.ts#L44-L67
[sdk]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/aiur-sdk/bind.ts#L21-L42
[skills]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/CONTRIBUTING.md#L97-L105
[pony]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/.agents/skills/aiur-ponytail/SKILL.md#L9-L14
[cr]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/.agents/skills/aiur-code-review/SKILL.md#L13-L14
[advice]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/components/group-code-health/src/dependencies.ts#L65-L98
[sc]: https://github.com/aiur-team/aiur/blob/047613f328d4097976b95de754681cba31bbd785/docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/HANDOFFS.md#L3-L25
