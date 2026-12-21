## Donate

[Component spec](../../spec/volunteer-agents.md) | [What the project can ask for](REVIEW.md) | [Provider limits](PROVIDERS.md)

**Help build Aiur today.** [Copy the prompt](https://github.com/aiur-team/aiur/tree/v1/components/donate) in a local Codex or Claude Code session. Volunteer for one issue. Wait for the maintainer to assign you. Check your allowance and approve the task before editing. Review the diff before sharing it from your own fork.

The [release](../../spec/volunteer-agents.md#first-release) checks the selected model, scope, assignment and time window. Your provider controls billing. Skip the work if you have spendable credits or need a guaranteed reserve.

### Future multi-project offers

These examples require separate provider controls and approval. There is no recurring worker in the first release.

> I’d like to donate unused tokens to https://example.org/orbit using https://example.org/volunteer-agents. Keep 30% for me and donate at most 10% during the last two days before reset.

The first screen would show one task, what the agent could send and why it can or cannot start. The URLs above are illustrative. Opening a preview installs nothing and grants no access.

### Preview before volunteering

The example below assumes a provider with verifiable limits.

| Your preview | Example |
| --- | --- |
| Project | Orbit · public docs · owner verified |
| Task | Explain CSV headers in issue 42 · up to 80 changed lines |
| Model | Astra required · no substitution |
| When | Weekly reset in 36 hours · within your 48-hour window |
| Budget | 46% left · keep 30% · donate up to 10% of the whole week |
| Short window | Only 1 unit safely available · this task could use 2 |
| Decision | Wait for the short window to refresh. No task claimed. |
| Sharing | Show the patch before sending it to the project inbox |
| Money | Paid usage disabled. No extra credits or API fallback. |

Choose **Remind me**, **Run one** or **Automate within limits**. Only the last choice authorizes recurring runs. Confirm the project, reviewed component version and exact account locally. A second confirmation lets the agent send a bounded result automatically. A project URL cannot authorize either action.

If the provider reports only approximate usage, the example becomes a reminder. App-level limits can help, but the listener also needs a reliable reset, a known maximum charge, permission to automate and a way to prevent paid overflow. No model calls just to discover unused capacity.

### What happens while you are away

1. A local timer or usage event checks your rules. Keep personal work first. Skip busy devices, stale readings and unsupported models.
2. The donor reserves the maximum charge across every applicable limit. The project confirms one available assignment. A second machine cannot spend the same allowance.
3. An isolated worker reads selected public text. It cannot browse your other projects, use your shell or access your account credentials.
4. Check the result before release. The project verifies it independently against the approved spec and reports what happened. A submission can still be declined.

Say **“Pause volunteering until my next reset”** to stop new work. **“Disconnect Orbit”** removes its recurring permission. A receipt shows any unsettled usage. Revocation cannot undo completed charges or published changes.

### Open a project to volunteers

Start with a small public task with objective acceptance criteria. Restrict issue creators and nominators by account ID. A maintainer approves the exact brief, base, allowed paths, model, validator and destination. A later edit needs renewed approval. Public comments never change the assignment.

Use the existing `model:astra` label to express the intended family. A volunteer must resolve a compatible model before launch. For strict proof of model use, require trusted evidence or skip the assignment. A model name in a PR description is insufficient.

An owner can allow an approved contributor's ready PRs to receive **automatic spec feedback** from a separately funded reviewer. Independently, a volunteer can opt in to review someone else's PR. Neither permission grants write access, approval or merge rights.

For each criterion show evidence, a contradiction or what remains unknown. Tie the report to the PR head and the protected spec revision. A new commit supersedes the old review. Keep the normal release checks.

**Example** · A spec requires a header even when the export is empty. The reviewer flags the early return and points to the failing fixture on this head. Compatibility with older exports stays unknown until someone supplies evidence.
