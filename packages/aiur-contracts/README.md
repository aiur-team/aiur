# @aiur/contracts

Versioned wire contracts for Aiur clients, packaged independently from the
daemon. It can be installed from a release tarball or published to a package
registry without the Aiur repository. The main contract entrypoint is
dependency-free; the optional webhook receiver entrypoint uses the official
`standardwebhooks` package declared as a runtime dependency.
The v1 schemas use JSON Schema draft 2020-12. They cover capabilities, the
CLI and HTTP status surfaces, per-ticket usage, per-ticket progress, ticket
spend caps, the external event feed, and outbound ticket event allowlists.
Clients ignore unknown IDs and additive fields. A breaking change adds v2
beside v1.

Capability `mode` now accepts any string so merge policy can report `ci=wait local_tests=partial`.
The former `in_band_hold`, `defer_resume` and `none` values remain valid, but generated TypeScript
consumers lose the closed union and must handle unknown modes when switching on this field.

`src/index.ts` exports generated `CapabilitiesReport`, `CapabilityEntry`,
`CapabilityState`, `CapabilityReason`, `CapabilityError`, `AgentsStatus`,
`FleetStatus`, `TicketStatus`, `TicketCancel`, `TicketUsage`, `TicketProgress`,
`TicketSpendCap`, `TicketSpendCapReached`, `EventsFeed`, `EventsCatalog`,
`BuildOrder`, `CapacityView`, and `OutboundEvent` types,
`KNOWN_CAPABILITY_IDS`, `KNOWN_CAPABILITY_ID_PATTERNS`, and `CAPABILITY_REASONS`.
Harness patterns accept one lowercase `[a-z0-9_]+` segment.
Run `npm run build` before importing runtime constants from this local package.
`CommandV2` describes the additive Command read projection (including legacy defaults).
Use `dismissCommand(baseUrl, decisionId, scopeToken, request)` with the same
ticket-scoped bearer grant as answer. Its `CommandDismissRequest` requires
`idempotency_key` and `expected_version`. The helper resolves after a successful
HTTP response and rejects on an HTTP or transport error.
Schemas are also available through `@aiur/contracts/schemas/*`.

| Schema and fixture stem | Live producer | Contract |
| --- | --- | --- |
| `events.v1` | `GET /api/v1/events` | External event feed (no contract marker) |
| `events-catalog.v1` | `GET /api/v1/events/catalog` | Export catalog (`v: 1`) |
| `agents.v1` | `aiur agents --json` | `aiur.agents` |
| `capacity.v1`, `capacity-unknown.v1` | `GET /api/v1/capacity` and `aiur capacity --json` | `aiur.capacity` |
| `usage-accounting.v1` | `GET /api/v1/usage/users/<user_id>` | `aiur.usage.accounting` |
| `status.v1` | `GET /api/v1/state` | `aiur.status` |
| `ticket.v1` | `GET /api/v1/:id` | `aiur.ticket` |
| `ticket-cancel.v1` | `POST /api/v1/:id/cancel` | `aiur.ticket_cancel` |
| `ticket-usage.v1` | `GET /api/v1/:id/usage` and `aiur ticket-usage --json` | `aiur.ticket_usage` |
| `ticket-progress.v1` | `GET /api/v1/:id/progress` | `aiur.ticket_progress` |
| `ticket-lifecycle-event.v1` | outbound webhook | canonical envelope v1; `ticket.*.lifecycle.changed` |
| `ticket-progress-event.v1` | outbound webhook | canonical envelope v1; `ticket.*.agent.progress*` |
| `ticket-usage-event.v1` | outbound webhook | canonical envelope v1; `ticket.*.usage.changed` |
| `ticket-spend-cap-reached-event.v1` | outbound webhook | canonical envelope v1; `ticket.*.usage.spend_cap_reached` |
| `ticket-cancel-result-event.v1` | outbound webhook | canonical envelope v1; `ticket.*.cancel.result` |
| `ticket-decision-event.v1` | outbound webhook | canonical envelope v1; decision requests and answers |
| `ticket-spend-cap.v1` | `GET /api/v1/:id/spend-cap` | `aiur.ticket_spend_cap` |
| `ticket-spend-cap-reached.v1` | `ticket.<id>.usage.spend_cap_reached` | `aiur.ticket_spend_cap_reached` |
| `build-order.v1` | `GET /api/v1/build-order` and `aiur build-orders --json --contract build-order.v1` | `aiur.build_order` |

`capacity.v1` is the consumable capacity ("Energy") view. `energy.level` is `null` with
`state: "unknown"` when no source has a known figure; render `null` as unknown, never as full or empty.
Every figure carries `observed_at`, `age_ms` and `freshness`, and a figure whose `freshness` is
`unknown` has a `null` value.

`build-order.v1` is the published graph of a Build Order: metadata, per-source status, epics,
features, lanes, tickets, typed edges (`depends_on`, `serializes_with`, `suggested_after`, `contains`,
`gates`), gates, waves, critical path and progress. Nodes carry `epic`, `feature` and `lane` as three
distinct fields, and any unavailable source publishes `status: "unknown"` with a reason instead of an
empty graph. `build-order-unavailable.v1.json` is the degraded golden fixture, and
`build-order.golden.v1.json` is the document the daemon encoder produces for the reference projection;
`npm run check` validates all three against the schema.
Every edge endpoint is a ticket `id` or a gate `key` from the same document, never a tracker number,
and `state` is set on `depends_on` edges only.

`command.v2` uses the existing read-API shape: optional `payload_version: 2`,
without adding contract markers to the established endpoint. The golden fixture
is checked against `PublicProjection.encode/1` by `commands/public_projection_test.exs`.
Question content remains additive while C1-T02 owns its validation.

`events.v1` preserves the feed response shape without adding contract markers.
Its records contain sequenced external envelopes and gaps, or one unsequenced
reset. `events-reset.v1.json` covers the latter response using the same schema.

New consumer contracts follow the same layout: a schema and golden fixture with
the same `<surface>.vN` stem and an exported type in one of the generated
contract unions. Snapshot contracts use top-level `contract` and
`contract_version`; outbound signals use the shared `v`, `payload_version`,
`topic`, `refs`, and `attrs` envelope.

```sh
npm ci
npm run generate # after editing schemas
npm run check    # generation drift, fixture schema and type checks, type check
npm test
npm run pack:check # install the tarball in an isolated TypeScript consumer
```

## Receiving signed events

Aiur signs the exact raw request body with the Standard Webhooks headers
`webhook-id`, `webhook-timestamp`, and `webhook-signature`. Verify the raw body
before parsing it, then atomically claim `webhook-id` in durable storage before
processing the event. The official `standardwebhooks` package enforces the
signature and five-minute timestamp window; ID storage prevents a valid request
from being replayed inside that window.

`webhook-id` is `<instance>/<id>`. The body repeats `instance` and `id`, while
the export journal's dense `seq` is the delivery order. Ticket and job
correlation live under `refs`; bounded enums and counters live under `attrs`.
The event is a refresh signal, so fetch authoritative state from the owning API
instead of treating the signal as a snapshot.

[`examples/webhook-receiver.ts`](examples/webhook-receiver.ts) is an executable
TypeScript example and is published as `@aiur/contracts/webhook-receiver`. Its
in-memory ID store is for tests and local examples only; a deployed receiver
must provide a durable atomic implementation.

The golden fixtures bridge Node validation and the daemon's actual wire encoders.
From the repository root, regenerate them explicitly with:

```sh
(cd src && AIUR_UPDATE_GOLDEN=1 mise exec -- mix test --max-cases 4 \
  test/aiur/capabilities_wire_test.exs test/aiur/status_contracts_golden_test.exs)
npm --prefix packages/aiur-contracts run generate
npm --prefix packages/aiur-contracts run check
npm --prefix packages/aiur-contracts test
```

Ordinary tests never write fixtures. Review fixture and type changes together.
The refusal fixture describes the shared 409/503 capability error envelope.
`retention` remains opaque here; the event export contract owns its shape.
