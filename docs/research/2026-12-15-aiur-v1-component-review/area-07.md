# Usage & capacity

[Review instructions](README.md) · [Common checks](DESIGN.md#common-checks) · [Registry map](REGISTRY.md)

These are draft boundaries. Evidence describes the cited revision. The checks are proposals for future verification.

- [BO-23 · Quota Monitor](area-07.md#bo-23)
- [BO-22 · Usage Ledger](area-07.md#bo-22)
- [BO-25 · Spend Limits](area-07.md#bo-25)
- [BO-24 · Provider Selection](area-07.md#bo-24)

## BO-23

**Quota Monitor** · `group-quota` · `/aiur-usage quota` · Wave 1 · Impact rank 20

Read provider limits, reset windows and optional estimates of remaining capacity.

**Integration prerequisites**  —
**Direct dependents**  [BO-24](area-07.md#bo-24)

Expose quota windows as a standalone read. Move classifications and account deduplication out of web and CLI code. Keep scheduling downstream.

**Why group these capabilities**  Forecasts start from observed quota windows. Reuse their units, account identity and freshness instead of having multiple tools interpret reset times.

Ship Quota Monitor as a standalone package. Keep the plain read independent of Usage Ledger, forecasting and scheduling. Offer the same operation through CLI, MCP and a separately importable dashboard widget. Label forecasts and their assumptions.

**Example**  Check both the five-hour and weekly limit, then estimate whether another review fits before the reset.

**Judgment and code** · 5/5 · Code

- **Agent**  Use /aiur-usage quota to display reset windows, observation ages and the assumptions behind estimates of remaining work.
- **Code**  Preserve each observed window and its timestamp, distinguish stale from missing readings and calculate forecasts only from declared inputs.
- **Proposed change**  Offer forecasting separately from observation and leave account ranking and effort decisions with Provider Selection.
- **Native alternative**  Prefer first-party limit and reset data. Delete scraping or forecasting for providers whose native readings are timely and complete.
- **MCP**  Return visible provider windows with reset times, observation times and freshness. Preserve unknown readings.
- **Risk**  Missing observations can be mistaken for success or zero cost.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/provider_meter_projection.ex#L350-L363)**  The meter projection explicitly marked stale windows and treated missing observation timestamps as unknown.

**Review checks**

- Compare with provider readings and direct estimates at the same timestamp. Check stale windows, reset boundaries and error on held-out workloads. Test two aliases for one login, unknown resets, a stale reading and an unavailable meter at a fixed time. Verify that the dedicated agent result omits identity and diagnostics.
- Simulate a failed refresh during reset and verify the previous reading stays visibly stale without inventing a new allowance.
- Key provider readings by stable account and actual reset period. One account seen on two hosts is one pool. Show short windows, weekly windows, credits, freshness and reset separately. Missing remains unknown.
- Ship quota.windows from this standalone package. Keep CLI, HTTP, TUI, MCP and the embeddable view optional to install. Compare semantic results through aiur accounts --json, GET /api/v1/usage/accounts, aiur_quota_windows, Account limits, Quota windows widget against direct Rust or typed Node use. Test the view inside OGM without installing Dashboard.
- Test two aliases for one login, unknown resets, a stale reading and an unavailable meter at a fixed time. Verify that the dedicated agent result omits identity and diagnostics.

### Quota Monitor · `quota-monitor`

Check remaining provider limits, reset times and the age of each reading.

Query the selected accounts and report each usage window separately. Keep the observation time beside every reading, including any older value retained after a failed check. Show unavailable limits as unknown so a caller can decide whether to wait for fresh data. Keep provider observations, window meaning, resets, duplicate-account handling and freshness together. Accept an authorized snapshot and clock. Keep provider I/O in an adapter. A stale value retains its time. An absent limit stays unknown.

**Earlier evidence**  The accounts HTTP endpoint asks the CLI to build rows. The CLI handles duplicate logins and fallback readings. Web code classifies provider windows. Both clients already use shared freshness logic.

**Example**  See whether an account with room in its five-hour window has reached its weekly limit.

**Check**  Verify the result against the same timestamped provider data and limits. Count incorrect decisions and extra calls.

**Skill guidance**  Report remaining allowance, reset time, source and observation age.

C9 Events & Experiments · Accounting & spend quota.windows aiur accounts --json aiur_quota_windows Quota windows widget · Registry [accounting](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/accounting.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/guide/dashboard-and-telemetry.md#L268-L319) · [Read endpoints](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur_web/router.ex#L270-L282) · [Account fields](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur_web/controllers/usage_accounts_api_controller.ex#L3-L31) · [Usage windows](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/accounts_cli.ex#L308-L327) · [Account tests](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/test/aiur_web/controllers/usage_accounts_api_controller_test.exs#L49-L86) · [HTTP calls AccountsCLI](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/src/lib/aiur_web/controllers/usage_accounts_api_controller.ex#L5-L32) · [Documented exception](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/scripts/components/seams/web-shell--aiur.accountscli--reference.json#L1-L9) · [Duplicate accounts](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/src/lib/aiur/accounts_cli.ex#L47-L79) · [Window calculations](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/src/lib/aiur/accounts_cli.ex#L311-L329)

### Capacity Forecast · `capacity-forecast`

Estimate how much work an account can finish before its next reset.

Combine recent usage rates, remaining allowance and the capacity you want to reserve. Estimate how many more jobs fit under the active limits. Explain what the estimate assumes about the size of each job and where the available history is thin.

**Earlier evidence**  Headroom dispatch already uses quota projections internally.

**Example**  Estimate how many background reviews can run while preserving room for an afternoon coding session.

**Check**  Verify the result against the same timestamped provider data and limits. Count incorrect decisions and extra calls.

**Skill guidance**  Estimate when capacity will return. Show assumptions and uncertainty.

C4 Scheduler & Lease · Health patrol & fleet admission · Registry [accounting](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/accounting.json), [orchestration](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/orchestration.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/concepts/headroom-dispatch.md) · [Dispatch and holds](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/capacity/view.ex#L3-L15) · [Account contract](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packages/aiur-contracts/src/capacity.generated.ts#L36-L62) · [Reservation fixture](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packages/aiur-contracts/fixtures/capacity.v1.json#L40-L60)

[Back to build order](README.md#build-order)

---

## BO-22

**Usage Ledger** · `group-usage` · `/aiur-usage ticket` · Wave 2 · Impact rank 21

Record token use once and calculate costs by model, run, project or retry.

**Integration prerequisites**  [BO-04](area-14.md#bo-04)
**Direct dependents**  [BO-25](area-07.md#bo-25)

Move the ticket read out of the web layer. Keep one repository-scoped ledger result for direct callers, budget tools and clients.

**Why group these capabilities**  Cost is a view of the same usage events. A single ledger preserves the provider’s original counters and makes the price source and attribution visible.

Ship Usage Ledger as a standalone package. Resolve ticket identity and compute totals here. CLI, MCP and an embeddable ticket panel use the same operation. Preserve cost coverage when rates are absent. Keep budget enforcement separate.

**Example**  Show what the initial implementation consumed and how much of the estimated cost came from review retries.

**Judgment and code** · 5/5 · Code

- **Agent**  Use /aiur-usage ticket to retrieve measured consumption by account, model, run or retry and show the coverage of each total.
- **Code**  Record each observation once, preserve provider token categories and calculate estimates using the selected rates and their versions.
- **Proposed change**  Keep measured tokens separate from calculated cost and admission decisions. A caller can inspect raw usage without a spend policy.
- **Native alternative**  Consume provider usage records by ID. Retire estimation where authoritative usage is complete and reconciliation prevents double counting.
- **MCP**  Return the ticket’s canonical token totals and cost coverage. Preserve missing, compacted and unavailable as different outcomes.
- **Risk**  Missing observations can be mistaken for success or zero cost.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/usage_ledger.ex#L35-L40)**  The usage ledger exposed separate results for an accepted record, a duplicate record and an error.

**Review checks**

- Compare with direct calculations on identical provider records, including retries, cached tokens and missing rates. Verify totals and time to a useful answer. Use the same ticket number in two repositories. Distinguish no record, compacted history and unavailable data. Compare totals without double counting. Keep reported and API-equivalent cost separate.
- Replay one cached-token record and change the rate table, verifying the estimated cost changes while measured tokens stay fixed.
- Replay sanitized OGM budget fixtures read-only. Attribute each event to the repository, initiative, account, window, attempt and run once. Show unattributed usage. Exclude estimated API-equivalent costs from cash totals.
- Replay 120,000 input tokens, a correction to 130,000 and a repeat. Report 130,000. Preserve decimal cost, currency, basis and token coverage through ingestion.
- Ship usage.ticket from this standalone package. Keep CLI, HTTP, TUI, MCP and the embeddable view optional to install. Compare semantic results through aiur ticket-usage <id> --json, GET /api/v1/:id/usage, aiur_ticket_usage, Ticket totals, Ticket usage panel against direct Rust or typed Node use. Test the view inside OGM without installing Dashboard.
- Use the same ticket number in two repositories. Distinguish no record, compacted history and unavailable data. Compare totals without double counting. Keep reported and API-equivalent cost separate.

### Token Usage · `token-usage`

Count input, output and cached tokens by run, model, account or project.

Read usage records from completed runs and group them by the question you want to answer. Preserve each provider’s breakdown so cached tokens are counted once. Flag missing readings to show how much of the work the totals actually cover. Resolve the repository and ticket to the stable ledger identity. Reuse grouped accounting. Keep totals, coverage and cost basis together. Request breakdowns separately when needed. Never add them to totals.

**Earlier evidence**  The ticket command and HTTP endpoint already return a common result. The CLI imports the web module that resolves the ticket. Existing analytics views cover runs and builds. A matching ticket widget still needs verification.

**Example**  Find which project consumed the most input tokens across two accounts last week.

**Check**  Verify the result against the same timestamped provider data and limits. Count incorrect decisions and extra calls.

**Skill guidance**  Reconcile provider records by account and run without counting an observation twice.

C9 Events & Experiments · Accounting & spend usage.ticket aiur ticket-usage <id> --json aiur_ticket_usage Ticket usage panel · Registry [accounting](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/accounting.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/guide/dashboard-and-telemetry.md#L268-L319) · [Ticket identity](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur_web/api/usage/ticket_usage.ex#L3-L18) · [Totals and breakdowns](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur_web/api/usage/ticket_usage.ex#L137-L187) · [Missing records](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur_web/api/usage_controller.ex#L1-L26) · [CLI calls web](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/src/lib/aiur/ticket_usage_cli.ex#L3-L36) · [HTTP controller](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/src/lib/aiur_web/api/usage_controller.ex#L1-L26) · [Ticket resolution](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/src/lib/aiur_web/api/usage/ticket_usage.ex#L3-L55) · [Shared accounting](https://github.com/aiur-team/aiur/blob/357f7724c1eb47319ac595c15ae6373b71350ed7/src/lib/aiur/usage/grouped_scopes.ex#L3-L25)

### Cost Attribution · `cost-attribution`

Estimate the cost of a task and trace it back to the runs that contributed.

Combine measured token usage with a chosen price list, then group the totals by task, model or repository. Show the rates and any missing measurements behind each estimate. Keep flat subscription charges separate so a reader can distinguish estimated usage value from actual payments.

**Earlier evidence**  A cost report exists under analytics. Some inputs depend on the source checkout.

**Example**  Compare the cost of the initial implementation with three rounds of review fixes.

**Check**  Verify the result against the same timestamped provider data and limits. Count incorrect decisions and extra calls.

**Skill guidance**  Assign measured consumption to a project and show any unallocated amount.

C9 Events & Experiments · Accounting & spend · Registry [accounting](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/accounting.json), [telemetry](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/telemetry.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/analytics/README.md#L70-L88)

[Back to build order](README.md#build-order)

---

## BO-25

**Spend Limits** · `spend-limits` · `/aiur-usage budget` · Wave 3 · Impact rank 23

Check a proposed run against a budget before committing more money.

**Integration prerequisites**  [BO-22](area-07.md#bo-22)
**Direct dependents**  [BO-24](area-07.md#bo-24)

Check a run against the remaining budget before committing spend. Recheck reservations when two clients compete for the same allowance.

Supply the budget period, spending so far and the expected cost of the next run. Return a decision with the amount remaining and the limit responsible for any pause. A caller can repeat the check with a smaller scope or a different model. Reserve allowance per initiative and account window, then settle by run ID. Preserve idle shares unless lending is explicitly allowed. Distinguish subscription units, tokens and cash. Hold automatic spending if a hard cap cannot be measured or enforced.

**Earlier evidence**  Aiur includes cost controls. An independent budget check is a proposed split.

**Example**  Pause an optional nightly analysis when it would exceed the project’s monthly budget.

**Skill guidance**  Check the requested reservation against the relevant account and project limits.

C9 Events & Experiments · Accounting & spend · Registry [accounting](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/accounting.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/reference/cli-operations.md)

**Judgment and code** · 5/5 · Code

- **Agent**  Use /aiur-usage budget to preview a reservation, show the binding limit and compare the remaining budget for alternative run sizes.
- **Code**  Reserve the amount atomically within the applicable budget and settle each reservation once, including runs without tickets.
- **Proposed change**  Keep a read-only estimate separate from authorization to spend and remove the need for a tracker identity to enforce limits.
- **Native alternative**  Accept native hard budgets when concurrent reservations across the relevant accounts cannot overspend. Keep a shared limit where scopes differ.
- **MCP**  Explain the applicable budget and remaining allowance for one scope. Changing a cap requires its own authority.
- **Risk**  Missing observations can be mistaken for success or zero cost.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/orchestrator/dispatch_policy/spend_cap.ex#L9-L18)**  The dispatch policy allowed an issue without a tracker identity to proceed without consulting the admission function.

**Review checks**

- Race two reservations for the last units, change the share, simulate a lost receipt, and settle once across a reset. Require one grant and no hidden credit fallback.
- Race two unticketed launches against one remaining allowance and verify a single reservation, even after the winning client retries.
- Reserve against the current initiative and account window atomically before remote admission. Replaying the same key returns the same reservation. Settle actuals once, reconcile uncertain stops, and reject over-cap, wrong-window or stale-revision requests.

[Back to build order](README.md#build-order)

---

## BO-24

[Route matrix](implementation/launch/PROVIDERS.md#what-v0-actually-routes) · Preserve the route and paying account when two transports can reach one model. [Google Neon](implementation/launch/PROVIDERS.md#select-neon-explicitly) uses the existing OpenRouter path. No new selection layer is required.

**Provider Selection** · `group-providers` · `/aiur-usage choose` · Wave 4 · Impact rank 25

Set model and account priority. Smart mode can use expiring quota to raise effort above a task’s minimum.

**Integration prerequisites**  [BO-23](area-07.md#bo-23), [BO-25](area-07.md#bo-25)
**Direct dependents**  [BO-77](area-14.md#bo-77)

Use capacity that would expire to raise effort only when budgets allow it. Never go below the task’s configured effort. Explicit model selection stays available.

**Why group these capabilities**  Show saved priority, current account order, configured effort and chosen effort together in Usage & capacity. Explain each change. The configured effort for each task is a hard minimum.

Provider Selection owns the decision. Smart mode may raise effort when the extra work fits within subscription quota forecast to expire unused. Quota Monitor supplies forecasts and Spend Limits enforces budgets. The same decision works standalone and in every client. Never let an effort boost consume another initiative’s protected share.

**Example**  A task requires medium effort. If unused quota will expire tonight and covers the extra cost, Smart can choose high. If the forecast changes, the task can run at medium, never low.

**Judgment and code** · 5/5 · Code

- **Agent**  Use /aiur-usage choose to compare eligible accounts and explain the selected model, original effort, effective effort and reason.
- **Code**  Enforce account and model pins, spending limits and the effort floor on every attempt, allowing increases only against verified surplus.
- **Proposed change**  Extend the existing ranking logic with an explicit effort check and keep automatic promotion out of agent prompts.
- **Native alternative**  Delegate optimization to a native router when it respects every task’s effort floor, account order and hard spending cap.
- **MCP**  Show policy-adjusted capacity only where the owner can account for reservations. A read does not reserve capacity or change effort.
- **Risk**  A partial launch or retry can leave an orphan process.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/accounts/smart.ex#L51-L68)**  The Smart ranker ordered accounts by class, then hours to reset for expiring accounts, preserving original order for ties.

**Review checks**

- Test a task with surplus, no surplus, stale readings and a model already at maximum effort. Fail any choice below the configured minimum, including retries and failover. If no eligible route meets the minimum, report the constraint. Check that concurrent tasks cannot spend the same surplus twice.
- Simulate expiring surplus, then stale readings and a retry, verifying effort returns to the configured minimum or waits if unavailable.
- Use only approved accounts and permitted effort. A boost requires forecast surplus after every reservation and protected share. Never lower the task floor, borrow paid credits implicitly or treat a login switch as a reset.

### Provider Selection · `provider-selection`

Choose an eligible account and decide whether expiring quota can fund higher effort.

The configured effort for each task is a hard minimum. Smart mode may raise effort when the extra work fits within subscription quota forecast to expire unused. Honor model and account pins, available effort levels and hard limits. Return the selected account, configured effort, effective effort and reason. Never rewrite the task’s settings.

**Earlier evidence**  In V0, setting agent.account_selection to smart ranks eligible accounts by projected usage at reset. The default is balance. Effort comes from separate routing settings. Raising effort with expiring quota is in scope for V1.

**Example**  A task requires medium effort. If unused quota will expire tonight and covers the extra cost, Smart can choose high. If the forecast changes, the task can run at medium, never low.

**Check**  Test a task with surplus, no surplus, stale readings and a model already at maximum effort. Fail any choice below the configured minimum, including retries and failover. If no eligible route meets the minimum, report the constraint. Check that concurrent tasks cannot spend the same surplus twice.

**Skill guidance**  Use the task’s resolved effort as the minimum on every attempt. Raise effort only against verified projected surplus. With missing or stale evidence, keep the configured effort. If it cannot be met, report why and wait.

C4 Scheduler & Lease · Health patrol fleet admission token model priority token priority account priority smart mode account_selection smart order expiring tokens expiration excess burn projected waste reset quota effort Agents & workspaces smart effort automatic effort higher effort minimum effort boost · Registry [accounting](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/accounting.json), [orchestration](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/orchestration.json), [harness-adapters](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/harness-adapters.json)

[Smart mode · Aiur #8684](https://github.com/aiur-team/aiur/issues/8684) · [Ranking · PR #8708](https://github.com/aiur-team/aiur/pull/8708) · [Effective order · PR #8784](https://github.com/aiur-team/aiur/pull/8784) · [Current ranker](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/accounts/smart.ex#L45-L112) · [Dispatch rules](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/website/docs-app/concepts/headroom-dispatch.md#L223-L270) · [Routing and effort](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/config/schema/agent.ex#L160-L172) · [Models panel · Aiur #8222](https://github.com/aiur-team/aiur/issues/8222) · [Usage settings · OGM #2158](https://github.com/its-everdred/open-game-maker/issues/2158)

### Provider Health · `provider-health`

Pause new work on a failing model provider and check when it recovers.

Combine failures across runs to spot a provider outage. After repeated failures, hold new requests for that provider and try a small recovery check. Other providers can keep taking work while the affected one recovers.

**Earlier evidence**  A provider-wide pause with recovery across tickets is proposed in the operations research.

**Example**  Keep work moving on a healthy provider while a second provider repeatedly times out.

**Check**  Verify the intended next action, deadline and terminal outcome. Count missed wakes, repeated work and unnecessary waits.

**Skill guidance**  Check provider availability and give the age and scope of any hold.

C4 Scheduler & Lease · Health patrol & fleet admission · Registry [orchestration](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/orchestration.json), [harness-adapters](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/harness-adapters.json)

[Source](https://github.com/its-everdred/open-game-maker/blob/24f6d0d9e7b2c28297ab3d48f44ec2b1e86aac58/docs/research/2026-12-15-aiur-improvements/aiur-research-brief-v2.md) · [aiur-run](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/.claude/skills/aiur-run/SKILL.md) · [first machine evidence](https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-12-15-aiur-improvements/meta-improve-synthesis.md#L68-L98)

[Back to build order](README.md#build-order)
