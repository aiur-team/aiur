# Aiur V1 implementation research

**Start with one ticket.** Pick the caller, prove the direct alternative, then stop at the first passing version. Scope, examples and evidence are in the packet. No runtime changes, paid trials, blanket rewrite or queue activation are authorized by this plan.

[Build sequence](decisions.md) · [Requirements](requirements.md) · [Review rule](LEAN.md) · [Ticket states](STATE.md) · [Storage](STORAGE.md) · [Overlap](OVERLAP.md) · [Licenses](LICENSES.md) · [Validation](validation.md) · [Offline review](review.html)

## Directory

285 bounded outcomes · 0 issue mappings · 78 proposals · 113 capabilities · 95 prior-art references. **Classification describes the preferred first path.** Reuse and mixed designs may retain existing Rust. A native tool or skill can finish with documented proof alone.

Mixed × 6 · Reuse × 17 · TypeScript × 40 · Native × 9 · Skill × 6

Determinism runs from 1 (skill only) through 2 (skill-led), 3 (shared), 4 (code-led) to 5 (code). A code-owned invariant can be enforced by a native operation. The number does not prescribe a package, complexity or amount of code.

| Component and evidence | Level and approach | Existing / standalone | Tickets |
| --- | --- | --- | --- |
| [BO-01 · Agent Runner](components/BO-01.md) | 5 · Mixed | Partial / Not built | [V1-01-A](tickets/V1-01-A.md) [V1-01-B](tickets/V1-01-B.md) [V1-01-C](tickets/V1-01-C.md) [V1-01-D](tickets/V1-01-D.md) |
| [BO-02 · GitHub Access](components/BO-02.md) | 5 · Reuse | Built / Partial | [V1-02-A](tickets/V1-02-A.md) [V1-02-B](tickets/V1-02-B.md) [V1-02-C](tickets/V1-02-C.md) [V1-02-D](tickets/V1-02-D.md) |
| [BO-03 · Work Claims](components/BO-03.md) | 5 · TypeScript | Partial / Not built | [V1-03-A](tickets/V1-03-A.md) [V1-03-B](tickets/V1-03-B.md) [V1-03-C](tickets/V1-03-C.md) [V1-03-D](tickets/V1-03-D.md) |
| [BO-04 · Shared Contracts](components/BO-04.md) | 5 · Reuse | Partial / Partial | [V1-04-A](tickets/V1-04-A.md) [V1-04-B](tickets/V1-04-B.md) [V1-04-C](tickets/V1-04-C.md) [V1-04-D](tickets/V1-04-D.md) |
| [BO-05 · Experiments](components/BO-05.md) | 3 · TypeScript | Partial / Not built | [V1-05-A](tickets/V1-05-A.md) [V1-05-B](tickets/V1-05-B.md) [V1-05-C](tickets/V1-05-C.md) [V1-05-D](tickets/V1-05-D.md) |
| [BO-06 · Main Branch Health](components/BO-06.md) | 4 · Native | Partial / Not built | [V1-06-A](tickets/V1-06-A.md) [V1-06-B](tickets/V1-06-B.md) [V1-06-C](tickets/V1-06-C.md) |
| [BO-07 · Issue Tracker](components/BO-07.md) | 5 · TypeScript | Partial / Partial | [V1-07-A](tickets/V1-07-A.md) [V1-07-B](tickets/V1-07-B.md) [V1-07-C](tickets/V1-07-C.md) [V1-07-D](tickets/V1-07-D.md) |
| [BO-08 · Request Intake](components/BO-08.md) | 2 · Mixed | Partial / Partial | [V1-08-A](tickets/V1-08-A.md) [V1-08-B](tickets/V1-08-B.md) [V1-08-C](tickets/V1-08-C.md) [V1-08-D](tickets/V1-08-D.md) |
| [BO-09 · Ticket Handling](components/BO-09.md) | 5 · TypeScript | Partial / Partial | [V1-09-A](tickets/V1-09-A.md) [V1-09-B](tickets/V1-09-B.md) [V1-09-C](tickets/V1-09-C.md) [V1-09-D](tickets/V1-09-D.md) |
| [BO-10 · PR Evidence Check](components/BO-10.md) | 4 · TypeScript | Partial / Partial | [V1-10-A](tickets/V1-10-A.md) [V1-10-B](tickets/V1-10-B.md) [V1-10-C](tickets/V1-10-C.md) [V1-10-D](tickets/V1-10-D.md) |
| [BO-11 · Merge Queue](components/BO-11.md) | 5 · Native | Built / Partial | [V1-11-A](tickets/V1-11-A.md) [V1-11-B](tickets/V1-11-B.md) [V1-11-C](tickets/V1-11-C.md) [V1-11-D](tickets/V1-11-D.md) |
| [BO-12 · Code Health](components/BO-12.md) | 4 · Reuse | Partial / Partial | [V1-12-A](tickets/V1-12-A.md) [V1-12-B](tickets/V1-12-B.md) [V1-12-C](tickets/V1-12-C.md) [V1-12-D](tickets/V1-12-D.md) |
| [BO-13 · Agent Sandbox](components/BO-13.md) | 5 · Native | Partial / Not built | [V1-13-A](tickets/V1-13-A.md) [V1-13-B](tickets/V1-13-B.md) [V1-13-C](tickets/V1-13-C.md) [V1-13-D](tickets/V1-13-D.md) |
| [BO-14 · Review Policy](components/BO-14.md) | 4 · Reuse | Partial / Partial | [V1-14-A](tickets/V1-14-A.md) [V1-14-B](tickets/V1-14-B.md) [V1-14-C](tickets/V1-14-C.md) |
| [BO-15 · Request](components/BO-15.md) | 4 · TypeScript | Partial / Partial | [V1-15-A](tickets/V1-15-A.md) [V1-15-B](tickets/V1-15-B.md) [V1-15-C](tickets/V1-15-C.md) [V1-15-D](tickets/V1-15-D.md) |
| [BO-16 · Message Bus](components/BO-16.md) | 5 · TypeScript | Built / Partial | [V1-16-A](tickets/V1-16-A.md) [V1-16-B](tickets/V1-16-B.md) [V1-16-C](tickets/V1-16-C.md) [V1-16-D](tickets/V1-16-D.md) |
| [BO-17 · Repository Events](components/BO-17.md) | 5 · TypeScript | Partial / Not built | [V1-17-A](tickets/V1-17-A.md) [V1-17-B](tickets/V1-17-B.md) [V1-17-C](tickets/V1-17-C.md) |
| [BO-18 · Triggers](components/BO-18.md) | 5 · Reuse | Partial / Partial | [V1-18-A](tickets/V1-18-A.md) [V1-18-B](tickets/V1-18-B.md) [V1-18-C](tickets/V1-18-C.md) |
| [BO-19 · Workflow Engine](components/BO-19.md) | 4 · Reuse | Partial / Partial | [V1-19-A](tickets/V1-19-A.md) [V1-19-B](tickets/V1-19-B.md) [V1-19-C](tickets/V1-19-C.md) [V1-19-D](tickets/V1-19-D.md) |
| [BO-20 · Capability Routing](components/BO-20.md) | 2 · Native | Partial / Not built | [V1-20-A](tickets/V1-20-A.md) [V1-20-B](tickets/V1-20-B.md) [V1-20-C](tickets/V1-20-C.md) |
| [BO-21 · Configuration](components/BO-21.md) | 5 · TypeScript | Partial / Partial | [V1-21-A](tickets/V1-21-A.md) [V1-21-B](tickets/V1-21-B.md) [V1-21-C](tickets/V1-21-C.md) |
| [BO-22 · Usage Ledger](components/BO-22.md) | 5 · TypeScript | Built / Not built | [V1-22-A](tickets/V1-22-A.md) [V1-22-B](tickets/V1-22-B.md) [V1-22-C](tickets/V1-22-C.md) [V1-22-D](tickets/V1-22-D.md) |
| [BO-23 · Quota Monitor](components/BO-23.md) | 5 · TypeScript | Partial / Not built | [V1-23-A](tickets/V1-23-A.md) [V1-23-B](tickets/V1-23-B.md) [V1-23-C](tickets/V1-23-C.md) [V1-23-D](tickets/V1-23-D.md) |
| [BO-24 · Provider Selection](components/BO-24.md) | 4 · TypeScript | Partial / Not built | [V1-24-A](tickets/V1-24-A.md) [V1-24-B](tickets/V1-24-B.md) [V1-24-C](tickets/V1-24-C.md) [V1-24-D](tickets/V1-24-D.md) |
| [BO-25 · Spend Limits](components/BO-25.md) | 5 · TypeScript | Partial / Not built | [V1-25-A](tickets/V1-25-A.md) [V1-25-B](tickets/V1-25-B.md) [V1-25-C](tickets/V1-25-C.md) [V1-25-D](tickets/V1-25-D.md) |
| [BO-26 · Workspace Manager](components/BO-26.md) | 4 · TypeScript | Partial / Not built | [V1-26-A](tickets/V1-26-A.md) [V1-26-B](tickets/V1-26-B.md) [V1-26-C](tickets/V1-26-C.md) [V1-26-D](tickets/V1-26-D.md) |
| [BO-27 · Workspace Prewarming](components/BO-27.md) | 5 · TypeScript | Built / Not built | [V1-27-A](tickets/V1-27-A.md) [V1-27-B](tickets/V1-27-B.md) [V1-27-C](tickets/V1-27-C.md) [V1-27-D](tickets/V1-27-D.md) |
| [BO-28 · Host Capacity](components/BO-28.md) | 5 · TypeScript | Partial / Not built | [V1-28-A](tickets/V1-28-A.md) [V1-28-B](tickets/V1-28-B.md) [V1-28-C](tickets/V1-28-C.md) [V1-28-D](tickets/V1-28-D.md) |
| [BO-29 · Build Queue](components/BO-29.md) | 4 · TypeScript | Partial / Not built | [V1-29-A](tickets/V1-29-A.md) [V1-29-B](tickets/V1-29-B.md) [V1-29-C](tickets/V1-29-C.md) [V1-29-D](tickets/V1-29-D.md) |
| [BO-30 · Scheduler](components/BO-30.md) | 5 · TypeScript | Partial / Partial | [V1-30-A](tickets/V1-30-A.md) [V1-30-B](tickets/V1-30-B.md) [V1-30-C](tickets/V1-30-C.md) [V1-30-D](tickets/V1-30-D.md) |
| [BO-31 · Run Telemetry](components/BO-31.md) | 5 · TypeScript | Built / Partial | [V1-31-A](tickets/V1-31-A.md) [V1-31-B](tickets/V1-31-B.md) [V1-31-C](tickets/V1-31-C.md) [V1-31-D](tickets/V1-31-D.md) |
| [BO-32 · Run Snapshots](components/BO-32.md) | 5 · TypeScript | Partial / Not built | [V1-32-A](tickets/V1-32-A.md) [V1-32-B](tickets/V1-32-B.md) [V1-32-C](tickets/V1-32-C.md) [V1-32-D](tickets/V1-32-D.md) |
| [BO-33 · Analytics](components/BO-33.md) | 3 · TypeScript | Partial / Partial | [V1-33-A](tickets/V1-33-A.md) [V1-33-B](tickets/V1-33-B.md) [V1-33-C](tickets/V1-33-C.md) [V1-33-D](tickets/V1-33-D.md) |
| [BO-34 · CI Diagnosis](components/BO-34.md) | 2 · Skill | Partial / Partial | [V1-34-A](tickets/V1-34-A.md) [V1-34-B](tickets/V1-34-B.md) [V1-34-C](tickets/V1-34-C.md) |
| [BO-35 · Incident Alerts](components/BO-35.md) | 4 · TypeScript | Partial / Partial | [V1-35-A](tickets/V1-35-A.md) [V1-35-B](tickets/V1-35-B.md) [V1-35-C](tickets/V1-35-C.md) [V1-35-D](tickets/V1-35-D.md) |
| [BO-36 · Attention Inbox](components/BO-36.md) | 4 · TypeScript | Partial / Not built | [V1-36-A](tickets/V1-36-A.md) [V1-36-B](tickets/V1-36-B.md) [V1-36-C](tickets/V1-36-C.md) [V1-36-D](tickets/V1-36-D.md) |
| [BO-37 · Project Runtime](components/BO-37.md) | 5 · TypeScript | Built / Not built | [V1-37-A](tickets/V1-37-A.md) [V1-37-B](tickets/V1-37-B.md) [V1-37-C](tickets/V1-37-C.md) [V1-37-D](tickets/V1-37-D.md) |
| [BO-38 · Machine Gateway](components/BO-38.md) | 5 · TypeScript | Partial / Not built | [V1-38-A](tickets/V1-38-A.md) [V1-38-B](tickets/V1-38-B.md) [V1-38-C](tickets/V1-38-C.md) [V1-38-D](tickets/V1-38-D.md) |
| [BO-39 · Fleet View](components/BO-39.md) | 5 · Reuse | Partial / Partial | [V1-39-A](tickets/V1-39-A.md) [V1-39-B](tickets/V1-39-B.md) [V1-39-C](tickets/V1-39-C.md) [V1-39-D](tickets/V1-39-D.md) |
| [BO-40 · Build Order](components/BO-40.md) | 3 · Mixed | Partial / Partial | [V1-40-A](tickets/V1-40-A.md) [V1-40-B](tickets/V1-40-B.md) [V1-40-C](tickets/V1-40-C.md) [V1-40-D](tickets/V1-40-D.md) |
| [BO-41 · Skill Manager](components/BO-41.md) | 4 · Mixed | Partial / Partial | [V1-41-A](tickets/V1-41-A.md) [V1-41-B](tickets/V1-41-B.md) [V1-41-C](tickets/V1-41-C.md) [V1-41-D](tickets/V1-41-D.md) |
| [BO-42 · Skill Directory](components/BO-42.md) | 2 · Mixed | Partial / Partial | [V1-42-A](tickets/V1-42-A.md) [V1-42-B](tickets/V1-42-B.md) [V1-42-C](tickets/V1-42-C.md) [V1-42-D](tickets/V1-42-D.md) |
| [BO-43 · Release Automation](components/BO-43.md) | 4 · TypeScript | Partial / Partial | [V1-43-A](tickets/V1-43-A.md) [V1-43-B](tickets/V1-43-B.md) [V1-43-C](tickets/V1-43-C.md) [V1-43-D](tickets/V1-43-D.md) |
| [BO-44 · Aiur SDK](components/BO-44.md) | 5 · TypeScript | Partial / Partial | [V1-44-A](tickets/V1-44-A.md) [V1-44-B](tickets/V1-44-B.md) [V1-44-C](tickets/V1-44-C.md) [V1-44-D](tickets/V1-44-D.md) |
| [BO-45 · CLI](components/BO-45.md) | 5 · TypeScript | Partial / Not built | [V1-45-A](tickets/V1-45-A.md) [V1-45-B](tickets/V1-45-B.md) [V1-45-C](tickets/V1-45-C.md) [V1-45-D](tickets/V1-45-D.md) |
| [BO-46 · Web API Host](components/BO-46.md) | 5 · TypeScript | Partial / Not built | [V1-46-A](tickets/V1-46-A.md) [V1-46-B](tickets/V1-46-B.md) [V1-46-C](tickets/V1-46-C.md) [V1-46-D](tickets/V1-46-D.md) |
| [BO-47 · UI Kit](components/BO-47.md) | 5 · Reuse | Built / Partial | [V1-47-A](tickets/V1-47-A.md) [V1-47-B](tickets/V1-47-B.md) [V1-47-C](tickets/V1-47-C.md) [V1-47-D](tickets/V1-47-D.md) |
| [BO-48 · Dashboard](components/BO-48.md) | 5 · Reuse | Partial / Not built | [V1-48-A](tickets/V1-48-A.md) [V1-48-B](tickets/V1-48-B.md) [V1-48-C](tickets/V1-48-C.md) [V1-48-D](tickets/V1-48-D.md) |
| [BO-49 · Shared Chat](components/BO-49.md) | 4 · Reuse | Partial / Partial | [V1-49-A](tickets/V1-49-A.md) [V1-49-B](tickets/V1-49-B.md) [V1-49-C](tickets/V1-49-C.md) [V1-49-D](tickets/V1-49-D.md) |
| [BO-50 · Message Delivery](components/BO-50.md) | 5 · TypeScript | Partial / Not built | [V1-50-A](tickets/V1-50-A.md) [V1-50-B](tickets/V1-50-B.md) [V1-50-C](tickets/V1-50-C.md) [V1-50-D](tickets/V1-50-D.md) |
| [BO-51 · Agent Transcripts](components/BO-51.md) | 4 · TypeScript | Partial / Not built | [V1-51-A](tickets/V1-51-A.md) [V1-51-B](tickets/V1-51-B.md) [V1-51-C](tickets/V1-51-C.md) [V1-51-D](tickets/V1-51-D.md) |
| [BO-52 · TUI](components/BO-52.md) | 1 · Native | Partial / Not built | [V1-52-A](tickets/V1-52-A.md) [V1-52-B](tickets/V1-52-B.md) [V1-52-C](tickets/V1-52-C.md) |
| [BO-53 · MCP Server](components/BO-53.md) | 5 · TypeScript | Partial / Not built | [V1-53-A](tickets/V1-53-A.md) [V1-53-B](tickets/V1-53-B.md) [V1-53-C](tickets/V1-53-C.md) [V1-53-D](tickets/V1-53-D.md) |
| [BO-54 · Project Setup](components/BO-54.md) | 3 · Mixed | Partial / Partial | [V1-54-A](tickets/V1-54-A.md) [V1-54-B](tickets/V1-54-B.md) [V1-54-C](tickets/V1-54-C.md) |
| [BO-55 · Research Spike](components/BO-55.md) | 1 · Skill | Partial / Partial | [V1-55-A](tickets/V1-55-A.md) [V1-55-B](tickets/V1-55-B.md) [V1-55-C](tickets/V1-55-C.md) |
| [BO-56 · Documentation Site](components/BO-56.md) | 4 · Reuse | Partial / Partial | [V1-56-A](tickets/V1-56-A.md) [V1-56-B](tickets/V1-56-B.md) [V1-56-C](tickets/V1-56-C.md) [V1-56-D](tickets/V1-56-D.md) |
| [BO-57 · Release Manager](components/BO-57.md) | 4 · Native | Partial / Not built | [V1-57-A](tickets/V1-57-A.md) [V1-57-B](tickets/V1-57-B.md) [V1-57-C](tickets/V1-57-C.md) |
| [BO-58 · Build Activity Board](components/BO-58.md) | 5 · Reuse | Built / Partial | [V1-58-A](tickets/V1-58-A.md) [V1-58-B](tickets/V1-58-B.md) [V1-58-C](tickets/V1-58-C.md) [V1-58-D](tickets/V1-58-D.md) |
| [BO-59 · Ticket Details](components/BO-59.md) | 5 · Reuse | Partial / Partial | [V1-59-A](tickets/V1-59-A.md) [V1-59-B](tickets/V1-59-B.md) [V1-59-C](tickets/V1-59-C.md) |
| [BO-60 · Conversation Widget](components/BO-60.md) | 5 · Reuse | Built / Partial | [V1-60-A](tickets/V1-60-A.md) [V1-60-B](tickets/V1-60-B.md) [V1-60-C](tickets/V1-60-C.md) |
| [BO-61 · Experiment Statistics](components/BO-61.md) | 5 · Reuse | Built / Partial | [V1-61-A](tickets/V1-61-A.md) [V1-61-B](tickets/V1-61-B.md) [V1-61-C](tickets/V1-61-C.md) |
| [BO-62 · Configuration Optimizer](components/BO-62.md) | 2 · Skill | Partial / Partial | [V1-62-A](tickets/V1-62-A.md) [V1-62-B](tickets/V1-62-B.md) [V1-62-C](tickets/V1-62-C.md) |
| [BO-63 · Artifact Bridge](components/BO-63.md) | 2 · Skill | Not built / Not built | [V1-63-A](tickets/V1-63-A.md) [V1-63-B](tickets/V1-63-B.md) [V1-63-C](tickets/V1-63-C.md) |
| [BO-64 · Host Actions](components/BO-64.md) | 5 · TypeScript | Not built / Not built | [V1-64-A](tickets/V1-64-A.md) [V1-64-B](tickets/V1-64-B.md) [V1-64-C](tickets/V1-64-C.md) [V1-64-D](tickets/V1-64-D.md) |
| [BO-65 · Session Launcher](components/BO-65.md) | 2 · Native | Partial / Not built | [V1-65-A](tickets/V1-65-A.md) [V1-65-B](tickets/V1-65-B.md) [V1-65-C](tickets/V1-65-C.md) |
| [BO-66 · Notification Rules](components/BO-66.md) | 5 · TypeScript | Not built / Not built | [V1-66-A](tickets/V1-66-A.md) [V1-66-B](tickets/V1-66-B.md) [V1-66-C](tickets/V1-66-C.md) |
| [BO-67 · MCP Builder](components/BO-67.md) | 1 · Skill | Not built / Not built | [V1-67-A](tickets/V1-67-A.md) [V1-67-B](tickets/V1-67-B.md) [V1-67-C](tickets/V1-67-C.md) |
| [BO-68 · Device Pairing](components/BO-68.md) | 5 · TypeScript | Partial / Not built | [V1-68-A](tickets/V1-68-A.md) [V1-68-B](tickets/V1-68-B.md) [V1-68-C](tickets/V1-68-C.md) [V1-68-D](tickets/V1-68-D.md) |
| [BO-69 · Push Relay](components/BO-69.md) | 5 · Reuse | Partial / Partial | [V1-69-A](tickets/V1-69-A.md) [V1-69-B](tickets/V1-69-B.md) [V1-69-C](tickets/V1-69-C.md) |
| [BO-70 · Phone App](components/BO-70.md) | 3 · Native | Not built / Not built | [V1-70-A](tickets/V1-70-A.md) [V1-70-B](tickets/V1-70-B.md) [V1-70-C](tickets/V1-70-C.md) |
| [BO-71 · Watch App](components/BO-71.md) | 2 · Native | Not built / Not built | [V1-71-A](tickets/V1-71-A.md) [V1-71-B](tickets/V1-71-B.md) [V1-71-C](tickets/V1-71-C.md) |
| [BO-72 · Speech Transcription](components/BO-72.md) | 5 · TypeScript | Built / Partial | [V1-72-A](tickets/V1-72-A.md) [V1-72-B](tickets/V1-72-B.md) [V1-72-C](tickets/V1-72-C.md) |
| [BO-73 · Speech Synthesis](components/BO-73.md) | 5 · TypeScript | Partial / Partial | [V1-73-A](tickets/V1-73-A.md) [V1-73-B](tickets/V1-73-B.md) [V1-73-C](tickets/V1-73-C.md) |
| [BO-74 · ElevenLabs Adapter](components/BO-74.md) | 5 · TypeScript | Built / Partial | [V1-74-A](tickets/V1-74-A.md) [V1-74-B](tickets/V1-74-B.md) [V1-74-C](tickets/V1-74-C.md) [V1-74-D](tickets/V1-74-D.md) |
| [BO-75 · Voice Conversation](components/BO-75.md) | 3 · TypeScript | Built / Partial | [V1-75-A](tickets/V1-75-A.md) [V1-75-B](tickets/V1-75-B.md) [V1-75-C](tickets/V1-75-C.md) |
| [BO-76 · Stream Deck](components/BO-76.md) | 4 · Reuse | Partial / Not built | [V1-76-A](tickets/V1-76-A.md) [V1-76-B](tickets/V1-76-B.md) [V1-76-C](tickets/V1-76-C.md) |
| [BO-77 · Component Tests](components/BO-77.md) | 4 · TypeScript | Partial / Partial | [V1-77-A](tickets/V1-77-A.md) [V1-77-B](tickets/V1-77-B.md) [V1-77-C](tickets/V1-77-C.md) [V1-77-D](tickets/V1-77-D.md) |
| [BO-78 · Executor](components/BO-78.md) | 2 · Skill | Partial / Not built | [V1-78-A](tickets/V1-78-A.md) [V1-78-B](tickets/V1-78-B.md) [V1-78-C](tickets/V1-78-C.md) |

## Reproduce the pack

Run with Node 24 in this directory. No installation needed. Use `node tools/proof.mts --test` for the optimization review controls and `node tools/pack.mts` to check the generated files. Set `V1_SNAPSHOTS` to a directory of Git repositories named by the final segment of each [upstream pin](../studies/shell/pins.json) for offline path and line verification. Run `node tools/pack.mts --write` to refresh views from the [sources](sources/), [audit](../audit/), [baseline](../plan.json) and optional tracker receipt. Preserve filed packets by revision. The [typed graph](graph.json) is derived. Open review.html in a local checkout to use search and the critical path.
