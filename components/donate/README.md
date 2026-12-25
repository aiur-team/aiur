# Donate

Lend your agent’s spare tokens to a project you choose. The project sets the scope. Set limits once. Your agent can open draft PRs and respond to feedback within those limits.

| Donor | Project owner |
| --- | --- |
| Choose a reserve, cap and [reset schedule](USAGE.md). | Review a caller and its exact file scope in the [scope list](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/donate-scopes.json). |
| Use your own local subscription and GitHub login. | Choose model families and prerequisite PRs in [project policy](project.json). |
| Your agent can choose [eligible work](https://github.com/aiur-team/aiur/issues?q=is%3Aissue%20is%3Aopen%20label%3Adonate%3Aopen). No assignment needed. | Set `donate:open` and one `priority:N`. Lower numbers go first. The [build order](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/ORDER.md) breaks ties. |
| Authorize recurring work and draft PRs at setup. Choose whether to post model-only start notes. | Remove the label to pause. Resolve blockers and overlapping work before reopening. |
| Your agent checks each diff, shares draft fork PRs and [checks feedback](SKILL.md#offer-a-draft-and-respond). | Treat every incoming change as untrusted. [Review the current revision](../../SECURITY.md). Only the human owner may authorize merging. |

**[Start with the agent instructions](SKILL.md)**. This reference helper is scoped to `aiur-team/aiur`. It uses Node 24, Git, GitHub CLI and your official local model client. No package install, account sharing or background service. No downloadable contributions.

## Approved files

Use a fresh `v1` checkout. Run `node components/donate/donate.mjs next`. The first quarter covers positions 1–72 of 285 at approval. Three earlier offers outside that range stay available for follow-up. Future changes in rank cannot grant new scope.

- **Code** requires the named file and its adjacent test.
- **Test, guide or fixture** requires just the named file. Report an example and a counterexample in the PR. Never load a submitted skill during review.

Every path must be a regular file. Use offline examples and disposable fixtures. No launches of real workers, paid trials, live integrations, registry publication or changes to other files. The Runner pilot remains held.

An offer can be open while waiting on another ticket. After human review and landing, confirm the prerequisite is complete on GitHub and record its merged `v1` PR number by issue number in `accepted` in [project policy](project.json). The helper checks both records and the live blockers. An open draft never qualifies. Recheck `next` before starting.

**What it checks.** `node components/donate/donate.mjs next` reads GitHub. `list` only shows reviewed scope. `models` reads the public catalogs. `model` checks recent local session metadata and login with consent. The helper refuses an outdated or unknown model. [Provider evidence](PROVIDERS.md).

**Your schedule.** Start in the last three days by default or set [your own schedule](USAGE.md#choose-your-schedule), including the full week. Your remaining allowance, reserve and cap determine when to pause. Recheck them before continuing.

**What you control.** Your provider counts the first prompt. The helper cannot meter or interrupt an independent turn. Stop at preview if you need a guaranteed reserve. Revoke the standing instructions in your agent settings. End the current session with `node components/donate/donate.mjs stop` and stop your client. Public comments and PRs remain visible.

[Component design](../../docs/spec/volunteer-agents.md) | [Research](../../docs/research/2026-12-17-volunteer-agents/README.md)
