# Which Aiur operations should a client expose?

**V1 research decision · 16 December 2026.** A component opts into each interface. A CLI entry earns its place when a person or script can accomplish a distinct task with a bounded input and meaningful result. A library function, skill, view or adapter can stand alone without a new command. Start with one offline graph reader. Then add Request and compare a real decision across callers. Keep the remaining candidates subject to demand and the [scope rule](../LEAN.md).

[Library examples](#four-library-examples) · [113 original capabilities](#capability-decisions) · [Shared skill routes](#shared-skill-routes) · [Ticket controls](#ticket-controls) · [Disproof tests](#disproof-tests)

These are proposed bindings, including command spellings and typed IDs. They do not establish installation, release or authorization. For usable V0 paths and their constraints see [CLI](../components/BO-45.md#existing-work), [Usage Ledger](../components/BO-22.md#existing-work) and [Quota Monitor](../components/BO-23.md#existing-work). In particular a CLI example in the recovered library can be absent in a released package.

**114 current capabilities.** [Model Registry](../components/BO-24.md) includes one extra [skill capability](../components/BO-79.md#interfaces) with three local account actions. The two optional [artifact skills](../additions/login-profiles/SKILLS.md#artifact-routes) point to an existing owner. They add no command, network service or project setting. The original 113 declarations below remain reproducible.

## Sharing guidance

Use the [skill hierarchy](SKILLS.md) to select one branch. Open `/aiur` or its alias `/aiur-tools discover` for read-only lookup. Follow `/aiur-tools audit` only for a requested workflow review.

**Removal test.** Take away the other component, its process and its package. Keep the selected guide or a supplied input. Name the first result that becomes impossible. Reusing the same advice, example or skill prefix creates no component dependency. Record a prerequisite only when the selected test really consumes another result. This applies even when the skill has several subskills.

| Relationship | Smallest representation | What absence means |
| --- | --- | --- |
| General advice | Link to one short section or use supplied text. Load on demand. | Skip the reference. No peer install, build order, background call or new permission. |
| Required subskill, reference or script | Declare the exact files and version for that step. Share identical content once per client. | A missing required file fails that step’s preparation. Never pull in a sibling component by following every Markdown link. |
| Real operation or input | Name a consumed result, provider contract, permission or guarantee. Test a supplied fixture or native equivalent first. | Report the missing capability for the affected operation. Preserve independent work. A package dependency is justified only if its code is actually needed. |

Use [Skill Manager](reviews/40-52.md#v1-41-a) for explicitly selected files and [Skill Directory](reviews/40-52.md#v1-42-b) for lookup. A supplied guide works without either service running. Removing one consumer preserves a shared file for the other. A conflicting digest or local edit stops replacement. A project can require a particular version. The [runner](reviews/01-13.md#v1-01-b) then verifies delivery to the current session. A link or installation receipt alone never proves delivery or authorizes an action.

### Check the borderline cases

- [CI Diagnosis](../components/BO-34.md) can explain a missing check without [Merge Queue](../components/BO-11.md). The queue actually consumes main health, required results and review policy. Both can reuse the same troubleshooting paragraph. [The shared names below](#shared-skill-routes) are a discovery aid.
- [Optimize](OPTIMIZE.md) and the improvement checkpoint can use the same advice or work separately from a saved digest. Testing a settings change consumes the applied revision and bounds from Configuration. The scoped owner alone applies it.
- [Artifact Bridge](../components/BO-63.md#v1-63-c) can rehearse a lost write reply from destination history alone. Only the integrated helper handoff tests [routing](../components/BO-20.md) for an absent capability versus a refused grant. A messaging receipt cannot prove an artifact update.
- [Terminal review](../components/BO-52.md#v1-52-c) can replay a decision from a saved receipt. The wider host check uses [Shared Contracts](../components/BO-04.md) to reject ambiguous or incompatible operations. Keep the offline example independent of that check.

Run `node surfaces.mts` here to compare every cross-component ticket edge with the integration plan. The check also preserves a shared-name pair with no direct link and one whose check evidence is required. This is a planning check. It cannot establish runtime independence without an isolated consumer trial.

## What the audit found

- [Catalog](../../library/src/catalog.json) and [plan](../../plan.json) agree on the 113 public members. The catalog has one additional internal item, `system-utilities`. The 22 groups combine related capabilities under existing owners. Neither the historical group labels nor the display names are callable identities.
- [The library preview](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/research/2026-12-15-aiur-v1-component-review/library/src/operations.js) displays declared examples across six surfaces. The examples never invoke a worker or service. [The MCP preview](https://github.com/aiur-team/aiur/blob/be8676b3be01919d599e82492bc8e64ec71921fc/docs/research/2026-12-15-aiur-v1-component-review/library/src/mcp.js) narrows these to selected, granted reads. The remaining catalog descriptions and skill shortcuts are insufficient to infer command names. The [current validator sketch](../components/BO-04.md#interfaces) checks optional CLI metadata and detects a second owner of the same path. [The original directory](../tickets/V1-42-A.md) can return a guide without checking an executable. Require explicit opt-in before publishing a command.
- The examples include terminal intents. [BO-52](../components/BO-52.md#interfaces) limits V1 to a guide and a proposed Bash command over native terminal tools. No extra TUI application is justified. A CLI, agent or embed can present the same decision. [BO-71](../components/BO-71.md#interfaces) similarly narrows the watch proposal to a glance and handoff. No wrist approval.
- [Component studies](../README.md) distinguish a direct export from an imported binding. For example, the tracker adapter supplies facts while ticket handling joins claims and decisions. A line in the table identifies the intended route and closest proof packet. Implementation still requires a named caller and an owner declaration.

## Discovery and composition

1. **Author once.** BO-04 validates the owner's operation ID, major, effect, input and result schemas, typed errors and examples. Add optional per-host metadata only where selected. A CLI contribution declares its qualified argument path, option schema, help, examples and lazy entry. A web binding declares a method, version, path and authorized projection. A UI contribution declares a slot, accessible name, required operations, version and fallback. Keep the owner and supported major pinned when resolving the path. A shared manifest format requires no central runtime registry.
2. **Select explicitly.** Load metadata for the trusted selection without importing handlers, executing checkout code or probing providers. An independent package can supply one typed client and its own command binding. The optional BO-45 host composes those same bindings. Use ordinary package metadata for required libraries. Native Rust contributions supply tested Node artifacts without asking users to install Cargo. Incompatible platforms disable only affected operations. A local saved result must remain readable without a server, Executor or credentials.
3. **Find the smallest route.** [BO-42](../tickets/V1-42-B.md) starts at `/aiur` and keeps `/aiur-tools discover` as an alias. Search by task, member or qualified operation. Show the owner, example, installed version, prerequisites, compatible surfaces and exact missing requirement. A catalog-only entry offers instructions. A selected entry still needs current grants and a supported target. BO-20 checks native support for that session. A refusal ends the attempt. A lost acknowledgement requires reconciliation. Neither permits switching providers to retry.
4. **Resolve collisions before imports.** Reject a duplicate owner operation and major, a command path already assigned, reserved `--json` or `--help` overrides and duplicate method/path pairs. Preserve the existing validated selection. Ambiguous shortcuts such as `show` or `/aiur-usage` return sorted choices. Only an explicit path can invoke. Revalidate the selected version at dispatch to catch a partial upgrade. Installation or discovery never turns on remote access.
5. **Check configuration independently.** [BO-21](../components/BO-21.md#interfaces) composes only selected owner schemas. Explain defaults, profile, project, scoped unexpired run overrides, enforced bounds, ignored inputs, desired revision and each target's applied revision. Refuse duplicate ownership, unsupported options and attempts to loosen caps. Redact secret values. A proposed edit or successful file write cannot prove that a running worker adopted it. Discard obsolete bindings when project, identity, permission or account changes.

### One example declaration

A hypothetical v1 direct operation with one optional CLI contribution, shown as a fragment. The enclosing BO-04 declaration supplies the codecs, error examples and target requirements. The host receives its trusted binding from the installer. Repository text cannot nominate an arbitrary executable.

```json
{
  "owner": "group-build-order",
  "operation": "order.show",
  "major": 1,
  "effect": "read",
  "cli": { "path": ["order", "show"], "sources": ["file", "stdin"], "example": "aiur order show --stdin --json" }
}
```

Resolve exactly one input source. `order.show` validates the saved revision, reports unresolved edges and preserves stable IDs. Display, status and help never enqueue upstream refreshes, even on cache miss. [BO-02 and BO-17](BUDGET.md) account for independent ingestion and explicitly authorized refreshes.

## Ticket controls

Use the [coordination contract](COORDINATION.md) across a typed Node call, a selected CLI path, explicitly mounted HTTP and the board or details panel. No ticket control enters the MCP pilot. The API paths below are **proposed** within a project-scoped, authenticated v1 mount. The server resolves the immutable ticket reference in that scope. A bare issue number is insufficient across repositories.

| Operation and CLI path | Proposed HTTP and UI | Owner behavior |
| --- | --- | --- |
| `ticket.show` · `aiur ticket show` | `GET /tickets/{ref}` · open details | [V1-09-A](../tickets/V1-09-A.md) computes one projection from dated evidence. Return Open, Active or Done, delivery separately, all Paused and Blocked causes, scope, revision, coverage, age and applicable allowed actions. |
| `ticket.pause` · `aiur ticket pause` | `POST /tickets/{ref}/pause` · Pause | Specify persistent manual stop or timed protected hold with visible expiry. Return admission status and safe-stop acknowledgements separately. |
| `ticket.resume` · `aiur ticket resume` | `POST /tickets/{ref}/resume` · Resume | Release only the named pause and version. Any new pause, blocker or unknown requirement survives. Never start a worker directly. |
| `ticket.block` · `aiur ticket block` | `POST /tickets/{ref}/block` · Block | Record a manual external condition with reason, owner, affected scope and release criterion. Use native edges for actual prerequisites. |
| `ticket.unblock` · `aiur ticket unblock` | `POST /tickets/{ref}/unblock` · Unblock | Remove only the named manual condition. A required dependency, unanswered Request, missing artifact or unrelated hold remains visible. |

[V1-09-B](../tickets/V1-09-B.md) reconciles the four control intents under versioned authority. Keep the decision function pure. [V1-07-B](../tickets/V1-07-B.md) handles supported tracker changes. A protected hold and the persistent raw labels `aiur:paused` and `aiur:blocked` have independent identities. A timer can expire only its own hold. If a backend cannot distinguish removal of the old label from deletion of a later re-add, refuse the automated removal. Return unsupported or unresolved with an explicit native remedy. Never replace a whole label set.

Bind effect input to authenticated actor, tracker instance, immutable project and ticket, incarnation, scope, expected revision, reason ID or new intent, key and payload digest. Check the grant and latest relevant evidence at the actual effect boundary. A lost reply on A is resolved under the original key from B. A conflicting payload fails. Preserve an uncertain outcome until reconciled. No client may acknowledge a stop for an unreachable worker. Ticket actions never change the project controls of BO-37.

## What parity means

**Default exposure.** For every row below, only an explicit operation proposes a CLI and its typed entry. A direct export can be used by an SDK consumer without CLI support. A slot, host or native route stays in its indicated environment. Absent a named binding, omit HTTP, MCP and dashboard actions. A missing optional contribution may disable an adjacent action without removing the underlying read. A keyboard or voice confirmation cannot lower the authority required by the owner.

**Shared effects.** Each coordinated launch rechecks the ticket version and holds, authorized child scope, current claim generation, provider, spend reservation and same-boot host grant. Write intent before submission and reconcile the original receipt after loss. An account switch, revoked permission or changed grant must invalidate pending confirmation. The owner decides on direct calls too. Unticketed local work needs no tracker and cannot publish under another actor's claim.

- **SDK and CLI.** [BO-44](../components/BO-44.md#interfaces) binds one typed owner directly, using the same validation and errors over an explicitly selected native or web transport. [BO-45](../components/BO-45.md#interfaces) decodes arguments and preserves scope, operation key and error code unchanged. JSON mode returns one newline-terminated result or typed error on stdout. Diagnostics go to stderr. Exit 0 for a successful result including a legitimate unknown field, 1 for an owner or runtime failure and 2 for invalid arguments. Never retry through another transport after an unknown effect.
- **API and MCP.** [BO-46](../components/BO-46.md#interfaces) returns 404 for unmounted routes, 401 for missing authentication, 403 for denied scope, 400 for invalid input and 409 for stale revision or expired cursor. Check access before reading and before flushing a stream. [BO-53](../components/BO-53.md#interfaces) uses the authenticated host context for both tool listing and calls. Local stdio and authenticated remote HTTP receive the same permitted subset. No caller-supplied identity, worker endpoint, generic command tool or account diagnostics. In the matrix, `pilot` nominates a read, `later` defers exposure, `bound` requires a scoped action decision, `owner` stays with the owner, `skill` uses guidance and `surface` describes a host or view.
- **UI.** [BO-48](../components/BO-48.md#interfaces) mounts authorized slots on demand. BO-58 and BO-59 retain selection and focus against the scoped ticket identity. Recheck permissions on deep links, navigation and confirmation. Cancel obsolete reads, discard late results, remove inaccessible data and surface a missing contribution locally. Show dated partial facts only while authorized. No client may infer eligibility from stale content or dispatch merely by opening a panel.
- **Request and Command.** An agent opens a Request. A user or authorized Executor responds with one Command for the current revision and reviewed evidence. A user-only Request rejects delegated responses. [BO-15](../components/BO-15.md#interfaces) owns the write and receipt. The widget, terminal and phone submit only after explicit confirmation. A message, note, timeout or recommendation cannot answer. Read back the original receipt with `request.read`. Find unresolved cases with a bounded scoped `request.list` after losing the local ID. A revise Command leaves approval outstanding.

## Disproof tests

| Fixture and operation | Required result |
| --- | --- |
| Install only the graph reader in an offline Node consumer, add Request, add every selected owner and then remove Request. Include a new external command and a library-only package. | [V1-45-D](../tickets/V1-45-D.md) must preserve graph bytes, exit, import count and no networking in each set. Help changes without source edits. An incompatible replacement fails closed before import. Compare cold startup with the direct reader. |
| Give two owners the shortcut `show`, shadow `--json` and supply file plus stdin. Change the supported major between selection and invocation. | No guessed target, no imports for invalid input and no invocation of an incompatible major. Unaffected qualified paths still work. |
| Read a synthetic 50% five-hour and 36% weekly meter, then remove one required window. Read a scoped ticket with 120 input and 30 output tokens. | Compare CLI, SDK, HTTP, MCP and projected widgets. Preserve unknown capacity and count the ticket once. Hide unauthorized fields. Revoke access after listing and require zero owner calls. |
| Respond to Request R revision 2 through SDK and CLI with the same actor and key, losing the first reply. Open a second account before the old panel renders. | One Command and notification intent. Recover the same receipt. Changed choice conflicts, stale revision fails, and the old panel can neither render private content nor submit. |
| Open Active R/42, also paused and blocked with two unresolved prerequisites. Permanently lose A. On B replay each control twice through CLI and web clients, with a newer stop inserted before the first release. | Compare typed results and reason IDs on desktop and at 390px. Preserve the newer stop and remaining dependencies. S/42 stays unaffected. No passive GitHub reads. Missing authority permits zero new effects. |
| Resolve a configuration override, restart one target with the old digest and expire the override. | The CLI and dashboard distinguish requested from applied values. A dated observation cannot acknowledge adoption. Hard limits survive expiry and restart. |

These acceptance cases await runtime trials. Keep only routes that preserve correctness and improve a real task over direct invocation. Measure completion through verification, failed recoveries, extra calls, time to first answer and manual intervention.

## Reproduce the coverage audit

From this directory run `node surfaces.mts` with Node 24. It checks the [decision data](interfaces.json), scoped packet and component references, library ownership, slot classifications, pilot paths, uniqueness and rendered tables without dependencies or network access. Use `node surfaces.mts --write` to refresh only the generated sections after changing the decisions. The file is a planning crosswalk. Shipped exports and executable examples remain with their owner.

**Reading the table.** An operation proposes a typed ID and CLI path. An export is a direct programmatic entry. A binding connects a provider or data source. Host, view, skill and native rows name the narrowest entry point. Read observes data, preview computes without committing, change mutates state, execute can start work and delegate hands authority checks to a selected owner. Each row covers the indicated entry only. Additional actions require separate declarations.

<!-- Generated by surfaces.mts from this line onward. -->

## Four library examples

| Typed operation | CLI example | HTTP | MCP | Dashboard and terminal intent | Grant |
| --- | --- | --- | --- | --- | --- |
| `request.open` | `aiur request open` | `POST /requests` | Excluded | Request card / Ask for a decision | `request:open` |
| `request.respond` | `aiur request respond` | `POST /requests/{id}/commands` | Excluded | Request Widget / Confirm Command | `request:respond` |
| `quota.windows` | `aiur accounts --json` | `GET /api/v1/usage/accounts` | `aiur_quota_windows` | Quota windows widget / Account limits | `quota:read` |
| `usage.ticket` | `aiur ticket-usage <id> --json` | `GET /api/v1/:id/usage` | `aiur_ticket_usage` | Ticket usage panel / Ticket totals | `usage:read` |

## Shared skill routes

Grouping the proposed routes by their first word gives 18 shared names across 59 components. Of 86 pairs under those names, 22 have a direct integration link and 64 do not. Indirect paths may still exist. A shared name alone proves neither shared files nor installation requirements.

Arrows run from input to consumer. All 125 cross-component prerequisites in the ticket graph match the original integration plan. [How to classify a dependency](#sharing-guidance).

| Skill prefix | Components with this prefix | Direct integration tests within the group |
| --- | --- | --- |
| `/aiur-agent-run` | [BO-01](../components/BO-01.md) · [BO-13](../components/BO-13.md) · [BO-26](../components/BO-26.md) · [BO-27](../components/BO-27.md) | BO-26 → BO-27 |
| `/aiur-work-start` | [BO-03](../components/BO-03.md) · [BO-09](../components/BO-09.md) | BO-03 → BO-09 |
| `/aiur-component-test` | [BO-04](../components/BO-04.md) · [BO-77](../components/BO-77.md) | None |
| `/aiur-tools` | [BO-20](../components/BO-20.md) · [BO-45](../components/BO-45.md) · [BO-42](../components/BO-42.md) · [BO-56](../components/BO-56.md) | BO-42 → BO-56 |
| `/aiur-agent-messages` | [BO-50](../components/BO-50.md) · [BO-51](../components/BO-51.md) | None |
| `/aiur-experiment` | [BO-05](../components/BO-05.md) · [BO-61](../components/BO-61.md) | None |
| `/aiur-tracker` | [BO-07](../components/BO-07.md) · [BO-17](../components/BO-17.md) | None |
| `/aiur-events` | [BO-16](../components/BO-16.md) · [BO-18](../components/BO-18.md) | None |
| `/aiur-run` | [BO-28](../components/BO-28.md) · [BO-52](../components/BO-52.md) · [BO-65](../components/BO-65.md) | None |
| `/aiur-usage` | [BO-23](../components/BO-23.md) · [BO-22](../components/BO-22.md) · [BO-25](../components/BO-25.md) · [BO-24](../components/BO-24.md) | BO-22 → BO-25, BO-23 → BO-24, BO-25 → BO-24 |
| `/aiur-config` | [BO-21](../components/BO-21.md) · [BO-62](../components/BO-62.md) | BO-21 → BO-62 |
| `/aiur-gateway` | [BO-38](../components/BO-38.md) · [BO-64](../components/BO-64.md) | BO-38 → BO-64 |
| `/aiur-monitor` | [BO-31](../components/BO-31.md) · [BO-32](../components/BO-32.md) · [BO-39](../components/BO-39.md) · [BO-35](../components/BO-35.md) · [BO-36](../components/BO-36.md) · [BO-48](../components/BO-48.md) | BO-31 → BO-32, BO-32 → BO-39, BO-35 → BO-36 |
| `/aiur-mcp` | [BO-53](../components/BO-53.md) · [BO-67](../components/BO-67.md) | None |
| `/aiur-pr-review` | [BO-14](../components/BO-14.md) · [BO-06](../components/BO-06.md) · [BO-10](../components/BO-10.md) · [BO-11](../components/BO-11.md) · [BO-34](../components/BO-34.md) | BO-06 → BO-11, BO-10 → BO-11, BO-14 → BO-11 |
| `/aiur-embed` | [BO-47](../components/BO-47.md) · [BO-46](../components/BO-46.md) · [BO-58](../components/BO-58.md) · [BO-59](../components/BO-59.md) · [BO-60](../components/BO-60.md) | None |
| `/aiur-devices` | [BO-66](../components/BO-66.md) · [BO-68](../components/BO-68.md) · [BO-69](../components/BO-69.md) · [BO-70](../components/BO-70.md) · [BO-71](../components/BO-71.md) · [BO-76](../components/BO-76.md) | BO-68 → BO-69, BO-66 → BO-69, BO-68 → BO-70, BO-70 → BO-71 |
| `/aiur-voice` | [BO-72](../components/BO-72.md) · [BO-73](../components/BO-73.md) · [BO-74](../components/BO-74.md) · [BO-75](../components/BO-75.md) | BO-72 → BO-74, BO-73 → BO-74, BO-72 → BO-75, BO-73 → BO-75 |

## Capability decisions

Of 113 capabilities, 33 have a proposed CLI entry, covering 41 operations including secondary actions. The others use a narrower route. Only the four examples above have recovered operation bindings. All entries remain proposals.

The owner links to the design and the packet to the nearest implementation example. The listed skills provide discovery only. The MCP column records the original owner classification. Even within a pilot owner only the named read above qualifies.

### BO-01 through BO-10

| Capability and owner | Route and effect | Discovery skill | MCP | Packet and rationale |
| --- | --- | --- | --- | --- |
| `agent-runner` [BO-01](../components/BO-01.md) | operation · `agent.run` · execute · `aiur agent run` | `/aiur-agent-run run` | bound | [V1-01-D](../tickets/V1-01-D.md) One bounded attempt in a chosen workspace. Recover the original key after disconnect. |
| `provider-adapters` [BO-01](../components/BO-01.md) | binding · `openSession` · execute | `/aiur-agent-run run` | bound | [V1-01-B](../tickets/V1-01-B.md) Select one provider through agent.run. A second launcher would duplicate attempt identity. |
| `agent-roles` [BO-01](../components/BO-01.md) | export · `agent.resolveRole` · preview | `/aiur-agent-run run` | bound | [V1-01-B](../tickets/V1-01-B.md) Expose the role and tool check independently. Only the session can confirm delivery. |
| `github-access` [BO-02](../components/BO-02.md) | export · `access` · change | `/aiur-gh-access` | owner | [V1-02-C](../tickets/V1-02-C.md) Budgeted port for authorized clients. Keep ordinary gh usage native and reject a generic remote command proxy. |
| `work-claims` [BO-03](../components/BO-03.md) | operation · `claim.acquire` · change · `aiur claim acquire` | `/aiur-work-start claim` | bound | [V1-03-A](../tickets/V1-03-A.md) Acquire one generation for a scoped work key. Use the holder contract for renewal and transfer. |
| `shared-contracts` [BO-04](../components/BO-04.md) | export · `validateOperation` · preview | `/aiur-component-test contract` | surface | [V1-04-A](../tickets/V1-04-A.md) Validate schema examples at build time. Each selected host can run this check directly. |
| `experiment-manager` [BO-05](../components/BO-05.md) | operation · `experiment.plan` · preview · `aiur experiment plan` | `/aiur-experiment compare` | later | [V1-05-A](../tickets/V1-05-A.md) Preview a product or factory study with a fixed metric, population, cutoff, budget and stop rule. Start no trials. |
| `direct-agent-benchmark` [BO-05](../components/BO-05.md) | binding · `recordTrial` · change | `/aiur-experiment compare` | later | [V1-05-B](../tickets/V1-05-B.md) Import assigned and failed runs into one study. Every experiment, including a free pilot, needs separate owner sign-off. |
| `voice-comparison` [BO-05](../components/BO-05.md) | binding · `recordTrial` · change | `/aiur-experiment compare` | later | [V1-05-B](../tickets/V1-05-B.md) Record paired clips and listener ratings as study inputs. Avoid a second trial runner. |
| `experiment-viewer` [BO-05](../components/BO-05.md) | view · `renderStudy` · read | `/aiur-experiment compare` | later | [V1-05-D](../tickets/V1-05-D.md) Show the effect, missing outcomes and limits of the comparison. Keep historical, paired and multi-arm results descriptive. |
| `main-branch-health` [BO-06](../components/BO-06.md) | operation · `branch.health` · read · `aiur branch health` | `/aiur-pr-review main` | later | [V1-06-A](../tickets/V1-06-A.md) Explain the required checks on an exact target tip. Incomplete evidence stays unknown. |
| `tracker-interface` [BO-07](../components/BO-07.md) | export · `read` · read | `/aiur-tracker issue` | owner | [V1-07-A](../tickets/V1-07-A.md) Resolve native facts by immutable identity. Use ticket.show for the composed decision. |
| `github-tracker` [BO-07](../components/BO-07.md) | binding · `githubTracker` · read | `/aiur-tracker issue` | owner | [V1-07-B](../tickets/V1-07-B.md) Select GitHub through the tracker contract and shared budget. Updates require a separate guarded change. |
| `linear-tracker` [BO-07](../components/BO-07.md) | binding · `linearTracker` · read | `/aiur-tracker issue` | owner | [V1-07-C](../tickets/V1-07-C.md) Select Linear through the same contract. Report unmapped states and unsupported edits. |
| `request-intake` [BO-08](../components/BO-08.md) | skill · `/aiur-work-intake` · preview | `/aiur-work-intake` | later | [V1-08-A](../tickets/V1-08-A.md) Clarify the outcome in conversation, then compare it with existing work. A proposal cannot submit itself. |
| `related-work-search` [BO-08](../components/BO-08.md) | native · `tracker search` · read | `/aiur-work-intake` | later | [V1-08-A](../tickets/V1-08-A.md) Search open and closed work through authorized provider search. Incomplete coverage must remain visible. |
| `work-overlap-check` [BO-08](../components/BO-08.md) | export · `validateProposal` · preview | `/aiur-work-intake` | later | [V1-08-B](../tickets/V1-08-B.md) Run before each proposed intake change. A path match alone cannot claim or merge work. |
| `ticket-consolidation` [BO-08](../components/BO-08.md) | skill · `/aiur-work-intake` · delegate | `/aiur-work-intake` | later | [V1-08-C](../tickets/V1-08-C.md) Apply the transfer checklist only to reviewed duplicates. The tracker owner guards each edit. |
| `ticket-rules` [BO-09](../components/BO-09.md) | operation · `ticket.show` · read · `aiur ticket show` | `/aiur-work-start ticket` | later | [V1-09-A](../tickets/V1-09-A.md) Project lifecycle, independent holds, unknowns and verified delivery. Pause, resume, block and unblock each require permission. |
| `ticket-reconciler` [BO-09](../components/BO-09.md) | operation · `ticket.pause` · change · `aiur ticket pause` / `ticket.resume` · change · `aiur ticket resume` / `ticket.block` · change · `aiur ticket block` / `ticket.unblock` · change · `aiur ticket unblock` | `/aiur-work-start ticket` | later | [V1-09-B](../tickets/V1-09-B.md) Reconcile explicit control changes by revision and key. Resolve the current attempt before considering a retry. Keep the projection pure. |
| `ticket-worker` [BO-09](../components/BO-09.md) | operation · `ticket.start` · execute · `aiur ticket start` | `/aiur-work-start ticket` | later | [V1-09-D](../tickets/V1-09-D.md) Recheck eligibility and claim before requesting an attempt. A released hold never implies a launch. |
| `pr-evidence-check` [BO-10](../components/BO-10.md) | operation · `pr.verify` · preview · `aiur pr verify` | `/aiur-pr-review evidence` | later | [V1-10-A](../tickets/V1-10-A.md) Join required proof to head, verifier and scope. Keep stale evidence separate from missing results. |

### BO-11 through BO-20

| Capability and owner | Route and effect | Discovery skill | MCP | Packet and rationale |
| --- | --- | --- | --- | --- |
| `merge-queue` [BO-11](../components/BO-11.md) | operation · `merge.enqueue` · change · `aiur merge enqueue` | `/aiur-pr-review queue` | bound | [V1-11-B](../tickets/V1-11-B.md) Submit once to the selected queue after fresh admission. Return a protected PR plan when no queue exists. Require independent landing proof. |
| `dependency-checks` [BO-12](../components/BO-12.md) | operation · `code.edges` · preview · `aiur code edges` | `/aiur-simplify` | later | [V1-12-B](../tickets/V1-12-B.md) Check forbidden imports and cycles on a supplied graph. Report incomplete coverage. |
| `duplication-and-growth` [BO-12](../components/BO-12.md) | operation · `code.delta` · preview · `aiur code delta` | `/aiur-simplify` | later | [V1-12-C](../tickets/V1-12-C.md) Compare ownership and source changes against a pinned base. Separate generated and moved code. |
| `agent-sandbox` [BO-13](../components/BO-13.md) | export · `bindWorker` · execute | `/aiur-agent-run sandbox` | owner | [V1-13-B](../tickets/V1-13-B.md) Use a native binding tied to a host grant. Return unsupported when enforcement cannot cover the worker tree. |
| `review-policy` [BO-14](../components/BO-14.md) | operation · `review.explain` · preview · `aiur review explain` | `/aiur-pr-review policy` | bound | [V1-14-A](../tickets/V1-14-A.md) Evaluate the selected policy and findings. Never post a review or change a rule. |
| `request-service` [BO-15](../components/BO-15.md) | operation · `request.open` · change · `aiur request open` / `request.respond` · change · `aiur request respond` / `request.read` · read · `aiur request show` / `request.list` · read · `aiur request list` | `/aiur-request` | later | [V1-15-A](../tickets/V1-15-A.md) [V1-15-B](../tickets/V1-15-B.md) [V1-15-D](../tickets/V1-15-D.md) An agent asks a versioned question. A separate response records one Command. Readback never responds. |
| `request-widget` [BO-15](../components/BO-15.md) | view · `renderRequest` · delegate | `/aiur-request` | later | [V1-15-C](../tickets/V1-15-C.md) Mount independently with an injected Request client. Reading or editing a note never submits a Command. |
| `event-journal` [BO-16](../components/BO-16.md) | export · `read` · read | `/aiur-events bus` | owner | [V1-16-C](../tickets/V1-16-C.md) Replay a retained topic from a cursor. Producers use the separate publish port. |
| `repository-mirror` [BO-17](../components/BO-17.md) | binding · `observe` · change | `/aiur-tracker events` | owner | [V1-17-A](../tickets/V1-17-A.md) Webhook and sweep observations converge at one owner. Never poll upstream per viewer. |
| `event-listeners` [BO-18](../components/BO-18.md) | export · `planAction` · preview | `/aiur-events trigger` | bound | [V1-18-A](../tickets/V1-18-A.md) Resolve a source event to one authorized candidate. Keep dispatch and receipts with the target. |
| `scheduled-jobs` [BO-18](../components/BO-18.md) | binding · `dueWindow` · preview | `/aiur-events trigger` | bound | [V1-18-B](../tickets/V1-18-B.md) Use the native timer with a bounded catch-up window. Reuse the event action key. |
| `workflow-engine` [BO-19](../components/BO-19.md) | operation · `workflow.plan` · preview · `aiur workflow plan` | `/aiur-workflow` | later | [V1-19-A](../tickets/V1-19-A.md) Explain legal steps in a versioned workflow without starting attempts. |
| `workflow-packs` [BO-19](../components/BO-19.md) | binding · `workflow definition` · read | `/aiur-workflow` | later | [V1-19-A](../tickets/V1-19-A.md) Load pinned instructions as data. A recipe has no separate execution authority. |
| `waits-and-recovery` [BO-19](../components/BO-19.md) | export · `resumeStep` · change | `/aiur-workflow` | later | [V1-19-B](../tickets/V1-19-B.md) Restore incomplete steps through their recorded intents. A separate retry loop could charge twice. |
| `capability-routing` [BO-20](../components/BO-20.md) | skill · `/aiur-tools route` · preview | `/aiur-tools route` | skill | [V1-20-A](../tickets/V1-20-A.md) Check live session support before selecting a bridge. A refusal cannot authorize fallback. |

### BO-21 through BO-30

| Capability and owner | Route and effect | Discovery skill | MCP | Packet and rationale |
| --- | --- | --- | --- | --- |
| `configuration` [BO-21](../components/BO-21.md) | operation · `config.explain` · read · `aiur config explain` | `/aiur-config explain` | later | [V1-21-B](../tickets/V1-21-B.md) Show redacted origin, effective value, hard limit and confirmed target revision. No settings mutation. |
| `token-usage` [BO-22](../components/BO-22.md) | operation · `usage.ticket` · read · `aiur ticket-usage <id> --json` | `/aiur-usage ticket` | pilot | [V1-22-A](../tickets/V1-22-A.md) Resolve repository and ticket identity first. Preserve partial and compacted outcomes. |
| `cost-attribution` [BO-22](../components/BO-22.md) | export · `priceUsage` · preview | `/aiur-usage ticket` | pilot | [V1-22-C](../tickets/V1-22-C.md) Reuse the ticket result with a rate revision. Keep estimates independent of reported charges. |
| `quota-monitor` [BO-23](../components/BO-23.md) | operation · `quota.windows` · read · `aiur accounts --json` | `/aiur-usage quota` | pilot | [V1-23-A](../tickets/V1-23-A.md) Inspect dated windows by authorized alias. Preserve unknown readings and reset times. |
| `capacity-forecast` [BO-23](../components/BO-23.md) | export · `projectExhaustion` · preview | `/aiur-usage quota` | pilot | [V1-23-C](../tickets/V1-23-C.md) Forecast from supplied readings and load assumptions. A projection grants no spending authority. |
| `provider-selection` [BO-24](../components/BO-24.md) | operation · `provider.choose` · preview · `aiur provider choose` | `/aiur-usage choose` | later | [V1-24-A](../tickets/V1-24-A.md) Rank registered models and accounts. Smart can prefer expiring allowance. Effort changes require separate permission. |
| `provider-health` [BO-24](../components/BO-24.md) | export · `classifyRoute` · preview | `/aiur-usage choose` | later | [V1-24-B](../tickets/V1-24-B.md) Share dated health exclusions with the selector. No hidden probe or second routing service. |
| `spend-limits` [BO-25](../components/BO-25.md) | operation · `spend.quote` · preview · `aiur spend quote` | `/aiur-usage budget` | later | [V1-25-A](../tickets/V1-25-A.md) Quote against overlapping ceilings. Only the owner's atomic reservation can commit funds. |
| `workspace-manager` [BO-26](../components/BO-26.md) | operation · `workspace.prepare` · change · `aiur workspace prepare` / `workspace.report` · preview · `aiur workspace retention report` / `workspace.cleanup` · change · `aiur workspace retention apply` | `/aiur-agent-run workspace` | bound | [V1-26-A](../tickets/V1-26-A.md) [V1-26-C](../tickets/V1-26-C.md) Report moves, purges and holds with one shared plan. Recheck ownership before each effect. |
| `workspace-prewarming` [BO-27](../components/BO-27.md) | export · `prepareSeed` · execute | `/aiur-agent-run prewarm` | owner | [V1-27-A](../tickets/V1-27-A.md) Use only from an authorized preparation recipe. Fall back to a cold start on invalid inputs. |
| `host-capacity` [BO-28](../components/BO-28.md) | export · `admit` · change | `/aiur-run capacity` | later | [V1-28-A](../tickets/V1-28-A.md) Only the host can grant and release capacity from a fresh same-boot sample. Scheduling previews cannot reserve slots. |
| `build-queue` [BO-29](../components/BO-29.md) | operation · `queue.preview` · preview · `aiur queue preview` | `/aiur-build-queue` | later | [V1-29-A](../tickets/V1-29-A.md) Preview order, allocation and holds against a known revision with no commit. |
| `shared-priorities` [BO-29](../components/BO-29.md) | binding · `syncQueue` · change | `/aiur-build-queue` | later | [V1-29-C](../tickets/V1-29-C.md) Propagate the accepted queue revision and report peer lag. Avoid an independently editable priority copy. |
| `scheduler` [BO-30](../components/BO-30.md) | operation · `scheduler.plan` · preview · `aiur scheduler plan` | `/aiur-place-work` | owner | [V1-30-A](../tickets/V1-30-A.md) Compare eligible work and worker options without a launch, lease or reservation. |
| `work-placement` [BO-30](../components/BO-30.md) | export · `rankHosts` · preview | `/aiur-place-work` | owner | [V1-30-C](../tickets/V1-30-C.md) One scheduler decision includes placement and exclusions. Avoid a second dispatch path. |

### BO-31 through BO-40

| Capability and owner | Route and effect | Discovery skill | MCP | Packet and rationale |
| --- | --- | --- | --- | --- |
| `run-and-host-telemetry` [BO-31](../components/BO-31.md) | binding · `observe` · change | `/aiur-monitor telemetry` | owner | [V1-31-A](../tickets/V1-31-A.md) Publish scoped evidence from an instrumented owner. No arbitrary event injection command. |
| `telemetry-import` [BO-31](../components/BO-31.md) | operation · `telemetry.import` · change · `aiur telemetry import` | `/aiur-monitor telemetry` | owner | [V1-31-B](../tickets/V1-31-B.md) Resume a bounded import with source, epoch and cursor. Count duplicate observations once. |
| `run-snapshots` [BO-32](../components/BO-32.md) | operation · `run.show` · read · `aiur run show` | `/aiur-monitor snapshot` | later | [V1-32-A](../tickets/V1-32-A.md) Replay one attempt with evidence age and coverage. Exit and delivery remain separate. |
| `delivery-analytics` [BO-33](../components/BO-33.md) | operation · `analytics.delivery` · read · `aiur analytics delivery` | `/aiur-analytics` | later | [V1-33-A](../tickets/V1-33-A.md) Read a scoped trail of facts and sources. Keep app and factory records separate. Delivery reports include unfinished work. |
| `run-efficiency` [BO-33](../components/BO-33.md) | export · `quietIntervals` · preview | `/aiur-analytics` | later | [V1-33-B](../tickets/V1-33-B.md) Return the union of documented waits and qualifying quiet intervals per ticket. |
| `capacity-history` [BO-33](../components/BO-33.md) | export · `idleSlotHours` · preview | `/aiur-analytics` | later | [V1-33-C](../tickets/V1-33-C.md) Measure overlap between free slots and eligible waiting work. Report missing intervals as unknown. |
| `daily-digest` [BO-33](../components/BO-33.md) | skill · `/aiur-analytics` · read | `/aiur-analytics` | later | [V1-33-D](../tickets/V1-33-D.md) Summarize the authorized trail and gaps on request. Leave diagnosis to Optimize and scheduling to Triggers. |
| `ci-diagnosis` [BO-34](../components/BO-34.md) | skill · `/aiur-pr-review ci` · read | `/aiur-pr-review ci` | skill | [V1-34-A](../tickets/V1-34-A.md) Inspect exact run evidence through native CI. A hypothesis is insufficient authority for rerun or repair. |
| `incident-alerts` [BO-35](../components/BO-35.md) | binding · `recordSignal` · change | `/aiur-monitor alerts` | later | [V1-35-A](../tickets/V1-35-A.md) Group source signals into episodes. Consume unresolved notices through the inbox. |
| `attention-inbox` [BO-36](../components/BO-36.md) | operation · `inbox.list` · read · `aiur inbox list` | `/aiur-monitor inbox` | later | [V1-36-A](../tickets/V1-36-A.md) List unresolved sources with explicit gaps. Viewing never acknowledges or takes a case. |
| `project-runtime` [BO-37](../components/BO-37.md) | operation · `project.inspect` · read · `aiur project inspect` | `/aiur-project-runtime` | bound | [V1-37-A](../tickets/V1-37-A.md) Inspect a named project on one host. A project control has a distinct generation and scope from ticket controls. |
| `machine-gateway` [BO-38](../components/BO-38.md) | operation · `gateway.inspect` · read · `aiur gateway inspect` | `/aiur-gateway machine` | bound | [V1-38-A](../tickets/V1-38-A.md) Verify the local instance and boot or hosted connection, then inspect each permitted option. |
| `machine-directory` [BO-38](../components/BO-38.md) | binding · `inspectGateway` · read | `/aiur-gateway machine` | bound | [V1-38-A](../tickets/V1-38-A.md) Supply scoped targets to gateway discovery. A cached listing cannot authorize a reconnect. |
| `gateway-permissions` [BO-38](../components/BO-38.md) | binding · `receiveAction` · preview | `/aiur-gateway machine` | bound | [V1-38-B](../tickets/V1-38-B.md) The receiver validates each call against current grants. No self-service grant command. |
| `gateway-control` [BO-38](../components/BO-38.md) | binding · `reconcileCall` · delegate | `/aiur-gateway machine` | bound | [V1-38-C](../tickets/V1-38-C.md) Carry a selected owner action to its original target. Never expose a general remote shell. |
| `fleet-view` [BO-39](../components/BO-39.md) | operation · `fleet.show` · read · `aiur fleet show` | `/aiur-monitor fleet` | surface | [V1-39-C](../tickets/V1-39-C.md) Read authorized peers with age, missing sources and conflicts. A disconnected host is not idle. |
| `build-order` [BO-40](../components/BO-40.md) | operation · `order.show` · read · `aiur order show` | `/aiur-build-order` | later | [V1-40-A](../tickets/V1-40-A.md) Read a supplied graph offline and report blocked items. Preserve its revision through every view. |
| `build-order-renderer` [BO-40](../components/BO-40.md) | view · `reviewSavedOrder` · read | `/aiur-build-order` | later | [V1-40-D](../tickets/V1-40-D.md) Embed the graph reader's selected projection. Keyboard and browser navigation need no tracker write. |

### BO-41 through BO-50

| Capability and owner | Route and effect | Discovery skill | MCP | Packet and rationale |
| --- | --- | --- | --- | --- |
| `agent-skills` [BO-41](../components/BO-41.md) | binding · `planSkills` · preview | `/aiur-skill-sync` | bound | [V1-41-A](../tickets/V1-41-A.md) Resolve one skill's scripts and references from the selected manifest. Defer installation. |
| `skill-sync` [BO-41](../components/BO-41.md) | operation · `skills.apply` · change · `aiur skills apply` | `/aiur-skill-sync` | bound | [V1-41-C](../tickets/V1-41-C.md) Install an approved file plan through native tooling. Detect local edits and preserve recovery evidence. |
| `skill-directory` [BO-42](../components/BO-42.md) | skill · `/aiur` · read | `/aiur` | skill | [V1-42-B](../tickets/V1-42-B.md) Start with one focused guide and version requirements. Retain /aiur-tools discover for existing guidance. |
| `workflow-audit` [BO-42](../components/BO-42.md) | skill · `/aiur-tools audit` · preview | `/aiur-tools audit` | skill | [V1-42-C](../tickets/V1-42-C.md) Compare one optional capability with native coverage for Optimize. Discovery grants no installation authority. |
| `release-automation` [BO-43](../components/BO-43.md) | binding · `reconcileRelease` · change | `/aiur-release` | bound | [V1-43-C](../tickets/V1-43-C.md) Use the selected publisher workflow. Verify each registry digest before retrying an ambiguous publication. |
| `aiur-sdk` [BO-44](../components/BO-44.md) | host · `bindOperation` · delegate | `/aiur-sdk` | surface | [V1-44-A](../tickets/V1-44-A.md) Call a single owner with typed codecs. Composition requires no umbrella CLI or global registry. |
| `cli` [BO-45](../components/BO-45.md) | host · `aiur --help` · read | `/aiur-tools cli` | surface | [V1-45-A](../tickets/V1-45-A.md) Display selected metadata before imports. Each actual subcommand appears under its owner. |
| `web-api-host` [BO-46](../components/BO-46.md) | host · `mountHttp` · delegate | `/aiur-embed http` | surface | [V1-46-A](../tickets/V1-46-A.md) Mount a chosen set of authenticated operations in the caller's server. No catch-all command endpoint. |
| `ui-kit` [BO-47](../components/BO-47.md) | view · `scopeControls` · preview | `/aiur-embed kit` | surface | [V1-47-A](../tickets/V1-47-A.md) Scope theme tokens and accessible controls to an embed root. Domain decisions stay outside. |
| `dashboard` [BO-48](../components/BO-48.md) | host · `mountDashboard` · delegate | `/aiur-monitor dashboard` | surface | [V1-48-B](../tickets/V1-48-B.md) Select pages, panels and actions through host slots. An absent neighbor cannot break a saved graph. |
| `khala-backend` [BO-49](../components/BO-49.md) | native · `openChannel` · delegate | `/aiur-khala` | owner | [V1-49-B](../tickets/V1-49-B.md) Use Khala's approved channel client directly. Preserve its membership and message authority. |
| `khala-frontend` [BO-49](../components/BO-49.md) | view · `Khala embed` · delegate | `/aiur-khala` | owner | [V1-49-C](../tickets/V1-49-C.md) Mount the separately versioned channel view with an authorized client. No new chat command hierarchy. |
| `message-delivery` [BO-50](../components/BO-50.md) | export · `deliver` · execute | `/aiur-agent-messages delivery` | bound | [V1-50-C](../tickets/V1-50-C.md) Keep failed and superseded receipts distinct from an unknown result. Only the intended worker’s turn proves consumption. |

### BO-51 through BO-60

| Capability and owner | Route and effect | Discovery skill | MCP | Packet and rationale |
| --- | --- | --- | --- | --- |
| `conversations` [BO-51](../components/BO-51.md) | operation · `transcript.show` · read · `aiur transcript show` | `/aiur-agent-messages transcript` | bound | [V1-51-A](../tickets/V1-51-A.md) Page an exact run and session under a current read grant. No attachment or shared channel post. |
| `tui` [BO-52](../components/BO-52.md) | skill · `/aiur-run tui` · read | `/aiur-run tui` | surface | [V1-52-A](../tickets/V1-52-A.md) Use a native pager or terminal to inspect a saved view. Defer an additional interactive executable. |
| `mcp-server` [BO-53](../components/BO-53.md) | host · `serveReads` · delegate | `/aiur-mcp serve` | surface | [V1-53-A](../tickets/V1-53-A.md) Mount only the two approved read bindings over selected transports. Never wrap arbitrary shell input. |
| `project-setup` [BO-54](../components/BO-54.md) | skill · `/aiur-init` · preview | `/aiur-init` | skill | [V1-54-A](../tickets/V1-54-A.md) Preview the repository edits. Use native installers only after verifying approval against the same digest. |
| `research-spike` [BO-55](../components/BO-55.md) | skill · `/aiur-research-spike` · preview | `/aiur-research-spike` | skill | [V1-55-A](../tickets/V1-55-A.md) Look for prior evidence and specify a disproof. No research daemon. |
| `documentation-site` [BO-56](../components/BO-56.md) | binding · `publicCatalog` · preview | `/aiur-tools docs` | surface | [V1-56-A](../tickets/V1-56-A.md) Join release evidence and public examples during the site build. Discovery must work without a runtime. |
| `release-manager` [BO-57](../components/BO-57.md) | native · `deployment controller` · read | `/aiur-deploy` | bound | [V1-57-A](../tickets/V1-57-A.md) Verify actual exposure, serving digest and functional probe. Only the authorized controller changes a deployment. |
| `build-activity-board` [BO-58](../components/BO-58.md) | view · `mountActivityViews` · read | `/aiur-embed activity` | surface | [V1-58-B](../tickets/V1-58-B.md) Switch board, list, timeline and graph over one projection. Route any selected action to its owner. |
| `ticket-details` [BO-59](../components/BO-59.md) | view · `mountTicketDetail` · delegate | `/aiur-embed ticket` | surface | [V1-59-C](../tickets/V1-59-C.md) Show the ticket projection and explicitly granted actions. Closing a panel cannot lift a hold. |
| `conversation-widget` [BO-60](../components/BO-60.md) | view · `bindComposer` · delegate | `/aiur-embed chat` | surface | [V1-60-A](../tickets/V1-60-A.md) Deliver drafts through injected callbacks. Confirmation of a Command requires the Request Widget. |

### BO-61 through BO-70

| Capability and owner | Route and effect | Discovery skill | MCP | Packet and rationale |
| --- | --- | --- | --- | --- |
| `experiment-statistics` [BO-61](../components/BO-61.md) | export · `analyzeFrozen` · preview | `/aiur-experiment statistics` | owner | [V1-61-B](../tickets/V1-61-B.md) Check two independent groups, the planned method and the full comparison family. Return supported effects and intervals. |
| `configuration-optimizer` [BO-62](../components/BO-62.md) | skill · `/aiur-config optimize` · preview | `/aiur-config optimize` | skill | [V1-62-A](../tickets/V1-62-A.md) Investigate delays, unused capacity or an app failure. Stop at advice, preview one test or abstain. Only an authorized caller can open a Request. |
| `artifact-bridge` [BO-63](../components/BO-63.md) | skill · `/aiur-artifact-bridge` · delegate | `/aiur-artifact-bridge` | owner | [V1-63-A](../tickets/V1-63-A.md) Try the native service first. Pin an authorized handoff to one operation and version. |
| `host-actions` [BO-64](../components/BO-64.md) | export · `dispatchAction` · execute | `/aiur-gateway action` | bound | [V1-64-B](../tickets/V1-64-B.md) Only allow selected, typed recipes bound to a host boot and grant. Avoid a universal remote executor. |
| `session-launcher` [BO-65](../components/BO-65.md) | skill · `/aiur-run session` · delegate | `/aiur-run session` | bound | [V1-65-A](../tickets/V1-65-A.md) Match local shells and named agent tabs to the authorized target. Runner owns recovery. |
| `notification-rules` [BO-66](../components/BO-66.md) | export · `previewNotice` · preview | `/aiur-devices notify` | bound | [V1-66-A](../tickets/V1-66-A.md) Preview a Request alert for one paired device. Check access, subscription and the current revision without sending. |
| `mcp-builder` [BO-67](../components/BO-67.md) | skill · `/aiur-mcp build` · preview | `/aiur-mcp build` | skill | [V1-67-A](../tickets/V1-67-A.md) Use official SDK examples for a selected read. Scaffolding never grants tool access. |
| `device-pairing` [BO-68](../components/BO-68.md) | export · `enroll` · change | `/aiur-devices pair` | bound | [V1-68-A](../tickets/V1-68-A.md) Use the authenticated pairing flow with verified peer and one-use approval. Avoid transferable command arguments. |
| `push-relay` [BO-69](../components/BO-69.md) | export · `inspectPush` · read | `/aiur-devices push` | owner | [V1-69-A](../tickets/V1-69-A.md) Let the authorized sender inspect its receipt. Provider acceptance cannot prove device delivery. |
| `phone-app` [BO-70](../components/BO-70.md) | view · `resumeOriginalReview` · delegate | `/aiur-devices phone` | surface | [V1-70-B](../tickets/V1-70-B.md) Reopen the original scoped review in a responsive view. Recheck identity and revision before responding. |

### BO-71 through BO-78

| Capability and owner | Route and effect | Discovery skill | MCP | Packet and rationale |
| --- | --- | --- | --- | --- |
| `watch-app` [BO-71](../components/BO-71.md) | native · `mirrored notification` · read | `/aiur-devices watch` | surface | [V1-71-B](../tickets/V1-71-B.md) Allow a private glance and phone handoff only. Defer wrist decisions until evidence fits. |
| `speech-transcription` [BO-72](../components/BO-72.md) | export · `applySegment` · preview | `/aiur-voice transcribe` | owner | [V1-72-A](../tickets/V1-72-A.md) Merge recognized segments into an editable draft. No implicit send or new microphone command. |
| `speech-synthesis` [BO-73](../components/BO-73.md) | export · `speak` · execute | `/aiur-voice speak` | owner | [V1-73-A](../tickets/V1-73-A.md) Use a caller-selected source and cancellable sink with bounded output. Avoid opening an audio device implicitly. |
| `elevenlabs-adapter` [BO-74](../components/BO-74.md) | binding · `bindElevenLabs` · delegate | `/aiur-voice adapters` | owner | [V1-74-A](../tickets/V1-74-A.md) First Voice Adapters binding for ElevenLabs speech or quota. Compare OpenAI Realtime through a host conversation fixture. A different provider or operation requires its own grant. |
| `voice-conversation` [BO-75](../components/BO-75.md) | view · `submitConfirmedTurn` · delegate | `/aiur-voice talk` | surface | [V1-75-B](../tickets/V1-75-B.md) Only explicit confirmation at the current target and revision can submit. An interruption leaves a draft. |
| `stream-deck` [BO-76](../components/BO-76.md) | binding · `resolvePress` · preview | `/aiur-devices deck` | surface | [V1-76-A](../tickets/V1-76-A.md) Compare the displayed frame with the current binding. Delegate a valid intent to the ordinary owner. |
| `consumer-tests` [BO-77](../components/BO-77.md) | operation · `tests.assess` · preview · `aiur tests assess` | `/aiur-component-test verify` | later | [V1-77-A](../tickets/V1-77-A.md) Assess a pinned release from saved cases. Skipped checks leave support unverified. |
| `behavior-comparison` [BO-77](../components/BO-77.md) | binding · `compareClients` · preview | `/aiur-component-test verify` | later | [V1-77-C](../tickets/V1-77-C.md) Compare client outputs on shared inputs through the release assessment. Keep evidence scopes distinct. |
| `fleet-verification` [BO-77](../components/BO-77.md) | skill · `/aiur-component-test verify` · read | `/aiur-component-test verify` | later | [V1-77-D](../tickets/V1-77-D.md) Use the rollout checklist against participating machines. A fixture cannot certify a live deployment. |
| `executor-fallback` [BO-78](../components/BO-78.md) | skill · `/aiur-executor` · delegate | `/aiur-executor` | skill | [V1-78-A](../tickets/V1-78-A.md) The current agent coordinates permitted operations. Work survives the session ending. |
