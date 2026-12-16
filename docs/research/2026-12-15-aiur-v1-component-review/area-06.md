# Code & releases

[Review instructions](README.md) · [Common checks](DESIGN.md#common-checks) · [Registry map](REGISTRY.md)

These are draft boundaries. Evidence describes the cited revision. The checks are proposals for future verification.

- [BO-17 · Repository Events](area-06.md#bo-17)
- [BO-14 · Review Policy](area-06.md#bo-14)
- [BO-06 · Main Branch Health](area-06.md#bo-06)
- [BO-10 · PR Evidence Check](area-06.md#bo-10)
- [BO-11 · Merge Queue](area-06.md#bo-11)
- [BO-34 · CI Diagnosis](area-06.md#bo-34)
- [BO-43 · Release Automation](area-06.md#bo-43)
- [BO-57 · Release Manager](area-06.md#bo-57)

## BO-17

**Repository Events** · `repository-mirror` · `/aiur-tracker events` · Wave 3 · Impact rank 17

Turn webhooks and catch-up reads into one stream of repository changes.

**Integration prerequisites**  [BO-02](area-13.md#bo-02), [BO-16](area-09.md#bo-16)
**Direct dependents**  [BO-77](area-14.md#bo-77)

Combine webhook delivery and catch-up reads. Recover missed GitHub events without replaying every notification or polling from every client.

Translate a comment, review, push or check result into a stable record once. Match webhook deliveries and polling observations by their source identity and revision, so a genuine edit still counts. Pass a record to a callback or the Message Bus. Offer cached repository observations without requiring a factory.

**Earlier evidence**  Aiur already shares comment deduplication and reads GitHub checks and commit statuses. The webhook and poller still build parallel event shapes. A direct CircleCI connector was not verified.

**Example**  A review comment arrives by webhook, then appears in polling. Deliver it once. Let a later edit reach the worker again.

**Skill guidance**  Reconcile a webhook or poll against the last observed revision before emitting changes.

C2 Mirror · Repository Mirror GitHub listeners webhook polling PR feedback comments check run status review CircleCI test completion ingestion · Registry [github-listeners](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/github-listeners.json), [github](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/github.json), [gateway-state](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/gateway-state.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/apis/github-webhooks.md) · [Comment recovery](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/apis/github-webhooks.md#L3-L18) · [Duplicated event shapes](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/events/github_webhook/triples.ex#L4-L12) · [CI aggregation](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/events/github_ci_poller.ex#L1-L9)

**Judgment and code** · 5/5 · Code

- **Agent**  Use /aiur-tracker events to inspect the source revision and trace which webhook or catch-up read produced an event.
- **Code**  Normalize webhook and polling observations against the same repository, object identity and revision before emitting each change.
- **Proposed change**  Share one normalization function across both input paths and use GitHub Access for reads instead of building another cache.
- **Native alternative**  Prefer a provider’s subscription and catch-up feed when reconnect tests show neither missed changes nor repeated actions.
- **MCP**  Repository Events normalizes webhook and polling observations. Expose conclusions through the owning reader.
- **Risk**  Replay can repeat a side effect or wake the wrong agent.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/events/github_webhook/triples.ex#L73-L83)**  The webhook handler converted an issue comment into the poller format and computed a versioned deduplication key.

**Review checks**

- Require the same revision, checks, approval rules and final repository or artifact state. Track regressions and rework.
- Deliver a comment through both paths and then edit it once, expecting two distinct events and zero agent calls.

[Back to build order](README.md#build-order)

---

## BO-14

**Review Policy** · `review-policy` · `/aiur-pr-review policy` · Wave 1 · Impact rank 39

Decide which findings an agent can resolve and which need human review.

**Integration prerequisites**  —
**Direct dependents**  [BO-11](area-06.md#bo-11)

Resolve routine review findings under a clear policy. Reserve human attention for findings that exceed the agreed threshold.

Apply project rules to the severity of each finding and the reviews already recorded for a change. Return the next permitted action and the rule behind it. A reviewer can test a stricter threshold before adopting it.

**Earlier evidence**  The workflow engine already makes review decisions.

**Example**  Let an agent fix wording while reserving a change to billing logic for a person.

**Skill guidance**  Evaluate severity and project rules. Explain the permitted action and any required approval.

C6 Landing · Review · Registry [workflow-engine](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/workflow-engine.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/concepts/workflows.md) · [pr-monitor](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/pr-monitor/SKILL.md)

**Judgment and code** · 3/5 · Shared

- **Agent**  Use /aiur-pr-review policy to assess the impact of a finding, suggest severity and cite the changed lines supporting that judgment.
- **Code**  Apply the project threshold to recorded findings and require the correct reviewer and passing checks for the current commit.
- **Proposed change**  Keep severity assessment in the review skill and expose one policy check to the workflow engine and merge queue.
- **Native alternative**  Delegate severity assessment to native review. A required human approval must still be enforced outside the model’s opinion.
- **MCP**  Submitting a review or waiver depends on identity and revision. Let PR Evidence Check summarize outstanding requirements.
- **Risk**  A stale revision can appear ready to land or ship.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/priv/workflow_engine/review_policy.mts#L118-L129)**  The reviewed policy checked human approval or worker self-review and handoff against the current commit, then listed pending checks.

**Review checks**

- Require the same revision, checks, approval rules and final repository or artifact state. Track regressions and rework.
- Have an agent mark a defect minor after the branch changes and verify an earlier approval cannot satisfy the new revision.

[Back to build order](README.md#build-order)

---

## BO-06

**Main Branch Health** · `main-branch-health` · `/aiur-pr-review main` · Wave 2 · Impact rank 40

Check whether the latest commit on the target branch has passed every required test.

**Integration prerequisites**  [BO-02](area-13.md#bo-02)
**Direct dependents**  [BO-11](area-06.md#bo-11)

Prevent a stale green result from admitting more changes. Verify the exact target commit using fresh GitHub evidence even while the cache is warm.

Look up the current branch tip and the checks required for that exact revision. Distinguish checks still running from missing, failed and successful ones. A caller can use the result to decide whether to hold further merges.

**Earlier evidence**  The existing main-branch checks need clearer handling of pending results.

**Example**  Show main as pending when only the previous commit has passed.

**Skill guidance**  Identify the most recent verified main revision and any unresolved checks.

C6 Landing · Registry [pr-lifecycle](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/pr-lifecycle.json), [github](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/github.json)

[Source](https://github.com/its-everdred/open-game-maker/blob/24f6d0d9e7b2c28297ab3d48f44ec2b1e86aac58/docs/research/2026-12-15-aiur-improvements/aiur-research-brief-v2.md) · [pr-monitor](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/pr-monitor/SKILL.md) · [first machine evidence](https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-12-15-aiur-improvements/ogm-merge-bottleneck-report.md#L1-L6)

**Judgment and code** · 5/5 · Code

- **Agent**  Use the skill to ask for the exact failing revision and forward its evidence to CI Diagnosis.
- **Code**  Bind each verdict to the current tip and distinguish missing, pending, failing and passing required checks.
- **Proposed change**  Return current health separately from the last completed result so an earlier success cannot clear a newer revision.
- **Native alternative**  Read a native required-check verdict directly when it identifies the exact target commit and distinguishes missing from successful checks.
- **MCP**  Return required checks for the exact current commit, including stale or missing results.
- **Risk**  A stale revision can appear ready to land or ship.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/main_watch/state.ex#L12-L21)**  The watcher retains the prior state after expiry processing when a new observation is incomplete.

**Review checks**

- Require the same revision, checks, approval rules and final repository or artifact state. Track regressions and rework.
- Record a green commit, push another with one pending test and verify that the new tip cannot authorize a merge.

[Back to build order](README.md#build-order)

---

## BO-10

**PR Evidence Check** · `pr-evidence-check` · `/aiur-pr-review evidence` · Wave 2 · Impact rank 41

Check whether a pull request includes the proof required for its latest changes.

**Integration prerequisites**  [BO-02](area-13.md#bo-02)
**Direct dependents**  [BO-11](area-06.md#bo-11)

Catch missing proof or evidence for an old revision before a pull request consumes another review round.

Compare the pull request description, test results and supporting files against the project’s checklist for the current commit. Return a list of missing or outdated evidence that the author can address before asking for review. When a role requires an action, check the result against the current attempt and revision. Loading its instructions or making the tool available cannot satisfy that check.

**Earlier evidence**  Checks exist in the delivery process. There is no dedicated registry ID.

**Example**  Flag a screenshot taken before the latest layout change.

**Skill guidance**  List missing or stale evidence for the current head revision. Return the result to the caller.

C6 Landing · PR body & evidence check · Registry [pr-lifecycle](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/pr-lifecycle.json), [workflow-engine](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/workflow-engine.json)

[Source](https://github.com/aiur-team/aiur/blob/9ebb7c9c08d872c27281db10d98caa0212d76210/docs/research/2026-12-15-component-library-review.md) · [pr-monitor](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/pr-monitor/SKILL.md) · [Check vs verdict](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/src/lib/aiur/events/github_webhook/normalizer.ex#L349-L368) · [External CI waits #8098](https://github.com/aiur-team/aiur/issues/8098)

**Judgment and code** · 4/5 · Code-led

- **Agent**  Explain missing proof and point out whether the supplied evidence actually addresses the changed behavior.
- **Code**  Check required artifacts and test results against the exact pull request revision, rejecting stale or incomplete observations.
- **Proposed change**  Keep the mechanical checklist here and route disputed adequacy through Review Policy without overriding missing proof.
- **Native alternative**  Use repository checks that verify the same head revision and required proof. Keep review judgment separate from evidence presence.
- **MCP**  Report missing proof for the current revision. A positive report never queues a merge.
- **Risk**  A stale revision can appear ready to land or ship.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/pr_merge/checks.ex#L12-L25)**  The pull request reader matches the expected head and rejects incomplete or mismatched GitHub observations.

**Review checks**

- Require the same revision, checks, approval rules and final repository or artifact state. Track regressions and rework.
- Attach an excellent screenshot from the previous commit and flag it as stale even if the change seems harmless.
- For a role that requires design parity, reject a missing or stale result. Accept only evidence tied to the required step, current attempt and revision. Keep unrelated changes free of design checks.

[Back to build order](README.md#build-order)

---

## BO-11

**Merge Queue** · `merge-queue` · `/aiur-pr-review queue` · Wave 3 · Impact rank 42

Land approved changes in order and verify each one on the target branch.

**Integration prerequisites**  [BO-06](area-06.md#bo-06), [BO-10](area-06.md#bo-10), [BO-14](area-06.md#bo-14)
**Direct dependents**  [BO-77](area-14.md#bo-77)

Protect landing throughput. Admit only approved revisions, recheck the actual target and stop on a confirmed regression.

Accept a pull request and its reviewed revision. Recheck readiness when it reaches the front of the queue, then verify the outcome on the target branch. If the merge response gets lost, check what landed before trying again.

**Earlier evidence**  PR handling currently spans orchestration, the tracker and workflow rules.

**Example**  Pause a queued pull request when someone pushes another commit after approval.

**Skill guidance**  Review the current revision, CI and policy. Confirm the merge on the target branch before reporting success.

C6 Landing · Lander · Registry [pr-lifecycle](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/pr-lifecycle.json), [orchestration](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/orchestration.json)

[Source](https://github.com/aiur-team/aiur/blob/9ebb7c9c08d872c27281db10d98caa0212d76210/docs/research/2026-12-15-component-library-review.md) · [pr-monitor](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/pr-monitor/SKILL.md) · [first machine evidence](https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-12-15-aiur-improvements/meta-improve-synthesis.md#L100-L129)

**Judgment and code** · 5/5 · Code

- **Agent**  Use the skill to inspect the blocked revision and direct a conflict or missing approval to its owner.
- **Code**  Recheck the approved head and base, serialize landing and verify the target before retrying an uncertain merge.
- **Proposed change**  Preserve the final revision check and prior-candidate lookup while keeping repair and release work outside the merge lock.
- **Native alternative**  Use a repository’s own merge queue when it checks the tested revision and reports the landed result. Avoid a second queue.
- **MCP**  Changing merge order or landing code needs current approvals and an authorized project target.
- **Risk**  A stale revision can appear ready to land or ship.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/local_merge_queue/worker.ex#L23-L63)**  The local queue worker checks for a prior candidate and rereads the head, base and plan before landing.

**Review checks**

- From the same ready revisions, measure until all valid changes are merged with passing checks on the correct heads. Count blocked, superseded and reverted changes.
- Lose the response after a successful merge and verify the landed commit before allowing the next approved change.

[Back to build order](README.md#build-order)

---

## BO-34

**CI Diagnosis** · `ci-diagnosis` · `/aiur-pr-review ci` · Wave 2 · Impact rank 43

Find the evidence behind a failed check and suggest what to do next.

**Integration prerequisites**  [BO-02](area-13.md#bo-02)
**Direct dependents**  [BO-77](area-14.md#bo-77)

Attach the failing check and relevant evidence once so the next agent can repair the right revision.

Gather check results and relevant log lines for one commit. Identify the first useful failure and distinguish a likely code problem from a temporary problem with the build service. Show the evidence and call out any uncertainty.

**Earlier evidence**  Aiur documents CI failure evidence as part of PR handling.

**Example**  Suggest retrying a job that lost its runner before the tests started.

**Skill guidance**  Locate the first useful failure and distinguish known causes from guesses.

C6 Landing · Lander · Registry [pr-lifecycle](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/pr-lifecycle.json), [github](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/github.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/website/docs-app/apis/ci-failure-evidence.md) · [pr-monitor](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/pr-monitor/SKILL.md)

**Judgment and code** · 2/5 · Skill-led

- **Agent**  Read the first meaningful failure, compare plausible causes and suggest the smallest next check with supporting evidence.
- **Code**  Reuse the existing failure digest for the exact commit, check identity and coverage. Keep reruns and merge decisions separately authorized.
- **Proposed change**  Make diagnosis a skill over a narrow evidence reader. A second classifier or autonomous repair loop would duplicate existing responsibilities.
- **Native alternative**  Start with native CI diagnosis. Keep log extraction only where the agent cannot identify the failing revision and cite the evidence.
- **MCP**  Use existing checks and logs, then interpret the most useful failure. Add a digest tool only if it saves work.
- **Risk**  A stale revision can appear ready to land or ship.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/src/lib/aiur/ci/failure_digest.ex#L3-L31)**  The failure digest ties evidence to a commit and check identities and separates known intermittent failures from incomplete reports.

**Review checks**

- Require the same revision, checks, approval rules and final repository or artifact state. Track regressions and rework.
- Show a familiar intermittent failure in a truncated log. Allow a tentative diagnosis but never certify the entire check as flaky.

[Back to build order](README.md#build-order)

---

## BO-43

**Release Automation** · `release-automation` · `/aiur-release` · Wave 2 · Impact rank 47

Publish changed components and skills nightly, with separate rules for stable releases.

**Integration prerequisites**  [BO-04](area-14.md#bo-04)
**Direct dependents**  [BO-57](area-06.md#bo-57)

**Suggested sequence**  Follow [BO-41](area-12.md#bo-41) when practical.

Publish just the components or skills changed that day. Test nightly and configurable major, minor and patch policies on an unrelated repository too.

Each project declares what ships together and how to handle major, minor and patch releases. Compare each item with its last successful publication, check its tests and apply its chosen approval policy. A failed item can retry independently while unchanged items keep their versions. Follow the package manager for dependency resolution. If an npm distribution embeds changed Rust code, rebuild and test the matching pair. Track publication per artifact, retry just the missing output and report incomplete pairs. Run the same policy on a project outside Aiur.

**Earlier evidence**  Aiur’s reusable nightly action covers four configured targets. Per-skill versions and general stable release policies are proposed. The registry files this tool under skills.

**Example**  A Rust tool changes, its Node wrapper source stays the same and a skill changes independently. Publish the crate and rebuilt npm artifact for that revision plus the changed skill. Leave unrelated packages alone.

**Skill guidance**  Plan changes and show why each item ships. Apply its independent nightly, patch, minor and major policies. Verify each published result.

C4 Scheduler & Lease · Release & promotion · Registry [skills](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/components/skills.json)

[Source](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/packages/nightly-release/README.md#L1-L66) · [Aiur release skill](https://github.com/aiur-team/aiur/blob/f27f959aa6d18894c2b08488230acee507684794/.claude/skills/release/SKILL.md)

**Judgment and code** · 4/5 · Code-led

- **Agent**  /aiur-release explains changed artifacts and can suggest a version bump when a behavior change needs interpretation.
- **Code**  Compare published artifacts, apply configured version and approval rules, verify each output and retry only missing releases.
- **Proposed change**  Retain the existing nightly planner and use publication receipts to verify matching Rust and npm outputs independently.
- **Native alternative**  Let standard release tools publish artifacts when they handle the chosen channels, version policy and partial retries. Reuse their receipts.
- **MCP**  Publishing creates an external release. Keep it with the release owner and project approval rules.
- **Risk**  A stale revision can appear ready to land or ship.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packages/nightly-release/lib.mjs#L100-L115)**  The nightly planner skips an existing daily package tag or unchanged paths since the previous package tag.

**Review checks**

- Simulate a successful crate release followed by a failed npm publication. Resume without overwriting a published version. Keep the previous tested set selectable. Verify changed-only nightlies and configurable major, minor and patch promotion on another project.
- A Rust release succeeds while npm publishing fails, so the next run repairs only npm without a second version bump.
- Build pinned variants from approved source and dependency digests. Keep trial artifacts isolated from ordinary nightlies and stable releases.
- Install the native package alone. In clean Node projects run the same example through npm, pnpm and Yarn with no native compiler. Compare results, errors and events. Withhold one optional provider and then one required service. Verify exactly which operation becomes unavailable and why.
- Track changes per release unit, including skills and bindings. If a Rust core changes, rebuild any npm artifact that embeds it. Retest affected integrations. Republish a consumer only if its own deliverable or declared requirements changed. Keep stable promotion configurable per target.

[Back to build order](README.md#build-order)

---

## BO-57

**Release Manager** · `release-manager` · `/aiur-deploy` · Wave 4 · Impact rank 60

Deploy a published build to a machine, verify it and roll back if needed.

**Integration prerequisites**  [BO-38](area-09.md#bo-38), [BO-43](area-06.md#bo-43)
**Direct dependents**  [BO-77](area-14.md#bo-77)

Install a published release on one machine, confirm it is healthy and recover the previous version when verification fails.

Choose a published version and a target machine. Verify which version actually started and run a health check before deploying it elsewhere. Keep the previous working build available so a failed check has a clear recovery path. Read the last tested combination for this target. Installing a nightly remains a separate choice from publishing one.

**Earlier evidence**  Proposed deployment tool. Release Automation publishes artifacts separately so a project can use either tool alone.

**Example**  Try a nightly on the second machine before upgrading the first machine.

**Skill guidance**  Verify a specific artifact after deployment. Keep the prior version available for rollback.

C4 Scheduler & Lease · Release & promotion · No direct registry match

[Source](https://github.com/aiur-team/aiur/blob/9ebb7c9c08d872c27281db10d98caa0212d76210/docs/research/2026-12-15-component-library-review.md)

**Judgment and code** · 5/5 · Code

- **Agent**  Use the deployment skill to identify the approved target and release, then present the verified outcome.
- **Code**  Pin the artifact, verify the running revision and health, stop on failure and verify any rollback independently.
- **Proposed change**  Keep deployment separate from publishing and record a failed rollback as an unresolved incident.
- **Native alternative**  Prefer native deployment controls that prove the installed version, a passing health check and a working rollback on the chosen target.
- **MCP**  Deployments and rollbacks need a verified target, build identity and result. Keep them outside the read profile.
- **Risk**  Disconnected machines can report stale ownership or capacity.

**[Audit finding](https://github.com/aiur-team/aiur/blob/76b23839e5a67f146054f27333208da62c83e291/packaging/npm/aiur-cli/libexec/engine/restart_rollback.sh#L118-L143)**  The restart helper restores a release snapshot, retries startup and returns a failure status if recovery fails.

**Review checks**

- Require the same revision, checks, approval rules and final repository or artifact state. Track regressions and rework.
- Make both the new build and the restored build fail startup and verify that no healthy deployment is reported.
- Verify canary targets, actual exposure and prior version. Rehearse hold, authorized rollback, health verification and repeat delivery without widening the rollout.

[Back to build order](README.md#build-order)
