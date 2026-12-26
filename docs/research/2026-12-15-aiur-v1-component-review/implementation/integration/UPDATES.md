# Which upstream changes matter to this project?

**22 December 2026** | [Updates proposal](../../../../spec/updates.md) | [Design review #9419](https://github.com/aiur-team/aiur/issues/9419) | [Review and merge authority](../launch/REVIEW-CYCLE.md#review-and-merge-authority)

Give **Updates** a public entry under Integrate. A studio can watch a service or artist without adopting the rest of Aiur. An Aiur maintainer can watch model clients. A project consuming Aiur can check its installed components against stable releases. Each can use the same small planner with its own inventory, sources, schedule and rules.

Keep this a composition. The useful new behavior is matching a change to actual use, carrying evidence across checks and deciding what needs attention. Reuse Triggers, Research and Request. Reuse existing updaters, provider adapters, budget limits and the ordinary PR path. No always-on agent, new registry or parallel approval service.

## Source ownership

| Evidence already available | What to reuse | What still needs verifying |
| --- | --- | --- |
| [V0 model discovery][models], [provider fetch][fetch] and [report][report] | Normalize provider catalogs and compare observations. | A listed model can still be unavailable to a particular client, account or subscription. |
| [V0 project upgrades][upgrade] | Compare an installed revision with a proposed change. | Detect local edits, preserve pins and show a reversible preview before asking Project Setup to apply anything. |
| [V0 trigger planner][wake] | Preview whether a check is due. | A quiet repository can still have a changed upstream. Reconcile delayed timers and webhooks using the same source identity. |
| [Claude Code changelog][claude] and [Codex releases][codex] | Watch the client separately from model names, product announcements and service release notes. | A release claim is a lead. Verify the operation in the actual session, including recovery, history and access. |
| Existing product watchers | Consume normalized project records privately. | An authorized observer cannot grant a license, purchase, write to a repository or expose a creator list to other projects. |

**Project example.** Open Game Maker already separates a daily check for file changes from a weekly look at new packs. Keep both schedules where they are. Use the local change record for the affected pack, including replacements under the same identifier. Follow the project’s review scope for artists, individual releases and bundles.

The reference snapshot is `e63156404f94ce45bbbd722527109d51371b9dcc`. See `scripts/assets/version-watch/watch.ts`, `scripts/assets/version-watch/stores/itch.ts`, `scripts/assets/pack_watch.py` and the two `ops/systemd/ogm-*-watch.timer` entries. Keep its preferences and collection data out of public examples.

**Adapter rules.** Reconcile approved manifests first. Use existing authorized feeds and [conditional requests][cache] where supported. Cache by principal, source and scope. A new manifest entry can select a known source. A new domain, redirect outside the allowlist or expanded permission needs authorization before contact.

**Replay.** Add one approved provider, remove another and rename an alias. An existing watcher keeps ownership. Only one subject starts tracking. Replaying an old event cannot restore a removed subject. Interleave a timer and webhook after a long outage. Persist the last complete observation and pending findings atomically, then acknowledge delivery separately.

## Check a change

1. Find what this project uses. Compare installed ranges, callers, active fallbacks, known issues and prior decisions.
2. Match new evidence. Look for changed announcement text, a corrected release, a newly observed client operation or an advisory. Do not infer support from a name or release date.
3. Skip answered, duplicate and irrelevant changes. A deterministic check can produce a routine handoff without asking a model.
4. If a material question remains, reserve one bounded investigation across gateways. Supply only the affected usage, trusted citations and question. Hold when budget, permission or current evidence is missing.
5. Match the result to one destination. Keep a record, attach evidence to existing work, prepare an authorized draft or ask the owner. Avoid a notification per feed item.

**Silent improvement.** Direct messages start succeeding after a client update, with no announcement. A saved receipt identifies the operation. [Optimize](OPTIMIZE.md#native-capability-changes) and Updates converge on one finding. [Routing](../launch/CLOUD.md#direct-contact) checks delivery, direct replies and history after a reconnect. Keep the bridge until all required behavior is verified.

**Replay.** A blog post, release feed and observed session point to the same new operation. Present one unresolved question. A denied budget produces a pending decision with zero calls. Updating a project’s affected code can reopen the question. A repeated press release alone cannot.

## Dependency updates

| What the upstream service supplies | Aiur’s responsibility |
| --- | --- |
| [Dependabot version updates][options] support schedules, time zones, dependency filters, grouping and cooldown. Daily means weekdays. | Reuse the configured bot. Keep Aiur’s independent UTC cadence for project inventory, advisory gaps and non-package feeds. Never install a second writer for the same manifest. |
| [Security updates][security] try to reach a patched version for an affected package. Cooldown applies to version updates only. [Auto-triage][alerts] can select alerts for PRs where available. | Check applicability and the complete patch. Urgency can advance triage. Severity never grants approval. |
| [Target branch rules][options] restrict alternate targets to version updates. Security updates use the repository’s default branch. | Aiur’s default is `main`. Check the actual `v1` inventory against advisories independently. A clean default branch cannot certify another branch. |
| [Dependabot metadata][metadata] can describe the change and optionally look up alerts. [Renovate][renovate] has its own update and merge settings. | Reuse the existing PR and verify actor, repository, package, scope and advisory. If alert evidence is unavailable, withhold security classification. Detect bot settings that conflict with project review rules before delegating. |
| [GitHub auto-merge][auto] waits for required host checks and reviews. [Actions guidance][actions] notes that the default token cannot enqueue a PR on a protected merge queue. | Never manufacture a stronger credential or bypass [branch rules][branch] or a [required queue][queue]. Automate only if the host can enforce the full policy until completion. Otherwise require manual handling. |
| [Authors cannot approve their own PRs][reviews]. | Keep writer identity, independent review, model diversity and merge execution as separate decisions even when two agents share a login. Host restrictions still apply. |

**Coexistence.** [Resolve the writer](../../../../spec/updates.md#who-owns-a-dependency) from access, default-branch configuration, effective security settings, ecosystem, path, shared lockfile, target, change class and current PRs. A config can enable versions with security disabled or vice versa. A zero version PR limit, ignore rule, pause, delay or failed authentication cannot enable a replacement writer.

**Replay ownership.** Dependabot owns npm. A second ecosystem has a verified gap. Aiur may prepare its draft there. Add Dependabot between planning and writing. It takes precedence on recheck. Reconcile an earlier draft before the handoff. Repeat with missing settings permission, an explicit exclusion and an unavailable registry. All three stay read-only.

**Example.** A maintainer allows `automatic` landing, leaves `allow_author_merge` false and requires another model for code changes. Only security fixes inherit the ordinary mode. A trusted bot’s minimal security patch can proceed through a separately authorized queue once all required checks pass. A mixed update, unauthenticated report or branch mismatch cannot.

**Replay.** Start from a true advisory and passing CI. Replace the head, withdraw the advisory, change the base, add a workflow file, revoke authority or require human landing. Each change cancels the prior decision. Re-run with a forged title and no advisory. Expect no automatic action. Repeat an accepted enqueue after losing its response. Observe one entry.

For external CI inputs follow the [consuming repository's pin](LANDING.md#pin-inputs-across-repositories). An existing updater can own that change. Keep current validation and a proposed compatibility check separate.

## Project decisions

| Change | Expected outcome |
| --- | --- |
| Routine stable release of an installed Aiur component | Preserve pins and local edits. Link an existing updater PR or hand off one compatible change within policy. Keep outside-range releases for review. |
| A service announces a breaking change | Identify the affected call and deadline. A previously authorized compatibility repair can enter normal work. A new cost or product choice needs Request. |
| New capability with an uncertain benefit | Compare the existing path and the smallest useful option. Request can offer to adopt, defer or keep the current behavior. An answer applies only to that proposal. |
| New artist content | Respect the project’s audience, license and relevance rules. Surface one private decision with a source link. No automatic import or purchase. |

A new project owner, expanded scope, changed proposal or stale evidence invalidates an old answer. Keep adoption, budget, review and merge receipts separate. On a missed reply, read the durable decision and resume only its pending outcome.

[models]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/model_discovery.ex#L3-L35
[fetch]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/model_discovery/fetch.ex#L10-L33
[report]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/model_discovery/report.ex#L8-L42
[upgrade]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/upgrade.ex#L73-L151
[wake]: https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/priv/agent_triggers/plan.mts#L10-L33
[claude]: https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md
[codex]: https://github.com/openai/codex/releases
[cache]: https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api#use-conditional-requests
[options]: https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference
[security]: https://docs.github.com/en/code-security/concepts/supply-chain-security/dependabot-security-updates
[alerts]: https://docs.github.com/en/code-security/concepts/supply-chain-security/dependabot-auto-triage-rules
[metadata]: https://github.com/dependabot/fetch-metadata
[renovate]: https://docs.renovatebot.com/key-concepts/automerge/
[actions]: https://docs.github.com/en/code-security/tutorials/secure-your-dependencies/automate-dependabot-with-actions
[auto]: https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/automatically-merging-a-pull-request
[branch]: https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches
[queue]: https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-a-merge-queue
[reviews]: https://docs.github.com/en/pull-requests/how-tos/review-pull-requests/approving-a-pull-request-with-required-reviews
