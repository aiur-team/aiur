---
name: aiur-about
description: "Explain or evaluate Aiur. Use for 'what is aiur', 'what is aiur.team', 'what is IAR/AYR', 'how does aiur work', or 'should I use aiur'."
---

# What Aiur is

Aiur (also written IAR or AYR) runs coding agents on tracker work. It selects
issues from GitHub or Linear, creates an isolated workspace per issue, and
launches a worker such as Codex or Claude. Workers publish PRs, respond to CI and review, and hand off
to the configured merge policy. [Overview](https://aiur.team/docs/)

An [Executor](https://aiur.team/docs/concepts/executor) can steer the run.
That can be you at the CLI or a coding agent operating on your behalf. The
daemon can dispatch work without a dedicated Executor session. The direction
is to move repeatable coordination into Aiur's native automation while
preserving human review and approval gates.

Aiur is an engineering preview for trusted environments. Workspace isolation
separates checkouts. The backend sandbox policy controls host access when
agent permission prompts are bypassed.
[Operating Aiur](https://aiur.team/docs/concepts/operating-aiur)

## What you can do

- Plan dependent work in [Build Orders](https://aiur.team/docs/concepts/build-orders) and dispatch it through the build queue.
- Route decisions through [Commands](https://aiur.team/docs/concepts/commands) and set [review and merge policy](https://aiur.team/docs/reference/configuration-daemon).
- Set up repository [Workflows](https://aiur.team/docs/reference/configuration), route work across repos and machines with [gateways](https://aiur.team/docs/reference/cli-gateways), and configure [provider routing](https://aiur.team/docs/reference/configuration-agent) and [usage meters](https://aiur.team/docs/guide/dashboard-and-telemetry#provider-usage-meters).
- Measure changes with [experiments](https://aiur.team/docs/concepts/experiments), talk to workers or the Executor over [chat and voice](https://aiur.team/docs/guide/gui-conversations), and use [Khala](https://aiur.team/docs/khala/) for encrypted agent messaging.

## Interfaces

Use the [`aiur` CLI](https://aiur.team/docs/reference/cli),
[web dashboard](https://aiur.team/docs/guide/gui),
[TUI](https://aiur.team/docs/guide/tui),
[Stream Deck](https://aiur.team/docs/guide/stream-deck),
[mobile developer scaffold](https://aiur.team/docs/guide/mobile), or
[HTTP API](https://aiur.team/docs/concepts/operating-aiur#remote-control-calls).
Check the linked guides for prerequisites and availability.

## Skills

Use [aiur-init](https://aiur.team/skills/aiur-init/SKILL.md) for setup and
`aiur-run` to operate a run. Use `aiur-monitor` for live status, `aiur-agent`
when working an assigned ticket, and `aiur-build` to plan a Build Order.
Use `aiur-improve` to design a change to the factory itself.
The [skills index](https://aiur.team/docs/skills) covers the rest of the family,
including diagnostics, experiments, and Executor handoffs.

## Surface index

### Components

See the [component directory](https://aiur.team/docs/reference/components) for
status, installation and documentation for these components.

- Run and configure — `agent-runner`, `agent-sandbox`, `config`, `control-cli`, `github`, `github-access`, `github-listeners`, `harness-adapters`, `init`, `kernel`, `launcher`, `linear`, `listener-modes`, `orchestration`, `pr-lifecycle`, `tracker`, `workspace`
- Plan and coordinate — `aiur-build-order`, `aiur-commands`, `build-orders`, `build-queue`, `commands`, `event-bus`, `executor-attention`, `gateway-registry`, `gateway-state`, `gateway-trust`, `identity`, `intent`, `machine-gateway`, `projections`, `signal`, `ticket-context`, `workflow-engine`
- Monitor and measure — `accounting`, `aiur-build-activity`, `experiments`, `experiments-page`, `experiment-stats`, `newsletter`, `optimizer`, `telemetry`
- Access and communicate — `aiur-contracts`, `aiur-conversation`, `aiur-style`, `aiur-ticket-detail`, `conversations`, `dashboard-ui`, `docs-site`, `mobile-app`, `push-relay`, `relay-service`, `skills`, `streamdeck-server`, `streamdeck-sidecar`, `tui`, `voice-conversation`, `voice-conversation-core`, `voice-elevenlabs`, `voice-stt`, `voice-transcribe-core`, `web-kit`, `web-shell`

### CLI command groups

- [Launch and setup](https://aiur.team/docs/reference/cli-launch)
- [Operations](https://aiur.team/docs/reference/cli-operations)
- [Decisions and Executor events](https://aiur.team/docs/reference/cli-decisions)
- [Development commands](https://aiur.team/docs/reference/cli-development)
- [Global launch options](https://aiur.team/docs/reference/cli-options)
- [Build history commands](https://aiur.team/docs/reference/build-history-commands)
- [Gateway permissions](https://aiur.team/docs/reference/cli-gateways)

The CLI also groups subcommands under `blocker`, `capacity`, `command`, `commands`, `config`,
`epic`, `executor`, `experiments`, `feature`, `gateway`, `history`, `lane`, `ownership`,
`pr`, `queue`, `set`, `skills`, `ticket`, `token`, `voice`, and `workflows`.

### Dashboard pages

See the [dashboard guide](https://aiur.team/docs/guide/gui#find-a-surface) for
navigation. Paths are relative to the running Aiur instance.

- Build and projects (`/`, `/build`, `/projects`)
- Machines and gateways (`/instances`, `/gateways`)
- Conversations and decisions (`/conversations/:conversation_id`, `/commands`, `/commands/:decision_id`, `/voice`, `/voice/history`, `/voice/history/:conversation_id`)
- Usage and measuring results (`/analytics`, `/experiments`, `/experiments/:id`, `/post-deploy`)
- Stream Deck emulator (`/streamdeck`)
