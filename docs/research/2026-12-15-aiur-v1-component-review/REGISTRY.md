# Registry crosswalk

[Review instructions](README.md) · [Design](DESIGN.md)

The 67 registry IDs below describe the [earlier registry](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components.json). Many IDs cover several operations. The 78 proposals group 113 public capabilities. One additional helper stays internal. Use [the decision table](DESIGN.md#decision-owners) to resolve overlapping concepts. An empty registry match in a component card is a question to investigate.

| Registry ID | Earlier name | Capabilities | Proposed owners |
|---|---|---|---|
| [accounting](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/accounting.json) | Usage and account meters | `provider-selection`, `token-usage`, `quota-monitor`, `cost-attribution`, `spend-limits`, `capacity-forecast`, `capacity-history` | [BO-24](area-07.md#bo-24), [BO-22](area-07.md#bo-22), [BO-23](area-07.md#bo-23), [BO-25](area-07.md#bo-25), [BO-33](area-08.md#bo-33) |
| [agent-runner](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/agent-runner.json) | Agent turns | `agent-runner`, `agent-roles`, `ticket-worker` | [BO-01](area-04.md#bo-01), [BO-09](area-03.md#bo-09) |
| [agent-sandbox](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/agent-sandbox.json) | Agent safety | `agent-sandbox`, `host-capacity` | [BO-13](area-04.md#bo-13), [BO-28](area-05.md#bo-28) |
| [aiur-build-activity](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/aiur-build-activity.json) | Build Activity views | `build-activity-board` | [BO-58](area-10.md#bo-58) |
| [aiur-build-order](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/aiur-build-order.json) | Build Order renderer | `build-order-renderer` | [BO-40](area-03.md#bo-40) |
| [aiur-commands](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/aiur-commands.json) | Command response component | `request-widget` | [BO-15](area-02.md#bo-15) |
| [aiur-contracts](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/aiur-contracts.json) | Client contracts | `shared-contracts` | [BO-04](area-14.md#bo-04) |
| [aiur-conversation](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/aiur-conversation.json) | Conversation components | `conversation-widget` | [BO-60](area-10.md#bo-60) |
| [aiur-style](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/aiur-style.json) | Shared styles | `ui-kit` | [BO-47](area-10.md#bo-47) |
| [aiur-ticket-detail](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/aiur-ticket-detail.json) | Ticket detail component | `ticket-details` | [BO-59](area-10.md#bo-59) |
| [build-orders](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/build-orders.json) | Build Orders | `build-order`, `request-intake`, `ticket-consolidation` | [BO-40](area-03.md#bo-40), [BO-08](area-03.md#bo-08) |
| [build-queue](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/build-queue.json) | Build queue | `build-queue` | [BO-29](area-03.md#bo-29) |
| [commands](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/commands.json) | Commands | `request-service`, `waits-and-recovery` | [BO-15](area-02.md#bo-15), [BO-19](area-05.md#bo-19) |
| [config](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/config.json) | Configuration and workflows | `project-runtime`, `configuration` | [BO-37](area-09.md#bo-37), [BO-21](area-13.md#bo-21) |
| [control-cli](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/control-cli.json) | Command-line controls | `cli`, `gateway-control` | [BO-45](area-01.md#bo-45), [BO-38](area-09.md#bo-38) |
| [conversations](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/conversations.json) | Conversations | `conversations` | [BO-51](area-02.md#bo-51) |
| [dashboard-ui](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/dashboard-ui.json) | Dashboard | `dashboard` | [BO-48](area-01.md#bo-48) |
| [docs-site](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/docs-site.json) | Documentation | `documentation-site` | [BO-56](area-12.md#bo-56) |
| [event-bus](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/event-bus.json) | Message bus | `event-listeners`, `event-journal` | [BO-18](area-05.md#bo-18), [BO-16](area-09.md#bo-16) |
| [executor-attention](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/executor-attention.json) | Executor attention | `attention-inbox`, `request-intake`, `related-work-search`, `work-overlap-check`, `incident-alerts`, `executor-fallback` | [BO-36](area-02.md#bo-36), [BO-08](area-03.md#bo-08), [BO-35](area-09.md#bo-35), [BO-78](area-09.md#bo-78) |
| [experiment-stats](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/experiment-stats.json) | Experiment statistics | `experiment-statistics` | [BO-61](area-08.md#bo-61) |
| [experiments](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/experiments.json) | Experiments | `delivery-analytics`, `experiment-manager` | [BO-33](area-08.md#bo-33), [BO-05](area-08.md#bo-05) |
| [experiments-page](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/experiments-page.json) | Experiments dashboard page | `experiment-viewer` | [BO-05](area-08.md#bo-05) |
| [gateway-registry](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/gateway-registry.json) | Gateway registry | `gateway-permissions` | [BO-38](area-09.md#bo-38) |
| [gateway-state](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/gateway-state.json) | Gateway state | `repository-mirror`, `fleet-view` | [BO-17](area-06.md#bo-17), [BO-39](area-09.md#bo-39) |
| [gateway-trust](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/gateway-trust.json) | Gateway trust | `gateway-permissions`, `gateway-control` | [BO-38](area-09.md#bo-38) |
| [github](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/github.json) | GitHub integration | `request-intake`, `related-work-search`, `ci-diagnosis`, `main-branch-health`, `repository-mirror`, `github-tracker` | [BO-08](area-03.md#bo-08), [BO-34](area-06.md#bo-34), [BO-06](area-06.md#bo-06), [BO-17](area-06.md#bo-17), [BO-07](area-13.md#bo-07) |
| [github-access](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/github-access.json) | GitHub access | `github-access` | [BO-02](area-13.md#bo-02) |
| [github-listeners](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/github-listeners.json) | GitHub event ingestion | `event-listeners`, `repository-mirror` | [BO-18](area-05.md#bo-18), [BO-17](area-06.md#bo-17) |
| [harness-adapters](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/harness-adapters.json) | Coding agent integrations | `provider-adapters`, `provider-selection`, `provider-health` | [BO-01](area-04.md#bo-01), [BO-24](area-07.md#bo-24) |
| [identity](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/identity.json) | Identity and capabilities | `machine-directory` | [BO-38](area-09.md#bo-38) |
| [init](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/init.json) | Setup wizard | `project-setup` | [BO-54](area-13.md#bo-54) |
| [intent](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/intent.json) | Shared intent | `shared-priorities` | [BO-29](area-03.md#bo-29) |
| [kernel](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/kernel.json) | Kernel primitives | `project-runtime`, `system-utilities` | [BO-37](area-09.md#bo-37), Internal |
| [launcher](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/launcher.json) | CLI launcher | `session-launcher`, `machine-gateway` | [BO-65](area-04.md#bo-65), [BO-38](area-09.md#bo-38) |
| [linear](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/linear.json) | Linear integration | `linear-tracker` | [BO-07](area-13.md#bo-07) |
| [listener-modes](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/listener-modes.json) | Agent listener modes | `message-delivery` | [BO-50](area-02.md#bo-50) |
| [listener-spec](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/listener-spec.json) | Shared listener specification | `message-delivery` | [BO-50](area-02.md#bo-50) |
| [machine-gateway](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/machine-gateway.json) | Machine gateway | `machine-directory`, `machine-gateway`, `device-pairing` | [BO-38](area-09.md#bo-38), [BO-68](area-11.md#bo-68) |
| [mobile-app](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/mobile-app.json) | Mobile app | `phone-app` | [BO-70](area-11.md#bo-70) |
| [newsletter](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/newsletter.json) | Daily newsletter | `daily-digest` | [BO-33](area-08.md#bo-33) |
| [notification-policy](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/notification-policy.json) | Notification preferences | `notification-rules` | [BO-66](area-02.md#bo-66) |
| [optimizer](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/optimizer.json) | Workflow optimizer | `configuration-optimizer` | [BO-62](area-08.md#bo-62) |
| [orchestration](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/orchestration.json) | Run orchestration | `work-overlap-check`, `ticket-rules`, `work-claims`, `ticket-worker`, `provider-selection`, `waits-and-recovery`, `scheduler`, `host-capacity`, `provider-health`, `work-placement`, `ticket-reconciler`, `merge-queue`, `capacity-forecast`, `capacity-history` | [BO-08](area-03.md#bo-08), [BO-09](area-03.md#bo-09), [BO-03](area-03.md#bo-03), [BO-24](area-07.md#bo-24), [BO-19](area-05.md#bo-19), [BO-30](area-05.md#bo-30), [BO-28](area-05.md#bo-28), [BO-11](area-06.md#bo-11), [BO-23](area-07.md#bo-23), [BO-33](area-08.md#bo-33) |
| [pairing-discovery](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/pairing-discovery.json) | Pairing and discovery | `device-pairing` | [BO-68](area-11.md#bo-68) |
| [pr-lifecycle](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/pr-lifecycle.json) | PR health | `pr-evidence-check`, `ci-diagnosis`, `merge-queue`, `main-branch-health` | [BO-10](area-06.md#bo-10), [BO-34](area-06.md#bo-34), [BO-11](area-06.md#bo-11), [BO-06](area-06.md#bo-06) |
| [projections](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/projections.json) | Run snapshots | `run-snapshots` | [BO-32](area-09.md#bo-32) |
| [push-relay](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/push-relay.json) | Encrypted notifications | `push-relay` | [BO-69](area-11.md#bo-69) |
| [relay-service](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/relay-service.json) | Notification relay service | `push-relay` | [BO-69](area-11.md#bo-69) |
| [signal](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/signal.json) | Signals and telemetry | `incident-alerts` | [BO-35](area-09.md#bo-35) |
| [skills](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/skills.json) | Agent and Executor skills | `request-intake`, `agent-roles`, `workflow-packs`, `release-automation`, `skill-directory`, `agent-skills`, `research-spike`, `skill-sync` | [BO-08](area-03.md#bo-08), [BO-01](area-04.md#bo-01), [BO-19](area-05.md#bo-19), [BO-43](area-06.md#bo-43), [BO-42](area-12.md#bo-42), [BO-41](area-12.md#bo-41), [BO-55](area-12.md#bo-55) |
| [streamdeck-server](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/streamdeck-server.json) | Stream Deck connection | `stream-deck` | [BO-76](area-11.md#bo-76) |
| [streamdeck-sidecar](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/streamdeck-sidecar.json) | Stream Deck client | `stream-deck` | [BO-76](area-11.md#bo-76) |
| [telemetry](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/telemetry.json) | Run telemetry | `host-capacity`, `cost-attribution`, `capacity-history`, `delivery-analytics`, `run-efficiency`, `telemetry-import`, `run-and-host-telemetry` | [BO-28](area-05.md#bo-28), [BO-22](area-07.md#bo-22), [BO-33](area-08.md#bo-33), [BO-31](area-09.md#bo-31) |
| [ticket-context](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/ticket-context.json) | Ticket details | `ticket-details` | [BO-59](area-10.md#bo-59) |
| [tracker](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/tracker.json) | Issue tracking | `ticket-rules`, `tracker-interface` | [BO-09](area-03.md#bo-09), [BO-07](area-13.md#bo-07) |
| [tui](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/tui.json) | Terminal interface | `tui` | [BO-52](area-01.md#bo-52) |
| [voice-conversation](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/voice-conversation.json) | Conversational voice | `voice-conversation`, `voice-comparison` | [BO-75](area-11.md#bo-75), [BO-05](area-08.md#bo-05) |
| [voice-conversation-core](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/voice-conversation-core.json) | Voice conversation core | `voice-conversation` | [BO-75](area-11.md#bo-75) |
| [voice-elevenlabs](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/voice-elevenlabs.json) | ElevenLabs voice provider | `speech-synthesis`, `elevenlabs-adapter` | [BO-73](area-11.md#bo-73), [BO-74](area-11.md#bo-74) |
| [voice-stt](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/voice-stt.json) | Voice input and speech | `speech-transcription`, `speech-synthesis` | [BO-72](area-11.md#bo-72), [BO-73](area-11.md#bo-73) |
| [voice-transcribe-core](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/voice-transcribe-core.json) | Voice transcription core | `speech-transcription` | [BO-72](area-11.md#bo-72) |
| [watch-apps](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/watch-apps.json) | Watch apps | `watch-app` | [BO-71](area-11.md#bo-71) |
| [web-kit](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/web-kit.json) | Web helpers | `web-api-host` | [BO-46](area-01.md#bo-46) |
| [web-shell](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/web-shell.json) | HTTP and sockets | `web-api-host` | [BO-46](area-01.md#bo-46) |
| [workflow-engine](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/workflow-engine.json) | Workflow engine | `workflow-engine`, `workflow-packs`, `pr-evidence-check`, `review-policy` | [BO-19](area-05.md#bo-19), [BO-10](area-06.md#bo-10), [BO-14](area-06.md#bo-14) |
| [workspace](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/workspace.json) | Issue workspaces | `workspace-manager`, `workspace-prewarming` | [BO-26](area-04.md#bo-26), [BO-27](area-04.md#bo-27) |

## Internal support

### System Utilities · `system-utilities`

Share small file, process and data helpers across component implementations.

Use a narrow helper when several components need the same behavior and the platform leaves a gap. Each helper takes explicit inputs and returns a predictable result or error. Keep it private until an independent caller has a concrete reason to use it.

**Earlier evidence**  Internal implementation support. Keep private unless another consumer appears.

**Example**  Write a completed run record in one step so readers never see a partial file.

**Check**  Start with the same installed components and settings. Verify the effective configuration and absence of unrelated changes.

**Skill guidance**  Keep shared implementation helpers private to their callers.

C12 Config · Kernel · Registry [kernel](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/kernel.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/components/kernel.json) · [Aiur structure checks](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/skills.md#agent-workspace-skills)
