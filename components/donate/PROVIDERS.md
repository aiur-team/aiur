# What Donate can check

Reviewed 21 December 2026. The version examples below are observations. The [policy](project.json) stores only family names. Run `node components/donate/donate.mjs models` to read both public catalogs without signing in. Use `model` inside a consenting donor’s local session to check that session only.

| Route | Source of release identity | Check separately in the native app |
| --- | --- | --- |
| Codex Astra | The recommended entries in the [Codex catalog](https://developers.openai.com/codex/models.md) listed `gpt-6.3-astra`. Compare major and minor numbers. | Confirm personal ChatGPT login, the selected model and [each active usage window](https://help.openai.com/articles/20001625). [Existing credits may be spent automatically](https://help.openai.com/articles/12642688) even with reload off. |
| Claude Fable | The current API ID row in the [Claude catalog](https://platform.claude.com/docs/en/about-claude/models/overview.md) listed `claude-fable-5-2`. | Check the [model picker](https://code.claude.com/docs/en/model-config), any Fable-specific limit and [usage](https://claude.ai/settings/usage). Decline a credit-only route. |
| Claude Opus | The same row listed `claude-opus-5-6`. See the [December 21 release](https://platform.claude.com/docs/en/release-notes/overview#december-21-2026). | Update Claude Code if needed. Confirm this release appears on your own plan, fast mode is off and no paid overflow is available. |

The helper reads recent model metadata from the current local session record and checks the native CLI login. It never takes a model name from the prompt. It refuses missing, ambiguous, stale, remote, overridden or mismatched evidence. A catalog change can require a parser update. If the vendor page, picker and local record disagree, stop. Do not pin a previous version to get around a refusal.

This is a local contribution check. A donor controls their own machine. A model change between checkpoints, a provider reroute, a second client consuming the allowance or a modified helper cannot be ruled out. Neither the [Codex app server](https://developers.openai.com/codex/app-server/) nor [Claude model hooks](https://code.claude.com/docs/en/hooks#postmodelswitch) provide a portable proof of the model and cost of every turn to the project. Review the submitted patch independently.

Only use the donor’s own subscription inside its official client. Never share account access, forward credentials or grant a maintainer control over a session. The donor checks that their plan permits the work. If spendable credits, paid fallback, required reserves or uncertain limits remain, skip the task. Do not enable a listener or unattended spending until provider support and effective caps are independently verified.
