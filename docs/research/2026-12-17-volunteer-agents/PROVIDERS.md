# Which providers can support a donor listener?

**17 December 2026 · Feasibility review.** I checked the linked public specifications, help articles and terms against [Aiur's existing headroom checks](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/accounts/usage_floor.ex#L12-L30). No account was connected and no inference was purchased. These are design recommendations. Availability varies by plan, region, organization and client release.

**Give the project a contribution. Keep the account with the donor.** The listener chooses from authorized work. The project receives a patch or other result. It cannot direct arbitrary prompts at the account, acquire an entitlement, borrow a login or choose a billing route. Scheduling and quota features alone do not authorize this use.

## Local checks

**22 December 2026.** [Donor instructions](https://github.com/aiur-team/aiur/blob/v1/components/donate/USAGE.md) use the official local client and [a small calculator](https://github.com/aiur-team/aiur/blob/v1/components/donate/allowance.mjs). Use a trusted local source authorized at setup or donor-supplied data for fresh UTC readings, all applicable limits, prior donations per pool and confirmed absence of paid fallback. No background polling, session purchase or provider account access by the project.

| Native client | Check locally | Limits |
| --- | --- | --- |
| Codex | Check [`/status`](https://developers.openai.com/codex/cli/slash-commands.md), plan usage, [every relevant window](https://help.openai.com/articles/20001625) and [existing credits](https://help.openai.com/articles/12642688). | Model and session token counts alone cannot establish remaining weekly allowance. Existing credits can be spent even with auto-reload off. |
| Claude Code | Check [`/usage`](https://code.claude.com/docs/en/costs#when-the-usage-request-fails), model-specific limits and [spendable credits](https://support.claude.com/en/articles/12429409-manage-usage-credits-for-paid-claude-plans). | “Showing last-known usage” may reflect data up to an hour old. Wait until the indicated retry time and press `r`. Never send a paid turn to refresh a meter. |

For an ineligible model, the donor may choose the exact current ID in the native picker or open an interactive [`codex -m MODEL_ID`](https://developers.openai.com/codex/models.md) or [`claude --model MODEL_ID`](https://code.claude.com/docs/en/cli-reference) session. Recheck the new session and billing route against the standing authorization. The helper never launches or substitutes a session. A previous session check is insufficient.

Use the [staged preview](../../spec/volunteer-agents.md#staged-allowance). A local [calendar display alert](https://www.rfc-editor.org/rfc/rfc5545#section-3.6.6) is an optional reminder at the next stage or earlier reset. The donor must import it themselves. A [scheduled Claude loop](https://code.claude.com/docs/en/scheduled-tasks) can consume turns, so avoid using it to check spare usage.

The remaining provider comparisons are research options. They do not enable any other provider, authorize automatic launches or supply a guaranteed percentage reserve.

## Choose the first experiment

| Route | Strongest documented signal | Limit that still matters | First test |
| --- | --- | --- | --- |
| [ChatGPT plan in a connected app](#chatgpt-plan-in-a-connected-app) | User can set a weekly percentage cap for the app and prevent use of credits | App cap, overall headroom and reset time are different facts | Walk through a dedicated app with a 10% cap. Verify effective settings before enabling automatic work. |
| [Native Codex](#native-codex) | Active window percentages, upcoming resets and model inventory | Work can outlive the limit and purchased credits can be used | Notify the donor. Check a model substitution and an early reset with recordings or fixtures. |
| [Google Antigravity CLI](#google-antigravity-cli) | Official unattended quota command, per-group resets and a switch to disable credit use | Entitlement pooling is prohibited. A reading does not reserve capacity. | Best read-only listener experiment. Verify the actual client and billing mode. |
| [Claude Code](#claude-code) | Documented session signals and per-model usage | Telemetry can require a response. Product integration and automation have separate restrictions. | Explain spare capacity during normal work. Skip unattended subscription dispatch. |
| [Metered APIs and Gemini CLI](#metered-apis-and-gemini-cli) | Rate headers, request counts or paid spend controls | Throughput, daily requests and dollars have different units | Keep paid sponsorship separate and off. |
| [Local models](#local-models) | Local model digest, token counters and host resource controls | A machine can still cost money or be unavailable | After the report-only pilot, test a donor-controlled local model with no paid fallback. |

In the final 48 hours, show the tightest limit and explain the 30% reserve in provider units. If the donor constraints or model cannot be verified, name the missing condition. Offer a reminder only for an observable trigger. Otherwise offer manual inspection. Never switch the donor to a different plan or model.

## ChatGPT plan in a connected app

The closest match to a **provider-enforced weekly donation ceiling** is [Sign in with ChatGPT](https://developers.openai.com/codex/sign-in-with-chatgpt). Identity and permission to use a ChatGPT plan are separate choices. [The open-source integration](https://developers.openai.com/siwc/token-sharing-open-source) describes locally hosted apps. Paid and remotely hosted offerings have a separate intake path. Confirm eligibility of this specific use before launch.

For a participating app on an eligible personal plan, [OpenAI's help article](https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites) describes a practical setup.

1. On the donor's device, name the connected app and the account paying for work. Explain which requests consume plan usage. Bind project scope at setup. Give the donor a [Manage usage](https://chatgpt.com/settings/usage) link as specified in [OpenAI's UI guidance](https://developers.openai.com/siwc/ui-ux-guidelines).
2. In **Settings → Usage → App limits**, the donor might choose **10%**. This caps the app's share of the **whole weekly allowance**. It sets aside nothing. At 93% overall usage, at most 7% remains before considering other windows or a personal buffer.
3. An app limit **below 100% prevents credit use for that app** on the documented personal plans. Leave the global app-credit switch alone. On Business Standard or Premium, a 50% app limit on a 20% workspace share allows up to 10% of included usage. Exclude credits-only seats.
4. Reuse the same authorized registration across the donor's own hosts for that workspace so they share the app cap. Use distinct host identities. Different projects still compete within the same cap. A cap shared with a regular coding tool also constrains personal work. Explain this at setup.
5. Let the donor stop locally and disconnect the app under **Settings → Security and login → Sign in with ChatGPT**. Stopping future work cannot reclaim spent allowance.

**Open question.** The public integration pages reviewed do not demonstrate that a connected app can read back its effective cap, the credit switch, the remaining weekly share and the next reset before each run. A previous user confirmation is insufficient for an unattended spending guarantee. Do not infer these values from a different Codex sign-in.

[Preview limitations](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations) exclude `max_output_tokens`, `max_tool_calls` and `background` on this route. An app cap cannot enforce an exact per-attempt token maximum. A [stream can fail after starting](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference). Keep the charge unresolved until final evidence arrives.

On [a usage-limit error](https://developers.openai.com/siwc/token-sharing-open-source/errors-and-recovery), stop and link to usage settings. An app-specific ceiling can trigger it. Do not predict the reset from the error or switch to API billing. If usage is temporarily unavailable, retry only the status check with bounded backoff.

## Native Codex

An optional future read-only adapter can use [`codex app-server`](https://developers.openai.com/codex/app-server.md) over default stdio. Send `initialize` with client metadata, wait for success, send `initialized`, then `account/read` with `refreshToken: false` and `account/rateLimits/read`. No thread or turn required. Keep account information and raw responses local. The [response schema](https://github.com/openai/codex/blob/83989ee4b8820d7543ccec98ecae70ff6c56ebbd/codex-rs/app-server-protocol/schema/typescript/v2/GetAccountRateLimitsResponse.ts) treats `ordinaryUsageAllowed: null` as unavailable. Even `true` cannot bound the next charge.


[Codex app-server](https://developers.openai.com/codex/app-server/) documents `account/rateLimits/read` and `account/rateLimits/updated`. Use the multi-bucket `rateLimitsByLimitId` view when available. Record the applicable bucket, `usedPercent`, `windowDurationMins` and `resetsAt` in Unix seconds. The legacy `rateLimits` view can omit other limits. `account/usage/read` gives historical activity.

[Plan limits](https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan) can be shared with ChatGPT. Shared Plus and Business Standard have five-hour and weekly limits. Pro and Business Premium can have only a weekly limit. Additional model limits may apply. A reset can change the weekly date. Use the provider's current schedule. Never consume a banked reset to start another contribution.

An active turn can finish beyond a limit. [Eligible subsequent requests can automatically use purchased credits](https://developers.openai.com/codex/pricing/). The connected-app percentage control above has a different scope. Never claim it protects a first-party Codex run.

[Non-interactive Codex](https://developers.openai.com/codex/noninteractive/) supports scripts. [Native app-server authentication](https://developers.openai.com/codex/app-server/) excludes commercial and hosted use. [Individual terms](https://openai.com/policies/terms-of-use/) restrict account sharing and automated extraction. [Business terms](https://openai.com/policies/services-agreement/) prohibit account resale and shared individual logins. Confirm permission for recurring public work.

### What Astra means

The local helper uses the family list in [project.json](https://github.com/aiur-team/aiur/blob/v1/components/donate/project.json), resolving the current exact release from the vendor catalog. Family-specific issue labels below describe a possible integration only.

[Aiur already recognizes](https://github.com/aiur-team/aiur/blob/main/website/docs-app/concepts/ticket-lifecycle.md#model-labels) `model:astra` and `model:codex-astra`. The former is a family name. The latter selects a backend as well. [Current Codex examples](https://developers.openai.com/codex/models) include `gpt-6.3-astra`. The [older Aiur test catalogue](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/test/aiur/coding_agent/model_label_test.exs#L18-L62) is fixture data.

- Intersect the signed task's requirements with the donor's permitted releases and a complete, fresh `model/list` for the selected account and provider. Resolve a single exact ID and effort before claiming. A family configured to follow latest resolves a fresh release at the next eligibility check. A pinned grant cannot change release during an attempt. An ambiguous family, missing capability or stale inventory means skip.
- Record the requested release and observed execution evidence separately. Codex can emit `model/rerouted` with origin, destination and reason. Check every turn and child. If substitutions are forbidden, refuse conflicting results and stop follow-up work. Count any usage already incurred.
- A CLI flag, absence of a reroute event or a donor-written receipt cannot prove model provenance to a project. If the policy requires proof before spend, decline any route unable to guarantee it. If acceptance requires independently verifiable proof, require that proof or mark the result unverified.

## Google Antigravity CLI

[Gemini CLI's own page](https://geminicli.com/docs/resources/quota-and-pricing/) directs unpaid and Google One users to Antigravity from June 2026. Avoid relying on legacy free-tier numbers. [Current personal plans](https://antigravity.google/docs/plans/) describe weekly quotas, with five-hour limits also applying on paid Pro and Ultra. Quota cost varies by work.

[Antigravity CLI 1.5.22 and later](https://antigravity.google/docs/cli/commands/usage/) documents `agy usage --json` for scripts without starting an interactive session. It reports remaining capacity by model group and reset. This command is unavailable with Gemini API key authentication. The [status line](https://antigravity.google/docs/cli/statusline/) supplies `remaining_fraction` or `remaining_amount` and reset data. Verify each schema separately.

The [CLI reference](https://antigravity.google/docs/cli/reference/) documents `useG1Credits`. With [AI credits off](https://antigravity.google/docs/cli/credits/) the personal plan should stop at the baseline quota. Verify the effective value and billing route without editing the donor's global settings. [Headless mode](https://antigravity.google/docs/cli/headless/) rejects unknown model names. Its start event describes requested configuration. Its result includes usage counts.

[Google's terms](https://antigravity.google/terms/) explicitly permit the unmodified harness in headless mode and prohibit raw inference proxies and pooling, sharing or reselling individual entitlements. A project must have no way to drive a donor's account remotely. Verify the proposed donor-controlled workflow is within scope. Reject centralized account aggregation.

## Claude Code

[Claude Code's status line](https://code.claude.com/docs/en/statusline) can report `rate_limits.five_hour` and `rate_limits.seven_day` with `used_percentage` on a 0–100 scale and `resets_at` in Unix seconds. These can be absent until after an API response. Avoid generating work just to obtain a reading. A context window is a separate measure.

[The Agent SDK](https://code.claude.com/docs/en/agent-sdk/python) documents `RateLimitEvent` with optional `utilization` on a **0–1** scale and an optional reset. `usage` for the top-level loop excludes nested work. `model_usage` covers the wider query pipeline and is cumulative in streaming input mode. Use the latest complete total for that scope. Never sum successive cumulative snapshots.

[Subscription guidance](https://support.claude.com/en/articles/11145838-using-claude-code-with-your-pro-or-max-plan) describes shared limits and potential family-specific weekly limits. Subscription credits, Console billing and automatic reload are different settings. The [CLI's `--max-budget-usd`](https://code.claude.com/docs/en/cli-reference) uses an estimate that can overshoot. It is unsuited to guaranteeing zero expense.

[Consumer terms](https://www.anthropic.com/legal/consumer-terms) restrict automated use unless specifically permitted or via an Anthropic API key. [Claude Code integration terms](https://code.claude.com/docs/en/legal-and-compliance) distinguish a user's own sign-in to the unmodified binary from routing end-user requests through consumer subscriptions. Never collect, relay or pool a subscriber's credentials.

Prefer passive guidance within a supported donor-owned session. Leave unattended subscription work unavailable pending explicit evidence for the intended integration. A donor-funded API contract would be a separate, potentially billable choice.

## Metered APIs and Gemini CLI

- **OpenAI API.** [Rate-limit headers](https://developers.openai.com/api/docs/guides/rate-limits) include remaining throughput and reset intervals. Available throughput may be billable. [Project spend limits](https://help.openai.com/en/articles/9186755-managing-projects-in-the-api-platform) can monitor only or enforce. Even enforced limits may overrun while changes take effect.
- **Gemini Developer API.** [Requests per day](https://ai.google.dev/gemini-api/docs/rate-limits) reset at midnight Pacific time per project. Account for daylight saving and all project clients. [Experimental project spend caps](https://ai.google.dev/gemini-api/docs/billing#project-spend-caps) can lag by about ten minutes.
- **Gemini Code Assist.** [Agent mode and Gemini CLI](https://docs.cloud.google.com/gemini/docs/quotas) share daily user requests across model families. One prompt may make many requests. [Headless CLI statistics](https://geminicli.com/docs/cli/headless/) are retrospective. Never derive the remaining shared allowance from a local transcript.

A daily request allowance cannot satisfy a donor's weekly percentage rule without a new choice of schedule and unit. A separate sponsor must explicitly authorize any paid path. Never spend trial credits, purchase extra usage or opt into paid overflow as an implicit fallback.

## Local models

A local donor can contribute time on a specific machine without an expiring subscription. For example, [Ollama's local-only mode](https://docs.ollama.com/faq) disables its cloud models and web search. Check the effective mode and a preinstalled, licensed [model digest](https://docs.ollama.com/api/tags) before launch. Enforce network and resource controls outside the model process.

Choose a local duration and maximum steps. Bound individual generations with [`num_predict`](https://docs.ollama.com/modelfile) and read [prompt and generation counts](https://docs.ollama.com/api/generate) at completion. Stop on donor activity, cancellation, host pressure or a model change. Electricity and equipment still have a cost. A local model cannot fill an Astra-only ticket.

## What the listener must prove

Keep this evidence private on the donor's device. Share only the minimal result the project needs. Never forward the full status-line JSON, account information or local paths.

| Independent fact | Reject an unsafe inference |
| --- | --- |
| Correct user, workspace, billing path, model group and applicable windows | A label, a cached model list or a zero credit balance proves none of these. |
| Unit, direction, freshness, expiration and scope | 0.72 used, 72% used and 0.72 remaining must yield 28%, 28% and 72% remaining, respectively. A count remains a count. |
| Effective maximum, reserve and automation permission | A donor's cap may be stricter than the provider's. Use the stricter one. Without a verified bound, offer only a clearly identified estimate or reminder. |
| Donor consumption across projects and machines | Reconcile active grants and unresolved usage before starting more work. If no shared authority exists, restrict automatic work to one host. |
| Current reset and final result | A wall clock passing a predicted reset does not replenish the budget. Require a fresh reading in the new window. Keep failures, cancellations and interrupted attempts in accounting. |

### Existing Aiur pitfalls

The original [Codex normalization](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/codex_prober.ex#L211-L226) takes only `rateLimits.primary` and `secondary`. The [ordinary dispatch floor](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/accounts/usage_floor.ex#L81-L93) intentionally ignores missing, stale or already limited readings. Other gates handle exhaustion. The [floor gate](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/coding_agent/usage_floor_gate.ex#L15-L28) does not stop an active run. Preserve those semantics for regular work. A positive volunteer decision needs additional evidence.

For V1 reuse the [multi-bucket parsing](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/codex/rate_limit_adapter.ex#L113-L137) and validate each applicable window independently. The [Claude adapter](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/src/lib/aiur/claude/usage_api.ex#L35-L54) keeps weekly and short windows distinct. Retain that distinction and provider backoff. Never copy direct credential reads, session refresh turns or stale fallback into Donate.

### Smallest falsification test

Use recorded public examples or synthetic readings. Do not send a model request. First verify that both the credit restriction and every relevant window can be read through the same authorized integration before work begins. If either is unavailable, the experiment has disproved that adapter's unattended mode.

1. Simulate a plan with only a weekly window, then one with a hidden exhausted family bucket. The first may qualify if its scope is complete. The second must stop.
2. Share one donor across two projects. Change the cap, disable consent, exhaust a second window and move the reset during separate replays. No new work may start on stale authorization.
3. Deliver a terminal error after partial output, reroute a child and disconnect mid-turn. The interface must distinguish an unverified result and unknown usage from success and zero cost.
4. Repeat with local-only capacity. Disconnect the network, exclude paid routes and require a missing model. Skip that ticket while leaving eligible local work available.

Reassess before enabling a provider and after changes to terms, billing, meter schema or model routing. A documented feature is evidence for a test. Only a verified adapter and the donor's current consent can authorize dispatch.
