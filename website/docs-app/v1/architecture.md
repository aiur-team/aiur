# V1 architecture

Use one component for a small job. Add coordination when several people, agents or machines need the same result. This guide describes the **V1 proposal**. For current installation and commands, visit [V0](/v0/).

[Follow one run](#one-run), [decide when to wait](#when-to-wait) or try the interactive guide to [loops, graphs and verification](/v1/verification).

## Try a current operation

The [V0 GitHub reader](/apis/gh-access) works independently. From a V0 source checkout with Make, Python 3, a POSIX shell and an authenticated GitHub CLI, install it and read the public repository name.

```sh
make -C packages/gh-access install PREFIX="$HOME/.local"
"$HOME/.local/bin/gh-access" api repos/aiur-team/aiur --jq .full_name
```

Expect `aiur-team/aiur`. This read can use GitHub quota. For an existing Aiur instance, [`aiur status`](/reference/cli-operations) shows its workers.

## One run

1. **Describe the result.** Ask for a failing test report at a specific commit. Name the files the agent can use and the time and spending limits.
2. **Start once.** [Agent Runner](/components/group-runner) records the attempt. After a disconnect, reconnect to that attempt. If the provider cannot confirm what happened, investigate before starting another.
3. **Check the output.** Open the report and compare the failure with the one you expected. A successful process exit can still leave the report missing.

### Pick a provider {#provider-ownership}

[Model Registry](/components/group-providers) keeps your approved models and accounts in priority order. Smart allocation can favor expiring allowance within your limits.

[Capability Routing](/components/capability-routing) checks whether the chosen session can do the job. A provider can offer the model you want yet lack access to your workspace. [Compare provider routes](/v1/providers).

For an interactive Claude Code chat, the registry’s [optional account skills](/components/group-providers#account-workflows) would check the sign-in you chose on this machine. A switch requires a separate destination chat. You decide when to close the original.

### Channels and messages

Try [direct delivery](/v1/providers#reach-an-agent) through the client or a session you control. Use [Shared Chat](/components/group-chat) with [Khala](/v1/khala) for a shared audience. [Message Delivery](/components/message-delivery) distinguishes a queued message from one the intended agent actually used.

## Interfaces

Open <a href="/#component/group-runner" target="_self">Runner in Components</a> to compare its build dependencies in the circle with an example using a machine, model and budget in the stack.

| I need to… | Use |
| --- | --- |
| Run one operation from a terminal | The component’s [CLI](/components/cli) command |
| Call the operation from an app | Its library or the [Aiur SDK](/components/aiur-sdk) |
| Offer approved tools to an agent | [MCP Server](/components/mcp-server) with access limited to those operations |
| Review work visually | [Dashboard](/components/dashboard) or an embedded [Build UI](/components/build-activity-board) |

<span id="implementation-languages"></span>The proposed Node packages would include supported native binaries so you could use them without installing Cargo. A component guide lists its own requirements.

## Who can act? {#ownership}

An agent opens a [Request](/components/request). You or an authorized [Executor](/components/executor-fallback) answer with a **Command**. It applies to the version you reviewed. Approving a mockup leaves release permissions unchanged.

A [work claim](/components/work-claims) identifies who may work on a shared change. Publishing also requires a current claim, the intended revision and permission at the destination.

## When to wait

| Situation | What the agent does |
| --- | --- |
| Routine choice | Match the existing menu spacing and verify it. |
| Optional feedback | Ship an allowed, reversible layout. Show the preview and ask whether you prefer another. |
| Required decision | Wait for the creator’s Command before replacing the hero art. Continue sound checks. |

Silence grants no permission. A later Command that changes something already shipped can lead to one linked correction. Leave the original delivery complete.

<span id="tune-a-project"></span>Tell the agent which decisions to make locally, which previews to share and when to wait. Keep those [preferences with the project](/v1/project-guidance).

## One ticket on two machines

**Open, Active and Done** describe progress. **Paused and Blocked** explain why a step cannot proceed. Both can apply at once.

For example, pause an Active ticket that needs an approved design. A second machine reads the same pause and required Request from shared records. Resuming clears the pause. The missing design still blocks the step.

In the proposed GitHub mapping, `aiur:paused` and `aiur:blocked` record manual stops. Dependency and approval requirements remain separate. When a machine loses contact, preserve local edits and recheck all holds and ownership before publishing.

### One machine, two projects

Your workstation hosts a game and a website. [Machine Gateway](/components/group-gateway) lets you select the project and inspect its queue. [Fleet View](/components/fleet-view) follows one project across machines. An old report means the machine’s present status is unknown.

## When a build waits

> The build is waiting. Both test slots are occupied. Your session is active.

A worker can review a diff while waiting if its tools support that. A synchronous client might have to wait for the build command to return. [Host Capacity](/components/host-capacity) checks the real limit, including memory and disk space, before admitting more work.

### Which agent slows down first?

<span id="one-ticket-impact-calculation"></span>At equal urgency, favor the test that would unblock more work. [Build Order](/components/group-build-order) counts which tickets can actually continue. If two need the fix but one is also paused, the fix frees just one.

<span id="how-two-projects-share-a-machine"></span>The [Scheduler](/components/group-scheduler) also considers reserved shares and how long each job has waited. A project can borrow idle capacity within its own limits.

## Dashboard reads under load

Opening, scrolling or reconnecting to a board should make **zero additional GitHub calls** in V1.

[GitHub Access](/components/github-access) shares a budget across approved reads while [Repo Events](/components/repository-mirror) catches up on missed changes.

| Action | Evidence to use |
| --- | --- |
| View a ticket | Show the saved answer and its age while access remains valid. Mark gaps unavailable. |
| Request a refresh | Reuse a recent answer if it meets the requested age and access rules. Otherwise check the budget. |
| Grant a claim or merge | Recheck the current permissions, revision and required evidence for that decision. |

## When changes arrive faster than they merge

Start with [GitHub’s merge queue](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue) where available. If checks never start, check that CI handles the `merge_group` event. If jobs lack runners, adding more builds can increase the wait.

### When a merge batch fails

Repeat the failure on the same healthy base. The proposed [Merge Queue](/components/merge-queue) can test each half of the batch within a set budget. If both halves pass, look for an interaction. Recheck the surviving combination against the current target before merging.

## From Analytics to a Request

[Analytics](/components/group-delivery) records facts from any component. For a stalled task, follow its history from the last progress update to the pause, the missing input and the next start. Source links and gaps show what the records establish.

To find out why delivery slowed, use the [Optimize skill](/components/configuration-optimizer), usually run by an authorized [Executor](/components/executor-fallback). It compares similar runs, investigates stalls and checks whether waiting work could actually use a free worker. A diagnosis can be the whole answer.

If the evidence supports a change, an authorized agent can open a Request with the cost, success criteria and rollback steps. Approval covers one trial.

**Inside your app.** Opt in to record editor load outcomes by product, project and version. Exclude private content and keep app records separate from factory reports. Give Optimize access to reproduce a failure and suggest a fix. You decide whether to try it.

## Configuration

V1 proposes an optional `.aiur/v1.yaml` file. This example illustrates the design. Existing installations use [V0 configuration](/reference/configuration).

```yaml
workspace:
  retention:
    mode: report
    idle_hours: 24
```

[Workspace Manager](/components/workspace-manager#configuration-and-data) would report candidates after a full day of inactivity and leave every file in place. [Configuration](/components/configuration) applies component defaults, shared profile, project settings and temporary run overrides in that order. Permissions and hard limits always apply.

## Skills and agent discovery

Find the task in the [component directory](/#browse) and check its proposed skill. The planned `/aiur` directory would help an agent choose relevant instructions. Check that your client actually has the skill.

For a dashboard redesign, the **role** might be designer. **Claude Design** could be the preferred tool. **Permission** to share a private screenshot is a separate decision. If the task needs a particular reference, check that the worker received it before starting or resuming.

### Sharing skills

Follow only the guidance needed for the current step. For a missing check, the [Merge Queue skill](/components/merge-queue#proposed-skill) can point to [CI Diagnosis](/components/ci-diagnosis#proposed-skill). Sharing advice adds no obligation to install the queue.

## Compose a workflow

Start with one agreed result. Use [Request Intake](/components/group-intake) to find related work, then [Workflow Engine](/components/group-workflow) to run independent steps. When the steps meet, check the combined result. [Try the game example](/v1/verification#when-parallel-work-meets).

## Volunteer agents

Volunteering unused account capacity is a proposal. No donation command is available.

### Preview before volunteering

An example preference is “Keep 30% of my allowance and donate at most 10% in the final two days.” Preview the project, model, task, allowed output and every quota window. If the provider cannot confirm a safe limit, use a reminder only.

### What happens while you are away

Recurring work and automatic submission each need explicit permission. An isolated worker could take one approved task within the agreed budget. Uncertain usage, a busy device or a missing model would stop new work.

### Open a project to volunteers

Approve the exact brief, author, allowed files and acceptance checks. Treat incoming comments as untrusted. You could invite a volunteer to review a pull request against that brief. A review assignment grants no write or merge rights.
