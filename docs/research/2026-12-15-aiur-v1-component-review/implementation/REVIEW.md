# Review one component

Start with [Agent Runner](components/BO-01.md#design), [Request](components/BO-15.md#design) or [Message Delivery](components/BO-50.md#design). Use `node docs/v1.mts review BO-01` for the short version. Substitute a component or issue number. No install or network is needed.

Follow the caller, the proposed boundary and what would reverse the decision. Record the selected operation, owner, acceptable dependency or in-house choice, evidence and revisit condition in its spec. Review only the prerequisite operation actually needed. Leave the other options open.

A review grants no implementation or experiment approval. Build an approved change once. The [four-way demo](../benchmark/ABCD.md) stays on hold until separately requested and signed off. Each example in the spec is a possible local check, never a scheduled comparison.

[How to judge the choices](REVIEW-NOTES.md) · [All tickets](README.md#directory) · [Alternative packages and effort](../../2026-12-17-reuse-options/REPORT.md) · [Build order](launch/ORDER.md) · [Dependency waves](validation.md)

## Who supplies the behavior

- **Own · 43** · Keep the behavior in Aiur.
- **Hybrid · 24** · Use a tool behind an Aiur decision.
- **Delegate · 11** · Use the existing tool or platform.

These are defaults for one useful operation after approval. An Aiur-owned rule may be an existing function or a skill. Every delivered component keeps its own small package. A nearby owner marks a boundary to review and adds no prerequisite.

## Keep a separate owner · 42

| Component and design | First approach | Overlap | Proposed starting point |
| --- | --- | --- | --- |
| [BO-02 · GitHub Access](components/BO-02.md#design) | Own | [BO-17 · Repo Events](components/BO-17.md#design) | Reuse the V0 gh-access broker for explicit GitHub reads so shell and Node callers draw from one budget. |
| [BO-03 · Work Claims](components/BO-03.md#design) | Hybrid | [BO-11 · Merge Queue](components/BO-11.md#design) | Use a transactional fixture with the destination’s clock. Check holder, generation and expiry in the write that saves the result and receipt. |
| [BO-04 · Shared Contracts](components/BO-04.md#design) | Own | [BO-45 · CLI](components/BO-45.md#design) | Reuse the V0 contract schemas and packed consumer fixtures so one declaration can serve independent clients offline. |
| [BO-05 · Experiments](components/BO-05.md#design) | Own | [BO-61 · Experiment Statistics](components/BO-61.md#design) | Keep the offline worksheet. Match observations to issued assignments so a worker that never replies remains visible. |
| [BO-09 · Ticket Handling](components/BO-09.md#design) | Own | [BO-07 · Issue Tracker](components/BO-07.md#design) | Use one pure TypeScript decision over shared facts and supplied time so two machines can explain the same ticket. |
| [BO-10 · PR Check](components/BO-10.md#design) | Hybrid | [BO-06 · Branch Health](components/BO-06.md#design) | Combine native CI receipts with one TypeScript check for scope and freshness because a matching job name can mask a rerun. |
| [BO-12 · Code Health](components/BO-12.md#design) | Own | [BO-04 · Shared Contracts](components/BO-04.md#design) | Reuse V0 ownership and size checks with compiler import data so a small change needs only the affected consumers reviewed. |
| [BO-13 · Agent Sandbox](components/BO-13.md#design) | Delegate | [BO-28 · Host Capacity](components/BO-28.md#design) | Use an available whole-worker sandbox first. Consider rootless Podman on an equipped Linux host if the native profile lacks a required control. |
| [BO-14 · Review Policy](components/BO-14.md#design) | Own | [BO-11 · Merge Queue](components/BO-11.md#design) | Extract V0’s resolvePolicy and reviewRefusals behavior into one TypeScript evaluator so previews and landing report the same reasons. |
| [BO-17 · Repo Events](components/BO-17.md#design) | Hybrid | [BO-02 · GitHub Access](components/BO-02.md#design) | Feed authenticated webhook and catch-up fixtures through one TypeScript normalizer using V0’s versioned comment keys. Leave existing ingress intact. |
| [BO-18 · Triggers](components/BO-18.md#design) | Hybrid | [BO-03 · Work Claims](components/BO-03.md#design) | Give native timers the wakeup and reuse V0’s UTC occurrence calculation so scheduled and event-driven starts can identify one action. |
| [BO-23 · Quota Monitor](components/BO-23.md#design) | Hybrid | [BO-24 · Provider Selection](components/BO-24.md#design) | Use recorded Codex App Server readings and an injected clock. Resolve the binding quota windows before considering a forecast. |
| [BO-24 · Provider Selection](components/BO-24.md#design) | Own | [BO-20 · Capability Routing](components/BO-20.md#design) | Apply account, model and effort constraints before V0’s stable ordering in TypeScript. Leave optional effort increases off until justified. |
| [BO-25 · Spend Limits](components/BO-25.md#design) | Own | [BO-22 · Usage Ledger](components/BO-22.md#design) | Use V0 capacity fixtures to test one atomic TypeScript reservation rule. Require enforceable ceilings before admitting a run under hard limits. |
| [BO-28 · Host Capacity](components/BO-28.md#design) | Hybrid | [BO-13 · Agent Sandbox](components/BO-13.md#design) | Read effective host limits and checkout volume pressure. If native admission cannot serialize callers, reserve each heavy step in one host-local SQLite transaction. |
| [BO-29 · Build Queue](components/BO-29.md#design) | Own | [BO-25 · Spend Limits](components/BO-25.md#design) | Keep V0 change IDs and commit each queue revision with its receipt so retries survive later allocation edits. |
| [BO-30 · Scheduler](components/BO-30.md#design) | Own | [BO-40 · Build Order](components/BO-40.md#design) | Use one pure TypeScript placement rule with exact integer products. Rounding can turn unequal service into a tie. |
| [BO-31 · Run Telemetry](components/BO-31.md#design) | Own | [BO-01 · Agent Runner](components/BO-01.md#design) | Use one bounded TypeScript importer for V0 journal fixtures and live observations so overlapping pages cannot inflate counts. |
| [BO-32 · Run Snapshots](components/BO-32.md#design) | Own | [BO-31 · Run Telemetry](components/BO-31.md#design) | Fold saved observations in TypeScript with the V0 projection fixtures so terminal and browser can reconstruct the same historical view. |
| [BO-37 · Project Runtime](components/BO-37.md#design) | Hybrid | [BO-28 · Host Capacity](components/BO-28.md#design) | Use a foreground context first. Key optional Linux systemd units by repository and instance so sibling restarts remain isolated. |
| [BO-39 · Fleet View](components/BO-39.md#design) | Own | [BO-03 · Work Claims](components/BO-03.md#design) | Adapt the V0 Rust reducer behind one prebuilt Node binding so terminal and dashboard use the same ownership comparison. |
| [BO-41 · Skill Manager](components/BO-41.md#design) | Hybrid | [BO-42 · Skill Directory](components/BO-42.md#design) | Preview a pinned file list in TypeScript for one selected client. V0’s launcher can write to three clients. |
| [BO-43 · Release Automation](components/BO-43.md#design) | Hybrid | [BO-57 · Release Manager](components/BO-57.md#design) | Pair V0’s release planner with read-only npm metadata for one wrapper. A tag cannot prove which bytes were uploaded. |
| [BO-45 · CLI](components/BO-45.md#design) | Own | [BO-44 · Aiur SDK](components/BO-44.md#design) | Use Node util.parseArgs with tokens enabled. Check option cardinality before imports because strict parsing can silently keep the last file argument. |
| [BO-46 · Web API Host](components/BO-46.md#design) | Own | [BO-16 · Message Bus](components/BO-16.md#design) | Mount one Fetch handler in the existing server so an authorized feed needs no additional listener. |
| [BO-47 · UI Kit](components/BO-47.md#design) | Delegate | [BO-48 · Dashboard](components/BO-48.md#design) | Use the browser's native modal with existing aiur-style tokens so every embedded control inherits the same keyboard behavior. |
| [BO-48 · Dashboard](components/BO-48.md#design) | Own | [BO-58 · Build UI](components/BO-58.md#design) | Keep the shipped V0 rail and navigation and mount one existing board from a saved snapshot to avoid background GitHub reads. |
| [BO-49 · Shared Chat](components/BO-49.md#design) | Delegate | [BO-50 · Message Delivery](components/BO-50.md#design) | Use the supported Khala client for a mixed-provider thread so membership, history and message identity stay in one service. |
| [BO-50 · Message Delivery](components/BO-50.md#design) | Own | [BO-49 · Shared Chat](components/BO-49.md#design) | Apply the existing listener rules in TypeScript over a supplied receipt store because a queue acknowledgement cannot prove worker consumption. |
| [BO-51 · Agent Transcripts](components/BO-51.md#design) | Hybrid | [BO-60 · Conversation Widget](components/BO-60.md#design) | Try one bounded page from the installed Codex app-server reader to preserve original references without storing a second transcript. |
| [BO-53 · MCP Server](components/BO-53.md#design) | Hybrid | [BO-67 · MCP Builder](components/BO-67.md#design) | Use the official TypeScript MCP SDK for one selected read. Keep framing and negotiation in the library and configure only the requested transport. |
| [BO-55 · Research Spike](components/BO-55.md#design) | Own | [BO-40 · Build Order](components/BO-40.md#design) | Use a research skill and pinned Git searches so a corrected finding remains traceable from its original heading. |
| [BO-56 · Documentation Site](components/BO-56.md#design) | Hybrid | [BO-43 · Release Automation](components/BO-43.md#design) | Keep VitePress. Build pages, search and agent examples from the same frozen operations and release evidence. |
| [BO-57 · Release Manager](components/BO-57.md#design) | Delegate | [BO-43 · Release Automation](components/BO-43.md#design) | Use the existing deployment controller’s history and a functional read to distinguish a healthy old build from the intended rollout. |
| [BO-59 · Ticket Details](components/BO-59.md#design) | Own | [BO-58 · Build UI](components/BO-58.md#design) | Keep the existing ticket dialog and validate each returned history page against the active ticket before appending it. |
| [BO-61 · Experiment Statistics](components/BO-61.md#design) | Own | [BO-05 · Experiments](components/BO-05.md#design) | Keep the existing optional Bash entry and Python calculator. Withhold disputed estimates until exact small examples agree. |
| [BO-65 · Session Launcher](components/BO-65.md#design) | Delegate | [BO-01 · Agent Runner](components/BO-01.md#design) | For occasional local opens use Bash and a private tmux socket. Native session creation already arbitrates duplicate names. |
| [BO-66 · Notification Rules](components/BO-66.md#design) | Own | [BO-69 · Push Relay](components/BO-69.md#design) | Use a pure TypeScript preview before sending because a muted phone can still receive unwanted data. |
| [BO-68 · Device Pairing](components/BO-68.md#design) | Own | [BO-38 · Machine Gateway](components/BO-38.md#design) | Reuse V0’s single-use checks inside one enrollment transaction because separate approval and registration writes can strand a device. |
| [BO-69 · Push Relay](components/BO-69.md#design) | Own | [BO-66 · Notification Rules](components/BO-66.md#design) | Read retained relay receipts through a trusted local adapter. Keep read access independent of notification submission. |
| [BO-72 · Speech Transcription](components/BO-72.md#design) | Own | [BO-74 · Voice Adapters](components/BO-74.md#design) | Use native dictation for simple notes. For streaming, replay V0 Scribe fixtures against a segment reducer because identical words can be legitimate repeats. |
| [BO-73 · Speech Synthesis](components/BO-73.md#design) | Hybrid | [BO-75 · Voice Conversation](components/BO-75.md#design) | Use native speech controls first. A browser needing interruption can use a bounded WAV with one Web Audio source per utterance. |

## Share one implementation · 12

| Component and design | First approach | Overlap | Proposed starting point |
| --- | --- | --- | --- |
| [BO-06 · Branch Health](components/BO-06.md#design) | Hybrid | [BO-10 · PR Check](components/BO-10.md#design) | Apply BO-10’s latest-attempt rule to recorded GitHub checks and required statuses so both readers interpret the same commit evidence consistently. |
| [BO-20 · Capability Routing](components/BO-20.md#design) | Own | [BO-50 · Message Delivery](components/BO-50.md#design) | Explain native offers in a short skill. Leave receipt handling in each caller so discovery needs no routing service. |
| [BO-27 · Workspace Prewarming](components/BO-27.md#design) | Delegate | [BO-26 · Workspace Manager](components/BO-26.md#design) | Use the project’s pinned pnpm for one fetch and a frozen offline copy per trusted checkout. Each checkout still needs private files. |
| [BO-34 · CI Diagnosis](components/BO-34.md#design) | Own | [BO-02 · GitHub Access](components/BO-02.md#design) | Use a read-only skill over saved workflow attempts and V0 failure digests to avoid fetching logs already covered by annotations. |
| [BO-42 · Skill Directory](components/BO-42.md#design) | Own | [BO-04 · Shared Contracts](components/BO-04.md#design) | Generate a short Markdown directory from declared operations so offline discovery needs neither an index server nor an installer. |
| [BO-44 · Aiur SDK](components/BO-44.md#design) | Own | [BO-04 · Shared Contracts](components/BO-04.md#design) | Export one typed function beside its component and reuse the V0 injected fetch pattern only when a remote caller appears. |
| [BO-52 · TUI](components/BO-52.md#design) | Delegate | [BO-65 · Session Launcher](components/BO-65.md#design) | For the proposed Bash pager, open the file by input redirection before starting the viewer. A noninteractive pager can mask a missing file. |
| [BO-62 · Configuration Optimizer](components/BO-62.md#design) | Own | [BO-21 · Configuration](components/BO-21.md#design) | Keep a short optimization subskill. One reversible settings proposal needs neither a search service nor permission to run an experiment. |
| [BO-64 · Host Actions](components/BO-64.md#design) | Hybrid | [BO-38 · Machine Gateway](components/BO-38.md#design) | Use a typed gateway recipe only for an approved host action. Reuse the target’s durable lookup to recover a lost reply. |
| [BO-67 · MCP Builder](components/BO-67.md#design) | Delegate | [BO-53 · MCP Server](components/BO-53.md#design) | Use the host’s installed MCP SDK in a short recipe so the editor keeps its own transport and permissions. |
| [BO-70 · Phone App](components/BO-70.md#design) | Hybrid | [BO-48 · Dashboard](components/BO-48.md#design) | Reuse the responsive dashboard through a phone browser so restoring a review needs only one authenticated navigation path. |
| [BO-78 · Executor](components/BO-78.md#design) | Own | [BO-03 · Work Claims](components/BO-03.md#design) | Use a short aiur-run briefing with native delegation so independent work survives closing the coordinator’s session. |

## Separate responsibilities inside the package · 18

| Component and design | First approach | Overlap | Proposed starting point |
| --- | --- | --- | --- |
| [BO-01 · Agent Runner](components/BO-01.md#design) | Hybrid | [BO-13 · Agent Sandbox](components/BO-13.md#design) | Reserve one attempt in TypeScript with a fake session. When a live route is authorized, let the provider own its loop. |
| [BO-07 · Issue Tracker](components/BO-07.md#design) | Hybrid | [BO-09 · Ticket Handling](components/BO-09.md#design) | Reuse V0 backend fixtures for one read-only GitHub adapter so a single tracker works without installing Linear. |
| [BO-08 · Request Intake](components/BO-08.md#design) | Own | [BO-03 · Work Claims](components/BO-03.md#design) | Pair scoped tracker search with the intake skill and V0 decision table because similar wording can hide different outcomes. |
| [BO-11 · Merge Queue](components/BO-11.md#design) | Delegate | [BO-34 · CI Diagnosis](components/BO-34.md#design) | Prefer GitHub’s protected merge queue for the reviewed head. One writer must enforce current authority and reconcile lost replies. |
| [BO-15 · Request](components/BO-15.md#design) | Own | [BO-19 · Workflow Engine](components/BO-19.md#design) | Keep V0’s option form and a single local journal. Consider Node SQLite for atomic receipts only if the journal fails restart or concurrency checks. |
| [BO-16 · Message Bus](components/BO-16.md#design) | Own | [BO-17 · Repo Events](components/BO-17.md#design) | Use TypeScript callbacks for disposable signals. Reuse V0 journal fixtures only when a subscriber must catch up after disconnection. |
| [BO-22 · Usage Ledger](components/BO-22.md#design) | Own | [BO-25 · Spend Limits](components/BO-25.md#design) | Reuse Aiur accounting types and V0 correction fixtures in one TypeScript ledger. Accept plain provider measurements without installing another SDK. |
| [BO-26 · Workspace Manager](components/BO-26.md#design) | Hybrid | [BO-13 · Agent Sandbox](components/BO-13.md#design) | Verify borrowed checkouts first. Use Git worktree for trusted managed copies. Consider Bash only for a measured detached checkout benefit. |
| [BO-33 · Analytics](components/BO-33.md#design) | Own | [BO-61 · Experiment Statistics](components/BO-61.md#design) | Use one TypeScript calculation over frozen V0 interval fixtures so the dashboard and digest count the same requests. |
| [BO-35 · Incident Alerts](components/BO-35.md#design) | Hybrid | [BO-16 · Message Bus](components/BO-16.md#design) | Preserve V0 watchdog notice IDs in the local feed. Consider an existing Alertmanager route only when a receiver can deduplicate each episode. |
| [BO-36 · Attention Inbox](components/BO-36.md#design) | Own | [BO-15 · Request](components/BO-15.md#design) | Rebuild the V0 dashboard’s case list from authorized source records so a missed Executor wake cannot hide a pending decision. |
| [BO-38 · Machine Gateway](components/BO-38.md#design) | Hybrid | [BO-37 · Project Runtime](components/BO-37.md#design) | Keep the authenticated transport. Consider an enrolled OpenSSH subsystem for a permitted project read on a managed host without adding a listener. |
| [BO-40 · Build Order](components/BO-40.md#design) | Own | [BO-58 · Build UI](components/BO-58.md#design) | Compute waves with a small TypeScript traversal and reuse the V0 renderer independently so scripts never load the browser view. |
| [BO-54 · Project Setup](components/BO-54.md#design) | Hybrid | [BO-41 · Skill Manager](components/BO-41.md#design) | Keep V0’s project selection questions and use a TypeScript preview to constrain the native installer to approved edits. |
| [BO-58 · Build UI](components/BO-58.md#design) | Own | [BO-40 · Build Order](components/BO-40.md#design) | Keep V0’s packaged activity views. Import the optional Build Order graph only on demand so ordinary list and timeline visits stay lightweight. |
| [BO-60 · Conversation Widget](components/BO-60.md#design) | Own | [BO-15 · Request](components/BO-15.md#design) | Keep the existing composer and bind each send to a draft revision because a newer draft can contain identical text. |
| [BO-75 · Voice Conversation](components/BO-75.md#design) | Own | [BO-15 · Request](components/BO-15.md#design) | Use the host conversation UI first. Keep V0 correction cases for a small TypeScript turn controller only when interrupted confirmations need it. |
| [BO-77 · Component Tests](components/BO-77.md#design) | Hybrid | [BO-05 · Experiments](components/BO-05.md#design) | Start with one saved consumer result. During package verification, consider pinned publint because a broken declaration path can escape a JavaScript import. |

## Defer the extra machinery · 6

| Component and design | First approach | Overlap | Proposed starting point |
| --- | --- | --- | --- |
| [BO-19 · Workflow Engine](components/BO-19.md#design) | Own | [BO-15 · Request](components/BO-15.md#design) | Use a manual handoff as the control. Extract V0’s TypeScript reducer only after a recurring wait or failed recovery warrants it. |
| [BO-21 · Configuration](components/BO-21.md#design) | Own | [BO-04 · Shared Contracts](components/BO-04.md#design) | Use each package’s typed options first. Add one TypeScript resolver when a caller needs precedence and provenance across installed owners. |
| [BO-63 · Artifact Bridge](components/BO-63.md#design) | Delegate | [BO-20 · Capability Routing](components/BO-20.md#design) | Try an authorized native export pinned to the requested revision before introducing a helper for a missing operation. |
| [BO-71 · Watch App](components/BO-71.md#design) | Delegate | [BO-70 · Phone App](components/BO-70.md#design) | Try native notification mirroring with a generic dated alert so a watch application can wait for demonstrated demand. |
| [BO-74 · Voice Adapters](components/BO-74.md#design) | Hybrid | [BO-72 · Speech Transcription](components/BO-72.md#design) | Try native speech first. For an unmet need replay ElevenLabs speech and OpenAI Realtime conversation fixtures through separate ports. |
| [BO-76 · Stream Deck](components/BO-76.md#design) | Own | [BO-04 · Shared Contracts](components/BO-04.md#design) | Use a native shortcut for a fixed read. Reuse the Linux sidecar only when a physical key must display current state. |

## Outside the original launch plan

[BO-79 · Login Profiles](components/BO-79.md) · Set up a second Claude Code login, start a chat on either account or hand off work without closing the original.

Prefer native Claude Code authentication. Adapt the MIT skill flow and retain the V0 default-profile regression. Compare a direct native alias with a thin Aiur wrapper. Use `node docs/v1.mts review BO-79` to review this parked proposal.
