# Headroom dispatch

`agent.account_selection: headroom` follows backend preference first, then
chooses the account with the most usage left on that backend.

```yaml
agent:
  priority: [codex, claude]
  accounts:
    claude: [default, everdred]
  account_selection: headroom
  routing:
    1: ["codex", "claude:sonnet"]
    3: ["codex:gpt-5.5:high", "claude:sonnet"]
    5: "claude:opus"            # one route: headroom only picks the Claude account
```

At each dispatch Aiur:

1. Takes the routes the ticket's complexity level allows (the `agent.routing`
   value, a list or one route). A level with no routing entry uses
   `agent.priority`.
2. Drops routes that the existing gates drop: a backend that is not
   dispatchable, a missing credential, or a peak-pricing window.
3. Expands each route into one candidate per account in
   `agent.accounts.<backend>`. A backend with no listed accounts is one
   implicit account.
4. Scores each candidate by the remaining fraction of its **binding window**:
   the most-used of its 5-hour, weekly and monthly windows.
5. Uses the first backend in `agent.priority` that has a non-exhausted
   candidate. Within that backend, unknown usage gets one exploration, then
   known usage with more than 10% left ranks first, followed by recently
   explored unknown and known usage with 10% or less left. Exhausted candidates
   are never picked. Ties keep configured account order.

To interleave accounts and backends, write `backend@account` entries, as in `priority: [claude@everdred, codex, claude@default]`. A candidate takes the position of the first entry naming its `backend@account`, else its bare backend. Headroom ranks only candidates sharing a position.

If Codex is first in `agent.priority`, Claude's higher headroom does not make
Claude win while Codex has an available route. When Codex is unavailable or
all its candidates are exhausted, dispatch falls through to Claude and chooses
the Claude account with the most headroom.

An account with no current reading is unknown, not full. It gets one
exploration so usage can be observed.

For 120 seconds after dispatch, its unknown reading ranks below every known
account with more than 10% remaining. This window also applies to stale
readings, which may be near their limit. A fresh observation clears the window.
Otherwise, another exploration is allowed when the window ends.

When every candidate is exhausted or held, the ticket waits for a reset, as an
exhausted `agent.priority` chain does. A ticket that hits a usage limit pauses
as before, and its next dispatch is scored again.

A `model:` label still pins the backend; headroom then picks only the account.
The pin waits when the capacity policy's hard limits or reserve hold every
account on it.

Usage comes from the daemon's per-account meters for Claude, and for Codex when
it has more than one account. A lone Codex account is read from the usage ledger
(`model-usage.json`), which its sessions and the background probe write.

While this policy is on, the daemon refreshes the Claude meters whether or not
a dashboard is open, so dispatch does not depend on someone watching.

It uses the shorter of `polling.usage_interval_seconds` and
`agent.headroom_reading_max_age_seconds`, without going below the provider's
120-second polling floor. A max age below that floor can become stale between
probes.

A reading older than `agent.headroom_reading_max_age_seconds` (default 1800)
scores as unknown and is shown with its age, for example
`codex=unknown (stale, 3d old)`. A current reading older than a minute shows
its age too (`codex=40% (12m old)`).

The ledger is per backend, so two or more accounts on one backend without a
per-account meter read as unknown. Unknown is never shown as a number.

A usage limit in the ledger holds every account on the backend. With two or more
Codex accounts, an account read after that limit is judged by its own meter.

Each dispatch records the chosen backend and account and every alternative's
score: in the daemon log (`headroom_dispatch`), in the ticket's agent event
stream (`dispatch_selection`), in the `dispatch` telemetry point, and as the
account reason in `aiur status` and `aiur agents`.

The record's `policy` is `capacity/v1`. `chosen.reason` says why the choice was
made: `preferred`, `only_allowed`, `last_resort_used` or `pinned`. Each
candidate carries its `verdict` (`allow`, `hold` or `defer`), `reason` and
`detail`. The `dispatch` telemetry point carries the same `reason`.

`aiur usage` shows the shared provider snapshot, including remaining
percentages and freshness where the backend exposes them. The `aiur accounts`
compatibility alias is deprecated and now prints that same provider summary.

## Usage floor

`agent.usage_floor_percent` (default `5`, `0` turns it off) lets you leave every
login enabled and still have Aiur stop *starting* work on one whose allowance is
nearly gone. It applies under `priority`, `balance` and `headroom` selection.

```yaml
agent:
  usage_floor_percent: 5      # 0 = never floor a route
  priority: [claude, codex, openrouter]
  accounts:
    claude: [default, everdred]
  backend_configs:
    openrouter:
      usage_floor_percent: 15  # this backend rests earlier than the others
```

At dispatch, a backend or account whose freshest reading shows this much or
less remaining **in any rate window** is skipped, and the next allowed route in
`agent.priority` and the ticket's routing list takes the work. A weekly window
at 3% floors the route even while its 5-hour window has 80% left, because the
tightest window is the one that runs out first.

Three cases never floor a route:

- **Unknown or stale readings.** Aiur keeps its existing behaviour rather than
  invent a shortage it never observed, and the dispatch record shows the
  reading's age.
- **A credit-based key without a known limit.** OpenRouter and other API keys
  use remaining credit against the key's limit when a reading exists (with the
  management key where one is needed); a key whose limit is unknown is never
  floored. A fresh reading that shows the balance spent ($0) is the exception:
  it holds the route even with no known limit and with the floor at `0`.
- **A pinned route.** A `model:` label and a backend the rate-limit fallback
  already chose are intent, and keep their route exactly as they ignore
  exhaustion today. Pins still obey the capacity policy's hard limits and
  reserve (below).

Recovery needs no config edit: when the reading shows the window reset, the next
dispatch uses the route again. `agent.backend_configs.<backend>.usage_floor_percent`
overrides the floor for one backend. The key hot-reloads like the rest of
`agent`.

The floor affects only new dispatches and turn handoffs. **An agent already
running is not stopped when its account crosses the floor**: it finishes its
current turn on the account it started on.

A turn handoff re-chooses an account on the backend dispatch already selected,
so it skips floored accounts. When every account on that backend is floored it
falls back to the least-used one, because a handoff cannot re-route to a
different backend.

`aiur status` and `aiur usage` list each held route (`held: 3% left ≤ 5% floor,
resets in 2h`), and an alert fires when a route starts being floored and when it
recovers. If every route is floored, the ticket waits for a reset instead of
failing its dispatch.

## Capacity policy

The usage floor is one rule of the capacity policy, which `priority`, `balance`
and `headroom` selection all apply to every candidate route and account. In
order, a candidate is held by:

- a hard spend limit: reached, or spend unknown while a limit is set;
- its source's reserve: remaining at or below the reserve, or no fresh reading
  on a reserved account;
- the usage floor.

Spend limits apply to `metered` and `prepaid` sources only; a subscription has
no USD cost, so a `limits` block on one is ignored.

Spend is the API-equivalent USD estimate from the usage aggregate, per source
and over all `metered` and `prepaid` sources together, for the current UTC day,
week (from Monday) and calendar month.

Partial pricing coverage counts as unknown spend. So does any usage with no
occurrence date, since it cannot be placed in a period. Requests the daemon
makes itself (OpenAI-compatible backends) are dated when they complete.

A running agent on a source past a hard limit starts no new turn: at the next
turn boundary its ticket returns to the queue, where dispatch picks the next
allowed source.

Each dispatch to a `metered` or `prepaid` source also holds an estimate: the
median USD of that backend's recent turns. Every turn end replaces it with the
ticket's recorded spend for that turn.

The reserve compares *projected* remaining: the reading minus the holds made
after it. Meters lag dispatch, so several claims in one poll interval would
otherwise all pass a reserve.

- Each dispatch to a `subscription` account holds one agent-hour of burn: the
  burn learned from that account's readings, else
  `default_burn_percent_per_hour`.
- With neither, the hold's size is unknown and a reserved account waits for
  the next reading.
- A fresh reading folds older holds into it. A hold closes when its agent
  exits for any reason, or when the dispatch stops before starting one.
- Holds live in memory; a handoff rebuilds them from the adopted agents.

A `last_resort` source is deferred while any other source is allowed, and used
when none is. A usage-limited source does not count as allowed for that test.
Ordering among allowed candidates is unchanged: priority first, then headroom.

With no `capacity` config the policy has no reserve, limit or last-resort
source, so dispatch behaves exactly as described above. When the policy
allows no candidate on any backend, the fleet provider gate holds dispatch, so
a queued ticket takes no slot.

If the project `capacity` block no longer fits the machine file (for example,
you raised a reserve in `~/.aiur/machine` above the project value), dispatch
applies the machine policy alone and logs a warning once, so a reserve never
lapses. Only an unreadable machine file drops the policy.

## Projection to the reset

`aiur capacity --json` projects each account to its reset, using the longest
window with a known reset (weekly, else five-hour).

- `resets_at`, `hours_to_reset`: that window's reset.
- `burn_percent_per_hour`: learned burn per agent-hour times running agents (at least one).
- `projected_waste_percent`: remaining minus burn over the hours left, floored at 0.
- `dry_in_hours`: remaining divided by burn.

A figure is `null` when an input is unknown: a stale reading, no reset time, or
no burn yet. Metered and prepaid sources have no reset, so they stay `null`.

## Smart selection

`agent.account_selection: smart` uses the same candidates, readings and
capacity policy as `headroom`. It then orders every allowed account by its
projection instead of backend by backend, so usage gets spent before it resets
and no account runs dry early. Classes, best first:

1. `expiring`: resets within `agent.smart.promote_within_hours` (48) and
   `projected_waste_percent` is at least `promote_waste_percent` (15).
   Soonest reset first.
2. `healthy`: known projection, neither expiring nor at risk.
3. `unknown`: a stale or missing reading, no reset time, or no burn yet. Never
   promoted and never ahead of a healthy account.
4. `metered`: a `billing: metered|prepaid` or `last_resort` source.
5. `at_risk`: `dry_in_hours < hours_to_reset × (1 − risk_margin)` (margin 0.1).
   `at_risk_before_metered: true` swaps this class with `metered`.
6. `exhausted`: no usage left; never chosen.

Within a class the `agent.priority` order holds, so with every account fresh
and healthy the choice equals the static order. As under `headroom`, a recently
explored unknown account and one with 10% or less left in any window go last
within their class.

The burn rate is learned from two readings of an account around agents
dispatched to it; `default_burn_percent_per_hour` stands in until then. Claude
and Codex learn it with no `billing` declared; the holds that measure it do
not count against a `reserve`.

A declared `metered` or
`prepaid` source learns none and stays `metered`. Learned burn is held in
memory, so it starts again after a daemon restart.

A `model:` pin keeps its backend, and smart orders that backend's accounts. A
turn handoff still picks the least-used account, as described above.

To stop flapping, an account leaves `expiring` only when its waste falls below
half the threshold, and leaves `at_risk` only when it would last to its reset.
Classes are reused for `recompute_seconds` (300), but never to choose an
account whose reading shows it exhausted.

The selection reason in `aiur agents` names each account's class and why, for
example `smart: claude/default=41% expiring (resets in 9h with 23% unused)`.

### Reading the order line

Under `smart` or `headroom`, `aiur capacity` and `aiur status` print the fleet-level order. `balance` and `priority` print no order line.

The order covers `agent.priority` routes that have a credential. It does not apply per-level `agent.routing` lists or peak-pricing avoidance.

```text
order(smart, 3m ago): claude/default expiring [41% left, resets 9h, 2.1%/h, waste 22%] > codex at_risk [18% left, resets 5d, 4.0%/h, dry in 4.5h] > deepseek unknown [stale 47m]; static: codex, claude/default, deepseek
```

The first word is the policy (`smart` or `headroom`) and the age is when the order was computed. Entries run best first with their class and the figures behind it; `static` is the `agent.priority` order. An account the capacity policy holds or defers is listed only under `static`.

A figure that is not known prints `unknown`, never `0`. The same data is `selection` in `aiur capacity --json`.

## Machine capacity across projects

With `projects:` set, one broker shares agent slots by each project's `build_queue.project_effort_weight`.
Equal weights share equally; a weight of 7 versus 3 targets a 70/30 split over time. Priority breaks ties.
When a project has no ready work, others can use its slots. Running agents are never stopped.

A project that has not reported ready work for two effective poll intervals (at least two minutes and at most two hours) counts as having none, so a hung
project cannot hold slots back. A project polling less often than the two-hour cap competes only while its last report is fresh.

A start must also fit under `capacity.max_agents` (or
`--max-agents`) and its `projects[].max_agents`: the lowest wins. Unset means no machine cap.
Slots return on the next poll tick, or at once if a project crashes.

If the broker is not running, projects fall back to their own limits; if it is running but
slow (over one second), the start is refused and retried on the next poll.

See also [`agent.account_selection`](/reference/configuration) and
[Accounts by backend](/guide/claude-accounts).
