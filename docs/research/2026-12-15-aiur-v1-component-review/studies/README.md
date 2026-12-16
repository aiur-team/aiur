# Research before implementation

**15 December 2026 · Research draft.** The review maps 78 proposed component owners to ten shared decisions. Start with four independent questions. Can a run be recovered? Who may act? What is the smallest operation a consumer can call? What makes a comparison with direct delegation fair?

Each study links to the original observation, a failure case and an alternative for every assigned component. The design and execution of the studies are still open. The BO identifiers are planning references. They do not indicate filed issues or approved packages.

## Where to start

| Round | Shared question | Lead | Briefs |
| --- | --- | --- | --- |
| 1 | [Where does a run end?](round-1-run.md) | [BO-01](round-1-run.md#bo-01) Agent Runner | 6 |
| 1 | [Who owns the next action?](round-1-claim.md) | [BO-03](round-1-claim.md#bo-03) Work Claims | 4 |
| 1 | [What travels between packages?](round-1-surface.md) | [BO-04](round-1-surface.md#bo-04) Shared Contracts | 9 |
| 1 | [How will we know it helped?](round-1-learn.md) | [BO-05](round-1-learn.md#bo-05) Experiments | 8 |
| 2 | [Which messages need a wakeup?](round-2-deliver.md) | [BO-50](round-2-deliver.md#bo-50) Message Delivery | 9 |
| 2 | [What may we start this week?](round-2-fleet.md) | [BO-30](round-2-fleet.md#bo-30) Scheduler | 11 |
| 2 | [Who advances a ticket?](round-2-work.md) | [BO-09](round-2-work.md#bo-09) Ticket Handling | 8 |
| 2 | [How little context is enough?](round-2-skill.md) | [BO-41](round-2-skill.md#bo-41) Skill Manager | 7 |
| 3 | [What can OGM embed?](round-3-embed.md) | [BO-48](round-3-embed.md#bo-48) Dashboard | 7 |
| 3 | [Which actions belong on a device?](round-3-edge.md) | [BO-70](round-3-edge.md#bo-70) Phone App | 9 |

The first round defines a run, claim, interface and reliable baseline. The second reuses those definitions under failures and competing demand. The third tests whether work survives a change of host. Use a counterexample to reopen a shared decision with its lead. Do not introduce a second contract inside a consumer.

- [Alternatives and evidence](alternatives.md) records 40 comparison targets and studies, what each could replace and how to test it.
- [Handoffs, shared state and linked notes](handoffs.md) covers recovery across machines, seven failure cases, the database tradeoff and an optional Obsidian trial.
- [Interfaces, distribution and configuration](interfaces.md) covers one-tool use, 16 hosts, installation checks and nine historical workarounds.
- [Skills and routing](skills.md) covers 21 existing skills, 15 proposed actions, five synthetic pilot pairs and shared guidance.
- [Six skill libraries](skill-ecosystem.md) checks maintenance, licenses, targeted reuse and controlled comparisons for discovery and handoff.
- [Bash and native tools](shell/README.md) measures eleven repositories, tests a Git checkout after interruption and compares five ways to launch Git.
- [Component review](../README.md) gives the broader build and integration context.

## What the estimates mean

The original assessment scored research depth **6/10** and implementation readiness **4/10**. These are judgments about the decisions a fresh worker would still have to make. They have no measured calibration. Of the 78 starting observations, 74 cite code or tests and four cite plans or research. A predecessor or a downstream implementation can suggest a test without establishing V1 support.

On December 15, the earlier review reported matching five excerpts on the then-current Aiur branch ([BO-01](round-1-run.md#bo-01), [BO-02](round-1-claim.md#bo-02), [BO-03](round-1-claim.md#bo-03), [BO-04](round-1-surface.md#bo-04), [BO-23](round-2-fleet.md#bo-23)). Recheck the source, installed revision and consumer separately before relying on any observation. Clean installs, real cross-host recovery and time savings remain unproven.

The build graph contains 86 dependencies before the final suite and 39 into [BO-77](round-1-learn.md#bo-77). Shared Contracts has 17 direct dependents. None of the 78 draft entries lists a file conflict. Check actual edit paths before dividing implementation. For instance, Provider Selection needs quota and spend data, while placement also depends on initiative allocations and host capacity. Rehearse one shared scenario before creating runtime dependencies.

## How to test a proposal

| Lead method | Primary | Any role | Check |
| --- | --- | --- | --- |
| Trace existing behavior | 27 | 41 | Follow the caller through the handler to a test on current main. Identify what can be reused, wrapped, or retired. Preserve a regression case before removing a path. |
| Compare Gas City & Beads | 6 | 13 | Compare one concrete transition in Gas City or Beads with a second design. Record authority, recovery, and the assumptions that fail across independent machines. |
| Settle interfaces | 18 | 50 | Reach agreement between the producer and its smallest real consumer. Show a minimal request, response, error, and the behavior when a peer is absent. |
| Define fresh scope | 9 | 17 | State the smallest V1 promise, explicit exclusions and an option to omit it. Identify a product decision that could eliminate a package. |
| Measure against native | 6 | 30 | Replay the same task directly and with the proposed component. Record verified outcome, elapsed time, tokens and human intervention including failed runs. |
| Test a skill first | 12 | 13 | Compare native work, a short index and a focused instruction on the same examples. Introduce code only for a repeatable guarantee the skill cannot enforce. |

Each proposal has one primary method. Secondary methods overlap. Primary counts sum to 78.

### Two cases to replay

The [driver report](https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-12-15-aiur-improvements/nuc-findings/codex-driver-runs.md#L9-L19) records 169 completed runs on 95 tickets and 14 folders with no completed run. Of those 14, three were active at capture and 11 were older unfinished starts. Of the completed attempts, 168 returned exit code zero. The median duration was 43.6 minutes per completed attempt, with p90 of 154.9 minutes. Neither statistic measures request-to-merge time. Avoid conflating folders, attempts, unique tickets and actual deliveries. Include abandoned work in the denominator and state the observation window.

The [duplicate-work review](https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-12-06-duplicate-work/README.md#L8-L19) attributed 10 of 24 flagged cases to missed searches for prior answers. Seven had multiple cards for one decision. These were selected complaints, with overlapping categories. Test retrieval and decision identity separately before treating the proportions as general rates.

### Research handoff

Start with Agent Runner, GitHub Access and Work Claims after resolving the first shared questions. Compare doing nothing, native support, a procedure, reuse, a small adapter and a minimal Rust or TypeScript implementation. Keep a working direct path available. Preserve the Open Game Maker (OGM) consumer until a side-by-side trial demonstrates a benefit.

Return the owner, excluded behavior, smallest real consumer, affected files, typed inputs, results and errors, failure fixture, direct baseline and rollback criterion. Record what was actually observed, including missing data. The prior proposal called this an 8/10 handoff. A more useful test is whether an independent reader can describe the failure and recovery without inventing policy.

## Find a brief by ID

| ID | Owner | Study | Proposed skill or action |
| --- | --- | --- | --- |
| [BO-01](round-1-run.md#bo-01) | Agent Runner | [Where does a run end?](round-1-run.md) | `/aiur-agent-run run` |
| [BO-02](round-1-claim.md#bo-02) | GitHub Access | [Who owns the next action?](round-1-claim.md) | `/aiur-gh-access` |
| [BO-03](round-1-claim.md#bo-03) | Work Claims | [Who owns the next action?](round-1-claim.md) | `/aiur-work-start claim` |
| [BO-04](round-1-surface.md#bo-04) | Shared Contracts | [What travels between packages?](round-1-surface.md) | `/aiur-component-test contract` |
| [BO-05](round-1-learn.md#bo-05) | Experiments | [How will we know it helped?](round-1-learn.md) | `/aiur-experiment compare` |
| [BO-06](round-2-work.md#bo-06) | Main Branch Health | [Who advances a ticket?](round-2-work.md) | `/aiur-pr-review main` |
| [BO-07](round-1-claim.md#bo-07) | Issue Tracker | [Who owns the next action?](round-1-claim.md) | `/aiur-tracker issue` |
| [BO-08](round-1-claim.md#bo-08) | Request Intake | [Who owns the next action?](round-1-claim.md) | `/aiur-work-intake` |
| [BO-09](round-2-work.md#bo-09) | Ticket Handling | [Who advances a ticket?](round-2-work.md) | `/aiur-work-start ticket` |
| [BO-10](round-2-work.md#bo-10) | PR Evidence Check | [Who advances a ticket?](round-2-work.md) | `/aiur-pr-review evidence` |
| [BO-11](round-2-work.md#bo-11) | Merge Queue | [Who advances a ticket?](round-2-work.md) | `/aiur-pr-review queue` |
| [BO-12](round-1-learn.md#bo-12) | Code Health | [How will we know it helped?](round-1-learn.md) | `/aiur-simplify` |
| [BO-13](round-1-run.md#bo-13) | Agent Sandbox | [Where does a run end?](round-1-run.md) | `/aiur-agent-run sandbox` |
| [BO-14](round-2-work.md#bo-14) | Review Policy | [Who advances a ticket?](round-2-work.md) | `/aiur-pr-review policy` |
| [BO-15](round-3-embed.md#bo-15) | Request | [What can OGM embed?](round-3-embed.md) | `/aiur-request` |
| [BO-16](round-2-deliver.md#bo-16) | Message Bus | [Which messages need a wakeup?](round-2-deliver.md) | `/aiur-events bus` |
| [BO-17](round-2-deliver.md#bo-17) | Repository Events | [Which messages need a wakeup?](round-2-deliver.md) | `/aiur-tracker events` |
| [BO-18](round-2-deliver.md#bo-18) | Triggers | [Which messages need a wakeup?](round-2-deliver.md) | `/aiur-events trigger` |
| [BO-19](round-2-work.md#bo-19) | Workflow Engine | [Who advances a ticket?](round-2-work.md) | `/aiur-workflow` |
| [BO-20](round-1-run.md#bo-20) | Capability Routing | [Where does a run end?](round-1-run.md) | `/aiur-tools route` |
| [BO-21](round-1-surface.md#bo-21) | Configuration | [What travels between packages?](round-1-surface.md) | `/aiur-config explain` |
| [BO-22](round-2-fleet.md#bo-22) | Usage Ledger | [What may we start this week?](round-2-fleet.md) | `/aiur-usage ticket` |
| [BO-23](round-2-fleet.md#bo-23) | Quota Monitor | [What may we start this week?](round-2-fleet.md) | `/aiur-usage quota` |
| [BO-24](round-2-fleet.md#bo-24) | Provider Selection | [What may we start this week?](round-2-fleet.md) | `/aiur-usage choose` |
| [BO-25](round-2-fleet.md#bo-25) | Spend Limits | [What may we start this week?](round-2-fleet.md) | `/aiur-usage budget` |
| [BO-26](round-1-run.md#bo-26) | Workspace Manager | [Where does a run end?](round-1-run.md) | `/aiur-agent-run workspace` |
| [BO-27](round-1-run.md#bo-27) | Workspace Prewarming | [Where does a run end?](round-1-run.md) | `/aiur-agent-run prewarm` |
| [BO-28](round-2-fleet.md#bo-28) | Host Capacity | [What may we start this week?](round-2-fleet.md) | `/aiur-run capacity` |
| [BO-29](round-2-fleet.md#bo-29) | Build Queue | [What may we start this week?](round-2-fleet.md) | `/aiur-build-queue` |
| [BO-30](round-2-fleet.md#bo-30) | Scheduler | [What may we start this week?](round-2-fleet.md) | `/aiur-place-work` |
| [BO-31](round-1-learn.md#bo-31) | Run Telemetry | [How will we know it helped?](round-1-learn.md) | `/aiur-monitor telemetry` |
| [BO-32](round-1-learn.md#bo-32) | Run Snapshots | [How will we know it helped?](round-1-learn.md) | `/aiur-monitor snapshot` |
| [BO-33](round-1-learn.md#bo-33) | Analytics | [How will we know it helped?](round-1-learn.md) | `/aiur-analytics` |
| [BO-34](round-2-work.md#bo-34) | CI Diagnosis | [Who advances a ticket?](round-2-work.md) | `/aiur-pr-review ci` |
| [BO-35](round-2-deliver.md#bo-35) | Incident Alerts | [Which messages need a wakeup?](round-2-deliver.md) | `/aiur-monitor alerts` |
| [BO-36](round-2-deliver.md#bo-36) | Attention Inbox | [Which messages need a wakeup?](round-2-deliver.md) | `/aiur-monitor inbox` |
| [BO-37](round-2-fleet.md#bo-37) | Project Runtime | [What may we start this week?](round-2-fleet.md) | `/aiur-project-runtime` |
| [BO-38](round-2-fleet.md#bo-38) | Machine Gateway | [What may we start this week?](round-2-fleet.md) | `/aiur-gateway machine` |
| [BO-39](round-3-embed.md#bo-39) | Fleet View | [What can OGM embed?](round-3-embed.md) | `/aiur-monitor fleet` |
| [BO-40](round-2-skill.md#bo-40) | Build Order | [How little context is enough?](round-2-skill.md) | `/aiur-build-order` |
| [BO-41](round-2-skill.md#bo-41) | Skill Manager | [How little context is enough?](round-2-skill.md) | `/aiur-skill-sync` |
| [BO-42](round-2-skill.md#bo-42) | Skill Directory | [How little context is enough?](round-2-skill.md) | `/aiur-tools discover` |
| [BO-43](round-1-surface.md#bo-43) | Release Automation | [What travels between packages?](round-1-surface.md) | `/aiur-release` |
| [BO-44](round-1-surface.md#bo-44) | Aiur SDK | [What travels between packages?](round-1-surface.md) | `/aiur-sdk` |
| [BO-45](round-1-surface.md#bo-45) | CLI | [What travels between packages?](round-1-surface.md) | `/aiur-tools cli` |
| [BO-46](round-1-surface.md#bo-46) | Web API Host | [What travels between packages?](round-1-surface.md) | `/aiur-embed http` |
| [BO-47](round-3-embed.md#bo-47) | UI Kit | [What can OGM embed?](round-3-embed.md) | `/aiur-embed kit` |
| [BO-48](round-3-embed.md#bo-48) | Dashboard | [What can OGM embed?](round-3-embed.md) | `/aiur-monitor dashboard` |
| [BO-49](round-2-deliver.md#bo-49) | Shared Chat | [Which messages need a wakeup?](round-2-deliver.md) | `/aiur-khala` |
| [BO-50](round-2-deliver.md#bo-50) | Message Delivery | [Which messages need a wakeup?](round-2-deliver.md) | `/aiur-agent-messages delivery` |
| [BO-51](round-2-deliver.md#bo-51) | Agent Transcripts | [Which messages need a wakeup?](round-2-deliver.md) | `/aiur-agent-messages transcript` |
| [BO-52](round-1-surface.md#bo-52) | TUI | [What travels between packages?](round-1-surface.md) | `/aiur-run tui` |
| [BO-53](round-1-surface.md#bo-53) | MCP Server | [What travels between packages?](round-1-surface.md) | `/aiur-mcp serve` |
| [BO-54](round-2-skill.md#bo-54) | Project Setup | [How little context is enough?](round-2-skill.md) | `/aiur-init` |
| [BO-55](round-2-skill.md#bo-55) | Research Spike | [How little context is enough?](round-2-skill.md) | `/aiur-research-spike` |
| [BO-56](round-2-skill.md#bo-56) | Documentation Site | [How little context is enough?](round-2-skill.md) | `/aiur-tools docs` |
| [BO-57](round-2-fleet.md#bo-57) | Release Manager | [What may we start this week?](round-2-fleet.md) | `/aiur-deploy` |
| [BO-58](round-3-embed.md#bo-58) | Build Activity Board | [What can OGM embed?](round-3-embed.md) | `/aiur-embed activity` |
| [BO-59](round-3-embed.md#bo-59) | Ticket Details | [What can OGM embed?](round-3-embed.md) | `/aiur-embed ticket` |
| [BO-60](round-3-embed.md#bo-60) | Conversation Widget | [What can OGM embed?](round-3-embed.md) | `/aiur-embed chat` |
| [BO-61](round-1-learn.md#bo-61) | Experiment Statistics | [How will we know it helped?](round-1-learn.md) | `/aiur-experiment statistics` |
| [BO-62](round-1-learn.md#bo-62) | Configuration Optimizer | [How will we know it helped?](round-1-learn.md) | `/aiur-config optimize` |
| [BO-63](round-2-skill.md#bo-63) | Artifact Bridge | [How little context is enough?](round-2-skill.md) | `/aiur-artifact-bridge` |
| [BO-64](round-2-fleet.md#bo-64) | Host Actions | [What may we start this week?](round-2-fleet.md) | `/aiur-gateway action` |
| [BO-65](round-1-run.md#bo-65) | Session Launcher | [Where does a run end?](round-1-run.md) | `/aiur-run session` |
| [BO-66](round-2-deliver.md#bo-66) | Notification Rules | [Which messages need a wakeup?](round-2-deliver.md) | `/aiur-devices notify` |
| [BO-67](round-1-surface.md#bo-67) | MCP Builder | [What travels between packages?](round-1-surface.md) | `/aiur-mcp build` |
| [BO-68](round-3-edge.md#bo-68) | Device Pairing | [Which actions belong on a device?](round-3-edge.md) | `/aiur-devices pair` |
| [BO-69](round-3-edge.md#bo-69) | Push Relay | [Which actions belong on a device?](round-3-edge.md) | `/aiur-devices push` |
| [BO-70](round-3-edge.md#bo-70) | Phone App | [Which actions belong on a device?](round-3-edge.md) | `/aiur-devices phone` |
| [BO-71](round-3-edge.md#bo-71) | Watch App | [Which actions belong on a device?](round-3-edge.md) | `/aiur-devices watch` |
| [BO-72](round-3-edge.md#bo-72) | Speech Transcription | [Which actions belong on a device?](round-3-edge.md) | `/aiur-voice transcribe` |
| [BO-73](round-3-edge.md#bo-73) | Speech Synthesis | [Which actions belong on a device?](round-3-edge.md) | `/aiur-voice speak` |
| [BO-74](round-3-edge.md#bo-74) | ElevenLabs Adapter | [Which actions belong on a device?](round-3-edge.md) | `/aiur-voice elevenlabs` |
| [BO-75](round-3-edge.md#bo-75) | Voice Conversation | [Which actions belong on a device?](round-3-edge.md) | `/aiur-voice talk` |
| [BO-76](round-3-edge.md#bo-76) | Stream Deck | [Which actions belong on a device?](round-3-edge.md) | `/aiur-devices deck` |
| [BO-77](round-1-learn.md#bo-77) | Component Tests | [How will we know it helped?](round-1-learn.md) | `/aiur-component-test verify` |
| [BO-78](round-2-work.md#bo-78) | Executor | [Who advances a ticket?](round-2-work.md) | `/aiur-executor` |
