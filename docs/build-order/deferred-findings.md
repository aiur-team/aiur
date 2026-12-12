# Deferred Findings Ledger

Recording a finding preserves evidence; it does not activate work. These items
do not increase the Build Order remaining count, change its ETA, consume its
critical-path capacity, or prevent completion.

## DF-001 — Linear planning parity

- Severity: P2 separate capability
- Evidence: GitHub-first planning decision and issue
  [#1067](https://github.com/aiur-team/aiur/issues/1067)
- Affected component: Linear tracker/planning materialization
- Why non-blocking: Build Order v1 is explicitly GitHub-only.
- Future disposition: Human scopes a separate parity run after the current
  GitHub contracts are stable.

## DF-002 — Cross-repository and nested orders

- Severity: P3 product expansion
- Evidence: direct GitHub sub-issues support one parent, 100 direct children,
  and nesting; v1 requirements intentionally use one configured repository and
  direct children.
- Affected component: identity, provider, selector, publishing, graph layout
- Why non-blocking: no accepted v1 workflow requires cross-repository or more
  than 100 members.
- Future disposition: New requirements/planning run with multi-repository auth,
  hierarchy, and selector semantics.

## DF-003 — Dashboard graph editing

- Severity: P3 product/security expansion
- Evidence: prototype and accepted constraints make Build Order read-only.
- Affected component: GitHub membership/label/dependency mutations, auth, audit
- Why non-blocking: GitHub remains authoritative and v1 only observes it.
- Future disposition: Separate secure editing feature with confirmation,
  concurrency, rollback, audit, and relationship reconciliation.

## DF-004 — Webhook invalidation

- Severity: optimization
- Evidence: periodic/demand reconciliation is sufficient for v1; native
  `sub_issues`/dependency webhook invalidation could reduce freshness latency.
- Affected component: BuildOrderGitHubProjection
- Why non-blocking: polling remains authoritative and bounded.
- Future disposition: Measure latency/rate budget after production use, then
  authorize a bounded optimization ticket if warranted.

## DF-005 — Durable graph LKG across restart

- Severity: P3 reliability enhancement
- Evidence: v1 allows in-memory LKG with explicit unavailable state after
  daemon restart.
- Affected component: BO-003 projection persistence/migration
- Why non-blocking: restart uncertainty is truthful and accepted.
- Future disposition: Add durable snapshot only after measuring value and
  defining schema/privacy/upgrade behavior.

## DF-006 — Minimap and graph filtering

- Severity: optimization/product expansion
- Evidence: prototype constraints explicitly exclude minimap/filter-bar scope.
- Affected component: graph interaction and performance
- Why non-blocking: pan/zoom/fit, selection, diagnostics, and 100-node proof are
  sufficient v1 navigation.
- Future disposition: Test real Executor pain before adding controls.

## DF-007 — Opencode accounting surface

- Severity: P3 separate presentation
- Evidence: #132 proposes a context/cost row in the opencode side panel and
  chat header; the refreshed dashboard request does not include that TUI.
- Affected component: opencode session projection and pane rendering
- Why non-blocking: DASH-009 supersedes #132's durable storage/accounting
  substrate, while DASH-015 owns the requested dashboard surface.
- Future disposition: Narrow #132 to the TUI consumer after the shared ledger
  contract lands, then authorize it separately if still useful.

## DF-008 — Analytics redesign

- Severity: P3 product expansion
- Evidence: the refreshed prototype shows an Analytics placeholder, while
  production already has an authenticated durable telemetry report.
- Affected component: Analytics route/report/dashboard shell
- Why non-blocking: DASH-001 preserves current capability; no accepted request
  replaces it.
- Future disposition: Separate analytics requirements/design run.

## DF-009 — Restart continuation for remote workers

- Severity: P2 reliability
- Evidence: final adversarial review of anti-thrash PR #1179 at `5ce42f3e`.
- Affected component: startup dispatch provenance and remote session recovery
- Why non-blocking: the current run uses local Codex Sol/Terra workers, and
  #1179 now preserves completed/prior-work provenance for every in-daemon
  recycle and retry path.
- Future disposition: define a durable, host-independent prior-work receipt for
  active remote tickets before enabling remote-worker restart recovery.

## DF-010 — Dispatch-budget store repair UX

- Severity: P2 operability
- Evidence: #1179 intentionally fails every affected dispatch closed when its
  stable budget JSON is corrupt or unreadable.
- Affected component: durable dispatch-budget inspection and operator reset
- Why non-blocking: fail-closed prevents quota thrash and corruption is not
  present in the live run; manual repair or disabling the opt-in latch remains
  available.
- Future disposition: after live use, consider an authenticated diagnostic and
  explicit repair/reset command rather than silently deleting safety state.

## DF-011 — Temporary review-worktree garbage collection

- Severity: P2 operational optimization
- Evidence: at 23:54 PDT `/tmp` reached 100%; removing 40 positively clean,
  stale review/land worktrees recovered about 2.5 GB without touching live or
  dirty ticket state.
- Affected component: Executor review worktree lifecycle and capacity alerts
- Why non-blocking: the immediate saturation is contained and the main disk is
  healthy.
- Future disposition: collect recurrence evidence, then add bounded age/clean-
  state GC plus a pre-saturation alert; never auto-delete dirty or active trees.

## DF-012 — Control helper exits after a successful roster response

- Severity: P2 operator-efficiency bug
- Evidence: `aiurdev agents` printed the complete roster and
  `__AIUR_CONTROL_EXIT__:0`, but its helper process did not terminate before the
  ten-second launcher timeout; SIGTERM then produced an Elixir shutdown error
  and a misleading scheduler-saturation warning.
- Affected component: shared launcher control-RPC helper lifecycle
- Why non-blocking: the target daemon stayed alive, later control responses and
  tracker dispatch continued, and logs/process inspection provide a safe
  monitoring fallback.
- Future disposition: reproduce after the recovery restart, then make the
  helper exit immediately after the framed success marker and distinguish a
  target RPC timeout from helper-shutdown latency.

## DF-013 — DASH-015 provider-meter browser proof red and unwired

- Severity: P1 dashboard-accessibility candidate — escalated to the Executor for
  a blocker-vs-defer routing decision (surfaced by the DASH-033 parity capstone).
- Evidence: `src/browser/tests/provider_meters.browser.spec.mjs` (landed with
  DASH-015 #1263) fails on a clean `develop` — an axe `color-contrast` violation
  (meter text 3.05:1, `#676b74` on `#1e2025`, below WCAG AA 4.5:1) and a
  strict-mode locator matching two `<time>` elements (spec line ~42). The spec
  was also never added to the `npm test` chain in `src/browser/package.json`, so
  the browser CI job never ran it. Repro: `cd src/browser && node
  scripts/run-browser-tests.mjs tests/provider_meters.browser.spec.mjs`.
- Affected component: `AiurWeb.OperatorControlCenter.ProviderMeters` (DASH-015)
  and its browser spec + harness wiring.
- Why routed, not fixed here: the DASH-033 capstone proves composition and does
  not reopen a prerequisite; per its contract, review findings default to
  contained rework in the owning prerequisite (DASH-015). Wiring the red spec
  into CI was intentionally not done — it would break the gate before the fix.
- Future disposition: DASH-015 fixes the dark-theme contrast token and the
  `time` locator, then wires `test:provider-meters` into the aggregate
  `npm test` chain so the proof is enforced.

## DF-014 — Stream Deck key-grid alignment between modes

- Severity: P3 cosmetic layout finding.
- Evidence: the Executor's MP-R6 live run on 2026-10-18 observed the Logs and
  Commands key blocks about 40 px right of grid mode. The observation and
  capture paths are recorded in [#5181](https://github.com/aiur-team/aiur/issues/5181).
- Affected component: dashboard `/streamdeck` mode layout.
- Why deferred: this cosmetic observation does not invalidate the automated
  anchor or visual-contract checks. The single-event Logs gap in #5181 is
  separately still open and does not become deferred through this entry.
- Future disposition: compare mode positions using #5181's captures and add
  the requested browser layout assertion when correcting the alignment.

## DF-015 — MP-R4 research fact-sheet links lost

- Severity: P2 research continuity finding, observed 2026-10-29 in #3449.
- Evidence: at `747e862971c29f28eec311fb6cdb52154f47b092`, the research pack
  lacks `bucket-1-refactor/MP-R4/plan.md` and `context-and-decisions.md`.
  The current MP-N4 plan contains only its later post-refactor refresh, with
  no link to MP-R4 §4. The historical MP-R4 acceptance criterion 4 is unproven.
- Affected component: mobile/platform research pack, coordinator handoff.
- Why deferred: the shipped ingress documentation is present; this gap affects
  research traceability rather than runtime behavior. No live acceptance pass
  is inferred from that distinction.
- Future disposition: the research coordinator should restore stable links
  to the fact sheet at revision
  `6732f5f9f448b1857a9643993849635f85321e19`, or explicitly supersede that
  handoff in the current MP-N4 plan. See the dated MP-R4 acceptance report.

## DF-016 — MP-R1 historical ratchet criterion needs reconciliation

- Severity: P2 acceptance-documentation debt.
- Evidence: #3342's 2026-10-26 census found raw allowlist rows increased in
  #4021 (586 → 589), #4409 (573 → 577), and #5026 (521 → 545).
  Their diffs carry explicit MP-R1-C9 extraction reasons. Initial checker
  bootstrap PRs #3530 and #3578 also introduced new rule baselines.
- Affected component: MP-R1 plan §7 criterion 3 and component-checker policy.
- Why deferred: the current full checker passes; ticket-reasoned exceptions
  are supported by the current policy. Raw allowance rows are not reference
  occurrences, and no new runtime failure was observed. A current green
  checker does not establish the plan's stricter historical monotonic claim.
- Future disposition: reconcile criterion 3 with reviewed extraction exceptions
  and retain the dated [acceptance evidence](../research/aiur-mobile-and-platform/acceptance/MP-R1/README.md).

## DF-018 — Harness boundary exceeds the in-tree target

- Severity: P2 architecture debt, observed on 2026-12-12 for #3485.
- Evidence: the component promotion report found 44 live keys at main
  `c0fff33ba1b175a4dd65a3fec7087fb108d3ef71`; C4-T03 recorded a target of
  at most 40. The component checker itself passed.
- Affected component: harness-adapters and its inbound consumers.
- Why deferred: physical promotion is already a no-go; this census is not a
  newly observed runtime failure. The extra outward keys include the daemon
  publication boundary and must not be removed merely to improve the count.
- Future disposition: remove real dependencies and repeat the promotion
  scorecard before proposing a physical package. See the dated
  [MP-R7 acceptance record](../research/aiur-mobile-and-platform/bucket-1-refactor/MP-R7/acceptance.md#recheck-on-2026-12-12).

## DF-019 — Operator message held during a workspace hook

- Severity: P2 delivery and visibility observation.
- Evidence: during the 2026-12-10 foreground smoke, a message held during
  `before_run` was marked `unreadable_timeout`; the eventual reply appeared in
  the log but not in the chat pane. See the
  [Executor capture](https://github.com/aiur-team/aiur/issues/3485#issuecomment-7598832468).
- Affected component: lifecycle fence and TUI chat projection.
- Why deferred: this is an earlier observation; its status at the 2026-12-12
  recheck SHA has not been established without a new foreground run.
- Future disposition: reproduce through the TUI on current main and trace the
  fence release and rendered reply before choosing a fix.

## DF-020 — Chat accepts a message after a worker exits

- Severity: P3 delivery-feedback observation.
- Evidence: the same [foreground smoke](https://github.com/aiur-team/aiur/issues/3485#issuecomment-7598832468)
  accepted a message after exit without showing that it was undelivered; it
  remained queued until the next dispatch.
- Affected component: TUI chat input and worker lifecycle projection.
- Why deferred: this earlier observation has not been retested on the
  2026-12-12 recheck SHA.
- Future disposition: reproduce on current main and make the pending state
  clear to the operator if the behavior persists.
