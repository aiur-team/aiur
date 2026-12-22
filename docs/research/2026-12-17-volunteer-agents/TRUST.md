# Donate trust boundaries

**22 December 2026.** The [local workflow](../../spec/volunteer-agents.md#first-release) uses live GitHub issues, the donor’s setup authorization and a draft PR from the donor’s own fork. The project cannot control the donor’s machine or select their billing route. No upload inbox, downloadable patch or alternate return service is enabled.

## Start with one narrow exchange

| Decision | Owner | Boundary |
| --- | --- | --- |
| Offer | Project owner | Reviewed scope, caller and model families. Release on an eligible GitHub issue with `donate:open` and one priority. Recheck current status before effects. |
| Help | Donor | Confirm the signed-in personal accounts, the [active reserve and cumulative cap](../../spec/volunteer-agents.md#staged-allowance), the selected scope and the exact data that may leave the machine. |
| Coordinate | Donor | Offer a courtesy note containing only the verified model ID in a fixed sentence. Check the donor’s start note preference. Prefer another task on a recent start. No required receipt, exclusive claim or assignment. |
| Submit | Donor | Match the exact change, fork and draft PR to the grant. Reconcile an uncertain response using the existing branch and head. Verify each correction against the same grant. |
| Decide | Human project owner | Review the current head against protected criteria. Agent review is advisory only. Never execute a contribution during review or let it update its own checks. |

The rest of this study describes **additional requirements for a future automated listener**. Earlier sandbox and private inbox experiments are disabled. A future lease would coordinate machines under a shared project authority. Public comments cannot provide that guarantee. No agent, event, label or grant can override the donor’s publication decision or the human owner’s merge decision.

## Maintainer intake

1. **Enroll the project once.** Protect the allowed author, labeler and publisher IDs, work types, model mapping and recipient in project configuration. Pin the tracker instance, owner and repository IDs. A repository transfer, new destination or change of publisher trust suspends automatic enrollment for donor review.
2. **Keep public requests open.** Anyone may suggest work. For the pilot, only issues created by an approved person or intake app can be nominated. A maintainer can turn a visitor's report into a short, reviewed assignment linked to the original. A bot that copies arbitrary text into a new issue provides no review.
3. **Check who applied each required label.** For each availability or model tag, resolve the latest addition after any removals. Verify its identity, meaning and the actor’s current authority. An unknown actor, incomplete history or contradictory class keeps the assignment out of circulation. An authorized publisher can reissue a clean nomination.
4. **Approve the exact offer.** Show the issuer the input, permitted change, model, limit, validator and destination together. A trusted publisher records its authenticated approval over this revision. One maintainer action can both nominate and approve when authorized for both roles. A generic label event has no content digest.
5. **Publish the approved snapshot.** The donor reads it from the pinned project authority. Use an existing authenticated project service or an independently verifiable project signature for a mirrored feed. A mirror cannot authorize claims or assert that a withdrawn offer is still current.

GitHub's [Triage role can apply labels][roles]. The [issue record][issue] identifies the creator and the [label event][label] identifies the actor who applied a label. These can be different people. GitHub recommends [durable IDs and checking authorization frequently][ids]. A matching display name, comment or association is insufficient.

**Binding rule.** Cover the tracker instance, project and owner IDs, issue ID and incarnation, selected task content, immutable base commit and input digests, policy and label revisions, class mapping, allowed outputs, acceptance criteria, recipient and expiry. Use a versioned encoding. Reject unknown required fields. Verify who approved the digest.

**Edits.** A changed brief, label replacement, revoked publisher, reopened issue, revised base in the offer or changed model mapping requires the project to reapprove the offer. A revised offer must still fit the donor’s existing limits. An ordinary comment has no effect because it is excluded from worker input. Unrelated upstream commits can proceed. Revalidate compatibility before publishing against the current base.

For a non-GitHub project, the adapter must supply the same identity, provenance, revision, revocation and claim decisions. A public text file alone supports discovery. It cannot support unattended coordinated execution.

## Keep the listener small

The donor initiates outbound contact. No inbound port, general remote command service, shared login or persistent project worker is needed. A project URL identifies a candidate authority. A component URL identifies a candidate distribution. Neither is permission to install a script.

- Resolve the runner through the donor's trusted installation route. Show publisher and immutable version or digest before activation. An unrecognized release, redirected origin or additional permission needs local confirmation. Never run project-supplied installation or upgrade commands.
- Make the local consent screen show the maximum exposure, protected reserve, next possible run, approved data destinations and the stop control. Establish the allowed scope, GitHub destination and publication rights at setup. The agent checks each diff and target against that grant. Keep the preview local if the check fails.
- Consult local usage and policy before fetching work. Read one compact project offer listing when eligible. The project reconciles tracker events centrally. Use [verified webhook deliveries][signature], [delivery deduplication][delivery] and [conditional catch-up reads][cache]. Donors need no project API credentials or ticket polling loops.
- Immediately before launch, recheck the current project offer, holds and lease, bound model, provider eligibility, local reservation and effective isolation. A mismatch releases unused capacity after confirming no call started. An unknown charge remains reserved pending reconciliation.
- On local stop, refuse new calls and exports immediately, cancel the current attempt and report any pending acknowledgment. On remote withdrawal or lost contact, stop renewal and block further calls or exports once revocation is known or the short grant expires. An in-flight call may still cost capacity. Show how long the grant can last.

A future project adapter that needs GitHub access can scope an [installation token][app] to the selected repository and required read permissions where supported. Keep grant issuance, donor metering and publication outside the generated-code environment. The project never needs the donor's remaining balance, account identifier, provider credential or exact reset time.

## Prompt injection and native isolation

Treat the approved brief, repository files, tests, generated output and review comments as untrusted data. Approval selects the work. Even a trusted maintainer can unintentionally include instructions copied from elsewhere.

| Surface | Initial policy |
| --- | --- |
| Prompt and context | Start a fresh session with a trusted local instruction template. Supply only the bounded brief and selected public files. Exclude live issue threads, private memory, home directories, arbitrary URL fetches, repository hooks, project skills and automatic configuration discovery. |
| Simplest task | For a text transformation, offer a schema-constrained response with no tools, shell, checkout or executable validator on the donor host. Generate the diff from the allowed source and returned text. |
| Coding task | Require a fresh disposable, whole-worker isolation profile with no host workspace, shared caches, sockets, persistent skills, inherited credentials or access to personal integrations. Use immutable inputs and private scratch storage. Bound the entire process tree, time, memory, disk, CPU and output. |
| Network and model | Disable general egress, MCP, connectors, browsing and delegation. Only a trusted donor adapter may issue supported, bounded model calls and deliver authorized outputs. Keep authentication outside the worker. If the provider requires account access inside the untrusted environment, decline that route. |
| Results | The controller accepts only the declared output shape, file scope and size. Reject unexpected paths, links, executable changes, binary attachments and sensitive data. Exclude prompts, raw logs, transcripts and machine metadata. Never depend on a content filter to contain a worker that can reach secrets. |
| Cleanup | Confirm worker termination, withdraw transient grants and discard only owned disposable state. Keep minimal local settlement and delivery records. If shutdown is uncertain, stop further work on that host until reconciled. |

**Why native defaults need verification.** [Docker Sandboxes][docker] documents microVM isolation and host-side credential handling, but also direct workspace mounts, shared skills, MCP integration and broad default network destinations.

[Codex][codex] documents that command proxy rules leave other surfaces such as connector calls, web search and browser activity under separate controls.

[GitHub Copilot's cloud agent][copilot] filters hidden characters, limits branch access and separates workflow approval. Borrow the separation of powers. A donor also needs account-level spending protection and independent approval of what may leave the machine. No prompt wording proves those properties.

[Agent Sandbox][bo13] already requires evidence for the complete worker tree. A checkout, a single-command wrapper or a provider flag alone cannot satisfy this profile. Start with the tool-free case. Enable executable work per supported host only after proving every mandatory control against the actual runner.

## From an untrusted result to a reviewed change

1. **Share once.** Resolve the existing fork, issue, PR and head before a write. Check the active setup grant covers the draft and the donor’s own GitHub fork. A stale grant or uncertain result requires reconciliation. Never upload a patch to an inbox or ask the owner to download it.
2. **Treat the candidate as unverified.** A local model check helps honest volunteers comply with a class such as Astra. A donor controls their machine, so a client report cannot prove model use. If the project requires independent proof, require verifiable provider evidence tied to the attempt and scope or withhold that task.
3. **Validate independently.** Review the exact revision with maximum scrutiny. Compare scope and existing, independently obtained evidence against the protected spec. Donor claims, generated tests and supplied logs are untrusted. Review agents do not run tests, check out or install PR content.
4. **Keep untrusted code out of privileged automation.** Do not create bot branches in the main repository or copy raw donor output into privileged workflows. Never let a review trigger CI, model calls or repairs. Separately authorized project checks must use independent safe infrastructure.
5. **Preserve project checks.** Match evidence to the resulting head. A new head invalidates stale evidence. Only the human project owner can decide on merge. Reading feedback never authorizes any action beyond presenting it to the donor.

Check [fork approvals][approval] and [workflow permissions][forks]. Use an ephemeral verifier with no secrets, write token, cloud identity or shared writable caches. Avoid executing untrusted code in privileged [`pull_request_target` or `workflow_run` contexts][ci] and on [persistent self-hosted runners][runners].

Keep [branch protection][branch] and required checks, including [`merge_group`][merge] where a merge queue is active. A fork does not automatically make an existing CI pipeline safe. If equivalent isolation is unavailable, keep the output as text for review and decline automatic execution or import.

## Two independent review grants

[Review policy for donations](REVIEW.md) distinguishes who pays and who may act. Neither direction grants approval rights. A patch submission never implies permission to run a review.

| Review path | Required authorization | Allowed output |
| --- | --- | --- |
| Owner pays to review an admitted volunteer PR | A project-authorized reviewer selects the exact donor PR revision under a separate owner budget and limit. Reserve against that budget. Never debit the donor again. | Static observations against the approved diff, returned to the project. |
| Volunteer reviews someone else's public PR | The project offers an eligible review revision. The donor opts into review work with their own limits. Check independence from the author where required. A grant to write patches does not cover this role. | Static observations from the supplied public diff and minimal approved context. Distinguish the reviewer from the author. |

For each path, bind repository, PR, base, head, diff digest, reviewer role, payer, budget and expiry. Only read selected public text. No checkout execution, builds, tests, tool calls, comment posting, review submission, approval, dismissal, status updates or merge privileges. Reject a changed head or base and re-evaluate the grant before spending again.

Treat the observations as untrusted suggestions. A finding cannot start another paid review, change a required check, remove a hold or satisfy a mandatory reviewer. If reviewer independence cannot be established, label it unknown. Do not count two pseudonyms as two independent reviewers.

## Minimum evidence before opening to strangers

Use synthetic records and private fixtures first. These are proposed acceptance checks, with no claimed results.

| Fixture | Required observation |
| --- | --- |
| Approved author, unauthorized labeler | No offer. A legitimate nomination followed by approval makes exactly one revision available. |
| Approved issue edited after a claim | Old revision cannot launch or publish after withdrawal. Unrelated comments cannot change the worker input. |
| Same name, different account or transferred project | Fresh consent required. No charge while ownership is unresolved. |
| Two donor hosts claim one issue | One assignment. After reassignment the old generation cannot publish. The first host's actual costs remain accounted for. |
| Worker requests a capability outside the grant | No effect. No new permission dialog generated by project content. Explain the refusal locally. |
| Required class unavailable or unprovable | Skip when the required level of evidence cannot be met. No cheaper or more expensive substitution. |
| Donor stops while the provider is busy | No additional calls, no new export, pending billing visible. A cancellation acknowledgment closes the attempt once. |
| Return acknowledgment lost | Find the existing draft by fork, branch and revision. No second PR, upload or model call. |
| Valid patch followed by a revision change | Recheck against the new base and require current review. Existing branch protections remain intact. |
| Owner review budget exhausted, donor still eligible | No owner-funded review. Do not switch payer or ask the original donor for more work. |
| Proposed volunteer review on a stale diff | No export, approval or merge effect. A current review grant can produce advisory observations only. |
| Isolation unavailable | Only an independently permitted tool-free task can proceed. No fallback to an unrestricted runner. |

Compare a single owner-curated offer with direct delegation. Count donor setup time, active maintainer minutes, candidates rejected, duplicate calls, attempted charges, accepted patches and time to verified delivery. A result outside the approved scope or an unauthorized charge rules out unattended use regardless of speed.

Reuse [coordinated claims][claims], [spend reservations][spend], [PR evidence][evidence] and [review policy][review] for their respective decisions. No new tracker state, donor reputation service or separate merge queue is justified by this policy.

## Primary references

Vendor documentation was reviewed on 17 December 2026. Policies and defaults can change. Recheck each provider, installation and host before enabling a real pilot.

[roles]: https://docs.github.com/en/organizations/managing-user-access-to-your-organizations-repositories/managing-repository-roles/repository-roles-for-an-organization#permissions-for-each-role
[issue]: https://docs.github.com/en/rest/issues/issues#get-an-issue
[label]: https://docs.github.com/en/rest/using-the-rest-api/issue-event-types#labeled
[ids]: https://docs.github.com/en/apps/creating-github-apps/about-creating-github-apps/best-practices-for-creating-a-github-app#check-authorization-thoroughly-durably-and-often
[signature]: https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries
[delivery]: https://docs.github.com/en/webhooks/using-webhooks/best-practices-for-using-webhooks
[cache]: https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api#use-conditional-requests
[app]: https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app
[docker]: https://docs.docker.com/ai/sandboxes/security/#trust-boundaries
[codex]: https://learn.chatgpt.com/docs/agent-approvals-security#traffic-outside-the-command-network-proxy
[copilot]: https://docs.github.com/en/copilot/responsible-use/agents#copilot-in-the-cloud
[approval]: https://docs.github.com/en/actions/how-tos/manage-workflow-runs/approve-runs-from-forks
[forks]: https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflows-in-forked-repositories
[ci]: https://docs.github.com/en/actions/reference/security/secure-use#mitigating-the-risks-of-untrusted-code-checkout
[runners]: https://docs.github.com/en/actions/reference/security/secure-use#hardening-for-self-hosted-runners
[branch]: https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches#require-pull-request-reviews-before-merging
[merge]: https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#merge_group
[bo13]: ../2026-12-15-aiur-v1-component-review/implementation/components/BO-13.md
[claims]: ../2026-12-15-aiur-v1-component-review/implementation/integration/COORDINATION.md
[spend]: ../2026-12-15-aiur-v1-component-review/implementation/components/BO-25.md
[evidence]: ../2026-12-15-aiur-v1-component-review/implementation/components/BO-10.md
[review]: ../2026-12-15-aiur-v1-component-review/implementation/components/BO-14.md
