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
- **Several logins** · Give every login of one provider its own alias, such as Workspace A and Workspace B. The panel groups them, shows how many there are and names each balance and pause. If Workspace A is paused at 60% left, Workspace B still shows its own 30% and no pause. Two equal aliases cannot be told apart, so choose names the viewer may already see. Never tell logins apart with a machine name, account ID or credential.
- **Large text and forced colors** · Rows grow with the text size of the page. Long names, pauses and resets wrap or move to their own line. A long value or reset, such as “11h 30m/12h”, takes its width from the bar of that row only. With forced colors each provider keeps its symbol. A known balance has a solid track and a filled part. An unknown one has a dashed track. Keep the text labels. Color never carries a value alone.

## Show a GitHub allowance

The host that sends GitHub calls keeps two records of each reply. `settleCall` from `@aiur/github-access/admission` updates the ledger. A dated reading feeds this panel.

- **Save** · Keep the percentage used from the reply’s limit and remaining count, the time it arrived and its reset. Add one reading for each settled reply, with a higher revision. The admission receipt has no limit, so take it from the reply.
- **Missing reset** · Save `null`. Never guess a time. The panel shows a dated unknown, even with a high remaining count. A later reply with a reset restores the balance. If both arrive in the same millisecond, the balance stays unknown until the next reading.
- **Next call** · Ask `admitCall`, never the panel. An unknown window lets out one recovery read. If it has no reply for 60 seconds, another may go. A spent pool holds only itself. A shared cooldown holds both pools.
- **Pause** · `settleCall` returns `cooldownUntilMs` while a shared cooldown is open. Save it with any reply and keep the latest one. Add it to that API account only. The panel then shows, for example, “calls paused · 2m left” beside the balance and reset. The time is rounded up. The closed heading says how many accounts are paused, such as “1 of 2 accounts paused”. After the deadline the next repaint removes both. This is not permission to call. A missing field makes no claim, and a spent pool is no pause. An invalid time or a pause on a model account makes the panel unavailable.
- **View** · Read saved readings only. A repaint or a new mount reads them once. Opening the panel, returning to the tab and age alone read nothing. If only `quota:read` ends, return `forbidden` to lock this panel. Loss of all access still ends the host, as described under Scope.

This check runs the real admission, reconciler and panel with a simulated store, clock, browser and GitHub:

```bash
node --test components/dashboard/test/github-usage.test.ts
```

## Check the installed views

In addition to the viewer packages, install the same reviewed local versions of Fleet View, Quota Monitor (`group-quota`) and Run Snapshots, including its telemetry dependency. Supply the isolated consumer and local Playwright Test and esbuild tools directories described in the viewer guide.

```bash
node components/dashboard/examples/build/panels.mjs "$consumer" "$tools"
```

The test uses installed planning, fleet, quota and snapshot operations with simulated saved reports, grants and a single precomputed Rust binding result. It checks a delayed reply, revoked grant, expired scope, conflicting child, changed incarnation, disconnected gateway, stale account, known zero, paused API account, two and three logins of one provider, keyboard selection and collapse at 1440, 520, 390 and 320 px in both themes. It also checks the login count on both sides of each width where the layout changes. The usage text is measured at 100, 150 and 200%, also in the desktop navigation, which keeps its width. Forced colors are checked at every page size. Network requests fail the test.

## Source

Adapted from Aiur `be8676b3be01919d599e82492bc8e64ec71921fc` under `src/priv/static/build-home/`. The source includes `band.js`, `agents.js`, `tools.js`, `usage-render.js`, the dashboard styles and GitHub icon. Codex and Claude use the locally served V0 marks. The three-login case comes from `src/browser/tests/build-home-usage-accounts.browser.spec.mjs`. Scope, timing and callbacks now belong to the active Build host. Account names and worker text reach the DOM through text nodes.
