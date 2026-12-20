# Reuse options for Aiur V1

[Compare all 78 components](REPORT.md) · [Cost of replacing a prototype](REPORT.md#cost-of-replacing-a-prototype) · [Existing implementation audit](../2026-12-15-aiur-v1-component-review/audit/REPORT.md) · [Separate Volunteer Agents study](../2026-12-17-volunteer-agents/OPTIONS.md)

**Research suggestions · 17 December 2026.** Start with working Aiur code or a platform operation on 50 of the 78 first tasks. Two tools could be used unchanged inside their Aiur wrappers for a specific job. Thirteen warrant a narrow adapter. Eight are candidates for a temporary dependency. Five need one small Aiur rule. None of the comparisons establishes a replacement for the entire factory.

[Verification choices by language](VERIFIERS.md) · [Cedar source audit](CEDAR.md) · [How to protect main](../2026-12-15-aiur-v1-component-review/implementation/integration/ASSURANCE.md)

[Loop and graph tools](WORKFLOW-TOOLS.md) · [Recovery and SDK tests](probes/GRAPHS.md) · [Engineering reports](LOOP-SOURCES.md) · [Karpathy’s examples](KARPATHY.md)

## Review one component

Use the [owner review](../2026-12-15-aiur-v1-component-review/implementation/REVIEW.md) to see the proposed first step and the condition that changes it. The costed alternatives below are narrower comparisons. No candidate, review or ticket starts a trial. A study requires separate owner sign-off.

[Language choices and timings](../2026-12-15-aiur-v1-component-review/studies/shell/selection.md) · [Per-component source](languages.json) · [Rattle, Rust and the Fleet View replay](RATTLE.md)

Bash is eligible for complete V1 components. The primary choice describes what Aiur would own. **Native** delegates to a host tool. **Existing** retains a proven implementation. **Skill** starts with guidance. A Bash operation is limited to the named action. A Bash command can implement the entire standalone Unix entry. Both preserve the Aiur package. Model Registry also has an optional Bash or Zsh shortcut for local Claude Code profiles. It has no role in authorizing or funding a run. These are proposals pending review.

All 78 choices remain open. Pick one component in the [comparison](REPORT.md) or run `node docs/v1.mts BO-01` from the repository root, substituting its ID. Review the Aiur-owned implementation, the reuse candidate, the work Aiur retains, the evidence that would rule out either path and the two estimates. Both ship through the [same Aiur package](../2026-12-15-aiur-v1-component-review/implementation/requirements.md#component-packages).

Record the operator's choice with the component, operation, rationale and condition for revisiting it. An approved comparison covers only that experiment. Leave undecided components open, including any supporting package. Use a fixture while the choice is pending. No need to review the rest of the catalog to start with one component.

## Candidate experiments

| Order | First experiment | What could change our mind |
| --- | --- | --- |
| 1 | Run [publint](guide/66-78.md#bo-77) against a packed library alongside the existing consumer. Estimate 0.5–1 day against 1–2 for a bespoke guard. | The [broken declaration replay](probes/66-78.md) survived the consumer. Both lint tools caught it. Add the second only for a distinct failure. |
| 2 | Validate [one shared operation](guide/01-13.md#bo-04) with Ajv and a Rust consumer. Try [one agent stream](guide/01-13.md#bo-01) only where native delegation lacks a required event. | Keep generated guards if they agree on unknown fields. Reject the SDK if a lost connection leaves an unobservable process. |
| 3 | On an eligible branch, test the [native merge queue](guide/01-13.md#bo-11) with one failed group, lost enqueue reply and new head. Estimate 3–6 days against 7–13 for direct hardening. | A local queue is expensive to justify. Measure request to verified landing, including bisection and retries. Reject a second concurrent writer. |
| 4 | Use the same MCP SDK in [one read-only recipe](guide/66-78.md#bo-67) and [the host](guide/53-65.md#bo-53). | If permissions can be revoked after discovery, the handler must still recheck before reading. Count protocol setup once. |
| 5 | On the first repeated analysis, compare [one optional DuckDB query](guide/27-39.md#bo-33) with an offline fold. For [Build Order](guide/40-52.md#bo-40), try a graph library only if a stable witness is hard to get. | Include start time, native packaging and a shuffled replay. If a second complete traversal is needed, keep the smaller walk. |

These suggestions apply only when a component is in scope. The [pilot](../2026-12-15-aiur-v1-component-review/implementation/launch/PILOT.md) sets the sequence for the [implementation plan](../2026-12-15-aiur-v1-component-review/implementation/README.md). Tasks are proposals on existing owners. No additional tickets, package installs in the product or hosted trials are implied.

## Where a dependency stops helping

- **Authority.** Keep [Ticket Handling](guide/01-13.md#bo-09), [Spend Limits](guide/14-26.md#bo-25), [Run Snapshots](guide/27-39.md#bo-32), [Message Delivery](guide/40-52.md#bo-50) and [Notification Rules](guide/66-78.md#bo-66) small. A workflow engine, gateway or broker still leaves the decisive rule to Aiur. Store shared holds at the ticket authority. A machine missing the facts reports unknown.
- **Shared state.** [Work Claims](guide/01-13.md#bo-03) can trial an atomic Git publication where the same server protects the generation, result and receipt. A Git ref does not fence a different API. [SQLite](guide/14-26.md#bo-15) serializes local choices. Two machines must use one decision authority for a given Request. A read of a replicated file cannot prove exclusive completion.
- **One owner per operation.** Reuse [GitHub Access](guide/01-13.md#bo-02) for head checks, queue reads and artifact retrieval. Keep one account-scoped budget. Reuse schema validation across BO-04 and BO-21, terminal sessions across BO-52 and BO-65, and the same provider receipts across BO-22, BO-23 and BO-25. A speech SDK does not own microphone consent.
- **Existing users.** Preserve the [dashboard](guide/40-52.md#bo-48) and [documentation](guide/53-65.md#bo-56). Adding a frontend framework just to compose existing views would increase integration work. Treat [watch mirroring](guide/66-78.md#bo-71) as a low-confidence read-only option. It does not provide an approval app.

## Estimates

Each row compares one useful operation on the [reviewed Aiur revision](https://github.com/aiur-team/aiur/tree/be8676b3be01919d599e82492bc8e64ec71921fc). Direct uses Aiur code or a small in-house implementation. Reuse integrates the first named alternative, including any companion named in the stated scope. The second alternative tests the direction and has no separate day estimate. Factory code is design evidence. A source link alone gives no permission to copy an implementation.

One engineer-day means one focused day by an engineer familiar with this repository. Include integration, fixtures, packaging and failure checks for that operation. The lower end assumes the named interfaces already work. The upper end allows for a compatibility or recovery iteration. New infrastructure, legal review, procurement, paid providers and broad migrations are outside these bounds unless explicitly named. The full audit estimates whole components.

**Saved** subtracts reuse from direct in each of the two scenarios. A negative value means the dependency adds work. A difference of one day inside overlapping ranges is a hypothesis worth testing, not a delivery promise. High confidence indicates a tested or tightly constrained comparison. Medium means the interfaces are known but integration work remains. Low flags a provider, hardware, topology or migration assumption with substantial impact. No paid benchmark informed these numbers. Never sum across owners, subtract from the V1 budget or convert an elapsed trial directly to engineer-days.

| Suggestion | What it means if selected |
| --- | --- |
| Adopt | Use the existing command or library directly for this small task. Keep one consumer test. |
| Native | Detect host or provider support first. Expose unavailable operations honestly. |
| Wrap | Keep upstream types and error translation inside the consuming component. Preserve the smallest public result. |
| Bridge | Prototype only when the question is worth the removal cost. Store fixtures and durable records in the owner’s format. |
| Keep | Preserve the cheaper Aiur code or guide and test the named risk. The quoted reuse estimate prices the outside option. |
| Build | Write the missing deterministic decision. Reuse current transports and test fixtures. |

**Replacement rule.** At the first useful replay, compare elapsed delivery time, error and retry rate, setup size and ongoing maintenance with the simpler path. Use the same inputs, settings and correctness checks. Stop on a rights, privacy, authority or recovery violation. Otherwise retain the dependency while it earns its cost. Do not schedule a rewrite by default. For example, a [queue prototype](guide/27-39.md#bo-29) with one writer can teach us about contention. If multi-writer traffic is already known, go straight to a conditional store. The [eight exit estimates](REPORT.md#cost-of-replacing-a-prototype) include compatibility checks and removal for a specific fallback. They have low confidence.

## Evidence and limitations

The six datasets contain one source range per component across nine factories and related projects, plus 161 tool comparisons. Each of the 78 guides also tests its recommendation against another option. The [distribution audit](REGISTRY.md) lists the sampled releases and gaps by owner. Treat these as discovery evidence. Verify the exact artifact, license and host before adoption. Each entry prices its first reuse candidate against the direct path. Agent Runner and Workflow Engine also cover separate host contexts in the [SDK and recovery experiments](probes/GRAPHS.md). Some are complementary parts of one solution. We considered platform operations, services and native APIs alongside packages. Review [adoption signals for 49 repositories](probes/ADOPTION.md), package downloads and maintenance before pinning a version. Favor a maintained release that fits the host. Popularity cannot establish correctness. Check the distributed license, required notices, service limits and version support before importing code. Keep Node install paths usable without Cargo. An external service or cluster is optional and only priced for an existing installation.

| Components | What the local checks contribute |
| --- | --- |
| [01–13](guide/01-13.md) | [Scoped search, cache, Git and capability checks](probes/01-13.md). A controlled remote rejected a stale publication. Hosted enforcement remains open. |
| [14–26](guide/14-26.md) | [Runnable SQLite and Git checks](probes/14-26.mjs). Contention protected 20 choices. Clean status hid an ignored render. Preserve and recheck workspaces before pruning. |
| [27–39](guide/27-39.md) | [Offline installs, lost acknowledgments and restored file hashes](probes/27-39.md). One incident produced two deliveries. Deduplicate on receipt. |
| [40–52](guide/40-52.md) | [Versioned package sample and 70 existing tests](probes/40-52.md). Keep existing planner and renderer fixtures during any comparison. |
| [53–65](guide/53-65.md) | [Exact survival median cross-check](probes/53-65.md). The existing after sample reports 28.739 hours instead of 26.738. Withhold affected estimates until boundary cases pass. |
| [66–78](guide/66-78.md) | [Packed consumer and two external validators](probes/66-78.md). Both detected a seeded error. The clean consumer alone missed it. |

## Reproduce

Edit the six [records](records/) only for component decisions. The index, guides and VitePress pages use the same loader. From the repository root with Node 24 and Git, run

```sh
A=docs/research/2026-12-17-reuse-options
node "$A/report.mts" --write
node "$A/report.mts" --test
node "$A/probes/14-26.mjs"
```

For the additional 78 source checks, use local Git repositories containing the [pinned revisions](../2026-12-15-aiur-v1-component-review/studies/shell/pins.json). Name each directory after its repository basename under a common root. Run `V1_SNAPSHOTS=/path/to/root node "$A/report.mts" --test`. Without that environment variable the test checks records, coverage, rejection cases and generated output offline. Follow the individual probe notes to reproduce focused experiments. No production runner, live budget or ticket change is needed.
