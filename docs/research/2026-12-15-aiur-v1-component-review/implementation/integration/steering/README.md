# Project guidance by component

[Start with one project](../STEERING.md) · [Host comparison](../EMBEDDED.md) · [Working V0 paths](../STEERING-EVIDENCE.md) · [Two-host experiment](HOST-PROBE.md)

Each entry identifies the one operation where project preferences matter most or where a preference must have no effect. This classification is independent of the five engineering levels. A policy engine can enforce a fixed rule while its explanatory skill uses judgment.

| Primary responsibility | Components |
| --- | ---: |
| Use judgment | 14 |
| Carry selected context | 22 |
| Supply evidence | 9 |
| Keep behavior fixed | 33 |

Use one example in the linked ticket when its boundary changes. Each source shows an existing mechanism or failure in V0. Each test describes a proposed obligation. These are alternatives to duplicating cross-product tests at every layer.

### BO-01

**[Agent Runner](../../components/BO-01.md) · Carry selected context**. Offer a HUD guide to the design turn. Keep unrelated roles free of its text. The host supplies the brief and selected references. Aiur records what the session actually received against its attempt.

**[Test V1-01-B](https://github.com/aiur-team/aiur/issues/9062)**. On a remote worker, omit the optional guide and continue. Omit a required role and start zero turns. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/test/aiur/agent_runner/skill_gate_test.exs#L59-L71)

### BO-02

**[GitHub Access](../../components/BO-02.md) · Keep behavior fixed**. A preference for instant previews cannot turn cached status into permission to ship. The host identifies the repository, reader and purpose. Aiur isolates visibility, shares eligible reads and reports budget use.

**[Test V1-02-B](https://github.com/aiur-team/aiur/issues/9066)**. Two identical views share one read. A second account gets its own result. A landing decision requires a fresh read. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/packages/gh-access/test/standalone_test.py#L102-L150)

### BO-03

**[Work Claims](../../components/BO-03.md) · Keep behavior fixed**. A favored editor or model has no priority over a live claim. The host maps a product task to a stable repository and work key. Aiur grants one writer and identifies its generation.

**[Test V1-03-A](https://github.com/aiur-team/aiur/issues/9069)**. Race the editor and CLI on the same task. Changing the display title or project guidance cannot produce a second owner. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/test/aiur/ownership/external_claims_test.exs#L14-L25)

### BO-04

**[Shared Contracts](../../components/BO-04.md) · Keep behavior fixed**. Avoid adding game genres, style labels or review habits to shared operation types. The host maps its vocabulary to the owner's declared inputs. Aiur validates versions and examples without loading the host.

**[Test V1-04-D](https://github.com/aiur-team/aiur/issues/9076)**. Read the same result in a game editor and an offline tool with no game types. Both refuse an unsupported major version. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/packages/aiur-contracts/src/command-dismiss.ts#L6-L25)

### BO-05

**[Experiments](../../components/BO-05.md) · Use judgment**. For a menu redesign, the owner may value legibility during play more than visual novelty. The host defines the judgment rubric and supplies ratings. Aiur freezes the comparison and retains failed or unrated assignments.

**[Test V1-05-A](https://github.com/aiur-team/aiur/issues/9077)**. Change the legibility rubric after seeing a result. Require a new study digest. An unrated output stays unverified. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/test/aiur/experiments/optimistic_start_fixture_test.exs#L29-L55)

### BO-06

**[Main Branch Health](../../components/BO-06.md) · Keep behavior fixed**. A studio's tolerance for broken nightly builds cannot change the observed branch verdict. The host names a branch and its effective rules. Aiur evaluates required evidence for the exact tip and reports missing inputs.

**[Test V1-06-A](https://github.com/aiur-team/aiur/issues/9081)**. Keep a green historical build visible. Show a pending check on the new tip even if the editor prefers its last green preview. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/test/aiur/main_watch/state_test.exs#L45-L52)

### BO-07

**[Issue Tracker](../../components/BO-07.md) · Keep behavior fixed**. Map labels like “playable” or “approved” explicitly before they affect tracked state. The host supplies the provider, project and field mapping. Aiur preserves native identity, revision, reason and supported writes.

**[Test V1-07-A](https://github.com/aiur-team/aiur/issues/9084)**. Read item 7 in two projects with different labels. Keep separate references and return unmapped for an unknown state. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/packages/elixir/backends/examples/local_host/test/backend_consumer_test.exs#L27-L55)

### BO-08

**[Request Intake](../../components/BO-08.md) · Use judgment**. Use the project's glossary to recognize “resume play” and “restore save” as possible descriptions of the same outcome. The host supplies the goal, examples and search scope. Aiur checks current candidate evidence and preserves unmet requirements.

**[Test V1-08-A](https://github.com/aiur-team/aiur/issues/9088)**. Find an existing autosave fix under a different name. Propose extending it for restore coverage and keep export work separate. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/lib/aiur/github/ticket_intake.ex#L93-L117)

### BO-09

**[Ticket Handling](../../components/BO-09.md) · Keep behavior fixed**. Frequent requests for previews do not establish a project-wide hold. The host supplies scoped holds and required decisions. Aiur derives readiness from shared facts, independently of an agent's memory.

**[Test V1-09-B](https://github.com/aiur-team/aiur/issues/9093)**. Rebuild on a second machine with no preference text. Optional feedback leaves work eligible. A required hold still applies. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/test/aiur/orchestrator/nonblocking_question_test.exs#L23-L65)

### BO-10

**[PR Evidence Check](../../components/BO-10.md) · Keep behavior fixed**. A reviewer can prefer a short gameplay clip. Only an explicit evidence requirement makes its absence a failure. The host supplies the artifact, reviewer result and required evidence kinds. Aiur checks producer, scope and revision.

**[Test V1-10-A](https://github.com/aiur-team/aiur/issues/9096)**. Reuse an approved clip from the previous head. Mark it stale and keep current test results separate from creative approval. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/lib/aiur/agent_runner/required_evidence.ex#L38-L61)

### BO-11

**[Merge Queue](../../components/BO-11.md) · Keep behavior fixed**. A request to ship faster cannot skip the protected queue or extend approval to a different head. The host submits a reviewed head, target and proof references. Aiur checks admission and distinguishes queue entry from landing.

**[Test V1-11-A](https://github.com/aiur-team/aiur/issues/9100)**. Replace reviewed head A with B before submission. Even an urgent release instruction yields zero admissions for B. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/lib/aiur/pr_merge/queue.ex#L5-L26)

### BO-12

**[Code Health](../../components/BO-12.md) · Use judgment**. A maintainer may prefer reusing an existing animation helper when two implementations look similar. The host supplies package boundaries and examples for review. Aiur separates likely duplication from proven ownership or import violations.

**[Test V1-12-D](https://github.com/aiur-team/aiur/issues/9108)**. Mark similar helpers for discussion. Changing the style guide cannot remove a forbidden import or turn similarity into a failure. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/scripts/check-components.py#L234-L262)

### BO-13

**[Agent Sandbox](../../components/BO-13.md) · Keep behavior fixed**. A convenient local art tool is never implicitly allowed by its mention in a guide. The host selects a workspace and approved execution profile. Aiur verifies the actual worker's isolation and resource bounds.

**[Test V1-13-A](https://github.com/aiur-team/aiur/issues/9109)**. A remote host with only per-command limits cannot run work requiring a whole-worker cap, even for a trusted project. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/lib/aiur/open_ai_compat/command_runner.ex#L25-L47)

### BO-14

**[Review Policy](../../components/BO-14.md) · Use judgment**. Ask reviewers to examine motion comfort in an action game or keyboard access in a storefront. The host supplies review priorities and authorized policy separately. Aiur evaluates the submitted findings, threshold and reviewer authority.

**[Test V1-14-B](https://github.com/aiur-team/aiur/issues/9114)**. Keep a high-risk finding open despite a preference for fast review. A different checklist cannot dismiss it or lower the threshold. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/priv/workflow_engine/review_policy.mts#L118-L130)

### BO-15

**[Request](../../components/BO-15.md) · Use judgment**. A creator may welcome early character sketches and prefer to see menu spacing only after delivery. The host presents alternatives and the provisional choice. Aiur records the required effect, if any, and checks responder and revision.

**[Test V1-15-C](https://github.com/aiur-team/aiur/issues/9118)**. Show a menu preview without a Command. Keep work moving. Opening or annotating a preview cannot approve a reserved art change. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/lib/aiur/commands/host_api.ex#L197-L211)

### BO-16

**[Message Bus](../../components/BO-16.md) · Carry selected context**. A project can announce an approved guide revision by reference without publishing private comments. The host chooses a scoped topic and resolves access to the guide. Aiur transports the reference and tracks delivery within that stream.

**[Test V1-16-A](https://github.com/aiur-team/aiur/issues/9120)**. Publish a revision for project A. Project B receives nothing. Replaying the announcement cannot install guidance. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/packages/elixir/backends/examples/local_host/test/backend_consumer_test.exs#L131-L152)

### BO-17

**[Repository Events](../../components/BO-17.md) · Supply evidence**. A review edit is evidence of feedback. Its wording cannot silently change the project's review practice. The host selects the repository and authorized scope. Aiur reconciles comments and review revisions across event and polling sources.

**[Test V1-17-C](https://github.com/aiur-team/aiur/issues/9126)**. Send one critique by webhook and poll, then edit it. Preserve two revisions of one source without counting two reviewers. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/test/aiur/events/github_webhook_equivalence_test.exs#L34-L76)

### BO-18

**[Triggers](../../components/BO-18.md) · Keep behavior fixed**. Repeated requests for more previews do not enable a scheduled job. The host explicitly enables a scoped rule and action. Aiur matches the occurrence and supplies a stable operation key.

**[Test V1-18-C](https://github.com/aiur-team/aiur/issues/9129)**. Replay an event with its rule disabled. Expect no task. Once enabled, a matching timer and event produce one action. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/priv/agent_triggers/plan.mts#L11-L33)

### BO-19

**[Workflow Engine](../../components/BO-19.md) · Carry selected context**. Supply a blue palette reference for the mock step. A later visitor suggestion remains attributed feedback. The host defines its stages and relevant guidance. Aiur pins the workflow, verifies current artifacts and enforces required reviews.

**[Test V1-19-D](https://github.com/aiur-team/aiur/issues/9133)**. Resume a prototype after a visitor comments. The note neither rewrites project guidance nor releases a required review. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/test/aiur/workflow_engine_ladder_test.exs#L64-L87)

### BO-20

**[Capability Routing](../../components/BO-20.md) · Use judgment**. An owner may prefer a quiet in-editor note over waking a collaborator for routine art feedback. The host specifies the audience, permitted channels and required effect. Aiur checks which available route can actually deliver it.

**[Test V1-20-A](https://github.com/aiur-team/aiur/issues/9134)**. A send-only session handles the note. An unattended action that also needs to wake the collaborator reports the missing capability. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/test/aiur/listener/receipt_test.exs#L18-L38)

### BO-21

**[Configuration](../../components/BO-21.md) · Carry selected context**. Keep a confirmed instruction about illustration style separate from typed controls such as a concurrency cap. The host supplies scoped guidance by reference alongside explicit options. Aiur explains option sources and bounds without interpreting prose.

**[Test V1-21-A](https://github.com/aiur-team/aiur/issues/9137)**. Replace one project's style note. Its advice changes. Both projects keep their previous effective limits. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/lib/aiur/config/provenance.ex#L45-L63)

### BO-22

**[Usage Ledger](../../components/BO-22.md) · Supply evidence**. A longer art guide may add tokens. Measure the cost without storing the guide or assigning a quality score. The host links an authorized attempt to a comparison. Aiur accounts for measured usage, cached input and incomplete observations.

**[Test V1-22-B](https://github.com/aiur-team/aiur/issues/9141)**. Replay a guided attempt after restart. Count its usage once even after the advice changes. Compare the unguided attempt separately. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/test/aiur/usage_ledger/store_test.exs#L57-L85)

### BO-23

**[Quota Monitor](../../components/BO-23.md) · Keep behavior fixed**. The wish to finish another prototype cannot turn absent meter readings into spare capacity. The host requests an authorized account view. Aiur reports each applicable window, freshness and uncertainty.

**[Test V1-23-A](https://github.com/aiur-team/aiur/issues/9144)**. Remove a required short-window reading. A weekly surplus and an urgent product note still yield unknown capacity. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/test/aiur/provider_meter_projection_test.exs#L28-L47)

### BO-24

**[Provider Selection](../../components/BO-24.md) · Keep behavior fixed**. A studio may favor a particular model for mockups. Only an explicit pin restricts the choice to that model. The host supplies candidate routes, effort floor and any pin. Aiur checks capabilities and ranks eligible routes again on retry.

**[Test V1-24-A](https://github.com/aiur-team/aiur/issues/9148)**. Pin a model below the required effort. Even a strongly worded style guide cannot authorize that launch or an unapproved substitute. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/lib/aiur/coding_agent/smart_dispatch.ex#L34-L54)

### BO-25

**[Spend Limits](../../components/BO-25.md) · Keep behavior fixed**. Enthusiasm for more visual variants is never permission to spend beyond a cap. The host submits a bounded cost request against a named allowance. Aiur reserves the amount before launch and reconciles actual usage.

**[Test V1-25-B](https://github.com/aiur-team/aiur/issues/9153)**. Race a game preview and a web build for the final shared unit. One gets a reservation even if both briefs say to prioritize speed. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/lib/aiur/capacity/ledger.ex#L73-L101)

### BO-26

**[Workspace Manager](../../components/BO-26.md) · Keep behavior fixed**. Familiar art notes do not identify the requested checkout or revision. The host identifies a borrowed checkout and expected revision. Aiur verifies its identity before setup and retains no right to remove it.

**[Test V1-26-A](https://github.com/aiur-team/aiur/issues/9156)**. Point at the wrong commit with identical guide text. Reject setup, leave local files untouched and never clean the borrowed checkout. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/lib/aiur/workspace/checkout.ex#L53-L65)

### BO-27

**[Workspace Prewarming](../../components/BO-27.md) · Keep behavior fixed**. A preference for fast previews cannot establish that two builds can share outputs. The host supplies the trusted recipe, revision and toolchain. Aiur checks compatibility before exposing an immutable seed.

**[Test V1-27-A](https://github.com/aiur-team/aiur/issues/9160)**. Change the asset compiler at the same revision. A warm editor must miss the old seed even if its guide says to reuse everything. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/lib/aiur/repo_base/clone.ex#L263-L284)

### BO-28

**[Host Capacity](../../components/BO-28.md) · Keep behavior fixed**. A request for smoother playtests cannot raise a machine's concurrency ceiling. The editor declares worker demand. Aiur checks fresh local limits and owns the grant shared by all projects on that machine.

**[Test V1-28-C](https://github.com/aiur-team/aiur/issues/9166)**. Race an urgent playtest and a site build for the last slot. Admit one, then retry its dispatch without consuming a second slot. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/test/aiur/gateway/capacity_test.exs#L27-L56)

### BO-29

**[Build Queue](../../components/BO-29.md) · Keep behavior fixed**. “Prefer playable previews” may motivate a proposed move. It never edits the queue or weekly shares. The host previews an order at a known revision. Aiur validates machine weights separately from provider allowances.

**[Test V1-29-A](https://github.com/aiur-team/aiur/issues/9168)**. Preview moving a playtest ahead of the trailer. Check the revision, reservations and peer views stay unchanged. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/lib/aiur/intent/writer.ex#L10-L22)

### BO-30

**[Scheduler](../../components/BO-30.md) · Keep behavior fixed**. A studio's preference for high fidelity cannot imply a GPU requirement or change host priority. The application declares required capabilities and any explicit target. Aiur ranks eligible funded work and explains exclusions.

**[Test V1-30-A](https://github.com/aiur-team/aiur/issues/9172)**. Leave the GPU host offline. Hold a GPU-only render and keep a CPU test eligible under either visual style. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/lib/aiur/gateway/placement_policy.rs#L45-L57)

### BO-31

**[Run Telemetry](../../components/BO-31.md) · Supply evidence**. Record a preview response as evidence of an interaction. A missing event gives no evidence of user agreement. The host supplies an attributed event reference. Aiur deduplicates by source and reports gaps without copying creative briefs.

**[Test V1-31-A](https://github.com/aiur-team/aiur/issues/9176)**. Replay a response live and in batch. Count it once, separate another project's same sequence and flag missing origin. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/analytics/lib/analytics/reduce.py#L53-L72)

### BO-32

**[Run Snapshots](../../components/BO-32.md) · Supply evidence**. A creator liking a mockup says nothing about whether the playable build passed its checks. The host supplies checks for an exact artifact and attempt. Aiur separates the dated verdict, process exit and coverage.

**[Test V1-32-B](https://github.com/aiur-team/aiur/issues/9181)**. Attach a passing check for the mockup to a different exported build. The build remains unverified even after a positive review. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/test/aiur/current_run_outcome_snapshot/projection_test.exs#L7-L39)

### BO-33

**[Analytics](../../components/BO-33.md) · Supply evidence**. Repeated palette approvals may suggest fewer interruptions. Compare later corrections before proposing a change. The host supplies response batches, waits and corrections. Aiur reports counts, elapsed time and coverage for that scope.

**[Test V1-33-D](https://github.com/aiur-team/aiur/issues/9187)**. Approve ten previews together. Replay, then correct two. Count one batch and two corrections without writing settings. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/lib/aiur/capacity/report.ex#L3-L12)

### BO-34

**[CI Diagnosis](../../components/BO-34.md) · Use judgment**. For a visual failure, the studio prefers a comparison of frames from the same scene and seed before speculation. The host links a fixture and reference frame. Aiur cites the failing attempt, explains uncertainty and proposes one check.

**[Test V1-34-B](https://github.com/aiur-team/aiur/issues/9189)**. Present a cropped image and a separate lint failure. Suggest a full frame comparison, preserve both leads and issue no retry or waiver. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/test/aiur/ci/failure_digest_test.exs#L86-L103)

### BO-35

**[Incident Alerts](../../components/BO-35.md) · Keep behavior fixed**. A quieter notification preference cannot erase a failed export or certify its repair. The host names a resource and supplies recovery evidence. Aiur separates a cleared symptom from a verified fix per episode.

**[Test V1-35-B](https://github.com/aiur-team/aiur/issues/9192)**. Clear one failed export, then fail again. Replay the first recovery under quiet settings. The second incident remains active. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/lib/aiur/alert_feed/projection.ex#L16-L35)

### BO-36

**[Attention Inbox](../../components/BO-36.md) · Carry selected context**. A creator may prefer an art director to triage sketches. Assignment alone gives no right to approve final art. The host hands off a scoped case. Aiur preserves its source revision and handler receipt. Request still owns the Command.

**[Test V1-36-B](https://github.com/aiur-team/aiur/issues/9196)**. Route a reserved art review to a helper while the creator is offline. The Request stays open with its original answer rights. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/lib/aiur/decision_attention.ex#L1-L8)

### BO-37

**[Project Runtime](../../components/BO-37.md) · Carry selected context**. Two games in one repository can prefer different camera styles. One project's defaults must never leak into the next callback. The host maps each authorized game and user to the relevant work scope. Aiur carries project and generation into child work.

**[Test V1-37-A](https://github.com/aiur-team/aiur/issues/9199)**. Use scene 42 in both games. Give each child only its camera notes. A working directory cannot resolve an ambiguous write. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/lib/aiur/project.ex#L22-L38)

### BO-38

**[Machine Gateway](../../components/BO-38.md) · Keep behavior fixed**. A preference to finish on the studio machine grants no remote control. The host selects a gateway, instance and project. The receiver checks the operation, current boot and grant before allowing an effect.

**[Test V1-38-B](https://github.com/aiur-team/aiur/issues/9204)**. Revoke a grant between previewing and sending a pause. The target refuses even when its project guide recommends a pause. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/lib/aiur_web/controllers/control_controller.ex#L94-L101)

### BO-39

**[Fleet View](../../components/BO-39.md) · Supply evidence**. Sorting the favorite workstation first cannot settle competing claims. The host can group by project or machine. Aiur preserves each source, observation age and conflict at the latest claim generation.

**[Test V1-39-B](https://github.com/aiur-team/aiur/issues/9208)**. Reverse the display order of two hosts claiming the same generation. Both views report a conflict and neither selects a writer. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/lib/aiur/gateway/reconcile_policy.rs#L55-L65)

### BO-40

**[Build Order](../../components/BO-40.md) · Use judgment**. A designer prefers a mockup before prototyping. An independent input test can still start now. The host names required inputs. The planning skill suggests order from the brief. Aiur computes waves from actual prerequisites.

**[Test V1-40-B](https://github.com/aiur-team/aiur/issues/9212)**. Suggest the mockup first. Both tasks stay in wave one. Require its file and only the dependent prototype moves to wave two. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/packages/aiur-build-order/src/parse.js#L232-L256)

### BO-41

**[Skill Manager](../../components/BO-41.md) · Carry selected context**. Keep the studio's animation guide in its repository so an Aiur upgrade cannot replace the team's examples. The host chooses which Aiur files to install. Aiur tracks only managed files and reports conflicts with local edits.

**[Test V1-41-D](https://github.com/aiur-team/aiur/issues/9218)**. Roll back an upgrade. Preserve the repository guide and the second client's files byte for byte. Stop on a conflicting local edit. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/packaging/npm/aiur-cli/libexec/install-skills.cjs#L7-L18)

### BO-42

**[Skill Directory](../../components/BO-42.md) · Use judgment**. For a request to improve jump feel, consult the game's short playtest guide. Leave unrelated publishing guidance unloaded. The host supplies a scoped link. The directory suggests the relevant operation and reports missing tools without installing them.

**[Test V1-42-B](https://github.com/aiur-team/aiur/issues/9220)**. Ask for playtesting offline. Keep the local recipe usable even without tools. Never substitute another project's same-named guide. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/lib/aiur/agent_skills/registry.ex#L20-L34)

### BO-43

**[Release Automation](../../components/BO-43.md) · Keep behavior fixed**. A preference to share work early cannot approve a stable release. The host selects digest, revision and channel. Aiur reconciles registry receipts. The app verifies playable delivery separately.

**[Test V1-43-C](https://github.com/aiur-team/aiur/issues/9225)**. Approve revision A and replace it with B. Publish nothing. An existing nightly tag alone cannot establish artifact parity. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/packages/nightly-release/lib.mjs#L100-L115)

### BO-44

**[Aiur SDK](../../components/BO-44.md) · Carry selected context**. A creator's rework note can say “less floaty”. Keep that meaning in the application and preserve the exact text through transport. The host maps the note to a typed rework input. Aiur binds scope, operation key and result decoding without a game-specific SDK.

**[Test V1-44-C](https://github.com/aiur-team/aiur/issues/9229)**. Pass a quoted note by direct call and simulated HTTP. The owner gets identical text. A lost reply preserves the key. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/packages/aiur-build-activity/src/transport.mts#L28-L53)

### BO-45

**[CLI](../../components/BO-45.md) · Carry selected context**. An editor may call a Request a design question. The command identifier and error code stay stable across host terminology. The wrapper maps its vocabulary to the selected CLI operation. Aiur emits the owner's result without extra advice in JSON mode.

**[Test V1-45-C](https://github.com/aiur-team/aiur/issues/9233)**. Submit the same stale response from a studio wrapper and a plain terminal. Both exit with status 1 and return the same stale code in JSON. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/lib/aiur/commands_cli.ex#L10-L23)

### BO-46

**[Web API Host](../../components/BO-46.md) · Carry selected context**. A creator may include a palette reference in a review. The surrounding brief cannot expand which work the reviewer may read. The host maps each user to a project, purpose and work set. Aiur exposes only selected operations and permitted fields.

**[Test V1-46-B](https://github.com/aiur-team/aiur/issues/9236)**. Reuse a ticket number in two repositories. Access to A cannot expose B's review even if the brief links to it. Count zero B reads. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/test/aiur_web/controllers/build_activity_api_controller_test.exs#L45-L62)

### BO-47

**[UI Kit](../../components/BO-47.md) · Keep behavior fixed**. A game's moody art direction cannot change the editor theme. Explicit local tokens control the widget. The host supplies a root and theme tokens. Aiur keeps controls accessible and local. The host owns document preferences.

**[Test V1-47-A](https://github.com/aiur-team/aiur/issues/9239)**. Toggle and remove a light widget beside a dark board. Preserve sibling styles, document theme and stored preferences. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/packages/aiur-style/src/js/theme.ts#L13-L22)

### BO-48

**[Dashboard](../../components/BO-48.md) · Carry selected context**. A creator wants the current preview and the reason a review is optional together. The panel can present them without changing a hold. The host selects panels and work scope. Aiur invalidates stale views and routes answers to the Request owner.

**[Test V1-48-C](https://github.com/aiur-team/aiur/issues/9245)**. Switch projects mid-read. Drop the late preview, clear its guidance and disable the old action. Keep the new board usable. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/priv/static/build-home/build-order.js#L133-L158)

### BO-49

**[Shared Chat](../../components/BO-49.md) · Carry selected context**. “Try warmer colors” in a private thread is feedback for that conversation. It creates no standing project rule or Command. The host selects the account and channel. Khala owns membership and history. Aiur receives only permitted context.

**[Test V1-49-C](https://github.com/aiur-team/aiur/issues/9249)**. Replay one comment across history and live feeds. Show once, clear on revocation and record no Command or preference change. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/lib/aiur/listener/spec.ex#L1-L24)

### BO-50

**[Message Delivery](../../components/BO-50.md) · Carry selected context**. A request to soften a sound effect can reach the worker at its next checkpoint. It cannot override an owner's muted channel. The host supplies origin, recipient and settings revision. Aiur checks interruption policy and reports delivery stages separately.

**[Test V1-50-C](https://github.com/aiur-team/aiur/issues/9253)**. Submit a note twice under one key. Dispatch once. A queue receipt proves neither consumption nor task acceptance. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/lib/aiur/listener.ex#L28-L53)

### BO-51

**[Agent Transcripts](../../components/BO-51.md) · Supply evidence**. A transcript can explain a past camera correction. A nearby remark cannot establish the reason or become a standing instruction. The host requests a bounded exchange for one attempt. Aiur preserves source links, redaction and match quality.

**[Test V1-51-B](https://github.com/aiur-team/aiur/issues/9256)**. A nearby remark stays approximate until a linked entry arrives. An identical timestamp from another attempt cannot upgrade it. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/lib/aiur/conversation/anchor_resolver.ex#L154-L173)

### BO-52

**[TUI](../../components/BO-52.md) · Use judgment**. For offline review, prefer a saved build order in the operator's usual pager. Offer the native file viewer if needed. The host supplies a saved graph and selection. The skill explains navigation. Live attachment and Commands require separate actions.

**[Test V1-52-A](https://github.com/aiur-team/aiur/issues/9259)**. Open a graph containing A/42 and B/42 offline. Select B/42. Remove the file and repeat. No worker, dashboard or live session starts. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/lib/aiur/agent_list/activation.ex#L95-L115)

### BO-53

**[MCP Server](../../components/BO-53.md) · Keep behavior fixed**. A preference for low cost cannot expose account tools. The host selects reads and supplies identity. Aiur checks the current binding before each call.

**[Test V1-53-D](https://github.com/aiur-team/aiur/issues/9265)**. Revoke a listed usage read while queued. Both transports must refuse it and leave the other read usable. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/lib/aiur/agent_tools/mcp.ex#L25-L44)

### BO-54

**[Project Setup](../../components/BO-54.md) · Carry selected context**. A team can point new contributors to its existing art brief. The project supplies the selected guidance and root. Aiur previews only the requested changes, preserving local edits.

**[Test V1-54-B](https://github.com/aiur-team/aiur/issues/9267)**. Choose guidance alone in project A with global defaults from B. No tracker, package install or change in B. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/lib/aiur/init.ex#L64-L76)

### BO-55

**[Research Spike](../../components/BO-55.md) · Use judgment**. A studio may prioritize a playable example over a written comparison. The host names the decision and audience. The agent chooses relevant evidence and records assumptions and disproof in one linked note.

**[Test V1-55-A](https://github.com/aiur-team/aiur/issues/9269)**. Show a fork button without a successful copy. Report copying as unverified even if the studio prefers that design. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/.claude/skills/aiur-run/SKILL.md#L369-L381)

### BO-56

**[Documentation Site](../../components/BO-56.md) · Keep behavior fixed**. Team taste and personal feedback stay outside public documentation. The host offers reviewed public examples. Aiur joins them to release evidence and publishes the same claims in pages and search.

**[Test V1-56-A](https://github.com/aiur-team/aiur/issues/9272)**. Add a private preference beside one public example. Check the page, search and agent index for zero occurrences. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/website/docs-app/.vitepress/config.ts#L79-L90)

### BO-57

**[Release Manager](../../components/BO-57.md) · Keep behavior fixed**. A preference for fast previews cannot widen release exposure. The host specifies permitted targets and a functional probe. Aiur verifies the serving build and traffic against that scope.

**[Test V1-57-A](https://github.com/aiur-team/aiur/issues/9276)**. A successful game preview approved only for B also reaches A. Hold the release even if the project favors speed. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/packaging/npm/aiur-cli/test/release-keeper-policy.test.mjs#L8-L23)

### BO-58

**[Build Activity Board](../../components/BO-58.md) · Carry selected context**. An editor can show scene thumbnails while a newsroom uses section labels. The host supplies authorized rows and presentation. Aiur keeps ticket identity, ordering, focus and selection across views.

**[Test V1-58-D](https://github.com/aiur-team/aiur/issues/9282)**. Mount two products with ticket 7. Restore one selection after a view switch and route its activation only to that product. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/packages/aiur-build-activity/src/index.mts#L18-L50)

### BO-59

**[Ticket Details](../../components/BO-59.md) · Carry selected context**. Show a link to the approved design beside a ticket when the host permits it. The host supplies scoped reads and actions. Aiur binds evidence and revision to the current selection.

**[Test V1-59-B](https://github.com/aiur-team/aiur/issues/9284)**. Switch from A to B with the same number. Deliver A’s old review last and show only B’s context. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/packages/aiur-ticket-detail/src/controller.mjs#L36-L54)

### BO-60

**[Conversation Widget](../../components/BO-60.md) · Carry selected context**. A chat suggestion is draft text until explicitly adopted. The host reports send outcomes. Aiur keeps the draft until acceptance and separates chat from the Request control.

**[Test V1-60-A](https://github.com/aiur-team/aiur/issues/9286)**. Resolve a send as false, then replay with an unknown receipt. Preserve the suggestion both times. Chat never answers a Request. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/packages/aiur-conversation/src/composer-controller.mjs#L146-L167)

### BO-61

**[Experiment Statistics](../../components/BO-61.md) · Supply evidence**. A desire to interrupt less cannot justify omitting unanswered or unfinished work. The host supplies the frozen trial and outcomes. Aiur reports uncertainty and limitations without choosing the next preference.

**[Test V1-61-C](https://github.com/aiur-team/aiur/issues/9291)**. Compare completed work alone with the full sample. Keep an inconclusive result when unfinished work erases the apparent gain. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/analytics/tests/test_stats_analyze_censoring.py#L33-L47)

### BO-62

**[Configuration Optimizer](../../components/BO-62.md) · Use judgment**. Repeated palette corrections may justify showing color options earlier. The host supplies scoped feedback and current guidance. Optimize suggests a reversible change or abstains. The owner decides.

**[Test V1-62-A](https://github.com/aiur-team/aiur/issues/9292)**. Replay one bulk approval and unrelated corrections. Count one interaction, keep projects separate and write nothing automatically. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/test/aiur/optimizer_test.exs#L56-L78)

### BO-63

**[Artifact Bridge](../../components/BO-63.md) · Carry selected context**. An approved mood board can guide an artist without being copied into every prompt. The host identifies the permitted artifact and revision. Aiur verifies the handoff. The design agent interprets the contents.

**[Test V1-63-B](https://github.com/aiur-team/aiur/issues/9296)**. Pin the brief to revision 7. Refuse revision 8 even with identical bytes and reject a truncated export. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/.claude/skills/design-import/SKILL.md#L14-L28)

### BO-64

**[Host Actions](../../components/BO-64.md) · Keep behavior fixed**. Taste can motivate a screenshot but cannot define an executable action. The project owns the capture recipe and input schema. Aiur validates declared inputs, grants and the build reference.

**[Test V1-64-A](https://github.com/aiur-team/aiur/issues/9298)**. Submit a valid viewport and an extra instruction from the brief. Refuse the extra field before any job starts. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/lib/aiur/gateway/grants.ex#L13-L27)

### BO-65

**[Session Launcher](../../components/BO-65.md) · Keep behavior fixed**. A favorite shell layout cannot identify the intended checkout. The host names the worktree and profile. Aiur checks the canonical target before attaching to the native session.

**[Test V1-65-A](https://github.com/aiur-team/aiur/issues/9302)**. Give two projects the same display name. Opening the second must never enter the first project’s shell. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/packaging/npm/aiur-cli/libexec/engine/run.sh#L70-L99)

### BO-66

**[Notification Rules](../../components/BO-66.md) · Keep behavior fixed**. Often approving artwork does not opt a user into alerts or override quiet hours. The host supplies explicit device subscriptions and timing rules. Aiur previews interruption eligibility independently of whether work waits.

**[Test V1-66-C](https://github.com/aiur-team/aiur/issues/9307)**. Mute one phone and leave the desktop subscribed. Only the desktop receives the alert. Agent scheduling stays unchanged. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/packages/aiur-push-relay/lib/aiur_push_relay/router.ex#L44-L54)

### BO-67

**[MCP Builder](../../components/BO-67.md) · Use judgment**. A game editor can describe a read as listing scenes. A publisher may prefer the term sections. The host selects an existing operation and owns its schema. The skill advises on names and examples and preserves owner checks.

**[Test V1-67-C](https://github.com/aiur-team/aiur/issues/9310)**. Bind one selected read in an editor without Aiur. Match the direct result while leaving the adjacent delete action unavailable. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/lib/aiur/agent_tools/dispatch.ex#L19-L36)

### BO-68

**[Device Pairing](../../components/BO-68.md) · Keep behavior fixed**. Frequent collaboration cannot grant a device access to another project. The host provides current project grants. Aiur tracks the device binding and checks revocation on reconnect.

**[Test V1-68-D](https://github.com/aiur-team/aiur/issues/9314)**. Reconnect a paired phone after removing its last project grant. The project list stays empty even if the user recently approved work. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/lib/aiur/machine/store_records.ex#L40-L68)

### BO-69

**[Push Relay](../../components/BO-69.md) · Keep behavior fixed**. Provider acceptance supplies no evidence of a user’s preference. The sender supplies a scoped handle and submission key. Aiur separates relay admission from provider status. The client owns display evidence.

**[Test V1-69-A](https://github.com/aiur-team/aiur/issues/9315)**. Admit a notification then lose the provider reply. Report unknown delivery and record no human response. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/packages/aiur-push-relay/lib/aiur_push_relay/send.ex#L13-L42)

### BO-70

**[Phone App](../../components/BO-70.md) · Carry selected context**. Restore a pending review in the right project without carrying a previous user’s choice. The host provides the signed-in user and project link. Beyond today’s phone scaffold, Aiur would check the Request revision and recover its receipt.

**[Test V1-70-B](https://github.com/aiur-team/aiur/issues/9319)**. Answer once, lose the reply and reopen as a different user. Hide the first receipt and send no second Command. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/packages/aiur-mobile/src/App.tsx#L1-L13)

### BO-71

**[Watch App](../../components/BO-71.md) · Carry selected context**. Keep creative briefs off a locked watch even if detailed previews are preferred elsewhere. The host supplies an opaque notice reference. Aiur would offer a generic handoff to the original phone review only when safe.

**[Test V1-71-A](https://github.com/aiur-team/aiur/issues/9321)**. Mirror an art review on a locked device. Show no project text. Local dismissal leaves the Request open. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/packages/aiur-push-relay/test/relay_test.exs#L144-L168)

### BO-72

**[Speech Transcription](../../components/BO-72.md) · Carry selected context**. Dictating a preference produces editable text. A partial phrase cannot settle a choice. The host supplies recognition events. Aiur separates previews from committed segments and leaves submission to the composer.

**[Test V1-72-C](https://github.com/aiur-team/aiur/issues/9326)**. Correct a dictated project name, then receive a late preview. Preserve the correction and submit nothing. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/packages/elixir/voice_transcribe/lib/voice_transcribe/scribe.ex#L63-L71)

### BO-73

**[Speech Synthesis](../../components/BO-73.md) · Keep behavior fixed**. The host chooses the narrative style before playback. Synthesis must preserve the supplied words. The app supplies text, voice and output limits. Aiur enforces the byte and time budgets independently of the script.

**[Test V1-73-A](https://github.com/aiur-team/aiur/issues/9327)**. Give both narrators a 12-byte cap. After the first 8-byte chunk, refuse a second 8-byte chunk from either voice. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/packages/elixir/voice_elevenlabs/lib/aiur/eleven_labs/tts.ex#L72-L96)

### BO-74

**[ElevenLabs Adapter](../../components/BO-74.md) · Keep behavior fixed**. A favorite narrator cannot silently switch provider accounts. The host selects an authorized account, model and purpose. Aiur binds the stream to that selection and translates provider events.

**[Test V1-74-D](https://github.com/aiur-team/aiur/issues/9333)**. Change the default voice account mid-session. Keep the original binding until revoked and never replay the stream on the new account. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/packages/elixir/voice_elevenlabs/lib/aiur/eleven_labs.ex#L9-L28)

### BO-75

**[Voice Conversation](../../components/BO-75.md) · Carry selected context**. A spoken correction applies to the draft the user actually confirmed. The host supplies the target and verified gesture. Aiur checks the current turn and draft version before submitting to the decision owner.

**[Test V1-75-A](https://github.com/aiur-team/aiur/issues/9334)**. Interrupt an art note, change the target and confirm the stale draft. Submit nothing until the user confirms the new draft once. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/packages/elixir/voice_converse/test/voice_converse/confirm_test.exs#L17-L58)

### BO-76

**[Stream Deck](../../components/BO-76.md) · Keep behavior fixed**. A favorite shortcut is a presentation choice. It grants no authority over the selected project. The host maps buttons to operations. Aiur checks the displayed binding and connection generation. The operation owner checks permission.

**[Test V1-76-B](https://github.com/aiur-team/aiur/issues/9338)**. Press on A, reconnect to B and release. Neither project receives a write even if the shortcut looks identical. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/packages/streamdeck/src/instance-switcher.ts#L32-L50)

### BO-77

**[Component Tests](../../components/BO-77.md) · Supply evidence**. Different hosts may prefer different outcomes. Compare the guarantees both promised. The host supplies scenarios and domain assertions. Aiur compares effects and reports missing evidence for the same package across hosts.

**[Test V1-77-C](https://github.com/aiur-team/aiur/issues/9342)**. Run game and newsroom fixtures against one package. Allow different labels. Fail on an extra write and leave live adoption unverified. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/src/test/aiur/commands/component_contract_parity_test.exs#L28-L50)

### BO-78

**[Executor](../../components/BO-78.md) · Use judgment**. Use a project’s preference for early character previews when choosing what to show next. The app supplies goals, current guidance and explicit delegation. The optional Executor advises within scope. The Request service verifies any Command.

**[Test V1-78-B](https://github.com/aiur-team/aiur/issues/9345)**. Switch projects after a bulk approval. Keep a human-only decision with its owner while safe work continues without an Executor. [V0 evidence](https://github.com/aiur-team/aiur/blob/be7cbcfdd44cc6e2a078aaeb37035d4e89e77546/.claude/skills/aiur-run/references/command-decisions.md#L43-L58)
