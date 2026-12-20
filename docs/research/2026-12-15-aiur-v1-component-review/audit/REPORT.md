# Component implementation matrix

Generated from the [audit records](README.md) at 2026-12-16. [Definitions and shared effort](../ROADMAP.md#estimates).
Use the component directory in a site build to filter or sort these fields.
Run `node website/docs-app/scripts/audit-report.mts --write` at the repository root to refresh this report.

| Measure | Count across 78 proposals |
| --- | --- |
| current | Built 14 · Partial 58 · Not built 6 · Unverified 0 |
| ready | Built 0 · Partial 41 · Not built 37 · Unverified 0 |
| effort | None 0 · S 16 · M 34 · L 26 · XL 2 |
| full | None 0 · S 1 · M 6 · L 44 · XL 27 |
| confidence | High 24 · Medium 48 · Low 6 |
| approach | Reuse unchanged 0 · Extract 20 · Wrap 8 · Refactor 14 · Rewrite 2 · Build from scratch 0 · Native 12 · Skill 7 · Consolidate 15 · Retire 0 |

Click a component for its proposal or a BO identifier for the original research brief. The final column lists integration prerequisites.

| BO | Component | Today | V1 | Approach | Remaining | Full | Confidence | Test inputs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| [BO-01](../studies/round-1-run.md#bo-01) | [Agent Runner](../area-04.md#bo-01) | Partial | Not built | Rewrite | L | XL | Medium | — |
| [BO-02](../studies/round-1-claim.md#bo-02) | [GitHub Access](../area-13.md#bo-02) | Built | Partial | Wrap | S | L | High | — |
| [BO-03](../studies/round-1-claim.md#bo-03) | [Work Claims](../area-03.md#bo-03) | Partial | Not built | Extract | L | XL | Medium | — |
| [BO-04](../studies/round-1-surface.md#bo-04) | [Shared Contracts](../area-14.md#bo-04) | Partial | Partial | Refactor | M | L | High | — |
| [BO-05](../studies/round-1-learn.md#bo-05) | [Experiments](../area-08.md#bo-05) | Partial | Not built | Consolidate | L | XL | Medium | — |
| [BO-06](../studies/round-2-work.md#bo-06) | [Main Branch Health](../area-06.md#bo-06) | Partial | Not built | Native | S | M | High | BO-02 |
| [BO-07](../studies/round-1-claim.md#bo-07) | [Issue Tracker](../area-13.md#bo-07) | Partial | Partial | Extract | L | L | Medium | BO-02 |
| [BO-08](../studies/round-1-claim.md#bo-08) | [Request Intake](../area-03.md#bo-08) | Partial | Partial | Skill | M | L | Medium | BO-07, BO-03 |
| [BO-09](../studies/round-2-work.md#bo-09) | [Ticket Handling](../area-03.md#bo-09) | Partial | Partial | Rewrite | L | XL | Medium | BO-01, BO-03, BO-07 |
| [BO-10](../studies/round-2-work.md#bo-10) | [PR Evidence Check](../area-06.md#bo-10) | Partial | Partial | Consolidate | M | L | High | BO-02 |
| [BO-11](../studies/round-2-work.md#bo-11) | [Merge Queue](../area-06.md#bo-11) | Built | Partial | Native | M | XL | Medium | BO-06, BO-10, BO-14 |
| [BO-12](../studies/round-1-learn.md#bo-12) | [Code Health](../area-14.md#bo-12) | Partial | Partial | Consolidate | M | L | High | — |
| [BO-13](../studies/round-1-run.md#bo-13) | [Agent Sandbox](../area-04.md#bo-13) | Partial | Not built | Native | L | XL | Low | — |
| [BO-14](../studies/round-2-work.md#bo-14) | [Review Policy](../area-06.md#bo-14) | Partial | Partial | Extract | S | M | High | — |
| [BO-15](../studies/round-3-embed.md#bo-15) | [Request](../area-02.md#bo-15) | Partial | Partial | Extract | L | XL | Medium | BO-04 |
| [BO-16](../studies/round-2-deliver.md#bo-16) | [Message Bus](../area-09.md#bo-16) | Built | Partial | Extract | M | L | Medium | BO-04 |
| [BO-17](../studies/round-2-deliver.md#bo-17) | [Repository Events](../area-06.md#bo-17) | Partial | Not built | Consolidate | L | L | Medium | BO-02, BO-16 |
| [BO-18](../studies/round-2-deliver.md#bo-18) | [Triggers](../area-05.md#bo-18) | Partial | Partial | Native | M | L | High | — |
| [BO-19](../studies/round-2-work.md#bo-19) | [Workflow Engine](../area-05.md#bo-19) | Partial | Partial | Extract | L | XL | Medium | BO-01, BO-04 |
| [BO-20](../studies/round-1-run.md#bo-20) | [Capability Routing](../area-04.md#bo-20) | Partial | Not built | Native | M | L | Medium | — |
| [BO-21](../studies/round-1-surface.md#bo-21) | [Configuration](../area-13.md#bo-21) | Partial | Partial | Refactor | L | XL | Medium | BO-04 |
| [BO-22](../studies/round-2-fleet.md#bo-22) | [Usage Ledger](../area-07.md#bo-22) | Built | Not built | Extract | L | XL | Medium | BO-04 |
| [BO-23](../studies/round-2-fleet.md#bo-23) | [Quota Monitor](../area-07.md#bo-23) | Partial | Not built | Extract | M | L | Medium | — |
| [BO-24](../studies/round-2-fleet.md#bo-24) | [Provider Selection](../area-07.md#bo-24) | Partial | Not built | Refactor | M | L | Medium | BO-23, BO-25 |
| [BO-25](../studies/round-2-fleet.md#bo-25) | [Spend Limits](../area-07.md#bo-25) | Partial | Not built | Refactor | XL | XL | Low | BO-22 |
| [BO-26](../studies/round-1-run.md#bo-26) | [Workspace Manager](../area-04.md#bo-26) | Partial | Not built | Native | M | L | High | — |
| [BO-27](../studies/round-1-run.md#bo-27) | [Workspace Prewarming](../area-04.md#bo-27) | Built | Not built | Consolidate | M | L | Medium | BO-26 |
| [BO-28](../studies/round-2-fleet.md#bo-28) | [Host Capacity](../area-05.md#bo-28) | Partial | Not built | Extract | L | L | Medium | — |
| [BO-29](../studies/round-2-fleet.md#bo-29) | [Build Queue](../area-03.md#bo-29) | Partial | Not built | Consolidate | L | XL | Medium | BO-04 |
| [BO-30](../studies/round-2-fleet.md#bo-30) | [Scheduler](../area-05.md#bo-30) | Partial | Partial | Extract | L | XL | Medium | BO-28, BO-29, BO-03 |
| [BO-31](../studies/round-1-learn.md#bo-31) | [Run Telemetry](../area-09.md#bo-31) | Built | Partial | Refactor | L | XL | Medium | BO-01 |
| [BO-32](../studies/round-1-learn.md#bo-32) | [Run Snapshots](../area-09.md#bo-32) | Partial | Not built | Consolidate | M | L | Medium | BO-31 |
| [BO-33](../studies/round-1-learn.md#bo-33) | [Analytics](../area-08.md#bo-33) | Partial | Partial | Consolidate | L | XL | Medium | BO-31, BO-07 |
| [BO-34](../studies/round-2-work.md#bo-34) | [CI Diagnosis](../area-06.md#bo-34) | Partial | Partial | Skill | S | L | High | BO-02 |
| [BO-35](../studies/round-2-deliver.md#bo-35) | [Incident Alerts](../area-09.md#bo-35) | Partial | Partial | Extract | M | L | Medium | BO-16 |
| [BO-36](../studies/round-2-deliver.md#bo-36) | [Attention Inbox](../area-02.md#bo-36) | Partial | Not built | Consolidate | M | L | Medium | BO-15, BO-35 |
| [BO-37](../studies/round-2-fleet.md#bo-37) | [Project Runtime](../area-09.md#bo-37) | Built | Not built | Refactor | L | XL | Medium | BO-01, BO-13, BO-26, BO-28 |
| [BO-38](../studies/round-2-fleet.md#bo-38) | [Machine Gateway](../area-09.md#bo-38) | Partial | Not built | Extract | XL | XL | Low | BO-37 |
| [BO-39](../studies/round-3-embed.md#bo-39) | [Fleet View](../area-09.md#bo-39) | Partial | Partial | Extract | M | L | High | BO-38, BO-32 |
| [BO-40](../studies/round-2-skill.md#bo-40) | [Build Order](../area-03.md#bo-40) | Partial | Partial | Extract | M | L | High | BO-04 |
| [BO-41](../studies/round-2-skill.md#bo-41) | [Skill Manager](../area-12.md#bo-41) | Partial | Partial | Native | M | L | High | BO-04 |
| [BO-42](../studies/round-2-skill.md#bo-42) | [Skill Directory](../area-12.md#bo-42) | Partial | Partial | Consolidate | S | M | High | BO-04 |
| [BO-43](../studies/round-1-surface.md#bo-43) | [Release Automation](../area-06.md#bo-43) | Partial | Partial | Refactor | L | XL | Medium | BO-04 |
| [BO-44](../studies/round-1-surface.md#bo-44) | [Aiur SDK](../area-01.md#bo-44) | Partial | Partial | Consolidate | M | L | Medium | BO-04 |
| [BO-45](../studies/round-1-surface.md#bo-45) | [CLI](../area-01.md#bo-45) | Partial | Not built | Refactor | M | L | High | BO-04 |
| [BO-46](../studies/round-1-surface.md#bo-46) | [Web API Host](../area-01.md#bo-46) | Partial | Not built | Extract | L | L | Medium | BO-04 |
| [BO-47](../studies/round-3-embed.md#bo-47) | [UI Kit](../area-10.md#bo-47) | Built | Partial | Refactor | S | L | High | BO-04 |
| [BO-48](../studies/round-3-embed.md#bo-48) | [Dashboard](../area-01.md#bo-48) | Partial | Not built | Refactor | L | XL | Medium | BO-47 |
| [BO-49](../studies/round-2-deliver.md#bo-49) | [Shared Chat](../area-02.md#bo-49) | Partial | Partial | Wrap | M | XL | Medium | — |
| [BO-50](../studies/round-2-deliver.md#bo-50) | [Message Delivery](../area-02.md#bo-50) | Partial | Not built | Extract | L | XL | Medium | BO-01, BO-49, BO-20 |
| [BO-51](../studies/round-2-deliver.md#bo-51) | [Agent Transcripts](../area-02.md#bo-51) | Partial | Not built | Extract | M | L | Medium | BO-31 |
| [BO-52](../studies/round-1-surface.md#bo-52) | [TUI](../area-01.md#bo-52) | Partial | Not built | Native | S | L | Medium | BO-04 |
| [BO-53](../studies/round-1-surface.md#bo-53) | [MCP Server](../area-01.md#bo-53) | Partial | Not built | Wrap | M | L | Medium | BO-04 |
| [BO-54](../studies/round-2-skill.md#bo-54) | [Project Setup](../area-13.md#bo-54) | Partial | Partial | Refactor | M | L | Medium | BO-21, BO-41 |
| [BO-55](../studies/round-2-skill.md#bo-55) | [Research Spike](../area-12.md#bo-55) | Partial | Partial | Skill | S | S | High | — |
| [BO-56](../studies/round-2-skill.md#bo-56) | [Documentation Site](../area-12.md#bo-56) | Partial | Partial | Refactor | L | L | High | BO-42, BO-47 |
| [BO-57](../studies/round-2-fleet.md#bo-57) | [Release Manager](../area-06.md#bo-57) | Partial | Not built | Native | M | XL | Medium | BO-38, BO-43 |
| [BO-58](../studies/round-3-embed.md#bo-58) | [Build Activity Board](../area-10.md#bo-58) | Built | Partial | Extract | M | L | High | BO-40, BO-32 |
| [BO-59](../studies/round-3-embed.md#bo-59) | [Ticket Details](../area-10.md#bo-59) | Partial | Partial | Refactor | S | M | High | BO-07 |
| [BO-60](../studies/round-3-embed.md#bo-60) | [Conversation Widget](../area-10.md#bo-60) | Built | Partial | Wrap | S | L | High | BO-15 |
| [BO-61](../studies/round-1-learn.md#bo-61) | [Experiment Statistics](../area-08.md#bo-61) | Built | Partial | Wrap | S | L | High | — |
| [BO-62](../studies/round-1-learn.md#bo-62) | [Configuration Optimizer](../area-08.md#bo-62) | Partial | Partial | Skill | S | L | Medium | BO-05, BO-61, BO-21 |
| [BO-63](../studies/round-2-skill.md#bo-63) | [Artifact Bridge](../area-12.md#bo-63) | Not built | Not built | Skill | S | M | Medium | BO-20 |
| [BO-64](../studies/round-2-fleet.md#bo-64) | [Host Actions](../area-04.md#bo-64) | Not built | Not built | Consolidate | M | L | Low | BO-38 |
| [BO-65](../studies/round-1-run.md#bo-65) | [Session Launcher](../area-04.md#bo-65) | Partial | Not built | Native | S | M | High | — |
| [BO-66](../studies/round-2-deliver.md#bo-66) | [Notification Rules](../area-02.md#bo-66) | Not built | Not built | Native | M | L | Medium | BO-16 |
| [BO-67](../studies/round-1-surface.md#bo-67) | [MCP Builder](../area-12.md#bo-67) | Not built | Not built | Skill | S | L | High | — |
| [BO-68](../studies/round-3-edge.md#bo-68) | [Device Pairing](../area-11.md#bo-68) | Partial | Not built | Extract | L | L | Medium | BO-38 |
| [BO-69](../studies/round-3-edge.md#bo-69) | [Push Relay](../area-11.md#bo-69) | Partial | Partial | Wrap | M | L | Medium | BO-68, BO-66 |
| [BO-70](../studies/round-3-edge.md#bo-70) | [Phone App](../area-11.md#bo-70) | Not built | Not built | Consolidate | M | XL | Low | BO-68 |
| [BO-71](../studies/round-3-edge.md#bo-71) | [Watch App](../area-11.md#bo-71) | Not built | Not built | Native | S | L | Low | BO-70 |
| [BO-72](../studies/round-3-edge.md#bo-72) | [Speech Transcription](../area-11.md#bo-72) | Built | Partial | Wrap | M | L | High | — |
| [BO-73](../studies/round-3-edge.md#bo-73) | [Speech Synthesis](../area-11.md#bo-73) | Partial | Partial | Consolidate | M | L | Medium | — |
| [BO-74](../studies/round-3-edge.md#bo-74) | [ElevenLabs Adapter](../area-11.md#bo-74) | Built | Partial | Extract | M | L | Medium | BO-72, BO-73 |
| [BO-75](../studies/round-3-edge.md#bo-75) | [Voice Conversation](../area-11.md#bo-75) | Built | Partial | Wrap | L | XL | Medium | BO-72, BO-73 |
| [BO-76](../studies/round-3-edge.md#bo-76) | [Stream Deck](../area-11.md#bo-76) | Partial | Not built | Refactor | L | XL | Medium | BO-04 |
| [BO-77](../studies/round-1-learn.md#bo-77) | [Component Tests](../area-14.md#bo-77) | Partial | Partial | Consolidate | L | XL | Medium | BO-50, BO-12, BO-08, BO-19, BO-78, BO-17, BO-18, BO-30, BO-24, BO-39, BO-27, BO-53, BO-33, BO-11, BO-34, BO-36, BO-44, BO-45, BO-48, BO-46, BO-52, BO-58, BO-59, BO-60, BO-54, BO-56, BO-57, BO-51, BO-55, BO-62, BO-63, BO-64, BO-65, BO-67, BO-69, BO-71, BO-74, BO-75, BO-76 |
| [BO-78](../studies/round-2-work.md#bo-78) | [Executor](../area-09.md#bo-78) | Partial | Not built | Skill | M | XL | Medium | BO-03, BO-09, BO-15 |
