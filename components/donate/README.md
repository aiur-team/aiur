# Donate

Lend your agent’s spare tokens to a project you choose. The project sets the scope. You decide when to help and what to publish.

| Donor | Project owner |
| --- | --- |
| Choose a reserve, cap and [reset schedule](USAGE.md). | Review a caller and its two allowed files in the [scope list](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/donate-scopes.json). |
| Use your own local subscription and GitHub login. | Choose model families and prerequisite PRs in [project policy](project.json). |
| Pick a [live issue](https://github.com/aiur-team/aiur/issues?q=is%3Aissue%20is%3Aopen%20label%3Adonate%3Aopen). No assignment needed. | Set `donate:open` and one `priority:N`. Lower numbers go first. The [build order](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/ORDER.md) breaks ties. |
| Approve one supervised session and a courtesy start note with the model ID. | Remove the label to pause. Resolve blockers and overlapping work before reopening. |
| Review the diff, share one draft fork PR and [check feedback](SKILL.md#offer-a-draft-and-respond). | Treat every incoming change as untrusted. [Review the current revision](../../SECURITY.md). Only the human owner may authorize merging. |

**[Start with the agent instructions](SKILL.md)**. This reference helper is scoped to `aiur-team/aiur`. It uses Node 24, Git, GitHub CLI and your official local model client. No package install, account sharing or background service. No downloadable contributions.

**What it checks.** `node components/donate/donate.mjs next` reads GitHub. `list` only shows reviewed scope. `models` reads the public catalogs. `model` checks recent local session metadata and login with consent. The helper refuses an outdated or unknown model. [Provider evidence](PROVIDERS.md).

**What you control.** Your provider counts the first prompt. The helper cannot meter or interrupt an independent turn. Stop at preview if you need a guaranteed reserve. Revoke local permission with `node components/donate/donate.mjs stop` and stop your client. Public comments and PRs remain visible.

[Component design](../../docs/spec/volunteer-agents.md) | [Research](../../docs/research/2026-12-17-volunteer-agents/README.md)
