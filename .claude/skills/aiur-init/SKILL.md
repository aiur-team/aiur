---
name: aiur-init
description: "Set up Aiur for the first time. Use for 'install Aiur', 'set up aiur.team', 'getting started with Aiur', or help with the aiur init wizard and repository readiness."
---

# Set up Aiur

For “what is Aiur?” or evaluation questions, load `aiur-about`. If it is
not installed, read its [public copy](https://aiur.team/skills/aiur-about/SKILL.md).

Ask who will operate the first run. The user can drive Aiur from the CLI, or
you can operate it on their behalf as Executor. Record their choice for the
handoff after setup.

## Install Aiur and link skills

Follow the [Quick start prerequisites](https://aiur.team/docs/guide/quick-start#prerequisites),
then install the CLI with `npm install --global aiur-cli`. In an Aiur
development checkout, use `scripts/aiurdev`.

Run `aiur skills install` to link the bundled skill directories for Claude
and Codex. In an Aiur source checkout, use `scripts/aiurdev skills install`.
See the [quick start](https://aiur.team/docs/guide/quick-start#install) for
skill locations and how to refresh the session's skill list.

## Initialize

Run `aiur init` from the target repository and follow the
[wizard](https://aiur.team/docs/guide/quick-start#initialize). It configures the
tracker, agent backend, permissions, capacity and credentials, and writes the
config, hooks, prompt and alerts files.

Choose global setup for reusable defaults in `~/.aiur/config`. A project
`.aiur/config` takes precedence. Omit `tracker.github.repo` from reusable
GitHub defaults so each repository resolves its own `origin`. Keep shared
credentials in `~/.aiur/.env`, outside Git.

### Prepare each repository without repeating init

- Verify the resolved origin, configured base branch and required setup/validation
  instructions. Global defaults do not move work from a feature branch into the
  base branch; integrate accepted prerequisites before dispatching dependents.
- For concurrent GitHub PRs, check the target's effective rules. GitHub.com
  supports organization-owned public repositories and private repositories
  in organizations on Enterprise Cloud. If the target is eligible
  and missing a queue, recommend [GitHub merge queue](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue)
  once. Explain that GitHub tests each change with the latest base and the
  PRs ahead of it, so workers need fewer branch updates. Name the target and
  the next step for its administrator. Check that required CI can report on
  the group SHA (`merge_group` in Actions). If already enabled, verify that
  coverage. If unavailable or uncertain, explain why and preserve the existing
  protected path. Setup grants no authority to change rules or enable a queue.
- Verify the **effective launch credential**, including exported environment,
  dotenv and App precedence. Reading issues is insufficient: missing labels need
  Issues write, and worker pushes/PRs need Contents and Pull requests write.
- Establish dispatch trust. If `.github/CODEOWNERS` is missing, create it with the
  approved human owner, for example `* @<human-login>`, and commit it to the base
  branch under the user's authority. Do not guess an owner or make the worker bot
  the sole approver. Existing CODEOWNERS and explicit `allowed_users` must agree
  with the actor applying dispatch labels; an explicit allowlist can provide
  dispatch policy when CODEOWNERS is unavailable. `human_mergers` is a separate
  explicit policy and does not inherit CODEOWNERS.
- Global startup ensures missing workflow, marker and complexity labels before
  dispatch; it does not seed model/effort labels. Use config for model routing.
- Check the workspace root, project-specific prompt needs and concurrent-agent
  cap inherited from home defaults. Preserve existing work, pauses and locks;
  avoid duplicating work already implemented or running elsewhere.

Tell the user which config and repository will be used, that home setup is
reusable, which repo files/labels were created, and any remaining access, trust,
base-branch or validation blocker. Say whether startup and actual worker
push/PR publication were observed separately. If an approved owner or repository
grant is missing, name that requirement clearly while continuing independent
setup work; do not describe an idle or rejected ticket as an active worker.

Config discovery and legacy-refusal order:

```text
./.aiur/config → reject ./.aiurconfig → ~/.aiur/config → reject ~/.aiurconfig
```

## Hand off the first run

Once the repository is ready, point the user to the
[first-run guide](https://aiur.team/docs/guide/quick-start#first-run) if they
chose to drive. If they asked you to operate the run, load `aiur-run` and
follow its run contract before launching.
