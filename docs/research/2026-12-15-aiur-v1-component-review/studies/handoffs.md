[Study index](README.md) · [BO-03](round-1-claim.md#bo-03) · [BO-55](round-2-skill.md#bo-55) · 15 December 2026

# Handoffs across machines and research sessions

Begin with the smallest record that lets another worker verify the next action. For contested work, the open question is where an owner can be verified. For research, it is how the next reader can find a correction. Both need stable identities and fresh evidence. Neither study demonstrated an improvement in production.

## What has to survive a handoff?

**Keep GitHub authoritative. Share just enough to resume.**

Use the claims, decisions and optional Postgres support Aiur already has. Prove all workers use those paths before adding another database. A standalone run stays local. A fleet needs one verifiable owner for contested work and a way to recover the last action.

December 15 · Read-only spike against Aiur 53025474 and the OGM research archive. The NUC ran the older December 6 build b647ed64a8. Historical incidents show the cost of coordination. They cannot establish which failures persist on main.

### Historical cases

**Who was working.** OGM #2963 describes a scratch ownership file and an SSH check across NUC, PC and cloud lanes after cross-host claims had merged. The NUC notes record about 36 reworks copied by hand to a PC queue while Aiur was paused.

**What had already happened.** A queue removal reported an unknown outcome but took effect. In a different case, Core #1782 waited 12 hours while five blockers were closed and three slots were free. One needs a receipt and the other needs fresh evidence.

**Which answer applied.** The December 6 audit classified 10 of 24 duplicate or redo complaints as asking again without checking an existing answer. A database alone cannot force a caller to consult it.

[Cross-host adoption · OGM #2963](https://github.com/its-everdred/open-game-maker/issues/2963) · [Manual rework](https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-12-15-aiur-improvements/nuc-findings/operational-lessons.md#L141) · [Running build](https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-12-15-aiur-improvements/nuc-findings/operational-lessons.md#L16-L22) · [Queue evidence](https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-12-15-aiur-improvements/nuc-findings/incidents.md#L15-L33) · [Duplicate audit](https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-12-06-duplicate-work/README.md#L8-L40)

### Which record wins?

| Failure | Rule to try | Expected behavior |
| --- | --- | --- |
| The PC and NUC pick the same ticket | One current claim | Refresh the ticket and overlap evidence. Compete for the same repository and ticket ref. Only the winner starts. A manual or cloud lane that ignores this protocol can still duplicate work. |
| The owner goes offline | An unreachable peer is not permission | A standing human assignment stays until changed. An active claim can expire. Check for prior side effects and a fresh generation before taking over. If authority is unavailable, allow independent local work and hold contested starts or publication. |
| A write times out | Reconcile before replay | Look up the effect at its destination. If it landed, attach the evidence. Retry only when safe. When the destination cannot settle it, keep one unresolved item with the original intent and a responsible handler. |
| A webhook, timer and reboot coincide | One action across three deliveries | Resolve all three to the same logical action. For PR repair, use repository, PR, head revision and purpose. Keep the delivery ID, attempt and owner generation separate. A changed failure label does not create a second repair. |
| The Executor disappears | Reconstruct the next action | Recover the request, last accepted answer, evidence, blocker, next check and deadline. A listener can resume a permitted step. Ask a human only when an actual decision or unresolved outcome remains. |
| A gateway misses a fleet pause | Show the unacknowledged pause | Require catch-up before admission on reconnect. An isolated machine cannot learn a new global pause. If immediate fleet-wide pause is required, gate new shared work on live authorization and accept reduced offline availability. |
| Two dashboards request identical PR files | Share eligible reads | Coalesce authorized reads for the same visibility scope, project, base and head. Separate changed revisions and access scopes. Recheck volatile conditions before writes. Measure billed requests and time to fresh results separately. |

### What the reviewed revision recorded

**Work.** GitHub issues, PRs and checks carry the shared project facts. The current ticket path uses tracker labels. A gateway combines dated observations. A disconnected dashboard can show a former owner long after a lease expires.

**Claims.** Ownership defaults to off. Every lane must opt in. GitHub mode conditionally updates a per-ticket ref and re-reads uncertain writes. The 30-minute renewable lease on that ref can expire and be reclaimed. A persistent assignment is a different policy. Older records without expiry are a special case.

**Answers and actions.** DecisionStore persists answers before notification. The current claim flow can queue rework, acknowledge delivery and retain uncertainty. Running and retry maps remain local. Live GitHub and CI events require a fresh read on reconnect. No reviewed evidence established one recoverable outcome across every host and action.

**Shared coordination.** Postgres already supports ticket and repository leases, instance observations, budgets and intent sync. Repository leadership can limit duplicate watchers. Current automatic capability placement documents a database dependency. Sharing an API budget does not share the cached response.

[Tracker](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/src/lib/aiur/orchestrator/ticket_transition.ex#L1-L10) · [Defaults](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/src/lib/aiur/config/schema/instance.ex#L54-L72) · [Claim writes](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/src/lib/aiur/ownership/github_ref.ex#L1-L19) · [Expiry](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/src/lib/aiur/ownership/lease.ex#L1-L16) · [Rework receipts](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/website/docs-app/reference/cli-gateways.md#L39-L68) · [Decisions](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/src/lib/aiur/decision_store.ex#L3-L16) · [Local state](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/src/lib/aiur/orchestrator/state.ex#L167-L182) · [Live events](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/website/docs-app/concepts/message-bus.md#L36-L49) · [Postgres tables](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/src/lib/aiur/instance/lease_store/postgres.ex#L12-L116) · [Intent sync](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/src/lib/aiur/intent/sync.ex#L1-L9) · [Leader](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/src/lib/aiur/instance/repository_leader.ex#L69-L93) · [Placement](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/website/docs-app/reference/cli-gateways.md#L179-L200) · [Cold reads](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/src/lib/aiur/github/resource_fetch.ex#L57-L61)

### What Gas City and Beads do differently

Gas City gives work a stable ID and a small public status model. More detailed conditions determine whether something is ready. A repair for the same repository, PR and head refreshes an existing open record and can notify its assignee. A changed head merits fresh work. This is a useful identity rule. A lookup before creation alone cannot prevent a race.

At the linked revision, compatible new local cities can keep work on the chosen ledger, normally bd with Dolt. They put workflow graphs, sessions, messages, orders and nudges together in local SQLite. A remote session runtime stays on a single store. This split is configuration-dependent.

Beads can claim work transactionally against a shared store. Dolt can synchronize history, but live lease rows stay local to a database node. Two independent offline replicas cannot enforce one live owner. GitHub is a sync integration for Beads. In Aiur, GitHub should remain the primary project record.

[Gas City storage](https://github.com/gastownhall/gascity/blob/7b8fe12c52201372714904511380f9d423a01ca2/cmd/gc/init_storage.go#L70-L121) · [Status](https://github.com/gastownhall/gascity/blob/7b8fe12c52201372714904511380f9d423a01ca2/internal/beads/beads.go#L249-L257) · [Readiness](https://github.com/gastownhall/gascity/blob/7b8fe12c52201372714904511380f9d423a01ca2/internal/beads/beads.go#L827-L874) · [PR repair](https://github.com/gastownhall/gascity/blob/7b8fe12c52201372714904511380f9d423a01ca2/cmd/gc/cmd_github.go#L276-L309) · [Beads claim](https://github.com/gastownhall/beads/blob/4c21ddec803fe9c9c36e23d4605b0eade98af753/internal/storage/issueops/claim.go#L136-L192) · [Local leases](https://github.com/gastownhall/beads/blob/4c21ddec803fe9c9c36e23d4605b0eade98af753/internal/storage/issueops/lease.go#L884-L906) · [Tracker sync](https://github.com/gastownhall/beads/blob/4c21ddec803fe9c9c36e23d4605b0eade98af753/cmd/bd/github.go#L385-L460)

### Proposed handoff record and write rules

**Identify the action.** Reuse existing request, decision, claim and run IDs. For a repeatable action key, combine project, subject, purpose and input revision. A deliberate new request gets a new identity. An owner change or network retry does not.

**Expose useful progress.** Keep scope, actual work status, approvals that may be shared, blocker, responsible party, next action and proof visible through one updated GitHub summary or check. Link private decisions by an appropriate reference only. Keep logs, heartbeats, prompts, local paths and sensitive answers out of public records.

**Recover safely.** Before a shared effect, persist intent where the next owner can find it. Revalidate the claim generation, use a conditional or idempotent destination when available and record the result with its evidence. An external write and a local receipt can fail separately. A stale worker must lose write authority. If the destination cannot reject obsolete writes, use one authorized publisher or hold an uncertain action for review.

**Keep storage optional.** Use a local durable run journal for direct work. Reuse existing rework receipts and command history. Put only missing coordination facts in shared storage. Keep large artifacts at their origin. Derive fleet and handoff views from those records.

### Gateway, hosted database or neither?

**First choice for ticket work.** Use the existing GitHub claim path on every lane and measure adoption. Unrelated local jobs keep running through a peer outage. GitHub writes have a cost. Avoid using issue comments for heartbeats.

**When sharing earns its cost.** Use the existing Postgres option for strict shared budget admission, capability-based placement, singleton watchers or a proven need to arbitrate ticketless effects. Declare one authority per action. A local fallback must never award a competing claim on an outage.

**Where to host.** An always-on gateway is convenient if losing that machine may pause database-dependent operations. A managed service such as Railway can decouple availability from home hardware. Both have operational costs and outage modes. Let the required availability and measured delay decide. A replacement gateway should reconstruct views without recovering an Executor session.

[Project direction](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/docs/research/multi-gateway/intent.md#L13-L30) · [Database decision](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/docs/research/product-decisions.md#L165-L176) · [Existing fallback tests](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/src/test/aiur/orchestrator/ownership_lease_optional_test.exs#L57-L111)

### Proof before rollout

Use isolated test instances, one matched build, OGM Core and a second repository. Compare direct agents, GitHub claims alone and the optional store. Race two gateways plus a manual worker for 30 minutes. Include two daemons on the same gateway. Lose a response after a successful write, restart without an Executor, expire an owner, lose the database and reconnect during a pause.

Require zero duplicate starts for the same attempt, zero stale writes, no missing outcomes and exactly one unresolved case for an ambiguous result. Check the next agent can find the owner, rationale, blocker and next action. Compare verified completion, median and p90 time, operator interventions, stuck minutes and billed API points. Keep the simplest path that passes. No cross-host result or speedup has been measured here.

[Unrun field cases](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/docs/research/MPG-701-evidence.md#L23-L36) · [Database outage evidence](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/docs/research/MPG-109-evidence.md#L34-L41)

Related briefs · [BO-03](round-1-claim.md#bo-03), [BO-15](round-3-embed.md#bo-15), [BO-29](round-2-fleet.md#bo-29), [BO-01](round-1-run.md#bo-01), [BO-19](round-2-work.md#bo-19), [BO-02](round-1-claim.md#bo-02), [BO-39](round-3-embed.md#bo-39)

## Read the same research in GitHub and Obsidian

**Pilot linked Markdown in Research Spike.**

Use the existing skill and work search. Open the checked-out research folder as an optional Obsidian vault. Git review remains the publication path. Skip a new component, graph service, plugin and sync process for now.

### Can a new agent find the correction?

The OGM brief says the NUC ran f27f959. The operational notes cite a build stamp showing b647ed64a8 was running and f27f959 was staged. A merged fix is a third fact. An agent that reads only the brief could design the wrong repair.

[Original claim](https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-12-15-aiur-improvements/aiur-research-brief-v2.md#L14) · [Build correction](https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-12-15-aiur-improvements/nuc-findings/operational-lessons.md#L16-L22) · [Merged diagnostics · Aiur #9054](https://github.com/aiur-team/aiur/pull/9054)

### Links inside 24 OGM notes

**17 existing links · 31 candidate links · 6 isolated notes**

Every existing link in this sample comes from the top-level README. The handoff already mentions the correction by filename. Making that path clickable would help GitHub readers, ordinary search tools and Obsidian users alike.

### How the sample was counted

At OGM research commit 3824a44d, take the December 15 README and its 17 distinct local Markdown targets. Add the NUC findings index and the five notes in its first table. Count unique directed source and destination pairs within that set. Ignore fenced blocks, external URLs, self-links and files outside the sample.

The scan found 19 inline relative Markdown occurrences forming 17 pairs. A separate pass found 31 more pairs where a backtick filename resolved relative to the referring note. If every candidate became a link, the sample would have 48 pairs and zero isolated notes. That is an illustration. Keep only meaningful references. The link count says nothing about search success or Obsidian usage.

[Main index](https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-12-15-aiur-improvements/README.md#L5-L46) · [NUC index](https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-12-15-aiur-improvements/nuc-findings/README.md#L8-L14) · [Handoff](https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-12-15-aiur-improvements/HANDOFF.md#L9-L19)

### How a research pass would work

**Look up the answer.** Extend Request Intake to search note bodies, issue and PR references, existing decisions and corrections. OGM already searches several sources. Its generic file search scores path names. Try plain text search before maintaining another index.

**Link the evidence.** Use normal relative Markdown links for files in the same vault and full GitHub links across repositories. Keep short, explicit relationships in the prose, such as “corrects”, “supports” and “supersedes”. Link the ticket back to the reviewed note. Prefer a stable record ID and a checked revision over copying a changing status.

**Example edit to the brief**

~~~md
The NUC ran b647ed64a8. See the [build correction](https://github.com/its-everdred/open-game-maker/blob/3824a44da6157b98cb6ce34c46c76523e06271d8/docs/research/2026-12-15-aiur-improvements/nuc-findings/operational-lessons.md#L16-L22). The newer build was staged.
~~~

**Keep one answer.** Request Service records the Command that answered the Request. OGM’s decision inventory owns the adopted game decision. A note can explain how the answer informed that decision and link both IDs. Derived Markdown can be rebuilt. A note, chat transcript or graph edge cannot grant approval.

**Make the graph optional.** Use the project’s research checkout, including its branch when research lives off main. Turn off wikilinks and choose relative Markdown paths. Use backlinks and a local graph around one incident. Optional YAML fields such as kind, project and checked_revision support filtered Bases views. Keep local workspace settings, private notes and raw execution data outside the committed material.

**Prove portability.** Commit shareable findings through ordinary review. Check moved links, duplicate note IDs and supersession cycles in the same validation path. A fresh checkout with Obsidian closed must reproduce the answer and its evidence. A local-only draft cannot be treated as shared research.

### Small experiment before adding a component

Give fresh agents the same three questions. Which build was running? Which decision was superseded? Did the merged change deploy? Compare ordinary GitHub search and grep with linked notes and the existing intake command. Separately let a person try the same files with and without Obsidian. Keep time, evidence accuracy, missed corrections and repeat questions.

Adopt the links if they improve retrieval without delaying a verified answer. Only consider a reusable index if a second consumer needs it and plain search fails. An Obsidian-specific adapter would need to demonstrate a useful operation that standard files and built-in tools cannot supply. No Obsidian application or plugin was run in this spike.

Related briefs · [BO-55](round-2-skill.md#bo-55), [BO-08](round-1-claim.md#bo-08), [BO-15](round-3-embed.md#bo-15), [BO-12](round-1-learn.md#bo-12)

[Research skill](https://github.com/its-everdred/skills/blob/d79730a0b7015c0bcd617c5889cb782e1d161e13/research-spike/SKILL.md#L20-L54) · [Existing validation](https://github.com/aiur-team/aiur/blob/53025474c89fd24eba04b10e4e889b9f9b6167bb/.claude/skills/ce-compound/scripts/validate-doc-claims.py#L299-L327) · [OGM search](https://github.com/its-everdred/open-game-maker/blob/0090b8931160e9b4fe3c989570d1bed20c07bc23/packages/gm-cli/src/commands/work/search.ts#L189-L235) · [OGM decisions](https://github.com/its-everdred/open-game-maker/blob/0090b8931160e9b4fe3c989570d1bed20c07bc23/skills/gm-core/references/decision-inventory.md#L10-L19) · [GitHub links](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-readmes#relative-links-and-image-paths-in-markdown-files) · [Obsidian links](https://obsidian.md/help/links) · [Local graph](https://obsidian.md/help/plugins/graph) · [Backlinks](https://obsidian.md/help/plugins/backlinks) · [Bases](https://obsidian.md/help/bases)
