# Multi-gateway intent

This file states the operator's intent for multi-gateway aiur (2026-12-02). The
other files in this folder cover the mechanics: enrolment, claim protocols and
priority. Read this one first; it says what the mechanics are for.

## What a gateway is

A gateway is one computer running aiur. Each gateway is an independent instance
that works tickets in parallel, much like a second, separate aiur install.

## Why gateways register with each other

Gateways register so that the dashboard and the Executor see **one reconciled story
of each repo's state**. Without registration, the operator and the Executor piece
the story together from separate dashboards and separate data sets.

## Hard rules

- **No bottleneck.** A gateway never waits on another gateway to file tickets, run
  CI or dispatch work. There is no leader gateway.
- **No shared database for now.** A self-hosted shared store (Postgres) is on hold.
  It would add shared GitHub-budget accounting, pause-all across gateways, a repo
  leader and a shared queue order. It would not reduce GitHub calls; caching does
  that.
- **GitHub-based ownership** prevents two agents from working the same ticket.
- **An offline peer never blocks local work.** Its data shows as last-known, with
  its age.

## Where this is going

This is a step toward a hosted aiur: one instance that runs many repos, with each
repo's agents in their own sandbox, that one Executor and one user can reconcile. A
single machine cannot run every agent for every repo. The data model stays
gateway-agnostic, so a hosted instance registers as one more gateway.

## Short term

One Claude Executor per machine is acceptable until the reconciled view (#8529)
lands.

## Tickets

- Epic: #8484.
- Reconciled view: #8529.
- Ownership on OGM core: #8487.
- Status and gaps: `~/.aiur/repo/aiur-team/aiur/executor/reports/2026-12-02-multi-machine-report.md`
  (Executor report; its findings are in #8484).
