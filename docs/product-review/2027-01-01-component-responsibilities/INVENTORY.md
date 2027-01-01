# Component inventory

Commit `72712664023a320eaef96ea7c4b850b75aa37c3b`. 48 product groups, 76 active tools, 78 tracked component directories. The catalog also lists Aiur and Updates without dedicated source directories.

The table counts files in selected source extensions by directory. Examples are counted separately. The scan looks for repeated text, not semantic equivalence. Production candidates include helper files and may include inline tests. Skill-only groups can have zero source files.

| Group | Component directories | Source files | Examples |
| --- | --- | ---: | ---: |
| Intake | group-intake | 5 | 5 |
| Research | research-spike | 0 | 0 |
| Tickets | group-tickets, work-claims, group-tracker | 20 | 9 |
| Priorities | group-build-order, group-queue | 14 | 0 |
| Workflows | group-workflow, group-triggers | 9 | 0 |
| Scheduler | group-scheduler | 4 | 6 |
| Aiur | — | 0 | 0 |
| Runner | group-runner, capability-routing | 16 | 8 |
| Sandbox | agent-sandbox | 3 | 0 |
| Workspaces | workspace-manager, workspace-prewarming | 8 | 2 |
| Gateway | group-gateway, host-capacity, project-runtime, host-actions | 14 | 0 |
| Fleet | fleet-view | 6 | 0 |
| History | group-telemetry, run-snapshots, conversations | 9 | 1 |
| Events | event-journal | 10 | 0 |
| Executor | executor-fallback | 0 | 0 |
| Review | pr-evidence-check, review-policy, main-branch-health | 8 | 2 |
| CI | ci-diagnosis | 0 | 0 |
| Tests | group-testing, group-code-health | 4 | 1 |
| Verify | verify | 7 | 0 |
| Merge | merge-queue | 4 | 0 |
| Release | release-manager, release-automation | 3 | 0 |
| Contracts | shared-contracts | 2 | 0 |
| Models | group-providers | 4 | 0 |
| Usage | group-usage, group-quota | 6 | 0 |
| Budget | spend-limits | 3 | 0 |
| Donate | donate | 10 | 0 |
| Analytics | group-delivery | 8 | 1 |
| Experiments | group-experiments, experiment-statistics | 4 | 1 |
| Optimize | configuration-optimizer | 0 | 0 |
| Chat | group-chat, conversation-widget | 2 | 1 |
| Request | request, attention-inbox | 11 | 0 |
| Voice | voice-conversation, speech-transcription, speech-synthesis, elevenlabs-adapter | 9 | 0 |
| Listeners | message-delivery | 6 | 0 |
| Alerts | incident-alerts, notification-rules, push-relay | 10 | 1 |
| Devices | device-pairing, stream-deck | 5 | 0 |
| CLI | cli | 4 | 0 |
| Terminal | tui, session-launcher | 0 | 0 |
| SDK | aiur-sdk | 3 | 0 |
| MCP | mcp-server, mcp-builder | 4 | 0 |
| API | web-api-host | 3 | 0 |
| Dashboard | dashboard, build-activity-board, ticket-details | 46 | 43 |
| UI | ui-kit | 2 | 0 |
| Skills | group-discovery, group-skills | 4 | 0 |
| Docs | documentation-site | 3 | 0 |
| Artifacts | artifact-bridge | 0 | 0 |
| Setup | configuration, project-setup | 6 | 1 |
| GitHub | github-access, repository-mirror | 6 | 1 |
| Updates | — | 0 | 0 |

## Textual matches for inspection

305 files scanned. 0 candidate blocks spanning directories. Each window has at least 300 characters and ten successive retained lines. See [inventory.mjs](inventory.mjs) for filters. Overlapping hits in the same files are combined.
