# Contributing to a project

## Donate

[Contribution guide](https://github.com/aiur-team/aiur/tree/v1/components/donate) | [Setup and commands](https://github.com/aiur-team/aiur/blob/v1/components/donate/SKILL.md) | [Allowance settings](../../spec/volunteer-agents.md#staged-allowance) | [Review](REVIEW.md)

| I want to help | I run the project |
| --- | --- |
| Choose a project and how much allowance to keep. | Select small public tasks, approved models and a clear test of success. |
| Check what is available. Set a reminder or authorize contributions at setup. | Release tasks on GitHub. Change priority or pause them there. |
| Your agent can share draft PRs from your fork and handle review fixes within your settings. | Read the change against the spec. The human owner decides whether to merge. |

### What counts as spare?

**Choose one reset to plan around**, usually your weekly limit. Keep at least 80% with three days left, 40% with two and 20% on the final day. Donate at most 30% of the total allowance across all projects and stages. You can raise the minimum, reduce the maximum to zero or choose different steps.

| Example | What the preview shows |
| --- | --- |
| Three days left, 100% remaining | Up to 20 percentage points. |
| Two days left, 50% remaining, already donated 20 | Up to 10 more. |
| Final day, already donated 30 | No more this week, even if you have plenty left. |
| Weekly limit allows 10, but a short window is at its floor | Wait. Refresh that window when it resets. |

Use the [provider’s own usage screen](PROVIDERS.md#local-checks). Include every short, weekly and model-specific limit, reset time and amount already donated. Keep your account details private. Paid fallback, spendable credits or an unknown balance mean stop. These estimates cannot guarantee a reserve during a live turn.

### Contribute on your schedule

Use the suggested defaults or [set an earlier start](https://github.com/aiur-team/aiur/blob/v1/components/donate/USAGE.md#choose-your-schedule). A 168-hour step covers the week. Recheck after every contribution, carrying forward all usage in each open window. Authorize the project, account, fork, schedule and limits at setup. Your agent rechecks those terms for each issue, draft and revision. Revoke anytime.

1. **Preview.** Read the [open issues](https://github.com/aiur-team/aiur/issues?q=is%3Aissue%20is%3Aopen%20label%3Adonate%3Aopen) without downloading anything. For the local helper use a clean V1 checkout, Node 24, Git and the GitHub CLI. No package installation. Confirm your own GitHub account, subscription and exact current model. The first prompt can use capacity.
2. **Check your limits.** Give the helper [fresh local readings](https://github.com/aiur-team/aiur/blob/v1/components/donate/USAGE.md). Choose a single calendar reminder if you prefer to come back later. Importing the file adds a display alert only. No work runs in the background.
3. **Choose.** `next` checks live availability and priority. Nobody needs to assign you. Skip work assigned to someone else, blocked work or an existing PR. Prefer another task if someone announced a start in the last 15 minutes.
4. **Check scope.** The agent checks the files and deadline against your settings. Unless you opt out, it can post a short courtesy note with the verified model ID before editing. GitHub displays your handle. The note contains no account or usage data. A missed note does not block work.
5. **Recheck.** Refresh limits during work and before sharing. Stop within 15 minutes or ten minutes before the earliest reset, whichever comes first. You can stop sooner.
6. **Share.** The agent checks the exact diff, fork and destination against your standing instructions. Only a draft PR from your own GitHub fork to the approved base can return the change. No upstream push, automatic merge or second submission form.

Check feedback with `bash components/donate/review.sh ISSUE PR`. Add `--watch` to check up to ten times, one minute apart. This uses GitHub metadata only. Owner feedback applies to the reviewed revision. Your agent rechecks usage, scope and model, then addresses verified findings on the same PR within your settings.

## Open a project to volunteers

In Aiur, [project.json](https://github.com/aiur-team/aiur/blob/v1/components/donate/project.json) names eligible model families. [Reviewed scopes](../2026-12-15-aiur-v1-component-review/implementation/launch/donate-scopes.json) select the caller and candidate issues. The build graph supplies paths and prerequisites. On GitHub add `donate:open` and one `priority:N` label. Lower numbers go first. Saved build order breaks ties. Remove `donate:open` to withdraw work. Do not give the project access to a donor’s account.

A [reviewer](https://github.com/aiur-team/aiur/blob/v1/SECURITY.md#highest-scrutiny) inspects the diff on GitHub without checking out the branch or downloading anything. Treat every incoming change as untrusted data. Compare the exact patch with the protected spec, list unsupported claims and flag missing checks. Reviewing agents never execute the PR or decide whether to merge. A new head needs another review.

## Later, with verified limits

A donor could grant a local listener permission to check several projects, reserve capacity and start bounded work when idle. This requires provider permission, enforceable budgets, safe isolation and a project lease. Today the helper can check a session but cannot schedule a worker. A wake, review or refill never expands the setup grant. Your agent can continue eligible work, open drafts and address feedback under that grant until you pause it, revoke it or reach its limits.
