# Build Order review: Agent sandbox

Document source: pack walk (no daemon).

## Sources

| Source | Status | Detail |
| --- | --- | --- |
| pack | known | aa6db13097b1f0c983545675249350d48f3312ba |
| tracker | unknown | pack walk: no tracker read, so blocking state is unknown |
| progress | unknown | pack walk: no runtime progress read |

## Waves

6 waves across 16 tickets, ordered by the longest dependency path.

| Wave | Tickets |
| ---: | --- |
| 1 | AS-001, AS-004, AS-005, AS-007 |
| 2 | AS-002, AS-003, AS-006, AS-008, AS-009 |
| 3 | AS-010 |
| 4 | AS-011, AS-012, AS-014 |
| 5 | AS-013, AS-015 |
| 6 | AS-016 |

## Dependencies

> Blocking state is unknown: pack walk: no tracker read, so blocking state is unknown.

The published edges are not tracker truth; an unread tracker is never an unblocked graph.

## Critical path

`AS-016 → AS-013 → AS-011 → AS-010 → AS-006 → AS-001`

## Progress

> Progress is unknown: pack walk: no runtime progress read.

## Gates

Gates the pack records as external approvals.

| Gate | Title | Status | Blocks |
| --- | --- | --- | --- |
| GATE-001 | Supported host matrix | open | AS-008, AS-009 |
| GATE-002 | Provider egress allowlist | open | AS-013 |

## Features

| Feature | Epic | Tickets |
| --- | --- | ---: |
| Agent Sandbox | agent-sandbox | 16 |

## Lanes

| Lane | Label | Tickets |
| --- | --- | ---: |
| Package core | lane:package-core | 1 |
| Host hardening | lane:hardening | 3 |
| Hook authentication | lane:hook-auth | 2 |
| Resource limits | lane:resource-limits | 1 |
| Linux jail | lane:linux-jail | 2 |
| macOS jail | lane:macos-jail | 1 |
| Security boundary | lane:security-boundary | 5 |
| Integration | lane:integration | 1 |
