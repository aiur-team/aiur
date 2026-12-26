# Contribute to Aiur V1

Start with [AGENTS.md](AGENTS.md) and one scoped brief, for example `node docs/v1.mts 9061`. Giving spare allowance? Follow [Donate](components/donate/SKILL.md). Every incoming change is reviewed under [SECURITY.md](SECURITY.md).

Use the [repo skills](CONTRIBUTORS.md) for planning, test-first work and review. Select the matching language guide. Use these files from trusted V1 even when your client has no skill discovery.

## Source standards

These rules cover everyone writing or reviewing Aiur V1. Follow them for fixes, tools, tests and executable models too.

- **One job per function.** Name the decision or effect. Keep related work together. Prefer explicit inputs, early returns and a short path through the ordinary case. Extract a helper when it gives a separate decision a useful name and makes the caller easier to follow.
- **One owner per rule.** Find the existing operation, type or fixture first. When callers must agree on the same rule, reuse its owner. Keep an abstraction only if it simplifies the callers. Keep provider details in adapters. Similar syntax alone is a poor reason to couple two decisions. Keep the expected answer in a test independent of the code it checks.
- **Keep related logic readable.** Aim for fewer than 250 lines per production file. At 300, check whether a split would reduce the number of things a reader has to track. Production files have no hard cap. For example, keep a 500-line component together if splitting it would scatter one flow across mutually dependent files. Tests and executable decision models have a single limit of 1,000 lines, with no shorter target.

The test limit counts imports, comments and blank lines. When splitting, use a real boundary and preserve public imports, test discovery and coverage. Never pack statements, hide logic in strings or data, or drop checks to fit.

### Document the caller’s contract

Describe what the caller can rely on and update it with the behavior. Include units, effects, refusal or uncertainty when they change what a caller should do. Keep signatures in the code.

| Surface | Write |
| --- | --- |
| TypeScript and JavaScript | Put a concise `/** … */` above public methods and every directly named exported function, constant, type and interface in component source, including `.mts` and `.mjs`. Use `@param name - …` and `@returns …` for non-obvious inputs and results. Mark helpers kept out of public API docs with `@internal`. |
| Rust | Put `///` above public items. |
| Bash | Put `##` above public commands and functions. |

Maintainers run the [Source API check](docs/api.md#maintainer) before publishing. It checks named exports and skips fixtures, demos, examples, tests and tools. Review method comments by hand.

Keep inline comments rare. State a reason a reader cannot infer, or give a short example for a tricky regex, such as `// Accept ticket-42, reject ticket-042.`

### Use a component from an agent

Use the [approved operation](docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/HANDOFFS.md#before-writing-a-helper) through its smallest supported interface. Check its inputs, authority, result and recovery path. A skill can explain a decision. Its owner enforces it. For a lost launch reply, ask Runner for the original receipt before considering a retry. Pass the reference to the next agent.

In another repository, follow [that project’s guidance](docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/STEERING.md#use-it-in-one-checkout-today) for its own code. Keep Aiur’s API contract at the integration boundary.

## Before coding

For a consequential decision, use [Verify](components/verify/SKILL.md) to choose a check, record its limits and replay a failing example. Keep the owner’s required tests in place.

1. **Name the rule, its inputs and its assumptions.** An assumption is what the caller, store or provider must already guarantee.
2. **Fix the expected result first.** Take it from the ticket, the spec or an example worked by hand. Never copy it from what the code returns.
3. **Separate the decision from its effects where practical.** Write the decision as a function of its inputs. Pass in the time, stored state, random values and replies. Keep network calls, writes and launches outside it.
4. **Test the real function with controlled inputs.** Do not test a copy of its logic. Check the effect in its own test, at the real boundary or a named simulation.

**Example.** [#9061](https://github.com/aiur-team/aiur/issues/9061) reserves an attempt. Its rule is that the same intent reserves once and a changed payload is refused. A test can show that with a local store and zero launches. It cannot show that a lost launch reply starts at most one worker. That happens at the provider, and [#9063](https://github.com/aiur-team/aiur/issues/9063) owns it. So #9061 writes it under Gap.

## Exercise the feature

Use the [feature catalog](TESTING.md) and [check the affected callers](TESTING.md#check-the-changed-components). Register data or subprocess inputs alongside the selector tests. Run `node scripts/test-components.mts --for SLUG` on a trusted checkout. Include the consuming component when a result crosses a boundary. Keep live checks separate and opt-in.

When a TypeScript operation ships, give its owner an explicit export with matching types in its private manifest. Use a subpath for a selectable feature. Separate packages when callers need independent installs, targets or authority. Declare cross-package imports, keep optional features out of independent entries, and [test the packed result](TESTING.md#check-a-package). For a source-only scope, record the unpackaged file for its owner. Keep the scope intact. The delivery audit requires the package before release.

## Measure a change

For a full baseline in a trusted Node 24.2+ checkout run `node --test checks/*.test.mjs` for repository rules and `node scripts/test-components.mts` for component tests. Use `--list` to check selection. Reviewers follow [SECURITY.md](SECURITY.md) and never run an incoming contribution.

For a performance claim, name the metric and unit, direction, threshold, workload, cutoff and required correctness checks **before** editing. Save the baseline on the old revision. Repeat on the new revision under the same conditions, including cold or warm state. Keep failures, incomplete cases, reruns and unknown usage. Report both revisions and coverage. A faster result with missing work or worse correctness is inconclusive.

**Use a clean checkout.** Save each run outside it. Even ignored build files prevent a clean baseline. Set `AIUR_CHECK_CACHE=cold` or `warm` only when known. This records your declaration without warming or clearing anything. Keep raw logs private. Share the filtered export.

```bash
set -o pipefail
run=$(mktemp)
node scripts/test-components.mts | tee "$run"
node components/group-delivery/checks.mts "$run"
node components/group-delivery/checks.mts --json "$run"
```

The summary shows seconds. JSON records milliseconds. File timings overlap. Never sum them. Keep interrupted logs and every retry. Each local invocation gets a new ID. The operator keeps them together. A failed run still has a report.

For trusted GitHub runs save the **Run isolated component tests** step. It includes base, head, tested commit and attempt. A scoped run reports selected cases only. CI requires all three manager probes when it selects that consumer suite. A rerun alone cannot establish an improvement. See [the measurement contract](docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/EXPERIMENTS.md#ordinary-component-checks).

Telemetry records observations. Analytics reads a frozen scope. Experiments owns assignment, comparisons and uncertainty. Historical timing alone cannot establish that a change caused an improvement. Running ordinary checks grants no permission to start a study.

### Check a timing target

Before an edit, pick the suite or one test path. Specify the smallest useful reduction and hours until cutoff. Here the target is 10% within 24 hours on an already warmed setup. Use a fresh directory for each comparison. Run each command serially.

```bash
out=$(mktemp -d)
printf 'Keep the logs in %s\n' "$out"
checks=components/group-delivery/checks.mts
export AIUR_CHECK_CACHE=warm
for i in 1 2 3 4; do
  node scripts/test-components.mts > "$out/b$i" || break
done
node "$checks" --goal 10 24 suite "$out"/b{1..4} > "$out/goal"
```

Stop on any error. Commit the change, then repeat on the same machine and cache state.

```bash
for i in 1 2 3 4; do
  node scripts/test-components.mts --against "$out/goal" > "$out/a$i" || break
done
node "$checks" --compare "$out/goal" "$out"/b{1..4} -- "$out"/a{1..4}
```

Replace `suite` with a stable test path to time a specific feature. Keep **all** attempts. Preserve the goal, logs, hardware class, fixtures and helper revisions. See [how to read the result](docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/EXPERIMENTS.md#timing-targets). Use a matching product or delivery metric when the expected benefit is outside the checks.

## Show what the change establishes

Every pull request states these six lines. One short phrase each is enough. This page is the only list. Other guides link here.

| Line | Write |
| --- | --- |
| Rule | One promise this change must keep. The brief names the component rule and the ticket that owns its check. |
| Permitted | The smallest input that must work, and its result. |
| Violation | The smallest input or order of events that would break the rule, and what must happen instead. |
| Effect | What a caller can observe. Name the consuming component and any simulated caller, provider or store. |
| Evidence | Kind from the table below, feature script or command, result and exact revision. Add the negative control: the test you saw fail without the change or on a known wrong version. If you did not run one, write “negative control unrun”. |
| Gap | What nobody has shown yet, and the ticket that owns it. |

For a guide or design, the rule is the decision a reader must reach. Evidence can be an inspection: name what was read, at which revision, and one worked example. Say “inspection, no machine evidence”. For wording alone, write “No checkable rule”.

## Name the kind of evidence

| Say | Kind | It establishes | It does not establish |
| --- | --- | --- | --- |
| Tested | `fixture` or `live` | The cases that ran, on a controlled example or the named real environment | Any other input or order |
| Bounded model | `model` | Every order within the stated finite model | That the code matches the model |
| Implementation checked | `bounded` | The actual code, for all inputs within the stated limits | Anything outside those limits |
| Theorem | `theorem` | The stated definitions, under their assumptions | That the shipped package matches them |

- **Use the weakest true word.** A passing test, a type check or a review is never a proof. Many generated samples are still tests.
- **Keep an unknown visible.** A required property without current evidence from a trusted source is unresolved. A skip, timeout, older revision or the author’s own report does not resolve it.
- **Leave later work with its owner.** If another ticket owns the check, name it under Gap. Do not add its files, a proof tool or a second implementation.
- **Extra checks stay optional** unless the project already requires one for this rule. [When to go further](docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/ASSURANCE.md), [the choice for each component](docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/METHODS.md) and [the procedure](docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/VERIFICATION.md#one-procedure-for-any-repository).

## Keep the record current

Evidence belongs to one revision. After a new commit, update the six lines or post a follow-up comment on the same pull request with the full new head and fresh results. A description or comment about an older head is history, not evidence.

A record that names the current head is still only a claim. Before it counts, a reviewer checks the head and base, where the branch comes from, who or what produced the result, which tests were planned and selected, and that this is the latest attempt. If one of these is unknown, the property stays unresolved.

## Review the claim

Check the [source standards](#source-standards) separately from the feature. Identify the affected caller and a concrete correction for any violation.

Check each line against the diff. Name the kind from what actually ran, not from the author’s word for it. An example in a document is not a run. For code with effects, such as writing a file, calling a provider or starting a process, look for a test that caused and observed that effect. Check that the suite named in the evidence actually selects the new test. Try the violation yourself on paper or in an approved isolated run. Report each required property as shown, refuted or unresolved. Tests written by the author of the change support a claim. They do not settle a disputed rule.
