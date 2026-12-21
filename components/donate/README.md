# Donate to Aiur

Instead of buying me a coffee, help build Aiur with spare AI usage before it expires.

**Paste this into a local Codex or Claude Code session.**

```text
Use Aiur Donate to help build Aiur with my spare, expiring subscription usage. Read https://raw.githubusercontent.com/aiur-team/aiur/v1/components/donate/SKILL.md. Check my model and the next approved task. Ask before setup, work or sharing. Never use paid credits.
```

Use the latest **Codex Astra**, **Claude Fable** or **Claude Opus** with included subscription usage. The agent checks the current release, shows one task and waits for your approval. [Volunteer for the first task](https://github.com/aiur-team/aiur/issues/9061) with a comment. Wait until the maintainer assigns it to you.

**You keep your account.** Use a session with no usable credits or paid overflow. Check the provider’s usage screen yourself. The first prompt already uses your plan. If you need a guaranteed reserve or cannot confirm the remaining allowance is spare, stop at the preview. The helper never buys credits or calls a model. It cannot meter or stop a turn running in another application.

<details>
<summary>How one contribution works</summary>

1. Approve a fresh local checkout. No packages, background service or changes to your login. [Review the instructions](SKILL.md).
2. With your permission, Donate checks the current session's model locally against the official release list. It reads a bounded portion of that session's local record. Conversation content, account keys and quota stay on your device.
3. Choose whether to lend one short work session. Keep changes to the assigned file and its test. Donate checks the diff before sharing. Checks expire after 15 minutes or ten minutes before your reset, whichever comes first. Pause at any time. There is no automatic next task.
4. Inspect the patch. Only share it from your own GitHub fork with a reviewed pull request to `v1`. The patch, test evidence, GitHub identity and model name will be public. The maintainer decides whether to merge.

Run `node components/donate/donate.mjs stop` to revoke local permission. Stop the agent in your client too. Ask the owner to release the assignment. Neither step retracts an already public contribution.

</details>

<details>
<summary>For maintainers</summary>

The owner selects eligible issues and model families in [project.json](project.json). [The V1 order](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/ORDER.md) ranks candidates. The corresponding graph supplies the permitted paths. Adding an entry alone cannot dispatch work.

- Confirm a caller, prerequisite deliveries and open changes. Put the accepted V1 PR number for each prerequisite under `accepted` keyed by issue number. Restrict the model list to any subset of `astra`, `fable` and `opus`. Each resolves from its vendor on every check.
- To release one reviewed scope, update the issue and remove the research holds. Add `donate:open` and assign exactly one interested GitHub user. Avoid agent dispatch labels. Remove the offer label to pause. Reassign only after confirming the prior contributor has stopped. Keep the filing receipt current with authorization changes.
- Verify the new contribution against the original spec and base in isolation. A reported local model is useful evidence, never remote attestation. Reproduce the stated tests. Reject out-of-scope changes. Require independent review before merging. This tool does not change GitHub branch protections.
- Validate locally with Node 24 and `node --test components/donate/*.test.mjs`. Use `node components/donate/donate.mjs list` for the offline plan and `node components/donate/donate.mjs models` for public metadata. No subscriber login is needed for these commands. Inside a local session, with consent, run `node components/donate/donate.mjs model` to check the active model and login only. This check never contacts GitHub or grants work.

[Design and limits](../../docs/spec/volunteer-agents.md) | [Current provider evidence](PROVIDERS.md) | [Broader research](../../docs/research/2026-12-17-volunteer-agents/README.md)

</details>
