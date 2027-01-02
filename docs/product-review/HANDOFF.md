# Aiur V1 product review handoff

**[January 2 · Owner decisions and engineering handoff](2027-01-02-v1-research-handoff.md).** Start here. Return the owner-only checklist first. Reconcile the backlog, then prove outside pickup while delegating live Runner recovery in parallel. Monday is a progress report. The design preview and functional implementation have separate approvals. Use the linked brief for the updated testing direction, remaining holds and response format.

## Prior review context

**[December 31 research follow-up — full factory integration and parallel verification](2026-12-31-v1-research-handoff.md).** Trace the docs walkthrough against the dependency graph and installed callers, prioritize practical OGM validation, and give the additional agent stable rules to verify. Return a refreshed January 4 forecast and an answer with evidence, remaining work and ownership for each follow-up. Runner remained open at that checkpoint.

**[December 30 research handoff — readiness, recovery and the January 4 forecast](2026-12-30-v1-readiness-handoff.md).** Start with the three milestone estimates, reconcile missing tickets and test one complete workflow. The brief includes all ten discussion topics and the requested report to the owner.

**Earlier discussion · [OpenGameMaker merge research](components/merge.md).** The reviewer asked why branches repeatedly chase main at 6–15 PRs per hour and how Google and Anthropic cope. See the linked evidence, limits and proposed tests. First clarify which process requests branch refreshes. Public core rules showed no native queue requirement despite merge_group support in CI. BO-11 #9100–#9103 and integration/LANDING.md already cover much of the proposed response. Do not infer a particular service is active solely from source. No changes to the pipeline or sign-offs.

**January 2 · [Runner](components/runner.md) and [Merge](components/merge.md) received product-design sign-off.** Keep the [live recovery check](https://github.com/aiur-team/aiur/issues/9064) and [merge refresh investigation](components/merge.md) open. Engineering acceptance requires observed results. Older notes below reflect their original dates.

## Site-wide component naming

Use the [same single-word component names](components/docs.md#single-word-component-names) throughout the site. Start with the homepage factory demo, where the reviewer spotted older two-word labels. Compare against all 44 group names in main’s website/public/directory.json.

## Homepage navigation

[Keep all five stage labels visible](components/docs.md#homepage-stage-labels) at every resolution. Understand, Plan, Build, Review and Ship must remain readable in the vertical navigation, including at narrow widths.

## Research priority · Documentation across all 44 cards

**[Read the docs brief and Runner lifecycle example](components/docs.md).** Keep the homepage diagrams concise. Review every group’s docs card and replace repeated overviews with a deeper explanation of the parts, decisions, state ownership and failure paths. The reviewer suspects widespread duplication. Confirm coverage during research. Start with Runner BO-01 and BO-20, then adapt the format to each group. See BO-56 #9272, #9273 and #9275. [Connector quality](components/docs.md#connector-quality-across-screen-sizes) applies to both homepage and detailed diagrams at all supported widths. Check the Runner Agent border near Workspace and Your app. This is a research handoff while Runner remains open.

## How to use this handoff

File findings under the product area responsible for the outcome, wherever the conversation began. Link to the original discussion and [component sources](README.md). Preserve one chronological record per component following [RECORD.md](RECORD.md). Update affected areas when a later decision or spec revision changes the answer.

The reviewer is sharing experience and product goals. Check the existing design first. Keep what fits and explain any gap. Implementation choices belong to the researcher. Examples and preferences do not authorize implementation, trials, activation or sign-off. Review against [latest V1](https://github.com/aiur-team/aiur/blob/v1/V1.md). Latest comparison here used c2f6c95. The preview returned 401, so the review used main’s directory and V1 guides.

## Planning and ticket ownership

- [Intake](README.md#intake) and [Tickets](README.md#tickets) · [When a quick fix grows](components/runner.md#review-25). The reviewer wants unfinished work to remain discoverable without an issue for every edit. Consider BO-08 #9088–#9091 when work outlives a session. Reuse an existing issue where possible. A mandatory prompt risks slowing agents. No automatic conversion policy chosen.
- [Fleet](README.md#fleet) and [Executor](README.md#executor) · [Visibility](components/runner.md#review-24) and [delegation](components/runner.md#review-03). BO-39 #9207–#9208 reports observed activity. Missing coverage cannot establish absence. BO-78 #9344–#9346 is optional. The lead decides what to delegate. BO-03 #9069 controls ownership.

## Review feedback and communication

- [Request](README.md#request), [Chat](README.md#chat) and [Listeners](README.md#listeners) · [Screenshot example](components/runner.md#review-29). Keep the original review decision scoped to BO-15 #9117. Route unrelated feedback through Intake to the right ticket and notify its owner once. Check BO-07 #9085 and BO-50 #9253–#9254 for safe updates and evidence of receipt. The end-to-end behavior remains unverified.

## Roles and skill delivery

- [Priorities](README.md#priorities), [Skills](README.md#skills) and [Runner](README.md#runner) · [Role pickup](components/runner.md#review-28). BO-40 #9211 preserves role assignments. BO-41 provides content and BO-01 #9062 checks required delivery before work. Assess how a new specialty is recognized mid-session even when the ticket stays the same. See AGENT-ROLES.md and implementation/launch/ROLES.md.
- [Discovery](components/runner.md#review-14). BO-20 #9134–#9135 can inspect available operations without launching an agent. Clarify this distinction on the Runner card. The repeated verb in /aiur-agent-run run is a [minor naming concern](components/runner.md#review-13).

## Execution and recovery

- [Runner](README.md#runner) and [Gateway](README.md#gateway) · [Reservation](components/runner.md#review-23) and [lost contact](components/runner.md#review-10). BO-01 #9061–#9063 keeps direct attempts local. Coordinated attempts need a shared record. GitHub-backed ownership is a candidate. BO-38 #9205 and BO-09 #9093/#9095 reconcile before replacement. Expiry alone cannot resolve an unknown start. Review prolonged uncertainty under integration/COORDINATION.md.
- [Workspaces](README.md#workspaces) and [Models](README.md#models) · [Recovery decision](components/runner.md#review-11). Prefer frequent branch pushes and accept limited rework after safe takeover. Skip workspace synchronization. The current code role includes milestone pushes. Preserve unpublished files under BO-26 #9158. [Account switching](components/runner.md#review-09) does not change the work key or transfer private sessions. BO-79 remains optional under BO-24.
- [Healthy overruns](components/runner.md#review-17). Avoid rushed delivery and restart loops. The newer BO-01 cloud fixture shows remaining time at entry and resume. What happens when the estimate was too low still warrants review.

## Budget and usage

- [Budget](README.md#budget) · [Spend grants](components/runner.md#review-34). BO-25 #9152–#9155 owns the reservation. BO-01 #9061 checks it before launch. A subscription may permit extra charges. Strict included-only unattended runs require evidence overages are disabled or otherwise impossible. [Worker awareness](components/runner.md#review-35). ROLES.md instructs leads to share limits. BO-01 #9062 does not explicitly guarantee a live remaining spend display. No spending preferences selected.

## Architecture and verification

- [Design preferences](components/runner.md#review-05). Favor functional design where practical, keep facts with their owners and derive progress. Prefer GitHub for shared ticket history. [Language boundaries](components/runner.md#review-20) need a clear purpose. BO-13 owns process-tree cleanup. No second Runner backend language required by current evidence.
- [Tests](README.md#tests) · [Reviewer direction](components/runner.md#review-22). Design every component for formal verification while keeping proof execution optional. Support other repositories too. Compare V1.md, integration/METHODS.md, ASSURANCE.md and VERIFICATION.md with [Runner recovery research](components/runner.md#review-21). The 20 conditional choices and 58 direct checks describe methods, not proof coverage. Explain how a checked model relates to actual implementation.

## Product and factory improvement

- [Context and process overhead](components/runner.md#review-36). The reviewer wants the improvement loop to catch needless token consumption within conversations. Build on BO-42 #9220/#9222 and BO-19 #9132. Compare total tokens per verified outcome, including retries and review overhead.

- [Workflows](README.md#workflows), [Analytics](README.md#analytics), [History](README.md#history) and [Optimize](README.md#optimize) · [Problem](components/runner.md#review-30) and [proposed approach](components/runner.md#review-31). The reviewer supports inexpensive signals, sampling apparently successful runs and investigating credible deviations from product goals or factory rules. Consider extending BO-19 #9132 using BO-33 #9187 and authorized evidence under BO-51 #9255. Compare missed feedback, false alarms, token cost and recurrence after an approved improvement. See integration/OPTIMIZE.md. No monitoring authorized.

## Session continuity

Keep the terminal interface last and Phone and Watch on hold. Use the [cloud study](https://github.com/aiur-team/aiur/blob/v1/docs/research/2026-12-15-aiur-v1-component-review/implementation/launch/CLOUD.md) for subscription eligibility and evidence limits. On pause share the verified remote revision and permalinks. Moving on never implies approval.
