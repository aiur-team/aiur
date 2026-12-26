# Check a V1 decision

Use the [index](INDEX.md) to find the design and its executable model. Read the model’s `contract` first. It states what must hold, what progress assumes and what remains outside the check.

## Run one model

Use Node 24.2 or newer in a trusted V1 checkout. No install or network access is required.

```sh
node components/verify/tools/check.mts --list
node components/verify/tools/check.mts V1-01-A
node components/verify/tools/check.mts Landing
```

`BO-01`, `V1-01-A`, `9061` and `'#9061'` run the same Runner model. A ticket selects its owner and displays the matching obligation. The count includes the whole model. Read the scope and exclusions before applying the result to the caller. Three flows check handoffs across owners.

- [Dispatch](flows/Dispatch.mts) covers claims and launches.
- [Landing](flows/Landing.mts) covers review through repair.
- [Resume](flows/Resume.mts) covers a saved wait.

| Exit | Meaning |
| --- | --- |
| 0 | The selected model’s checks passed within their stated limits. |
| 1 | A check failed. Keep the smallest failing input. |
| 2 | Unverified. Check the selection, sources and test output. |

The digest identifies the model and its local helpers. A pass leaves the implementation unchecked. Replay the decision against the real component using [Verify](../../components/verify/SKILL.md) and the [component tests](../../TESTING.md). Never run unreviewed PR code or use a result as authority to start or merge work.

## What CI checks

The [V1 workflow](../../.github/workflows/v1.yml) runs affected models and their inventory on pull requests, merge groups and pushes to V1. A shared checker change selects every model. See [CI selection](../../TESTING.md#check-the-changed-components). Inventory coverage establishes which models are available. Only an executed model supplies behavioral evidence.

Use `node checks/verify-models.mjs BO-03 Dispatch` for a selected owner and handoff. Use `--all` for an inventory audit. Up to three read-only Node processes report each model, digest and passing check count. A missing source, disconnected test helper, skipped check or failed assertion fails that run.

Component tests run separately. Inspect their coverage and any missing package managers before relying on the result.

## Maintain coverage

- Each owner exports a decision or transition and a `contract` with `owner`, `scope`, `assumptions`, `invariants`, `progress`, `exclusions` and one obligation per packet in `tickets`.
- Each flow supplies `flow` and `owners` in place of `owner` and `tickets`. Identify at least two owners by distinct packets or issues outside the holds. A packet and its issue count once.
- Include a permitted case, a refusal or recovery, and a deliberately broken variant that the same check rejects. Keep helpers in the model’s same-name directory. Every helper must load through its root. Each `*.test.mts` helper must contribute a named check.

Update the owning inventory first. Regenerate with `node docs/formal/catalog.mts --write` and run `node --test checks/formal.test.mjs`. The inventory check rejects missing routes, held devices and unrecognized models. Each selected root must supply its own passing checks. The CLI’s `--list` shows only files present and warns on partial checkouts. Use the repository checks to certify inventory coverage. Reviewers still need to judge whether the stated assumptions and properties cover the real risks.
