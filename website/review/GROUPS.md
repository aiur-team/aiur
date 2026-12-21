# A smaller component list for review

**Proposal, 21 December 2026.** Show 44 one-word entries for 76 public tools. Of those entries, 23 open a choice of tools and 21 stand alone. Leave the 78 filed designs, individual install contracts, guide links, skills and build order intact. The two held clients remain outside the public list.

Try `/?view=groups#components` and `/?view=groups#stack` on a build of this branch. The link on **76 tools** returns to the original list. The stack shows 28 starting points. **All 44** reveals the rest. Its traces are examples of cooperation. The circle shows build inputs between groups.

## What would change for an operator?

- **Voice** gives one place to look. For narration, select Speech Synthesis. No microphone, transcript store or conversation controller is required. A conversation can use a native provider path or compose transcription and playback. An adapter can check quota without opening an audio stream.
- **Request** brings the decision and inbox together. A user responds to an agent’s Request with a Command. **Intake** starts from a proposed task and looks for work already under way. No prompt needs to become a decision just to enter the factory.
- **Priorities** covers Build Order and Build Queue. A graph answers what can start. The queue decides which project gets time. **Scheduler** picks the host and **Gateway** exposes that host’s available capacity. **Fleet** reads the picture across machines.
- **Contracts** stays visible. Combining it with SDK mislabels 16 inputs from other tools that reference a declaration. CLI is a good example. Following its line now opens Contracts. Following Scheduler’s line to Gateway opens Host Capacity.

## Packaging decision

Use the [smallest useful job](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/integration/INDEPENDENT.md) as the test of independence. Removing the two held designs leaves 49 direct jobs, 22 that need an external tool, device or account, and five that require another capability. The five are SDK reading quota, Dashboard reading a build plan, MCP serving usage, Host Actions using a gateway and Executor using ticket handling. Each can use a compatible implementation. These counts describe the design. Standalone installation still needs to be demonstrated.

| Choice | Entries | Proposed action |
| --- | ---: | --- |
| Keep | 21 | One visible job and one owner. |
| List | 14 | Browse together. Leave installation independent. |
| Preset | 6 | Let [Project Setup](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-54.md) suggest a selection. Show dependencies and permissions before installing. No extra service. |
| Share | 3 | Test one common implementation for a specific pair. Keep the [independent wrappers](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/requirements.md#component-packages) and leave other members separate. |

### Which code should ship together?

1. **History** is the strongest candidate for one underlying package with capture and snapshot entry points. Import only the snapshot reader in a clean project. Replay saved records with gaps, duplicates and a chosen cutoff. Reject the combined distribution if it loads a collector, reads private transcripts or needs a running process.
2. **Review** should share only the pure evidence selector between Branch Health and PR Check. Replay the same commit with an old success, a failed rerun and an incomplete page. Both readers must agree about which evidence is current. Branch policy and PR scope can still differ. Avoid a new package if one existing export suffices.
3. **Workspaces** should share the preparation hook. Creating a cold checkout must work without a package manager, and a failed warmup must leave it usable. Warm two private checkouts from the same pinned inputs. Reject bundling if either can mutate the other or a cache miss slows the ordinary checkout.

For each pair, compare the same clean consumer using separate and shared implementations. Record installed bytes, dependencies loaded, cold command time, time to the useful result, failure recovery and duplicated logic removed. Keep the smaller ownership boundary unless sharing improves a measured cost without adding permissions, background work or a comparable regression. No trials or implementation are authorized by this proposal.

## Complete map

Member links lead to the unchanged specifications. A card’s first example supplies its initial icon and position. Filtering by determinism opens the matching member. Selecting another member changes the operation, provider labels, diagram and guide together.

### Plan

| Entry | Tools | Choice | Why |
| --- | --- | --- | --- |
| Intake | [Request Intake](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-08.md) | Keep | Search existing work before creating a ticket. A decision from an operator is a different input. |
| Research | [Research Spike](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-55.md) | Keep | A reusable research brief can answer a question before there is a project or a queue. |
| Tickets | [Ticket Handling](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-09.md), [Work Claims](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-03.md), [Issue Tracker](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-07.md) | Preset | Offer tracker, lifecycle and claims together for a team board. Reading issues needs no writer or lock. |
| Priorities | [Build Order](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-40.md), [Build Queue](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-29.md) | List | Show what is unblocked and what gets capacity. Keep an offline graph independent of durable budget revisions. |
| Workflows | [Workflow Engine](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-19.md), [Triggers](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-18.md) | List | A workflow can start manually. A trigger can invoke a single task without a workflow engine. |
| Scheduler | [Scheduler](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-30.md) | Keep | Place ready work on a machine. Neither dependency order nor a local slot reservation chooses a host. |

### Orchestrate

| Entry | Tools | Choice | Why |
| --- | --- | --- | --- |
| Runner | [Agent Runner](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-01.md), [Capability Routing](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-20.md) | List | Run an agent even without a capability probe. Other callers can check tool availability without launching an agent. |
| Sandbox | [Agent Sandbox](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-13.md) | Keep | Isolate execution independently of the provider, checkout or method of delegation. |
| Workspaces | [Workspace Manager](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-26.md), [Workspace Prewarming](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-27.md) | Share | Prepare a checkout and optionally warm it. An existing checkout can use the cache on its own. |
| Gateway | [Machine Gateway](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-38.md), [Host Capacity](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-28.md), [Project Runtime](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-37.md), [Host Actions](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-64.md) | Preset | Start with a trusted host and its capacity. Require explicit selection of project supervision and remote actions. |
| Fleet | [Fleet View](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-39.md) | Keep | Read reports from many machines without the authority to run jobs on them. |
| History | [Run Telemetry](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-31.md), [Run Snapshots](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-32.md), [Agent Transcripts](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-51.md) | Share | Capture and replay share a record format. Transcripts can contain private text and need separate access. |
| Events | [Message Bus](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-16.md) | Keep | Fan out durable facts to many readers. Feeding a consumer does not imply waking an agent. |
| Executor | [Executor](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-78.md) | Keep | Choosing and supervising work stays optional. A single run needs no planner. |

### Ship

| Entry | Tools | Choice | Why |
| --- | --- | --- | --- |
| Review | [PR Check](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-10.md), [Review Policy](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-14.md), [Branch Health](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-06.md) | Share | Check branch and PR evidence with one latest-attempt rule. Keep decisions about who may approve outside it. |
| CI | [CI Diagnosis](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-34.md) | Keep | Explain one failed job from a log. Diagnosis needs neither merge authority nor a running review service. |
| Tests | [Component Tests](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-77.md), [Code Health](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-12.md) | List | Portable consumer tests and static code checks can run independently on arbitrary projects. |
| Merge | [Merge Queue](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-11.md) | Keep | Queue admission, bisection and merge confirmation have their own authority and recovery requirements. |
| Release | [Release Manager](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-57.md), [Release Automation](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-43.md) | List | Publishing a package and rolling a version out across machines have different credentials and rollback steps. |
| Contracts | [Shared Contracts](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-04.md) | Keep | Validate operation declarations without installing a runtime client. Many tools use a declaration directly. |

### Measure

| Entry | Tools | Choice | Why |
| --- | --- | --- | --- |
| Models | [Model Registry](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-24.md) | Keep | Keep account selection with model eligibility. Balance reads and shared spend authorization have different owners. |
| Usage | [Usage Ledger](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-22.md), [Quota Monitor](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-23.md) | List | Local cost records outlive provider quota windows. Record usage offline without account credentials. |
| Budget | [Spend Limits](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-25.md) | Keep | Atomically reserve shared capacity. A quota reading by itself cannot prevent simultaneous overspend. |
| Analytics | [Analytics](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-33.md) | Keep | Locate waiting and retry costs from exported records without configuration write access. |
| Experiments | [Experiments](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-05.md), [Experiment Statistics](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-61.md) | List | Collect comparable runs separately from analyzing existing samples. Neither path authorizes a trial. |
| Optimize | [Configuration Optimizer](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-62.md) | Keep | Suggest one reversible change without acquiring the authority to make it. |

### Message

| Entry | Tools | Choice | Why |
| --- | --- | --- | --- |
| Chat | [Shared Chat](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-49.md), [Chat](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-60.md) | Preset | Offer a shared room with a ready-made widget. A host page can supply its own transport or render its own UI. |
| Request | [Request](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-15.md), [Attention Inbox](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-36.md) | Preset | Offer an inbox with decisions. A headless Request still accepts a Command, and the inbox also shows incidents. |
| Voice | [Voice Conversation](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-75.md), [Speech Transcription](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-72.md), [Speech Synthesis](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-73.md), [Voice Adapters](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-74.md) | Preset | Choose dictation, narration or an interactive conversation and add only the requested provider route. |
| Listeners | [Message Delivery](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-50.md) | Keep | Delivery filters and wakeups belong to agent sessions. They are independent of human alert preferences. |
| Alerts | [Incident Alerts](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-35.md), [Notification Rules](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-66.md), [Push Relay](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-69.md) | List | Keep eligibility in the original sender. A relay reads an opaque payload. Incident detection also works offline. |
| Devices | [Device Pairing](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-68.md), [Stream Deck](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-76.md) | List | Device enrollment and Stream Deck shortcuts serve different hardware. Pairing never grants push or job permissions. |

### Integrate

| Entry | Tools | Choice | Why |
| --- | --- | --- | --- |
| CLI | [CLI](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-45.md) | Keep | Discover installed commands from declarations. A command need not load every advertised feature. |
| Terminal | [TUI](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-52.md), [Session Launcher](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-65.md) | List | An interactive console can browse saved work. Launching a shell is optional and has separate permissions. |
| SDK | [Aiur SDK](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-44.md) | Keep | A caller can consume a typed operation with a compatible reader. Avoid shipping one client for the whole factory. |
| MCP | [MCP Server](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-53.md), [MCP Builder](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-67.md) | List | A recipe to expose another app’s tool does not require the Aiur server. The server has its own grants. |
| API | [Web API Host](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-46.md) | Keep | Expose authorized web routes and streams without requiring Dashboard or a particular deployment. |
| Dashboard | [Dashboard](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-48.md), [Build UI](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-58.md), [Ticket Details](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-59.md) | Preset | Offer the board and ticket inspector together, with independent views for embedded clients and saved plans. |
| UI | [UI Kit](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-47.md) | Keep | Reuse interface primitives without data access, agent sessions or an application shell. |
| Skills | [Skill Directory](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-42.md), [Skill Manager](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-41.md) | List | Discovery reads declarations. Installation edits local files. Keep the read-only path available by itself. |
| Docs | [Documentation Site](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-56.md) | Keep | Publish static guides independently of the toolkit used by an implementation agent. |
| Artifacts | [Artifact Bridge](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-63.md) | Keep | Versioned file handoff needs explicit grants even when chat or a model account is already connected. |
| Setup | [Configuration](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-21.md), [Project Setup](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-54.md) | List | Inspect configuration without installing anything. Project initialization owns proposals and consent for changes. |
| GitHub | [GitHub Access](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-02.md), [Repo Events](../../docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-17.md) | List | A shared read cache should work for scripts without a webhook service. Event ingestion can reuse it when installed. |

## Check the projection

[The group map](../src/home/groups.js) uses the [public build graph](../src/home/needs.js). Of 122 links, 38 exercise the final assembled product in Component Tests and 17 stay within a group. The remaining 67 become 57 distinct lines. A line may represent several checks. It never grants permission or installs a package. [Stack traces](../src/home/stack-groups.js) answer a separate question about how work moves.

[Browser and graph checks](../tests/component-groups.spec.ts) cover membership, missing peers, cycles, the two list sizes, provider changes, direct links, Back, mobile widths and the original catalog. Before promoting the view, try finding narration, the authority to run a remote job and the owner of a blocked ticket. If people cannot reach the right tool without guessing, revise its grouping before changing a spec.
