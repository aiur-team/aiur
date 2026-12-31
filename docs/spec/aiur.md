# Aiur

**V1 proposal** · [Review #9422](https://github.com/aiur-team/aiur/issues/9422) · [Reference model](https://github.com/aiur-team/aiur/blob/v1/docs/formal/Aiur.mts)

One project entry point can set up a complete software factory. Individual components remain independently installable. No V1 package is published.

> Set up Aiur in this project with the suggested settings.

## Factory profile

The package supplies a versioned list of compatible connections. It delegates setup and execution to existing components. The profile is data. It adds no agent loop, daemon, queue, settings resolver or provider adapter.

| When | What happens | Owner |
| --- | --- | --- |
| Add Aiur | Use the verified project-local distribution. Include the small command host, setup preview and catalog metadata. | [CLI](../research/2026-12-15-aiur-v1-component-review/implementation/components/BO-45.md#interfaces) |
| Ask for the factory | Read the project, installed operations and requested workflow. Preview the smallest compatible selection and changes by machine. | [Project Setup](../research/2026-12-15-aiur-v1-component-review/implementation/components/BO-54.md#interfaces) via `/aiur-init` |
| Inspect a choice | Explain the owner, effective setting, source and any tighter limit. | [Configuration](../research/2026-12-15-aiur-v1-component-review/implementation/components/BO-21.md#interfaces) via `aiur config explain` when available |
| Apply | Recheck the approved preview and install only missing selections and their required dependencies. Verify each postcondition. | Project Setup and the selected native installers |
| Start work | Resolve a permitted action against the installed versions. Run a direct task, let a host drive managed work, or add a lead for judgment. | [Runner](../research/2026-12-15-aiur-v1-component-review/implementation/components/BO-01.md#interfaces) or [Executor](../research/2026-12-15-aiur-v1-component-review/implementation/components/BO-78.md#interfaces) |

An agent can complete the setup in one conversation. Installing the entry point alone launches nothing. A request to start work still needs a valid workspace, account, budget and action grants. A supported subscription can suffice.

## One owner for each choice

- **Components** publish their suggested values and schema, or declare no settings. The release catalog references these declarations by identity and revision.
- **Aiur** names which operation satisfies which input in the suggested factory. It never repeats an interval, model preference, token share, retry limit or merge rule. A connection grants no permission.
- **Configuration** resolves owner defaults, selected profile, project overrides and unexpired run preferences in order. Enforce policy and machine bounds. Keep unavailable sections intact. Report missing required declarations and conflicting bindings before applying changes.
- **Project Setup** keeps the selected operations and explicit overrides in the project's existing settings. Keep inherited defaults inherited. Use the project's package manager and lockfile for exact artifacts. A setup receipt records their digest and confirmed effects.

With a direct installation and a factory installation, the same component version and overrides must resolve to the same behavior. A changed default produces a new effective revision. Preview its effect and preserve explicit overrides. Running attempts keep their approved inputs subject to current restrictions.

## Who makes a managed project run?

The profile can select an optional [Triggers](../research/2026-12-15-aiur-v1-component-review/implementation/components/BO-18.md#interfaces) operation. A trusted host supplies a bounded pass on startup, an authorized event or a scheduled wake. The host also supplies restart and an independent sweep for missed events. Executor can join or leave. An unattended configuration must identify that host and its next check. If no host exists, say that progress needs a manual invocation.

Before advancing a cursor, confirm that the receiver applied the event or durably accepted recovery responsibility. Reconcile uncertain effects at their original owners. Show unresolved work, who can resolve it and when it will be checked. Keep other eligible work moving. The profile never acquires a second queue, receipt store or retry policy.

This is a proposed connection. Prove the [same interrupted review](../research/2026-12-30-readiness/FACTORY.md#which-program-starts-the-next-one) from two hosts before packaging a shared entry point. An optional CLI command must call the same operation as the direct host. A standalone installation must work without the scheduled path.

## Suggested connections

| What the user wants | Connect when needed | Leave out until requested |
| --- | --- | --- |
| One local task | Existing eligible sign-in, Runner, selected role and a permitted workspace | Remote hosts, a tracker, dashboards and device apps |
| A managed project | A host uses the project's tracker, planning and claims. An optional Executor helps with judgment. Scheduler places ready work within capacity and budget. | Unused providers, unrelated project integrations |
| More machines | Bind each gateway to the same project plan with its own compatible platform artifacts. Verify cross-account delivery and recovery. | Tooling for other machines and local device clients |
| Review and delivery | Route decisions to Request and changes to the configured checks and review policy. Reuse the project's supported landing path. | Unrequested publishing, extra reviewers and paid services |

The full profile makes all supported operations discoverable. Selecting one operation requires only its own transitive requirements. Group membership, the design build order and an example connection on the website cannot force installation.

## Example project

A game team asks for a playable prototype. The lead previews its existing tracker, repository and accounts, then selects planning, workers, review and progress reporting. Machines receive only what their assigned roles need. The existing game build stays independent of the factory tools.

Later, a creator chooses Stream Deck controls on a workstation. Setup previews that adapter on that machine alone. Missing hardware leaves the ordinary interface usable. Removing the adapter retains project settings and other machines' work. A missing required reviewer instead holds the affected delivery.

## Failure and recovery

- **Unavailable optional tool.** Name the unavailable operation. Use a verified equivalent only if it preserves the required behavior and permission boundary. Otherwise offer setup or omit that optional action.
- **Missing or unsafe requirement.** Hold the affected operation. Never relax a review, isolation, identity, budget or privacy requirement for convenience.
- **Interrupted installation.** Reconcile against actual files, installed releases and the current project revision. Preserve unrelated edits. Reapprove a changed plan and retry only the remainder. A second successful pass must be empty.
- **Broken installation.** Distinguish an absent add-on from an internal load failure. Keep help and unrelated actions usable. Report the fault without silently fetching another release or repeating an uncertain action.
- **Upgrade or rollback.** Reuse the project's updater, lock and previous compatible release. Keep in-flight work pinned. Recheck current authority and security constraints even when reverting.

## Release evidence

Run the [clean consumer checks](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-26-component-packaging/README.md#what-a-clean-consumer-must-establish) outside this repository. Require identical direct and assembled results, a lockfile replay, optional install and removal, a changed default, and a failed or interrupted setup. Help must load zero handlers. A selected operation must load only its trusted requirements. Check each target against the exact release artifact.

Read the [packaging study](../research/2026-12-15-aiur-v1-component-review/implementation/integration/ASSEMBLY.md) before choosing a registry name. The npm package named `aiur` belongs to a different project. Verify the publisher, package, version and executable before reuse. Avoid bare package execution from the network.
