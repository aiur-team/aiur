# Which parts of Aiur do I need? {#architecture-decisions-to-test}

The V1 design lets you choose a tool for one job. These questions can help you decide what to add. For a working installation, use [V0](/v0/).

## Can my coding agent handle this alone? {#choose-the-smallest-path}

<span id="discovery-and-native-capability-detection"></span><span id="small-contracts-and-distribution"></span><span id="when-is-a-shell-enough"></span>Often, yes. Start with a prompt and the command that checks the result. If your agent can run it, show the output and recover after a disconnect, keep using that path.

<span id="a-recoverable-attempt"></span><span id="execution-and-the-parent-process"></span>When a dropped connection leaves you unsure whether a task started, [Agent Runner](/components/group-runner#recovery) would let you look up the original attempt. A missing reply is a reason to check before retrying.

<span id="workspaces-and-warm-starts"></span>When two agents need to edit the same project, give each a [private checkout](/components/workspace-manager). Consider [prewarming](/components/workspace-prewarming) if repeated setup costs more time than the work itself.

## What if another agent is already working on it? {#shared-work-without-a-permanent-coordinator}

<span id="intake-duplicate-work-and-repository-scope"></span>[Request Intake](/components/group-intake) checks open work and recent changes in the relevant repositories. Join an exact match. If you only need one part, ask its owner for that result.

<span id="claims-leases-and-publication"></span><span id="local-claim-experiment"></span><span id="one-ticket-decision"></span><span id="storage-and-offline-reconciliation"></span>Before writing to a shared branch, check the current owner and revision. After losing contact with another machine, save local edits and [recheck the shared record](/v1/architecture#one-ticket-on-two-machines) before publishing.

<span id="scheduling-across-machines-and-accounts"></span><span id="github-reads-and-budget-pressure"></span>For a busy team, check [machine capacity](/v1/architecture#when-a-build-waits), [account quota](/components/group-quota) and [GitHub usage](/v1/architecture#dashboard-reads-under-load) separately. Adding a machine cannot raise your account limit.

## Who can decide? {#human-decisions-and-agent-communication}

<span id="optional-executor-and-request"></span>You can work directly with an agent. An optional [Executor](/components/executor-fallback) can coordinate several tasks within the authority you give it. Reserve decisions you want to make yourself in your [project guidance](/v1/project-guidance).

<span id="khala-notifications-and-proof-of-consumption"></span><span id="roles-and-skill-delivery"></span><span id="configuration-policy-and-execution"></span>A [role](/v1/architecture#skills-and-agent-discovery) tells an agent which instructions apply. A [message](/v1/khala) can ask it to act. A protected action still needs permission.

## What counts as finished? {#workflow-release-and-measurement}

<span id="composition-and-recovery"></span><span id="review-merge-and-deployment"></span><span id="observability-and-analytics"></span>Agree on a check before work begins. For a library, run an outside caller against the new package. For a live site, check the published page. A merged change can still be waiting for deployment.

## Can I use Aiur inside my app? {#reuse-the-dashboard-and-validate-adoption}

<span id="open-game-maker"></span><span id="terminal-access-documentation-and-artifact-handoff"></span><span id="small-screens-speech-and-hardware"></span>In a game editor, show the latest playable preview with the [review question](/components/request). Let the creator discuss it in [Chat](/components/conversation-widget) and confirm a Command without leaving the editor. Offer [voice](/components/voice-conversation) if speaking is easier. See [how the app supplies context](/v1/project-guidance#embed-aiur-in-another-product).

## Is the extra coordination worthwhile? {#guardrails-against-growth}

<span id="first-evidence-to-collect"></span>Compare similar tasks. Count time to a verified result, extra attempts, spending and how often you had to step in. If the additional tool fails to save time or prevent a specific mistake, leave it out. [See the comparison method](/v1/benchmark).
