# Contribute to Aiur V1

Start with [AGENTS.md](AGENTS.md) and one scoped brief, for example `node docs/v1.mts 9061`. Giving spare allowance? Follow [Donate](components/donate/SKILL.md). Every incoming change is reviewed under [SECURITY.md](SECURITY.md).

## Show what the change establishes

Every pull request states these six lines. One short phrase each is enough. This page is the only list. Other guides link here.

| Line | Write |
| --- | --- |
| Rule | One promise this change must keep. The brief names the component rule and the ticket that owns its check. |
| Permitted | The smallest input that must work, and its result. |
| Violation | The smallest input or order of events that would break the rule, and what must happen instead. |
| Effect | What a caller can observe. Say if the caller, provider or store was simulated. |
| Evidence | Kind from the table below, command, result and exact revision. For a new test, say that it fails without the change. |
| Gap | What nobody has shown yet, and the ticket that owns it. |

For a guide or design, the rule is the decision a reader must reach. Evidence is one worked example and one refusal. For wording alone, write “No checkable rule”.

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

Evidence belongs to one revision. After a new commit, update the six lines or post a follow-up comment on the same pull request with the full new head and fresh results. The newest record that names the current head counts, once a reviewer has checked that head. A description or comment about an older head is history, not evidence.

## Review the claim

Check each line against the diff. Name the kind from what actually ran, not from the author’s word for it. An example in a document is not a run. For code with effects, such as writing a file, calling a provider or starting a process, look for a test that caused and observed that effect. Check that the suite named in the evidence actually selects the new test. Try the violation yourself on paper or in an approved isolated run. Report each required property as shown, refuted or unresolved. Tests written by the author of the change support a claim. They do not settle a disputed rule.
