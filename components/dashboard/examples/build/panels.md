# Build panels

Use these optional slots with the [installed Build viewer](./README.md). Each reads saved data from the current host. Opening a panel never starts an agent, requests a provider balance or polls GitHub.

```ts
import { buildFleet } from '@aiur/dashboard/build-fleet'
import { buildUsage } from '@aiur/dashboard/build-usage'
import '@aiur/dashboard/build-fleet.css'
import '@aiur/dashboard/build-usage.css'

const { workers, status } = buildFleet(readFleetSample, runReads)
host.panels = { workers, status, usage: buildUsage(readUsageSample) }
```

Omit either panel package or any slot. The two fleet slots share one read per render. The quota panel has a separate grant. The host owns authorization and can decline a slot at any time.

## Bind saved observations

- **Scope** · Each reader receives the Build stamp and an abort signal. Return only the authorized projection with the stamp attached when the observation was saved. Never copy a caller’s stamp onto a previously unbound response. Cap Build expiry at the earliest expiry of the grants, owner facts and active windows. Refresh with a higher generation when a source changes. Abort the host immediately on access loss and use a fresh epoch on return.
- **Workers** · Project the visible fields from `@aiur/fleet-view/read` and supply independently verified current assignments. Use opaque run, work and attempt references. Match the ticket and its generation. Project only safe gateway and role labels. A stopped, stale, ambiguous or mismatched attempt cannot open its ticket. Supply the same optional Run Snapshots reader used by List and Timeline for percentages. A missing percentage stays unknown.
- **Status** · Show reporting scope, partial coverage and unavailable gateways. A saved report provides no launch authority or assurance of present connectivity. The live worker strip is separate from Timeline’s ticket band.
- **Usage** · Use `mergeReadings` from `@aiur/group-quota/accounts` on the trusted host. Map each reconciled pool to an authorized display alias, provider, type and windows. Supply percentage points **used**, reset and observation times in milliseconds, and owner freshness. Stale balances retain their date and state. The lowest observed balance includes dated readings and never authorizes spending. A missing window differs from a known zero balance. Keep account references, credentials, grant contents, private gateway names and raw events out of the browser.

## Check the installed views

In addition to the viewer packages, install the same reviewed local versions of Fleet View, Quota Monitor (`group-quota`) and Run Snapshots, including its telemetry dependency. Supply the isolated consumer and local Playwright Test and esbuild tools directories described in the viewer guide.

```bash
node components/dashboard/examples/build/panels.mjs "$consumer" "$tools"
```

The test uses installed planning, fleet, quota and snapshot operations with simulated saved reports, grants and a single precomputed Rust binding result. It checks a delayed reply, revoked grant, expired scope, conflicting child, changed incarnation, disconnected gateway, stale account, known zero, keyboard selection and collapse at 1440 and 390 px in both themes. Network requests fail the test.

## Source

Adapted from Aiur `be8676b3be01919d599e82492bc8e64ec71921fc` under `src/priv/static/build-home/`. The source includes `band.js`, `agents.js`, `tools.js`, `usage-render.js`, the dashboard styles and GitHub icon. Codex and Claude use the locally served V0 marks. The three-login case comes from `src/browser/tests/build-home-usage-accounts.browser.spec.mjs`. Scope, timing and callbacks now belong to the active Build host. Account names and worker text reach the DOM through text nodes.
