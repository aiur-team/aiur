# Factory or product?

A factory builds and operates software. The product is what its users run. A build worker editing an editor is still factory work. A creator asking an assistant inside that editor is product work. The [group map](GROUPS.md) records a concrete example, owner and permission boundary for every public component. Run `node docs/v1.mts groups analytics` for one.

## Choose the smallest integration

- **Skill**. Choose the question, interpret authorized records, explain the trade-off. No new runtime service.
- **Code**. A caller needs enforcement, isolation, reliable replay or a stable interface. Supply a narrow adapter using the product’s own schema and authority.
- **Both**. A skill decides what evidence to request. Code validates and accounts for each action. A prompt cannot widen access.
- **Factory only**. There is no separate product integration in the current design. A project may still use these tools in its own delivery process. This does not create an API for end users.

A product example in [scopes.json](scopes.json) describes a possible caller, never automatic access or a new mandatory dependency. The integration label is independent of the determinism rating and of the implementation language. Keep the existing ticket’s allowed files and checks. Prove reuse with supplied inputs before adding a second implementation.

## Cross the boundary deliberately

1. Bind the caller, project, purpose, product or factory, revision, permissions and retention policy at entry. Resolve these from the authenticated host. A payload cannot choose its own authority. A permitted factory investigation into product behavior is a new scoped read.
2. Associate subscription cursors, idempotency keys, caches, stores and access checks with the chosen scope. A shared account still has a single spending limit. An editor user cannot inspect factory chats, logs, claims, secrets or hidden work through a component.
3. Use a narrow schema and approved fields. Avoid raw content, secrets and stable personal identifiers. If existing product data answers the question, query it in place. Additional capture needs its own consent and deletion policy.
4. Replay the same ID in two projects and in both contexts. No cross-read, cross-wake, cache hit, duplicate bill or accidental write. Revoke access and repeat. An unavailable source is unknown. Revocation blocks new reads and writes.

## One editor release

[Analytics](OPTIMIZE.md#product-evidence) records editor starts and outcomes, or reads compatible product evidence. It records factory waits separately. [Optimize](OPTIMIZE.md#record-and-diagnose) can investigate either problem and recommend a change. [Experiments](EXPERIMENTS.md#editor-load-failures) fixes the comparison and reports the effect and uncertainty. A skill selects the relevant product event. Code checks the denominator and exposure. Missing launches before startup invalidate a success-only sample. A historical comparison alone cannot establish causation. Never run a trial without the required approval.

## Following upstream changes

[Updates](../../../../spec/updates.md#three-uses) tracks dependencies of Aiur itself, the project’s services and creators, and the Aiur releases a project consumes. These are separate inventories. When a product exposes a creator feed, only its opted-in records and permitted readers participate.

## Where members differ

- **Tickets**. Issue Tracker can read a player’s support ticket. Work Claims and Ticket Handling still control worker assignments and closure.
- **Priorities**. Build Queue can order studio projects. Build Order analyzes dependencies between work tickets.
- **Workflows**. Triggers identify a matching event. Workflow Engine checks the current approval before releasing a step.
- **Runner**. Capability Routing checks whether a session can do the task. Agent Runner starts and tracks it.
- **Workspaces**. Workspace Manager needs a real checkout. Prewarming can reuse verified inputs on a compatible host.
- **Gateway**. Use Host Actions for a registered capture and Host Capacity to check resources. Project Runtime requires separate permission to pause or reload a project.
- **History**. Run Telemetry records observations. Use Run Snapshots to summarize progress. Reading Agent Transcripts requires separate permission.
- **Review**. PR Check, Review Policy and Branch Health require repository evidence. A creator’s preview belongs in Request.
- **Tests**. Use Component Tests to compare software behavior. Code Health inspects code changes. The game owns any playability check.
- **Release**. Release Automation publishes software packages. Release Manager verifies deployment. The editor controls publishing worlds.
- **Models**. Model Registry chooses among approved accounts. Use Login Profiles separately for local Claude sessions.
- **Usage**. Quota Monitor reads provider limits and balances. The ticket cost lookup still requires an actual ticket.
- **Experiments**. Record assignments in Experiments. Use Experiment Statistics for two independent groups. Other designs need separate analysis.
- **Chat**. The composer can use the editor’s messaging service. Shared Chat uses Khala membership and history.
- **Request**. Attention Inbox routes the case. Only Request records an authorized answer for the reviewed version.
- **Voice**. Speech Synthesis can narrate on its own. Transcription and conversation are optional. Provider adapters expose only verified capabilities.
- **Alerts**. Group failures with Incident Alerts. Check Request reminders with Notification Rules. Push Relay reports transport status, without confirming anyone saw the alert.
- **Devices**. Stream Deck maps a key to an approved command. Device Pairing alone grants no project access.
- **MCP**. Use MCP Builder to connect the app’s own tools. The factory server pilot exposes only approved quota and ticket usage reads.
- **Dashboard**. Build UI accepts jobs without tickets. Ticket Details needs a ticket. The editor can provide its own navigation.
- **Skills**. Skill Directory finds guidance. Skill Manager installs it. Runner checks delivery to the receiving session.
- **Setup**. Configuration resolves settings supplied by the editor. Project Setup previews changes to a repository.
- **GitHub**. GitHub Access controls reads. Use Repo Events to recover missed comments. Both respect the viewer’s existing access.
